package main

import (
	"bearlist/internal/syncdb"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

// releaseCloudURL is set only by the client release build.
var releaseCloudURL string
var defaultCloudURL = "http://127.0.0.1:8788"

func cloudURL() string {
	if releaseCloudURL != "" {
		return releaseCloudURL
	}
	if s := strings.TrimSpace(os.Getenv("BEAR_CLIENT_URL")); s != "" {
		return strings.TrimRight(s, "/")
	}
	return defaultCloudURL
}

// AccountRequest only sends signed-in credentials to the current profile's host.
func (a *App) AccountRequest(server, op, body string) (string, error) {
	var c config
	switch {
	case loginOperation(op):
		server = cloudURL()
		if !strings.Contains(server, "://") {
			server = "https://" + server
		}
		if syncdb.ValidateURL(server+"/bearlist.json") != nil {
			return "", errors.New("请输入有效的 HTTPS 服务器地址")
		}
	case op == "member/approve" || op == "member/logout" || extensionOperation(op):
		var e error
		c, e = a.credentials()
		if e != nil {
			return "", e
		}
		server = strings.TrimSuffix(c.URL, "/bearlist.json")
	default:
		return "", errors.New("未知账号操作")
	}
	req, e := http.NewRequest("POST", server+"/"+op, strings.NewReader(body))
	if e != nil {
		return "", e
	}
	if c.User != "" {
		req.SetBasicAuth(c.User, c.Password)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Bear-App", "1")
	client := http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, e := client.Do(req)
	if e != nil {
		return "", errors.New("无法连接账号服务")
	}
	defer res.Body.Close()
	b, e := io.ReadAll(io.LimitReader(res.Body, 2<<20))
	if e != nil || !json.Valid(b) {
		return "", errors.New("请检查同步服务版本")
	}
	return string(b), nil
}

func loginOperation(op string) bool {
	switch op {
	case "auth/register", "auth/password", "auth/options", "auth/pair", "auth/poll", "auth/sms", "auth/start", "auth/finish":
		return true
	}
	return false
}
