package team

import (
	"bearlist/internal/syncdb"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

func strict(data []byte, dst any) error {
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if !json.Valid(data) || dec.Decode(dst) != nil {
		return fmt.Errorf("无效的协作数据")
	}
	return nil
}

func Exchange(url, user, password, raw string) (string, error) {
	if e := syncdb.ValidateURL(url); e != nil {
		return "", e
	}
	if !strings.HasSuffix(url, "/team.json") {
		return "", fmt.Errorf("请填写以 /team.json 结尾的协作地址")
	}
	var q Request
	if e := strict([]byte(raw), &q); e != nil {
		return "", e
	}
	if e := validate(q.Items); e != nil {
		return "", e
	}
	// Re-encode the typed request so no unvalidated bytes reach the network.
	body, e := json.Marshal(q)
	if e != nil {
		return "", e
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	req, e := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
	if e != nil {
		return "", e
	}
	req.SetBasicAuth(user, password)
	req.Header.Set("Content-Type", "application/json")
	client := http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, e := client.Do(req)
	if e != nil {
		return "", e
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		if res.StatusCode == 401 {
			return "", fmt.Errorf("协作账号或密码有误")
		}
		if res.StatusCode == 403 || res.StatusCode == 429 {
			msg, _ := io.ReadAll(io.LimitReader(res.Body, 240))
			return "", fmt.Errorf("协作操作失败 · %s", msg)
		}
		return "", fmt.Errorf("协作服务返回 HTTP %d，请检查地址和数据大小", res.StatusCode)
	}
	data, e := io.ReadAll(io.LimitReader(res.Body, syncdb.Limit+1))
	if e != nil || len(data) > syncdb.Limit {
		return "", fmt.Errorf("协作响应过大或读取失败")
	}
	var resp Response
	if e = strict(data, &resp); e != nil {
		return "", e
	}
	if e = resp.validate(user); e != nil {
		return "", e
	}
	safe, e := json.Marshal(resp)
	return string(safe), e
}
