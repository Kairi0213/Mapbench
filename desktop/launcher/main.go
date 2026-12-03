package main

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
)

// Supplied alongside the embedded ZIP by the release build.
var payloadSize, payloadSHA, edition string

func main() {
	if err := run(); err != nil {
		reportError(err)
		os.Exit(1)
	}
}

func run() error {
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	mode := edition
	args := os.Args[1:]
	if len(args) > 0 && strings.HasPrefix(args[0], "--launch=") {
		mode = strings.TrimPrefix(args[0], "--launch=")
		if mode != edition && edition != "suite" && !(edition == "library" && mode == "mapbench") {
			return errors.New("This download does not contain that application.")
		}
		args = args[1:]
	}
	var flag string
	switch mode {
	case "suite":
		flag = "--suite"
	case "library":
		flag = "--library"
	case "mapbench":
	default:
		return errors.New("Unknown MBSuite application.")
	}
	cache, err := os.UserCacheDir()
	if err != nil {
		return err
	}
	binary, err := prepareRuntime(executable, filepath.Join(cache, "MBSuite", "runtimes"))
	if err != nil {
		return err
	}
	if len(args) == 1 && args[0] == "--install-desktop-shortcuts" && runtime.GOOS == "linux" {
		dir := filepath.Dir(binary)
		script := filepath.Join(dir, "resources", "app", "desktop", "linux", "install-shortcuts.cjs")
		cmd := exec.Command(binary, script, dir)
		cmd.Env = append(os.Environ(), "ELECTRON_RUN_AS_NODE=1", "MAPBENCH_LAUNCHER="+executable, "MAPBENCH_EDITION="+edition)
		cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
		return cmd.Run()
	}
	if flag != "" {
		args = append([]string{flag}, args...)
	}
	cmd := exec.Command(binary, args...)
	cmd.Env = append(os.Environ(), "MAPBENCH_LAUNCHER="+executable, "MAPBENCH_EDITION="+edition)
	return start(cmd)
}

func runtimeName() string {
	if runtime.GOOS == "windows" {
		return "electron.exe"
	}
	return "electron"
}

func prepareRuntime(executable, cache string) (string, error) {
	size, err := strconv.ParseInt(payloadSize, 10, 64)
	if err != nil || size <= 0 {
		return "", errors.New("The embedded runtime size is invalid.")
	}
	expected, err := hex.DecodeString(payloadSHA)
	if err != nil || len(expected) != sha256.Size {
		return "", errors.New("The embedded runtime checksum is invalid.")
	}
	target := filepath.Join(cache, hex.EncodeToString(expected))
	binary := filepath.Join(target, runtimeName())
	if installed(binary) {
		return binary, nil
	}

	file, err := os.Open(executable)
	if err != nil {
		return "", err
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		return "", err
	}
	if info.Size() <= size {
		return "", errors.New("The embedded runtime is incomplete.")
	}
	payload := io.NewSectionReader(file, info.Size()-size, size)
	hash := sha256.New()
	if _, err := io.Copy(hash, payload); err != nil {
		return "", err
	}
	if hex.EncodeToString(hash.Sum(nil)) != filepath.Base(target) {
		return "", errors.New("The embedded runtime failed its checksum. Download the executable again.")
	}
	archive, err := zip.NewReader(payload, size)
	if err != nil {
		return "", err
	}

	if err := os.MkdirAll(cache, 0700); err != nil {
		return "", err
	}
	stage, err := os.MkdirTemp(cache, ".unpacking-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(stage)
	if err := extract(archive, stage); err != nil {
		return "", err
	}
	if !installed(filepath.Join(stage, runtimeName())) {
		return "", errors.New("The embedded runtime is missing Electron.")
	}
	if err := os.Rename(stage, target); err != nil && !installed(binary) {
		return "", fmt.Errorf("install runtime in %s: %w", target, err)
	}
	return binary, nil
}

func installed(binary string) bool {
	info, err := os.Lstat(binary)
	return err == nil && info.Mode().IsRegular()
}

func extract(archive *zip.Reader, directory string) error {
	root, err := os.OpenRoot(directory)
	if err != nil {
		return err
	}
	defer root.Close()
	for _, entry := range archive.File {
		name, err := filepath.Localize(strings.TrimSuffix(entry.Name, "/"))
		if err != nil || name == "." {
			return fmt.Errorf("invalid runtime path %q", entry.Name)
		}
		if entry.FileInfo().IsDir() {
			if err := root.MkdirAll(name, 0755); err != nil {
				return err
			}
			continue
		}
		if !entry.Mode().IsRegular() {
			return fmt.Errorf("unsupported runtime entry %q", entry.Name)
		}
		if err := root.MkdirAll(filepath.Dir(name), 0755); err != nil {
			return err
		}
		if err := extractFile(root, name, entry); err != nil {
			return fmt.Errorf("extract %s: %w", entry.Name, err)
		}
	}
	return nil
}

func extractFile(root *os.Root, name string, entry *zip.File) error {
	source, err := entry.Open()
	if err != nil {
		return err
	}
	defer source.Close()
	mode := os.FileMode(0644) | entry.Mode().Perm()&0111
	destination, err := root.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, mode)
	if err != nil {
		return err
	}
	_, copyErr := io.Copy(destination, source)
	return errors.Join(copyErr, destination.Close())
}
