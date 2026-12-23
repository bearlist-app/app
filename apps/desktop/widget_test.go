package main

import (
	"strings"
	"testing"
)

func TestWidgetSnapshots(t *testing.T) {
	w := &widgetProcess{updates: make(chan string, 1)}
	widgets["task"] = w
	defer func() { delete(widgets, "task") }()
	a := &App{}
	if a.ShowWidget("unknown") == nil {
		t.Fatal("unexpected kind")
	}
	if err := a.ShowWidget("task"); err != nil || widgets["task"] != w {
		t.Fatal("duplicate open must leave the existing desktop widget alone")
	}
	a.UpdateWidget("habit", "{}")
	if len(w.updates) != 0 {
		t.Fatal("snapshot leaked to other widget")
	}
	a.UpdateWidget("task", `{"page":"today"}`)
	a.UpdateWidget("task", `{"page":"habit"}`)
	a.UpdateWidget("task", "focus")
	a.UpdateWidget("task", "{\n}")
	if got := <-w.updates; got != `{"page":"habit"}` {
		t.Fatal(got)
	}
	b := &WidgetBridge{}
	for _, bad := range []string{"bad", "{}\n{}", strings.Repeat("x", 1024*1024)} {
		if b.Action(bad) == nil {
			t.Fatal("invalid message accepted")
		}
	}
}
func TestRejectDamagedSecrets(t *testing.T) {
	raw, err := protect([]byte("bear-qa"), true)
	if err != nil {
		t.Fatal(err)
	}
	raw[len(raw)-1] ^= 0xff
	if _, err = protect(raw, false); err == nil {
		t.Fatal("corrupt data accepted")
	}
}

func TestWidgetSlots(t *testing.T) {
	original := widgets
	defer func() { widgets = original }()
	widgets = make(map[string]*widgetProcess)
	for i, kind := range widgetOrder {
		slot := freeWidgetSlot()
		if slot != i {
			t.Fatalf("slot %d for %s", slot, kind)
		}
		widgets[kind] = &widgetProcess{slot: slot}
	}
	delete(widgets, "task")
	if freeWidgetSlot() != 0 {
		t.Fatal("top right should be available")
	}
	for _, v := range []string{"-1", "5", "bad", ""} {
		t.Setenv("BEAR_WIDGET_SLOT", v)
		if widgetSlot() != 0 {
			t.Fatal(v)
		}
	}
}
