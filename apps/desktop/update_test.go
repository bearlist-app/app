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

type updateTransport func(*http.Request) (*http.Response, error)

func (f updateTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestUpdateMirror(t *testing.T) {
	const base = "https://site.example.org/updates/"
	const payload = "verified installer"
	pub, key, _ := ed25519.GenerateKey(rand.Reader)
	m := release.Manifest{Version: "100.1.2", Platform: target, SHA256: fmt.Sprintf("%x", sha256.Sum256([]byte(payload)))}
	if err := m.Sign(key); err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(m)
	link := "https://cdn.example.org/releases/" + target + "/id/" + m.Filename()
	for _, tc := range []struct {
		name, header, mirror, origin, want string
		fail                               bool
	}{
		{"fast", link, payload, "", "M", false},
		{"old-site", "", "", payload, "O", false},
		{"invalid", "http://cdn.example.org/" + m.Filename(), "", payload, "O", false},
		{"network", link, "error", payload, "MO", false},
		{"redirect", link, "redirect", payload, "MO", false},
		{"missing", link, "missing", payload, "MO", false},
		{"corrupt", link, "bad", payload, "MO", false},
		{"both bad", link, "bad", "bad", "MO", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := ""
			tr := updateTransport(func(r *http.Request) (*http.Response, error) {
				w := httptest.NewRecorder()
				switch r.URL.String() {
				case base + target + ".json":
					w.Header().Set("X-BearList-Update-URL", tc.header)
					w.Write(b)
				case link:
					calls += "M"
					switch tc.mirror {
					case "error":
						return nil, fmt.Errorf("unavailable")
					case "redirect":
						http.Redirect(w, r, "https://other.example.org/", 302)
					case "missing":
						http.NotFound(w, r)
					default:
						fmt.Fprint(w, tc.mirror)
					}
				case base + m.Filename():
					calls += "O"
					fmt.Fprint(w, tc.origin)
				default:
					t.Fatalf("unexpected request %s", r.URL)
				}
				return w.Result(), nil
			})
			var u updater
			dir := t.TempDir()
			version, err := u.checkWithTransport(base, dir, pub, tr)
			files, _ := os.ReadDir(dir)
			if calls != tc.want || (err != nil) != tc.fail {
				t.Fatalf("requests %q, error %v", calls, err)
			}
			if tc.fail {
				if len(files) != 0 || u.ready.Version != "" {
					t.Fatal("invalid update retained")
				}
				return
			}
			if version != m.Version || len(files) != 1 || u.ready.Version != m.Version {
				t.Fatal("missing installer")
			}
			if _, err = u.checkWithTransport(base, dir, pub, tr); err != nil || calls != tc.want {
				t.Fatal("cache missed")
			}
		})
	}
	for _, bad := range []string{"https://localhost", "https://127.0.0.1", "https://bad.local", "https://a@cdn.org", "https://cdn.org:444", "https://cdn.org/a/..", "https://cdn.org/%2E%2E", "https://cdn.org/?x=", "https://cdn.org/#"} {
		if validMirror(base, bad+"/"+m.Filename(), m.Filename()) {
			t.Error(bad)
		}
	}
	if validMirror(base, link+".exe", m.Filename()) || validMirror("http://127.0.0.1/", link, m.Filename()) {
		t.Fatal("untrusted hint")
	}
}
