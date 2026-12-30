package main

import (
	"archive/zip"
	"bufio"
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"math/big"
	"mime"
	"mime/multipart"
	"mime/quotedprintable"
	"net"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/mail"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"
)

var testCert tls.Certificate

// TestMain makes a certificate that this process trusts, so that real TLS can be tested.
func TestMain(m *testing.M) {
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	tpl := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "test"}, NotBefore: time.Now().Add(-time.Hour),
		NotAfter: time.Now().Add(time.Hour), IsCA: true, BasicConstraintsValid: true, DNSNames: []string{"localhost"}}
	der, _ := x509.CreateCertificate(rand.Reader, tpl, tpl, &key.PublicKey, key)
	testCert = tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key}
	f := filepath.Join(os.TempDir(), "duebook-test-ca.pem")
	os.WriteFile(f, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0o600)
	os.Setenv("SSL_CERT_FILE", f)
	code := m.Run()
	os.Remove(f)
	os.Exit(code)
}

type fakeSMTP struct {
	sync.Mutex
	port     string
	mails    []string
	auth     []string
	startTLS bool
	refuse   bool
}

func newFakeSMTP(t *testing.T, startTLS, implicit bool) *fakeSMTP {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { l.Close() })
	_, port, _ := net.SplitHostPort(l.Addr().String())
	f := &fakeSMTP{port: port, startTLS: startTLS}
	conf := &tls.Config{Certificates: []tls.Certificate{testCert}}
	go func() {
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			if implicit {
				c = tls.Server(c, conf)
			}
			go f.serve(c, conf)
		}
	}()
	return f
}

func (f *fakeSMTP) serve(c net.Conn, conf *tls.Config) {
	defer c.Close()
	r := bufio.NewReader(c)
	say := func(s string) { io.WriteString(c, s+"\r\n") }
	say("220 fake")
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			return
		}
		switch cmd := strings.ToUpper(strings.TrimSpace(line)); {
		case strings.HasPrefix(cmd, "EHLO"):
			if f.startTLS {
				say("250-fake\r\n250-STARTTLS\r\n250 AUTH PLAIN")
			} else {
				say("250-fake\r\n250 AUTH PLAIN")
			}
		case cmd == "STARTTLS":
			say("220 go")
			c = tls.Server(c, conf)
			r = bufio.NewReader(c)
		case strings.HasPrefix(cmd, "AUTH PLAIN"):
			b, _ := base64.StdEncoding.DecodeString(strings.Fields(line)[2])
			f.Lock()
			f.auth = append(f.auth, string(b))
			f.Unlock()
			say("235 ok")
		case cmd == "DATA":
			say("354 go")
			var m strings.Builder
			for {
				l, err := r.ReadString('\n')
				if err != nil {
					return
				}
				if l == ".\r\n" {
					break
				}
				m.WriteString(l)
			}
			f.Lock()
			if f.refuse {
				say("550 no")
			} else {
				f.mails = append(f.mails, m.String())
				say("250 ok")
			}
			f.Unlock()
		case cmd == "QUIT":
			say("221 bye")
			return
		default:
			say("250 ok")
		}
	}
}

type client struct {
	t    *testing.T
	http *http.Client
	url  string
}

func (c *client) do(method, path string, form url.Values) (int, string) {
	c.t.Helper()
	req, _ := http.NewRequest(method, c.url+path, strings.NewReader(form.Encode()))
	if method == "POST" {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		req.Header.Set("Origin", c.url)
	}
	r, err := c.http.Do(req)
	if err != nil {
		c.t.Fatal(err)
	}
	defer r.Body.Close()
	b, _ := io.ReadAll(r.Body)
	return r.StatusCode, string(b)
}

func (c *client) post(path string, kv ...string) (int, string) {
	c.t.Helper()
	v := url.Values{}
	for i := 0; i < len(kv); i += 2 {
		v.Set(kv[i], kv[i+1])
	}
	return c.do("POST", path, v)
}

func newClient(t *testing.T, s *httptest.Server) *client {
	jar, _ := cookiejar.New(nil)
	return &client{t, &http.Client{Jar: jar}, s.URL}
}

const pw = "correct horse"

func setup(t *testing.T) (*App, *httptest.Server, *client) {
	t.Helper()
	a, err := newApp(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	a.now = func() time.Time { return d("2025-02-01") }
	s := httptest.NewServer(a.handler())
	t.Cleanup(func() { s.Close(); a.db.Close() })
	c := newClient(t, s)
	if code, body := c.post("/setup", "code", "wrong", "name", "anna", "password", pw); code != 400 || !strings.Contains(body, "setup code is wrong") {
		t.Fatal("setup must need the code:", code)
	}
	code, body := c.post("/setup", "code", a.setupCode, "name", "anna", "email", "anna@example.org", "password", pw)
	if code != 200 || !strings.Contains(body, "What comes next") {
		t.Fatal(code, body)
	}
	return a, s, c
}

func (c *client) upload(path, name string, data []byte) (int, string) {
	var b bytes.Buffer
	m := multipart.NewWriter(&b)
	w, _ := m.CreateFormFile("file", name)
	w.Write(data)
	m.Close()
	r, err := c.http.Post(c.url+path, m.FormDataContentType(), &b)
	if err != nil {
		c.t.Fatal(err)
	}
	defer r.Body.Close()
	x, _ := io.ReadAll(r.Body)
	return r.StatusCode, string(x)
}

func TestWalkThrough(t *testing.T) {
	a, s, c := setup(t)
	if code, _ := c.post("/setup", "code", a.setupCode, "name", "evil", "password", pw); code != 404 {
		t.Error("second setup must fail", code)
	}
	code, body := c.post("/items/new", "kind", "contract", "title", "Internet <b>", "party", "Telco", "start", "2025-01-01",
		"term_months", "12", "renew_months", "12", "notice", "3", "notice_unit", "months", "leads", "60, 14")
	if code != 200 || !strings.Contains(body, "2025-09-30") || strings.Contains(body, "Internet <b>") || !strings.Contains(body, "Internet &lt;b&gt;") {
		t.Fatal(code, body)
	}
	c.post("/items/new", "kind", "inspection", "title", "Boiler", "start", "2024-01-10", "interval", "1", "interval_unit", "years", "leads", "30")
	if _, body = c.do("GET", "/", nil); !strings.Contains(body, "Overdue") || !strings.Contains(body, "22 days overdue") {
		t.Error(body)
	}
	c.post("/items/2/act", "do", "done", "date", "2025-01-30", "text", "Mr. Müller, no defects")
	if _, body = c.do("GET", "/items/2", nil); !strings.Contains(body, "2026-01-30") || !strings.Contains(body, "Müller") {
		t.Error(body)
	}
	c.post("/items/2/act", "do", "done", "date", "2023-01-01")
	if _, body = c.do("GET", "/items/2", nil); !strings.Contains(body, "2026-01-30") {
		t.Error("an old record must not move the deadline back")
	}
	if code, _ = c.post("/items/2/act", "do", "done", "date", "2025-03-01"); code != 400 {
		t.Error("future inspection accepted")
	}
	c.post("/items/1/act", "do", "cancel", "date", "2025-02-01")
	if _, body = c.do("GET", "/items/1", nil); !strings.Contains(body, "Cancelled contract ends") || !strings.Contains(body, "2025-12-31") {
		t.Error(body)
	}
	for _, x := range [][]string{{"title", ""}, {"title", "x", "start", "2025-02-30"}, {"title", "x", "term_months", "-1"}, {"title", "x", "leads", "abc"}, {"title", "x", "user_id", "99"}, {"title", strings.Repeat("x", 201)}} {
		if code, _ := c.post("/items/new", append([]string{"kind", "contract"}, x...)...); code != 400 {
			t.Error("accepted", x, code)
		}
	}
	for q, want := range map[string]bool{"telco": true, "100%": false, "_": false, "' OR 1=1 --": false} {
		_, body = c.do("GET", "/items?q="+url.QueryEscape(q), nil)
		if strings.Contains(body, "/items/1\"") != want {
			t.Error("search", q)
		}
	}
	if _, body = c.do("GET", "/report", nil); !strings.Contains(body, "Müller") {
		t.Error(body)
	}
	for _, p := range []string{"/items/999", "/items/x", "/docs/9", "/nothing"} {
		if code, _ := c.do("GET", p, nil); code != 404 {
			t.Error(p, code)
		}
	}
	if code, _ = c.post("/items/2/act", "do", "delete"); code != 400 {
		t.Error("delete without confirmation")
	}
	c.post("/items/2/act", "do", "delete", "confirm", "yes")
	if code, _ = c.do("GET", "/items/2", nil); code != 404 {
		t.Error("not deleted")
	}
	_ = s
}

func TestFilesCalendarExportBackup(t *testing.T) {
	a, s, c := setup(t)
	c.post("/items/new", "kind", "warranty", "title", "=1+1 Waschmaschine; gut, günstig", "start", "2025-01-15", "term_months", "24")
	evil := []byte("<script>alert(1)</script>")
	if code, body := c.upload("/items/1/docs", `..\..\účtenka "x".html`, evil); code != 200 || !strings.Contains(body, "účtenka _x_.html") {
		t.Fatal(code, body)
	}
	if code, _ := c.upload("/items/1/docs", "empty", nil); code != 400 {
		t.Error("empty file", code)
	}
	if code, _ := c.upload("/items/1/docs", "big", make([]byte, maxUpload+2<<20)); code != 413 {
		t.Error("big file", code)
	}
	r, err := c.http.Get(s.URL + "/docs/1")
	if err != nil {
		t.Fatal(err)
	}
	got, _ := io.ReadAll(r.Body)
	r.Body.Close()
	if !bytes.Equal(got, evil) || r.Header.Get("Content-Type") != "application/octet-stream" || !strings.HasPrefix(r.Header.Get("Content-Disposition"), "attachment") || !strings.Contains(r.Header.Get("Content-Security-Policy"), "sandbox") {
		t.Error(r.Header)
	}

	_, body := c.do("GET", "/settings", nil)
	cal := regexp.MustCompile(`/calendar/[\w-]+\.ics`).FindString(body)
	out := newClient(t, s)
	if code, ics := out.do("GET", cal, nil); code != 200 || !strings.Contains(ics, "DTSTART;VALUE=DATE:20270114") || !strings.Contains(ics, `\; gut\, g`) {
		t.Error(code, ics)
	} else {
		for _, l := range strings.Split(ics, "\r\n") {
			if len(l) > 75 {
				t.Error("line too long", l)
			}
		}
	}
	c.post("/settings", "do", "calendar")
	if code, _ := out.do("GET", cal, nil); code != 404 {
		t.Error("the old calendar address still works")
	}

	_, z := c.do("GET", "/export.zip", nil)
	zr, err := zip.NewReader(strings.NewReader(z), int64(len(z)))
	if err != nil {
		t.Fatal(err)
	}
	names := map[string]string{}
	for _, f := range zr.File {
		rc, _ := f.Open()
		b, _ := io.ReadAll(rc)
		names[f.Name] = string(b)
	}
	if names["files/1-1-účtenka _x_.html"] != string(evil) || !strings.Contains(names["items.csv"], "'=1+1 Wasch") {
		t.Error(names)
	}
	var js []map[string]any
	if err := json.Unmarshal([]byte(names["items.json"]), &js); err != nil || js[0]["start"] != "2025-01-15" || js[0]["next_deadline"] != "2027-01-14" {
		t.Error(err, js)
	}

	// backup, change, restore
	code, db := c.do("GET", "/backup", nil)
	if code != 200 || !strings.HasPrefix(db, "SQLite format 3") {
		t.Fatal(code)
	}
	file := filepath.Join(t.TempDir(), "b.db")
	os.WriteFile(file, []byte(db), 0o600)
	c.post("/items/1/act", "do", "delete", "confirm", "yes")
	dir := a.dir
	a.db.Close()
	junk := filepath.Join(t.TempDir(), "junk")
	os.WriteFile(junk, []byte("hello, this is no database, really not one at all............"), 0o600)
	if _, err := restore(dir, junk); err == nil {
		t.Error("junk restored")
	}
	cut := filepath.Join(t.TempDir(), "cut")
	os.WriteFile(cut, []byte(db[:len(db)/2]), 0o600)
	if _, err := restore(dir, cut); err == nil {
		t.Error("damaged backup restored")
	}
	kept, err := restore(dir, file)
	if err != nil || kept == "" {
		t.Fatal(kept, err)
	}
	b, err := newApp(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer b.db.Close()
	if b.setupCode != "" {
		t.Error("setup open after restore")
	}
	var n, sessions int
	b.db.QueryRow("SELECT count(*) FROM docs").Scan(&n)
	b.db.QueryRow("SELECT count(*) FROM sessions").Scan(&sessions)
	if n != 1 || sessions != 0 {
		t.Error("docs", n, "sessions", sessions)
	}
	for i := 0; i < 10; i++ {
		if err := b.nightly(d("2025-01-01").AddDate(0, 0, i)); err != nil {
			t.Fatal(err)
		}
	}
	if l, _ := filepath.Glob(filepath.Join(dir, "backups", "*")); len(l) != 7 {
		t.Error("backups kept:", l)
	}
}

func TestSecurity(t *testing.T) {
	a, s, c := setup(t)
	c.post("/items/new", "kind", "document", "title", "Passport")
	c.upload("/items/1/docs", "scan.pdf", []byte("x"))
	out := newClient(t, s)
	for _, p := range []string{"/", "/items", "/items/1", "/docs/1", "/settings", "/backup", "/export.zip", "/report", "/items/new", "/items/1/edit"} {
		if _, body := out.do("GET", p, nil); !strings.Contains(body, "Log in") || strings.Contains(body, "Passport") {
			t.Error("open without login:", p)
		}
	}
	// forged request from another site
	for _, h := range []map[string]string{{"Origin": "https://evil.example"}, {"Sec-Fetch-Site": "cross-site"}, {"Origin": "null"}} {
		req, _ := http.NewRequest("POST", s.URL+"/items/1/act", strings.NewReader("do=delete&confirm=yes"))
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		for k, v := range h {
			req.Header.Set(k, v)
		}
		r, _ := c.http.Do(req)
		r.Body.Close()
		if r.StatusCode != 403 {
			t.Error("forged request passed", h, r.StatusCode)
		}
	}
	// member without admin rights
	if code, _ := c.post("/users", "do", "add", "name", "bob", "password", "short"); code != 400 {
		t.Error("short password")
	}
	c.post("/users", "do", "add", "name", "bob", "password", pw)
	bob := newClient(t, s)
	bob.post("/login", "name", "BOB", "password", pw)
	for _, p := range []string{"/backup", "/export.zip"} {
		if code, _ := bob.do("GET", p, nil); code != 404 {
			t.Error("member can open", p, code)
		}
	}
	if code, _ := bob.post("/users", "do", "add", "name", "x", "password", pw, "admin", "1"); code != 404 {
		t.Error("member can add users")
	}
	if code, _ := bob.do("GET", "/items/1", nil); code != 200 {
		t.Error("member cannot log in")
	}
	// deleting a user ends the login
	c.post("/users", "do", "delete", "id", "2")
	if _, body := bob.do("GET", "/", nil); !strings.Contains(body, "Log in") {
		t.Error("deleted user is still logged in")
	}
	// password change ends other sessions
	second := newClient(t, s)
	second.post("/login", "name", "anna", "password", pw)
	if code, _ := c.post("/settings", "do", "password", "old", "wrong", "password", "a new password"); code != 400 {
		t.Error("changed without the old password")
	}
	c.post("/settings", "do", "password", "old", pw, "password", "a new password")
	if _, body := second.do("GET", "/", nil); !strings.Contains(body, "Log in") {
		t.Error("other session survived")
	}
	if _, body := c.do("GET", "/", nil); !strings.Contains(body, "What comes next") {
		t.Error("own session lost")
	}
	// guessing
	for i := 0; i < 5; i++ {
		out.post("/login", "name", "anna", "password", fmt.Sprint("guess number ", i))
	}
	if code, _ := out.post("/login", "name", "anna", "password", "a new password"); code != 429 {
		t.Error("no limit on guessing", code)
	}
	// headers and cookie
	r, _ := http.Get(s.URL + "/login")
	r.Body.Close()
	if !strings.Contains(r.Header.Get("Content-Security-Policy"), "default-src 'none'") || r.Header.Get("X-Content-Type-Options") != "nosniff" {
		t.Error(r.Header)
	}
	a.secure = true
	a.limit = newLimiter()
	jarless := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	r, _ = jarless.PostForm(s.URL+"/login", url.Values{"name": {"anna"}, "password": {"a new password"}})
	r.Body.Close()
	if ck := r.Cookies(); len(ck) != 1 || !ck[0].HttpOnly || !ck[0].Secure || ck[0].SameSite != http.SameSiteLaxMode {
		t.Error(ck)
	}
	// nothing readable in the database
	var stored, tok string
	a.db.QueryRow("SELECT pw FROM users WHERE name='anna'").Scan(&stored)
	a.db.QueryRow("SELECT token FROM sessions LIMIT 1").Scan(&tok)
	if !strings.HasPrefix(stored, "argon2id$") || len(tok) != 64 {
		t.Error(stored, tok)
	}
}

func TestReminders(t *testing.T) {
	a, _, c := setup(t)
	c.post("/users", "do", "add", "name", "bob", "email", "bob@example.org", "password", pw)
	c.post("/items/new", "kind", "contract", "title", "Poistenie áut\r\nBcc: evil@example.org", "start", "2025-01-01", "term_months", "12", "renew_months", "12", "notice", "3", "notice_unit", "months", "leads", "60, 14", "user_id", "1")
	c.post("/items/new", "kind", "inspection", "title", "Ladder", "start", "2024-10-10", "interval", "12", "interval_unit", "months", "leads", "7")
	f := newFakeSMTP(t, true, false)
	m := &SMTP{Host: "localhost", Port: f.port, User: "u", Pass: "p", From: "duebook@example.org", Security: "starttls"}
	run := func(day string, want int) string {
		t.Helper()
		f.Lock()
		f.mails = nil
		f.Unlock()
		n, err := remind(a.db, m.Send, "https://due.example.org", d(day))
		if err != nil || n != want || len(f.mails) != want {
			t.Fatalf("%s: %d mails, %d arrived, want %d (%v)", day, n, len(f.mails), want, err)
		}
		return strings.Join(f.mails, "\n=====\n")
	}
	run("2025-07-31", 0)
	raw := run("2025-08-01", 1) // 60 days before 30 Sep, only anna
	msg, err := mail.ReadMessage(strings.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	subject, _ := new(mime.WordDecoder).DecodeHeader(msg.Header.Get("Subject"))
	body, _ := io.ReadAll(quotedprintable.NewReader(msg.Body))
	if msg.Header.Get("Bcc") != "" || !strings.Contains(subject, "Poistenie áut") || !strings.Contains(string(body), "2025-09-30 (in 60 days)") ||
		!strings.Contains(string(body), "https://due.example.org/items/1") || msg.Header.Get("To") != "<anna@example.org>" && msg.Header.Get("To") != "anna@example.org" {
		t.Error(subject, msg.Header, string(body))
	}
	if len(f.auth) == 0 || f.auth[0] != "\x00u\x00p" {
		t.Error("auth", f.auth)
	}
	run("2025-08-02", 0)
	// server was off on the day of the 14 day reminder: sent later
	run("2025-09-20", 1)
	run("2025-09-21", 0)
	// refused mail is tried again
	f.refuse = true
	if _, err := remind(a.db, m.Send, "", d("2025-10-05")); err == nil {
		t.Error("refusal not reported")
	}
	f.refuse = false
	if both := run("2025-10-05", 2); strings.Count(both, "Ladder") < 2 {
		t.Error(both)
	}
	run("2025-10-11", 2) // 1 day overdue
	run("2025-10-12", 0)
	run("2025-10-18", 2) // next week
	// after an inspection the new deadline starts fresh
	a.now = func() time.Time { return d("2025-10-20") }
	c.post("/items/2/act", "do", "done")
	run("2025-10-20", 0)
	run("2026-10-14", 2)
}

func TestSMTPSecurity(t *testing.T) {
	plain := newFakeSMTP(t, false, false)
	m := &SMTP{Host: "localhost", Port: plain.port, User: "u", Pass: "p", From: "a@example.org", Security: "starttls"}
	if err := m.Send("b@example.org", "x", "y"); err == nil || !strings.Contains(err.Error(), "STARTTLS") {
		t.Error("must refuse a server without encryption:", err)
	}
	if len(plain.auth) != 0 {
		t.Error("password sent in the clear")
	}
	m.Security, m.Pass, m.User = "none", "", ""
	if err := m.Send("b@example.org", "x", "y"); err != nil {
		t.Error(err)
	}
	implicit := newFakeSMTP(t, false, true)
	m = &SMTP{Host: "localhost", Port: implicit.port, User: "u", Pass: "p", From: "a@example.org", Security: "tls"}
	if err := m.Send("b@example.org", "x", "y"); err != nil || len(implicit.mails) != 1 {
		t.Error(err)
	}
	m.Host = "127.0.0.1" // name not in the certificate
	var ce *tls.CertificateVerificationError
	if err := m.Send("b@example.org", "x", "y"); !errors.As(err, &ce) {
		t.Error("wrong certificate accepted:", err)
	}
	for _, bad := range []string{"", "x", "a@b.c\r\nBcc: d@e.f", "Name <a@b.c>", "a@b.c, d@e.f"} {
		if m.Send(bad, "x", "y") == nil {
			t.Error("recipient accepted", bad)
		}
	}
	t.Setenv("SMTP_HOST", "h")
	t.Setenv("SMTP_FROM", "a@b.cz")
	t.Setenv("SMTP_SECURITY", "none")
	t.Setenv("SMTP_PASS", "p")
	if _, err := smtpFromEnv(); err == nil {
		t.Error("password without encryption accepted")
	}
}

func TestFreeVersion(t *testing.T) {
	_, _, c := setup(t)
	t.Setenv("DUEBOOK_DEMO_FREE", "1")
	c.post("/users", "do", "add", "name", "b", "password", pw)
	if code, body := c.post("/users", "do", "add", "name", "c", "password", pw); code != 400 || !strings.Contains(body, "2 users") {
		t.Error(code)
	}
	if _, body := c.do("GET", "/report", nil); !strings.Contains(body, "Paid version") {
		t.Error("report open")
	}
}

func TestCleanName(t *testing.T) {
	for in, want := range map[string]string{"a.pdf": "a.pdf", "../../etc/passwd": "passwd", "..": "file", "": "file", "a\r\nb.pdf": "a__b.pdf", "x\u202egpj.exe": "x_gpj.exe"} {
		if got := cleanName(in); got != want {
			t.Errorf("%q: %q", in, got)
		}
	}
	if n := len([]rune(cleanName(strings.Repeat("š", 500) + ".pdf"))); n > 120 {
		t.Error(n)
	}
}
