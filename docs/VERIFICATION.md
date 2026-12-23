# Verification and evidence

## Run locally

Use Node.js 22.12+ and npm. Configure copied environment examples locally; do not commit credentials.

```bash
cd backend && npm ci && npm test
cd ../frontend && npm ci && npm run build
```

The default backend suite exercises a real Express HTTP server and real Socket.IO WebSocket connections with a mocked identity lookup. It checks JWT rejection, cross-origin mutation protection, unauthorized notification creation, four-level permission behavior, booking overlap rules, and 60 simultaneously connected clients with targeted notification delivery. The result is not a live-user or production capacity measurement.

For the database-backed suites, start a disposable local MongoDB 7 instance (never point tests at a production instance):

```bash
cd backend
MONGO_TEST_URI=mongodb://127.0.0.1:27017 npm test
```

CI provisions a separate MongoDB service and runs these suites automatically. Test databases use unique names and are dropped after testing. All fixtures use synthetic identities and contain no student data.

## Résumé evidence matrix

| Capability | Evidence |
| --- | --- |
| MVC-based MERN application | Backend controllers, routes, models, middleware; React + Zustand frontend |
| Four platform authorization levels | Super admin, admin, organizer, participant; independently scoped club admin, moderator, member |
| 50+ concurrent socket connections | Regression test opens 60 concurrent authenticated WebSockets; integration suite repeats with MongoDB |
| 300 users across 10 clubs | Integration test seeds **synthetic** fixtures at this size. This proves test coverage at that scale, not actual adoption. Real-user counts require authorized production aggregates. |
| MongoDB indexing | Schema compound indexes for notification history, events, clubs, bookings, and message history; benchmark runs 20 paired comparisons on 30,000 synthetic documents and reports execution statistics and raw timings |
| 30% average API response time reduction | Not established by a query-only synthetic benchmark. A historical before/after end-to-end API trace is required to make this claim. Report actual measured results and conditions instead. |

## Boundaries

- SMTP and Cloudinary operations require configured providers; live delivery and uploads are not covered by the synthetic suite. Google OAuth routes require real Google credentials and registered callback; production OAuth must be verified with a real sign-in before advertising it. Email verification is not enforced for signup; password recovery uses a purpose-specific, expiring, single-use reset code.
- The current booking lock, rate limits, notification deduplication and Socket.IO presence operate on a single backend process. Multi-replica deployment needs distributed coordination (e.g. MongoDB transactions/constraints, shared rate limiter and Socket.IO adapter). The benchmark measures a database query, not full API latency.
- Frontend production build checks compilation; interactive browser flows, accessibility, production configuration, data migration, and all possible bugs are not proved by it.
- Check the Actions run output for actual measurements. Never represent seeded accounts, sockets, or benchmark traffic as real university usage.

## First completed CI evidence (2026-12-23)

[GitHub Actions run 51315514056](https://github.com/thedevsumit/Campora/actions/runs/51315514056) completed successfully: 7/7 tests (no skips), including 300 synthetic accounts, 10 clubs, 60 concurrent MongoDB-authenticated sockets, and exactly 3 successful registrations from 20 competing requests for a capacity-3 event.

The 30,000-document notification query benchmark reported:
- Full scan: 30,000 documents examined; 9.32 ms mean.
- Compound index: 20 documents examined; 1.36 ms mean.
- Observed query latency reduction: 85.36% (20 measured trials per variant).

These are the actual controlled CI results, not production traffic or whole-application latency. A second HTTP-level benchmark toggles only the new notification index and uses the same authenticated API route, retaining the existing indexes. Its output reports 30 requests per condition, raw measurements and the observed improvement. Use the latest CI logs for results rather than assuming a predetermined percentage.

## HTTP benchmark and full verification (2026-12-23)

[GitHub Actions run 51315922529](https://github.com/thedevsumit/Campora/actions/runs/51315922529) passed 9/9 tests, zero skips, and the frontend production build. It also produced a more direct endpoint-level measurement:

| Workload | Baseline mean | Optimized mean | Observed reduction |
| --- | ---: | ---: | ---: |
| Authenticated GET notification history, 50,000 synthetic records, 10,000 for the target account; 30 requests per variant | 11.98 ms | 9.49 ms | 20.78% |
| MongoDB notification-history query, 30,000 synthetic records; 20 trials per variant | 27.68 ms | 2.72 ms | 90.16% |

The HTTP benchmark hides only the newly introduced recipient/creation-time compound index for the baseline. All other indexes, data, application code, token checks and response shape remain identical. It alternates warm-up and measured runs. The direct-query benchmark compares a collection scan with the compound-index plan. Raw trials are stored in the run's logs and evidence artifact. Measurements fluctuate across machines and runs.

An evidence-backed résumé phrasing is: **Implemented JWT-based four-tier platform RBAC and club-scoped roles; verified 60 concurrent Socket.IO clients with 300 synthetic users and 10 clubs. Added MongoDB compound indexes; notification-history endpoint latency fell 20.8% in a controlled 60-request benchmark.** Keep any actual real-user adoption claim separate and only retain it when production aggregates substantiate it. A blanket historical 30% API reduction is not established by these results.

## Production-only evidence checklist

From a trusted Render shell for the Campora backend (or a trusted terminal with the existing deployment environment), run from the backend directory:

```bash
node scripts/verify-production.js
```

This prints only aggregate registered-user, approved-club and distinct registered-club-member counts plus provider connectivity outcomes. It never prints email addresses, user IDs, database URLs, API keys, tokens or secrets and does not write records or send mail. The script disables automatic index creation. SMTP authentication and Cloudinary's authenticated ping demonstrate provider connectivity, not message delivery or asset upload. Google provider configuration is reported separately from an actual consent-and-callback smoke test. Do not run the synthetic integration suite against production, manually add users, or interpret seeded fixtures as adoption.

Google OAuth uses a short-lived one-time exchange code bound to a verifier kept in the initiating browser's session storage. No long-lived JWT is placed in a URL. The backend uses an HttpOnly state cookie, validates the callback, and atomically consumes the exchange code. Existing password accounts are not silently linked by matching email.

### Render Free email limitation

Render Free blocks outbound SMTP ports 25, 465 and 587 ([official documentation](https://render.com/docs/free)). Password recovery supports an optional HTTPS email transport, configured using `MAIL_PROVIDER=resend`, `RESEND_API_KEY` and `MAIL_FROM` (must be a verified sender). Existing SMTP remains available on hosts that permit it. An operator must configure the real provider and perform a consented test email; mocked tests prove request structure, error handling and compatibility, not delivery. Never commit mail credentials.

## Follow-up verification (2026-12-23)

[CI run 51319246906](https://github.com/thedevsumit/Campora/actions/runs/51319246906) passed all 14 backend tests and all 5 frontend tests, with no failures/skips. ESLint and the production frontend build both passed. Both production dependency audits returned zero findings; the follow-up commit range also passed a secret scan.

The expanded benchmark keeps identical HTTP responses across three variants and measures 60 requests each in counterbalanced order on the same 50,000-record synthetic dataset:

| Measurement | Baseline | Optimized | Improvement |
|---|---:|---:|---:|
| Run 51317428940 mean HTTP latency | 7.38 ms | 5.62 ms | 23.80% |
| Run 51319246906 mean HTTP latency | 11.56 ms | 9.78 ms | 15.40% |
| Run 51319246906 p95 HTTP latency | 15.35 ms | 11.54 ms | 24.84% |
| Run 51319246906 notification-history query mean (30,000 records) | 15.68 ms | 1.93 ms | 87.72% |

The run-specific differences demonstrate that a blanket 30% API-wide reduction is not supported; report the observed range and tested endpoint, not only the most favorable result. Both live provider credentials and actual account adoption must be assessed independently from synthetic CI. The Render Free service does not support a shell or SMTP ports, so provider verification requires an authorized deployed smoke test or the read-only production diagnostics command.

### Secure linking of existing accounts

On a verified Google callback, Campora first locates accounts by Google's stable subject. If an existing password-based account has the verified matching email but no Google subject, Campora displays a one-time account-link confirmation screen. The existing password must be verified before an atomic account update and JWT issuance. The linking code expires in five minutes, is tied to the initiating browser's verifier, and is consumed on the first valid exchange attempt (including a wrong password). A conflicting linked Google subject is rejected rather than replaced. No additional account is created by linking. Subsequent Google sign-in uses the bound subject; password sign-in continues to work.

For deployment set `GOOGLE_CALLBACK_URL_PRODUCTION` to the full backend callback URL and register exactly that URI with Google's OAuth client. The frontend has a separate origin. The callback is not a frontend SPA route.
