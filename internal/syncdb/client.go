package syncdb

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
)

type Client struct {
	URL, User, Password string
	HTTP                *http.Client
}

func ValidateURL(s string) error {
	u, e := url.Parse(s)
	if e != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || !strings.HasSuffix(u.Path, ".json") ||
		(u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "::1"))) {
		return fmt.Errorf("请填写完整的 HTTPS 文件地址，以 .json 结尾，且不含账号和查询参数")
	}
	return nil
}
func (c Client) Sync(ctx context.Context, local Doc) (Doc, error) {
	if err := ValidateURL(c.URL); err != nil {
		return local, err
	}
	h := http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	if c.HTTP != nil {
		h.Transport = c.HTTP.Transport
	}
	request := func(method, etag string, body []byte) (*http.Response, error) {
		req, e := http.NewRequestWithContext(ctx, method, c.URL, bytes.NewReader(body))
		if e != nil {
			return nil, e
		}
		req.SetBasicAuth(c.User, c.Password)
		req.Header.Set("Cache-Control", "no-cache")
		if method == "PUT" {
			req.Header.Set("Content-Type", "application/json")
			if etag == "" {
				req.Header.Set("If-None-Match", "*")
			} else {
				req.Header.Set("If-Match", etag)
			}
		}
		return h.Do(req)
	}
	for i := 0; i < 4; i++ {
		res, e := request("GET", "", nil)
		if e != nil {
			return local, e
		}
		b, e := io.ReadAll(io.LimitReader(res.Body, Limit+1))
		res.Body.Close()
		if e != nil {
			return local, e
		}
		tag := ""
		merged := local
		switch res.StatusCode {
		case 404:
		case 200:
			tag = res.Header.Get("ETag")
			if len(tag) < 2 || tag[0] != '"' || tag[len(tag)-1] != '"' {
				return local, fmt.Errorf("服务未返回强 ETag，已停止同步")
			}
			remote, e := Decode(b)
			if e != nil {
				return local, e
			}
			merged = Merge(remote, local)
		default:
			return local, fmt.Errorf("读取失败 HTTP %d，请检查地址和凭据", res.StatusCode)
		}
		data, e := json.Marshal(merged)
		if e != nil {
			return local, e
		}
		if _, e = Decode(data); e != nil {
			return local, e
		}
		if tag != "" && bytes.Equal(b, data) {
			return merged, nil
		}
		res, e = request("PUT", tag, data)
		if e != nil {
			return local, e
		}
		res.Body.Close()
		if res.StatusCode == 412 {
			continue
		}
		if res.StatusCode == 200 || res.StatusCode == 201 || res.StatusCode == 204 {
			return merged, nil
		}
		return local, fmt.Errorf("写入失败 HTTP %d，请检查目录和写入权限", res.StatusCode)
	}
	return local, fmt.Errorf("其他设备正在写入，请稍后重试")
}
