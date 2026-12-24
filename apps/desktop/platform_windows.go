package main

import (
	"context"
	_ "embed"
	"fyne.io/systray"
	"github.com/wailsapp/wails/v2/pkg/options"
	winopts "github.com/wailsapp/wails/v2/pkg/options/windows"
	"github.com/wailsapp/wails/v2/pkg/runtime"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
	"log"
	"os"
	"path/filepath"
	goruntime "runtime"
	"sync"
	"unsafe"
)

//go:embed resources/bear.ico
var trayIcon []byte
var user32 = windows.NewLazySystemDLL("user32.dll")

const windowClass = "BearListDesktopWindow"

// ManualTransfers reads the per-user choice made in the Windows installer.
func (a *App) ManualTransfers() bool {
	k, err := registry.OpenKey(registry.CURRENT_USER, `Software\BearList\Installer`, registry.QUERY_VALUE)
	if err != nil {
		return err != registry.ErrNotExist
	}
	defer k.Close()
	value, _, err := k.GetStringValue("ManualTransfers")
	return value == "1" || (err != nil && err != registry.ErrNotExist)
}

func setupProcess() {
	appID := "BearList.Desktop"
	if len(os.Args) > 1 && os.Args[1] == "--widget" {
		appID += ".Widget"
	}
	id, _ := windows.UTF16PtrFromString(appID)
	windows.NewLazySystemDLL("shell32.dll").NewProc("SetCurrentProcessExplicitAppUserModelID").Call(uintptr(unsafe.Pointer(id)))
}
func platformOptions(o *options.App, main bool) {
	o.Windows = &winopts.Options{WindowClassName: windowClass}
	// Create the taskbar button only after Explorer can query both icons.
	if main {
		// WebView2 previously derived its profile directory from the executable name.
		if dir, err := os.UserConfigDir(); err == nil {
			legacy := filepath.Join(dir, "小熊清单.exe")
			o.Windows.WebviewUserDataPath = filepath.Join(dir, "BearList", "MainWebView")
			if info, err := os.Stat(legacy); err == nil && info.IsDir() {
				o.Windows.WebviewUserDataPath = legacy
			}
		}
		o.StartHidden = true
		ready := o.OnDomReady
		var shown sync.Once
		o.OnDomReady = func(ctx context.Context) {
			shown.Do(func() {
				setWindowIcons(windowClass)
				runtime.WindowShow(ctx)
			})
			if ready != nil {
				ready(ctx)
			}
		}
	} else {
		o.Windows.WindowClassName = widgetClass
		o.Windows.DisableFramelessWindowDecorations = true
		o.OnStartup = nil // decorate after the hidden WebView has finished creating its HWND
		o.Windows.WebviewIsTransparent = true
		o.Windows.WindowIsTranslucent = true
		o.Windows.BackdropType = winopts.None
		if dir, err := os.UserCacheDir(); err == nil {
			o.Windows.WebviewUserDataPath = filepath.Join(dir, "BearList", "WidgetWebView", os.Args[2])
		}
	}
}
func canHide() bool { return true }
func startTray(ready func()) {
	goruntime.LockOSThread()
	defer goruntime.UnlockOSThread()
	systray.Run(ready, nil)
}
func finishTray() { systray.Quit() }

func decorate(ctx context.Context, title string) {
	runtime.WindowSetTitle(ctx, title)
}
func setWindowIcons(class string) {
	var module windows.Handle
	if err := windows.GetModuleHandleEx(windows.GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, nil, &module); err != nil {
		log.Print(err)
		return
	}
	// Wails v2 only sends ICON_SMALL. Explorer also asks for ICON_BIG.
	callback := windows.NewCallback(func(hwnd windows.HWND, _ uintptr) uintptr {
		var pid uint32
		windows.GetWindowThreadProcessId(hwnd, &pid)
		if pid != uint32(os.Getpid()) {
			return 1
		}
		var name [256]uint16
		user32.NewProc("GetClassNameW").Call(uintptr(hwnd), uintptr(unsafe.Pointer(&name[0])), uintptr(len(name)))
		if windows.UTF16ToString(name[:]) != class {
			return 1
		}
		if class == widgetClass {
			installDesktopWindow(uintptr(hwnd))
		} else if class == windowClass {
			mainHandle.Store(uintptr(hwnd))
		}
		for mode, metric := range []uintptr{49, 11} { // SM_CXSMICON, SM_CXICON
			size, _, _ := user32.NewProc("GetSystemMetrics").Call(metric)
			// IMAGE_ICON, group 3 in resources. Shared handles live until process exit.
			icon, _, err := user32.NewProc("LoadImageW").Call(uintptr(module), 3, 1, size, size, 0x8000)
			if icon == 0 {
				log.Print(err)
				continue
			}
			// Explorer can also use the registered window class as a fallback.
			slot := []uintptr{^uintptr(33), ^uintptr(13)}[mode] // GCLP_HICONSM, GCLP_HICON
			user32.NewProc("SetClassLongPtrW").Call(uintptr(hwnd), slot, icon)
			user32.NewProc("SendMessageW").Call(uintptr(hwnd), 0x80, uintptr(mode), icon)
		}
		return 0
	})
	_ = windows.EnumWindows(callback, nil)
}

const widgetClass = windowClass + "Widget"

// Widgets keep an independent HWND for keyboard input and WebView2. Only
// change our own HWND, never reparent into Explorer's private desktop windows.
func showDesktopWidget()       { setWindowIcons(widgetClass) }
func checkDesktopLayer() error { return nil }

func installDesktopWindow(hwnd uintptr) {
	const (
		exStyle            = ^uintptr(19) // GWL_EXSTYLE (-20)
		wndProc            = ^uintptr(3)  // GWLP_WNDPROC (-4)
		toolWindow         = 0x80
		appWindow          = 0x40000
		bottom             = 1
		noMoveSizeActivate = 0x13
		frameChanged       = 0x20
		showWindow         = 0x40
		windowPosChanged   = 0x47
		sysCommand         = 0x112
		minimize           = 0xf020
	)
	get := user32.NewProc("GetWindowLongPtrW")
	set := user32.NewProc("SetWindowLongPtrW")
	call := user32.NewProc("CallWindowProcW")
	position := user32.NewProc("SetWindowPos")
	next := user32.NewProc("GetWindow")
	visible := user32.NewProc("IsWindowVisible")
	iconic := user32.NewProc("IsIconic")
	className := user32.NewProc("GetClassNameW")
	// WS_EX_TOOLWINDOW can draw a small native close button even with a
	// frameless WebView. Keep WS_THICKFRAME for interactive edge resizing.
	const styleIndex = ^uintptr(15)                             // GWL_STYLE
	const captionButtons = 0x00080000 | 0x00020000 | 0x00010000 // SYSMENU, MINIMIZEBOX, MAXIMIZEBOX
	frame, _, _ := get.Call(hwnd, styleIndex)
	set.Call(hwnd, styleIndex, frame&^captionButtons)
	style, _, _ := get.Call(hwnd, exStyle)
	set.Call(hwnd, exStyle, (style|toolWindow)&^appWindow)
	orig, _, _ := get.Call(hwnd, wndProc)
	// Windows can raise a normal window during activation, drag or resize.
	// Correct that transition synchronously. Ignore our siblings and the shell
	// so that two widgets never keep sending each other to the back.
	adjusting := false
	proc := windows.NewCallback(func(h, msg, w, l uintptr) uintptr {
		if msg == sysCommand && (w&0xfff0) == minimize {
			return 0
		}
		result, _, _ := call.Call(orig, h, msg, w, l)
		if msg != windowPosChanged || adjusting {
			return result
		}
		adjusting = true
		defer func() { adjusting = false }()
		var name [256]uint16
		current := h
		for i := 0; i < 1024; i++ {
			below, _, _ := next.Call(current, 2) // GW_HWNDNEXT
			if below == 0 || below == h || below == current {
				break
			}
			current = below
			if v, _, _ := visible.Call(below); v == 0 {
				continue
			}
			if v, _, _ := iconic.Call(below); v != 0 {
				continue
			}
			n, _, _ := className.Call(below, uintptr(unsafe.Pointer(&name[0])), uintptr(len(name)))
			switch windows.UTF16ToString(name[:n]) {
			case widgetClass:
				continue
			case "Progman", "WorkerW":
				return result
			}
			position.Call(h, bottom, 0, 0, 0, 0, noMoveSizeActivate)
			break
		}
		return result
	})
	if old, _, err := set.Call(hwnd, wndProc, proc); old == 0 && err != windows.ERROR_SUCCESS {
		log.Print(err)
	}
	position.Call(hwnd, bottom, 0, 0, 0, 0, noMoveSizeActivate|frameChanged|showWindow)
}
