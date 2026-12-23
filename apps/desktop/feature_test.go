package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

func featureApp(t *testing.T, allowed bool) *App {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/member/access" || r.Method != "POST" {
			t.Error(r.URL.Path)
		}
		if u, p, ok := r.BasicAuth(); !ok || u != "user" || p != "token" {
			t.Error("missing account credentials")
		}
		fmt.Fprintf(w, `{"allowed":{"assistant":%t,"integrations":%t}}`, allowed, allowed)
	}))
	t.Cleanup(srv.Close)
	app := &App{dir: t.TempDir(), auth: &loginSession{}}
	app.auth.current.Store(&signedIn{config: config{URL: srv.URL + "/bearlist.json", User: "user", Password: "token"}, dir: app.dir})
	return app
}
func TestFreeAccountExternalServices(t *testing.T) {
	a := featureApp(t, false)
	if a.SetAI("https://api.example.com", "chat", "", "key") == nil || a.SetService("calendar", "https://calendar.example.com") == nil {
		t.Fatal("enabled restricted service")
	}
	if _, err := a.AIModels("https://api.example.com", "key"); err == nil {
		t.Fatal("models allowed")
	}
	if _, err := a.TranscribeAI("", "webm", ""); err == nil {
		t.Fatal("transcription allowed")
	}
	if _, err := a.AskAI("", "tasks", ""); err == nil {
		t.Fatal("assistant allowed")
	}
	if a.SetAI("", "", "", "") != nil || a.SetService("calendar", "") != nil {
		t.Fatal("cannot remove credentials")
	}
}
