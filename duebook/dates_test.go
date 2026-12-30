package main

import (
	"testing"
	"time"
)

func d(s string) time.Time {
	t, err := time.Parse(dayLayout, s)
	if err != nil {
		panic(err)
	}
	return t
}

func TestLastDay(t *testing.T) {
	for _, c := range []struct {
		start string
		n     int
		want  string
	}{
		{"2025-01-01", 12, "2025-12-31"}, {"2025-01-15", 12, "2026-01-14"}, {"2025-01-31", 1, "2025-02-28"},
		{"2024-01-31", 1, "2024-02-29"}, {"2024-02-29", 12, "2025-02-28"}, {"2024-03-01", 12, "2025-02-28"},
		{"2023-03-01", 12, "2024-02-29"}, {"2025-12-01", 1, "2025-12-31"}, {"2025-08-31", 6, "2026-02-28"},
	} {
		if got := day(lastDay(d(c.start), c.n)); got != c.want {
			t.Errorf("%s + %d: %s, want %s", c.start, c.n, got, c.want)
		}
	}
}

func TestContract(t *testing.T) {
	for _, c := range []struct {
		name                string
		start               string
		term, renew, notice int
		unit, today         string
		due, end            string
	}{
		{"year, 3 months", "2025-01-01", 12, 12, 3, "months", "2025-02-01", "2025-09-30", "2025-12-31"},
		{"on the last day", "2025-01-01", 12, 12, 3, "months", "2025-09-30", "2025-09-30", "2025-12-31"},
		{"one day late means a new year", "2025-01-01", 12, 12, 3, "months", "2025-10-01", "2026-09-30", "2026-12-31"},
		{"30 days", "2025-01-01", 12, 12, 30, "days", "2025-02-01", "2025-12-01", "2025-12-31"},
		{"6 weeks", "2025-01-01", 12, 12, 6, "weeks", "2025-02-01", "2025-11-19", "2025-12-31"},
		{"24 months then monthly", "2023-05-15", 24, 1, 1, "months", "2025-06-20", "2025-07-14", "2025-08-14"},
		{"31st does not drift", "2024-01-31", 1, 1, 0, "days", "2024-03-05", "2024-03-30", "2024-03-30"},
		{"old contract", "1999-07-01", 12, 12, 1, "months", "2026-12-29", "2027-05-30", "2027-06-30"},
		{"notice longer than the term", "2025-01-01", 1, 1, 3, "months", "2025-01-10", "2025-01-30", "2025-04-30"},
		{"no renewal", "2025-01-01", 12, 0, 3, "months", "2025-11-01", "2025-12-31", "2025-12-31"},
	} {
		it := &Item{Kind: "contract", Status: "active", Start: d(c.start), TermMonths: c.term, RenewMonths: c.renew, Notice: c.notice, NoticeUnit: c.unit}
		got := NextDue(it, d(c.today))
		if day(got.Date) != c.due || day(got.TermEnd) != c.end {
			t.Errorf("%s: due %s end %s, want %s %s", c.name, day(got.Date), day(got.TermEnd), c.due, c.end)
		}
	}
	it := &Item{Kind: "contract", Status: "active", Start: d("2025-01-01"), TermMonths: 12, RenewMonths: 12, Notice: 3, NoticeUnit: "months", Cancelled: d("2025-10-05")}
	if got := NextDue(it, d("2025-10-06")); day(got.Date) != "2026-12-31" {
		t.Errorf("late cancellation must run to the next term: %+v", got)
	}
	it.Cancelled, it.TermMonths, it.Notice = time.Time{}, 0, 1
	if got := NextDue(it, d("2025-01-31")); !got.Date.IsZero() || got.Note == "" {
		t.Errorf("open contract: %+v", got)
	}
}

func TestOtherKinds(t *testing.T) {
	w := &Item{Kind: "warranty", Status: "active", Start: d("2024-02-29"), TermMonths: 24}
	if got := NextDue(w, d("2025-01-01")); day(got.Date) != "2026-02-28" {
		t.Error(got)
	}
	if got := NextDue(w, d("2026-03-01")); !got.Date.IsZero() {
		t.Error("ended warranty must be silent", got)
	}
	i := &Item{Kind: "inspection", Status: "active", Start: d("2024-08-31"), Interval: 6, IntervalUnit: "months"}
	if got := NextDue(i, d("2026-01-01")); day(got.Date) != "2025-02-28" {
		t.Error("overdue inspection keeps its date", got)
	}
	i.Status = "ended"
	if got := NextDue(i, d("2026-01-01")); !got.Date.IsZero() {
		t.Error(got)
	}
}

func TestLeads(t *testing.T) {
	leads, err := parseLeads("60, 14;1 14")
	if err != nil || len(leads) != 3 {
		t.Fatal(leads, err)
	}
	for _, bad := range []string{"x", "-1", "9999", "1 2 3 4 5 6 7 8 9 10 11"} {
		if _, err := parseLeads(bad); err == nil {
			t.Error("accepted", bad)
		}
	}
	for _, c := range []struct {
		left, want int
		ok         bool
	}{{61, 0, false}, {60, 60, true}, {15, 60, true}, {14, 14, true}, {1, 1, true}, {0, 1, true}, {-1, -1, true}, {-7, -1, true}, {-8, -2, true}} {
		if got, ok := currentLead(leads, c.left, true); got != c.want || ok != c.ok {
			t.Errorf("%d days left: %d %v", c.left, got, ok)
		}
	}
	if _, ok := currentLead(leads, -1, false); ok {
		t.Error("only inspections repeat")
	}
}
