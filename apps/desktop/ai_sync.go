package main

import (
	"crypto/aes"
	"crypto/cipher"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// This protocol stays in Go. Neither the account key nor decrypted credentials
// are exposed through the generic WebView AccountRequest bridge.
type aiEnvelope struct {
	Revision        *uint32
	Key, Ciphertext []byte
	Error           string
}

var errAIConfig = errors.New("无法读取加密模型配置，请检查同步服务版本或重试")

func (a *App) aiSession() *signedIn {
	if a.auth == nil {
		return nil
	}
	return a.auth.current.Load()
}
func (a *App) aiRequest(s *signedIn, mode, action string, version uint32, data []byte) (aiEnvelope, error) {
	var v aiEnvelope
	if s == nil || a.aiSession() != s || sceneFile(mode) == "" {
		return v, errLogin
	}
	body, _ := json.Marshal(map[string]any{"action": action, "scene": mode, "revision": version, "ciphertext": data})
	raw, e := postAccount(s.config, strings.TrimSuffix(s.URL, "/bearlist.json"), "member/ai-config", string(body))
	if e != nil {
		return v, e
	}
	if a.aiSession() != s {
		return v, errLogin
	}
	if json.Unmarshal([]byte(raw), &v) != nil {
		return v, errAIConfig
	}
	if v.Error != "" {
		return v, errors.New(v.Error)
	}
	if v.Revision == nil {
		return v, errAIConfig
	}
	return v, nil
}

func aiCipher(key []byte) (cipher.AEAD, error) {
	if len(key) != 32 {
		return nil, errAIConfig
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCMWithRandomNonce(block)
}
func aiAAD(mode string, revision uint32) []byte {
	return []byte(fmt.Sprintf("bearlist:ai:v1:%s:%d", mode, revision))
}

type resolvedAI struct {
	aiSettings
	revision uint32
	source   string
}

func (a *App) resolveAI(s *signedIn, mode string) (resolvedAI, error) {
	v, err := a.aiRequest(s, mode, "read", 0, nil)
	if err != nil {
		return resolvedAI{}, err
	}
	defer clear(v.Key)
	result := resolvedAI{revision: *v.Revision, source: "cloud"}
	if result.revision == 0 {
		// Never upload a legacy device key just because the user opened a view.
		local, err := readLocalScene(s.dir, mode)
		if err == nil {
			result.aiSettings = local
			result.source = "local"
			return result, nil
		}
		if !os.IsNotExist(err) {
			return result, err
		}
		if mode != "plan" {
			inherited, err := a.resolveAI(s, "plan")
			result.aiSettings = inherited.aiSettings
			result.source = inherited.source
			return result, err
		}
		return result, nil
	}
	if len(v.Ciphertext) == 0 {
		return result, nil
	}
	g, err := aiCipher(v.Key)
	if err != nil {
		return result, err
	}
	b, err := g.Open(nil, nil, v.Ciphertext, aiAAD(mode, result.revision))
	defer clear(b)
	var c aiSettings
	if err != nil || json.Unmarshal(b, &c) != nil || !validAIBase(c.URL) || (c.Chat == "" && c.Audio == "") {
		return result, errAIConfig
	}
	result.aiSettings = c
	return result, nil
}
func (a *App) readScene(mode string) (aiSettings, error) {
	c, err := a.resolveAI(a.aiSession(), mode)
	if err == nil && c.URL == "" && mode == "plan" {
		err = os.ErrNotExist
	}
	return c.aiSettings, err
}
func (a *App) SyncedScene(mode string) ([]string, error) {
	c, err := a.resolveAI(a.aiSession(), mode)
	if err != nil {
		return nil, err
	}
	keyState := "empty"
	if c.Key != "" {
		keyState = "saved"
	}
	return []string{c.URL, c.Chat, c.Audio, strconv.FormatUint(uint64(c.revision), 10), c.source, keyState}, nil
}
func (a *App) SaveSyncedScene(mode, base, chat, audio, key string, reuse bool, expected string) error {
	n, err := strconv.ParseUint(expected, 10, 32)
	if err != nil {
		return errors.New("请先重新加载模型配置")
	}
	return a.saveAI(a.aiSession(), mode, aiSettings{base, chat, audio, key}, reuse, uint32(n))
}
func (a *App) saveAI(s *signedIn, mode string, c aiSettings, reuse bool, version uint32) error {
	if s == nil || sceneFile(mode) == "" {
		return errLogin
	}
	action := "clear"
	var sealed []byte
	if c.URL != "" {
		c.URL = strings.TrimRight(strings.TrimSpace(c.URL), "/")
		c.Chat = strings.TrimSpace(c.Chat)
		c.Audio = strings.TrimSpace(c.Audio)
		c.Key = strings.TrimSpace(c.Key)
		if !validAIBase(c.URL) {
			return errors.New("请使用 HTTPS 接口根地址，不能包含凭据、查询或片段。仅本机回环地址允许 HTTP")
		}
		if c.Chat == "" && c.Audio == "" {
			return errors.New("请至少填写一种模型名称")
		}
		if reuse {
			saved, e := a.resolveAI(s, mode)
			if e != nil {
				return e
			}
			if saved.URL != c.URL || c.Key != "" {
				return errors.New("请重新填写 API Key")
			}
			c.Key = saved.Key
		}
		v, e := a.aiRequest(s, mode, "prepare", version, nil)
		if e != nil {
			return e
		}
		defer clear(v.Key)
		g, e := aiCipher(v.Key)
		if e != nil {
			return e
		}
		b, e := json.Marshal(c)
		if e != nil {
			return e
		}
		defer clear(b)
		sealed = g.Seal(nil, nil, b, aiAAD(mode, version+1))
		action = "write"
	}
	v, e := a.aiRequest(s, mode, action, version, sealed)
	if e != nil {
		return e
	}
	if *v.Revision != version+1 {
		return errAIConfig
	}
	if e = os.Remove(filepath.Join(s.dir, sceneFile(mode))); e != nil && !os.IsNotExist(e) {
		return errors.New("云端已更新，本机旧配置未能清理")
	}
	return nil
}
