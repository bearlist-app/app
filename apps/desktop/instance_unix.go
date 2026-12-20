//go:build darwin || linux

package main

import (
	"os"
	"path/filepath"
	"syscall"

	"golang.org/x/sys/unix"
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
	// A nonblocking named pipe is not always registered with Go's runtime
	// poller on macOS. Wait explicitly and wake poll on shutdown, even if
	// nobody ever tries to start a second instance.
	stopRead, stopWrite, err := os.Pipe()
	if err != nil {
		pipe.Close()
		lock.Close()
		return nil, err
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		fds := []unix.PollFd{
			{Fd: int32(pipe.Fd()), Events: unix.POLLIN},
			{Fd: int32(stopRead.Fd()), Events: unix.POLLIN},
		}
		var buf [256]byte
		for {
			_, err := unix.Poll(fds, -1)
			if err == unix.EINTR {
				continue
			}
			if err != nil || fds[1].Revents != 0 || fds[0].Revents&unix.POLLIN == 0 {
				return
			}
			n, err := unix.Read(int(fds[0].Fd), buf[:])
			if err == unix.EINTR || err == unix.EAGAIN {
				continue
			}
			if err != nil || n == 0 {
				return
			}
			wake()
		}
	}()
	return func() {
		stopWrite.Close()
		<-done
		stopRead.Close()
		pipe.Close()
		lock.Close()
	}, nil
}
