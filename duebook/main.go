// Duebook: contracts, warranties and inspections with reminders. One program, one SQLite file.
package main

import (
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
	_ "time/tzdata"
)

type App struct {
	db        *sql.DB
	dir       string
	base      string
	secure    bool
	trustProx bool
	smtp      *SMTP
	hour      int
	setupCode string
	limit     *limiter
	now       func() time.Time
}

// isPro: every function is on in this version. DUEBOOK_DEMO_FREE=1 shows a limited one.
func isPro() bool { return os.Getenv("DUEBOOK_DEMO_FREE") == "" }

const freeUsers = 2

func (a *App) today() time.Time {
	n := a.now()
	return time.Date(n.Year(), n.Month(), n.Day(), 0, 0, 0, 0, time.UTC)
}

func (a *App) nightly(now time.Time) error {
	dir := filepath.Join(a.dir, "backups")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	path := filepath.Join(dir, "duebook-"+now.Format(dayLayout)+".db")
	if _, err := os.Stat(path); err == nil {
		return nil
	}
	if err := backupTo(a.db, path); err != nil {
		return err
	}
	old, _ := filepath.Glob(filepath.Join(dir, "duebook-????-??-??.db"))
	sort.Strings(old)
	for len(old) > 7 {
		os.Remove(old[0])
		old = old[1:]
	}
	return nil
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func newApp(dir string) (*App, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	db, err := openDB(filepath.Join(dir, "duebook.db"))
	if err != nil {
		return nil, fmt.Errorf("cannot open the database in %s: %w", dir, err)
	}
	os.Chmod(filepath.Join(dir, "duebook.db"), 0o600)
	a := &App{db: db, dir: dir, limit: newLimiter(), now: time.Now, base: strings.TrimRight(os.Getenv("BASE_URL"), "/")}
	a.secure = strings.HasPrefix(a.base, "https://")
	a.trustProx = os.Getenv("TRUST_PROXY") == "1"
	if a.hour, err = strconv.Atoi(env("REMIND_HOUR", "7")); err != nil || a.hour < 0 || a.hour > 23 {
		return nil, errors.New("REMIND_HOUR must be 0 to 23")
	}
	if a.smtp, err = smtpFromEnv(); err != nil {
		return nil, err
	}
	var n int
	if err := db.QueryRow("SELECT count(*) FROM users").Scan(&n); err != nil {
		return nil, err
	}
	if n == 0 {
		a.setupCode = token()[:12]
	}
	return a, nil
}

func main() {
	log.SetFlags(log.LstdFlags)
	if err := run(os.Args[1:]); err != nil {
		log.Fatal(err)
	}
}

func health() error {
	_, port, err := net.SplitHostPort(env("LISTEN", ":8080"))
	if err != nil {
		return err
	}
	c := http.Client{Timeout: 3 * time.Second}
	r, err := c.Get("http://127.0.0.1:" + port + "/health")
	if err != nil {
		return err
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		return errors.New(r.Status)
	}
	return nil
}

func run(args []string) error {
	dir := env("DATA_DIR", "data")
	cmd := "serve"
	if len(args) > 0 {
		cmd = args[0]
	}
	switch cmd {
	case "serve":
		a, err := newApp(dir)
		if err != nil {
			return err
		}
		if a.setupCode != "" {
			log.Printf("No users yet. Open the page and enter this setup code: %s", a.setupCode)
		}
		if a.smtp == nil {
			log.Print("SMTP_HOST is not set: no reminder mails will be sent")
		}
		if !a.secure {
			log.Print("BASE_URL does not begin with https://: use this only in a trusted network")
		}
		go a.daily()
		srv := &http.Server{Addr: env("LISTEN", ":8080"), Handler: a.handler(), ReadHeaderTimeout: 10 * time.Second,
			ReadTimeout: 5 * time.Minute, WriteTimeout: 10 * time.Minute, IdleTimeout: 2 * time.Minute, MaxHeaderBytes: 32 << 10}
		log.Printf("Duebook listens on %s", srv.Addr)
		return srv.ListenAndServe()
	case "health":
		return health()
	case "backup":
		if len(args) != 2 {
			return errors.New("usage: duebook backup FILE")
		}
		db, err := openDB(filepath.Join(dir, "duebook.db"))
		if err != nil {
			return err
		}
		defer db.Close()
		return backupTo(db, args[1])
	case "restore":
		if len(args) != 2 {
			return errors.New("usage (stop the server first): duebook restore FILE")
		}
		if health() == nil {
			return errors.New("the server is still running; stop it first")
		}
		kept, err := restore(dir, args[1])
		if err != nil {
			return err
		}
		if kept != "" {
			log.Print("The previous database was kept as ", kept)
		}
		log.Print("Restored. Start the server again.")
		return nil
	case "reset-password":
		if len(args) != 2 {
			return errors.New("usage: duebook reset-password USER")
		}
		db, err := openDB(filepath.Join(dir, "duebook.db"))
		if err != nil {
			return err
		}
		defer db.Close()
		pw := token()[:16]
		r, err := db.Exec("UPDATE users SET pw=? WHERE name=?", hashPW(pw), args[1])
		if err != nil {
			return err
		}
		if n, _ := r.RowsAffected(); n == 0 {
			return errors.New("no such user")
		}
		db.Exec("DELETE FROM sessions WHERE user_id=(SELECT id FROM users WHERE name=?)", args[1])
		fmt.Println("New password:", pw)
		return nil
	}
	return errors.New("commands: serve, health, backup FILE, restore FILE, reset-password USER")
}
