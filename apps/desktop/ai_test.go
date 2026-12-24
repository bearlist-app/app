package main

import (
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestAIModels(t *testing.T) {
	app := featureApp(t, true)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" || r.URL.Path != "/v1/models" || r.Header.Get("Authorization") != "Bearer test-only" {
			t.Error("unexpected discovery request")
		}
		io.WriteString(w, `{"data":[{"id":"z"},{"id":"a"},{"id":"z"},{"id":""}]}`)
	}))
	defer server.Close()
	base := server.URL + "/v1"
	if err := app.SetAI(base, "old", "asr", "test-only"); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"", "test-only"} {
		models, err := app.AIModels(base+"/", key)
		if err != nil || strings.Join(models, ",") != "a,z" {
			t.Fatal(models, err)
		}
	}
	if _, err := app.AIModels(server.URL+"/other", ""); err == nil {
		t.Fatal("credential reuse across endpoints")
	}
	if err := app.SetAIModel(server.URL, "z"); err == nil {
		t.Fatal("saved endpoint changed")
	}
	if err := app.SetAIModel(base, "z"); err != nil {
		t.Fatal(err)
	}
	c, err := app.readAI()
	if err != nil || c.Chat != "z" || c.Audio != "asr" || c.Key != "test-only" {
		t.Fatal("model switch lost config")
	}
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, base+"/models", http.StatusTemporaryRedirect)
	}))
	defer other.Close()
	if _, err := app.AIModels(other.URL, "test-only"); err == nil {
		t.Fatal("followed redirect")
	}
}

func TestAIIntegration(t *testing.T) {
	const key = "test-key-never-expose"
	app := featureApp(t, true)
	for _, bad := range []string{"http://example.org", "https://example.org?a=1", "https://me:pass@example.org", "https://example.org/#abc"} {
		if app.SetAI(bad, "chat", "", key) == nil {
			t.Fatal("bad URL", bad)
		}
	}
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+key || r.Method != "POST" {
			t.Error("request auth or method")
		}
		switch r.URL.Path {
		case "/v1/chat/completions":
			var input struct {
				Model    string
				Messages []struct{ Content string }
			}
			if json.NewDecoder(r.Body).Decode(&input) != nil || input.Model != "chat" || len(input.Messages) != 2 || input.Messages[1].Content != "准备周会" || !strings.Contains(input.Messages[0].Content, "提取") {
				t.Error("chat input")
			}
			io.WriteString(w, `{"choices":[{"message":{"content":"周会摘要"}}]}`)
		case "/v1/audio/transcriptions":
			f, info, err := r.FormFile("file")
			if err != nil {
				t.Error(err)
				return
			}
			defer f.Close()
			b, err := io.ReadAll(f)
			if err != nil || string(b) != "sample-audio" || info.Filename != "recording.webm" || r.FormValue("model") != "asr" {
				t.Error("wrong multipart data")
			}
			io.WriteString(w, `{"text":"准备周会"}`)
		default:
			http.Error(w, "unknown", 404)
		}
	}))
	defer service.Close()
	base := service.URL + "/v1"
	if err := app.SetAI(base+"/", "chat", "asr", key); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(app.dir, "assistant.dat")); !os.IsNotExist(err) {
		t.Fatal("new key persisted on desktop")
	}
	public, err := app.AISettings()
	if err != nil || strings.Join(public, "|") != base+"|chat|asr" {
		t.Fatal(public, err)
	}
	if _, err = app.AskAI(base+"changed", "summary", "准备周会"); err == nil {
		t.Fatal("address changed")
	}
	if _, err = app.TranscribeAI(base, "webm", "bad"); err == nil {
		t.Fatal("invalid recording")
	}
	message, err := app.TranscribeAI(base, "webm", base64.StdEncoding.EncodeToString([]byte("sample-audio")))
	if err != nil || message != "准备周会" {
		t.Fatal(message, err)
	}
	reply, err := app.AskAI(base, "summary", message)
	if err != nil || reply != "周会摘要" {
		t.Fatal(reply, err)
	}
	if err = app.SetAI("", "", "", ""); err != nil {
		t.Fatal(err)
	}
	if _, err = app.readAI(); !os.IsNotExist(err) {
		t.Fatal("settings not removed", err)
	}
}

func TestAssistantScenes(t *testing.T) {
	a := featureApp(t, true)
	const url = "https://api.example.org/v1"
	if err := a.SetAI(url, "plan", "legacy", "old"); err != nil {
		t.Fatal(err)
	}
	if c, err := a.readScene("tasks"); err != nil || c.Audio != "legacy" {
		t.Fatal("legacy settings lost")
	}
	for _, mode := range []string{"tasks", "summary"} {
		if err := a.SaveScene(mode, url, mode, "asr", mode, false); err != nil {
			t.Fatal(err)
		}
	}
	if a.SaveScene("tasks", "https://another.example.org", "m", "asr", "", true) == nil || a.SaveScene("../bad", url, "m", "asr", "key", false) == nil {
		t.Fatal("untrusted scene")
	}
	for _, mode := range []string{"plan", "tasks", "summary"} {
		c, err := a.readScene(mode)
		if err != nil || c.Chat != mode || (mode != "plan" && c.Key != mode) {
			t.Fatal("scene overwritten", mode)
		}
	}
	if err := a.SaveScene("tasks", "", "", "", "", false); err != nil {
		t.Fatal(err)
	}
	if c, err := a.readScene("tasks"); err != nil || c != (aiSettings{}) {
		t.Fatal("cleared scene reused credentials", err)
	}
}

func TestAIConfigSyncLegacyAndSecondDevice(t *testing.T) {
	a := featureApp(t, true)
	second := &App{dir: t.TempDir(), auth: &loginSession{}}
	second.auth.current.Store(&signedIn{config: a.aiSession().config, dir: second.dir})
	original := aiSettings{"https://example.org/v1", "text", "speech", "fake-token-for-test"}
	raw, _ := json.Marshal(original)
	data, err := protect(raw, true)
	if err != nil {
		t.Fatal(err)
	}
	old := filepath.Join(a.dir, sceneFile("tasks"))
	if err = os.WriteFile(old, data, 0600); err != nil {
		t.Fatal(err)
	}
	fields, err := a.SyncedScene("tasks")
	if err != nil || len(fields) != 6 || fields[5] != "saved" || fields[4] != "local" || fields[3] != "0" || strings.Contains(strings.Join(fields, ","), original.Key) {
		t.Fatal("unexpected legacy metadata", err)
	}
	if v, err := second.SyncedScene("tasks"); err != nil || v[0] != "" {
		t.Fatal("uploaded before confirmation", err)
	}
	if _, err := a.AccountRequest("", "member/ai-config", "{}"); err == nil {
		t.Fatal("key accessible through generic bridge")
	}
	if err = a.SaveSyncedScene("tasks", original.URL, original.Chat, original.Audio, "", true, fields[3]); err != nil {
		t.Fatal(err)
	}
	if _, err = os.Stat(old); !os.IsNotExist(err) {
		t.Fatal("legacy copy retained")
	}
	if got, err := second.readScene("tasks"); err != nil || got != original {
		t.Fatal("second device failed", err)
	}
	if v, err := second.SyncedScene("tasks"); err != nil || len(v) != 6 || v[4] != "cloud" || v[5] != "saved" || strings.Contains(strings.Join(v, ","), original.Key) {
		t.Fatal("unexpected cloud credential metadata", err)
	}
	if err = second.SaveSyncedScene("tasks", original.URL, "updated", original.Audio, "", true, "1"); err != nil {
		t.Fatal(err)
	}
	if err = a.SaveSyncedScene("tasks", "", "", "", "", false, "1"); err == nil {
		t.Fatal("stale clear allowed")
	}
	if got, err := a.readScene("tasks"); err != nil || got.Chat != "updated" || got.Key != original.Key {
		t.Fatal("refresh failed", err)
	}
	if err = second.SaveSyncedScene("tasks", "", "", "", "", false, "2"); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(old, data, 0600); err != nil {
		t.Fatal(err)
	}
	if got, err := a.readScene("tasks"); err != nil || got.URL != "" {
		t.Fatal("deleted record resurrected", err)
	}
	second.auth.current.Store(nil)
	if _, err = second.SyncedScene("tasks"); err == nil {
		t.Fatal("logged-out access")
	}
}
