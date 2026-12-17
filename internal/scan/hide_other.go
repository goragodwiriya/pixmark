//go:build !windows

package scan

import "os/exec"

func hideWindow(*exec.Cmd) {}
