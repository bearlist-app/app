package main

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
)

func TestRememberDevice(t *testing.T) {
	dir := t.TempDir()
	fresh := func() *App { return &App{dir: dir, auth: &loginSession{}} }
	token := "remember-" + strings.Repeat("a", 64)
	var status atomic.Int32
	status.Store(200)
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, p, _ := r.BasicAuth()
		if user != "test" || p != token || r.URL.Path != "/account" {
			t.Error("unexpected login")
		}
		w.WriteHeader(int(status.Load()))
		w.Write([]byte("{\"user\":\"test\",\"service\":\"bearlist\"}"))
	}))
	defer s.Close()
	t.Setenv("BEAR_CLIENT_URL", s.URL)
	a := fresh()
	if a.LoginRemembered("test", "plaintext") == nil {
		t.Fatal("password accepted")
	}
	if err := a.LoginRemembered("test", token); err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(a.savedSession())
	if err != nil || bytes.Contains(b, []byte(token)) {
		t.Fatal("expected encrypted state")
	}
	t.Setenv("BEAR_CLIENT_URL", s.URL+"/other")
	if fresh().ResumeLogin() {
		t.Fatal("changed server")
	}
	t.Setenv("BEAR_CLIENT_URL", s.URL)
	status.Store(503)
	if fresh().ResumeLogin() {
		t.Fatal("unverified login")
	}
	status.Store(200)
	restored := fresh()
	if !restored.ResumeLogin() || restored.profileDir() != a.profileDir() {
		t.Fatal("restore failed")
	}
	if restored.Logout() != nil || fresh().ResumeLogin() {
		t.Fatal("logout")
	}
	if err := fresh().LoginRemembered("test", token); err != nil {
		t.Fatal(err)
	}
	status.Store(401)
	if fresh().ResumeLogin() {
		t.Fatal("revoked")
	}
	status.Store(200)
	if fresh().ResumeLogin() {
		t.Fatal("revoked state left behind")
	}
	if err := fresh().Login("", "test", token); err != nil || fresh().ResumeLogin() {
		t.Fatal("opt-out")
	}
}
