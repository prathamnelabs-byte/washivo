# Washivo — Car Wash Booking Platform (Kalol, Gujarat)

<a href="https://github.com/prathamnelabs-byte/washivo/actions/workflows/ci.yml"><img src="https://github.com/prathamnelabs-byte/washivo/actions/workflows/ci.yml/badge.svg" alt="ci"></a>
![Node](https://img.shields.io/badge/Node.js-24-339933?logo=node.js&logoColor=white)
![zero dependencies](https://img.shields.io/badge/npm%20dependencies-0-1890F0)
![SQLite](https://img.shields.io/badge/SQLite-node%3Asqlite-003B57?logo=sqlite&logoColor=white)
![tests](https://img.shields.io/badge/verification%20assertions-300%2B-0A1626)
![license](https://img.shields.io/badge/license-source--available-00549C)

<p align="center">
  <img src="screenshots/01-customer-home.jpg" alt="Washivo customer app" width="780">
</p>

A complete car-wash booking platform: customers discover washing centres in Kalol, compare
them, book capacity-accurate slots, pay online, and track their car live through the wash —
while centre staff run the wash queue and admins run the business. All three surfaces share
one real backend (no static data).

## Screenshots

| | |
|---|---|
| ![Booking slots](screenshots/02-booking-slots.jpg) <br>**Capacity-accurate slots** — per centre, per day | ![Compare](screenshots/03-compare-centres.jpg) <br>**3-way comparison** — winners highlighted |
| ![Live tracking](screenshots/04-live-tracking.jpg) <br>**Live tracking** — queue position, ETA, 5 stages | ![UPI](screenshots/05-upi-payment.png) <br>**Direct UPI** — permanent QR, UTR verification |
| ![Owner queue](screenshots/06-owner-queue.png) <br>**Owner console** — today's queue, one-click stages | ![Shop mode](screenshots/07-owner-shop-mode.png) <br>**Shop mode** — one big button per car, on a phone |
| ![Requests](screenshots/08-owner-requests.png) <br>**Approve / decline** — with automatic refunds | ![Admin](screenshots/09-admin-overview.png) <br>**Admin** — centres, transactions, RBAC |
| ![Launch](screenshots/10-launch-readiness.png) <br>**Launch readiness** — what is still sandbox | |

[▶ 80-second demo, Gujarati voice-over](screenshots/washivo-demo.mp4)

## Run

```bash
node server/index.js          # → http://localhost:4173
```

Zero npm dependencies — Node 24 (built-in `node:sqlite`, `node:http`, `node:crypto`).

| Surface | URL |
|---|---|
| Customer mobile app (phone-first; desktop shows a phone frame) | http://localhost:4173/ |
| Centre staff dashboard | http://localhost:4173/centre |
| Admin dashboard | http://localhost:4173/admin |

## Demo logins

| Role | Phone | Password |
|---|---|---|
| Customer (demo) | 9876543210 | demo@123 |
| Admin | 9999999999 | admin@123 |
| Centre staff | 9700000000 … 9755555555 (one per seeded centre) | centre@123 |

OTP login also works — in sandbox mode the OTP is shown on-screen (and auto-filled);
`POST /api/auth/send-otp` returns `dev_otp`. In production this is where an SMS
provider (MSG91/Twilio) plugs in.

## Feature map

**Customer app** — splash → OTP/password auth & signup → profile management;
location-based discovery (distance, open-now, hours, ratings, prices, next free slot);
filters/sort (nearby, cheapest, top rated, free today); 3-way centre comparison with
winning values highlighted; centre detail (services, transparent pricing, reviews, hours);
3-step booking (service → vehicle → date/slot) with live slot grids showing available /
full / past states per the centre's operating hours, wash bays and existing bookings;
multiple vehicles per account; review sheet; online-only payment (UPI, cards, net banking)
with decline/retry handling; confirmation ticket with booking code; live tracking with
queue position, ETA and a 5-stage rail (queued → exterior → interior → drying → completed);
booking detail, cancellation with 4-hour refund policy; digital receipts (GSTIN, txn id,
print/PDF); payment history incl. refunds; notifications feed; help/complaints.

**Centre dashboard** — today's KPIs; wash queue with one-click stage advancement (powers
the customer's live view via SSE); bookings by date; services CRUD (name, category,
duration, price, active); profile (hours, weekly off, capacity, contact); reviews;
14-day earnings chart.

**Admin dashboard** — KPIs and 14-day business chart; centre onboarding & verification
pipeline; suspend/reactivate; staff assignment; customer & role management (RBAC);
all bookings; transactions with refunds (policy or full); complaints triage with replies;
business performance review.

**Sync** — one SQLite DB; SSE (`/api/stream`) pushes `booking:update`, `notification`,
`centre:update` to every connected surface, plus 5s polling fallbacks, so availability,
payment status and vehicle progress never diverge between the three apps.

## Payments

`server/payments.js` is a provider abstraction:

- **Sandbox (default)** — built-in `washivopay` gateway simulating the real flow:
  order → checkout (UPI/card/netbanking, realistic decline rules) → HMAC-signed verify →
  settle. Failed payments, retries, cancellations and refunds (100% >4h before slot,
  50% within 4h, 0% after) are all handled.
- **Live** — set `RAZORPAY_KEY_ID` + `RAZORPAY_KEY_SECRET`; the server creates real
  Razorpay Orders and verifies signatures with HMAC-SHA256 (same code path).

**Booking safety** — slots are recomputed from operating hours × duration × wash-bay
capacity inside a transaction at booking time; payment settlement re-checks capacity
(before capture), so double-booking is impossible even under races. Unpaid holds expire
after 12 minutes and release the slot.

## Layout

```
server/   db.js (schema) · lib.js (JWT/OTP/SSE) · payments.js · api.js (routes) ·
          index.js (http+static) · seed.js (6 Kalol centres, services, demo accounts) ·
          smoketest.js (40 API assertions) · browsertest.js (36 UI assertions, headless Chrome/CDP)
public/   assets/ (theme.css · common.js · brand PNGs sampled from your logo)
          app/customer/ (index.html · styles.css · app.js · flow.js)
          app/centre/    (staff dashboard)
          app/admin/     (admin dashboard)
```

## Verify

```bash
node server/smoketest.js      # 40/40  API: auth, OTP, slots, capacity, payments, RBAC, refunds, reviews
node server/browsertest.js    # 42/42  customer app journeys in headless Chrome (CDP):
                              #   splash → login/OTP-signup → discovery → compare → book →
                              #   pay (decline + success) → live track → staff advances →
                              #   complete → receipts → vehicles → profile → RBAC → logout → mobile
node server/dashboartest.js   # 21/21  centre + admin dashboards: login, KPIs, every nav section,
                              #   queue stage-advance writing through to the backend, centre
                              #   suspend/reactivate, complaint triage, real full refund +
                              #   customer notice + double-refund rejection, customer identity
                              #   on admin payloads, RBAC, session isolation
node server/styleaudit.js     # 11/11  computed-style audit: brand palette, typography, radii
node server/remindertest.js   # 3/3    1-hour reminders, delay notices, dedupe across sweeps
```

## Brand

Palette sampled directly from the Washivo logo/cover art: sky `#4FC3F0`, brand `#1890F0`,
deep `#00549C`, ink `#0A1626` on light surfaces; gradient `135deg #4FC3F0 → #1890F0 → #00549C`.
Type: Plus Jakarta Sans. Theme lives in `public/assets/theme.css`.

## Scaling beyond Kalol

Cities are a column, not a migration (`centres.city`); discovery already filters/sorts by
geodesic distance from any lat/lng. Point a new city's onboarding at the admin dashboard
and it appears in the same list.


## Mobile reliability (PWA)

- `public/sw.js` — caches the app shell so repeat opens are instant and the app still opens on a weak/dead signal.
- `public/offline.html` — branded reconnecting screen used when the network drops mid-open.
- VPS Caddy serves `/var/www/washivo-fallback/index.html` on 502/503/504, so a PC/tunnel blip shows "Washivo is waking up" with auto-retry instead of a browser error page.
- `server/pwaverify.js` — 16 checks: SW activation, shell cache, offline open, and no horizontal overflow at 320/360/412 px.

Verification: smoketest 40 · styleaudit 11 · browsertest 48 · dashboartest 22 · remindertest 3 · pwaverify 16 = **140 checks**.


## Owner approval (accept / reject bookings)

Each centre decides how bookings arrive, from **Centre profile → "Ask me before accepting each booking"**:

- **Off (default)** — paid bookings are confirmed instantly and drop into the queue.
- **On** — a paid booking becomes `pending_approval`: it appears in the owner's **"Requests waiting for you"** inbox on Today, the customer sees "Request sent" and a waiting banner in tracking.

Actions on a request:

| Action | What happens |
|---|---|
| **Accept** | status → `confirmed`, car joins the queue, customer notified + live screen updates |
| **Decline** (+ reason) | status → `declined`, **full refund** via the payment provider, customer notified with the reason |
| Customer cancels while pending | full refund (no 50% rule — the centre never accepted) |

Rejected/declined bookings release their capacity immediately, so the slot is bookable again.
Endpoints: `POST /api/staff/bookings/:id/accept`, `POST /api/staff/bookings/:id/decline`, `PUT /api/staff/centre {approval_mode}`.
Verified by `server/approvaltest.js` (16 checks: mode switch, pending state, accept, decline+refund, customer notifications, instant mode restored).


## Hosting (24/7, no expiring link)

Production runs **on the VPS itself**, not on the Windows PC:

- `washivo.service` (systemd, `Restart=always`, enabled at boot) → Node app on `127.0.0.1:8794`
- Caddy terminates TLS for `https://washivo.92.60.36.177.sslip.io` and proxies to it (auto-renewing certificate)
- `washivo-health.timer` probes `/api/health` every 2 minutes and restarts the service if it stops answering
- Nightly DB backup at 03:15 → `/var/backups/washivo/washivo-YYYY-MM-DD.db`, 14 days retained
- The old PC reverse tunnel is disabled (`WASHIVO_LOCAL_TUNNEL=1` re-enables it for local testing only)

Deploy/refresh: `scp` the project and re-run `server/deploy_vps.sh` on the VPS.
sslip.io DNS needs no account and never expires — the hostname embeds the server IP.


## Owner signup, photos, slot board, moving bookings

- **`/join`** — a shop owner lists their own centre: OTP-verified mobile, password, centre name/address/area/bays/hours. Creates a `pending` centre with default services; admin verifies before it goes public.
- **Photos** — up to 8 per centre, uploaded from the console (client-side resize to 1400 px JPEG, ≤2.5 MB), stored under `public/uploads/centres/<id>/`; first photo becomes the customer-facing cover, the rest show as a strip on the centre page.
- **Slot board** (`Slots` in the console) — every slot of the day with `booked/capacity`, occupied bays, customer + car per slot, and open/full state. Same capacity rules the customer booking screen uses.
- **Move / postpone** — `Move booking` on any live booking opens a modal with the new date and only the slots that have a free bay; the customer is notified and the queue re-sorts. `POST /api/staff/bookings/:id/reschedule`.
- **Accept / decline** — see the approval section above.

## Ask Washivo (customer assistant)

`POST /api/assistant` · screen at `/assistant` (also in the customer menu).

It answers from **live data** — centres, hours, services, prices, the customer's own bookings, refund rules — in Gujarati, Hindi or English (detected from the message).

Two modes, reported honestly in the response as `mode`:

| Mode | When | What runs |
|---|---|---|
| `data` | no LLM key | deterministic engine over the same live data (always available, no cost) |
| `llm` | `WASHIVO_LLM_URL` + `WASHIVO_LLM_KEY` set | any OpenAI-compatible endpoint (Mistral, NIM, LiteLLM, OpenRouter). Live data is injected as the system prompt so it cannot invent centres or prices |

Example (systemd on the VPS):
```
Environment=WASHIVO_LLM_URL=https://api.mistral.ai/v1/chat/completions
Environment=WASHIVO_LLM_MODEL=mistral-small-latest
Environment=WASHIVO_LLM_KEY=<key>
```


## Real-time sync (owner ↔ customer)

Everything the owner changes appears on the customer's screen without a reload, and vice versa — one SQLite database, SSE (`/api/stream`) for pushes, and each page re-renders on the event it cares about.

| Owner action | Customer sees | Mechanism |
|---|---|---|
| Advance wash stage | progress bar + % + "time left", instantly | `booking:update` → `trackShape.progress` |
| Close / reopen a slot | that slot turns "closed" in the booking grid | `slot_blocks` + `centre:update` |
| Move / postpone a booking | new date/time + notification | `booking:update` + notification |
| Accept / decline a request | status changes, refund notice | `booking:update` + notification |
| Edit details, hours, prices, photos | home cards + centre page refresh | `centre:update` |

| Customer action | Owner sees |
|---|---|
| Books & pays | new card on Today, queue re-sorted |
| Cancels | card leaves the queue, capacity freed |
| Cancels while awaiting approval | request disappears from the inbox |

Progress model: queued 5% → exterior 40% → interior 70% → drying 90% → completed 100%, with `remaining_min` from the stored ETA.

Verified by `server/realtimetest.js` — two live tabs, 11 checks (owner→customer and customer→owner, no reloads).


## SMS OTP (real numbers)

Delivery is configured **in the admin console → SMS & OTP** (stored in `app_settings`), with environment variables as a fallback. No restart needed after saving.

Providers: **fast2sms** (cheapest in India), **msg91**, **twilio**, **textbelt**.

| Field | Provider | Notes |
|---|---|---|
| API key | fast2sms / textbelt | one key |
| authkey + template id (+ sender id) | msg91 | DLT template required by Indian regulation |
| SID + token + from | twilio | international |

Behaviour:
- **Key saved** → `/api/auth/send-otp` sends a real SMS; the app shows "Code sent to +91 98•••••210".
- **Send fails or no key** → the code is shown on the requesting device (sandbox), so sign-in never dead-ends. `ALLOW_ONSCREEN_OTP=0` disables that fallback for production hardening.
- Every attempt is logged in `otp_deliveries` (provider, channel, status, vendor error, masked number) and shown in the admin screen; keys are only ever returned masked.
- `POST /api/admin/sms/test` sends a live test to one number and reports the vendor's own error text.

Verified by `server/smstest.js` — 11 checks (save, mask, failure path, log, sandbox fallback, clear).


## What's new (launch hardening)

**Real OS notifications (Web Push).** VAPID keys are generated once and stored in
`app_settings`; every in-app notification is also pushed to subscribed phones through the
service worker. Endpoints: `GET /api/push/key`, `POST /api/push/subscribe`,
`POST /api/push/unsubscribe`, `POST /api/push/test`, `GET /api/push/stats`.
The app shows a one-time "Turn on notifications" chip; tapping it asks the browser,
subscribes, and fires a test notification.

**Nightly backups with restore.** `node server/backup.js` writes a `VACUUM INTO` snapshot to
`backups/`, runs `PRAGMA integrity_check`, and keeps the newest 30. `--list` shows them,
`--restore <file>` puts one back (after snapshotting the current DB). Windows task
**Washivo Backup** runs it daily at 03:15; admins can also trigger one from the UI
(`POST /api/admin/backup`).

**Launch readiness panel** (`/admin#/launch`, `GET /api/admin/readiness`). Reports, against the
running system: real payments vs sandbox, SMS/WhatsApp OTP configured, push devices, newest
backup age, whether the public host serves this exact build (via the build stamp in
`/api/health`), and launch-day data hygiene. Each row says what to do next.

**Owner self-publish.** A new centre starts `pending` and hidden. The console shows a checklist
(service + price, 2 photos, address, phone, hours); when all are green the owner presses
**Publish my shop** and it appears in the customer app immediately (`POST /api/staff/centre/publish`).

**Shop mode.** Phones open the console on `/centre#/shop` — one card per car with one big button
(Start wash → interior → drying → finish), requests at the top, free slots at the bottom.
Desktops keep the full board.

**Test-data cleanup.** `node server/cleanup-test-data.js [--yes]` removes centres/accounts created
by automated tests while keeping the demo centres and demo logins.

## Verification

18 suites, run with the app live:

```
smoketest 40 · browsertest 48 · pwaverify 28 · dashboartest 21 · styleaudit 11
approvaltest 16 · ownerfeat 12 · roletest 5 · teamtest 12 · smstest 14 · inboxtest 5
realtimetest 12 · persisttest 9 · logintest 5 · shoptest 5 · publishtest 9
e2etest 23 · pushtest 6
```

`e2etest` is the interesting one: it opens the owner console and the customer app in two windows,
never reloads them, and asserts that a booking appears on the owner's screen and that a stage
change comes back to the customer's screen — plus that a full slot refuses the next car.

## Still required before a real launch

| Item | Blocker | Action |
|---|---|---|
| Real payments | Gateway keys absent → sandbox provider | Add key id/secret; `payments.js` switches to live automatically when `RAZORPAY_KEY_ID`/`_SECRET` exist |
| SMS / WhatsApp OTP | No provider configured → code shows on screen | Admin → SMS & OTP, or pair the WhatsApp bridge |
| Always-on hosting | VPS SSH refused → public link runs an older build | Restore the deploy key, then deploy |
| Custom domain | Using `sslip.io` | Buy a domain, point it at the VPS |
| AI assistant | No LLM key → answers come from the database only | Set `WASHIVO_LLM_*` to enable free-form chat |


## Email and the AI assistant

**Email (real SMTP, not a mock).** `server/mail.js` keeps its configuration in `app_settings`, so it is
edited in **Admin → Email** and applied without a restart: host, port, TLS, username, password,
from-name, from-address. Templates ship for `otp`, `welcome`, `booking_confirmed`, `stage_update`,
`owner_new_booking` and `test`. Every send is written to `mail_log` and streamed to the admin screen
over SSE, so the delivery list updates live. Three states are reported honestly: `sent` (SMTP accepted
it), `captured` (no SMTP configured — the message is built and logged but not delivered), `failed`
(with the server's error, after three retries).

OTP by email works on the same screen: the login form takes an optional email address, the code goes
there as well as to SMS, the address is saved to the account, and an in-app notification plus a phone
push tells the customer where the code went — never containing the code itself.

**AI assistant (live model, grounded).** The assistant reads `llm_url` / `llm_key` / `llm_model` from
`app_settings` first, then the environment. A local Ollama model is used on this machine
(`qwen2.5:3b` at `127.0.0.1:11434`), so answers are conversational without a paid key. Safety rails:

- live data (centres, prices, hours, the customer's own bookings) is injected as the system prompt;
- a 15 s timeout, falling back to the deterministic data engine rather than hanging;
- any `₹` price the model quotes must exist in the catalogue, otherwise the answer is discarded;
- Gujarati and Hindi route to the deterministic engine, which is accurate in those languages, while
  the model handles English;
- the booking code is appended deterministically when the answer is about the customer's wash;
- the model is kept warm (a 1-token ping every 4 minutes) so the first question is not a cold start.

Verified timings after warm-up: 2–5 s for English answers, instant for Gujarati.


## Direct UPI payments (no gateway, no fee)

`Admin → Payments & QR` switches the platform between three modes:

| Mode | How money moves | Verification |
|---|---|---|
| `upi` | customer pays the **shop's own UPI ID** through a permanent QR | the shop confirms the UTR |
| `razorpay` | gateway checkout | automatic (needs keys) |
| `sandbox` | simulated | for testing only |

**The QR is permanent.** `/api/pay/qr.png` renders one PNG per UPI ID, stores it in
`public/uploads/payqr/` and serves it with a one-year immutable cache header, so the same image can
be printed, framed at the counter, or embedded in any page and keeps working. `/pay-poster.html` is a
print-ready A4/A5 poster with the QR, the UPI ID and three steps.

**Checkout** (`renderUpiPay` in `flow.js`) shows the amount, the payee, the permanent QR, copyable UPI
ID, GPay/PhonePe/any-UPI intent links with the amount prefilled, and a 12-digit UTR field. UPI links
are built with a literal `@` in `pa` (some apps reject `%40`).

**Owner side.** `/api/staff/payments/pending` lists every payment awaiting a match; the console shows
a "Payments to verify" block at the top of Shop mode with **Money received** / **Not received**.
Confirming settles the booking, notifies the customer and emails the confirmation. Rejecting cancels
the booking and tells the customer why.

**Guards:** a malformed UPI ID is refused, the sandbox charge endpoint is disabled while UPI mode is
on, a reference must be 12 digits, the same UTR cannot be reused, and a payment already awaiting
confirmation cannot be submitted twice.
