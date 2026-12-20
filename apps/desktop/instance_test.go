package main

import (
	"fmt"
	"os"
	"testing"
	"time"
)

func TestSingleInstance(t *testing.T) {
	dir := t.TempDir()
	id := fmt.Sprintf("qa-%d-%d", os.Getpid(), time.Now().UnixNano())
	wake := make(chan struct{}, 1)
	notify := func() {
		select {
		case wake <- struct{}{}:
		default:
		}
	}
	type result struct {
		close func()
		err   error
	}
	const n = 12
	results := make(chan result, n)
	start := make(chan struct{})
	for range n {
		go func() { <-start; release, err := acquireInstance(dir, id, notify); results <- result{release, err} }()
	}
	close(start)
	var owners []func()
	for range n {
		r := <-results
		if r.err != nil {
			t.Error(r.err)
		}
		if r.close != nil {
			owners = append(owners, r.close)
		}
	}
	if len(owners) != 1 {
		t.Errorf("got %d owners", len(owners))
	}
	select {
	case <-wake:
	case <-time.After(3 * time.Second):
		t.Error("missing activation")
	}
	// The listener must survive an idle period after the initial burst.
	if len(owners) == 1 {
		time.Sleep(50 * time.Millisecond)
		select {
		case <-wake:
		default:
		}
		release, err := acquireInstance(dir, id, notify)
		if err != nil || release != nil {
			t.Errorf("second launch after idle: %v", err)
			if release != nil {
				release()
			}
		}
		select {
		case <-wake:
		case <-time.After(3 * time.Second):
			t.Error("missing activation after idle")
		}
	}
	for _, release := range owners {
		release()
	}
	release, err := acquireInstance(dir, id, notify)
	if release == nil || err != nil {
		t.Fatalf("could not restart after exit: %v", err)
	}
	release()
}
