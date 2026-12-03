package main

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"unicode/utf16"
	"unicode/utf8"

	webview "github.com/jchv/go-webview2"
	"github.com/jchv/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
)

type desktop struct {
	view   webview.WebView
	root   string
	config string
	token  string
}
type request struct {
	Command      string `json:"command"`
	Name         string `json:"name"`
	Data         string `json:"data"`
	ProjectToken int    `json:"projectToken"`
}

func main() {
	runtime.LockOSThread()
	if err := run(); err != nil {
		messageBox(0, err.Error(), 0x10)
	}
}

func run() error {
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	root := filepath.Dir(executable)
	index := filepath.Join(root, "Resources", "index.html")
	if _, err = os.Stat(index); err != nil {
		return errors.New("Extract the entire Mapbench ZIP, then run Mapbench.exe from its folder.")
	}
	if version, lookupErr := webviewloader.GetInstalledVersion(); lookupErr != nil || version == "" {
		return errors.New("Microsoft Edge WebView2 Runtime is needed. Install the Evergreen Runtime from Microsoft, then open Mapbench again.")
	}
	local := os.Getenv("LOCALAPPDATA")
	if local == "" {
		return errors.New("Windows did not provide a local application data folder.")
	}
	config := filepath.Join(local, "Mapbench")
	if err = os.MkdirAll(config, 0700); err != nil {
		return err
	}
	view := webview.NewWithOptions(webview.WebViewOptions{
		DataPath: filepath.Join(config, "WebView2"), AutoFocus: true,
		WindowOptions: webview.WindowOptions{Title: "Mapbench", Width: 1200, Height: 780, Center: true, IconId: 1},
	})
	if view == nil {
		return errors.New("Mapbench could not start WebView2.")
	}
	defer view.Destroy()
	key := make([]byte, 32)
	if _, err = rand.Read(key); err != nil {
		return err
	}
	d := desktop{view: view, root: root, config: config, token: hex.EncodeToString(key)}
	if err = view.Bind("mapbenchDesktop", d.handle); err != nil {
		return err
	}
	theme := "light"
	if saved, _ := os.ReadFile(filepath.Join(config, "appearance")); knownTheme(string(saved)) {
		theme = string(saved)
	}

	page := (&url.URL{Scheme: "file", Path: "/" + filepath.ToSlash(index)}).String()
	view.Init(fmt.Sprintf(`(() => {
		if (window.top !== window || decodeURI(location.href) !== decodeURI(%s)) return;
		const rpc=window.mapbenchDesktop, key=%s;
		window.mapbenchTheme=%s;
		const send=request=>rpc(key,request);
		Object.defineProperty(window,"mapbenchHost",{value:send});
		window.alert=message=>{ void send({command:"alert",data:String(message)}); };
	})()`, js(page), js(d.token), js(theme)))
	window := uintptr(view.Window())
	view.SetSize(725, 440, webview.HintMin)
	installMenu(window, &d)
	showWindow.Call(window, 3)
	view.Navigate(page)
	view.Run()
	return nil
}

func js(value interface{}) string {
	encoded, _ := json.Marshal(value)
	return string(encoded)
}
func (d *desktop) send(args ...interface{}) {
	script := "if (typeof receive === 'function') receive(..." + js(args) + ")"
	d.view.Dispatch(func() { d.view.Eval(script) })
}

func (d *desktop) handle(token string, req request) (bool, error) {
	if token != d.token {
		return false, errors.New("Unrecognized request.")
	}
	owner := uintptr(d.view.Window())
	switch req.Command {
	case "confirm":
		return messageBox(owner, req.Data, 0x121) == 1, nil
	case "alert":
		messageBox(owner, req.Data, 0x40)
	case "openBIN", "openComparison", "openKP", "openPatch", "openProject":
		title, filter := "Open ECU Binary", []string{"All files", "*.*"}
		switch req.Command {
		case "openComparison":
			title = "Open Comparison Binary"
		case "openKP":
			title = "Import Map Definitions"
			filter = []string{"Map definitions", "*.kp;*.json;*.xml;*.xdf;*.a2l;*.dam;*.damos"}
		case "openProject":
			title = "Open Mapbench Project"
			filter = []string{"Mapbench projects", "*.mbproject"}
		case "openPatch":
			title = "Apply Mapbench Patch"
			filter = []string{"Mapbench patches", "*.mbpatch"}
		}
		path, err := pickFile(owner, title, filter, "", "", false)
		if err != nil {
			return false, err
		}
		if path != "" {
			go d.openFile(req.Command, path)
		}
	case "export", "saveMaps", "savePatch", "saveProject":
		label, ext, filter := "Export Binary", "bin", []string{"Binary files", "*.bin", "All files", "*.*"}
		if req.Command == "saveMaps" {
			label, ext, filter = "Save Maps", "kp", []string{"WinOLS map packs", "*.kp"}
		}
		if req.Command == "savePatch" {
			label, ext, filter = "Export Patch", "mbpatch", []string{"Mapbench patches", "*.mbpatch"}
		}
		if req.Command == "saveProject" {
			label, ext, filter = "Save Mapbench Project", "mbproject", []string{"Mapbench projects", "*.mbproject"}
		}
		path, err := pickFile(owner, label, filter, req.Name, ext, true)
		if err != nil {
			return false, err
		}
		if path != "" {
			go d.saveFile(req, path)
		}
	default:
		return false, errors.New("Unknown desktop command.")
	}
	return true, nil
}

func (d *desktop) openFile(command, path string) {
	name := filepath.Base(path)
	ext := strings.ToLower(filepath.Ext(path))
	if command == "openKP" && (ext == ".kp" || ext == ".xdf" || ext == ".a2l" || ext == ".dam" || ext == ".damos") {
		d.send("status", "Reading map definitions…")
		data, notes, err := d.convert(path, "json")
		if err != nil {
			d.send("error", err.Error())
			return
		}
		var document map[string]json.RawMessage
		if err = json.Unmarshal(data, &document); err != nil {
			d.send("error", err.Error())
			return
		}
		if len(document["categories"]) == 0 {
			document["categories"] = json.RawMessage("[]")
		}
		if ext != ".kp" && notes != "" {
			document["importDiagnostic"] = json.RawMessage(js(notes))
		}
		d.send("pack", name, document)
		return
	}
	data, err := os.ReadFile(path)
	if err != nil {
		d.send("error", err.Error())
		return
	}
	if len(data) == 0 {
		d.send("error", "The selected file is empty.")
		return
	}
	switch command {
	case "openKP":
		if ext == ".xml" {
			text, err := xmlText(data)
			if err != nil {
				d.send("error", err.Error())
				return
			}
			d.send("romraider", name, text)
			return
		}
		var document struct {
			Format     string            `json:"format"`
			Objects    []json.RawMessage `json:"objects"`
			Categories []json.RawMessage `json:"categories"`
			Base       json.RawMessage   `json:"binaryBase"`
		}
		if err = json.Unmarshal(data, &document); err != nil || document.Format != "mapbench-map-list-1" ||
			document.Objects == nil || document.Categories == nil {
			d.send("error", "Choose a KP, XDF, RomRaider XML, or a Mapbench JSON definition.")
			return
		}
		d.send("pack", name, document)
	default:
		kind := map[string]string{"openBIN": "binary", "openComparison": "comparison", "openPatch": "patch", "openProject": "project"}[command]
		d.send(kind, name, base64.StdEncoding.EncodeToString(data))
	}
}

func xmlText(data []byte) (string, error) {
	if len(data) >= 2 && (bytes.HasPrefix(data, []byte{0xff, 0xfe}) || bytes.HasPrefix(data, []byte{0xfe, 0xff})) {
		if len(data)%2 != 0 {
			return "", errors.New("Invalid UTF-16 XML.")
		}
		var order binary.ByteOrder = binary.BigEndian
		if data[0] == 0xff {
			order = binary.LittleEndian
		}
		chars := make([]uint16, (len(data)-2)/2)
		for i := range chars {
			chars[i] = order.Uint16(data[2+i*2:])
		}
		return string(utf16.Decode(chars)), nil
	}
	if !utf8.Valid(data) {
		return "", errors.New("This XML is neither UTF-8 nor UTF-16.")
	}
	return strings.TrimPrefix(string(data), "\uFEFF"), nil
}

func (d *desktop) convert(input, format string) ([]byte, string, error) {
	folder, err := os.MkdirTemp("", "mapbench-converter-")
	if err != nil {
		return nil, "", err
	}
	defer os.RemoveAll(folder)
	output := filepath.Join(folder, "converted."+format)
	cmd := exec.Command(filepath.Join(d.root, "Resources", "xdfkit.exe"), "-f", format, input, output)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	notes, err := cmd.CombinedOutput()
	if err != nil {
		return nil, "", fmt.Errorf("Map conversion failed: %w\n%s", err, strings.TrimSpace(string(notes)))
	}
	data, err := os.ReadFile(output)
	return data, string(notes), err
}
func (d *desktop) saveFile(req request, path string) {
	var data []byte
	var err error
	if req.Command == "saveMaps" {
		var folder string
		folder, err = os.MkdirTemp("", "mapbench-save-")
		if err == nil {
			defer os.RemoveAll(folder)
			input := filepath.Join(folder, "maps.json")
			if err = os.WriteFile(input, []byte(req.Data), 0600); err == nil {
				data, _, err = d.convert(input, "kp")
			}
		}
	} else {
		data, err = base64.StdEncoding.DecodeString(req.Data)
	}
	if err == nil && len(data) == 0 {
		err = errors.New("There is nothing to save.")
	}
	if err == nil {
		err = writeAtomic(path, data)
	}
	if err != nil {
		d.send("error", err.Error())
		return
	}
	if req.Command == "saveMaps" {
		d.send("mapsSaved", filepath.Base(path))
	} else if req.Command == "saveProject" {
		d.send("projectSaved", filepath.Base(path), req.ProjectToken)
	} else {
		d.send("status", "Exported "+filepath.Base(path))
	}
}
func writeAtomic(path string, data []byte) error {
	file, err := os.CreateTemp(filepath.Dir(path), ".mapbench-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	_, err = file.Write(data)
	closeErr := file.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return windows.MoveFileEx(utf16Ptr(file.Name()), utf16Ptr(path), windows.MOVEFILE_REPLACE_EXISTING|windows.MOVEFILE_WRITE_THROUGH)
}

func knownTheme(theme string) bool {
	switch theme {
	case "light", "dark", "terminal", "midnight", "drafting":
		return true
	default:
		return false
	}
}

func (d *desktop) setTheme(theme string) {
	if err := writeAtomic(filepath.Join(d.config, "appearance"), []byte(theme)); err != nil {
		d.send("error", err.Error())
		return
	}
	d.send("theme", theme)
}
