package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"
)

func main() {
	if err := launch(); err != nil {
		box := syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW")
		message, _ := syscall.UTF16PtrFromString("Could not open ECU File Library. Extract the entire ZIP before starting it.\n\n" + err.Error())
		title, _ := syscall.UTF16PtrFromString("ECU File Library")
		box.Call(0, uintptr(unsafe.Pointer(message)), uintptr(unsafe.Pointer(title)), 0x10)
	}
}

func launch() error {
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	editor := filepath.Join(filepath.Dir(executable), "Mapbench.exe")
	command := exec.Command(editor, "--library")
	if err = command.Start(); err != nil {
		return fmt.Errorf("start %s: %w", editor, err)
	}
	return command.Process.Release()
}
