package main

import (
	"bearlist/internal/syncdb"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type signedIn struct {
	config
	dir    string
	cancel context.CancelFunc
}
type loginSession struct {
	lock    sync.Mutex
	current atomic.Pointer[signedIn]
}

var errLogin = errors.New("请先登录小熊日程")

func (a *App) allowed() bool { return a.auth == nil || a.auth.current.Load() != nil }
func (a *App) profileDir() string {
	if a.auth == nil {
		return a.dir
	}
	if p := a.auth.current.Load(); p != nil {
		return p.dir
	}
	return filepath.Join(a.dir, ".signed-out")
}

func (a *App) Login(_, user, pass string) error {
	return a.login(user, pass, false, false)
}

func (a *App) LoginRemembered(user, token string) error {
	return a.login(user, token, true, false)
}

func (a *App) savedSession() string { return filepath.Join(a.dir, "remember.dat") }

func (a *App) forgetSession() error {
	if err := os.Remove(a.savedSession()); err != nil && !os.IsNotExist(err) {
		return errors.New("无法清除本机登录状态，请检查目录权限")
	}
	return nil
}

func (a *App) ResumeLogin() bool {
	return a.login("", "", true, true) == nil
}

func (a *App) login(user, pass string, remember, resume bool) error {
	if a.auth == nil {
		return errLogin
	}
	a.auth.lock.Lock()
	defer a.auth.lock.Unlock()
	if a.auth.current.Load() != nil {
		return errors.New("请先退出当前账号")
	}
	server := cloudURL()
	base := strings.TrimSuffix(strings.TrimSuffix(strings.TrimSpace(server), "/"), "/bearlist.json")
	if !strings.Contains(base, "://") {
		base = "https://" + base
	}
	url := base + "/bearlist.json"
	if err := syncdb.ValidateURL(url); err != nil {
		return errors.New("服务配置异常，请联系管理员")
	}
	if resume {
		b, err := os.ReadFile(a.savedSession())
		if err != nil {
			return errLogin
		}
		b, err = protect(b, false)
		var saved config
		if err != nil || json.Unmarshal(b, &saved) != nil || saved.URL != url {
			return errLogin
		}
		user, pass = saved.User, saved.Password
	}
	if remember {
		suffix, ok := strings.CutPrefix(pass, "remember-")
		if _, err := hex.DecodeString(suffix); !ok || len(suffix) != 64 || err != nil {
			return errors.New("登录凭据无效，请重新登录")
		}
	}
	if user == "" || pass == "" || strings.ContainsAny(user, ":\r\n") {
		return errors.New("请填写有效账号和密码")
	}
	client := http.Client{Timeout: 12 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	req, err := http.NewRequest("GET", base+"/account", nil)
	if err != nil {
		return err
	}
	req.SetBasicAuth(user, pass)
	res, err := client.Do(req)
	if err != nil {
		return errors.New("无法连接服务器，请检查地址、网络及服务是否已启动")
	}
	defer res.Body.Close()
	if res.StatusCode == 401 {
		if resume {
			_ = a.forgetSession()
		}
		return errors.New("账号或密码错误，请重新输入")
	}
	var response struct{ User, Service string }
	if res.StatusCode != 200 || json.NewDecoder(res.Body).Decode(&response) != nil || response.Service != "bearlist" || response.User != user {
		return errors.New("无法验证账号，请检查服务器地址和版本")
	}
	dir := filepath.Join(a.dir, "profiles", fmt.Sprintf("%x", sha256.Sum256([]byte(url+"\x00"+user))))
	// Only an exact match to the previous server and identity can resume its existing files.
	previous := &App{dir: a.dir}
	if old, e := previous.credentials(); e == nil && old.URL == url && old.User == user {
		dir = a.dir
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	if !remember {
		if err = a.forgetSession(); err != nil {
			return err
		}
	} else if !resume {
		data, err := json.Marshal(config{url, user, pass})
		if err != nil {
			return err
		}
		encrypted, err := protect(data, true)
		if err != nil || syncdb.Write(a.savedSession(), encrypted) != nil {
			return errors.New("无法安全保存登录状态，请解锁系统凭据或取消勾选记住我")
		}
	}
	ctx := desktopCtx
	if ctx == nil {
		ctx = context.Background()
	}
	ctx, cancel := context.WithCancel(ctx)
	a.auth.current.Store(&signedIn{config{url, user, pass}, dir, cancel})
	if desktopCtx != nil {
		go (&App{dir: dir}).reminders(ctx)
	}
	return nil
}

func (a *App) Logout() error {
	if a.auth == nil {
		return nil
	}
	a.auth.lock.Lock()
	defer a.auth.lock.Unlock()
	if err := a.forgetSession(); err != nil {
		return err
	}
	if current := a.auth.current.Swap(nil); current != nil {
		current.cancel()
		for _, kind := range widgetOrder {
			a.CloseWidget(kind)
		}
	}
	return nil
}
func (a *App) LegacyAvailable() bool {
	if !a.allowed() || a.profileDir() == a.dir {
		return false
	}
	if _, err := os.Stat(filepath.Join(a.dir, "cloud.dat")); !os.IsNotExist(err) {
		return false
	}
	if _, err := os.Stat(filepath.Join(a.dir, "legacy-imported")); !os.IsNotExist(err) {
		return false
	}
	_, err := os.Stat(filepath.Join(a.dir, "data.json"))
	return err == nil
}
func (a *App) LegacyData() (string, error) {
	if !a.LegacyAvailable() {
		return "", errors.New("没有可导入的旧版清单")
	}
	return (&App{dir: a.dir}).Load()
}
func (a *App) FinishLegacyImport() error {
	if !a.LegacyAvailable() {
		return errLogin
	}
	return syncdb.Write(filepath.Join(a.dir, "legacy-imported"), []byte("1"))
}
