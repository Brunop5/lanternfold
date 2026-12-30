# Duebook

A small self-hosted web app that tells you **the last day on which you can still cancel a contract**, and also watches warranties, repeating inspections and documents that expire. One program, one SQLite file, one container of about 21 MB that used 23 MB of memory in our test. Interface: English.

![Overview](images/overview.png)

## What it does

- **Contracts:** from first day, minimum term, renewal and notice period (days, weeks, months) it works out the last day to cancel, also after many renewals. A late cancellation runs to the next term.
- **Warranties, inspections, documents:** end of warranty; next inspection counted from the last one, with a record of each; expiry dates.
- **Reminders by e-mail** through your own mail server, at the lead times you choose. Everything new goes into one mail; a refused mail is tried again; overdue inspections are repeated weekly. Also a private calendar address (iCalendar).
- **Files:** up to 25 MB each, kept inside the database, so one file is the whole backup.
- **Backup:** download, command, and automatically every night (last seven). **Restore** by command, which checks the file first and keeps the old database. **Export** as CSV, JSON and all files.
- **Security:** Argon2id passwords, setup code from the log for the first user, limit on wrong logins, sessions stored as hashes, protection against forged requests, strict content policy without any script, uploads only served as downloads, administrator and member roles, no telemetry. The mail password is never stored in the database.

## Start

```
docker compose up -d
docker compose logs        # shows the setup code for the first user
```

Then open http://localhost:8080. Without Docker: `go build && DATA_DIR=./data ./duebook`.

Settings are environment variables, see `compose.yaml`. **For access from outside, put a reverse proxy with HTTPS in front and set `BASE_URL` to the https address.** Mail password: `SMTP_PASS` or `SMTP_PASS_FILE`.

```
duebook backup FILE            # while running
duebook restore FILE           # stop the server first
duebook reset-password USER
```

Restore with Docker: `docker compose stop`, then `docker compose run --rm -v ./backup.db:/in.db:ro duebook restore /in.db` (the file must be readable for user 65532), then `docker compose start`.

## Test

`go test ./...` (11 tests: dates, all pages, roles, forged requests, login limit, uploads, calendar, export, backup and restore with damaged files, reminders against a fake mail server with real TLS).

Also done by hand on 29 Dec 2026: the image was built from the `Dockerfile` (with this sandbox's proxy certificate added), run read-only without any capability, used in Chromium, sent a test mail and a reminder to a local fake server, and its backup was restored into an empty volume.

## Not working or not tested

- No real mail server, reverse proxy, ARM computer or Windows was tried. No outside security review.
- `docker compose` was only checked for correct syntax; the container was started with the same options by `docker run`.
- For notice periods in months the result can be up to three days earlier than strictly necessary at month ends, on purpose. Contracts with special rules ("only to the end of a quarter") must be entered as a document with a date.
- It is no legal advice; the contract decides.

- No import from other tools, no two-step login, no ntfy or webhooks, English only.

Licence: AGPL-3.0 (`LICENSE`). Made with AI (Claude).
