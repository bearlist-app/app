package main

import (
	"bearlist/internal/release"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestVerifiedInstaller(t *testing.T) {
	pub, key, _ := ed25519.GenerateKey(rand.Reader)
	const payload = "installer fixture"
	m := release.Manifest{Version: "100.1.2", Platform: target, SHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(payload)))}
	if e := m.Sign(key); e != nil {
		t.Fatal(e)
	}
	test := func(t *testing.T, manifest release.Manifest, data string, wantErr bool) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/" + target + ".json":
				json.NewEncoder(w).Encode(manifest)
			case "/" + m.Filename():
				fmt.Fprint(w, data)
			default:
				http.NotFound(w, r)
			}
		}))
		defer server.Close()
		var u updater
		dir := t.TempDir()
		version, e := u.check(server.URL+"/", dir, pub)
		if wantErr {
			entries, _ := os.ReadDir(dir)
			if e == nil || version != "" || len(entries) != 0 || u.ready.Version != "" {
				t.Fatal("accepted invalid update")
			}
			return
		}
		if e != nil || version != m.Version {
			t.Fatal(version, e)
		}
		b, e := os.ReadFile(filepath.Join(dir, m.Filename()))
		if e != nil || string(b) != payload {
			t.Fatal(e)
		}
	}
	test(t, m, payload, false)
	test(t, m, "corrupt", true)
	modified := m
	modified.Version = "100.1.3"
	test(t, modified, payload, true)
	modified.Platform = "linux-arm64"
	if target == modified.Platform {
		modified.Platform = "windows-amd64"
	}
	if err := modified.Sign(key); err != nil {
		t.Fatal(err)
	}
	test(t, modified, payload, true)
	if m.NewerThan("100.1.2") || m.NewerThan("100.1.10") || !m.NewerThan("99.12.13") {
		t.Fatal("version comparison")
	}
	if (release.Manifest{Version: "../secret", Platform: target}).Filename() != "" {
		t.Fatal("unsafe path")
	}
}
