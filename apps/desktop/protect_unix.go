//go:build darwin || linux

package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"github.com/zalando/go-keyring"
	"sync"
)

var keyLock sync.Mutex

func wrappingKey(create bool) ([]byte, error) {
	keyLock.Lock()
	defer keyLock.Unlock()
	const service = "org.bearlist.desktop.community"
	const account = "credentials-v1"
	raw, err := keyring.Get(service, account)
	if create && errors.Is(err, keyring.ErrNotFound) {
		key := make([]byte, 32)
		if _, err = rand.Read(key); err != nil {
			return nil, err
		}
		raw = base64.StdEncoding.EncodeToString(key)
		err = keyring.Set(service, account, raw)
	}
	if err != nil {
		return nil, fmt.Errorf("请解锁系统钥匙串或启动 Secret Service，凭据不可用 %w", err)
	}
	key, err := base64.StdEncoding.DecodeString(raw)
	if err != nil || len(key) != 32 {
		return nil, errors.New("系统密钥格式无效")
	}
	return key, nil
}
func protect(data []byte, encrypt bool) ([]byte, error) {
	if len(data) == 0 {
		return nil, errors.New("凭据为空")
	}
	key, err := wrappingKey(encrypt)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, err
	}
	if encrypt {
		return aead.Seal(nil, nil, data, nil), nil
	}
	return aead.Open(nil, nil, data, nil)
}
