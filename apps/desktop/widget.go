package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// The widget runs its own native event loop. Only the parent owns the task store,
// credentials, reminder loop and cloud connection. Pipes die with the parent.
const widgetMinWidth = 280
const widgetTitle = "小熊日程 · 桌面小组件"
const widgetPrefix = "bear-widget:"

// An ordinary command-line launch must never start an orphan widget.
func fromParent(kind string) bool {
	for _, p := range []*os.File{os.Stdin, os.Stdout} {
		if info, err := p.Stat(); err != nil || info.Mode()&os.ModeNamedPipe == 0 {
			return false
		}
	}
	expected := widgetPrefix + kind + "\n"
	buf := make([]byte, len(expected))
	_, err := io.ReadFull(os.Stdin, buf)
	return err == nil && string(buf) == expected
}

type widgetProcess struct {
	parentClosing bool // guarded by widgetLock; includes logout and remote switch changes
	slot          int
	cmd           *exec.Cmd
	input         io.WriteCloser
	updates       chan string
	done          chan struct{}
}

var widgetLock sync.Mutex
var widgets = make(map[string]*widgetProcess)
var widgetOrder = []string{"task", "calendar", "matrix", "habit", "anniversary"}
var widgetNames = map[string]string{"task": "任务", "calendar": "日历", "matrix": "四象限", "habit": "习惯", "anniversary": "倒数纪念日"}

// The first widget opens at top right regardless of kind. Reuse vacant
// slots without moving existing windows. Caller holds widgetLock.
func freeWidgetSlot() int {
	used := make([]bool, len(widgetOrder))
	for _, w := range widgets {
		used[w.slot] = true
	}
	for i, busy := range used {
		if !busy {
			return i
		}
	}
	return 0
}

func widgetSlot() int {
	n, err := strconv.Atoi(os.Getenv("BEAR_WIDGET_SLOT"))
	if err != nil || n < 0 || n >= len(widgetOrder) {
		return 0
	}
	return n
}

func (a *App) CloseWidget(kind string) {
	widgetLock.Lock()
	w := widgets[kind]
	if w != nil {
		w.parentClosing = true
	}
	widgetLock.Unlock()
	if w != nil {
		w.close()
	}
}
func (w *widgetProcess) close() {
	_ = w.input.Close()
	select {
	case <-w.done:
	case <-time.After(3 * time.Second):
		_ = w.cmd.Process.Kill()
	}
}

func (a *App) ShowWidget(kind string) error {
	if !a.allowed() {
		return errLogin
	}
	if widgetNames[kind] == "" {
		return fmt.Errorf("未知小组件")
	}
	if err := checkDesktopLayer(); err != nil {
		return err
	}
	widgetLock.Lock()
	defer widgetLock.Unlock()
	if widgets[kind] != nil {
		return nil
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	slot := freeWidgetSlot()
	cmd := exec.Command(exe, "--widget", kind)
	cmd.Env = append(os.Environ(), "BEAR_WIDGET_SLOT="+strconv.Itoa(slot))
	input, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	output, err := cmd.StdoutPipe()
	if err != nil {
		input.Close()
		return err
	}
	cmd.Stderr = os.Stderr
	if err = cmd.Start(); err != nil {
		input.Close()
		output.Close()
		return err
	}
	if _, err = fmt.Fprintln(input, widgetPrefix+kind); err != nil {
		input.Close()
		output.Close()
		_ = cmd.Wait()
		return err
	}
	w := &widgetProcess{slot: slot, cmd: cmd, input: input, updates: make(chan string, 1), done: make(chan struct{})}
	widgets[kind] = w
	markWidget(kind, true)
	go w.send()
	go w.read(output, desktopCtx, kind)
	return nil
}
func (w *widgetProcess) send() {
	defer w.input.Close()
	for {
		var msg string
		select {
		case <-w.done:
			return
		case msg = <-w.updates:
		}
		if _, err := fmt.Fprintln(w.input, msg); err != nil {
			return
		}
	}
}
func (w *widgetProcess) read(output io.Reader, c context.Context, kind string) {
	s := bufio.NewScanner(output)
	s.Buffer(make([]byte, 4096), 1024*1024)
	for s.Scan() {
		msg, ok := strings.CutPrefix(s.Text(), widgetPrefix)
		if !ok || !json.Valid([]byte(msg)) {
			continue
		}
		if msg == `{"kind":"open"}` {
			restoreWindow(c)
			continue
		}
		runtime.EventsEmit(c, "widget-action", kind, msg)
	}
	if s.Err() != nil {
		_ = w.cmd.Process.Kill()
	}
	err := w.cmd.Wait()
	widgetLock.Lock()
	if widgets[kind] == w {
		delete(widgets, kind)
		if !exiting.Load() {
			markWidget(kind, false)
		}
	}
	userClosed := err == nil && !w.parentClosing
	close(w.done)
	widgetLock.Unlock()
	if !exiting.Load() {
		runtime.EventsEmit(c, "widget-closed", kind, err != nil, userClosed)
	}
}
func stopWidget() {
	exiting.Store(true)
	widgetLock.Lock()
	var done sync.WaitGroup
	for _, w := range widgets {
		done.Add(1)
		go func() { defer done.Done(); w.close() }()
	}
	widgetLock.Unlock()
	done.Wait()
}

// Coalesce obsolete snapshots, never block the main UI on a stalled child.
func (a *App) UpdateWidget(kind, raw string) {
	widgetLock.Lock()
	defer widgetLock.Unlock()
	if w := widgets[kind]; w != nil && !strings.ContainsAny(raw, "\r\n") && json.Valid([]byte(raw)) {
		select {
		case <-w.updates:
		default:
		}
		w.updates <- raw
	}
}

// WidgetBridge exposes only small commands. There is no second App binding.
type WidgetBridge struct {
	kind  string
	mu    sync.Mutex
	ctx   context.Context
	shown bool
}

// Dispatching size and position separately lets a delayed resize move the
// window back to its old origin. Apply constraints first, then position it.
func (b *WidgetBridge) Place(x, y, width, height int, locked bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.ctx == nil {
		return
	}
	width = max(widgetMinWidth, min(width, 4096))
	height = max(300, min(height, 4096))
	runtime.WindowSetMinSize(b.ctx, widgetMinWidth, 300)
	runtime.WindowSetMaxSize(b.ctx, 4096, 4096)
	runtime.WindowSetSize(b.ctx, width, height)
	if locked {
		runtime.WindowSetMinSize(b.ctx, width, height)
		runtime.WindowSetMaxSize(b.ctx, width, height)
	}
	runtime.WindowSetPosition(b.ctx, x, y)
	if !b.shown {
		showDesktopWidget()
		b.shown = true
	}
}

func (*WidgetBridge) Slot() int      { return widgetSlot() }
func (b *WidgetBridge) Kind() string { return b.kind }

func (*WidgetBridge) Action(raw string) error {
	if len(raw) > 512*1024 || strings.ContainsAny(raw, "\r\n") || !json.Valid([]byte(raw)) {
		return fmt.Errorf("无效的小组件操作")
	}
	_, err := fmt.Fprintln(os.Stdout, widgetPrefix+raw)
	return err
}
func readSnapshots(c context.Context) {
	r := bufio.NewReader(os.Stdin)
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			runtime.Quit(c)
			return
		}
		raw := strings.TrimSpace(line)
		runtime.EventsEmit(c, "widget-data", raw)
	}
}
func runWidget(kind string) error {
	title := widgetTitle
	if kind != "task" {
		title += " · " + widgetNames[kind]
	}
	bridge := &WidgetBridge{kind: kind}
	o := &options.App{
		Title: title, Width: widgetMinWidth, Height: 530, MinWidth: widgetMinWidth, MinHeight: 300, StartHidden: true, Frameless: true, BackgroundColour: options.NewRGBA(0, 0, 0, 0),
		AssetServer: &assetserver.Options{Assets: assets}, Bind: []interface{}{bridge},
		OnDomReady: func(c context.Context) {
			decorate(c, title)
			bridge.mu.Lock()
			bridge.ctx = c
			bridge.mu.Unlock()
			go readSnapshots(c)
		},
	}
	platformOptions(o, false)
	return wails.Run(o)
}
