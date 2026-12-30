package main

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"golang.org/x/crypto/argon2"
	_ "modernc.org/sqlite"
)

const appID = 0x44554542 // "DUEB", marks our database files

const schema = `
CREATE TABLE IF NOT EXISTS users(
 id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, email TEXT NOT NULL DEFAULT '',
 pw TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0, cal TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS items(
 id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN('contract','warranty','inspection','document')),
 title TEXT NOT NULL, party TEXT NOT NULL DEFAULT '', ref TEXT NOT NULL DEFAULT '', cost TEXT NOT NULL DEFAULT '',
 notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active', user_id INTEGER REFERENCES users ON DELETE SET NULL,
 start TEXT NOT NULL DEFAULT '', term_months INTEGER NOT NULL DEFAULT 0, renew_months INTEGER NOT NULL DEFAULT 0,
 notice INTEGER NOT NULL DEFAULT 0, notice_unit TEXT NOT NULL DEFAULT 'days', cancelled TEXT NOT NULL DEFAULT '',
 interval INTEGER NOT NULL DEFAULT 0, interval_unit TEXT NOT NULL DEFAULT 'months', leads TEXT NOT NULL DEFAULT '60, 14, 1');
CREATE TABLE IF NOT EXISTS docs(
 id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items ON DELETE CASCADE, name TEXT NOT NULL,
 size INTEGER NOT NULL, created TEXT NOT NULL, data BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS events(
 id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items ON DELETE CASCADE, date TEXT NOT NULL,
 who TEXT NOT NULL, text TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sent(
 item_id INTEGER NOT NULL REFERENCES items ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
 due TEXT NOT NULL, lead INTEGER NOT NULL, PRIMARY KEY(item_id,user_id,due,lead));
CREATE INDEX IF NOT EXISTS docs_item ON docs(item_id);
CREATE INDEX IF NOT EXISTS events_item ON events(item_id);
`

type User struct {
	ID    int64
	Name  string
	Email string
	Admin bool
	Cal   string
	pw    string
}

type Item struct {
	ID           int64     `json:"id"`
	Kind         string    `json:"kind"`
	Title        string    `json:"title"`
	Party        string    `json:"party"`
	Ref          string    `json:"reference"`
	Cost         string    `json:"cost"`
	Notes        string    `json:"notes"`
	Status       string    `json:"status"`
	UserID       int64     `json:"-"`
	UserName     string    `json:"responsible"`
	Start        time.Time `json:"start"`
	TermMonths   int       `json:"term_months"`
	RenewMonths  int       `json:"renew_months"`
	Notice       int       `json:"notice"`
	NoticeUnit   string    `json:"notice_unit"`
	Cancelled    time.Time `json:"cancelled"`
	Interval     int       `json:"interval"`
	IntervalUnit string    `json:"interval_unit"`
	Leads        string    `json:"reminder_days"`
}

type Doc struct {
	ID, ItemID, Size int64
	Name, Created    string
}

type Event struct {
	ID              int64
	Date, Who, Text string
}

func openDB(path string) (*sql.DB, error) {
	db, err := sql.Open("sqlite", "file:"+path+"?_pragma=busy_timeout(10000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)&_pragma=synchronous(FULL)&_txlock=immediate")
	if err != nil {
		return nil, err
	}
	if _, err = db.Exec(schema + fmt.Sprintf("PRAGMA application_id=%d; PRAGMA user_version=1;", appID)); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func token() string {
	b := make([]byte, 24)
	rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

func hashToken(t string) string { h := sha256.Sum256([]byte(t)); return hex.EncodeToString(h[:]) }

// At most two password hashes at a time, so that login floods cannot eat the memory.
var hashSlots = make(chan struct{}, 2)

func kdf(pw string, salt []byte) []byte {
	hashSlots <- struct{}{}
	defer func() { <-hashSlots }()
	return argon2.IDKey([]byte(pw), salt, 2, 19*1024, 1, 32)
}

func hashPW(pw string) string {
	salt := make([]byte, 16)
	rand.Read(salt)
	return "argon2id$2$19456$1$" + base64.RawStdEncoding.EncodeToString(salt) + "$" + base64.RawStdEncoding.EncodeToString(kdf(pw, salt))
}

var dummyHash = hashPW("no such user")

func checkPW(stored, pw string) bool {
	p := strings.Split(stored, "$")
	if len(p) != 6 {
		return false
	}
	salt, e1 := base64.RawStdEncoding.DecodeString(p[4])
	want, e2 := base64.RawStdEncoding.DecodeString(p[5])
	return e1 == nil && e2 == nil && subtle.ConstantTimeCompare(kdf(pw, salt), want) == 1
}

func checkNewPW(pw string) error {
	if len([]rune(pw)) < 10 {
		return errors.New("the password needs at least 10 characters")
	}
	if len(pw) > 200 {
		return errors.New("the password is too long")
	}
	return nil
}

func addUser(db *sql.DB, name, email, pw string, admin bool) error {
	name = strings.TrimSpace(name)
	if name == "" || len(name) > 60 {
		return errors.New("please enter a user name (up to 60 characters)")
	}
	if err := checkEmail(email); err != nil {
		return err
	}
	if err := checkNewPW(pw); err != nil {
		return err
	}
	_, err := db.Exec("INSERT INTO users(name,email,pw,admin,cal) VALUES(?,?,?,?,?)", name, email, hashPW(pw), admin, token())
	if err != nil && strings.Contains(err.Error(), "UNIQUE") {
		return errors.New("this user name is taken")
	}
	return err
}

const userCols = "id,name,email,pw,admin,cal"

func scanUser(r interface{ Scan(...any) error }) (*User, error) {
	u := &User{}
	return u, r.Scan(&u.ID, &u.Name, &u.Email, &u.pw, &u.Admin, &u.Cal)
}

func users(db *sql.DB) ([]*User, error) {
	rows, err := db.Query("SELECT " + userCols + " FROM users ORDER BY name")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*User
	for rows.Next() {
		u, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

const itemSelect = `SELECT i.id,kind,title,party,ref,cost,notes,status,IFNULL(user_id,0),IFNULL(u.name,''),start,term_months,renew_months,
 notice,notice_unit,cancelled,interval,interval_unit,leads FROM items i LEFT JOIN users u ON u.id=i.user_id `

func items(db *sql.DB, where string, args ...any) ([]*Item, error) {
	rows, err := db.Query(itemSelect+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []*Item
	for rows.Next() {
		it := &Item{}
		var start, cancelled string
		if err := rows.Scan(&it.ID, &it.Kind, &it.Title, &it.Party, &it.Ref, &it.Cost, &it.Notes, &it.Status, &it.UserID, &it.UserName,
			&start, &it.TermMonths, &it.RenewMonths, &it.Notice, &it.NoticeUnit, &cancelled, &it.Interval, &it.IntervalUnit, &it.Leads); err != nil {
			return nil, err
		}
		it.Start, _ = time.Parse(dayLayout, start)
		it.Cancelled, _ = time.Parse(dayLayout, cancelled)
		out = append(out, it)
	}
	return out, rows.Err()
}

func saveItem(db *sql.DB, it *Item) error {
	var user any
	if it.UserID != 0 {
		user = it.UserID
	}
	args := []any{it.Kind, it.Title, it.Party, it.Ref, it.Cost, it.Notes, it.Status, user, day(it.Start), it.TermMonths, it.RenewMonths,
		it.Notice, it.NoticeUnit, day(it.Cancelled), it.Interval, it.IntervalUnit, it.Leads}
	if it.ID == 0 {
		r, err := db.Exec(`INSERT INTO items(kind,title,party,ref,cost,notes,status,user_id,start,term_months,renew_months,notice,notice_unit,cancelled,interval,interval_unit,leads)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, args...)
		if err == nil {
			it.ID, err = r.LastInsertId()
		}
		return err
	}
	_, err := db.Exec(`UPDATE items SET kind=?,title=?,party=?,ref=?,cost=?,notes=?,status=?,user_id=?,start=?,term_months=?,renew_months=?,notice=?,notice_unit=?,cancelled=?,
 interval=?,interval_unit=?,leads=? WHERE id=?`, append(args, it.ID)...)
	return err
}

func addEvent(db *sql.DB, item int64, date, who, text string) error {
	_, err := db.Exec("INSERT INTO events(item_id,date,who,text) VALUES(?,?,?,?)", item, date, who, text)
	return err
}

// ---- backup and restore ----

func backupTo(db *sql.DB, path string) error {
	os.Remove(path + ".tmp")
	if _, err := db.Exec("VACUUM INTO ?", path+".tmp"); err != nil {
		return err
	}
	c, err := sql.Open("sqlite", "file:"+path+".tmp")
	if err != nil {
		return err
	}
	// Whoever finds a backup must not be able to use open logins from it.
	_, err = c.Exec("DELETE FROM sessions")
	c.Close()
	if err != nil {
		return err
	}
	if err := os.Chmod(path+".tmp", 0o600); err != nil {
		return err
	}
	return os.Rename(path+".tmp", path)
}

func verifyBackup(path string) error {
	if _, err := os.Stat(path); err != nil {
		return err
	}
	c, err := sql.Open("sqlite", "file:"+path+"?mode=ro")
	if err != nil {
		return err
	}
	defer c.Close()
	var id, version, admins int
	var ok string
	if err := c.QueryRow("PRAGMA application_id").Scan(&id); err != nil || id != appID {
		return errors.New("this is not a Duebook backup")
	}
	if err := c.QueryRow("PRAGMA user_version").Scan(&version); err != nil || version > 1 {
		return errors.New("the backup comes from a newer version")
	}
	if err := c.QueryRow("PRAGMA integrity_check").Scan(&ok); err != nil || ok != "ok" {
		return fmt.Errorf("the backup is damaged: %v %v", ok, err)
	}
	if err := c.QueryRow("SELECT count(*) FROM users WHERE admin").Scan(&admins); err != nil || admins == 0 {
		return errors.New("the backup has no administrator")
	}
	return nil
}

// restore replaces the database. The server must be stopped. The old file is kept.
func restore(dataDir, from string) (kept string, err error) {
	if err := verifyBackup(from); err != nil {
		return "", err
	}
	target := filepath.Join(dataDir, "duebook.db")
	in, err := os.ReadFile(from)
	if err != nil {
		return "", err
	}
	if err := os.WriteFile(target+".new", in, 0o600); err != nil {
		return "", err
	}
	if _, err := os.Stat(target); err == nil {
		db, err := openDB(target) // folds the write-ahead log into the file
		if err != nil {
			return "", err
		}
		kept = filepath.Join(dataDir, "before-restore-"+time.Now().Format("20060102-150405")+".db")
		if err := backupTo(db, kept); err != nil {
			db.Close()
			return "", err
		}
		db.Close()
	}
	os.Remove(target + "-wal")
	os.Remove(target + "-shm")
	return kept, os.Rename(target+".new", target)
}
