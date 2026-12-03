package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"sync"
	"testing"
)

func archiveWith(t *testing.T, name string) []byte {
	t.Helper()
	var contents bytes.Buffer
	archive := zip.NewWriter(&contents)
	header := &zip.FileHeader{Name: name, Method: zip.Deflate}
	header.SetMode(0755)
	file, err := archive.CreateHeader(header)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := file.Write([]byte("test runtime")); err != nil {
		t.Fatal(err)
	}
	if err := archive.Close(); err != nil {
		t.Fatal(err)
	}
	return contents.Bytes()
}

func TestPrepareRuntime(t *testing.T) {
	payload := archiveWith(t, runtimeName())
	payloadSize = strconv.Itoa(len(payload))
	payloadSHA = fmt.Sprintf("%x", sha256.Sum256(payload))
	folder := t.TempDir()
	executable := filepath.Join(folder, "container")
	cache := filepath.Join(folder, "cache")
	if err := os.WriteFile(executable, append([]byte("launcher prefix"), payload...), 0700); err != nil {
		t.Fatal(err)
	}
	var calls sync.WaitGroup
	for range 3 {
		calls.Go(func() {
			binary, err := prepareRuntime(executable, cache)
			if err != nil {
				t.Error(err)
				return
			}
			data, err := os.ReadFile(binary)
			if err != nil || string(data) != "test runtime" {
				t.Errorf("unexpected runtime: %q, %v", data, err)
			}
		})
	}
	calls.Wait()
	if _, err := prepareRuntime("missing executable", cache); err != nil {
		t.Fatalf("cached runtime should be reused: %v", err)
	}

	payloadSHA = fmt.Sprintf("%x", sha256.Sum256([]byte("wrong checksum")))
	if _, err := prepareRuntime(executable, cache); err == nil {
		t.Fatal("corrupt payload was accepted")
	}
}

func TestRejectTraversal(t *testing.T) {
	data := archiveWith(t, "../outside")
	archive, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil && err != zip.ErrInsecurePath {
		t.Fatal(err)
	}
	folder := t.TempDir()
	if err := extract(archive, folder); err == nil {
		t.Fatal("unsafe ZIP entry was accepted")
	}
}
