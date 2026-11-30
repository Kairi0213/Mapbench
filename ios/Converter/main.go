package main

/*
#include <stdlib.h>
*/
import "C"

import (
	"os"
	"unsafe"

	"go.nyet.org/xdfkit/api"
)

//export MBConvertMaps
func MBConvertMaps(data unsafe.Pointer, length C.int, filename, format, output *C.char) *C.char {
	converted, _, err := api.Convert(C.GoBytes(data, length), api.ConvertRequest{
		Name: C.GoString(filename), To: C.GoString(format),
	})
	if err == nil {
		err = os.WriteFile(C.GoString(output), converted, 0600)
	}
	if err != nil {
		return C.CString(err.Error())
	}
	return nil
}

func main() {}
