package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"bearlist/internal/syncdb"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

var desktopCtx context.Context
var integrationMu sync.Mutex

func (a *App) Download(name, data string) error {
	name = filepath.Base(name)
	if name == "" || strings.ContainsAny(name, ":*?<>|") || name == "." || name == ".." {
		return errors.New("文件名无效")
	}
	b, e := base64.StdEncoding.DecodeString(data)
	if e != nil {
		return e
	}
	path, e := runtime.SaveFileDialog(desktopCtx, runtime.SaveDialogOptions{Title: "另存为", DefaultFilename: name})
	if e != nil || path == "" {
		return e
	}
	if _, err := os.Stat(path); err == nil {
		ok, err := runtime.MessageDialog(desktopCtx, runtime.MessageDialogOptions{Title: "替换文件", Message: "确认覆盖已有文件？", Type: runtime.QuestionDialog, Buttons: []string{"Yes", "No"}, DefaultButton: "No"})
		if err != nil || ok != "Yes" {
			return err
		}
	}
	return syncdb.Write(path, b)
}
func (a *App) service(name string) (string, error) {
	if !a.allowed() {
		return "", errLogin
	}
	integrationMu.Lock()
	defer integrationMu.Unlock()
	b, e := os.ReadFile(filepath.Join(a.profileDir(), name+".dat"))
	if os.IsNotExist(e) {
		return "", nil
	}
	if e != nil {
		return "", e
	}
	b, e = protect(b, false)
	return string(b), e
}
func (a *App) SetService(name, value string) error {
	if !a.allowed() {
		return errLogin
	}
	if name != "wechat" && name != "calendar" {
		return errors.New("不支持的服务")
	}
	if strings.TrimSpace(value) != "" {
		if e := a.requireFeature("integrations"); e != nil {
			return e
		}
	}
	integrationMu.Lock()
	defer integrationMu.Unlock()
	file := filepath.Join(a.profileDir(), name+".dat")
	value = strings.TrimSpace(value)
	if value == "" {
		err := os.Remove(file)
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	if name == "calendar" {
		u, e := url.Parse(value)
		if e != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil {
			return errors.New("请输入有效的 HTTPS 订阅地址")
		}
	}
	data, e := protect([]byte(value), true)
	if e != nil {
		return e
	}
	return syncdb.Write(file, data)
}
func (a *App) Services() map[string]string {
	m := map[string]string{}
	if s, _ := a.service("wechat"); s != "" {
		m["wechat"] = "已启用"
	}
	if s, _ := a.service("calendar"); s != "" {
		if u, e := url.Parse(s); e == nil {
			m["calendar"] = u.Hostname()
		}
	}
	return m
}

var external = &http.Client{Timeout: 20 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func (a *App) CalendarData() (string, error) {
	address, e := a.service("calendar")
	if e != nil || address == "" {
		return "", e
	}
	if e := a.requireFeature("integrations"); e != nil {
		return "", e
	}
	res, e := external.Get(address)
	if e != nil {
		return "", errors.New("无法连接订阅地址")
	}
	defer res.Body.Close()
	b, e := io.ReadAll(io.LimitReader(res.Body, (8<<20)+1))
	if e != nil || len(b) > 8<<20 || res.StatusCode != 200 || !bytes.Contains(b, []byte("BEGIN:VCALENDAR")) {
		return "", errors.New("订阅失败，请检查地址、权限和日历大小（最多 8 MiB）")
	}
	return string(b), nil
}
func push(client *http.Client, endpoint, token, content string) error {
	b, _ := json.Marshal(map[string]string{"title": "小熊日程 · 到期提醒", "content": content, "token": token, "channel": "wechat", "template": "txt"})
	res, e := client.Post(endpoint, "application/json", bytes.NewReader(b))
	if e != nil {
		return errors.New("无法连接微信推送服务")
	}
	defer res.Body.Close()
	var result struct {
		Code int `json:"code"`
	}
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 65536)).Decode(&result) != nil || result.Code != 200 {
		return errors.New("微信提醒提交失败，请检查 PushPlus 配置")
	}
	return nil
}
