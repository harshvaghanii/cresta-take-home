# Cresta — Demo Engineering Take-Home

A submission covering all three tasks (plus the AI bonus). Task 1 is a fully runnable
Node.js seeding toolkit; Tasks 2 & 3 are documents backed by real, runnable artifacts.

> **Stack:** Node.js (ESM), **zero runtime dependencies** — uses native `fetch` and the
> built-in `http` module, so there's nothing to `npm install`. Requires **Node ≥ 18**
> (developed on Node 23).

---

## TL;DR — run it in 30 seconds

```bash
# Terminal A — start the bundled mock CRM API
npm run mock

# Terminal B — seed agents + conversations against it
node src/seed.js --base-url http://localhost:4000/v1
```

No mock server handy? Preview the exact payloads without any network calls:

```bash
npm run seed:dry
```

Run the test suite (zero-dependency, Node's built-in runner):

```bash
npm test
```

---

## Repository layout

```
cresta_take_home_submission/
├── README.md
├── package.json                       # scripts; no dependencies
├── .env.example                       # config knobs
├── src/
│   ├── config.js                      # CLI flags + env + defaults
│   ├── logger.js                      # tiny structured logger
│   ├── apiClient.js                   # resilient REST client (Task 1 core)
│   ├── seed.js                        # main seeding script (Task 1 entrypoint)
│   ├── mockServer.js                  # zero-dep mock of the CRM API (runnable)
│   ├── data/
│   │   ├── agents.js                  # 6 agents / 2 teams / distinct skills
│   │   ├── transcripts.js             # realistic snippets keyed by intent
│   │   └── conversations.js           # generator + baked-in insights
│   └── ai/
│       └── generateTranscripts.js     # Bonus: LLM transcript generator
├── test/
│   └── seed.test.js                   # unit tests (node --test, no deps)
└── docs/
    ├── task2-triage.md                # Task 2: triage runbook
    ├── task2-diagnostic-queries.sql   # Task 2: diagnostic SQL
    ├── task3-tooling-design.md        # Task 3: tooling design doc
    └── bonus-ai-native-workflow.md    # Bonus: AI-native workflow
```

---

## Task 1 — API Integration & Data Setup

**Script:** `src/seed.js` (+ `src/data/*`, `src/apiClient.js`).

Seeds the demo environment with:
- **6 agents across 2 teams** (`Tier 1 Support`, `Tier 2 Escalations`), each with a
  **distinct skill set** — see `src/data/agents.js`.
- **24 conversations** (configurable) across **voice and chat**, distributed across agents
  with **realistic transcript snippets, tags, and dispositions** — see `src/data/transcripts.js`.
- Timestamps spanning a **30-day window** with a believable (non-uniform) distribution.

### Intentional data patterns (the "interesting insights")
1. **Handle-time outlier** — *Tom Becker* has a ~2.1× AHT multiplier, so he stands out on any
   "avg handle time by agent" chart.
2. **Disposition spike** — week 3 of the window skews heavily toward `fraud_flagged` /
   `escalated_to_supervisor`, simulating a fraud wave that pops on a time-series.
3. **Channel mix** — Tier 1 leans chat, Tier 2 leans voice (matches real orgs).

The seeder prints a summary of these insights at the end so they're easy to demo.

### Error handling (see `src/apiClient.js`)
- **Auth errors (401/403):** fail fast with a clear message — no pointless retries before a demo.
- **Rate limits (429):** honor the `Retry-After` header; otherwise exponential backoff + jitter.
- **Network/5xx/timeouts:** retried with capped exponential backoff; requests are also
  timeout-bounded via `AbortController`.
- **Per-record resilience:** one failed conversation is logged and skipped, not fatal.
- **Preflight check:** verifies connectivity + auth before doing any work.
- **Idempotency:** existing agents are reused by name so re-runs don't duplicate.

### Configuration
Via CLI flags or env (`.env.example`). CLI wins over env wins over defaults.

| Flag | Env | Default | Meaning |
|------|-----|---------|---------|
| `--base-url` | `API_BASE_URL` | `https://demo-api.example.com/v1` | API base URL |
| `--token` | `API_TOKEN` | `demo_token_12345` | Bearer token |
| `--conversations` | `SEED_NUM_CONVERSATIONS` | `24` | # conversations |
| `--days` | `SEED_DAYS_WINDOW` | `30` | window length |
| `--dry-run` | `DRY_RUN=1` | off | print payloads, no network |
| `--strict-schema` | `SEED_STRICT_SCHEMA=1` | off | omit non-spec fields (`created_at`, `handle_time_seconds`) |
| `--verify` | `SEED_VERIFY=1` | off | re-query the API after seeding and print counts |
| `--anchor-date` | `SEED_ANCHOR_DATE` | now | fixed `YYYY-MM-DD` for reproducible timestamps |

### Compatibility & reproducibility knobs
- **`--strict-schema`** sends *only* the fields in the exercise's API spec
  (`agent_id, customer_name, channel, transcript, tags, disposition`), so the
  seeder still works if a server rejects unknown fields. By default we also send
  `created_at` (needed for the 30-day window) and `handle_time_seconds` (drives
  the AHT insight); most CRMs accept these.
- **`--verify`** runs `GET /agents` + `GET /conversations` after seeding and
  prints the counts, so an SE gets a one-line "it's actually there" confirmation.
- **`--anchor-date 2026-07-02`** pins the window's end date; combined with the
  seeded PRNG, the same command reproduces byte-identical demo data — great for
  tests and repeatable demos.

### The bundled mock server
`src/mockServer.js` is a dependency-free implementation of every endpoint in the spec. It
also **rejects bad tokens (401)** and **randomly returns 429** on ~8% of writes so you can
*see* the client's retry/backoff working (disable with `MOCK_FLAKY=0`). This makes the whole
Task 1 flow runnable without the fictional hosted API.

---

## Task 2 — Troubleshooting & Environment Triage

- **`docs/task2-triage.md`** — structured runbook: prioritized diagnostic steps, 3 ranked
  root causes with remediations, a 30-minute fallback plan, and an SE communication timeline.
- **`docs/task2-diagnostic-queries.sql`** — runnable Postgres queries to verify data
  existence, detect mismatched/orphaned `vertical_id` assignments, and identify recent changes.

**Headline diagnosis:** *200-OK-but-empty* + *wrong vertical's agents* points squarely at a
**vertical/tenant scoping problem** (wrong context on the token/dashboard), not data loss.

---

## Task 3 — Tooling & Automation Design

**`docs/task3-tooling-design.md`** — a one-page design for **`demoforge`**, a config-driven
CLI that turns a small YAML "demo profile" into a branded, vertical-appropriate, correctly
distributed demo environment (reusing the Task 1 generators). Covers UX, an ASCII architecture
diagram, key tradeoffs, and an extensibility model (templates-as-data, pluggable sinks &
insight plugins).

---

## Bonus — AI-Native Workflow

**`docs/bonus-ai-native-workflow.md`** + **`src/ai/generateTranscripts.js`** — a
provider-agnostic script that uses an LLM to generate realistic, validated transcript JSON,
with a clear split between *LLM-generated content* and *deterministic distributions/insights*.
Runs with or without an API key:

```bash
# With any OpenAI-compatible provider:
export OPENAI_API_KEY=sk-...
node src/ai/generateTranscripts.js --vertical retail --intent refund --count 3

# Without a key: deterministic offline fallback (still demonstrable)
node src/ai/generateTranscripts.js --vertical retail --intent fraud_review --count 2
```

---

## Design notes / why these choices
- **Zero dependencies** → nothing to install, no supply-chain risk, trivial to review and run.
- **Deterministic seeding** (seeded PRNG) → reproducible demo environments and reproducible bugs.
- **Separation of concerns** → transport (`apiClient`), data modeling (`data/*`), orchestration
  (`seed.js`) are independent and testable.
- **Built for SEs under time pressure** → clear logs, preflight checks, dry-run, idempotency,
  and a fallback story throughout.
- **Tested** → `npm test` covers data generation, config parsing, strict-schema body
  shaping, and the client's auth/rate-limit handling.

