package main

import (
	"golang.org/x/sys/windows"
	"sync"
	"sync/atomic"
)

// A named auto-reset event elects the owner before WebView2 or the Wails
// message window exists. A second launch can signal it even during startup.
func acquireInstance(_ string, id string, wake func()) (func(), error) {
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		return nil, err
	}
	name, err := windows.UTF16PtrFromString("Local\\BearList-" + user.User.Sid.String() + "-" + id)
	if err != nil {
		return nil, err
	}
	event, err := windows.CreateEvent(nil, 0, 0, name)
	if err == windows.ERROR_ALREADY_EXISTS {
		defer windows.CloseHandle(event)
		return nil, windows.SetEvent(event)
	}
	if err != nil {
		return nil, err
	}
	var stopping atomic.Bool
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		for {
			_, err := windows.WaitForSingleObject(event, windows.INFINITE)
			if err != nil || stopping.Load() {
				return
			}
			wake()
		}
	}()
	return func() {
		stopping.Store(true)
		windows.SetEvent(event)
		wg.Wait()
		windows.CloseHandle(event)
	}, nil
}
