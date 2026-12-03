package main

import (
	"os/exec"
	"syscall"
	"unsafe"
)

func start(cmd *exec.Cmd) error {
	if err := cmd.Start(); err != nil {
		return err
	}
	return cmd.Process.Release()
}

func reportError(err error) {
	box := syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW")
	message, _ := syscall.UTF16PtrFromString(err.Error())
	title, _ := syscall.UTF16PtrFromString("MBSuite")
	box.Call(0, uintptr(unsafe.Pointer(message)), uintptr(unsafe.Pointer(title)), 0x10)
}
