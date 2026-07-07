# Task 2 — Troubleshooting & Environment Triage

**Situation:** 9:15 AM, 45 minutes before a make-or-break demo for a large retailer.
**Symptoms reported by the SE:**
1. Dashboard shows **zero conversations** for the **Retail** vertical (loaded yesterday).
2. `GET /conversations` returns **200 OK** but the body is an **empty array**.
3. Agent list shows **Insurance** agents, not Retail.

The combination of *200-but-empty* + *wrong vertical's agents* is the key signal: the
API and DB are healthy, but **the request is being scoped to the wrong vertical**. This
points at a filtering / context problem, not data loss.

---

## 0. Mindset & clock management

- **Time-box to ~20 min of diagnosis**, then commit to a fix or the fallback.
- **Communicate immediately** (see §5) so the SE isn't blocked and can prep the customer.
- **Change one thing at a time** and re-test, so we don't mask the real cause.

---

## 1. Immediate diagnostic steps (first → second → third)

### First — reproduce and confirm the scope (2 min)
Confirm whether the API is truly empty or just empty *for this vertical/filter*.

```bash
BASE=https://demo-api.example.com/v1
TOKEN=demo_token_12345

# 1a. What does the dashboard's call actually return?
curl -s -H "Authorization: Bearer $TOKEN" "$BASE/conversations" | jq 'length'

# 1b. Explicitly ask for Retail (find the vertical id first) and without filters
curl -s -H "Authorization: Bearer $TOKEN" "$BASE/conversations?date_from=2000-01-01" | jq 'length'

# 1c. Who am I / what context is this token bound to?  (headers often reveal vertical)
curl -si -H "Authorization: Bearer $TOKEN" "$BASE/agents" | sed -n '1,20p'
```

**What I'm looking for:** Does *any* filter return data? If `GET /agents` returns Insurance
agents, the token/tenant context is almost certainly pinned to the **Insurance vertical**.

### Second — check the data actually exists in Postgres (3 min)
Rule out "the load silently failed yesterday." (See `task2-diagnostic-queries.sql`.)

```sql
-- Do Retail conversations exist at all, regardless of API scoping?
SELECT v.name, count(*) 
FROM conversations c JOIN verticals v ON v.id = c.vertical_id
GROUP BY v.name;
```

If Retail rows exist in the DB but not via the API → **filtering/scoping bug** (most likely).
If Retail rows are missing → **the seed load failed or targeted the wrong vertical**.

### Third — inspect *how* the dashboard is scoping the request (3 min)
- Check the dashboard's environment/config: `vertical_id`, `tenant_id`, `API_TOKEN`, `BASE_URL`.
- Diff against a known-good config. Look for a stale value from a previous Insurance demo.
- Check what changed since "yesterday": recent deploys, config edits, token rotation,
  someone else reusing the shared environment.

```bash
# What vertical is the dashboard configured to hit?
grep -Ri "vertical\|tenant\|token\|base_url" .env config/ 2>/dev/null
```

---

## 2. Root causes, ranked by likelihood

### #1 (Most likely) — Wrong vertical/tenant context on the token or dashboard config
The token or dashboard is scoped to **Insurance**. That single fact explains **all three**
symptoms at once: empty Retail conversations, 200 OK (query is valid, just filtered), and
Insurance agents showing up.

- **Remediation:**
  - Point the dashboard/token at the Retail vertical (`vertical_id`/`tenant_id`), or issue a
    Retail-scoped token. Reload the dashboard.
  - Verify: `GET /agents` now returns Retail agents and `GET /conversations` is non-empty.
  - Likely a leftover config from a prior Insurance demo on a shared environment.

### #2 — Data was seeded under the wrong `vertical_id` (or `vertical_id` is NULL)
The load ran, but rows were attached to Insurance's id (or none), so a correctly-scoped
Retail query legitimately finds nothing.

- **Remediation:**
  - Confirm with the SQL in §Second and `task2-diagnostic-queries.sql`.
  - Re-map the affected rows to the Retail vertical id, or re-run the seed with the correct
    `vertical_id`. Example fix:
    ```sql
    UPDATE conversations SET vertical_id = (SELECT id FROM verticals WHERE name='Retail')
    WHERE created_at::date = CURRENT_DATE - 1 AND vertical_id IS DISTINCT FROM
          (SELECT id FROM verticals WHERE name='Retail');
    ```

### #3 — Stale cache / read replica lag / wrong environment (staging vs prod)
The dashboard reads a cached or replica dataset that predates yesterday's load, or the SE
loaded data into a different environment than the dashboard reads from.

- **Remediation:**
  - Bust the dashboard cache / hard refresh; confirm API `BASE_URL` matches the environment
    that was seeded.
  - Check replica lag; hit the primary directly to compare counts.
  - If environments are mismatched, re-run the seed against the environment the dashboard uses.

*(Lower-probability also-rans: date-range filter excluding "today" due to a timezone bug;
`active=false` agents filtered out; RLS/permission policy on the token. The §1 checks will
surface these quickly.)*

---

## 3. Fallback plan (if not fixed within ~30 min)

1. **Re-seed a clean Retail dataset now** using the Task 1 seeder pointed at the correct
   vertical — it's deterministic and finishes in seconds:
   ```bash
   node src/seed.js --base-url $BASE --token <retail_scoped_token>
   ```
2. **Use a pre-baked backup environment.** Keep a known-good Retail demo tenant on standby
   for exactly this scenario; switch the dashboard to it.
3. **Run the demo on local mock data / screenshots.** Worst case, demo against the bundled
   mock server or a recorded walkthrough so the story still lands while we fix prod in parallel.
4. **Reframe the narrative:** lead with the parts of the demo that are working (agent
   assist, live transcription) while data scoping is corrected in the background.

---

## 4. What I'd communicate to the SE, and when

- **T+2 min (immediately):**
  > "On it. Early read: the API and data look healthy — this smells like the environment is
  > scoped to the *Insurance* vertical instead of Retail (that's why you see Insurance agents
  > and empty Retail conversations). Diagnosing now; I'll have an answer or a fallback in 15."

- **T+15 min (status):** Confirmed root cause + ETA, or "moving to fallback B (backup Retail
  tenant) so you're guaranteed a working demo."

- **T+25 min (go/no-go):** "Fixed and verified — here's the dashboard with Retail data," **or**
  "Use the backup tenant `retail-demo-2`; identical dataset, verified working."

- **After the demo:** Short written post-mortem + a guardrail (see below) so this can't recur.

**Prevention follow-up:** add a pre-demo **health check script** that asserts the dashboard's
vertical, expected agent names, and non-zero conversation count before every demo.

---

## 5. Companion SQL

See [`task2-diagnostic-queries.sql`](./task2-diagnostic-queries.sql) for the exact queries to
verify data existence, detect mismatched vertical assignments, and spot recent changes.

