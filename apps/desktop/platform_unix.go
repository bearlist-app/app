//go:build darwin || linux

package main

import (
	"context"
	_ "embed"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

//go:embed resources/icon.png
var trayIcon []byte

func setupProcess()                              {}
func decorate(ctx context.Context, title string) { runtime.WindowSetTitle(ctx, title) }
