package main

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"strconv"
)

// serve runs the same app in a browser, without a window: the page and the
// Go side talk over POST /api/call instead of the Wails bridge.
//
// It is for this computer only. It listens on loopback, answers only to a
// loopback Host header (so a web page cannot reach it through DNS rebinding),
// and needs a random token that is printed at start: opening /?t=<token>
// sets a SameSite=Strict cookie, and every other request must carry it.
func serve(addr string, app *App, handler http.Handler) error {
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return err
	}
	if ip := net.ParseIP(host); host != "localhost" && (ip == nil || !ip.IsLoopback()) {
		return fmt.Errorf("--serve listens on this computer only (127.0.0.1, ::1 or localhost), not %q", host)
	}
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	port := strconv.Itoa(ln.Addr().(*net.TCPAddr).Port)
	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return err
	}
	token := hex.EncodeToString(raw)

	fmt.Printf("img-editor %s: open http://127.0.0.1:%s/?t=%s\n", Version, port, token)
	return http.Serve(ln, guard(port, token, app, handler))
}

const tokenCookie = "img_editor_token"

// guard checks the Host header and the token, then answers /api/call itself
// and hands everything else to the asset handler.
func guard(port, token string, app *App, handler http.Handler) http.Handler {
	hosts := map[string]bool{
		"127.0.0.1:" + port: true,
		"localhost:" + port: true,
		"[::1]:" + port:     true,
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !hosts[r.Host] {
			http.Error(w, "forbidden host", http.StatusForbidden)
			return
		}
		if r.URL.Path == "/" && r.URL.Query().Has("t") {
			if subtle.ConstantTimeCompare([]byte(r.URL.Query().Get("t")), []byte(token)) != 1 {
				http.Error(w, "wrong token", http.StatusForbidden)
				return
			}
			http.SetCookie(w, &http.Cookie{
				Name: tokenCookie, Value: token, Path: "/",
				HttpOnly: true, SameSite: http.SameSiteStrictMode,
			})
			http.Redirect(w, r, "/", http.StatusSeeOther)
			return
		}
		c, err := r.Cookie(tokenCookie)
		if err != nil || subtle.ConstantTimeCompare([]byte(c.Value), []byte(token)) != 1 {
			http.Error(w, "open the address printed when the server started", http.StatusForbidden)
			return
		}
		if r.URL.Path == "/api/call" {
			if r.Method != http.MethodPost {
				http.Error(w, "POST only", http.StatusMethodNotAllowed)
				return
			}
			var req struct {
				Action  string         `json:"action"`
				Payload map[string]any `json:"payload"`
			}
			r.Body = http.MaxBytesReader(w, r.Body, 256<<20)
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
				http.Error(w, "bad request", http.StatusBadRequest)
				return
			}
			if req.Payload == nil {
				req.Payload = map[string]any{}
			}
			data, err := app.Call(req.Action, req.Payload)
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set("Cache-Control", "no-store")
			if err != nil {
				_ = json.NewEncoder(w).Encode(map[string]any{"error": err.Error()})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"data": data})
			return
		}
		handler.ServeHTTP(w, r)
	})
}
