package scan

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"golang.org/x/net/dns/dnsmessage"
)

// ── discovery over mDNS ────────────────────────────────────────────────────

var esclServices = []string{"_uscan._tcp.local.", "_uscans._tcp.local."}

// discoverESCL asks the local network for eSCL scanners and collects the
// answers for a while. Answers come back to our own port (the QU bit), so
// nothing needs to bind 5353 next to the system's own responder.
func discoverESCL(ctx context.Context, wait time.Duration) []Device {
	conn, err := net.ListenUDP("udp4", &net.UDPAddr{})
	if err != nil {
		return nil
	}
	defer conn.Close()
	query, err := mdnsQuery()
	if err != nil {
		return nil
	}
	group := &net.UDPAddr{IP: net.IPv4(224, 0, 0, 251), Port: 5353}
	deadline := time.Now().Add(wait)
	if d, ok := ctx.Deadline(); ok && d.Before(deadline) {
		deadline = d
	}
	_ = conn.SetDeadline(deadline)
	_, _ = conn.WriteToUDP(query, group)
	go func() { // once more: a sleeping scanner may miss the first one
		time.Sleep(600 * time.Millisecond)
		_, _ = conn.WriteToUDP(query, group)
	}()

	rec := newMDNSRecords()
	buf := make([]byte, 9000)
	for {
		n, _, err := conn.ReadFromUDP(buf)
		if err != nil {
			break
		}
		rec.add(buf[:n])
	}
	return rec.devices()
}

func mdnsQuery() ([]byte, error) {
	b := dnsmessage.NewBuilder(nil, dnsmessage.Header{})
	if err := b.StartQuestions(); err != nil {
		return nil, err
	}
	for _, s := range esclServices {
		name, err := dnsmessage.NewName(s)
		if err != nil {
			return nil, err
		}
		// Class with the top bit: "answer me directly" (QU).
		if err := b.Question(dnsmessage.Question{Name: name, Type: dnsmessage.TypePTR, Class: dnsmessage.ClassINET | 0x8000}); err != nil {
			return nil, err
		}
	}
	return b.Finish()
}

type srvRec struct {
	target string
	port   uint16
}

type mdnsRecords struct {
	instances map[string]string // instance → service
	srv       map[string]srvRec
	txt       map[string]map[string]string
	addr      map[string]net.IP
}

func newMDNSRecords() *mdnsRecords {
	return &mdnsRecords{map[string]string{}, map[string]srvRec{}, map[string]map[string]string{}, map[string]net.IP{}}
}

func (r *mdnsRecords) add(packet []byte) {
	var p dnsmessage.Parser
	if _, err := p.Start(packet); err != nil {
		return
	}
	_ = p.SkipAllQuestions()
	for {
		h, err := p.AnswerHeader()
		if err != nil {
			break
		}
		r.record(&p, h)
	}
	_ = p.SkipAllAuthorities()
	for {
		h, err := p.AdditionalHeader()
		if err != nil {
			break
		}
		r.record(&p, h)
	}
}

func (r *mdnsRecords) record(p *dnsmessage.Parser, h dnsmessage.ResourceHeader) {
	name := strings.ToLower(h.Name.String())
	switch h.Type {
	case dnsmessage.TypePTR:
		if body, err := p.PTRResource(); err == nil {
			for _, s := range esclServices {
				if name == s {
					r.instances[strings.ToLower(body.PTR.String())] = s
				}
			}
			return
		}
	case dnsmessage.TypeSRV:
		if body, err := p.SRVResource(); err == nil {
			r.srv[name] = srvRec{strings.ToLower(body.Target.String()), body.Port}
			return
		}
	case dnsmessage.TypeTXT:
		if body, err := p.TXTResource(); err == nil {
			kv := map[string]string{}
			for _, s := range body.TXT {
				k, v, _ := strings.Cut(s, "=")
				kv[strings.ToLower(k)] = v
			}
			r.txt[name] = kv
			return
		}
	case dnsmessage.TypeA:
		if body, err := p.AResource(); err == nil {
			r.addr[name] = net.IP(body.A[:])
			return
		}
	}
	_ = p.SkipAnswer()
}

func (r *mdnsRecords) devices() []Device {
	out := []Device{}
	seen := map[string]bool{}
	// Plain HTTP first: the same scanner often offers both.
	for _, want := range esclServices {
		for inst, svc := range r.instances {
			if svc != want {
				continue
			}
			s, ok := r.srv[inst]
			if !ok {
				continue
			}
			ip := r.addr[s.target]
			host := strings.TrimSuffix(s.target, ".")
			if ip != nil {
				host = ip.String()
			}
			txt := r.txt[inst]
			rs := strings.Trim(txt["rs"], "/")
			if rs == "" {
				rs = "eSCL"
			}
			scheme := "http"
			if svc == "_uscans._tcp.local." {
				scheme = "https"
			}
			name := txt["ty"]
			if name == "" {
				name, _, _ = strings.Cut(inst, ".")
			}
			if seen[name] {
				continue
			}
			seen[name] = true
			base := fmt.Sprintf("%s://%s/%s", scheme, net.JoinHostPort(host, strconv.Itoa(int(s.port))), rs)
			out = append(out, Device{ID: "escl:" + base, Name: name, Kind: "escl"})
		}
	}
	return out
}

// ── the protocol ───────────────────────────────────────────────────────────

// Scanners on the local network use self-made certificates.
var esclClient = &http.Client{Transport: &http.Transport{
	TLSClientConfig: &tls.Config{InsecureSkipVerify: true}, //nolint:gosec // a scanner on the LAN
	Proxy:           nil,
}}

type esclCaps struct {
	Make   string `xml:"MakeAndModel"`
	Platen struct {
		Caps struct {
			MaxWidth  int `xml:"MaxWidth"`
			MaxHeight int `xml:"MaxHeight"`
		} `xml:"PlatenInputCaps"`
	} `xml:"Platen"`
}

func capabilities(ctx context.Context, base string) (esclCaps, error) {
	var c esclCaps
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+"/ScannerCapabilities", nil)
	if err != nil {
		return c, err
	}
	res, err := esclClient.Do(req)
	if err != nil {
		return c, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return c, fmt.Errorf("scanner: %s", res.Status)
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return c, err
	}
	if !bytes.Contains(body, []byte("ScannerCapabilities")) {
		return c, errors.New("not an eSCL scanner")
	}
	err = xml.Unmarshal(body, &c)
	return c, err
}

// Probe looks for an eSCL scanner at an address typed by hand: an IP or a
// host name, or a full URL to the eSCL root.
func Probe(ctx context.Context, addr string) (Device, error) {
	addr = strings.TrimSpace(addr)
	if addr == "" {
		return Device{}, ErrNotFound
	}
	var tries []string
	if strings.Contains(addr, "://") {
		u, err := url.Parse(addr)
		if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") {
			return Device{}, ErrNotFound
		}
		base := strings.TrimRight(u.String(), "/")
		if u.Path == "" || u.Path == "/" {
			base += "/eSCL"
		}
		tries = []string{base}
	} else {
		tries = []string{"http://" + addr + "/eSCL", "https://" + addr + "/eSCL", "http://" + addr + ":8080/eSCL", "http://" + addr + ":9095/eSCL"}
	}
	for _, base := range tries {
		c, err := capabilities(ctx, base)
		if err != nil {
			continue
		}
		name := strings.TrimSpace(c.Make)
		if name == "" {
			name = addr
		}
		return Device{ID: "escl:" + base, Name: name, Kind: "escl"}, nil
	}
	return Device{}, ErrNotFound
}

// settingsXML is the scan job. Sizes are in 1/300 inch.
func settingsXML(o Options, w, h int) string {
	mode := "RGB24"
	if o.Gray {
		mode = "Grayscale8"
	}
	return fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8"?>
<scan:ScanSettings xmlns:scan="http://schemas.hp.com/imaging/escl/2011/05/03" xmlns:pwg="http://www.pwg.org/schemas/2010/12/sm">
  <pwg:Version>2.0</pwg:Version>
  <pwg:ScanRegions>
    <pwg:ScanRegion>
      <pwg:XOffset>0</pwg:XOffset>
      <pwg:YOffset>0</pwg:YOffset>
      <pwg:Width>%d</pwg:Width>
      <pwg:Height>%d</pwg:Height>
      <pwg:ContentRegionUnits>escl:ThreeHundredthsOfInches</pwg:ContentRegionUnits>
    </pwg:ScanRegion>
  </pwg:ScanRegions>
  <pwg:InputSource>Platen</pwg:InputSource>
  <scan:ColorMode>%s</scan:ColorMode>
  <scan:XResolution>%d</scan:XResolution>
  <scan:YResolution>%d</scan:YResolution>
  <pwg:DocumentFormat>image/jpeg</pwg:DocumentFormat>
  <scan:DocumentFormatExt>image/jpeg</scan:DocumentFormatExt>
</scan:ScanSettings>`, w, h, mode, o.dpi(), o.dpi())
}

func scanESCL(ctx context.Context, base string, o Options) (Result, error) {
	c, err := capabilities(ctx, base)
	if err != nil {
		return Result{}, fmt.Errorf("%w: %v", ErrNotFound, err)
	}
	w, h := c.Platen.Caps.MaxWidth, c.Platen.Caps.MaxHeight
	if w <= 0 || h <= 0 {
		w, h = 2550, 3508 // A4 at 300 dpi
	}
	if o.Card {
		w = min(w, cardW*300*100/2540)
		h = min(h, cardH*300*100/2540)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/ScanJobs", strings.NewReader(settingsXML(o, w, h)))
	if err != nil {
		return Result{}, err
	}
	req.Header.Set("Content-Type", "text/xml")
	res, err := esclClient.Do(req)
	if err != nil {
		return Result{}, err
	}
	io.Copy(io.Discard, res.Body)
	res.Body.Close()
	if res.StatusCode == http.StatusServiceUnavailable {
		return Result{}, errors.New("the scanner is busy")
	}
	if res.StatusCode != http.StatusCreated {
		return Result{}, fmt.Errorf("scanner: %s", res.Status)
	}
	job := res.Header.Get("Location")
	if job == "" {
		return Result{}, errors.New("scanner: no job")
	}
	if u, err := url.Parse(base); err == nil {
		if ju, err := u.Parse(job); err == nil {
			job = ju.String()
		}
	}
	job = strings.TrimRight(job, "/")

	// The page comes when the scan head is done; a busy scanner says 503.
	for {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, job+"/NextDocument", nil)
		if err != nil {
			return Result{}, err
		}
		res, err := esclClient.Do(req)
		if err != nil {
			return Result{}, err
		}
		if res.StatusCode == http.StatusServiceUnavailable {
			res.Body.Close()
			select {
			case <-ctx.Done():
				return Result{}, ctx.Err()
			case <-time.After(time.Second):
			}
			continue
		}
		defer res.Body.Close()
		if res.StatusCode != http.StatusOK {
			return Result{}, fmt.Errorf("scanner: %s", res.Status)
		}
		data, err := io.ReadAll(io.LimitReader(res.Body, 300<<20))
		if err != nil {
			return Result{}, err
		}
		return Result{Data: data, Type: http.DetectContentType(data)}, nil
	}
}
