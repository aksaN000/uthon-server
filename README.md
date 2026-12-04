# Uthon API

REST API for [Uthon](https://github.com/aksaN000/uthon-client), a community service events platform for Bangladesh. It handles events, sign-ups, waitlists, QR check-in, certificates, impact reports and coverage data.

**Live site:** https://uthon-client.vercel.app

**Live API:** https://uthon-server.vercel.app

## Tech stack

- Express 5 with TypeScript
- MongoDB native driver (geospatial `2dsphere` index, aggregation pipelines)
- jose for JWT verification and signed check-in codes
- zod for request validation

## Authentication

Users log in on the Next.js client with BetterAuth. The client gets a short-lived JWT and sends it as `Authorization: Bearer <token>`. This API verifies the token against the client's public keys at `/api/auth/jwks` and reads the user's id, name and email from it. The request body is never trusted for identity, so users can only change their own events.

## Endpoints

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/events` | public | Upcoming events with `search`, `type`, `division`, `district`, `sort` |
| GET | `/events/upcoming?limit=6` | public | Nearest upcoming events, uses `.limit()` |
| GET | `/events/past` | public | Ended events with `search`, `type`, `division`, `sort`, plus an impact summary |
| GET | `/events/:id` | public | Event details (meeting point hidden) |
| GET | `/events/:id/me` | JWT | Your status, waitlist position and meeting point |
| GET | `/events/mine` | JWT | Events you organise |
| POST | `/events` | JWT | Create an event (future date only) |
| PATCH | `/events/:id` | JWT, owner | Update an event |
| DELETE | `/events/:id` | JWT, owner | Delete an event and its sign-ups |
| POST | `/events/:id/join` | JWT | Join, or join the waitlist when full, with a travel plan |
| DELETE | `/events/:id/join` | JWT | Leave; the next person on the waitlist is promoted |
| POST | `/events/:id/confirm` | JWT | Confirm you are still coming (from 48 hours before) |
| GET | `/joined` | JWT | Events you joined, sorted by date |
| GET | `/events/:id/check-in-token` | JWT, owner | Signed QR code token, valid for 60 seconds |
| POST | `/events/:id/check-in` | JWT | Check in with a scanned token |
| GET | `/events/:id/attendees` | JWT, owner | Attendee list and no-show rate |
| PATCH | `/events/:id/attendees/:participantId` | JWT, owner | Mark present or absent |
| PUT | `/events/:id/report` | JWT, owner | Publish the impact report |
| GET | `/events/nearby` | public | Similar events within 5 km and 7 days (custom types matched by name), plus uncovered districts |
| GET | `/coverage` | public | Upcoming events per district |
| GET | `/organizers/:id` | public | Organiser profile and track record |
| GET | `/me/impact` | JWT | Your verified hours, badges and certificates |
| GET | `/certificates/:code` | public | Verify a certificate |
| GET | `/stats` | public | Totals for the home page |
| POST | `/newsletter` | public | Join the mailing list with an optional district (duplicates are recognised) |

Errors return `{ "message": "..." }` with a matching status code (400, 401, 403, 404, 409).

## How some of it works

- **No overbooking.** Taking a seat is a single atomic update that only succeeds while `going < capacity`, so two people can never take the last spot.
- **No background jobs.** Unconfirmed spots are released, and the waitlist promoted, the next time anyone reads or changes the event.
- **Check-in codes** are HS256 tokens that expire after 60 seconds, so a screenshot of an old code does not work later.

## Running locally

```bash
npm install
cp .env.example .env
npm run dev
```

Environment variables:

| Name | Purpose |
|---|---|
| `MONGODB_URI` | MongoDB connection string |
| `DB_NAME` | Database name, default `uthon` |
| `CLIENT_URL` | Client URL, used for CORS and JWT verification |
| `CHECKIN_SECRET` | Secret for signing QR check-in codes |
| `CRON_SECRET` | Secret that Vercel Cron sends to refresh the sample events |

## Sample events

`npm run seed` adds sample events across Bangladesh (run the client's `npm run demo-users` first so the demo accounts exist). Every sample event is stored with `seed: true`, so a refresh never touches events created by real users. Sign-ups on sample events, including real users' check-ins and certificates, are removed with them.

In production, a Vercel cron job (`vercel.json`) calls `GET /cron/refresh-demo` every day at 3:00 am Bangladesh time with `Authorization: Bearer <CRON_SECRET>`. The refresh takes a lock so two runs cannot overlap, inserts a fresh set relative to that day and only then deletes the old sample events and their sign-ups, so the site always has upcoming events, past events with impact reports, and a live demo event.

The live demo event (the Tejgaon community kitchen, stored with `liveDemo: true`) is always in progress. A small middleware checks it at most once a minute; when a three-hour session ends, it atomically moves the event to a new session starting now, clears check-ins, certificates and the report, and makes sure the demo volunteer has a spot. This keeps QR check-in and impact reports demoable at any time without a frequent cron job.
