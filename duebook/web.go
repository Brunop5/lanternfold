package main

import (
	"archive/zip"
	"context"
	"database/sql"
	"embed"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"html/template"
	"io"
	"log"
	"mime"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
)

//go:embed web
var webFS embed.FS

const maxUpload = 25 << 20

var kinds = []struct{ ID, Name string }{{"contract", "Contract"}, {"warranty", "Warranty"}, {"inspection", "Inspection"}, {"document", "Document"}}

func kindName(id string) string {
	for _, k := range kinds {
		if k.ID == id {
			return k.Name
		}
	}
	return ""
}

var pages = template.Must(template.New("").Funcs(template.FuncMap{
	"day": day, "kind": kindName, "indays": inDays,
	"size": func(n int64) string {
		if n < 1<<20 {
			return fmt.Sprintf("%d KB", (n+1023)/1024)
		}
		return fmt.Sprintf("%.1f MB", float64(n)/(1<<20))
	},
	"level": func(left int) string {
		if left < 0 {
			return "late"
		} else if left <= 30 {
			return "soon"
		}
		return "ok"
	},
}).ParseFS(webFS, "web/*.html"))

type ctxKey struct{}

func user(r *http.Request) *User { u, _ := r.Context().Value(ctxKey{}).(*User); return u }

type userError struct{ error }

func bad(format string, a ...any) error { return userError{fmt.Errorf(format, a...)} }

var errNotFound = errors.New("not found")

// ---- login limiter ----

type limiter struct {
	sync.Mutex
	fails map[string][]time.Time
}

func newLimiter() *limiter { return &limiter{fails: map[string][]time.Time{}} }

func (l *limiter) blocked(key string, max int) bool {
	l.Lock()
	defer l.Unlock()
	var keep []time.Time
	for _, t := range l.fails[key] {
		if time.Since(t) < 15*time.Minute {
			keep = append(keep, t)
		}
	}
	if len(keep) == 0 {
		delete(l.fails, key)
	} else {
		l.fails[key] = keep
	}
	return len(keep) >= max
}

func (l *limiter) fail(keys ...string) {
	l.Lock()
	defer l.Unlock()
	if len(l.fails) > 10000 {
		l.fails = map[string][]time.Time{}
	}
	for _, k := range keys {
		l.fails[k] = append(l.fails[k], time.Now())
	}
}

func (l *limiter) reset(key string) { l.Lock(); delete(l.fails, key); l.Unlock() }

func (a *App) ip(r *http.Request) string {
	if a.trustProx {
		if x := strings.Split(r.Header.Get("X-Forwarded-For"), ","); x[len(x)-1] != "" {
			return strings.TrimSpace(x[len(x)-1]) // the entry our own proxy added
		}
	}
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	return host
}

// ---- routing ----

func (a *App) handler() http.Handler {
	m := http.NewServeMux()
	open := func(p string, h func(http.ResponseWriter, *http.Request) error) { m.Handle(p, a.wrap(h)) }
	in := func(p string, h func(http.ResponseWriter, *http.Request) error) {
		m.Handle(p, a.wrap(a.login(h, false)))
	}
	admin := func(p string, h func(http.ResponseWriter, *http.Request) error) {
		m.Handle(p, a.wrap(a.login(h, true)))
	}
	open("GET /health", func(w http.ResponseWriter, r *http.Request) error {
		_, err := a.db.Exec("SELECT 1")
		if err == nil {
			io.WriteString(w, "ok")
		}
		return err
	})
	open("GET /style.css", func(w http.ResponseWriter, r *http.Request) error {
		b, _ := webFS.ReadFile("web/style.css")
		w.Header().Set("Content-Type", "text/css; charset=utf-8")
		w.Header().Set("Cache-Control", "max-age=3600")
		w.Write(b)
		return nil
	})
	open("GET /login", a.loginPage)
	open("POST /login", a.doLogin)
	open("POST /setup", a.doSetup)
	open("GET /calendar/{token}", a.calendar)
	in("POST /logout", a.logout)
	in("GET /{$}", a.home)
	in("GET /items", a.list)
	in("GET /items/new", a.form)
	in("POST /items/new", a.save)
	in("GET /items/{id}", a.show)
	in("GET /items/{id}/edit", a.form)
	in("POST /items/{id}/edit", a.save)
	in("POST /items/{id}/act", a.act)
	in("POST /items/{id}/docs", a.upload)
	in("GET /docs/{id}", a.download)
	in("POST /docs/{id}/delete", a.deleteDoc)
	in("GET /report", a.report)
	in("GET /settings", a.settings)
	in("POST /settings", a.saveSettings)
	admin("POST /users", a.saveUser)
	admin("GET /backup", a.backup)
	admin("GET /export.zip", a.export)
	csrf := http.NewCrossOriginProtection()
	if a.base != "" {
		if err := csrf.AddTrustedOrigin(a.base); err != nil {
			log.Print("BASE_URL: ", err)
		}
	}
	return csrf.Handler(m)
}

func (a *App) wrap(h func(http.ResponseWriter, *http.Request) error) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hd := w.Header()
		hd.Set("Content-Security-Policy", "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'")
		hd.Set("X-Content-Type-Options", "nosniff")
		hd.Set("X-Frame-Options", "DENY")
		hd.Set("Referrer-Policy", "same-origin")
		hd.Set("Cache-Control", "no-store")
		if a.secure {
			hd.Set("Strict-Transport-Security", "max-age=31536000")
		}
		r.Body = http.MaxBytesReader(w, r.Body, maxUpload+1<<20)
		err := h(w, r)
		var ue userError
		var tooBig *http.MaxBytesError
		switch {
		case err == nil:
		case errors.As(err, &ue):
			w.WriteHeader(400)
			a.page(w, r, "message", map[string]any{"Title": "Please check", "Text": ue.Error()})
		case errors.As(err, &tooBig):
			w.WriteHeader(413)
			a.page(w, r, "message", map[string]any{"Title": "Too large", "Text": "Files can have up to 25 MB."})
		case errors.Is(err, errNotFound), errors.Is(err, sql.ErrNoRows):
			w.WriteHeader(404)
			a.page(w, r, "message", map[string]any{"Title": "Not found", "Text": "This page or entry does not exist."})
		default:
			log.Printf("%s %s: %v", r.Method, r.URL.Path, err)
			w.WriteHeader(500)
			a.page(w, r, "message", map[string]any{"Title": "Error", "Text": "Something went wrong. Details are in the server log."})
		}
	})
}

func (a *App) page(w http.ResponseWriter, r *http.Request, name string, data map[string]any) error {
	data["Me"] = user(r)
	data["Pro"] = isPro()
	data["Kinds"] = kinds
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	return pages.ExecuteTemplate(w, name, data)
}

func (a *App) login(h func(http.ResponseWriter, *http.Request) error, admin bool) func(http.ResponseWriter, *http.Request) error {
	return func(w http.ResponseWriter, r *http.Request) error {
		c, err := r.Cookie("duebook")
		if err == nil {
			u, err := scanUser(a.db.QueryRow("SELECT u.id,name,email,pw,admin,cal FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires>?", hashToken(c.Value), time.Now().Unix()))
			if err == nil {
				if admin && !u.Admin {
					return errNotFound
				}
				return h(w, r.WithContext(context.WithValue(r.Context(), ctxKey{}, u)))
			}
			if !errors.Is(err, sql.ErrNoRows) {
				return err
			}
		}
		http.Redirect(w, r, "/login", http.StatusSeeOther)
		return nil
	}
}

func (a *App) session(w http.ResponseWriter, id int64) error {
	t := token()
	end := time.Now().Add(30 * 24 * time.Hour)
	if _, err := a.db.Exec("INSERT INTO sessions VALUES(?,?,?)", hashToken(t), id, end.Unix()); err != nil {
		return err
	}
	http.SetCookie(w, &http.Cookie{Name: "duebook", Value: t, Path: "/", HttpOnly: true, Secure: a.secure, SameSite: http.SameSiteLaxMode, Expires: end})
	return nil
}

func (a *App) needSetup() (bool, error) {
	var n int
	err := a.db.QueryRow("SELECT count(*) FROM users").Scan(&n)
	return n == 0, err
}

func (a *App) loginPage(w http.ResponseWriter, r *http.Request) error {
	setup, err := a.needSetup()
	if err != nil {
		return err
	}
	return a.page(w, r, "login", map[string]any{"Setup": setup})
}

func (a *App) doLogin(w http.ResponseWriter, r *http.Request) error {
	name, ip := strings.TrimSpace(r.FormValue("name")), a.ip(r)
	uk, ik := "u:"+strings.ToLower(name)+"|"+ip, "ip:"+ip
	fail := func(code int, text string) error {
		w.WriteHeader(code)
		return a.page(w, r, "login", map[string]any{"Error": text})
	}
	if a.limit.blocked(uk, 5) || a.limit.blocked(ik, 30) {
		return fail(429, "Too many attempts. Please wait 15 minutes.")
	}
	u, err := scanUser(a.db.QueryRow("SELECT "+userCols+" FROM users WHERE name=?", name))
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	stored := dummyHash // same work for unknown names
	if err == nil {
		stored = u.pw
	}
	pw := r.FormValue("password")
	if len(pw) > 200 || !checkPW(stored, pw) || err != nil {
		a.limit.fail(uk, ik)
		log.Printf("failed login from %s", ip)
		return fail(401, "Name or password is wrong.")
	}
	a.limit.reset(uk)
	if err := a.session(w, u.ID); err != nil {
		return err
	}
	http.Redirect(w, r, "/", http.StatusSeeOther)
	return nil
}

var setupLock sync.Mutex

func (a *App) doSetup(w http.ResponseWriter, r *http.Request) error {
	setupLock.Lock()
	defer setupLock.Unlock()
	setup, err := a.needSetup()
	if err != nil {
		return err
	}
	if !setup || a.setupCode == "" {
		return errNotFound
	}
	ik := "setup:" + a.ip(r)
	if a.limit.blocked(ik, 10) {
		return bad("Too many attempts. Please wait 15 minutes.")
	}
	if hashToken(strings.TrimSpace(r.FormValue("code"))) != hashToken(a.setupCode) {
		a.limit.fail(ik)
		return bad("The setup code is wrong. It is printed in the log of the server.")
	}
	if err := addUser(a.db, r.FormValue("name"), r.FormValue("email"), r.FormValue("password"), true); err != nil {
		return userError{err}
	}
	return a.doLogin(w, r)
}

func (a *App) logout(w http.ResponseWriter, r *http.Request) error {
	if c, err := r.Cookie("duebook"); err == nil {
		a.db.Exec("DELETE FROM sessions WHERE token=?", hashToken(c.Value))
	}
	http.SetCookie(w, &http.Cookie{Name: "duebook", Path: "/", MaxAge: -1, HttpOnly: true, Secure: a.secure})
	http.Redirect(w, r, "/login", http.StatusSeeOther)
	return nil
}

// ---- items ----

type row struct {
	*Item
	Due  Due
	Left int
}

func (a *App) rows(where string, args ...any) ([]row, error) {
	list, err := items(a.db, where, args...)
	if err != nil {
		return nil, err
	}
	var out []row
	for _, it := range list {
		d := NextDue(it, a.today())
		x := row{Item: it, Due: d}
		if !d.Date.IsZero() {
			x.Left = daysBetween(a.today(), d.Date)
		}
		out = append(out, x)
	}
	sort.SliceStable(out, func(i, j int) bool {
		x, y := out[i].Due.Date, out[j].Due.Date
		if x.IsZero() != y.IsZero() {
			return y.IsZero()
		}
		if !x.Equal(y) {
			return x.Before(y)
		}
		return strings.ToLower(out[i].Title) < strings.ToLower(out[j].Title)
	})
	return out, nil
}

func (a *App) home(w http.ResponseWriter, r *http.Request) error {
	all, err := a.rows("WHERE status='active'")
	if err != nil {
		return err
	}
	var late, soon, later []row
	for _, x := range all {
		switch {
		case x.Due.Date.IsZero():
		case x.Left < 0:
			late = append(late, x)
		case x.Left <= 30:
			soon = append(soon, x)
		case len(later) < 15:
			later = append(later, x)
		}
	}
	return a.page(w, r, "home", map[string]any{"Late": late, "Soon": soon, "Later": later, "Total": len(all), "NoMail": a.smtp == nil || user(r).Email == ""})
}

func (a *App) list(w http.ResponseWriter, r *http.Request) error {
	q, kind, status := strings.TrimSpace(r.FormValue("q")), r.FormValue("kind"), r.FormValue("status")
	if status != "ended" {
		status = "active"
	}
	where, args := "WHERE status=?", []any{status}
	if kindName(kind) != "" {
		where += " AND kind=?"
		args = append(args, kind)
	}
	if q != "" {
		like := "%" + strings.NewReplacer(`\`, `\\`, "%", `\%`, "_", `\_`).Replace(q) + "%"
		where += ` AND (title LIKE ? ESCAPE '\' OR party LIKE ? ESCAPE '\' OR ref LIKE ? ESCAPE '\' OR notes LIKE ? ESCAPE '\')`
		args = append(args, like, like, like, like)
	}
	list, err := a.rows(where, args...)
	if err != nil {
		return err
	}
	return a.page(w, r, "list", map[string]any{"Rows": list, "Q": q, "Kind": kind, "Status": status})
}

func (a *App) item(r *http.Request) (row, error) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		return row{}, errNotFound
	}
	list, err := a.rows("WHERE i.id=?", id)
	if err != nil {
		return row{}, err
	}
	if len(list) == 0 {
		return row{}, errNotFound
	}
	return list[0], nil
}

func (a *App) show(w http.ResponseWriter, r *http.Request) error {
	x, err := a.item(r)
	if err != nil {
		return err
	}
	docs, err := a.docs(x.ID)
	if err != nil {
		return err
	}
	events, err := a.events(x.ID)
	if err != nil {
		return err
	}
	return a.page(w, r, "show", map[string]any{"X": x, "Docs": docs, "Events": events, "Today": day(a.today())})
}

func (a *App) docs(id int64) ([]Doc, error) {
	rows, err := a.db.Query("SELECT id,item_id,name,size,created FROM docs WHERE item_id=? ORDER BY id", id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Doc
	for rows.Next() {
		var d Doc
		if err := rows.Scan(&d.ID, &d.ItemID, &d.Name, &d.Size, &d.Created); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

func (a *App) events(id int64) ([]Event, error) {
	rows, err := a.db.Query("SELECT id,date,who,text FROM events WHERE item_id=? ORDER BY date DESC,id DESC", id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Event
	for rows.Next() {
		var e Event
		if err := rows.Scan(&e.ID, &e.Date, &e.Who, &e.Text); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

func (a *App) form(w http.ResponseWriter, r *http.Request) error {
	x := row{Item: &Item{Kind: r.FormValue("kind"), Status: "active", Leads: "60, 14, 1", NoticeUnit: "months", IntervalUnit: "months", UserID: 0}}
	if r.PathValue("id") != "" {
		var err error
		if x, err = a.item(r); err != nil {
			return err
		}
	} else {
		switch x.Kind {
		case "contract":
			x.TermMonths, x.RenewMonths, x.Notice = 12, 12, 1
		case "warranty":
			x.TermMonths, x.Leads = 24, "30, 7"
		case "inspection":
			x.Interval, x.Leads = 12, "30, 7, 0"
		case "document":
			x.Leads = "90, 30, 7"
		default:
			return a.page(w, r, "choose", map[string]any{})
		}
	}
	us, err := users(a.db)
	if err != nil {
		return err
	}
	return a.page(w, r, "form", map[string]any{"X": x, "Users": us})
}

func number(r *http.Request, name, label string, max int) (int, error) {
	s := strings.TrimSpace(r.FormValue(name))
	if s == "" {
		return 0, nil
	}
	n, err := strconv.Atoi(s)
	if err != nil || n < 0 || n > max {
		return 0, bad("%s must be a whole number from 0 to %d.", label, max)
	}
	return n, nil
}

func (a *App) save(w http.ResponseWriter, r *http.Request) error {
	it := &Item{Kind: r.FormValue("kind"), Status: "active"}
	if r.PathValue("id") != "" {
		x, err := a.item(r)
		if err != nil {
			return err
		}
		it = x.Item
	}
	if kindName(it.Kind) == "" {
		return bad("Unknown kind.")
	}
	for _, f := range []struct {
		dst  *string
		name string
		max  int
	}{{&it.Title, "title", 200}, {&it.Party, "party", 200}, {&it.Ref, "ref", 200}, {&it.Cost, "cost", 100}, {&it.Notes, "notes", 20000}} {
		*f.dst = strings.TrimSpace(strings.ToValidUTF8(r.FormValue(f.name), ""))
		if len([]rune(*f.dst)) > f.max {
			return bad("The field %s is too long.", f.name)
		}
	}
	if it.Title == "" {
		return bad("Please enter a title.")
	}
	var err error
	it.Start = time.Time{}
	if s := r.FormValue("start"); s != "" {
		if it.Start, err = parseDay(s); err != nil {
			return userError{err}
		}
	}
	if it.TermMonths, err = number(r, "term_months", "The term", 1200); err != nil {
		return err
	}
	if it.RenewMonths, err = number(r, "renew_months", "The renewal", 1200); err != nil {
		return err
	}
	if it.Notice, err = number(r, "notice", "The notice period", 1000); err != nil {
		return err
	}
	if it.Interval, err = number(r, "interval", "The interval", 1000); err != nil {
		return err
	}
	it.NoticeUnit, it.IntervalUnit = "days", "months"
	for _, u := range []string{"days", "weeks", "months"} {
		if r.FormValue("notice_unit") == u {
			it.NoticeUnit = u
		}
	}
	for _, u := range []string{"days", "weeks", "months", "years"} {
		if r.FormValue("interval_unit") == u {
			it.IntervalUnit = u
		}
	}
	it.Leads = strings.TrimSpace(r.FormValue("leads"))
	if _, err := parseLeads(it.Leads); err != nil {
		return userError{err}
	}
	it.UserID = 0
	if id, _ := strconv.ParseInt(r.FormValue("user_id"), 10, 64); id != 0 {
		var n int
		if a.db.QueryRow("SELECT count(*) FROM users WHERE id=?", id).Scan(&n); n == 0 {
			return bad("This user does not exist.")
		}
		it.UserID = id
	}
	isNew := it.ID == 0
	if err := saveItem(a.db, it); err != nil {
		return err
	}
	if isNew {
		if err := addEvent(a.db, it.ID, day(a.today()), user(r).Name, "Created"); err != nil {
			return err
		}
	}
	http.Redirect(w, r, fmt.Sprintf("/items/%d", it.ID), http.StatusSeeOther)
	return nil
}

func (a *App) act(w http.ResponseWriter, r *http.Request) error {
	x, err := a.item(r)
	if err != nil {
		return err
	}
	it := x.Item
	date, text := a.today(), strings.TrimSpace(r.FormValue("text"))
	if len([]rune(text)) > 2000 {
		return bad("The note is too long.")
	}
	if s := r.FormValue("date"); s != "" {
		if date, err = parseDay(s); err != nil {
			return userError{err}
		}
	}
	join := func(s string) string {
		if text != "" {
			return s + ": " + text
		}
		return s
	}
	msg := ""
	switch r.FormValue("do") {
	case "done":
		if it.Kind != "inspection" {
			return bad("Only inspections can be marked as done.")
		}
		if date.After(a.today()) {
			return bad("The inspection cannot lie in the future.")
		}
		if !date.Before(it.Start) { // an older entry must not turn the clock back
			it.Start = date
		}
		msg = join("Inspection done")
	case "cancel":
		if it.Kind != "contract" {
			return bad("Only contracts can be cancelled.")
		}
		it.Cancelled = date
		msg = join("Cancellation sent")
	case "uncancel":
		it.Cancelled = time.Time{}
		msg = join("Cancellation withdrawn")
	case "end":
		it.Status = "ended"
		msg = join("Moved to the archive")
	case "reopen":
		it.Status = "active"
		msg = join("Taken back from the archive")
	case "note":
		if text == "" {
			return bad("Please write a note.")
		}
		msg = text
	case "delete":
		if r.FormValue("confirm") != "yes" {
			return bad("Please tick the box to confirm that the entry and its files are deleted.")
		}
		if _, err := a.db.Exec("DELETE FROM items WHERE id=?", it.ID); err != nil {
			return err
		}
		http.Redirect(w, r, "/items", http.StatusSeeOther)
		return nil
	default:
		return bad("Unknown action.")
	}
	if err := saveItem(a.db, it); err != nil {
		return err
	}
	if err := addEvent(a.db, it.ID, day(date), user(r).Name, msg); err != nil {
		return err
	}
	http.Redirect(w, r, fmt.Sprintf("/items/%d", it.ID), http.StatusSeeOther)
	return nil
}

// ---- documents ----

func cleanName(s string) string {
	s = filepath.Base(strings.ReplaceAll(strings.ToValidUTF8(s, ""), `\`, "/"))
	s = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) || strings.ContainsRune(`<>:"|?*/`, r) {
			return '_'
		}
		return r
	}, s)
	if rs := []rune(s); len(rs) > 120 {
		s = string(rs[:100]) + filepath.Ext(s)
		if len([]rune(s)) > 120 {
			s = string(rs[:120])
		}
	}
	if strings.Trim(s, ". ") == "" {
		return "file"
	}
	return s
}

func (a *App) upload(w http.ResponseWriter, r *http.Request) error {
	x, err := a.item(r)
	if err != nil {
		return err
	}
	if err := r.ParseMultipartForm(4 << 20); err != nil {
		var big *http.MaxBytesError
		if errors.As(err, &big) {
			return err
		}
		return bad("The upload was not complete.")
	}
	defer r.MultipartForm.RemoveAll()
	files := r.MultipartForm.File["file"]
	if len(files) == 0 {
		return bad("Please choose a file.")
	}
	for _, h := range files {
		if h.Size > maxUpload {
			return bad("Files can have up to 25 MB.")
		}
		f, err := h.Open()
		if err != nil {
			return err
		}
		data, err := io.ReadAll(f)
		f.Close()
		if err != nil {
			return err
		}
		if len(data) == 0 {
			return bad("The file is empty.")
		}
		name := cleanName(h.Filename)
		if _, err := a.db.Exec("INSERT INTO docs(item_id,name,size,created,data) VALUES(?,?,?,?,?)", x.ID, name, len(data), day(a.today()), data); err != nil {
			return err
		}
		if err := addEvent(a.db, x.ID, day(a.today()), user(r).Name, "File added: "+name); err != nil {
			return err
		}
	}
	http.Redirect(w, r, fmt.Sprintf("/items/%d", x.ID), http.StatusSeeOther)
	return nil
}

func (a *App) download(w http.ResponseWriter, r *http.Request) error {
	var name string
	var data []byte
	if err := a.db.QueryRow("SELECT name,data FROM docs WHERE id=?", r.PathValue("id")).Scan(&name, &data); err != nil {
		return err
	}
	// Always a download, never shown inside our page: an uploaded HTML or SVG
	// file could otherwise run scripts with the user's login.
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
	w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.Write(data)
	return nil
}

func (a *App) deleteDoc(w http.ResponseWriter, r *http.Request) error {
	var item int64
	var name string
	if err := a.db.QueryRow("SELECT item_id,name FROM docs WHERE id=?", r.PathValue("id")).Scan(&item, &name); err != nil {
		return err
	}
	if _, err := a.db.Exec("DELETE FROM docs WHERE id=?", r.PathValue("id")); err != nil {
		return err
	}
	if err := addEvent(a.db, item, day(a.today()), user(r).Name, "File deleted: "+name); err != nil {
		return err
	}
	http.Redirect(w, r, fmt.Sprintf("/items/%d", item), http.StatusSeeOther)
	return nil
}

// ---- report, calendar, settings ----

func (a *App) report(w http.ResponseWriter, r *http.Request) error {
	if !isPro() {
		return a.page(w, r, "message", map[string]any{"Title": "Paid version", "Text": "The inspection report is part of the paid version."})
	}
	list, err := a.rows("WHERE status='active' AND kind='inspection'")
	if err != nil {
		return err
	}
	type entry struct {
		X      row
		Events []Event
		Docs   []Doc
	}
	var out []entry
	late := 0
	for _, x := range list {
		ev, err := a.events(x.ID)
		if err != nil {
			return err
		}
		docs, err := a.docs(x.ID)
		if err != nil {
			return err
		}
		if x.Left < 0 && !x.Due.Date.IsZero() {
			late++
		}
		var done []Event
		for _, e := range ev {
			if strings.HasPrefix(e.Text, "Inspection done") {
				done = append(done, e)
			}
		}
		out = append(out, entry{x, done, docs})
	}
	return a.page(w, r, "report", map[string]any{"Entries": out, "Late": late, "Today": day(a.today())})
}

func icsText(s string) string {
	return strings.NewReplacer(`\`, `\\`, ";", `\;`, ",", `\,`, "\r", "", "\n", `\n`).Replace(s)
}

// icsLine folds lines after 74 bytes without cutting a character.
func icsLine(b *strings.Builder, s string) {
	n := 0
	for _, r := range s {
		if l := len(string(r)); n+l > 74 {
			b.WriteString("\r\n ")
			n = 1
		}
		b.WriteRune(r)
		n += len(string(r))
	}
	b.WriteString("\r\n")
}

func (a *App) calendar(w http.ResponseWriter, r *http.Request) error {
	u, err := scanUser(a.db.QueryRow("SELECT "+userCols+" FROM users WHERE cal=?", strings.TrimSuffix(r.PathValue("token"), ".ics")))
	if err != nil {
		return err
	}
	list, err := a.rows("WHERE status='active' AND (user_id IS NULL OR user_id=?)", u.ID)
	if err != nil {
		return err
	}
	var b strings.Builder
	for _, l := range []string{"BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Lanternfold//Duebook//EN", "X-WR-CALNAME:Duebook"} {
		icsLine(&b, l)
	}
	for _, x := range list {
		if x.Due.Date.IsZero() {
			continue
		}
		icsLine(&b, "BEGIN:VEVENT")
		icsLine(&b, fmt.Sprintf("UID:item-%d-%s@duebook", x.ID, day(x.Due.Date)))
		icsLine(&b, "DTSTAMP:"+time.Now().UTC().Format("20060102T150405Z"))
		icsLine(&b, "DTSTART;VALUE=DATE:"+x.Due.Date.Format("20060102"))
		icsLine(&b, "DTEND;VALUE=DATE:"+x.Due.Date.AddDate(0, 0, 1).Format("20060102"))
		icsLine(&b, "SUMMARY:"+icsText(x.Title+": "+x.Due.What))
		icsLine(&b, "END:VEVENT")
	}
	icsLine(&b, "END:VCALENDAR")
	w.Header().Set("Content-Type", "text/calendar; charset=utf-8")
	io.WriteString(w, b.String())
	return nil
}

func (a *App) settings(w http.ResponseWriter, r *http.Request) error {
	us, err := users(a.db)
	if err != nil {
		return err
	}
	base := a.base
	if base == "" {
		base = "http://" + r.Host
	}
	return a.page(w, r, "settings", map[string]any{"Users": us, "SMTP": a.smtp, "Calendar": base + "/calendar/" + user(r).Cal + ".ics",
		"Full": !isPro() && len(us) >= freeUsers, "Done": r.FormValue("done")})
}

func (a *App) saveSettings(w http.ResponseWriter, r *http.Request) error {
	u := user(r)
	switch r.FormValue("do") {
	case "email":
		e := strings.TrimSpace(r.FormValue("email"))
		if err := checkEmail(e); err != nil {
			return userError{err}
		}
		if _, err := a.db.Exec("UPDATE users SET email=? WHERE id=?", e, u.ID); err != nil {
			return err
		}
	case "password":
		if !checkPW(u.pw, r.FormValue("old")) {
			return bad("The current password is wrong.")
		}
		if err := checkNewPW(r.FormValue("password")); err != nil {
			return userError{err}
		}
		if _, err := a.db.Exec("UPDATE users SET pw=? WHERE id=?", hashPW(r.FormValue("password")), u.ID); err != nil {
			return err
		}
		if _, err := a.db.Exec("DELETE FROM sessions WHERE user_id=?", u.ID); err != nil {
			return err
		}
		if err := a.session(w, u.ID); err != nil {
			return err
		}
	case "calendar":
		if _, err := a.db.Exec("UPDATE users SET cal=? WHERE id=?", token(), u.ID); err != nil {
			return err
		}
	case "testmail":
		if a.smtp == nil {
			return bad("No mail server is set up (SMTP_HOST).")
		}
		if a.limit.blocked("mail", 5) {
			return bad("Please wait 15 minutes before more test mails.")
		}
		a.limit.fail("mail")
		if err := a.smtp.Send(u.Email, "Duebook test mail", "Reminder mails work.\n"); err != nil {
			return bad("The mail could not be sent: %v", err)
		}
	default:
		return bad("Unknown action.")
	}
	http.Redirect(w, r, "/settings?done=1", http.StatusSeeOther)
	return nil
}

func (a *App) saveUser(w http.ResponseWriter, r *http.Request) error {
	id, _ := strconv.ParseInt(r.FormValue("id"), 10, 64)
	switch r.FormValue("do") {
	case "add":
		us, err := users(a.db)
		if err != nil {
			return err
		}
		if !isPro() && len(us) >= freeUsers {
			return bad("The free version has %d users. The paid version has no limit.", freeUsers)
		}
		if err := addUser(a.db, r.FormValue("name"), strings.TrimSpace(r.FormValue("email")), r.FormValue("password"), r.FormValue("admin") == "1"); err != nil {
			return userError{err}
		}
	case "delete":
		if id == user(r).ID {
			return bad("You cannot delete yourself.")
		}
		if _, err := a.db.Exec("DELETE FROM users WHERE id=?", id); err != nil {
			return err
		}
	default:
		return bad("Unknown action.")
	}
	http.Redirect(w, r, "/settings?done=1", http.StatusSeeOther)
	return nil
}

// ---- backup and export ----

func (a *App) backup(w http.ResponseWriter, r *http.Request) error {
	path := filepath.Join(a.dir, "download-"+token()[:8]+".db")
	defer os.Remove(path)
	if err := backupTo(a.db, path); err != nil {
		return err
	}
	w.Header().Set("Content-Disposition", `attachment; filename="duebook-`+day(a.today())+`.db"`)
	w.Header().Set("Content-Type", "application/octet-stream")
	http.ServeFile(w, r, path)
	return nil
}

// csvSafe stops spreadsheet programs from running text as a formula.
func csvSafe(s string) string {
	if s != "" && strings.ContainsRune("=+-@\t\r", rune(s[0])) {
		return "'" + s
	}
	return s
}

func (a *App) export(w http.ResponseWriter, r *http.Request) error {
	list, err := a.rows("ORDER BY i.id")
	if err != nil {
		return err
	}
	type full struct {
		*Item
		Start     string   `json:"start"`
		Cancelled string   `json:"cancelled"`
		Next      string   `json:"next_deadline"`
		What      string   `json:"next_step"`
		Events    []Event  `json:"history"`
		Files     []string `json:"files"`
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="duebook-export-`+day(a.today())+`.zip"`)
	z := zip.NewWriter(w)
	var out []full
	for _, x := range list {
		ev, err := a.events(x.ID)
		if err != nil {
			return err
		}
		docs, err := a.docs(x.ID)
		if err != nil {
			return err
		}
		f := full{Item: x.Item, Start: day(x.Start), Cancelled: day(x.Cancelled), Next: day(x.Due.Date), What: x.Due.What, Events: ev}
		for _, d := range docs {
			name := fmt.Sprintf("files/%d-%d-%s", x.ID, d.ID, d.Name)
			f.Files = append(f.Files, name)
			var data []byte
			if err := a.db.QueryRow("SELECT data FROM docs WHERE id=?", d.ID).Scan(&data); err != nil {
				return err
			}
			e, err := z.Create(name)
			if err != nil {
				return err
			}
			if _, err := e.Write(data); err != nil {
				return err
			}
		}
		out = append(out, f)
	}
	e, err := z.Create("items.json")
	if err != nil {
		return err
	}
	enc := json.NewEncoder(e)
	enc.SetIndent("", "  ")
	if err := enc.Encode(out); err != nil {
		return err
	}
	if e, err = z.Create("items.csv"); err != nil {
		return err
	}
	io.WriteString(e, "\ufeff")
	c := csv.NewWriter(e)
	c.Write([]string{"id", "kind", "title", "party", "reference", "cost", "status", "responsible", "start", "next_deadline", "next_step", "term_end", "notes"})
	for _, x := range list {
		rec := []string{strconv.FormatInt(x.ID, 10), x.Kind, x.Title, x.Party, x.Ref, x.Cost, x.Status, x.UserName, day(x.Start), day(x.Due.Date), x.Due.What, day(x.Due.TermEnd), x.Notes}
		for i := range rec {
			rec[i] = csvSafe(rec[i])
		}
		c.Write(rec)
	}
	c.Flush()
	return z.Close()
}
