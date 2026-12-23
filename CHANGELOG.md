# Campora engineering changelog

## 2026-12-23 — hardening and reproducible verification

### Authentication and server startup
- Load environment variables before services, wait for MongoDB before accepting traffic, expose a readiness endpoint, separate development and production commands.
- Reject expired, forged, missing and URL query JWTs with HTTP 401. Use consistent cookie flags; rate-limit login and reset.
- Repair mail sender and reset handler; generate codes cryptographically, hash them, scope to reset purpose, expire and consume once.
- Hash OAuth-only account passwords, verify Google identity and state, disable unconfigured OAuth, remove URL-token handoff. Real Google integration remains to be verified.

### Access control and integrity
- Reject unknown platform roles; distinguish club administrators and moderators; protect owner role and membership; restrict event management and registrations; remove publicly writable internal notifications.
- Fix chat-room role matching so authorization must match the same member document; restrict reactions and replies to the correct room; revoke club socket room access when removed.
- Enforce event capacity and duplicate registration checks atomically, avoid exposing attendee contact records in general event listings, restrict booking completion and state transitions.
- Validate and serialize booking conflict checks per resource in a single server process; use bounded date ranges and half-open overlap rules.
- Limit message lengths and recent club history; use safe upload names and clean up uploaded files.

### Client and performance
- Repair club chat optimistic delivery, rejected-message cleanup and room rejoin on reconnect; avoid duplicate notification listeners and clear notification state on logout.
- Lazy-load routes; reduce initial JavaScript transfer by splitting dashboards and other pages.
- Add compound database indexes for high-use reads. Remove two unused starter SVG assets and unused dependencies.

### Tests and documentation
- Add HTTP, permission, booking, and 60-WebSocket regression tests.
- Add MongoDB-backed synthetic campus tests and repeatable index benchmark; add CI workflow and evidence artifact.
- Add environment templates and a verification matrix without inventing production user counts or historical performance results.

### Local verification
- Clean dependency installation, backend tests, and frontend production compilation executed.
- Five local regression tests passed, including 60 WebSocket connections with 59 targeted notifications and zero observed unauthorized deliveries (mocked identity lookup).
- Database-dependent tests could not run locally because the sandbox cannot start MongoDB; the CI workflow supplies a real isolated service.
- No production database was accessed, no user records were exported, and no live performance or real-adoption metrics were fabricated.
- Existing lint issues and untested live integrations must be addressed before claiming a fully validated production release.

### Dependency audit
- Updated Express, Mongoose, Cloudinary, Multer, Nodemailer, Socket.IO, Axios, React Router, Tailwind and transitive packages; moved Nodemon to development dependencies.
- Removed unused init/npx packages. Regenerated both lockfiles.
- Before updates, npm audit reported 24 backend and 18 frontend production dependency findings. After updates, `npm audit --omit=dev` reported **0** findings for each package tree.
- Backend regression tests and frontend build passed again after dependency updates. Initial route bundle is approximately 452 kB minified (140 kB gzip), versus 957 kB (256 kB gzip) before route splitting/dependency changes. These are build sizes rather than measured end-user load times.
- Added audience-aware announcement filtering, real attended-event profile queries, club creator membership synchronization, and privacy filtering for direct profiles. Added an audience regression test.
- First isolated MongoDB GitHub CI run passed all 7 tests; seeded 300 synthetic users and 10 clubs, connected 60 authenticated clients and verified 3 registrations from 20 concurrent requests for a capacity-3 event. Notification-history query benchmark observed 85.36% lower mean latency (9.32 → 1.36 ms). Added separate endpoint-level measurement to avoid conflating query and HTTP timing.
- Full CI run 51315922529 passed all 9 tests, no skips, and the frontend build. Its 50,000-row authenticated API benchmark measured 11.98 ms → 9.49 ms (20.78% reduction); the 30,000-row direct MongoDB query measured 27.68 ms → 2.72 ms (90.16%). Raw trials, test logs and limitations are linked in docs/VERIFICATION.md.

## Follow-up hardening

- Added a verifier-bound, two-minute single-use Google OAuth exchange, provider discovery, and unit/MongoDB race checks. No JWT appears in a URL; invalid, expired and replayed codes are rejected.
- Added a deployment-only read-only production verification command for aggregate user/club counts, SMTP authentication, Cloudinary ping and Google configuration status. Actual adoption and successful provider transactions must be verified against the authorized live deployment, never synthetic fixtures.
- Resolved frontend lint issues and warnings through JSX-aware unused-import detection, static components, abortable loads, derived state, and corrected hook lifecycle. Added frontend lint and tests as CI gates.
- Implemented Google OAuth provider discovery and browser-verifier-bound callback exchange on login/signup; added five tests for redirect, RFC S256 challenge, callback cleanup, and malformed values.
- Notification history now reads the page and exact count in parallel and returns lean read-only documents; expanded the HTTP benchmark to compare original serial handler (without the new index), indexed serial handler, and optimized indexed handler using identical payloads and balanced order.
- Added a minimal identity-only authorization path for notification routes, preserving JWT validation and the database check for an existing account; benchmark now checks deleted-account rejection.
- Supported optional HTTPS email delivery because Render Free blocks SMTP ports. Added mocked transport success/failure tests while retaining SMTP support for permitted hosts.
- Follow-up CI run 51319246906 passed 14 backend and 5 frontend tests, zero skips/failures, lint and production build. Secret scan and both production dependency audits remained clean. The balanced API benchmark measured a 15.40% mean reduction in the final run (23.80% in the previous run); the direct query reduction was 87.72%. The observed variation is explicitly documented.

## Production Google account linking

- Switch Passport to Google's current OpenID Connect UserInfo and token endpoints and request the OpenID identity scope.
- Require a verified Google identity plus the existing Campora password before linking a legacy account. The pending link uses a short-lived browser-verifier-bound, single-use exchange; the atomic update preserves the existing user ID and rejects conflicting Google subjects or changed credentials.
- Add a password-confirmation screen for linking, eliminate callback secrets from the URL, prevent replay, and keep the original password sign-in method available.
- Add regression coverage for wrong passwords, unverified email, conflicting identities, duplicate subject, repeated exchange, single-use consumption, and HTTP session issuance. Live completion is separate from CI fixture coverage.
