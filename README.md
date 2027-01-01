# Kwaai

**Find out if a course is kwaai before you register.** Unofficial course ratings, workload scores and tips from South African university students, starting at UCT.

[![CI](https://github.com/UbaJaz/kwaai/actions/workflows/ci.yml/badge.svg)](https://github.com/UbaJaz/kwaai/actions/workflows/ci.yml) · Node 22 + Express 5 · SQLite (`node:sqlite`) · server-rendered HTML, no front-end framework · installable PWA

Not affiliated with any university. "Kwaai" is South African slang that means both "cool" and "strict", which covers a great course and a brutal exam. The brand avoids "RateMyProfessor" (a US trademark) and never uses a university's name, crest or logo as part of it.

## Try it

**Demo: [kwaai-demo.onrender.com](https://kwaai-demo.onrender.com)**, with made-up courses, lecturers and students. Tap **Start as a student** to rate a course, plan a semester and time your study, or **Start as a lecturer** to take a tut register and see who might lose DP. No sign-up; each demo account is deleted after 48 hours. The free host sleeps when idle, so the first visit can take about a minute to load.

| Student hub | Semester planner | Lecturer class |
|---|---|---|
| ![The student hub](docs/showcase/2-student-hub.jpg) | ![The semester planner](docs/showcase/6-planner.jpg) | ![A lecturer's class](docs/showcase/7-lecturer-class.jpg) |

To run it on your own machine (Node 22.13 or later):

```sh
npm install
npm test                      # 188 tests
DEMO_MODE=1 DB_FILE=demo.db npm start   # the demo, on http://localhost:3000
```

Without `DEMO_MODE`, `npm start` runs the full site with all 3,160 UCT courses and sample reviews marked **Sample**.

Built by two UCT students, Ubayd Hattas and Jaswin Chinthala, with Claude (Claude Code) as a pair programmer.

## What it does

- **Courses first.** Each review is for one *(course, lecturer, year)*, because big courses rotate lecturers.
- **Structured ratings.** Four sliders (teaching, fun & interactive, exam fairness, approachable) make up the star score. Exam difficulty and workload are shown separately, because hard isn't the same as bad. Reviewers add up to 3 tags and an optional comment of 280 characters or less.
- **Small classes stay anonymous.** A course's written comments, tips and per-lecturer table show only once 5 different students have reviewed it (5 tips for tips). Before that its scores still count. The number is `COMMENTS_FROM` in `src/ratings.js`.
- **Course rankings** per department and category: highest rated, most engaging, hardest exams, fairest exams, heaviest workload, lowest rated. A course needs reviews from at least 3 students to be ranked. Lecturers are never ranked, and lecturer pages send `X-Robots-Tag: noindex` so search engines leave them out.
- **UCT-only sign-in** with no passwords: we email a 6-digit code and a link to an `@myuct.ac.za` address, and either one works once within 15 minutes. Opening the link shows a **Sign in** button rather than signing in straight away, because Microsoft 365 (which runs myuct mail) opens links to scan them. Five wrong codes and the code stops working. Reviews never show who wrote them.
- **Moderation built in:**
  - Comments are screened. Contact details and links are rejected. Possible allegations, insults, and remarks about appearance or identity are *held* for a moderator.
  - Every review has a **⚑ Report** button. Reports of defamation, private info or discrimination hide the review **immediately**. Other reasons hide it after 2 reports.
  - `/takedown` lets anyone request removal without an account; a moderator decides. A request from someone signed in with a `@uct.ac.za` staff email hides the review straight away.
  - Students can suggest a missing lecturer. It only appears once a moderator approves it.
  - `/mod` lets moderators approve, remove, or remove and ban the author. Every decision goes into an audit log.
- **Your semester, planned:**
  - `/plan` checks a course list against the handbooks: clashes, entry requirements, credits and what your major still needs.
  - `/week` turns it into a timetable with lectures, tut and prac groups, your own blocks and study time, plus a calendar link that follows your plan.
  - `/year` shows both semesters, UCT's term dates, exams and when to start revising.
- **Filled in by students:** each course page has "This course's week", where students add times, weekly topics and test and exam dates. A detail is confirmed once two students agree, and then reaches everyone's timetable and calendar.
- **Marks and DP** (`/marks`): handbook weights, DP minimum and exam subminimum, then the exam mark you need to pass, get a 2:1 or a first. Marks stay in the student's browser. `/today` is the daily view, with today's classes, the next two weeks and DP alerts.
- **Study timer** (`/study`): pick a course and a length (25, 50 or 90 minutes), and the open page sends a heartbeat about once a minute. Only heartbeat time counts, capped at the planned length plus 5 minutes and 14 hours a day, so nobody can type hours in. Rules are in `src/study.js`. Signed in, the page shows a GitHub-style heatmap of the last 12 months, totals for today, this week and this month, and this week's time per course next to the hours its credits suggest. A day with 30 minutes keeps a streak going; UCT vacations pause it (missing a vacation day never ends it, studying on one still counts), and /week can add a daily "Study for 30 minutes" reminder to the calendar feed.
- **Study leaderboards** (`/study/leaderboards`): today, this week and this month, for the whole university or one faculty. Opt-in only: a student ticks "Put me on the leaderboards" in `/account/profile` and picks a display name or an anonymous label ("2nd-year Computer Science student"). Two reports hide a name until a moderator allows or removes it. Leaving deletes the profile at once.
- **Study groups** (`/groups`, `/g/CODE`): friends, a residence or a tut group get their own board. Joining is by an 8-character code or invite link (with a WhatsApp share), each member picks the name the group sees, and the owner can remove members or delete the group.
- **Studying now:** a timer with a heartbeat in the last two minutes counts as live. Group pages show which members are studying, what and for how long; `/study` shows how many students at the university are studying; a course page shows its count only from 3 students up.
- **Time it takes:** course pages show the median weekly hours of students who time the course (each counted from their first session, at least two weeks in, over the last 16 weeks), once 5 students qualify, next to the hours its credits suggest.
- **Recap and Wrapped:** `/study` shows last week (Monday to Sunday) against the week before, the top course, best day and leaderboard ranks. `/study/wrapped` puts a semester on one 9:16 card (hours, days, longest streak, top courses, ranks) for a story screenshot, with the phone's share sheet where there is one.
- **Installable:** a web app manifest and service worker (`public/sw.js`) let students add Kwaai to their home screen. Today, the week, the year and Marks work offline. Sign-in, account and moderation pages are never cached.
- **Your data, your call:** `/account` lists your reviews and lets you delete any of them (except one a moderator removed) or your whole account. `/privacy` is a POPIA notice and `/terms` the terms of use.
- **Hardening:** CSRF tokens on every form, a strict Content-Security-Policy and other security headers, per-IP rate limits (sign-in, reviews, reports, takedowns, suggestions), at most 3 sign-in emails per address per 15 minutes, and sign-in links built from `BASE_URL`, never the request's Host header.

## Brand

- **Colours:** ink `#151d2b`, lime `#c8f169` (only ever a fill behind ink text), paper `#f7f7f2`. Defined at the top of `public/style.css`.
- **Type:** Bricolage Grotesque for headings, Inter for everything else.
- **Logo:** `public/kwaai-icon.svg`; the wordmark is live text, lowercase `kwaai`.
- **Universities:** each one gets an accent colour in `src/universities.js`, used only for the band under the header, the university picker, labels and course codes. The Kwaai colours never change. Accents are our own picks, not official brand values, and a test checks they're dark enough to read.

## Data

About 3,160 courses, undergraduate and postgraduate, from UCT's ten 2026 handbooks, downloaded from [uct.ac.za/students/study-uct-handbooks/handbooks](https://uct.ac.za/students/study-uct-handbooks/handbooks) on 30 Oct 2026:

| File | Handbook |
|---|---|
| `data/courses-com-2026.json` | Commerce undergraduate (6A) |
| `data/courses-com-pg-2026.json` | Commerce postgraduate (6B) |
| `data/courses-ebe-2026.json` | Engineering & the Built Environment undergraduate (7A) |
| `data/courses-ebe-pg-2026.json` | Engineering & the Built Environment postgraduate (7B) |
| `data/courses-fhs-2026.json` | Health Sciences undergraduate (8A) |
| `data/courses-fhs-pg-2026.json` | Health Sciences postgraduate (8B) |
| `data/courses-hum-2026.json` | Humanities undergraduate (9A) |
| `data/courses-hum-pg-2026.json` | Humanities postgraduate (9B) |
| `data/courses-law-2026.json` | Law (10) |
| `data/courses-sci-2026.json` | Science (11) |
| `data/courses-tables-2026.json` | Undergraduate courses that only appear in curriculum tables, with no description (e.g. PHI2043S) |
| `data/replaced-2026.json` | Old codes the handbooks say were replaced (MAM1000W by MAM1031F and MAM1032S) |
| `data/staff-2026.json` | About 1,060 teaching staff (professors and lecturers) from each department's staff list. The handbooks don't say who teaches which course, so staff are linked to their department and shown as "in the department"; only conveners are linked to a course. |
| `data/terms.json` | UCT's 2026 and 2027 semester dates and vacations, from [uct.ac.za/students/calendar/terms](https://uct.ac.za/students/calendar/terms) (read 1 Nov 2026), for the week view's calendar file. |
| `data/programmes-2026.json` | 156 majors and programmes with the courses required each year, read from the curriculum tables, plus each faculty's credit rules (typed in by hand, with the rule number) |

For each course the importer keeps the official conveners plus what the handbook says about entry requirements, lecture times (and the lecture period, when one is given), DP requirements, assessment, roughly how much of the mark is the final exam, and whether it's "not offered in 2026". A course written `CSC1015F/S` becomes two courses, CSC1015F and CSC1015S. Dissertations and theses are left out: they aren't taught courses.

The PDFs and their text aren't committed. To add or update a handbook:

```bash
pdftotext -enc UTF-8 handbook.pdf handbooks/handbook.txt
node scripts/import-handbook.js handbooks/handbook.txt law-2026 "UCT 2026 Law handbook (10)"
node scripts/import-tables.js handbooks/   # after all handbooks: table-only courses and replaced codes
node scripts/import-programmes.js handbooks/   # majors and programmes per year, into data/programmes-2026.json
node scripts/import-staff.js handbooks/        # department teaching staff, into data/staff-2026.json
npm run seed
```

`npm run seed` is safe to re-run on a live site. Once real reviews exist it never deletes them: it only adds or updates courses and swaps the demo data.

**Sample data:** in dev, the seed adds made-up lecturers ("Prof Sample Alpha"…) and reviews on 14 real courses so the site looks alive. They're flagged `is_sample` and carry a purple **SAMPLE** badge everywhere a score shows. Production never seeds them. `SAMPLES=0 npm run seed` removes them from an existing database.

## Run it locally

Needs Node 22.13+ (it uses the built-in `node:sqlite`).

```bash
npm install
npm run seed
MODERATORS=you@myuct.ac.za npm run dev
```

Open http://localhost:3000. In dev mode the sign-in link is shown on screen instead of emailed.

```bash
npm test
```

## Deploy

It's one Node process with one SQLite file, so it needs a host with a **persistent disk**: Fly.io (volume), Railway (volume), Render (paid disk) or any small VPS. Serverless hosts like Vercel won't keep the database.

The `Dockerfile` stores the database at `/data/lekker.db` (the old name is kept so existing volumes keep working), so mount a volume at `/data`.

### Free private demo on Render

For showing the site to people before launch. Render's free plan has no persistent disk, so the database resets whenever the app restarts or sleeps (after 15 minutes idle). It rebuilds with all courses and the sample reviews each time, which is what a demo needs.

1. On render.com: **New → Web Service**, connect the GitHub repo. Render finds the `Dockerfile`. Pick the **Free** instance type.
2. Add environment variables:
   - `NODE_ENV` = `development`: dev mode, so sample data is seeded.
   - `DEMO_PASSWORD` = a password you give only to the people you're demoing to. Every page asks for it (any username works).
   - `MODERATORS` = your @myuct.ac.za email, so you can show `/mod`.
3. To send real sign-in emails (recommended, see below), also set `BREVO_API_KEY`, `EMAIL_FROM` and `BASE_URL` = `https://kwaai.onrender.com`. Without them the sign-in code and link show on screen, so **anyone could sign in as any student**: keep `DEMO_PASSWORD` set in that case.
4. Deploy. The first visit after it sleeps takes about a minute.

**Public demo instead** (what the [Try it](#try-it) link runs): set `DEMO_MODE` = `1` and remove `DEMO_PASSWORD`. The demo loads only the made-up catalogue in `data/demo`, turns email sign-in off and gives each visitor a throwaway account, so it is safe to open to anyone. A free uptime monitor pinging `/healthz` every 10 minutes keeps it awake.

#### Sign-in emails with Brevo (free, no domain needed)

Render's free plan blocks SMTP, so emails go through Brevo's HTTP API. The free plan sends 300 emails a day.

1. Sign up at [brevo.com](https://www.brevo.com) (free plan).
2. In Brevo's settings, find **Senders** and add one: an address you can open, e.g. a Gmail you make for Kwaai. Click the link Brevo emails you to verify it.
3. In the settings, find **SMTP & API → API keys** and generate a key. Copy it straight away; Brevo only shows it once.
4. On Render (or with `fly secrets set` on Fly), set `BREVO_API_KEY` to that key, `EMAIL_FROM` to `Kwaai <the-sender-you-verified>` and `BASE_URL` to `https://kwaai.onrender.com`.
5. Sign in with your own myuct address to test. The first emails may land in **Junk** or **Other**: mark them "Not junk". A sender on your own domain (later, with Resend or Brevo) lands in the inbox more reliably.

Don't use this for real reviews: they'd be lost on the next restart.

### Fly.io

`fly.toml` is set up for one machine in Johannesburg (`jnb`) with a 1 GB volume. Keep it at one machine: SQLite and the rate limits can't be shared between two.

```bash
fly launch --no-deploy --copy-config      # pick a free app name if lekker-or-nah is taken
fly volumes create lekker_data --region jnb --size 1
fly secrets set BASE_URL=https://… BREVO_API_KEY=… EMAIL_FROM="Kwaai <signin@…>" MODERATORS=… CONTACT_EMAIL=…
fly deploy
```

Backups: the server writes one to `/data/backups` every day by itself (see [Backups](#backups)). To copy one off the server: `fly ssh sftp get /data/backups/<file>`. Fly also snapshots the volume daily; check `fly volumes list` and `fly volumes snapshots list <volume-id>`.

### Environment variables

| Variable | Required in production | What it is |
|---|---|---|
| `NODE_ENV` | yes | `production` (set by the Dockerfile) |
| `BASE_URL` | yes, and whenever an email key is set | Public URL, e.g. `https://kwaai.co.za` or `https://<app>.fly.dev`. Sign-in links and the share-preview image use it. In production it must start with `https://` and have no path. |
| `BREVO_API_KEY` | this or `RESEND_API_KEY` | From [brevo.com](https://www.brevo.com). Free, and works with one verified sender address, no domain. Used first if both are set. |
| `RESEND_API_KEY` | this or `BREVO_API_KEY` | From [resend.com](https://resend.com). Needs a verified domain to email students. |
| `EMAIL_FROM` | yes, and whenever an email key is set | e.g. `Kwaai <kwaai.signin@gmail.com>`. Must be the sender verified in Brevo, or on the domain verified in Resend. |
| `MODERATORS` | yes | Comma-separated @myuct.ac.za emails that can use `/mod`. |
| `CONTACT_EMAIL` | yes | Shown in the privacy notice for POPIA requests. |
| `OPERATOR` | no | Who runs the site (the POPIA responsible party), shown in the privacy notice. Defaults to "Ubayd Hattas and Jaswin Chinthala". |
| `INFORMATION_OFFICER` | before launch | The one person named as POPIA information officer. Defaults to `OPERATOR`. |
| `EMAIL_DAILY_CAP` | no | Sign-in emails per day before the site pauses sending. Defaults to 280, under Brevo's free 300. |
| `TRUST_PROXY` | set by `fly.toml` / Dockerfile | How many proxy hops to trust, so rate limits see the real client IP. `2` on Fly (`fly.toml`; its proxy adds the app's own address after the visitor's), `1` otherwise (Dockerfile). `0` only if nothing sits in front of the app. |
| `ADMIN_PASSWORD_HASH` | no | Turns on the admin sign-in at `/admin/login`. Make it with `npm run admin-hash` (see below). Never put the password itself here. |
| `ADMIN_USERNAME` | no | The admin's username. Defaults to `kwaai`. |
| `TEST_TOOLS` | no, and refused in production | `1` shows `/admin/tools` to the admin: fake study days, streaks and students for testing. The server won't start with it in production. |
| `DEMO_MODE` | no, demo service only | `1` runs the public demo (made-up catalogue, one-tap student and lecturer accounts): every page is `noindex`, the top bar says everything is made up, and email sign-in is off. `/healthz` (always on) answers keep-alive pings. |
| `DEMO_PASSWORD` | no, never at launch | Makes every page ask for this password, for private demos. The server logs a reminder while it's set. |
| `SAMPLES` | no, seed script only | `SAMPLES=0 npm run seed` removes the made-up sample lecturers and reviews. |
| `DB_FILE`, `BACKUP_DIR`, `PORT` | no | Paths and port. |

The server refuses to start in production if a required variable is missing or `TEST_TOOLS=1`, and logs a reminder while `DEMO_PASSWORD` is set.

### The admin account

One username-and-password account for testing the study features and moderating, separate from student sign-in.

1. Run `npm run admin-hash` and type a password of at least 10 characters (nothing shows while you type). It prints a line starting `ADMIN_PASSWORD_HASH=scrypt$...`.
2. Put that line in `.env` on your laptop, or set it on the host (`fly secrets set ADMIN_PASSWORD_HASH='scrypt$...'` on Fly, in single quotes so the shell leaves the `$` alone). The password itself is never stored.
3. Open `/admin/login`, sign in with `kwaai` (or your `ADMIN_USERNAME`) and the password.

The account is `admin@kwaai.invalid`: it can use `/mod`, and as a test account it never appears in leaderboards, "studying now" counts or course hours that students see. Signed in as the admin you see test accounts in those figures too, so you can check them.

With `TEST_TOOLS=1` the admin also gets `/admin/tools` (linked in the header): set a streak of any length ending today or yesterday, add study time on any day in the last year, fill six months of history for the heatmap, add 15 test students (on the boards, 8 in a "Test group" with you, 4 studying now), give a course six students' worth of timed hours, or clear all test data. Real students never see any of it. Leave `TEST_TOOLS` unset in production. Sign-in allows 5 tries per 15 minutes per address and 20 a day in total. Without `ADMIN_PASSWORD_HASH` the page doesn't exist.

### Backups

```bash
npm run backup
```

In production the server backs itself up: once an hour it checks `BACKUP_DIR` (`/data/backups` in Docker), and if the newest backup is over 23 hours old it writes a new one, so a deploy or restart never skips a day. `npm run backup` makes one straight away. Either way it's a consistent copy taken while the site runs, and backups older than 30 days are deleted (the privacy notice promises deleted data is gone from backups within 30 days). Each new copy is opened and integrity-checked; one that fails is deleted (the older ones stay). A failed backup is logged as `Backup failed:` and the site keeps running.

These copies sit on the same volume as the database, so they don't survive losing the volume. Keep a copy off the server too, and keep any off-server copies and volume snapshots for 30 days or less. Thirty copies of today's 4 MB database fit easily on the 1 GB volume.

#### Putting a backup back

Never copy a backup straight over `lekker.db`. SQLite keeps recent changes in `lekker.db-wal` next to it, and that old file then mixes into the backup or corrupts it. Move all the old files away first. On Fly, with the machine running:

```bash
fly ssh console
# now on the server
cd /data
ls -t backups                      # newest first; pick one
mkdir before-restore
mv lekker.db* before-restore/      # moves lekker.db, -wal and -shm
cp backups/<file> lekker.db
exit
# back on your laptop
fly apps restart <app name from fly.toml>
```

Visitors may see errors between the `mv` and the restart. On a laptop or another host, stop the app first, then do the same moves in the folder that holds the database.

Afterwards:

- Check that the site opens and the newest reviews look right.
- Everything since that backup is undone. Accounts and reviews that students deleted are back, and so are reviews a moderator removed and people they banned. Go through them and delete, remove or ban again.
- Delete `before-restore` once you're sure, and within 30 days: it holds data the privacy notice promises to delete.

### Housekeeping the server does itself

Every hour it deletes expired sign-in links and sessions, plus moderator-removed reviews, handled takedown requests, closed lecturer suggestions, moderation-log entries and unused calendar links older than 12 months, and lecturers' pasted class lists 30 days after the class's year ends, as the privacy notice promises. The codes that make a returning author's reviews wait for a moderator go after 12 months too. In production it also makes the daily backup.

### Abuse limits

- Only the newest sign-in code for an address works.
- An address gets at most 20 code guesses an hour across all IPs. After that, codes pause for an hour, but the link in the email still signs the student in.
- Each IP can request 30 sign-in emails an hour, and sending stops at `EMAIL_DAILY_CAP` a day.
- A student's report for a serious reason (false allegation, private details) hides a review straight away, up to 3 times a day. After that it waits for a second reporter.
- Once a moderator approves a review, later reports and removal requests go to the queue without hiding it again.

Limits are kept in memory, so they reset when the app restarts.

## Launch checklist (things only you can do)

Step-by-step email, contact and POPIA setup: [`docs/email-setup.md`](docs/email-setup.md).

Hosting is Fly.io (decided 18 November 2026): `jnb` region, one machine, the `lekker_data` volume. Render's free plan wipes the database on sleep, so Render is only for demos.

**Launch date: Monday 1 February 2027 (estimated).** UCT's 2027 first term starts on 8 February (`data/terms.json`), so this puts the site in front of students a week before lectures and orientation. Work back from it:

| Target (estimated) | Milestone |
|---|---|
| Fri 4 Dec 2026 | Fly deployed with a real volume, the restore test below done |
| Fri 18 Dec 2026 | Lawyer has `/privacy`, `/terms`, `/rules`; information officer named |
| Fri 15 Jan 2027 | Domain, Brevo sender and contact address working; moderators agreed |
| Mon 18 Jan 2027 | Soft launch to about 20 friendly students; fix what they hit |
| Mon 1 Feb 2027 | Public launch |

Slip the whole table if the lawyer's answer is late: don't launch Classes without it.


- [ ] **Fly account and first deploy**, following [Fly.io](#flyio) above: create the app and the volume, set the secrets, `fly deploy`. Check the logs show `backed up to /data/backups/...`.
- [ ] **Volume snapshots:** check `fly volumes snapshots list <volume-id>` shows daily snapshots, with retention of 30 days or less (the privacy notice promises deleted data leaves backups within 30 days).
- [ ] **Off-server backup:** once a week (or set up a job), `fly ssh sftp get /data/backups/<newest file>` to somewhere safe, and delete copies older than 30 days.
- [ ] **Get a lawyer to read `/privacy`, `/terms` and `/rules`.** They're careful drafts, not legal advice. UCT's Law Clinic or a POPIA-focused attorney is a cheap place to start. Ask especially:
  - Classes: when a lecturer pastes a class list (students who never signed up), is Kwaai an *operator* for the lecturer or UCT, and do we need an agreement with UCT before lecturers use Classes?
  - Is processing attendance and "at risk" warnings on consent at join plus the lecturer's teaching purpose a sound legal basis?
  - Fly.io stores the data in Johannesburg but is a US company: is the section 72 wording right?
  - Class records (attendance, sessions) have no automatic deletion: they stay until the lecturer deletes the class. Should they expire, e.g. a year after the class's year ends?
  - When a student leaves a class or is removed, their recorded attendance stays under their student number until the class or their account is deleted. Is that all right, or should leaving delete it?
  - When someone deletes a reported review, or their account after a removal, we keep a keyed hash of their email and the course for 12 months, so a repost is checked. Is that all right, and is the privacy notice clear enough?
- [ ] **Name the information officer** (`INFORMATION_OFFICER`) and register them with the Information Regulator if the lawyer confirms it applies.
- [ ] **Domain, Brevo and contact address**, following `docs/email-setup.md`. Send test sign-ins to a few myuct and uct addresses.
- [ ] **Switch to production:** `NODE_ENV=production` comes from the Dockerfile and `TRUST_PROXY=2` from `fly.toml`; don't set `DEMO_PASSWORD` or `TEST_TOOLS` (the server refuses `TEST_TOOLS=1`).
- [ ] **Check rate limits see real IPs** (after the admin password is set): on your phone on mobile data, try a wrong admin password 6 times until it says to wait. Then open `/admin/login` on your laptop on Wi-Fi and sign in. If the laptop is blocked too, `TRUST_PROXY` is wrong: don't launch.
- [ ] **Moderators:** check `/mod` daily, so removal requests get handled within the 48 hours the rules promise.
- [ ] **Decide the review-anonymity wording.** `/privacy` now says plainly that the database links each review to an account (we can see it; nobody else can). If you want the stronger promise (the database can't link them), that's a schema change to do before launch, not after, then update `/privacy#anonymity`.
- [ ] **Try a restore once:** download a backup, copy it (dev mode adds sample data to the file it opens), run `DB_FILE=<the copy> npm start` on your laptop, and check the reviews and classes are there. Then practise [putting a backup back](#putting-a-backup-back) on Fly, before students use the site.
