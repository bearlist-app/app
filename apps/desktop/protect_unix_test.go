//go:build linux || darwin

package main

import (
	"errors"
	"github.com/zalando/go-keyring"
	"testing"
)

func init() { keyring.MockInit() }
func TestLockedKeyring(t *testing.T) {
	keyring.MockInitWithError(errors.New("locked"))
	defer keyring.MockInit()
	if _, err := protect([]byte("test"), true); err == nil {
		t.Fatal("locked keyring must not allow saving secrets")
	}
}
