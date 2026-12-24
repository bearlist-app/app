package main

import (
	"sync/atomic"
	"unsafe"
)

var (
	mainHandle     atomic.Uintptr
	clientRect     = user32.NewProc("GetClientRect")
	clientOrigin   = user32.NewProc("ClientToScreen")
	nearestMonitor = user32.NewProc("MonitorFromWindow")
	monitorInfo    = user32.NewProc("GetMonitorInfoW")
	isMaximized    = user32.NewProc("IsZoomed")
	isMinimized    = user32.NewProc("IsIconic")
)

type screenRect struct{ left, top, right, bottom int32 }

func visibleHeight(top, height, workTop, workBottom int32, maximized bool) int32 {
	// Keep an ordinary restored window intact when dragged between monitors.
	if !maximized && height <= workBottom-workTop {
		return height
	}
	return max(0, min(height, workBottom-max(top, workTop)))
}

// VisibleClientHeight returns physical pixels. Use the client origin, excluding
// the title bar, and the current monitor's work area, excluding the taskbar.
func (*App) VisibleClientHeight() int32 {
	h := mainHandle.Load()
	if h == 0 {
		return 0
	}
	if minimized, _, _ := isMinimized.Call(h); minimized != 0 {
		return 0
	}
	var rect screenRect
	var origin struct{ x, y int32 }
	var info struct {
		size          uint32
		monitor, work screenRect
		flags         uint32
	}
	info.size = uint32(unsafe.Sizeof(info))
	monitor, _, _ := nearestMonitor.Call(h, 2) // MONITOR_DEFAULTTONEAREST
	if monitor == 0 {
		return 0
	}
	if ok, _, _ := monitorInfo.Call(monitor, uintptr(unsafe.Pointer(&info))); ok == 0 {
		return 0
	}
	if ok, _, _ := clientRect.Call(h, uintptr(unsafe.Pointer(&rect))); ok == 0 {
		return 0
	}
	if ok, _, _ := clientOrigin.Call(h, uintptr(unsafe.Pointer(&origin))); ok == 0 {
		return 0
	}
	maximized, _, _ := isMaximized.Call(h)
	return visibleHeight(origin.y, rect.bottom-rect.top, info.work.top, info.work.bottom, maximized != 0)
}
