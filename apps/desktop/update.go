package main

import (
	"bearlist/frontend"
	"bearlist/internal/release"
	"bearlist/internal/syncdb"
	"crypto/ed25519"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	wails "github.com/wailsapp/wails/v2/pkg/runtime"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"
)

//go:embed update.pub
var updateKey string

// The download site may be hosted separately from the account API.
var releaseUpdateURL string

const target = runtime.GOOS + "-" + runtime.GOARCH

type updater struct {
	mu    sync.Mutex
	ready release.Manifest
}

var errUpdate = errors.New("更新验证失败，请稍后重试")

func (a *App) CheckUpdate() (string, error) {
	pk, e := base64.StdEncoding.DecodeString(strings.TrimSpace(updateKey))
	if e != nil {
		return "", errUpdate
	}
	server := releaseUpdateURL
	if server == "" {
		server = cloudURL()
	}
	if !strings.Contains(server, "://") {
		server = "https://" + server
	}
	if syncdb.ValidateURL(server+"/bearlist.json") != nil {
		return "", errUpdate
	}
	return a.updates.check(server+"/updates/", filepath.Join(a.dir, "updates"), pk)
}

func (u *updater) check(base, dir string, pk ed25519.PublicKey) (string, error) {
	return u.checkWithTransport(base, dir, pk, nil)
}

func (u *updater) checkWithTransport(base, dir string, pk ed25519.PublicKey, transport http.RoundTripper) (string, error) {
	u.mu.Lock()
	defer u.mu.Unlock()
	client := http.Client{Transport: transport, Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, err := client.Get(base + target + ".json")
	if err != nil {
		return "", errors.New("无法连接更新服务")
	}
	defer resp.Body.Close()
	if resp.StatusCode == 404 {
		return "", nil
	}
	if resp.StatusCode != 200 {
		return "", errors.New("更新服务暂时不可用")
	}
	var m release.Manifest
	b, err := io.ReadAll(io.LimitReader(resp.Body, 4097))
	if err != nil || len(b) > 4096 || json.Unmarshal(b, &m) != nil || !m.Verify(pk, target) {
		return "", errUpdate
	}
	if !m.NewerThan(frontend.Version()) {
		return "", nil
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		return "", err
	}
	path := filepath.Join(dir, m.Filename())
	if hash, e := release.Hash(path); e != nil || hash != m.SHA256 {
		// The optional header is a transport hint only. Both routes must match the signed hash.
		link := resp.Header.Get("X-BearList-Update-URL")
		client.Timeout = 2 * time.Minute
		if !validMirror(base, link, m.Filename()) || download(&client, link, dir, m) != nil {
			client.Timeout = 10 * time.Minute
			if err = download(&client, base+m.Filename(), dir, m); err != nil {
				return "", err
			}
		}
	}
	u.ready = m
	return m.Version, nil
}

var mirrorDomain = regexp.MustCompile(`^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$`)

func validMirror(base, link, filename string) bool {
	if !strings.HasPrefix(base, "https://") || link == "" || len(link) > 2048 ||
		link == base+filename || strings.ContainsAny(link, "?#\\") {
		return false
	}
	u, err := url.Parse(link)
	if err != nil || u.Scheme != "https" || u.User != nil || len(u.Host) > 253 ||
		!mirrorDomain.MatchString(u.Host) || strings.HasSuffix(u.Host, ".localhost") ||
		strings.HasSuffix(u.Host, ".internal") || strings.HasSuffix(u.Host, ".local") {
		return false
	}
	return u.RawPath == "" && path.Clean(u.Path) == u.Path && !strings.Contains(u.Path, "\\") &&
		strings.HasSuffix(u.Path, "/"+filename)
}

func download(client *http.Client, url, dir string, m release.Manifest) error {
	resp, e := client.Get(url)
	if e != nil {
		return errors.New("更新下载失败")
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 || resp.ContentLength > release.MaxSize {
		return errUpdate
	}
	f, e := os.CreateTemp(dir, "download-*.tmp")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	n, e := io.Copy(f, io.LimitReader(resp.Body, release.MaxSize+1))
	closeErr := f.Close()
	if e != nil || closeErr != nil || n > release.MaxSize {
		return errUpdate
	}
	h, e := release.Hash(f.Name())
	if e != nil || h != m.SHA256 {
		return errUpdate
	}
	return os.Rename(f.Name(), filepath.Join(dir, m.Filename()))
}

func (a *App) InstallUpdate(version string) error {
	a.updates.mu.Lock()
	defer a.updates.mu.Unlock()
	m := a.updates.ready
	pk, e := base64.StdEncoding.DecodeString(strings.TrimSpace(updateKey))
	if e != nil || m.Version != version || !m.NewerThan(frontend.Version()) || !m.Verify(pk, target) {
		return errUpdate
	}
	path := filepath.Join(a.dir, "updates", m.Filename())
	if hash, e := release.Hash(path); e != nil || hash != m.SHA256 {
		return errUpdate
	}
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("msiexec.exe", "/i", path)
	case "darwin":
		cmd = exec.Command("/usr/bin/open", path)
	case "linux":
		cmd = exec.Command("xdg-open", path)
	default:
		return errUpdate
	}
	if e := cmd.Start(); e != nil {
		return e
	}
	exiting.Store(true)
	wails.Quit(desktopCtx)
	return nil
}
