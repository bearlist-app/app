package main

/*
#cgo pkg-config: gtk+-3.0
#cgo LDFLAGS: -ldl
#include <gtk/gtk.h>
#include <gdk/gdkwayland.h>
#include <dlfcn.h>
#include <stdlib.h>

// X11 honors the hints below. On Wayland a regular toplevel cannot be
// kept below applications. Load the GTK3 layer-shell ABI only on Wayland.
static gint layerUnavailable;
static gboolean useLayerShell;

// GtkWindow freezes painting during a resize until GDK confirms the size.
// A layer surface gets its configure through layer-shell instead of xdg.
// Let GTK finish the pending resize with the actual allocated dimensions.
static void configureLayer(GtkWidget *widget, gpointer data) {
 GdkWindow *win=gtk_widget_get_window(widget);
 if (!win || !gtk_widget_get_mapped(widget)) return;
 GdkEvent *event=gdk_event_new(GDK_CONFIGURE);
 event->configure.window=g_object_ref(win);
 event->configure.send_event=TRUE;
 event->configure.width=gdk_window_get_width(win);
 event->configure.height=gdk_window_get_height(win);
 gtk_widget_event(widget,event);
 gdk_event_free(event);
}

static gboolean initLayer(GtkWindow *w, int slot) {
 void *lib=dlopen("libgtk-layer-shell.so.0",RTLD_NOW|RTLD_LOCAL);
 if (!lib) return FALSE;
 guint (*version)(void)=dlsym(lib,"gtk_layer_get_protocol_version");
 void (*init)(GtkWindow*)=dlsym(lib,"gtk_layer_init_for_window");
 void (*layer)(GtkWindow*,int)=dlsym(lib,"gtk_layer_set_layer");
 void (*keyboard)(GtkWindow*,int)=dlsym(lib,"gtk_layer_set_keyboard_mode");
 void (*anchor)(GtkWindow*,int,gboolean)=dlsym(lib,"gtk_layer_set_anchor");
 void (*margin)(GtkWindow*,int,int)=dlsym(lib,"gtk_layer_set_margin");
 if (!version || !init || !layer || !keyboard || !anchor || !margin || version()<4) return FALSE;
 if (slot<0) return TRUE; // check capabilities only in the main process
 enum { LEFT, RIGHT, TOP, BOTTOM };
 enum { LAYER_BOTTOM=1, KEYBOARD_ON_DEMAND=2 };
 init(w);
 g_signal_connect_after(w,"check-resize",G_CALLBACK(configureLayer),NULL);
 layer(w,LAYER_BOTTOM);
 keyboard(w,KEYBOARD_ON_DEMAND);
 int x=slot%2 ? LEFT : RIGHT;
 int y=slot>=2 && slot<4 ? BOTTOM : TOP;
 anchor(w,y,TRUE);
 margin(w,y,24);
 if (slot!=4) {
   anchor(w,x,TRUE);
   margin(w,x,20);
 }
 return TRUE;
}

// Wails adds a GtkBox before realizing the toplevel. A layer surface has
// to be selected here, before GTK assigns the normal xdg-toplevel role.
static gboolean prepareWindow(GSignalInvocationHint *hint, guint n,
 const GValue *args, gpointer data) {
 GtkWidget *widget=g_value_get_object(args);
 if (!GTK_IS_WINDOW(widget) || gtk_window_get_window_type(GTK_WINDOW(widget))!=GTK_WINDOW_TOPLEVEL)
   return TRUE;
 if (GDK_IS_WAYLAND_DISPLAY(gtk_widget_get_display(widget))) {
   int slot=GPOINTER_TO_INT(data);
   if (!initLayer(GTK_WINDOW(widget),slot)) {
     g_atomic_int_set(&layerUnavailable,1);
     if (slot>=0) { g_printerr("No Wayland desktop layer for widget\n"); exit(EXIT_FAILURE); }
   } else if (slot>=0) useLayerShell=TRUE;
 }
 return FALSE; // remove this one-shot hook
}
static void watchToplevel(int slot) {
 gpointer klass=g_type_class_ref(GTK_TYPE_CONTAINER);
 g_signal_add_emission_hook(g_signal_lookup("add",GTK_TYPE_CONTAINER),0,
                            prepareWindow,GINT_TO_POINTER(slot),NULL);
 g_type_class_unref(klass);
}
static int missingDesktopLayer(void) { return g_atomic_int_get(&layerUnavailable); }

// Each widget owns its GTK loop. Apply the hints before mapping the window.
static gboolean presentDesktopWidget(gpointer unused) {
 GList *windows=gtk_window_list_toplevels();
 for(GList *it=windows;it;it=it->next) {
   GtkWindow *w=GTK_WINDOW(it->data);
   const gchar *title=gtk_window_get_title(w);
   if (!title || !g_str_has_prefix(title,"小熊清单 · 桌面小组件")) continue;
   if (useLayerShell) {
     gtk_widget_show(GTK_WIDGET(w));
     break;
   }
   gtk_widget_hide(GTK_WIDGET(w));
   gtk_window_set_type_hint(w,GDK_WINDOW_TYPE_HINT_DESKTOP);
   gtk_window_set_keep_below(w,TRUE);
   gtk_window_set_skip_taskbar_hint(w,TRUE);
   gtk_window_set_skip_pager_hint(w,TRUE);
   gtk_window_set_focus_on_map(w,FALSE);
   gtk_widget_show(GTK_WIDGET(w));
   break;
 }
 g_list_free(windows);
 return G_SOURCE_REMOVE;
}
static void showOnDesktop(void) {
 g_idle_add(presentDesktopWidget,NULL);
}
*/
import "C"

import (
	"errors"
	"os"
	"slices"

	"fyne.io/systray"
	"github.com/godbus/dbus/v5"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/linux"
)

func platformOptions(o *options.App, main bool) {
	slot := -1
	if !main {
		// runWidget is reached only after main validates --widget and its kind.
		slot = slices.Index(widgetOrder, os.Args[2])
		// A layer surface must not be unmapped mid-way through its initial configure.
		backend := os.Getenv("GDK_BACKEND")
		if backend == "wayland" || backend == "" && os.Getenv("XDG_SESSION_TYPE") == "wayland" {
			o.StartHidden = false
		}
	}
	C.watchToplevel(C.int(slot))
	o.Linux = &linux.Options{Icon: trayIcon, WindowIsTranslucent: !main, ProgramName: "bearlist", WebviewGpuPolicy: linux.WebviewGpuPolicyNever}
}
func checkDesktopLayer() error {
	if C.missingDesktopLayer() != 0 {
		return errors.New("无法使用桌面层。请安装 libgtk-layer-shell0 并使用支持 layer-shell v4 的 Wayland 桌面，或切换到 X11")
	}
	return nil
}
func canHide() bool {
	c, err := dbus.SessionBus()
	if err != nil {
		return false
	}
	host := c.Object("org.kde.StatusNotifierWatcher", "/StatusNotifierWatcher")
	v, err := host.GetProperty("org.kde.StatusNotifierWatcher.IsStatusNotifierHostRegistered")
	return err == nil && v.Value() == true
}
func startTray(ready func()) { systray.Run(ready, nil) }
func finishTray()            { systray.Quit() }

func showDesktopWidget() { C.showOnDesktop() }
