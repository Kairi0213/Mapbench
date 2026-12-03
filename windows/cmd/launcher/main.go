package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

func main() {
	executable, err := os.Executable()
	title, flag := "ECU File Library", "--library"
	if strings.EqualFold(filepath.Base(executable), "MBSuite.exe") {
		title, flag = "MBSuite", "--suite"
	}
	if err == nil {
		err = launch(executable, flag)
	}
	if err != nil {
		box := syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW")
		message, _ := syscall.UTF16PtrFromString("Could not open " + title + ". Extract the entire ZIP before starting it.\n\n" + err.Error())
		caption, _ := syscall.UTF16PtrFromString(title)
		box.Call(0, uintptr(unsafe.Pointer(message)), uintptr(unsafe.Pointer(caption)), 0x10)
	}
}

func launch(executable, flag string) error {
	editor := filepath.Join(filepath.Dir(executable), "Mapbench.exe")
	command := exec.Command(editor, flag)
	if err := command.Start(); err != nil {
		return fmt.Errorf("start %s: %w", editor, err)
	}
	return command.Process.Release()
}
