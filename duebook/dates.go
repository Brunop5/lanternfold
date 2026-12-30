package main

import (
	"fmt"
	"strconv"
	"strings"
	"time"
)

// All dates are calendar days, kept as UTC midnight.

const dayLayout = "2006-01-02"

func parseDay(s string) (time.Time, error) {
	t, err := time.Parse(dayLayout, strings.TrimSpace(s))
	if err != nil {
		return t, fmt.Errorf("%q is not a date", s)
	}
	if t.Year() < 1900 || t.Year() > 2200 {
		return t, fmt.Errorf("the year of %s is out of range", s)
	}
	return t, nil
}

func day(t time.Time) string {
	if t.IsZero() {
		return ""
	}
	return t.Format(dayLayout)
}

func daysBetween(a, b time.Time) int { return int(b.Sub(a).Hours() / 24) }

func lastOfMonth(y int, m time.Month) int { return time.Date(y, m+1, 0, 0, 0, 0, 0, time.UTC).Day() }

// addMonths keeps the day of the month, or takes the last day if the month is shorter.
func addMonths(t time.Time, n int) time.Time {
	first := time.Date(t.Year(), t.Month()+time.Month(n), 1, 0, 0, 0, 0, time.UTC)
	return time.Date(first.Year(), first.Month(), min(t.Day(), lastOfMonth(first.Year(), first.Month())), 0, 0, 0, 0, time.UTC)
}

func add(t time.Time, n int, unit string) time.Time {
	switch unit {
	case "weeks":
		return t.AddDate(0, 0, 7*n)
	case "months":
		return addMonths(t, n)
	case "years":
		return addMonths(t, 12*n)
	}
	return t.AddDate(0, 0, n)
}

// lastDay is the last day of a period of n months that begins on start:
// 1 Jan + 12 months ends on 31 Dec, 31 Jan + 1 month ends on 28 (29) Feb.
func lastDay(start time.Time, n int) time.Time {
	if start.Day() == 1 {
		return time.Date(start.Year(), start.Month()+time.Month(n), 0, 0, 0, 0, 0, time.UTC)
	}
	first := time.Date(start.Year(), start.Month()+time.Month(n), 1, 0, 0, 0, 0, time.UTC)
	return time.Date(first.Year(), first.Month(), min(start.Day()-1, lastOfMonth(first.Year(), first.Month())), 0, 0, 0, 0, time.UTC)
}

// Due says what the user has to do next, and until when.
type Due struct {
	Date    time.Time // zero: nothing to watch
	What    string
	TermEnd time.Time // contracts: end of the running term
	Note    string
}

// NextDue works out the next deadline of an item.
func NextDue(it *Item, today time.Time) Due {
	if it.Status == "ended" {
		return Due{Note: "Ended"}
	}
	switch it.Kind {
	case "contract":
		return contractDue(it, today)
	case "warranty":
		if it.Start.IsZero() || it.TermMonths == 0 {
			return Due{Note: "No warranty period entered"}
		}
		end := lastDay(it.Start, it.TermMonths)
		if end.Before(today) {
			return Due{Note: "Warranty ended on " + day(end), TermEnd: end}
		}
		return Due{Date: end, What: "Warranty ends", TermEnd: end}
	case "inspection":
		if it.Start.IsZero() || it.Interval == 0 {
			return Due{Note: "No interval entered"}
		}
		return Due{Date: add(it.Start, it.Interval, it.IntervalUnit), What: "Inspection due"}
	default:
		if it.Start.IsZero() {
			return Due{Note: "No date entered"}
		}
		return Due{Date: it.Start, What: "Expires", TermEnd: it.Start}
	}
}

func contractDue(it *Item, today time.Time) Due {
	if it.Start.IsZero() {
		return Due{Note: "No start date entered"}
	}
	if !it.Cancelled.IsZero() {
		end := termAt(it, it.Cancelled)
		if end.IsZero() {
			end = add(it.Cancelled, it.Notice, it.NoticeUnit)
		}
		if end.Before(today) {
			return Due{Note: "Cancelled, ended on " + day(end), TermEnd: end}
		}
		return Due{Date: end, What: "Cancelled contract ends", TermEnd: end}
	}
	if it.TermMonths == 0 {
		return Due{Note: "Can be cancelled at any time. If cancelled today, it ends on " + day(add(today, it.Notice, it.NoticeUnit))}
	}
	end := termAt(it, today)
	if it.RenewMonths == 0 {
		if end.Before(today) {
			return Due{Note: "Ended on " + day(end), TermEnd: end}
		}
		return Due{Date: end, What: "Contract ends (no renewal)", TermEnd: end}
	}
	return Due{Date: cancelBy(end, it), What: "Last day to cancel", TermEnd: end}
}

// cancelBy: the notice must have arrived on this day at the latest. For notice
// periods in months at the end of a long month this is up to 3 days early
// rather than late.
func cancelBy(end time.Time, it *Item) time.Time { return add(end, -it.Notice, it.NoticeUnit) }

// termAt returns the end of the first term that can still be ended by a
// notice given on `on`. Zero if the contract has no fixed term.
func termAt(it *Item, on time.Time) time.Time {
	if it.TermMonths == 0 {
		return time.Time{}
	}
	end := lastDay(it.Start, it.TermMonths)
	if it.RenewMonths == 0 {
		return end
	}
	// Always count from the start, so that short months do not shift the day.
	for k := 1; cancelBy(end, it).Before(on) && k < 5000; k++ {
		end = lastDay(it.Start, it.TermMonths+k*it.RenewMonths)
	}
	return end
}

// parseLeads reads "60, 14, 1" (days before the deadline).
func parseLeads(s string) ([]int, error) {
	var out []int
	seen := map[int]bool{}
	for _, p := range strings.FieldsFunc(s, func(r rune) bool { return r == ',' || r == ';' || r == ' ' }) {
		n, err := strconv.Atoi(p)
		if err != nil || n < 0 || n > 730 {
			return nil, fmt.Errorf("reminders: %q is not a number of days from 0 to 730", p)
		}
		if !seen[n] {
			seen[n] = true
			out = append(out, n)
		}
	}
	if len(out) > 10 {
		return nil, fmt.Errorf("reminders: at most 10")
	}
	return out, nil
}

// currentLead returns the smallest lead time already reached. Inspections that
// are overdue are repeated every week (-1, -2, ...).
func currentLead(leads []int, left int, repeat bool) (int, bool) {
	if left < 0 {
		if !repeat {
			return 0, false
		}
		return -((-left-1)/7 + 1), true
	}
	best, ok := 0, false
	for _, l := range leads {
		if left <= l && (!ok || l < best) {
			best, ok = l, true
		}
	}
	return best, ok
}
