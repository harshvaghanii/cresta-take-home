# Bonus — AI-Native Workflow

## What I built
A provider-agnostic script — [`src/ai/generateTranscripts.js`](../src/ai/generateTranscripts.js)
— that uses an LLM to generate **realistic, vertical-specific transcript snippets** as strict
JSON that drops straight into the Task 1 seeder's data layer.

```bash
export OPENAI_API_KEY=sk-...      # any OpenAI-compatible endpoint works
node src/ai/generateTranscripts.js --vertical retail --intent refund --count 3
```

It runs even **without** an API key (deterministic offline fallback), so the workflow is
demonstrable anywhere.

## Why this division of labor is effective
The insight is **what to hand to the LLM vs. what to keep deterministic**:

| Task | Owner | Why |
|------|-------|-----|
| Writing varied, natural, on-brand transcripts | **LLM** | Tedious, creative, high-variance — exactly where LLMs shine |
| Distributions, timestamps, the AHT outlier & fraud spike | **Deterministic code** | Must be *exact* and reproducible; "creativity" here would break the demo insight |
| Validating/structuring output | **Code (schema check)** | Keeps a human-trustable contract; bad LLM output is rejected, not shipped |

This keeps the demo's *analytical story* precise while offloading the *content grind* — the
best of both.

## Prompt-engineering choices
- **Strict JSON schema in the system prompt** + `response_format: json_object` → output parses
  directly into `transcripts.js`, no scraping.
- **Schema validation after generation** (`validate()`) → we never seed malformed data; the
  LLM stays in a sandbox with a hard contract.
- **Low-ish temperature + explicit "vary the scenarios"** → natural but not repetitive.
- **Provider-agnostic base URL/model** → works with OpenAI, Azure, or a local model; no lock-in.

## Example prompt (the system message)
> You generate realistic contact-center transcript snippets for sales demos. Return ONLY valid
> JSON… 3–5 turns each, natural and specific to the vertical, no PII beyond a first name…

## How I'd extend this into an agentic workflow
An **MCP-style demo-prep agent** the SE talks to in natural language:

```
SE: "Set up a demo for Acme, a mid-size retailer, 60% chat, highlight long handle times."
         │
         ▼
  Agent plan:
   1. Pick the `retail` template.
   2. Call generateTranscripts (LLM) for each intent → validated JSON.
   3. Call the Task 1 seeder with channel_mix=0.6 chat + aht_outlier insight.
   4. Run the pre-demo health check (vertical + non-zero counts).
   5. Report: "Seeded 200 convos; Tom Becker AHT 2.1x — ready. Dashboard link: …"
```

Tools the agent would be given (as MCP servers / function tools):
- `generate_transcripts(vertical, intent, count)` → the script above.
- `seed_environment(profile)` → the Task 1 seeder.
- `run_healthcheck(env)` → the Task 2 prevention guardrail.

This turns a 30–45 min manual setup into a single natural-language request, with humans
approving the plan before it touches a shared environment.

