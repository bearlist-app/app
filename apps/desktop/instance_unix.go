//go:build darwin || linux

package main

import (
	"os"
	"path/filepath"
	"syscall"
)

// All launches open the same FIFO before competing for the lock, so even a
// simultaneous second launch can enqueue a wakeup. No D-Bus session required.
func acquireInstance(dir, id string, wake func()) (func(), error) {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	path := filepath.Join(dir, "."+id)
	if err := syscall.Mkfifo(path+".wake", 0600); err != nil && !os.IsExist(err) {
		return nil, err
	}
	pipe, err := os.OpenFile(path+".wake", os.O_RDWR|syscall.O_NONBLOCK|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return nil, err
	}
	info, err := pipe.Stat()
	if err != nil || info.Mode()&os.ModeNamedPipe == 0 {
		pipe.Close()
		return nil, os.ErrInvalid
	}
	// Keep the lock file in place. The kernel releases the lock on process exit.
	lock, err := os.OpenFile(path+".lock", os.O_CREATE|os.O_RDWR|syscall.O_NOFOLLOW, 0600)
	if err != nil {
		pipe.Close()
		return nil, err
	}
	if err = syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		lock.Close()
		defer pipe.Close()
		if err != syscall.EWOULDBLOCK {
			return nil, err
		}
		_, err = pipe.Write([]byte{1})
		return nil, err
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		var buf [256]byte
		for {
			if _, err := pipe.Read(buf[:]); err != nil {
				return
			}
			wake()
		}
	}()
	return func() {
		pipe.Close()
		<-done
		lock.Close()
	}, nil
}
