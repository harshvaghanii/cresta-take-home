# Task 3 — Tooling & Automation Design: `demoforge`

## The problem
SEs repeatedly ask demo engineering for the same customizations before a prospect call:
1. **Terminology swaps** — industry-specific language (e.g. "policyholder" → "shopper",
   "claim" → "order").
2. **Branding** — company name / logo in seed data and the dashboard.
3. **Volume mix** — adjust conversation distribution to match a prospect's reported channel
   split, disposition mix, and daily volume.

Today this is manual, error-prone, and creates a bottleneck on one team right before
high-stakes demos.

## Proposal: `demoforge` — a config-driven demo generator
A single **CLI** (`demoforge`) that turns a small, declarative **demo profile** (YAML) into a
fully seeded, branded, vertical-appropriate demo environment. It wraps and generalizes the
Task 1 seeder.

### How an SE uses it
```bash
# 1. Start from a vertical template, customize interactively (or hand-edit the YAML)
demoforge init --vertical retail --out acme-retail.yaml

# 2. Preview what will be generated — no writes
demoforge preview acme-retail.yaml

# 3. Seed the environment (idempotent; safe to re-run)
demoforge apply acme-retail.yaml --env staging
```

A minimal profile the SE edits:
```yaml
company:      { name: "Acme Outfitters", logo: "acme.svg" }
vertical:     retail                 # selects terminology + persona pack
volume:
  conversations: 200
  window_days:   30
  channel_mix:   { voice: 0.4, chat: 0.6 }     # match prospect's reported mix
  disposition_mix:                             # optional overrides
    resolved: 0.55
    refund_issued: 0.15
insights:                                       # baked-in "demo moments"
  - { type: aht_outlier, agent: "auto" }
  - { type: disposition_spike, disposition: fraud_flagged, week: 3 }
overrides:                                       # ad-hoc terminology tweaks
  terminology: { "associate": "style advisor" }
```
The SE only touches a dozen lines; everything else comes from the vertical template.

## Architecture / flow

```
                       ┌───────────────────────────────────────────┐
   demo profile ─────► │                 demoforge CLI              │
   (acme-retail.yaml)  │                                            │
                       │  1. Load + validate profile (schema)       │
   vertical templates  │  2. Merge: template ⊕ profile ⊕ overrides  │
   ┌───────────────┐   │  3. Resolve terminology dictionary         │
   │ retail.yaml   │──►│  4. Generate agents + conversations        │◄── content
   │ insurance.yaml│   │     (reuses Task 1 generators)             │    generators
   │ banking.yaml  │   │  5. Apply branding tokens                  │
   └───────────────┘   │  6. Plan → preview / apply                 │
                       └───────────────┬───────────────────────────┘
                                       │ pluggable "sink" adapters
                       ┌───────────────┼───────────────────────────┐
                       ▼               ▼               ▼
                  REST API sink   Postgres sink    JSON/file sink
                  (Task 1 client) (direct seed)    (offline demo)
```

- **Templates** encapsulate a vertical's terminology, agent personas, skills, and realistic
  disposition set. Adding a vertical = adding one `*.yaml` template, no code change.
- **Generators** are the Task 1 modules (agents/conversations), parameterized by the merged
  config.
- **Sinks** are adapters so the same profile can target the live REST API, seed Postgres
  directly, or emit JSON for a fully offline demo.

## Key technical decisions & tradeoffs
- **Declarative config over code.** SEs get a safe, reviewable surface (YAML in git) instead
  of editing scripts. Tradeoff: less flexible than raw code — mitigated by the `overrides`
  escape hatch.
- **CLI first, UI later.** A CLI is fast to build, scriptable, and CI-friendly for regression
  demos. A thin web form generating the YAML can come later for non-technical SEs. Tradeoff:
  higher initial friction vs. much faster delivery.
- **Deterministic, seeded generation.** Reproducible environments (same seed → same data) so
  demos are stable and bugs are reproducible. Tradeoff: needs care to still feel "random."
- **Preview/plan before apply** (Terraform-style). Prevents surprises against shared
  environments; makes changes auditable.
- **Idempotent apply.** Re-running reconciles rather than duplicating, so SEs can iterate.
- **Templates as data, not code.** Keeps the extensibility model open to non-engineers.

## Extensibility for new verticals / customization types
- **New vertical:** drop in `templates/<vertical>.yaml` (terminology dict, persona pack,
  disposition set). Validated against a JSON schema; auto-discovered by the CLI.
- **New customization type:** the profile is schema-versioned; new keys (e.g. `sentiment_mix`,
  `languages`) are added as optional, backward-compatible fields with their own generator
  module.
- **New insight patterns:** `insights[]` is a plugin registry — each `type` maps to a small
  strategy function, so adding "handle-time-improvement-over-time" is one new module.
- **New destination:** implement the `sink` interface (`upsertAgents`, `upsertConversations`)
  to support a new platform without touching generation logic.

## Scope guardrails (what I'd *not* build first)
No web UI, no auth/multi-tenant management, no scheduling — v1 is a CLI + templates + the two
sinks (REST, JSON). That covers ~90% of the recurring asks and ships in days, not weeks.

