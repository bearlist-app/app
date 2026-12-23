package main

import (
	"bearlist/frontend"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"bearlist/internal/syncdb"
	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
)

var assets = frontend.Files

// Windows may deny file replacement while the reminder loop is reading.
var localFile sync.Mutex

type App struct {
	dir     string
	auth    *loginSession
	updates updater
}
type config struct{ URL, User, Password string }

func (a *App) Load() (string, error) {
	if !a.allowed() {
		return "", errLogin
	}
	localFile.Lock()
	defer localFile.Unlock()
	b, e := os.ReadFile(filepath.Join(a.profileDir(), "data.json"))
	if os.IsNotExist(e) {
		return "", nil
	}
	if e != nil {
		return "", e
	}
	if _, e = syncdb.Decode(b); e != nil {
		return "", e
	}
	backup := filepath.Join(a.profileDir(), "before-v2.json")
	if _, e := os.Stat(backup); os.IsNotExist(e) {
		if e = syncdb.Write(backup, b); e != nil {
			return "", fmt.Errorf("创建首次升级备份失败 %w", e)
		}
	}
	return string(b), nil
}
func (a *App) Save(raw string) error {
	if !a.allowed() {
		return errLogin
	}
	if _, e := syncdb.Decode([]byte(raw)); e != nil {
		return e
	}
	localFile.Lock()
	defer localFile.Unlock()
	return syncdb.Write(filepath.Join(a.profileDir(), "data.json"), []byte(raw))
}

func (a *App) credentials() (config, error) {
	if a.auth != nil {
		if logged := a.auth.current.Load(); logged != nil {
			return logged.config, nil
		}
		return config{}, errLogin
	}
	var c config
	b, e := os.ReadFile(filepath.Join(a.profileDir(), "cloud.dat"))
	if e != nil {
		return c, e
	}
	b, e = protect(b, false)
	if e != nil {
		return c, e
	}
	e = json.Unmarshal(b, &c)
	return c, e
}
func (a *App) Cloud() ([]string, error) {
	c, e := a.credentials()
	if os.IsNotExist(e) {
		return []string{"", ""}, nil
	}
	return []string{c.URL, c.User}, e
}
func (a *App) Configure(url, user, pass string) error {
	if a.auth != nil {
		return errors.New("请从登录页连接同步服务器")
	}
	path := filepath.Join(a.profileDir(), "cloud.dat")
	if url == "" {
		e := os.Remove(path)
		if os.IsNotExist(e) {
			return nil
		}
		return e
	}
	if e := syncdb.ValidateURL(url); e != nil {
		return e
	}
	if user == "" || pass == "" || strings.Contains(user, ":") {
		return fmt.Errorf("请填写有效账号和应用密码")
	}
	b, _ := json.Marshal(config{url, user, pass})
	b, e := protect(b, true)
	if e != nil {
		return e
	}
	return syncdb.Write(path, b)
}
func (a *App) Sync(raw string) (string, error) {
	c, e := a.credentials()
	if e != nil {
		return "", e
	}
	d, e := syncdb.Decode([]byte(raw))
	if e != nil {
		return "", e
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	merged, e := (syncdb.Client{URL: c.URL, User: c.User, Password: c.Password}).Sync(ctx, d)
	if e != nil {
		return "", e
	}
	b, e := json.Marshal(merged)
	return string(b), e
}

var instanceID = "87972c14-cc60-41de-b54b-18c5600c3b56"

func main() {
	setupProcess()
	if len(os.Args) > 1 && os.Args[1] == "--widget" {
		if len(os.Args) != 3 || widgetNames[os.Args[2]] == "" || !fromParent(os.Args[2]) {
			return
		}
		if e := runWidget(os.Args[2]); e != nil {
			log.Fatal(e)
		}
		return
	}
	dir, e := os.UserConfigDir()
	if e != nil {
		log.Fatal(e)
	}
	app := &App{dir: filepath.Join(dir, "BearList"), auth: &loginSession{}}
	wake := make(chan struct{}, 1)
	requestRestore := func() {
		select {
		case wake <- struct{}{}:
		default:
		}
	}
	release, err := acquireInstance(app.dir, instanceID, requestRestore)
	if err != nil {
		log.Fatal(err)
	}
	if release == nil {
		return
	}
	defer release()
	opts := &options.App{
		Title: "小熊日程", Width: 1280, Height: 840, MinWidth: 820, MinHeight: 560,
		AssetServer: &assetserver.Options{Assets: assets}, Bind: []interface{}{app},
		OnStartup:     func(c context.Context) { desktopCtx = c; go runTray(c) },
		OnBeforeClose: closeToTray,
		OnShutdown:    func(c context.Context) { stopWidget(); stopTray(c) },
		OnDomReady: func(c context.Context) {
			decorate(c, "小熊日程")

			go func() {
				for {
					select {
					case <-c.Done():
						return
					case <-wake:
						restoreWindow(c)
					}
				}
			}()
		},
		SingleInstanceLock: &options.SingleInstanceLock{UniqueId: instanceID, OnSecondInstanceLaunch: func(_ options.SecondInstanceData) {
			requestRestore()
		}},
	}
	platformOptions(opts, true)
	if err := wails.Run(opts); err != nil {
		log.Fatal(err)
	}
}
