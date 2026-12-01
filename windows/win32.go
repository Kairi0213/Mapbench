package main

import (
	"fmt"
	"runtime"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	user32           = windows.NewLazySystemDLL("user32.dll")
	comdlg32         = windows.NewLazySystemDLL("comdlg32.dll")
	showWindow       = user32.NewProc("ShowWindow")
	winMessageBox    = user32.NewProc("MessageBoxW")
	createMenu       = user32.NewProc("CreateMenu")
	createPopupMenu  = user32.NewProc("CreatePopupMenu")
	appendMenu       = user32.NewProc("AppendMenuW")
	setMenu          = user32.NewProc("SetMenu")
	drawMenuBar      = user32.NewProc("DrawMenuBar")
	setWindowLongPtr = user32.NewProc("SetWindowLongPtrW")
	callWindowProc   = user32.NewProc("CallWindowProcW")
	openFile         = comdlg32.NewProc("GetOpenFileNameW")
	saveFile         = comdlg32.NewProc("GetSaveFileNameW")
	dialogError      = comdlg32.NewProc("CommDlgExtendedError")
)

func utf16Ptr(text string) *uint16 {
	ptr, _ := windows.UTF16PtrFromString(strings.ReplaceAll(text, "\x00", ""))
	return ptr
}
func messageBox(owner uintptr, text string, flags uintptr) uintptr {
	result, _, _ := winMessageBox.Call(owner, uintptr(unsafe.Pointer(utf16Ptr(text))), uintptr(unsafe.Pointer(utf16Ptr("Mapbench"))), flags)
	return result
}

type openFileName struct {
	Size                         uint32
	Owner, Instance              uintptr
	Filter, CustomFilter         *uint16
	MaxCustomFilter, FilterIndex uint32
	File                         *uint16
	MaxFile                      uint32
	FileTitle                    *uint16
	MaxFileTitle                 uint32
	InitialDir, Title            *uint16
	Flags                        uint32
	FileOffset, FileExtension    uint16
	DefaultExt                   *uint16
	CustomData, Hook             uintptr
	TemplateName                 *uint16
	Reserved                     uintptr
	ReservedFlags, FlagsEx       uint32
}

func pickFile(owner uintptr, title string, filters []string, suggestion, extension string, save bool) (string, error) {
	buffer := make([]uint16, 32768)
	if value, err := windows.UTF16FromString(suggestion); err == nil {
		copy(buffer, value)
	}
	var filter []uint16
	for _, value := range filters {
		encoded, _ := windows.UTF16FromString(value)
		filter = append(filter, encoded...)
	}
	filter = append(filter, 0)
	settings := openFileName{Size: uint32(unsafe.Sizeof(openFileName{})), Owner: owner, Filter: &filter[0],
		FilterIndex: 1, File: &buffer[0], MaxFile: uint32(len(buffer)), Title: utf16Ptr(title),
		Flags: 0x00080000 | 0x00000800 | 0x00000008 | 0x02000000}
	dialog := openFile
	if save {
		dialog = saveFile
		settings.Flags |= 0x00000002
		settings.DefaultExt = utf16Ptr(extension)
	} else {
		settings.Flags |= 0x00001000
	}
	ok, _, _ := dialog.Call(uintptr(unsafe.Pointer(&settings)))
	runtime.KeepAlive(filter)
	runtime.KeepAlive(buffer)
	if ok != 0 {
		return windows.UTF16ToString(buffer), nil
	}
	code, _, _ := dialogError.Call()
	if code != 0 {
		return "", fmt.Errorf("The Windows file dialog failed (0x%X).", code)
	}
	return "", nil
}

func installMenu(hwnd uintptr, d *desktop) {
	const (
		wmCommand = 0x0111
		menuPopup = 0x10
	)
	actions := map[uintptr]func(){
		100: func() { d.send("createPatch", "") },
		101: func() { d.send("choosePatch", "") },
		200: func() { d.send("recognizeTables", "") },
		201: func() { d.send("chooseComparison", "") },
		202: func() { d.send("chooseProject", "") },
		203: func() { d.send("createProject", "") },
		300: func() { d.setTheme("light") },
		301: func() { d.setTheme("dark") },
		302: func() { d.setTheme("terminal") },
		303: func() { d.setTheme("midnight") },
		304: func() { d.setTheme("drafting") },
	}
	menubar, _, _ := createMenu.Call()
	for _, group := range []struct {
		name    string
		entries []struct {
			id    uintptr
			label string
		}
	}{
		{"&File", []struct {
			id    uintptr
			label string
		}{{100, "Export Patch…"}, {101, "Apply Patch…"}}},
		{"&Projects", []struct {
			id    uintptr
			label string
		}{{202, "Open Project…"}, {203, "Save Project…"}, {200, "Recognize Tables"}, {201, "Compare Binary…"}}},
		{"&Settings", []struct {
			id    uintptr
			label string
		}{{300, "Vista Light"}, {301, "Vista Dark"}, {302, "Terminal"}, {303, "Midnight"}, {304, "Drafting Paper"}}},
	} {
		popup, _, _ := createPopupMenu.Call()
		for _, entry := range group.entries {
			appendMenu.Call(popup, 0, entry.id, uintptr(unsafe.Pointer(utf16Ptr(entry.label))))
		}
		appendMenu.Call(menubar, menuPopup, popup, uintptr(unsafe.Pointer(utf16Ptr(group.name))))
	}
	var previous uintptr
	callback := windows.NewCallback(func(hwnd, message, wparam, lparam uintptr) uintptr {
		if message == wmCommand && lparam == 0 {
			if action := actions[wparam&0xffff]; action != nil {
				action()
				return 0
			}
		}
		result, _, _ := callWindowProc.Call(previous, hwnd, message, wparam, lparam)
		return result
	})
	previous, _, _ = setWindowLongPtr.Call(hwnd, ^uintptr(3), callback) // GWLP_WNDPROC = -4
	if previous != 0 {
		setMenu.Call(hwnd, menubar)
		drawMenuBar.Call(hwnd)
	}
}
