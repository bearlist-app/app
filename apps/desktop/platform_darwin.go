package main

/*
#cgo CFLAGS: -fblocks -x objective-c
#cgo LDFLAGS: -framework Cocoa -framework CoreGraphics -framework UniformTypeIdentifiers
#import <Cocoa/Cocoa.h>
#import <CoreGraphics/CoreGraphics.h>
#include <dispatch/dispatch.h>
extern void nativeStart(void);
static void startOnMain(void) {
 dispatch_async(dispatch_get_main_queue(), ^{nativeStart();});
}
static void showOnDesktop(void) {
 dispatch_async(dispatch_get_main_queue(), ^{
   [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
   for(NSWindow *w in [NSApp windows]) {
     if(![[w title] hasPrefix:@"小熊清单 · 桌面小组件"])continue;
     [w setLevel:CGWindowLevelForKey(kCGDesktopIconWindowLevelKey)+1];
     [w setCollectionBehavior:NSWindowCollectionBehaviorCanJoinAllSpaces |
        NSWindowCollectionBehaviorStationary | NSWindowCollectionBehaviorIgnoresCycle];
     [w setExcludedFromWindowsMenu:YES];
     [w orderFrontRegardless];
     break;
   }
 });
}
*/
import "C"
import (
	"fyne.io/systray"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/mac"
)

func platformOptions(o *options.App, main bool) {
	o.Mac = &mac.Options{About: &mac.AboutInfo{Title: "小熊清单", Icon: trayIcon}, DisableEscapeExitsFullscreen: true}
	// The red button hides the main window. Cmd+Q still terminates the app.
	o.Mac.WebviewIsTransparent = !main
	o.Mac.WindowIsTranslucent = !main
	o.HideWindowOnClose = main
	o.OnBeforeClose = nil
}
func canHide() bool { return true }
func startTray(ready func()) {
	// Wails owns NSApplication. Attach the status item on the Cocoa main queue.
	systray.Register(ready, nil)
	C.startOnMain()
}

// Wails has already stopped the Cocoa loop when OnShutdown runs.
func finishTray() {}

func showDesktopWidget()       { C.showOnDesktop() }
func checkDesktopLayer() error { return nil }
