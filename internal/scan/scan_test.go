package scan

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"golang.org/x/net/dns/dnsmessage"
)

const capsXML = `<?xml version="1.0"?><scan:ScannerCapabilities xmlns:scan="http://schemas.hp.com/imaging/escl/2011/05/03" xmlns:pwg="http://www.pwg.org/schemas/2010/12/sm">
<pwg:MakeAndModel>Test Scanner 9000</pwg:MakeAndModel>
<scan:Platen><scan:PlatenInputCaps><scan:MaxWidth>2550</scan:MaxWidth><scan:MaxHeight>3507</scan:MaxHeight></scan:PlatenInputCaps></scan:Platen>
</scan:ScannerCapabilities>`

// fakeESCL is a scanner: busy twice, then the page.
func fakeESCL(t *testing.T, got *string) *httptest.Server {
	busy := 2
	mux := http.NewServeMux()
	mux.HandleFunc("/eSCL/ScannerCapabilities", func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, capsXML) })
	mux.HandleFunc("/eSCL/ScanJobs", func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		*got = string(b)
		w.Header().Set("Location", "/eSCL/ScanJobs/42")
		w.WriteHeader(http.StatusCreated)
	})
	mux.HandleFunc("/eSCL/ScanJobs/42/NextDocument", func(w http.ResponseWriter, r *http.Request) {
		if busy > 0 {
			busy--
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		w.Write([]byte("\xff\xd8\xff\xe0fakejpeg"))
	})
	return httptest.NewServer(mux)
}

func TestESCL(t *testing.T) {
	var job string
	srv := fakeESCL(t, &job)
	defer srv.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	d, err := Probe(ctx, strings.TrimPrefix(srv.URL, "http://"))
	if err != nil {
		t.Fatal(err)
	}
	if d.Name != "Test Scanner 9000" || d.ID != "escl:"+srv.URL+"/eSCL" {
		t.Fatalf("probe: %+v", d)
	}
	res, err := Scan(ctx, d.ID, Options{DPI: 300, Gray: true, Card: true})
	if err != nil {
		t.Fatal(err)
	}
	if res.Type != "image/jpeg" {
		t.Fatalf("type %q", res.Type)
	}
	for _, want := range []string{"<pwg:Width>1062</pwg:Width>", "<pwg:Height>708</pwg:Height>", "Grayscale8", "<scan:XResolution>300<"} {
		if !strings.Contains(job, want) {
			t.Errorf("job lacks %s:\n%s", want, job)
		}
	}
	if _, err := Probe(ctx, "127.0.0.1:1"); err == nil {
		t.Fatal("nothing there: must fail")
	}
}

func TestMDNSRecords(t *testing.T) {
	b := dnsmessage.NewBuilder(nil, dnsmessage.Header{Response: true})
	b.StartAnswers()
	svc := dnsmessage.MustNewName("_uscan._tcp.local.")
	inst := dnsmessage.MustNewName("Office Scanner._uscan._tcp.local.")
	host := dnsmessage.MustNewName("scanner.local.")
	h := func(n dnsmessage.Name) dnsmessage.ResourceHeader {
		return dnsmessage.ResourceHeader{Name: n, Class: dnsmessage.ClassINET, TTL: 120}
	}
	b.PTRResource(h(svc), dnsmessage.PTRResource{PTR: inst})
	b.StartAdditionals()
	b.SRVResource(h(inst), dnsmessage.SRVResource{Target: host, Port: 8080})
	b.TXTResource(h(inst), dnsmessage.TXTResource{TXT: []string{"rs=eSCL", "ty=Brother DCP-T720"}})
	b.AResource(h(host), dnsmessage.AResource{A: [4]byte{192, 168, 1, 50}})
	packet, err := b.Finish()
	if err != nil {
		t.Fatal(err)
	}
	r := newMDNSRecords()
	r.add(packet)
	d := r.devices()
	if len(d) != 1 || d[0].Name != "Brother DCP-T720" || d[0].ID != "escl:http://192.168.1.50:8080/eSCL" {
		t.Fatalf("%+v", d)
	}
}

func TestSANEList(t *testing.T) {
	d := parseSANEList("epson2:libusb:001:004\tEpson GT-S50\nairscan:e0:HP\tHP LaserJet\n\n")
	if len(d) != 2 || d[0].ID != "sane:epson2:libusb:001:004" || d[1].Name != "HP LaserJet" {
		t.Fatalf("%+v", d)
	}
	args := strings.Join(saneArgs("x", Options{Card: true}, true), " ")
	if !strings.Contains(args, "--resolution 300") || !strings.Contains(args, "-x 90 -y 60") || !strings.Contains(args, "--mode Color") {
		t.Fatal(args)
	}
}
