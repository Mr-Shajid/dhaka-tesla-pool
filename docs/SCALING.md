# If Oi Tesla Goes Viral: scaling to 1M passengers and 100k drivers

The MVP is a small, modular monolith on purpose. This document is about *how it would grow*, and, just as important, *when*: each change below is tied to a problem I would expect to measure first. None of it is built, because nothing in the MVP needs it yet.

## Back-of-envelope numbers (assumptions, not measurements)

- 1M registered passengers, 100k drivers. Assume 10% of passengers are active at a peak hour: about 100k people looking at a ride screen.
- With **polling every 4 seconds**, 100k active screens produce about **25,000 requests per second** just to ask "has anything changed?". That alone justifies real-time push.
- Assume about 500 new ride requests per second at the busiest moment. Writes are modest. Reads and matching are the pressure.

## What changes, and why

| Concern | MVP today | At scale | Why and when |
| --- | --- | --- | --- |
| **Load balancing and horizontal scaling** | One Express instance on Render | Many identical API instances behind a load balancer, autoscaled on CPU and latency | The API is already stateless (JWT, no server sessions), so adding instances is easy. Do it when one instance's CPU or p95 latency saturates. |
| **Database indexing** | Indexes on the hot paths: bookings by passenger, bookings by status and pickup zone, pools by status | Review slow-query logs, add compound indexes for matching queries, and drop unused ones | Index first, scale hardware second. This is the cheapest win. |
| **Read replicas** | Single database | Replica set. Ride history and driver history read from secondaries. Writes (seat claims) stay on the primary | History and dashboards are read-heavy and tolerate a few seconds of delay. Seat claims must read the primary. |
| **Sharding** | None | Shard rides and pools by a city-zone cell key | Matching is local (same pickup area), so a zone-based key keeps a match inside one shard. |
| **Caching** | None | Cache zone and distance data and other hot, rarely changing reads (in-memory, then a shared cache). **Never** cache seat counts | Zone data barely changes. Seat counts must be exact, so they are never served from a cache. |
| **Geospatial search** | Fixed zones and a distance table | Real coordinates with a `2dsphere` index, or hex/geohash cells (for example H3) to find nearby pools and drivers | Zones are fine for a demo, but real coverage needs proper "nearest driver" queries. |
| **Ride matching** | On request, in the API process | Matching workers, one logical partition per zone cell, consuming ride events from a queue | Moves matching off the request path and makes it retryable. Per-cell partitioning avoids two workers fighting over the same cell. |
| **Queues and events** | None (deliberately) | An event stream for ride events (requested, matched, started, completed). Consumers handle matching, notifications, fares and payments | Needed once there is more than one consumer, or when work must survive crashes. The `RideEvent` collection is already the seed of this log. |
| **Real-time communication** | Polling every 4 seconds | WebSockets or Server-Sent Events through a separate gateway, backed by pub/sub | Replaces the 25k requests per second with one open connection per active user. |
| **Rate limiting** | None | Per-user and per-IP limits at the gateway, with stricter limits on login and booking | Protects against abuse and accidental retry storms. |
| **Idempotency** | A database index prevents duplicate active bookings | A client-generated idempotency key on `POST /bookings` and on driver actions | Mobile networks retry. A retried request must never create a second ride or double-claim a seat. |
| **Database contention** | A seat claim is one atomic update on a single pool document | Same. Contention is naturally per-Tesla (3 seats), so it is low. The real hotspot is the "find matching pools" query in busy zones | Partition by zone cell and keep the pool lookups small. |
| **Retries and failures** | Compensation steps (undo the seat claim if the booking changed) | Transactions or an outbox pattern so "claim seat" and "mark matched" commit together. Retries with backoff. A dead-letter queue for poison events | Compensation is fine for two steps, but it gets fragile as steps are added. |
| **Observability** | Console logs | Structured logs, metrics (matching latency, seat-claim conflicts, queue lag, error rate, p95 latency), distributed tracing, alerts | You can't scale what you can't see. |
| **Security** | JWT in `localStorage`, input validation, role guard | httpOnly cookies with refresh tokens, rate limiting, secrets in a manager, audit logs, protecting personal data and live locations | Locations and identities become sensitive at scale. |
| **Deployment strategy** | Push to a branch and the host rebuilds | Containers, CI/CD, blue-green or canary releases, health checks, multi-zone deployment, a rollback plan | Releases must not interrupt live trips. |

## Target architecture

```mermaid
flowchart LR
  C[Web and mobile clients] --> CDN[CDN for static files]
  C --> LB[Load balancer + rate limiting]
  C -. WebSocket / SSE .-> RT[Real-time gateway]
  LB --> API[Stateless API instances, scaled out]
  API --> DB[(MongoDB: replica set, sharded by zone cell)]
  API --> CACHE[(Cache: zones, hot reads)]
  API --> Q[[Event stream: ride events]]
  Q --> MW[Matching workers, per zone cell]
  Q --> NW[Notification, fare and payment workers]
  MW --> DB
  NW --> RT
  API --> OBS[Metrics, logs, traces]
  MW --> OBS
```

## What I would do first

1. **Measure.** Add metrics and slow-query logging, then find the real bottleneck instead of guessing.
2. **Replace polling with push.** This removes the biggest load (the 25k requests per second) for the least complexity.
3. **Add idempotency keys and rate limiting.** Cheap protection against the most likely failures.
4. **Scale the API horizontally** and **add read replicas** for history.
5. **Only then** introduce zone partitioning, an event stream and matching workers, when a single database or process can no longer keep up.

The order matters: each step removes the current bottleneck and earns the right to the next one. Adding a queue, a cache and sharding on day one would add cost and failure modes the MVP doesn't need.
