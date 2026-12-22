# Rozakos Fitness — API Reference

Production base URL: `https://fitness-api.rozakos.eu`. Interactive OpenAPI docs live at
`https://fitness-api.rozakos.eu/docs`. For local development, use
`http://<host>:8000` (or `http://localhost:8000`).

Two authentication schemes:

| Scheme | Header | Who |
|---|---|---|
| JWT bearer | `Authorization: Bearer <token>` | The mobile app / humans |
| API key | `X-API-Key: rzk_...` | Embedded devices |

All weights are **kilograms** everywhere in the API; the app converts to lb at the UI only.
Warm-up sets (`is_warmup: true`) are excluded from every stats endpoint.


All datetimes are UTC and say so (`2026-12-22T08:00:00Z`). Plain dates (bodyweight) are the calendar day on the phone.

## Auth

| Method & path | Body | Returns |
|---|---|---|
| `POST /auth/register` | `{email, password (≥8), display_name}` | `201` registration result. With confirmation enabled, `access_token` is `null` and `email_verification_required` is `true`; otherwise it contains a login token. `409` if email taken. |
| `POST /auth/login` | `{email, password}` | `{access_token, token_type, user}` — `401` on bad credentials; `403` until a required email confirmation is complete |
| `GET /auth/me` | — | current user |
| `GET /auth/verify-email?token=...` | Link from confirmation email | Confirms the address and shows a browser result page |
| `POST /auth/resend-verification` | `{email}` | Always `202`; does not disclose whether the address is registered |
| `POST /auth/forgot-password` | `{email}` | Always `202`; sends a one-hour reset link when the account exists |
| `POST /auth/reset-password` | `{token, password (≥8)}` | Replaces the password; a successful reset invalidates the link |
| `DELETE /auth/account` | — | `204`; permanently deletes the account and all owned data |

Tokens expire after 7 days by default (`ROZAKOS_ACCESS_TOKEN_EXPIRE_MINUTES`).
Registration is limited to 10 attempts per client IP per hour. Login is limited to 30
attempts per client IP per minute and 10 failed attempts per account per 15 minutes; `429`
includes `Retry-After`. The limiter is in-process and assumes the documented single-worker
SQLite deployment. When running behind a local reverse proxy or tunnel, configure Uvicorn's
trusted proxy IPs so `request.client` contains the original client address.

`GET /privacy`, `GET /account-deletion`, and `GET /reset-password` are public HTML
resources for the Play listing and account lifecycle. Password-reset tokens stay in the
URL fragment until the page submits them in a POST body, so proxies do not receive them in
the initial URL.

`GET /account-deletion` authenticates
the user and invokes the same deletion endpoint. Account deletion removes the user row,
password hash, workouts and sets, routines, bodyweight entries, custom exercises, built-in
exercise preferences, and device API keys. No server-side account data is retained.

## Exercises

| Method & path | Notes |
|---|---|
| `GET /exercises?search=&muscle_group=` | Built-ins (~250 seeded) + your custom exercises |
| `POST /exercises` | `{name, muscle_group, equipment, rest_seconds_default, video_url?, setup?}` → custom, visible only to you |
| `GET /exercises/{id}` | |
| `PATCH /exercises/{id}` | `{video_url?, setup?}` — blank/`null` clears either; omitting a key leaves it untouched |
| `GET /exercises/{id}/history?limit=10` | Newest-first entries `{workout_id, date, sets[], position, total_exercises}` from **finished** workouts — powers the "last time" ghost values |

Every `ExerciseOut` (including the copies nested in routine, workout and PR payloads)
carries `video_url`: a full `http(s)` URL, usually YouTube, that the app opens with the
OS handler. A bare `youtube.com/...` is rejected with `422` because the phone cannot open
it. Links on built-in exercises are stored per user, so accounts never see or overwrite
one another's preferences. Custom exercises remain per-owner.

Every `ExerciseOut` also carries `setup`: the machine adjustments to dial in before the
first set, as an ordered list of `{label, value}` rows — e.g.
`[{"label": "Seat height", "value": "4"}, {"label": "Back pad", "value": "2"}]`. Both
fields are trimmed, must be non-empty after trimming, and cap at 40 characters; at most
**12 rows** per exercise. `value` is a string rather than a number because gyms label these
inconsistently ("4", "wide", "3rd hole"). `setup` is **always an array, never `null`** on
the way out — exercises predating the column read as `[]`. `PATCH` **replaces the whole
list**; there is no per-row endpoint, and `[]` or `null` clears it. Built-in setup rows are
stored per user, like `video_url`.

`position` / `total_exercises` on a history entry record **where the lift actually fell in
that day's session** (`position: 1` opened the workout). This is derived from when each
exercise's first set was logged, *not* from `WorkoutExercise.order` — that is the session
list the user reorders freely, and reordering cards must not rewrite history. Exercises
with no logged sets are excluded from both numbers.

## Routines (templates)

| Method & path | Notes |
|---|---|
| `GET /routines` / `POST /routines` | |
| `GET/PUT/DELETE /routines/{id}` | `PUT` replaces the whole exercise list |

Routine exercise shape: `{exercise_id, order, superset_group, target_sets, target_reps_min, target_reps_max}`.
Exercises sharing a `superset_group` number form a superset.

## Workouts

Only **one active workout** (`finished_at == null`) per user — starting a second returns `409`.

| Method & path | Notes |
|---|---|
| `POST /workouts` | `{routine_id?}` — copies the routine's exercises **including rep-range targets** onto the session |
| `GET /workouts?limit=&offset=` | Finished workouts, newest first. Each carries `routine_name`, `exercise_count`, `set_count` and `volume_kg` (warm-ups excluded) for history cards |
| `GET /workouts/active` | Full active workout or `null` |
| `GET /workouts/{id}` | |
| `PATCH /workouts/{id}` | `{notes}` — explicit `null` clears, omitting the key leaves untouched |
| `POST /workouts/{id}/finish` | Drops exercises with zero logged sets; `409` if already finished |
| `DELETE /workouts/{id}` | |
| `POST /workouts/{id}/exercises` | `{exercise_id, superset_group?}` |
| `PATCH /workouts/{id}/exercises/{we_id}` | `{exercise_id?}` (swap movement), `{order?}`, `{superset_group?}` |
| `DELETE /workouts/{id}/exercises/{we_id}` | |
| `POST .../{we_id}/sets` | `{reps, weight_kg, rpe?, is_warmup?}` — `set_number` auto-increments; broadcast to the live channel |
| `PATCH .../sets/{set_id}` | Partial update |
| `DELETE .../sets/{set_id}` | |

The API stores intensity as **RPE (1–10)** only. The app's RIR mode converts at the
UI boundary (`RIR = 10 − RPE`). `rpe` stays optional and nullable on the wire; the phone
app applies its own rule on top — a **working** set logged with the intensity box left
empty is sent as `rpe: 10` (RIR 0, taken to failure), while a blank **warm-up** is sent as
`null`. A device client logging via `POST /device/sets` does not do this, so its sets stay
`null` unless it sends a value.

`weight_kg` is always the **total load moved**, so volume (`reps × weight_kg`), PRs and
est-1RM stay comparable across exercises. For exercises with `equipment == "bodyweight"`
the phone app computes that total itself — the user types *added* load (a dip belt, or a
negative value for band/machine assistance) and the app sends
`latest tracked bodyweight + added`, floored at 0. The server does not apply this rule, so
**a device client logging a bodyweight exercise should send the same total**; sending the
bare added weight (or 0) makes those sets vanish from volume and PR stats.

## Stats & bodyweight

| Method & path | Returns |
|---|---|
| `GET /stats/prs` | Per exercise: best weight at each rep count (capped at 12) with the date it was set |
| `GET /stats/volume?weeks=12&tz=Europe/Athens` | Per Monday-based week: `total_volume_kg` (Σ reps × weight) + `by_muscle_group`. `tz` is an IANA zone (default `UTC`) and decides which week a workout near midnight falls in; an unknown zone is 400 |
| `GET /stats/exercise/{id}` | Per finished workout: `best_est_1rm` (Epley: `w × (1 + reps/30)`), `top_weight_kg`, `total_volume_kg` |
| `GET /bodyweight?limit=90` | Newest first |
| `POST /bodyweight` | `{date, weight_kg}` — one entry per day, same-day upserts |
| `DELETE /bodyweight/{id}` | |

## Devices

| Method & path | Auth | Notes |
|---|---|---|
| `GET /devices` | JWT | Key hashes only — never the plaintext |
| `POST /devices` | JWT | `{name}` → the `rzk_...` key is in the response **once**; store it on the device |
| `DELETE /devices/{id}` | JWT | Revokes immediately |
| `GET /device/active-workout` | API key | `{active, workout_id}` — poll this to discover a session |
| `POST /device/sets` | API key | `{exercise_id, reps, weight_kg?, rpe?, is_warmup?}` → logs into the active workout (`409` if none), auto-adding the exercise to the session if needed. `source` is set to `"device"` |

Keys are SHA-256 hashed at rest; `last_used_at` updates on every authenticated call.

## Local data import

| Method & path | Auth | Notes |
|---|---|---|
| `POST /sync/import-local` | JWT | Atomically merges one local database revision into the account |

The request contains an `import_id` plus custom exercises, exercise preferences, routines,
workouts (including sets), and bodyweight entries. The phone persists the `import_id` before
sending. Repeating the same request for the same account returns `already_imported: true` and
the original counts without inserting anything again.

Local IDs are request-scoped and are translated to server IDs while preserving references from
routines and workouts. Existing cloud exercise preferences and same-day bodyweight entries win
conflicts. Finished-workout placeholders with no sets are dropped, matching the normal workout
finish endpoint. Importing an active local workout returns `409` when the account already has an
active workout; the entire import remains unapplied.

The response reports counts for `custom_exercises`, `exercise_preferences`, `routines`,
`workouts`, `sets`, and `bodyweight`. The original local-only database is not modified or deleted.

## WebSocket: live workout channel

```
wss://fitness-api.rozakos.eu/ws/workout/{workout_id}?token=<JWT>        # production phone
wss://fitness-api.rozakos.eu/ws/workout/{workout_id}?api_key=<rzk_...>  # production device
ws://<host>:8000/ws/workout/{workout_id}?token=<JWT>                    # local phone
ws://<host>:8000/ws/workout/{workout_id}?api_key=<rzk_...>              # local device
```

One room per workout; everyone in the room receives every broadcast. Bad credentials or a
workout that isn't yours **fail the handshake with HTTP 403**.

Messages a **device** may send:

| Message | Effect |
|---|---|
| `{"type": "rep", "exercise_id": 1, "count": 3}` | Broadcast as-is (transient — nothing persisted); the app shows a live rep badge |
| `{"type": "set_complete", "exercise_id": 1, "reps": 8, "weight_kg": 60, "rpe": 8, "is_warmup": false}` | Persisted like `POST /device/sets`, then broadcast as `set_logged` |
| `{"type": "ping"}` | Answered with `{"type": "pong"}` (any client) |

Messages the server broadcasts:

| Message | When |
|---|---|
| `{"type": "rep", "exercise_id", "count"}` | Device rep event |
| `{"type": "set_logged", "workout_exercise_id", "exercise_id", "set": {…}}` | Any set persisted — manual (REST) or device (REST/WS) |
| `{"type": "error", "detail"}` | Sent only to a device whose `set_complete` failed (e.g. workout finished meanwhile) |
