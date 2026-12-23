package main

import (
	"context"
	"sync/atomic"

	"fyne.io/systray"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

var trayReady, exiting atomic.Bool

func restoreWindow(ctx context.Context) {
	runtime.WindowShow(ctx)
	runtime.WindowUnminimise(ctx)
}
func closeToTray(ctx context.Context) bool {
	if exiting.Load() {
		return false
	}
	if !trayReady.Load() || !canHide() {
		widgetLock.Lock()
		visible := len(widgets) > 0
		widgetLock.Unlock()
		// Without a working panel keep a way back to a running widget.
		if visible {
			runtime.WindowMinimise(ctx)
		}
		return visible
	}
	runtime.WindowHide(ctx)
	return true
}
func stopTray(context.Context) {
	if trayReady.Swap(false) {
		finishTray()
	}
}

var widgetButtons = map[string]*systray.MenuItem{}

// Called with widgetLock held.
func markWidget(kind string, on bool) {
	if b := widgetButtons[kind]; b != nil {
		if on {
			b.Check()
		} else {
			b.Uncheck()
		}
	}
}
func runTray(ctx context.Context) {
	startTray(func() {
		systray.SetIcon(trayIcon)
		systray.SetTooltip("小熊日程 · 单击打开，右键显示菜单")
		systray.SetOnTapped(func() { go restoreWindow(ctx) })
		show := systray.AddMenuItem("打开小熊日程", "")
		add := systray.AddMenuItem("新建任务", "")
		group := systray.AddMenuItem("桌面小组件", "勾选以打开，再次点击关闭")
		widgetLock.Lock()
		for _, kind := range widgetOrder {
			item := group.AddSubMenuItemCheckbox(widgetNames[kind], "", widgets[kind] != nil)
			widgetButtons[kind] = item
			go func() {
				for {
					select {
					case <-ctx.Done():
						return
					case <-item.ClickedCh:
						runtime.EventsEmit(ctx, "tray-widget", kind)
					}
				}
			}()
		}
		widgetLock.Unlock()
		systray.AddSeparator()
		quit := systray.AddMenuItem("退出小熊日程", "关闭所有小组件，停止后台提醒和同步")
		trayReady.Store(true)
		go func() {
			for {
				select {
				case <-ctx.Done():
					return
				case <-show.ClickedCh:
					restoreWindow(ctx)
				case <-add.ClickedCh:
					restoreWindow(ctx)
					runtime.EventsEmit(ctx, "tray-new")
				case <-quit.ClickedCh:
					exiting.Store(true)
					runtime.Quit(ctx)
					return
				}
			}
		}()
	})
}
