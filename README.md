# Dhaka Tesla Pool

A ride-pooling MVP. Passengers request a ride in Dhaka, share a three-seat "Tesla" with strangers heading the same way, and each person pays their own, fairly discounted fare. The driver sees exactly who is in the car and moves the trip through its stages.

- **Live app:** dhaka-tesla-pool-lac.vercel.app
- **Demo video (6 minutes):** 
- **API health check:** https://dhaka-tesla-pool-il8y.onrender.com/api/health
- **Version:** v1.0.0 (branch `release/v1.0.0`)

> The API runs on a free tier and sleeps when idle, so the first request after a quiet period can take about 25 seconds. Open the health link once to wake it up.

## Demo credentials

Password for every account: `Passw0rd!23` (the login page also has one-click demo buttons).

| Who | Role | Email |
| --- | --- | --- |
| Jashim | Driver, owns **Bullet** (3 seats) | `jashim@example.com` |
| Nusrat | Passenger | `nusrat@example.com` |
| Rafiq | Passenger | `rafiq@example.com` |
| Shirin | Passenger | `shirin@example.com` |

**The story to try:** Nusrat books Banani to Mohakhali. Rafiq books Banani to Gulshan 1. Jashim accepts, both ride in Bullet at pooled fares (Nusrat 90 taka, Rafiq 60 taka instead of 120 and 80), and Shirin tries to take the last seat.

## What it does

**Passenger:** sign up or log in, see a fare estimate (alone and pooled), request a ride, watch the status update live, see their own fare breakdown, cancel before the trip starts, read a timeline of what happened, and see past rides.

**Driver:** register a Tesla, go online or offline, see waiting requests, accept a request (opens a pool) or add another passenger to an open pool, see passengers, seats and fares, and mark arrived, started and completed. Drivers can cancel a pool before the trip starts and can see their history.

**Privacy rule:** a passenger only ever receives their own booking and fare. The API never sends another passenger's name or fare to a passenger.

## Technology choices

| Area | Picked | Realistic alternatives | Why it fits a ride-pooling MVP | What would make me switch |
| --- | --- | --- | --- | --- |
| Database | MongoDB (Atlas free tier) | PostgreSQL, MySQL | A Tesla's free seats is one number, and a single conditional update changes it atomically, so two people can't take the last seat. Each ride is one document. | Heavy reporting or joins, or when strict relational constraints become the main risk. |
| ORM | Mongoose | Prisma, native driver | Schemas and validation, plus partial unique indexes that enforce business rules in the database. | Moving to PostgreSQL. |
| Backend | Node.js + Express | NestJS, Fastify | A small API that is quick to read and explain. Business rules live in `services/`, not in controllers. | A much larger codebase that needs enforced module structure. |
| Frontend | React + Vite + React Router | Next.js | The brief allows plain React with a router. No server rendering is needed for a logged-in app, and Vite is light to run. | SEO or server rendering needs. |
| Styling | Plain CSS | Tailwind, component library | Small UI, no build-time dependencies. | A larger design system. |
| Auth | JWT (Bearer token) + role guard | Server sessions, httpOnly cookies | Stateless, simple for two roles. The role is re-read from the database on every request. | Instant token revocation, or higher security needs (see limitations). |
| Tests | Jest + Supertest | Vitest, Mocha | Standard for Express. Tests call the real API against a real (separate) database. | None expected. |
| Live updates | Polling every 4 seconds | WebSockets, Server-Sent Events | Simplest thing that works on free hosting. | Real-time at scale (see `docs/SCALING.md`). |
| Hosting | Vercel (frontend), Render free (API), Atlas free (DB) | Railway, Fly.io | All free tier, as the brief requires. | Cold starts become a problem. |

## Architecture

```mermaid
flowchart LR
  B[Browser] --> R[React + Vite SPA]
  R -->|REST / JSON + JWT| A[Express API]
  A --> M[(MongoDB)]
  subgraph API internals
    A --> MW[Auth + validation middleware]
    MW --> C[Controllers]
    C --> S[Services: pooling, fare, pool lifecycle]
    S --> MO[Mongoose models]
  end
  MO --> M
```

In production, Vercel serves the React app and forwards `/api/*` to the Render API, so the browser only talks to one address. Locally, the Vite dev server does the same.

More detail, including the full ERD, state machine and design decisions, is in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Database design (ERD)

```mermaid
erDiagram
  USER ||--o| TESLA : owns
  USER ||--o{ BOOKING : requests
  TESLA ||--o{ POOL : runs
  POOL ||--o{ BOOKING : contains
  BOOKING ||--o{ RIDE_EVENT : logs
  POOL ||--o{ RIDE_EVENT : logs

  USER {
    string name
    string email "unique"
    string role "PASSENGER or DRIVER"
    int walletPaisa
  }
  TESLA {
    ObjectId driverId "unique"
    string name
    string plateNo "unique"
    int capacity
    bool isOnline
  }
  POOL {
    ObjectId teslaId
    string pickupZone
    string corridor
    int seatCapacity
    int seatsAvailable
    string status
  }
  BOOKING {
    ObjectId passengerId
    ObjectId poolId "null until matched"
    string pickupZone
    string destinationZone
    int seats
    int distanceKm
    int totalFarePaisa
    string status
  }
  RIDE_EVENT {
    ObjectId bookingId
    string fromStatus
    string toStatus
    ObjectId actorId
    date at
  }
```

**Rules the database itself enforces**
- One active booking per passenger (partial unique index).
- One active pool per Tesla (partial unique index).
- One Tesla per driver, unique plate numbers, unique emails.
- Free seats can never go below 0 or above the Tesla's capacity.

## How pooling works

**Matching rule.** A request joins an existing pool only if all of these are true:
1. Same pickup zone as the pool.
2. The destination is in the same corridor as the pool (NORTH_EAST: Banani, Mohakhali, Gulshan 1, Bashundhara, Uttara. CENTRAL_WEST: Farmgate, Dhanmondi, Mirpur).
3. The driver has not arrived yet.
4. Enough seats are free.

A new request joins a matching pool automatically. Otherwise it waits, and a driver can accept it.

**Ride lifecycle.**

```mermaid
stateDiagram-v2
  [*] --> REQUESTED
  REQUESTED --> MATCHED: driver accepts or request joins a pool
  MATCHED --> DRIVER_ARRIVED: driver arrives
  DRIVER_ARRIVED --> STARTED: driver starts the trip
  STARTED --> COMPLETED: driver completes the trip
  REQUESTED --> CANCELLED: passenger cancels
  MATCHED --> CANCELLED: passenger cancels
  DRIVER_ARRIVED --> CANCELLED: passenger cancels
```

The driver moves the pool, and every passenger's booking follows. The allowed moves are in one table (`server/src/constants/transitions.js`). Anything else is rejected with HTTP 409. A passenger can cancel any time before the trip starts. If the driver cancels a pool before the trip starts, the passengers go back to waiting at their solo fare.

**Fares.** Money is stored as **integer paisa** (100 paisa = 1 taka), never decimals, so totals add up exactly and there are no floating-point surprises.

```
perSeat  = 6000 + 2000 x distanceKm        (60 taka base + 20 taka per km)
subtotal = perSeat x seats
discount = floor(subtotal x 25 / 100)      (only when 2 or more passengers share)
total    = subtotal - discount
```

Test it by hand with the story: Nusrat rides 3 km (Banani to Mohakhali). Subtotal 6000 + 3 x 2000 = 12000. Pooled discount 3000. She pays **9000 paisa (90 taka)**. Rafiq rides 1 km (Banani to Gulshan 1). Subtotal 8000, discount 2000, he pays **6000 paisa (60 taka)**. Alone, they would pay 120 and 80. If one of them cancels before the trip starts, the other goes back to the solo fare. Fares are final when the trip starts.

Payment is Cash or a simulated **TeslaPay** wallet (everyone starts with 1000 taka). The wallet is charged when the trip completes. If the balance is too low, the fare is collected as cash instead.

## The last-seat problem (concurrency)

Bullet has 1 seat left. Nusrat and Shirin both ask at nearly the same moment, and both could see "1 seat free".

**How the MVP handles it.** Claiming seats is one atomic MongoDB operation:

```js
Pool.findOneAndUpdate(
  { _id: poolId, status: 'ACCEPTED', seatsAvailable: { $gte: seats } },
  { $inc: { seatsAvailable: -seats } }
)
```

MongoDB applies a single-document update one at a time, and the condition is checked as part of that update. So exactly one request gets the seat and the other gets `null` and keeps waiting. The two-step process (claim the seat, then mark the booking as matched) has a compensation step: if the booking was cancelled in between, the seat is released again. Releases are capped at the Tesla's capacity. Database indexes back this up (one active booking per passenger, one active pool per Tesla).

**Proof.** `server/tests/pooling.test.js` has a test where Nusrat and Shirin request the last seat together (exactly one is matched) and a test where 10 claims for 3 seats arrive at once (exactly 3 succeed).

**At larger scale** I would add idempotency keys on booking requests, partition matching by city zone, and move from compensation steps to transactions or an event-driven flow. Details are in [`docs/SCALING.md`](docs/SCALING.md).

## API overview

All routes are under `/api`. Everything except health, zones, register and login needs `Authorization: Bearer <token>`.

| Method and path | Who | What it does |
| --- | --- | --- |
| `GET /health` | anyone | Server and database status |
| `GET /zones` | anyone | Zones and corridors |
| `POST /auth/register`, `POST /auth/login`, `GET /auth/me` | anyone / logged in | Sign up, log in, current user |
| `POST /bookings/estimate` | passenger | Solo and pooled fare for a trip |
| `POST /bookings` | passenger | Request a ride (auto-joins a matching pool) |
| `GET /bookings`, `GET /bookings/:id` | passenger | Own rides only |
| `POST /bookings/:id/cancel` | passenger | Cancel before the trip starts |
| `GET /bookings/:id/events` | passenger | Timeline of what happened |
| `POST /driver/tesla`, `GET /driver/tesla` | driver | Register or view own Tesla (with current pool) |
| `POST /driver/online`, `POST /driver/offline` | driver | Availability |
| `GET /driver/requests` | driver | Waiting requests that fit |
| `POST /driver/bookings/:id/accept` | driver | Open a pool or add a passenger |
| `GET /driver/pool` | driver | Current pool with passengers and seats |
| `POST /driver/pool/arrive`, `/start`, `/complete`, `/cancel` | driver | Move the trip through its stages |
| `GET /driver/history` | driver | Finished and cancelled pools |

## Run it locally

### Steps

Needs Node.js 20 or newer and a MongoDB database (a free Atlas cluster works).

```bash
# 1. API
cd server
cp .env.example .env          # fill in MONGODB_URI, JWT_SECRET, MONGODB_TEST_URI
npm install
npm run seed                  # creates the story cast; safe to run again
npm run dev                   # http://localhost:5000

# 2. Web app (second terminal)
cd client
npm install
npm run dev                   # http://localhost:5173 (forwards /api to port 5000)
```

### Migrations and seed data

MongoDB has no SQL-style migrations. Structure is defined by the Mongoose schemas, and the indexes (including the partial unique indexes that protect the business rules) are created automatically when the API starts. `npm run seed` resets the story cast and removes any leftover rides, pools and events.

### Environment variables

See [`server/.env.example`](server/.env.example). No secrets are committed.

## Tests

```bash
cd server
npm test
```

The tests call the real API against a **separate test database** (`MONGODB_TEST_URI`, whose name must end in `_test`, otherwise the tests refuse to run). They cover:

- Bullet's capacity can never be exceeded, including two concurrent requests for the last seat and 10 simultaneous seat claims.
- Invalid state transitions are rejected (start before arriving, complete before starting, arrive twice, cancel after the trip started).
- Nusrat's and Rafiq's pooled fares (9000 and 6000 paisa), recalculation when someone cancels, and fares frozen at trip start.
- Users cannot read or change another user's ride, and passengers cannot use driver endpoints.
- Cancellation rules, seat release, and the pool closing when its last passenger leaves.
- TeslaPay charging and the cash fallback, the event timeline, and the seed script itself.

The full suite takes a few minutes because every test talks to Atlas over the internet.

## Deployment

| Part | Where | Notes |
| --- | --- | --- |
| Frontend | Vercel (free) | `client/vercel.json` forwards `/api/*` to the API and handles page refreshes |
| API | Render (free, Singapore) | Health check path `/api/health` |
| Database | MongoDB Atlas (free) | Separate production database `dhaka_tesla_pool_prod`; network access limited to Render's outbound ranges |

The live app deploys from the `release/v1.0.0` branch.

## Git workflow

- Long-lived branches: `master`, `pre-release`, `release/v1.0.0` (tagged `v1.0.0`).
- One feature branch per logical change: `feature/project-setup`, `feature/passenger-auth`, `feature/seed-data`, `feature/ride-requests`, `feature/tesla-pooling`, `feature/driver-flow`, `feature/passenger-ui`, `feature/driver-ui`, `feature/seed-cleanup`, `chore/deployment`.
- Flow: feature branch, merged into `master` when it works, then `pre-release` for docs and deployment checks, then `release/v1.0.0`.
- Commit messages: `<type>(<scope>): <description>` (feat, fix, refactor, test, docs, chore, build).

## Key decisions and trade-offs

- **Atomic update instead of transactions** for seats. Simple and fast, but the two-step "claim seat, then match booking" flow needs a compensation step. A transaction or event-driven flow is the upgrade path.
- **Zones and a fixed distance table instead of a maps API.** Free, offline and testable by hand, but not real geography.
- **Auto-matching on request, plus driver accept.** Passengers get matched immediately when a pool fits, and drivers can still pull waiting requests in.
- **Fares freeze at trip start.** Until then they change as people join or leave. The final calculation runs after passengers can no longer cancel, so the frozen fare is always correct.
- **Polling instead of sockets.** Simple and reliable on free hosting, and wasteful at large scale.

## Known limitations

- Updates arrive by polling (up to 4 seconds late).
- Distances and zones are assumed demo values, not real routes.
- TeslaPay is simulated. There is no top-up, and no real payments.
- The login token is kept in `localStorage`. An httpOnly cookie would resist XSS better.
- No rate limiting, password reset or email verification.
- Multi-step updates use compensation rather than database transactions.
- Free hosting means a cold start of about 25 seconds.
- One Tesla per driver, and a passenger can have one active ride at a time.
- **No Docker setup is included.** My laptop could not run Docker, so I focused on a working free-tier deployment (Vercel, Render, Atlas) and clear local setup steps instead. A Dockerfile per service plus a `docker-compose.yml` (MongoDB, API, web) is the next step for a reproducible deployment.

## Next improvements

- Docker setup (`docker compose up`) with health checks and a CI smoke test.
- WebSockets or Server-Sent Events for live status.
- Real map distances and a geospatial index for matching.
- Idempotency keys, rate limiting, and httpOnly cookie auth.
- Ratings and driver earnings.
- Transactions (or an outbox/event flow) around matching.
- Metrics, tracing and alerting.

## If Oi Tesla goes viral (scaling to 1M passengers and 100k drivers)

Short version: keep the stateless API behind a load balancer, partition data and matching by city zone, use geospatial indexes, replace polling with real-time push, put ride events on a queue, and add rate limiting, idempotency and observability, only where measurements show the need. The full reasoning, with a diagram, is in [`docs/SCALING.md`](docs/SCALING.md).

## AI usage

**Tools:** Claude (Anthropic), used as a pair programmer through chat.

**What I used it for:** reading the brief and listing its requirements, discussing the design (architecture, ERD, fare model, state machine), generating code and tests one phase at a time, explaining errors (an Atlas TLS error, Jest timeouts, a missing import), and drafting documentation. I ran every command and every test myself, read the diffs, and made the product decisions: the MERN stack, the zone distances, the corridors, the fare numbers, and the scope cuts.

**One suggestion I accepted:** claiming the last seat with a single atomic conditional update (`findOneAndUpdate` with `seatsAvailable: { $gte: n }` and `$inc`) rather than multi-document transactions. I understood why it works (MongoDB applies a single-document update one at a time and checks the condition inside it), and I wanted it proven, so there is a test with 10 parallel claims for 3 seats where exactly 3 succeed.

**One suggestion I changed:** the first design proposed Next.js, NestJS and PostgreSQL. I changed it to the MERN stack because that is what I can explain and debug fastest, and because MongoDB's atomic single-document update fits the seat-claim problem.

**One AI mistake I caught:** the first version of the seed script only removed the demo users, not their rides, so old test requests showed up on the driver's screen as ghost requests, and an old open pool could even have matched new passengers. I noticed it in the browser, we traced the cause, and the fix (`removeOrphans` in the seed) has its own tests.

I can explain every part of this code and the reasoning behind it.
