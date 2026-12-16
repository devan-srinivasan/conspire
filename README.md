# Redstring

Redstring is a topic-based knowledge base where every claim cites a source and an automated check confirms the source supports it. Each topic (for example, the Moon landings) is a board of **cards**:

- **theories**: what people claim
- **facts**: sourced evidence
- **events**: dated happenings

Cards are tied together with red **strings**. Each card's verdict ("supported by sources", "contradicted", "weak", "pending") is derived from its checked sources, never set by hand. The wording always says "supported by sources", never "true".

The design plan and mockups are in `resources/`, which is git-ignored and kept locally.

---

## Contents

1. [Quick start](#quick-start)
2. [Repository layout](#repository-layout)
3. [System design](#system-design)
   - [Architecture](#architecture)
   - [Request lifecycle](#request-lifecycle)
   - [Authentication and email verification](#authentication-and-email-verification)
   - [Data model](#data-model)
   - [Verification pipeline (sources)](#verification-pipeline-sources)
   - [Derived state: claim status and verdict](#derived-state-claim-status-and-verdict)
   - [Tying a fact (strings)](#tying-a-fact-strings)
   - [Appeals](#appeals)
   - [PDF evidence](#pdf-evidence)
   - [Votes and card glow](#votes-and-card-glow)
   - [The topic board (frontend)](#the-topic-board-frontend)
4. [API reference](#api-reference)
5. [Security](#security)
6. [AI verification](#ai-verification)
7. [Configuration](#configuration)
8. [Testing](#testing)
9. [Placeholders and what's not built](#placeholders-and-whats-not-built)

---

## Quick start

```bash
npm install
npm run seed      # loads the Moon-landings topic into server/data/redstring.db
npm run dev       # API on :3001, web on http://localhost:5273
npm test          # server tests
npm run typecheck # both packages
```

Signing up prints a verification link in the **API terminal**, because no email provider is set up yet. Open that link to finish creating the account.

To run in production, use `npm run build && NODE_ENV=production npm start`. Express then serves the built web app and the API from one origin on :3001.

---

## Repository layout

An npm-workspaces monorepo with two packages.

```
server/src                     Express 5 + TypeScript (tsx), better-sqlite3, zod
  app.ts                       middleware stack and route mounting
  config.ts                    every env-driven setting in one place
  db/                          schema.sql + openDb() with additive migrations   ← placeholder SQLite
  auth/                        sessions (hashed cookie tokens), signup/login/verify routes, email tokens
  verification/                Verifier interface, tiered source pipeline, tie (link) tiers, status rules
  appeals/                     AppealReviewer interface, placeholder, submitAppeal()
  services/                    writes (cards, ties, documents) and reads (queries, summary)
  routes/api.ts                REST API under /api/v1: validation, then a call into services
  lib/                         http errors + zod parse, scrypt passwords, mailer
  seed.ts                      demo topic

web/src                        Vite + React 18 + react-router 6
  api.ts                       the ONLY place the frontend talks to the network
  auth.tsx                     session context (user, login, signup, verify, logout)
  pages/                       Home, Search, Topic (the board), Card, AddClaim, NewTopic, Profile, SignIn, Verify
  components/Graph.tsx         React Flow board + d3-force physics
  components/*Panel.tsx        CardPanel, TiePanel, AppealPanel (glass HUD panels on the board)
  layout.ts                    heuristic starting positions (facts/events near their theories)
```

The layering rule is **routes → services → db**:

- Routes validate input and handle HTTP.
- Services hold the business rules and are shared by routes, the seed script and the tests.
- The frontend never decides an outcome. It sends requests and shows what comes back.

---

## System design

### Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["React app<br/>(pages, board, panels)"]
    API_TS["api.ts<br/>fetch wrapper"]
    UI --> API_TS
  end

  subgraph Dev["Dev only"]
    VITE["Vite :5273<br/>proxies /api"]
  end

  subgraph Server["Express :3001"]
    MW["Middleware<br/>helmet · json limit · cookies<br/>origin check · loadUser"]
    AUTH["/api/auth<br/>auth routes"]
    V1["/api/v1<br/>api routes"]
    SVC["Services<br/>cards · ties · documents · queries · summary"]
    VER["Verification<br/>pipeline · link tiers · status"]
    APP["Appeals<br/>submitAppeal"]
    MAIL["Mailer<br/>(console placeholder)"]
    STATIC["Static web/dist<br/>(production)"]
  end

  DB[("SQLite<br/>server/data/redstring.db")]

  API_TS -- "same-origin JSON / raw PDF<br/>+ rs_session cookie" --> VITE --> MW
  API_TS -. production .-> MW
  MW --> AUTH & V1
  AUTH --> MAIL
  AUTH --> DB
  V1 --> SVC --> DB
  SVC --> VER --> DB
  V1 --> APP --> DB
  STATIC -.-> Browser
```

How the pieces relate:

- **One origin.** In dev, Vite proxies `/api` to Express. In production, Express also serves the built SPA. Either way the browser only ever sends same-origin requests with an httpOnly cookie.
- **The database is a placeholder.** The schema follows the build plan, so moving to Postgres means changing only `db/index.ts` and dialect details.
- **Everything slow or judgment-based sits behind an interface** with a placeholder implementation, so real versions can be swapped in:
  - `Verifier`
  - `AppealReviewer`
  - `Summarizer`
  - `Mailer`

### Request lifecycle

Every `/api` request passes through the same stack in `app.ts`, in order:

```mermaid
flowchart TD
  R([Incoming request]) --> H["helmet<br/>CSP, frameguard, nosniff, HSTS in prod"]
  H --> J["express.json (50 kb limit)<br/>cookie-parser"]
  J --> O{"sameOriginOnly<br/>state-changing method<br/>from a foreign Origin?"}
  O -- yes --> X403([403 Cross-origin request blocked])
  O -- no --> L["loadUser<br/>sha256(cookie) → sessions → req.user<br/>(never rejects)"]
  L --> P{path}
  P -- "/api/auth/*" --> AL["auth rate limit 30/15 min<br/>(signup & resend: 10/hour)"] --> AR[auth routes]
  P -- "/api/v1 GET" --> RD["public reads<br/>(req.user optional, used for myVote / following)"]
  P -- "/api/v1 writes" --> RU{"requireUser"}
  RU -- no session --> X401([401 Sign in required])
  RU -- ok --> WL["write rate limit<br/>WRITES_PER_MINUTE per IP"] --> Z["zod parse(body)<br/>→ 400 on failure"] --> S[service call]
  AR & RD & S --> EH["errorHandler<br/>HttpError → status + message<br/>anything else → 500, details logged server-side only"]
```

### Authentication and email verification

Accounts are anonymous: a username and password plus a **required, unique, verified email** that is used only for verification and future account recovery. No session exists until the emailed link has been opened.

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant W as Web (SignIn / Verify pages)
  participant A as /api/auth
  participant DB as SQLite
  participant M as Mailer (console)

  U->>W: username, password, email
  W->>A: POST /signup
  A->>DB: username or email taken? → 409
  A->>DB: INSERT users (scrypt hash, email_verified_at = NULL)
  A->>DB: INSERT email_verifications (sha256(token), expires in 24h)
  A->>M: link: APP_URL/verify?token=…
  A-->>W: 201 { verify: true }
  Note over U,M: The user opens the link from the email (today, from the API console)
  U->>W: /verify?token=…
  W->>A: POST /verify { token }
  A->>DB: look up sha256(token), not expired
  A->>DB: set email_verified_at, delete tokens
  A->>DB: INSERT sessions (sha256(session token), 30 days)
  A-->>W: Set-Cookie rs_session (httpOnly, SameSite=Lax, Secure in prod)
  W->>A: later: POST /login
  A->>A: scrypt verify (a dummy hash keeps timing equal for unknown users)
  A-->>W: 401 bad credentials / 403 email unconfirmed / 200 + cookie
```

Notes on the flow:

- **Resend.** `POST /api/auth/resend` always answers 204, so it can't be used to discover usernames. It also has a 60-second cooldown per user.
- **Session check.** `GET /api/auth/session` returns `{ user | null }`. The web app calls it on load to hydrate `auth.tsx`.
- **What the server stores.** Only hashes: scrypt for passwords, and sha256 for session and verification tokens.

### Data model

```mermaid
erDiagram
  users ||--o{ sessions : has
  users ||--o{ email_verifications : has
  users ||--o{ submissions : made
  users ||--o{ votes : casts
  users ||--o{ follows : follows
  users ||--o{ appeals : files
  users ||--o{ documents : uploads

  topics ||--o{ card_topics : contains
  cards  ||--o{ card_topics : "placed on"
  cards  ||--|| claims : "has one"
  claims ||--o{ claim_sources : cites
  sources ||--o{ claim_sources : "cited by"
  documents |o--o{ claim_sources : "attached PDF"
  claim_sources ||--o{ verifications : "checked by"
  claim_sources ||--o{ review_queue : "escalated to"
  cards ||--o{ edges : "from / to"
  cards ||--o{ votes : receives
  topics ||--o{ follows : "followed by"

  users {
    int id PK
    text username UK
    text password_hash
    text email UK
    text email_verified_at
  }
  topics {
    int id PK
    text slug UK
    text title
    text description
  }
  cards {
    int id PK
    text kind "fact|theory|event"
    text title
    text summary
    text event_at
    text verdict "derived"
  }
  claims {
    int id PK
    int card_id FK
    text severity
    text status "derived"
  }
  sources {
    int id PK
    text url UK
    text domain
  }
  claim_sources {
    int id PK
    text relation "supports|contradicts|context"
    text quote
    int document_id FK
  }
  verifications {
    int id PK
    int tier
    text verifier
    text result "pass|fail"
    real confidence
    text rationale
  }
  review_queue {
    int id PK
    text reason
    text status "open|resolved"
  }
  edges {
    int id PK
    int from_card_id
    int to_card_id
    text relation
    text status "pending|verified|in_review|rejected"
    text rationale
  }
  votes {
    int user_id PK
    int card_id PK
    int value "+1|-1"
  }
  appeals {
    int id PK
    int edge_id "plain number"
    int from_card_id
    int to_card_id
    text status "approved|rejected|in_review"
    text decision
  }
  documents {
    int id PK
    text sha256 UK
    blob data
    int uploaded_by
  }
  submissions {
    int id PK
    text title
    text status "accepted|in_review|rejected"
    text reason
  }
```

Rules the schema enforces:

- **`verdict` and `status` are derived.** Only `refreshDerivedState()` writes them (see below).
- **`appeals` survives the edge it targets.** It stores `edge_id` and both card ids as plain numbers. That is how a removed string stays removed: the tie tiers check appeal history.
- **`edges.status`** tracks a string through verification (`pending`, `verified`, `in_review`, `rejected`). Rejected strings are hidden and kept only for their author's reason.
- **Migrations are additive.** `db/index.ts` runs `schema.sql` (all `CREATE … IF NOT EXISTS`), then guarded `ALTER TABLE … ADD COLUMN` calls for columns added later.

### Verification pipeline (sources)

Every cited source goes through `verifyClaimSource()` (`verification/pipeline.ts`), whether it arrives with a new card or is added to an existing one later. The tiers run cheapest first, and the first tier to reach a confident answer stops the chain.

```mermaid
flowchart TD
  IN(["claim_source inserted<br/>(createCard / addSource)"]) --> T0{"Tier 0: deterministic<br/>http(s) URL?"}
  T0 -- no --> FAIL["outcome: fail"]
  T0 -- yes --> DOC{"PDF attached?"}
  DOC -- yes --> DC{"checkDocument<br/>still a PDF and<br/>sha256 matches?"}
  DC -- no --> FAIL
  DC -- yes --> T1
  DOC -- no --> T1["Tier 1+: Verifier.check()<br/>{ claim, passages, severity, document? }"]
  T1 --> ESC{"escalate?"}
  ESC -- yes --> Q["INSERT review_queue<br/>(no verification row,<br/>claim stays pending)"] --> REF
  ESC -- no --> CMP{"model relation<br/>matches declared relation?"}
  CMP -- yes --> PASS["outcome: pass"]
  CMP -- no --> FAIL
  PASS & FAIL --> VROW["INSERT verifications<br/>(tier, verifier, result, confidence, rationale)"] --> REF["refreshDerivedState(claim)"]
  REF --> OUT(["201 → submissions row:<br/>accepted · in_review · rejected"])
```

What the verifier sees:

- **The interface.** `Verifier` is one interface in `verification/types.ts` that every future model plugs in behind.
- **`declaredRelation`.** This is the submitter's claim about what the source does. Only the placeholder reads it; real verifiers must ignore it.

### Derived state: claim status and verdict

`refreshDerivedState()` re-reads the **latest** verification of every source on a claim and recomputes the claim's status and the card's verdict. The rules live in `verification/status.ts`.

```mermaid
flowchart LR
  S["Latest result per source<br/>(pass / fail / unchecked)"] --> C{"any checked?"}
  C -- no --> UN[unreviewed]
  C -- yes --> B["bar = independent domains needed<br/>low 1 · medium 2 · high 3"]
  B --> CT{"passing 'contradicts'<br/>domains ≥ bar?"}
  CT -- yes --> CO[contradicted]
  CT -- no --> SP{"passing 'supports'<br/>domains ≥ bar?"}
  SP -- yes --> SU[supported]
  SP -- no --> WK[weak]
  UN --> V1["verdict: pending"]
  CO --> V2["verdict: contradicted"]
  SU --> V3["verdict: supported"]
  WK --> V4["verdict: weak"]
```

Citing the same page twice on a card is refused with a 409, which says "already being checked" while the first citation has no result yet. Severity is assessed when a card is created. Today `assessSeverity` returns `low` for every card.

### Tying a fact (strings)

A string ties a **fact** (the evidence) to another card in the same topic, as either *supports* or *contradicts*. You can start a tie two ways:

- Hold the pin on a card and drag to another card.
- Choose "Tie a fact" in the card panel, then click a highlighted candidate.

Both ways end at the same endpoint.

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant G as Graph.tsx (React Flow)
  participant T as Topic.tsx / TiePanel
  participant R as POST /api/v1/cards/:id/links
  participant S as services/ties.ts
  participant L as verification/link.ts
  participant DB as SQLite

  U->>G: drag from the pin of card A, release on card B
  G->>T: onConnectCards(A, B) → TiePanel opens
  U->>T: choose supports / contradicts → Tie them
  T->>R: { cardId: factId, relation }
  R->>S: tieFact()
  S->>DB: structural checks (fact? not itself? same topic?)
  S->>DB: any live string on this pair? → 409 "already tied" or "already being checked"
  S->>L: deterministicCheck(): tier 0 appealHistory
  alt refused by a cheap tier
    S-->>T: 422 "That tie didn't pass verification: …"
  else accepted for checking
    S->>DB: INSERT edges (status 'pending')
    S-->>T: 202 { id, status: pending } → panel closes
    Note over T,G: the string is on the board at once, dashed and pulsing.<br/>Topic.tsx polls GET /topics/:slug every 1.5 s while any string is pending
    S->>L: settle(): verifyLink() runs in the background (tier 0, then Verifier)
    L-->>S: pass · fail · escalate · (crash → escalate)
    S->>DB: UPDATE edges SET status = verified | in_review | rejected, rationale
    opt rejected
      S->>DB: INSERT submissions (kind 'tie', status rejected, reason)
    end
  end
  T->>R: GET /edges/:id (author only) when a watched string vanishes → "didn't pass verification: …"
```

A string's life, as the board shows it:

| Status | On the board | Appealable |
|---|---|---|
| `pending` | dashed, pulsing | no |
| `in_review` | dashed, pulsing (waiting on a human) | no |
| `verified` | solid red | once |
| `rejected` | gone (the reason is kept for its author, and a retry replaces it) | n/a |

A server restart mid-check isn't a problem: `resumePendingTies()` re-runs every `pending` string at startup. Only `verified` strings feed the topic summary and the card page's linked list.

To add a new cheap rule, append a `LinkTier` function to `deterministicTiers` in `verification/link.ts`. Each tier returns a verdict to stop the chain, or `null` to pass the tie up to the next tier.

### Appeals

Any signed-in user can challenge a string. You can start an appeal two ways:

- Click the string; it glows on hover.
- Click the ⚑ icon in the card panel's Connections list.

Each string can be appealed **once**. After that, its ⚑ button is blurred and the string can no longer be clicked. The `appealed` flag comes from the server with the topic.

```mermaid
stateDiagram-v2
  [*] --> pending: tie accepted for checking
  pending --> verified: verifier passes
  pending --> tie_in_review: verifier escalates
  tie_in_review --> verified: reviewer approves (no UI yet)
  verified --> triage: POST /edges/:id/appeals
  triage --> removed: uphold (edge deleted in the same transaction)
  triage --> kept: reject
  triage --> appeal_in_review: escalate
  appeal_in_review --> kept: human decides (no UI yet)
  kept: kept (can't be appealed again)
  removed: removed (the pair can never be re-tied)
  removed --> [*]
```

`submitAppeal()` in `appeals/index.ts` runs these steps:

1. Return 404 if the edge is gone, or 409 if it already has an appeal.
2. Ask the reviewer for a verdict.
3. In one transaction, insert the appeal row and, if the appeal is upheld, delete the edge.

The web panel keeps the whole `Tie` in its state, so the result still shows after the string has disappeared from the board.

### PDF evidence

A PDF can be cited only together with the **page it was downloaded from**, for credibility. Citing one takes two steps, so the JSON endpoints never carry binary data.

```mermaid
sequenceDiagram
  autonumber
  participant W as SourceFields.tsx
  participant D as POST /api/v1/documents
  participant C as POST /cards/:id/sources<br/>or /topics/:slug/cards
  participant P as pipeline

  W->>D: raw application/pdf body (≤ 10 MB) ?name=…
  D->>D: looksLikePdf: %PDF- header and %%EOF tail
  D->>D: storeDocument: dedupe by sha256, record uploaded_by
  D-->>W: { id }
  W->>C: { url: origin page (required), relation, documentId: id }
  C->>C: ownsDocument(id, user)? otherwise 400
  C->>P: verifyClaimSource: tier 0 URL + checkDocument → Verifier (with document.originUrl)
  P-->>W: passed · inReview · rationale
```

PDFs are only ever served back as `Content-Disposition: attachment` with `nosniff`, so they never render inside our origin. They are served only once a source cites them.

### Votes and card glow

`PUT /api/v1/cards/:id/vote` with `{ value: 1 | -1 | 0 }` works as follows:

- The `votes` table allows one row per user per card.
- `0` removes your vote.
- The response is the fresh `{ upvotes, downvotes }`.

The topic read includes `upvotes`, `downvotes` and the caller's own `myVote` for every card.

The glow is presentation only. The client computes its intensity from activity as `min(1, log2(1 + votes) / 4)`. Its colour follows the card type: purple for theories, yellow for events, blue for facts, and red for anything contradicted.

### The topic board (frontend)

```mermaid
flowchart TD
  subgraph TopicPage["pages/Topic.tsx"]
    FETCH["useFetch GET /api/v1/topics/:slug<br/>→ topic, summary, cards, edges"]
    STATE["UI state: selection, tie draft,<br/>open appeal, filters (facts / events)"]
    HUD["Glass HUD<br/>left: title, add claim, filters<br/>centre: search<br/>right: summary · CardPanel · TiePanel · AppealPanel"]
  end

  subgraph Board["components/Graph.tsx"]
    LAYOUT["layout.ts<br/>heuristic homes:<br/>facts/events near their theories"]
    SIM["d3-force simulation<br/>home pull · charge · soft collide · links"]
    RF["React Flow<br/>card nodes · string edges (drawn twice:<br/>under = clickable, over = faded)"]
    BG["Background grid<br/>(follows light/dark theme)"]
  end

  FETCH --> STATE --> HUD
  FETCH --> LAYOUT --> SIM -- "tick → setNodes" --> RF
  RF -- "drag: fx/fy pin, then new home" --> SIM
  RF -- "card click · string click · pin drag · vote" --> STATE
  HUD -- "api.post / api.put" --> API[(Backend)]
  API -- "reload()" --> FETCH
```

How the board behaves:

- **Layout persistence.** Positions live in memory, so a dragged card keeps its new home until the page is refreshed.
- **Strings over cards.** Each string is drawn twice: once under the cards, and again on top at 30% opacity. It therefore reads pin-to-pin without looking attached to cards it merely passes under.
- **Server-enforced rules.** The client highlights candidate cards and dims the rest as hints only; the server enforces every rule again.

---

## API reference

Every path is under `/api`. Bodies are JSON unless noted. Write endpoints need a session cookie and count against the write rate limit.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/auth/session` | | Current user or `null` |
| POST | `/auth/signup` | | Create an unverified account and email a link |
| POST | `/auth/verify` | | Consume the email token and start a session |
| POST | `/auth/resend` | | Resend the link (always 204) |
| POST | `/auth/login` | | Start a session |
| POST | `/auth/logout` | | End the session |
| GET | `/v1/topics?q=&filter=` | optional | List topics (`all`, `trending`, `recent`, `following`) |
| GET | `/v1/topics/:slug` | optional | Board: topic, summary, cards (with votes), edges (with `status` and `appealed`) |
| GET | `/v1/cards/:id` | | Card detail: claim, sources with their latest check, linked cards |
| GET | `/v1/documents/:id` | | Download a cited PDF |
| GET | `/v1/search?q=` | | Topics and cards |
| POST | `/v1/topics` | ✓ | New topic |
| PUT / DELETE | `/v1/topics/:slug/follow` | ✓ | Follow / unfollow |
| POST | `/v1/topics/:slug/cards` | ✓ | New card plus its first source; runs the pipeline and records a submission |
| POST | `/v1/cards/:id/sources` | ✓ | Cite another source; runs the pipeline |
| POST | `/v1/documents?name=` | ✓ | Upload a PDF (raw `application/pdf` body) |
| POST | `/v1/cards/:id/links` | ✓ | Tie a fact to this card. Answers 202 `{ id, status: pending }`; verification finishes in the background |
| GET | `/v1/edges/:id` | ✓ | Outcome and reason for a string you tied (author only) |
| PUT | `/v1/cards/:id/vote` | ✓ | Vote `1`, `-1` or `0` |
| POST | `/v1/edges/:id/appeals` | ✓ | Appeal a string |
| GET | `/v1/me` | ✓ | Profile: submissions and follows |

Errors always come back as `{ "error": "message" }` with a meaningful status:

| Status | Meaning |
|---|---|
| 400 | Validation failed |
| 401 | Not signed in |
| 403 | Origin or unverified email |
| 404 | Not found |
| 409 | Duplicate |
| 413 | Too large |
| 422 | Failed verification |
| 429 | Rate limited |

---

## Security

| Concern | Measure |
|---|---|
| Passwords | scrypt with a per-user salt (`lib/password.ts`). Unknown usernames are checked against a dummy hash, so a failed login takes the same time either way |
| Sessions | 32 random bytes in an `httpOnly`, `SameSite=Lax` cookie (`Secure` in prod). Only the sha256 is stored. 30-day expiry. Logout deletes the row |
| CSRF | SameSite cookie plus `sameOriginOnly`, which rejects non-GET requests whose `Origin` is neither the API host nor an allow-listed dev origin |
| Bots and abuse | Mandatory email verification with one account per email. Rate limits: auth 30/15 min, signup and resend 10/hour, writes `WRITES_PER_MINUTE`/min per IP. Resend never reveals whether a username exists |
| Input | Every body and query string is parsed by a zod schema. JSON is capped at 50 kb and PDFs at 10 MB. URLs must be http(s) |
| Output | helmet (CSP, frameguard, nosniff, HSTS in prod). PDFs are download-only. 500s never include internals |
| SQL | Prepared statements only. `LIKE` input is escaped |
| Trust boundary | The frontend only makes requests. Verification, approval, appeals, vote counting, verdicts and summaries are all computed on the server |

Before scaling out, the in-memory rate limiter needs a shared store such as Redis, so that limits hold across instances behind a load balancer.

---

## AI verification

<!-- To be written once the AI tiers are implemented. -->

---

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | API port |
| `NODE_ENV` | | `production` turns on HSTS, Secure cookies and upgrade-insecure-requests, and turns off the dev origin allow-list |
| `DB_PATH` | `data/redstring.db` | SQLite file (relative to `server/`) |
| `WEB_ORIGINS` | `http://localhost:5273,http://127.0.0.1:5273` in dev | Extra origins allowed to send writes |
| `APP_URL` | `http://localhost:5273` | Base URL for emailed links |
| `WRITES_PER_MINUTE` | `20` | Write rate limit per IP (the tests set 1000) |
| `PLACEHOLDER_LATENCY_MS` | `0` (`npm run dev` sets 2500) | Simulated model delay in the placeholder verifier, so pending strings are visible |

---

## Testing

`npm test` runs the server suites with Node's built-in test runner:

- `server/src/app.test.ts`: end-to-end through the HTTP app, covering:
  - signup and verification
  - login rules
  - origin blocking
  - claim submission and PDFs
  - ties
  - appeals, including that an appealed pair can't be re-tied
  - votes
- `server/src/verification/status.test.ts`: the evidence-bar rules.

The app tests run against an in-memory SQLite database with a mailer that captures emails instead of printing them.

---

## Placeholders and what's not built

Each placeholder sits behind an interface, so it can be replaced without touching routes or the UI:

| Placeholder | Where | Today |
|---|---|---|
| Source/tie verifier | `server/src/verification/placeholder.ts` (`Verifier`) | Approves everything: sources, PDFs and ties |
| Appeal reviewer | `server/src/appeals/placeholder.ts` (`AppealReviewer`) | Upholds every appeal, so the string is removed |
| Topic summary | `server/src/services/summary.ts` (`Summarizer`) | Stitches together the titles of supported cards |
| Severity | `assessSeverity` in `verification/status.ts` | Always `low` |
| Mailer | `server/src/lib/mailer.ts` (`Mailer`) | Prints to the API console |
| Database | `server/src/db/` | Local SQLite; PDFs stored as BLOBs (object storage later) |

Not built yet:

- browser extension
- verdict cards
- MCP server and API keys
- reviewer screens (the `review_queue`, in-review ties and in-review appeals have no UI)
- image uploads
- account recovery
- a shared rate-limit store
- a hosted database

The seed source URLs are site-level placeholders, not verified citations.
