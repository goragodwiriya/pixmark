package scan

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"net/http"
	"os/exec"
	"strconv"
	"strings"
)

// SANE through scanimage: a program, not a library, so nothing to link and
// nothing to break when it is not installed.

func listSANE(ctx context.Context) ([]Device, error) {
	bin, err := exec.LookPath("scanimage")
	if err != nil {
		return nil, err
	}
	cmd := exec.CommandContext(ctx, bin, "-f", "%d\t%v %m%n")
	out, err := cmd.Output()
	if err != nil {
		return nil, err
	}
	return parseSANEList(string(out)), nil
}

func parseSANEList(out string) []Device {
	devices := []Device{}
	for _, line := range strings.Split(out, "\n") {
		id, name, ok := strings.Cut(strings.TrimSpace(line), "\t")
		if !ok || id == "" {
			continue
		}
		// The airscan and escl backends show the network scanners that
		// eSCL already finds; keep them, the user may only have this way.
		name = strings.TrimSpace(name)
		if name == "" {
			name = id
		}
		devices = append(devices, Device{ID: "sane:" + id, Name: name, Kind: "sane"})
	}
	return devices
}

func saneArgs(id string, o Options, mode bool) []string {
	args := []string{"-d", id, "--format=png", "--resolution", strconv.Itoa(o.dpi())}
	if mode {
		if o.Gray {
			args = append(args, "--mode", "Gray")
		} else {
			args = append(args, "--mode", "Color")
		}
	}
	if o.Card {
		args = append(args, "-l", "0", "-t", "0", "-x", fmt.Sprint(cardW), "-y", fmt.Sprint(cardH))
	}
	return args
}

func scanSANE(ctx context.Context, id string, o Options) (Result, error) {
	bin, err := exec.LookPath("scanimage")
	if err != nil {
		return Result{}, err
	}
	run := func(args []string) ([]byte, error) {
		var out, msg bytes.Buffer
		cmd := exec.CommandContext(ctx, bin, args...)
		cmd.Stdout, cmd.Stderr = &out, &msg
		if err := cmd.Run(); err != nil {
			text := strings.TrimSpace(msg.String())
			if text == "" {
				text = err.Error()
			}
			return nil, errors.New(text)
		}
		return out.Bytes(), nil
	}
	// Mode names differ between backends ("Color", "24bit Color"...): when
	// the backend refuses ours, scan with its default.
	data, err := run(saneArgs(id, o, true))
	if err != nil && ctx.Err() == nil && strings.Contains(strings.ToLower(err.Error()), "mode") {
		data, err = run(saneArgs(id, o, false))
	}
	if err != nil {
		return Result{}, err
	}
	if len(data) == 0 {
		return Result{}, errors.New("the scanner sent nothing")
	}
	return Result{Data: data, Type: http.DetectContentType(data)}, nil
}
