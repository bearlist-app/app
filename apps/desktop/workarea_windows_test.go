package main

import "testing"

func TestVisibleClientHeight(t *testing.T) {
	for _, c := range []struct {
		top, height, workTop, bottom, want int32
		maximized                          bool
	}{
		{34, 1566, 0, 1528, 1494, true},       // 150% with a bottom taskbar
		{34, 1494, 0, 1528, 1494, true},       // already fitted
		{900, 840, 0, 1528, 840, false},       // dragged across monitors
		{-1566, 1566, -1600, -72, 1494, true}, // monitor above primary
		{1600, 840, 0, 1528, 0, true},
		{34, 1566, 0, 1528, 1494, false}, // oversized restored window
	} {
		if got := visibleHeight(c.top, c.height, c.workTop, c.bottom, c.maximized); got != c.want {
			t.Errorf("%+v: got %d", c, got)
		}
	}
}
