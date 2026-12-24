package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
)

func featureApp(t *testing.T, allowed bool) *App {
	t.Helper()
	var mu sync.Mutex
	vault := map[string]aiEnvelope{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if (r.URL.Path != "/member/access" && r.URL.Path != "/member/ai-config") || r.Method != "POST" {
			t.Error(r.URL.Path)
		}
		if u, p, ok := r.BasicAuth(); !ok || u != "user" || p != "token" {
			t.Error("missing account credentials")
		}
		if r.URL.Path == "/member/ai-config" {
			mu.Lock()
			defer mu.Unlock()
			var q struct {
				Action, Scene string
				Revision      uint32
				Ciphertext    []byte
			}
			if json.NewDecoder(r.Body).Decode(&q) != nil {
				t.Error("bad vault request")
				return
			}
			if !allowed && q.Action != "clear" && q.Action != "version" {
				fmt.Fprint(w, `{"error":"VIP"}`)
				return
			}
			entry := vault[q.Scene]
			if entry.Revision == nil {
				entry.Revision = new(uint32)
			}
			if q.Action != "read" && q.Action != "version" && q.Revision != *entry.Revision {
				fmt.Fprint(w, `{"error":"conflict"}`)
				return
			}
			if q.Action == "write" || q.Action == "clear" {
				*entry.Revision++
				entry.Ciphertext = q.Ciphertext
				vault[q.Scene] = entry
			}
			if q.Action == "read" || q.Action == "prepare" {
				entry.Key = make([]byte, 32)
			}
			json.NewEncoder(w).Encode(entry)
			return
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
