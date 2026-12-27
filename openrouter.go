package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"math"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// OpenRouter (openrouter.ai): AI tools that need a model - removing a
// background, colourising, restoring, editing by instruction, reading text,
// writing the words of a card and choosing a design for it.
// The API key stays here, in <config>/openrouter.json (0600); the page never
// sees it, it only asks this side to make a request. Nothing is sent until
// the user has agreed that pictures, or the words of a card, leave the
// computer: each is agreed to on its own.

const (
	orDefaultBase        = "https://openrouter.ai/api/v1"
	orDefaultImageModel  = "google/gemini-3.1-flash-image"
	orDefaultCutoutModel = "recraft/remove-background"
	orDefaultTextModel   = "google/gemini-3.5-flash-lite"
	orMaxReply           = 80 << 20
	orMaxInput           = 40 << 20
	orMaxPrompt          = 256 << 10
)

type orConfig struct {
	Key         string `json:"key"`
	ImageModel  string `json:"imageModel"`
	CutoutModel string `json:"cutoutModel"`
	TextModel   string `json:"textModel"`
	Consent     bool   `json:"consent"`     // pictures may be sent
	ConsentText bool   `json:"consentText"` // words may be sent
}

type orState struct {
	mu       sync.Mutex
	models   map[string][]orModel // by kind, cached
	cachedAt map[string]time.Time
}

var openRouter = &orState{models: map[string][]orModel{}, cachedAt: map[string]time.Time{}}

// orBase is the API address; PIXMARK_OPENROUTER_URL points it at a test server.
func orBase() string {
	if v := strings.TrimRight(os.Getenv("PIXMARK_OPENROUTER_URL"), "/"); v != "" {
		return v
	}
	return orDefaultBase
}

func (a *App) orFile() string { return filepath.Join(a.store.Dir, "openrouter.json") }

func (a *App) orLoad() orConfig {
	c := orConfig{}
	if data, err := os.ReadFile(a.orFile()); err == nil {
		_ = json.Unmarshal(data, &c)
	}
	if c.ImageModel == "" {
		c.ImageModel = orDefaultImageModel
	}
	if c.CutoutModel == "" {
		c.CutoutModel = orDefaultCutoutModel
	}
	if c.TextModel == "" {
		c.TextModel = orDefaultTextModel
	}
	return c
}

func (a *App) orSaveConfig(c orConfig) error {
	data, err := json.MarshalIndent(c, "", "  ")
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(a.store.Dir, ".openrouter-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if err := tmp.Chmod(0o600); err != nil {
		tmp.Close()
		return err
	}
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), a.orFile())
}

// keyHint shows enough of a key to recognise it: "sk-or-v1…a1b2".
func keyHint(key string) string {
	if len(key) < 12 {
		return strings.Repeat("•", len(key))
	}
	return key[:8] + "…" + key[len(key)-4:]
}

func (a *App) orStatus() map[string]any {
	c := a.orLoad()
	return map[string]any{
		"hasKey":      c.Key != "",
		"keyHint":     keyHint(c.Key),
		"imageModel":  c.ImageModel,
		"cutoutModel": c.CutoutModel,
		"textModel":   c.TextModel,
		"consent":     c.Consent,
		"consentText": c.ConsentText,
		"defaults": map[string]string{
			"imageModel": orDefaultImageModel, "cutoutModel": orDefaultCutoutModel, "textModel": orDefaultTextModel,
		},
	}
}

// A model id is "provider/model" (an optional leading "~" marks an alias).
var modelIDPattern = regexp.MustCompile(`^~?[A-Za-z0-9][A-Za-z0-9_.-]*/[A-Za-z0-9][A-Za-z0-9_.:~-]*$`)

func modelIDRe(s string) bool {
	return len(s) <= 120 && modelIDPattern.MatchString(s) && !strings.Contains(s, "..")
}

func (a *App) orSave(p args) (any, error) {
	c := a.orLoad()
	if p.bool("clearKey") {
		c.Key = ""
	} else if k := p.str("key"); k != "" {
		if len(k) > 300 || strings.ContainsAny(k, " \t\r\n") {
			return nil, fail("err.ai_key")
		}
		c.Key = k
	}
	for key, dst := range map[string]*string{"imageModel": &c.ImageModel, "cutoutModel": &c.CutoutModel, "textModel": &c.TextModel} {
		if v := p.str(key); v != "" {
			if !modelIDRe(v) {
				return nil, fail("err.bad_request")
			}
			*dst = v
		}
	}
	if _, ok := p["consent"]; ok {
		c.Consent = p.bool("consent")
	}
	if _, ok := p["consentText"]; ok {
		c.ConsentText = p.bool("consentText")
	}
	if err := a.orSaveConfig(c); err != nil {
		return nil, fail("err.save", err.Error())
	}
	return a.orStatus(), nil
}

// ── HTTP ────────────────────────────────────────────────────────────────────

type orError struct {
	Error struct {
		Message  string         `json:"message"`
		Code     any            `json:"code"`
		Metadata map[string]any `json:"metadata"`
	} `json:"error"`
}

func (a *App) orRequest(ctx context.Context, method, path string, body any, key string) ([]byte, error) {
	var rd io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		rd = bytes.NewReader(data)
	}
	req, err := http.NewRequestWithContext(ctx, method, orBase()+path, rd)
	if err != nil {
		return nil, err
	}
	if key != "" {
		req.Header.Set("Authorization", "Bearer "+key)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("X-Title", "Pixmark")
	req.Header.Set("User-Agent", "Pixmark/"+Version)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return nil, fail("err.ai_timeout")
		}
		return nil, fail("err.ai_network", err.Error())
	}
	defer res.Body.Close()
	data, err := io.ReadAll(io.LimitReader(res.Body, orMaxReply))
	if err != nil {
		return nil, fail("err.ai_network", err.Error())
	}
	if res.StatusCode/100 != 2 {
		var e orError
		msg := res.Status
		if json.Unmarshal(data, &e) == nil && e.Error.Message != "" {
			msg = e.Error.Message
		}
		switch res.StatusCode {
		case http.StatusUnauthorized:
			return nil, fail("err.ai_key", msg)
		case http.StatusPaymentRequired:
			return nil, fail("err.ai_credits", msg)
		case http.StatusTooManyRequests:
			return nil, fail("err.ai_busy", msg)
		}
		return nil, fail("err.ai_failed", msg)
	}
	return data, nil
}

// orReady: there is a key, and the user agreed to send this kind of thing.
func (a *App) orReady(picture bool) (orConfig, error) {
	c := a.orLoad()
	if c.Key == "" {
		return c, fail("err.ai_no_key")
	}
	if picture && !c.Consent {
		return c, fail("err.ai_no_consent")
	}
	if !picture && !c.ConsentText {
		return c, fail("err.ai_no_consent_text")
	}
	return c, nil
}

// orCheck asks OpenRouter about the key: its name, use and limit.
func (a *App) orCheck() (any, error) {
	c := a.orLoad()
	if c.Key == "" {
		return nil, fail("err.ai_no_key")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	data, err := a.orRequest(ctx, http.MethodGet, "/key", nil, c.Key)
	if err != nil {
		return nil, err
	}
	var r struct {
		Data map[string]any `json:"data"`
	}
	if err := json.Unmarshal(data, &r); err != nil {
		return nil, fail("err.ai_failed", "bad reply")
	}
	out := map[string]any{}
	for _, k := range []string{"label", "usage", "limit", "limit_remaining", "is_free_tier"} {
		if v, ok := r.Data[k]; ok {
			out[k] = v
		}
	}
	return out, nil
}

// ── models ──────────────────────────────────────────────────────────────────

type orModel struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Price       string   `json:"price,omitempty"`
	Aspects     []string `json:"aspects,omitempty"`
	Resolutions []string `json:"resolutions,omitempty"`
	RefsMin     int      `json:"refsMin"`
	RefsMax     int      `json:"refsMax"`
	Transparent bool     `json:"transparent,omitempty"`
	// Image models only: whether it takes a text instruction (a cut-out
	// model takes the picture alone and refuses a prompt), and the request
	// fields it accepts.
	Prompt bool     `json:"prompt,omitempty"`
	Params []string `json:"params,omitempty"`
}

func (m orModel) takes(field string) bool {
	for _, p := range m.Params {
		if p == field {
			return true
		}
	}
	return false
}

// orImageModel looks a model up in the Images API list. ok is false when the
// list cannot be had (offline) or does not name the model: the request is
// then sent as asked.
func (a *App) orImageModel(id string) (orModel, bool) {
	list, err := a.orModels("image")
	if err != nil {
		return orModel{}, false
	}
	models, _ := list.([]orModel)
	for _, m := range models {
		if m.ID == id {
			return m, true
		}
	}
	return orModel{}, false
}

// orModels lists the models for "image" (edit or make a picture from a
// picture: the Images API) or "text" (read a picture, answer in text).
func (a *App) orModels(kind string) (any, error) {
	if kind != "image" && kind != "text" {
		return nil, fail("err.bad_request")
	}
	openRouter.mu.Lock()
	if list, ok := openRouter.models[kind]; ok && time.Since(openRouter.cachedAt[kind]) < 30*time.Minute {
		openRouter.mu.Unlock()
		return list, nil
	}
	openRouter.mu.Unlock()

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	key := a.orLoad().Key
	var list []orModel
	if kind == "image" {
		data, err := a.orRequest(ctx, http.MethodGet, "/images/models", nil, key)
		if err != nil {
			return nil, err
		}
		list, err = parseImageModels(data)
		if err != nil {
			return nil, fail("err.ai_failed", err.Error())
		}
	} else {
		data, err := a.orRequest(ctx, http.MethodGet, "/models?input_modalities=image", nil, key)
		if err != nil {
			return nil, err
		}
		list, err = parseTextModels(data)
		if err != nil {
			return nil, fail("err.ai_failed", err.Error())
		}
	}
	openRouter.mu.Lock()
	openRouter.models[kind] = list
	openRouter.cachedAt[kind] = time.Now()
	openRouter.mu.Unlock()
	return list, nil
}

type orParam struct {
	Type   string   `json:"type"`
	Values []string `json:"values"`
	Min    float64  `json:"min"`
	Max    float64  `json:"max"`
}

func parseImageModels(data []byte) ([]orModel, error) {
	var r struct {
		Data []struct {
			ID     string             `json:"id"`
			Name   string             `json:"name"`
			Params map[string]orParam `json:"supported_parameters"`
			Arch   struct {
				In []string `json:"input_modalities"`
			} `json:"architecture"`
		} `json:"data"`
	}
	if err := json.Unmarshal(data, &r); err != nil {
		return nil, err
	}
	out := []orModel{}
	for _, m := range r.Data {
		refs, ok := m.Params["input_references"]
		if !ok || refs.Max < 1 {
			continue // cannot take a picture to work on
		}
		om := orModel{ID: m.ID, Name: m.Name, RefsMin: int(refs.Min), RefsMax: int(refs.Max)}
		for _, in := range m.Arch.In {
			om.Prompt = om.Prompt || in == "text"
		}
		for k := range m.Params {
			om.Params = append(om.Params, k)
		}
		sort.Strings(om.Params)
		if p, ok := m.Params["aspect_ratio"]; ok {
			om.Aspects = p.Values
		}
		if p, ok := m.Params["resolution"]; ok {
			om.Resolutions = p.Values
		}
		if p, ok := m.Params["background"]; ok {
			for _, v := range p.Values {
				om.Transparent = om.Transparent || v == "transparent"
			}
		}
		out = append(out, om)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out, nil
}

func parseTextModels(data []byte) ([]orModel, error) {
	var r struct {
		Data []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
			Arch struct {
				In  []string `json:"input_modalities"`
				Out []string `json:"output_modalities"`
			} `json:"architecture"`
			Pricing map[string]any `json:"pricing"`
		} `json:"data"`
	}
	if err := json.Unmarshal(data, &r); err != nil {
		return nil, err
	}
	has := func(list []string, v string) bool {
		for _, x := range list {
			if x == v {
				return true
			}
		}
		return false
	}
	out := []orModel{}
	for _, m := range r.Data {
		if !has(m.Arch.In, "image") || !has(m.Arch.Out, "text") || strings.HasSuffix(m.ID, ":batch") {
			continue
		}
		out = append(out, orModel{ID: m.ID, Name: m.Name, Price: perMillion(m.Pricing["prompt"])})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out, nil
}

// perMillion turns a per-token price ("0.0000003") into "$0.30/M".
func perMillion(v any) string {
	s, _ := v.(string)
	f, err := strconv.ParseFloat(s, 64)
	if err != nil || f < 0 {
		return ""
	}
	return "$" + strconv.FormatFloat(math.Round(f*1e6*100)/100, 'f', -1, 64) + "/M"
}

// ── work ────────────────────────────────────────────────────────────────────

func dataURL(b64, mime string) (string, error) {
	switch mime {
	case "image/png", "image/jpeg", "image/webp":
	default:
		return "", fail("err.bad_request")
	}
	if b64 == "" || len(b64) > orMaxInput {
		return "", fail("err.ai_too_big")
	}
	return "data:" + mime + ";base64," + b64, nil
}

// orImage sends a picture (and an instruction) to the Images API and returns
// the picture that comes back: {data: base64, mime, cost}.
func (a *App) orImage(p args) (any, error) {
	c, err := a.orReady(true)
	if err != nil {
		return nil, err
	}
	model := p.str("model")
	if model == "" {
		model = c.ImageModel
	}
	if !modelIDRe(model) {
		return nil, fail("err.bad_request")
	}
	// Send only what the model takes: a cut-out model refuses a prompt, and
	// some models refuse n. A model not in the list gets the request as is.
	info, known := a.orImageModel(model)
	body := map[string]any{"model": model}
	if prompt := p.str("prompt"); prompt != "" && (!known || info.Prompt) {
		body["prompt"] = prompt
	}
	if !known || info.takes("n") {
		body["n"] = 1
	}
	if img := p.str("image"); img != "" {
		u, err := dataURL(img, p.str("mime"))
		if err != nil {
			return nil, err
		}
		body["input_references"] = []any{map[string]any{"type": "image_url", "image_url": map[string]string{"url": u}}}
	}
	for _, k := range []string{"aspect_ratio", "resolution", "background", "output_format"} {
		if v := p.str(k); v != "" && (!known || info.takes(k)) {
			body[k] = v
		}
	}
	if known && body["prompt"] == nil && body["input_references"] == nil {
		return nil, fail("err.bad_request") // nothing for the model to work on
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	data, err := a.orRequest(ctx, http.MethodPost, "/images", body, c.Key)
	if err != nil {
		return nil, err
	}
	var r struct {
		Data []struct {
			B64   string `json:"b64_json"`
			URL   string `json:"url"`
			Media string `json:"media_type"`
		} `json:"data"`
		Usage struct {
			Cost *float64 `json:"cost"`
		} `json:"usage"`
	}
	if err := json.Unmarshal(data, &r); err != nil || len(r.Data) == 0 {
		return nil, fail("err.ai_no_image")
	}
	out := r.Data[0]
	raw := out.B64
	if raw == "" && out.URL != "" {
		bytes, mime, err := downloadResult(ctx, out.URL)
		if err != nil {
			return nil, err
		}
		raw = base64.StdEncoding.EncodeToString(bytes)
		if out.Media == "" {
			out.Media = mime
		}
	}
	if raw == "" {
		return nil, fail("err.ai_no_image")
	}
	raw = strings.TrimPrefix(raw, "data:")
	if i := strings.Index(raw, ";base64,"); i >= 0 && i < 40 {
		if out.Media == "" {
			out.Media = raw[:i]
		}
		raw = raw[i+8:]
	}
	if out.Media == "" {
		out.Media = "image/png"
	}
	reply := map[string]any{"data": raw, "mime": out.Media, "model": model}
	if r.Usage.Cost != nil {
		reply["cost"] = *r.Usage.Cost
	}
	return reply, nil
}

// downloadResult fetches a picture OpenRouter handed back as a link.
func downloadResult(ctx context.Context, raw string) ([]byte, string, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Host == "" {
		return nil, "", fail("err.ai_no_image")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, "", fail("err.ai_no_image")
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, "", fail("err.ai_network", err.Error())
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, "", fail("err.ai_no_image", res.Status)
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, orMaxReply))
	if err != nil {
		return nil, "", fail("err.ai_network", err.Error())
	}
	return data, http.DetectContentType(data), nil
}

// orText asks a model for words, about a picture or without one: {text, cost}.
func (a *App) orText(p args) (any, error) {
	picture := p.str("image") != ""
	c, err := a.orReady(picture)
	if err != nil {
		return nil, err
	}
	model := p.str("model")
	if model == "" {
		model = c.TextModel
	}
	if !modelIDRe(model) {
		return nil, fail("err.bad_request")
	}
	prompt := p.str("prompt")
	if prompt == "" || len(prompt) > orMaxPrompt {
		return nil, fail("err.bad_request")
	}
	content := []any{map[string]any{"type": "text", "text": prompt}}
	if picture {
		u, err := dataURL(p.str("image"), p.str("mime"))
		if err != nil {
			return nil, err
		}
		content = append(content, map[string]any{"type": "image_url", "image_url": map[string]string{"url": u}})
	}
	body := map[string]any{
		"model":    model,
		"messages": []any{map[string]any{"role": "user", "content": content}},
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	data, err := a.orRequest(ctx, http.MethodPost, "/chat/completions", body, c.Key)
	if err != nil {
		return nil, err
	}
	var r struct {
		Choices []struct {
			Message struct {
				Content json.RawMessage `json:"content"`
			} `json:"message"`
		} `json:"choices"`
		Usage struct {
			Cost *float64 `json:"cost"`
		} `json:"usage"`
	}
	if err := json.Unmarshal(data, &r); err != nil || len(r.Choices) == 0 {
		return nil, fail("err.ai_failed", "no answer")
	}
	text := messageText(r.Choices[0].Message.Content)
	reply := map[string]any{"text": text, "model": model}
	if r.Usage.Cost != nil {
		reply["cost"] = *r.Usage.Cost
	}
	return reply, nil
}

// messageText reads a message content that is a string or a list of parts.
func messageText(raw json.RawMessage) string {
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return strings.TrimSpace(s)
	}
	var parts []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	}
	if json.Unmarshal(raw, &parts) == nil {
		var b strings.Builder
		for _, p := range parts {
			if p.Type == "text" {
				b.WriteString(p.Text)
			}
		}
		return strings.TrimSpace(b.String())
	}
	return ""
}

// openLink opens an OpenRouter page (where keys are made) in the browser.
func (a *App) openLink(raw string) error {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Host != "openrouter.ai" {
		return fail("err.bad_url")
	}
	if !a.gui {
		return fail("err.bad_request")
	}
	runtime.BrowserOpenURL(a.ctx, u.String())
	return nil
}
