package main

import (
	"crypto/tls"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"mime"
	"mime/quotedprintable"
	"net"
	"net/mail"
	"net/smtp"
	"os"
	"sort"
	"strings"
	"time"
)

type SMTP struct{ Host, Port, User, Pass, From, Security string }

func smtpFromEnv() (*SMTP, error) {
	s := &SMTP{Host: os.Getenv("SMTP_HOST"), Port: os.Getenv("SMTP_PORT"), User: os.Getenv("SMTP_USER"),
		Pass: os.Getenv("SMTP_PASS"), From: os.Getenv("SMTP_FROM"), Security: strings.ToLower(os.Getenv("SMTP_SECURITY"))}
	if f := os.Getenv("SMTP_PASS_FILE"); f != "" {
		b, err := os.ReadFile(f)
		if err != nil {
			return nil, err
		}
		s.Pass = strings.TrimSpace(string(b))
	}
	if s.Host == "" {
		return nil, nil
	}
	if s.Security == "" {
		s.Security = "starttls"
	}
	if s.Port == "" {
		s.Port = map[string]string{"starttls": "587", "tls": "465", "none": "25"}[s.Security]
	}
	if s.Port == "" {
		return nil, errors.New("SMTP_SECURITY must be starttls, tls or none")
	}
	if s.Security == "none" && s.Pass != "" {
		return nil, errors.New("SMTP_SECURITY=none would send the password unprotected; use starttls or tls")
	}
	if checkEmail(s.From) != nil || s.From == "" {
		return nil, errors.New("SMTP_FROM must be a plain e-mail address")
	}
	return s, nil
}

func checkEmail(s string) error {
	if s == "" {
		return nil
	}
	a, err := mail.ParseAddress(s)
	if err != nil || a.Address != s || strings.ContainsAny(s, "\r\n") {
		return errors.New("this is not a valid e-mail address")
	}
	return nil
}

func (s *SMTP) Send(to, subject, body string) error {
	if err := checkEmail(to); err != nil || to == "" {
		return errors.New("no valid recipient")
	}
	var m strings.Builder
	head := func(k, v string) {
		fmt.Fprintf(&m, "%s: %s\r\n", k, strings.NewReplacer("\r", " ", "\n", " ").Replace(v))
	}
	head("From", "Duebook <"+s.From+">")
	head("To", to)
	head("Subject", mime.QEncoding.Encode("utf-8", subject))
	head("Date", time.Now().Format(time.RFC1123Z))
	head("Message-ID", "<"+token()+"@duebook.invalid>")
	head("Auto-Submitted", "auto-generated")
	head("MIME-Version", "1.0")
	head("Content-Type", "text/plain; charset=utf-8")
	head("Content-Transfer-Encoding", "quoted-printable")
	m.WriteString("\r\n")
	q := quotedprintable.NewWriter(&m)
	q.Write([]byte(strings.ReplaceAll(body, "\n", "\r\n")))
	q.Close()

	addr := net.JoinHostPort(s.Host, s.Port)
	conf := &tls.Config{ServerName: s.Host}
	d := &net.Dialer{Timeout: 15 * time.Second}
	var conn net.Conn
	var err error
	if s.Security == "tls" {
		conn, err = tls.DialWithDialer(d, "tcp", addr, conf)
	} else {
		conn, err = d.Dial("tcp", addr)
	}
	if err != nil {
		return err
	}
	conn.SetDeadline(time.Now().Add(60 * time.Second))
	c, err := smtp.NewClient(conn, s.Host)
	if err != nil {
		conn.Close()
		return err
	}
	defer c.Close()
	if s.Security == "starttls" {
		if ok, _ := c.Extension("STARTTLS"); !ok {
			return errors.New("the mail server does not offer STARTTLS")
		}
		if err := c.StartTLS(conf); err != nil {
			return err
		}
	}
	if s.User != "" && s.Pass != "" {
		if err := c.Auth(smtp.PlainAuth("", s.User, s.Pass, s.Host)); err != nil {
			return err
		}
	}
	if err := c.Mail(s.From); err != nil {
		return err
	}
	if err := c.Rcpt(to); err != nil {
		return err
	}
	w, err := c.Data()
	if err != nil {
		return err
	}
	if _, err := w.Write([]byte(m.String())); err != nil {
		return err
	}
	if err := w.Close(); err != nil {
		return err
	}
	c.Quit()
	return nil
}

type hit struct {
	it   *Item
	due  Due
	lead int
	left int
}

// remind sends each user at most one mail with everything that is new. A
// reminder counts as sent only after the mail server has accepted it.
func remind(db *sql.DB, send func(to, subject, body string) error, base string, today time.Time) (int, error) {
	all, err := items(db, "WHERE status='active'")
	if err != nil {
		return 0, err
	}
	us, err := users(db)
	if err != nil {
		return 0, err
	}
	mails := 0
	var errs []error
	for _, u := range us {
		if u.Email == "" {
			continue
		}
		var hits []hit
		for _, it := range all {
			if it.UserID != 0 && it.UserID != u.ID {
				continue
			}
			due := NextDue(it, today)
			if due.Date.IsZero() {
				continue
			}
			leads, _ := parseLeads(it.Leads)
			left := daysBetween(today, due.Date)
			lead, ok := currentLead(leads, left, it.Kind == "inspection")
			if !ok {
				continue
			}
			var n int
			// A shorter lead already sent covers the longer ones.
			if err := db.QueryRow("SELECT count(*) FROM sent WHERE item_id=? AND user_id=? AND due=? AND lead<=?", it.ID, u.ID, day(due.Date), lead).Scan(&n); err != nil {
				return mails, err
			}
			if n == 0 {
				hits = append(hits, hit{it, due, lead, left})
			}
		}
		if len(hits) == 0 {
			continue
		}
		sort.SliceStable(hits, func(a, b int) bool { return hits[a].left < hits[b].left })
		var b strings.Builder
		for _, h := range hits {
			fmt.Fprintf(&b, "%s\n%s: %s (%s)\n", h.it.Title, h.due.What, day(h.due.Date), inDays(h.left))
			if h.it.Party != "" {
				fmt.Fprintf(&b, "With: %s\n", h.it.Party)
			}
			if h.due.What == "Last day to cancel" {
				fmt.Fprintf(&b, "Otherwise it is renewed after %s.\n", day(h.due.TermEnd))
			}
			if base != "" {
				fmt.Fprintf(&b, "%s/items/%d\n", base, h.it.ID)
			}
			b.WriteString("\n")
		}
		b.WriteString("-- \nDuebook. Dates are worked out from what you entered; the contract itself decides.\n")
		subject := fmt.Sprintf("%s: %s, %s", hits[0].it.Title, strings.ToLower(hits[0].due.What), inDays(hits[0].left))
		if len(hits) > 1 {
			subject += fmt.Sprintf(" (+%d more)", len(hits)-1)
		}
		if err := send(u.Email, subject, b.String()); err != nil {
			errs = append(errs, fmt.Errorf("mail to %s: %w", u.Name, err))
			continue
		}
		mails++
		for _, h := range hits {
			if _, err := db.Exec("INSERT OR IGNORE INTO sent VALUES(?,?,?,?)", h.it.ID, u.ID, day(h.due.Date), h.lead); err != nil {
				errs = append(errs, err)
			}
		}
	}
	return mails, errors.Join(errs...)
}

func inDays(n int) string {
	switch {
	case n == 0:
		return "today"
	case n == 1:
		return "tomorrow"
	case n == -1:
		return "1 day overdue"
	case n < 0:
		return fmt.Sprintf("%d days overdue", -n)
	}
	return fmt.Sprintf("in %d days", n)
}

// daily runs reminders and the nightly backup while the server is up.
func (a *App) daily() {
	for {
		now := time.Now()
		if now.Hour() >= a.hour {
			if a.smtp != nil {
				if n, err := remind(a.db, a.smtp.Send, a.base, a.today()); err != nil {
					log.Print("reminders: ", err)
				} else if n > 0 {
					log.Printf("reminders: %d mails sent", n)
				}
			}
			if err := a.nightly(now); err != nil {
				log.Print("backup: ", err)
			}
		}
		a.db.Exec("DELETE FROM sessions WHERE expires<?", now.Unix())
		time.Sleep(15 * time.Minute)
	}
}
