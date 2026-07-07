#!/usr/bin/env node
/**
 * Bonus (AI-native workflow) — generate realistic, vertical-specific transcript
 * snippets with an LLM instead of hand-writing them.
 *
 * Why this is effective: the tedious, low-leverage part of demo data is writing
 * dozens of believable, on-brand conversations per vertical. An LLM produces
 * varied, natural transcripts in seconds; we keep humans in the loop by
 * validating structure and letting the deterministic generator handle
 * distributions/insights (which need to be exact, not "creative").
 *
 * Design:
 *  - Provider-agnostic: hits any OpenAI-compatible /chat/completions endpoint.
 *  - Requests STRICT JSON so output drops straight into src/data/transcripts.js.
 *  - Deterministic-friendly: low temperature + schema validation.
 *  - Zero-dependency + graceful offline fallback so it runs without a key.
 *
 * Usage:
 *   export OPENAI_API_KEY=sk-...            # or any compatible provider key
 *   node src/ai/generateTranscripts.js --vertical retail --intent refund --count 3
 */

import { loadConfig } from '../config.js';

const API_URL = process.env.LLM_BASE_URL || 'https://api.openai.com/v1/chat/completions';
const MODEL = process.env.LLM_MODEL || 'gpt-4o-mini';

function args() {
  const a = process.argv.slice(2);
  const get = (k, d) => {
    const i = a.indexOf(`--${k}`);
    return i >= 0 ? a[i + 1] : d;
  };
  return {
    vertical: get('vertical', 'retail'),
    intent: get('intent', 'refund'),
    count: Number(get('count', 3)),
  };
}

const SYSTEM_PROMPT = `You generate realistic contact-center transcript snippets for sales demos.
Return ONLY valid JSON, no prose. Schema:
{
  "intent": string,
  "disposition": string,
  "samples": [
    { "channel": "voice"|"chat",
      "turns": [ { "speaker": "customer"|"agent", "text": string } ] }
  ]
}
Rules: 3-5 turns each, natural and specific to the vertical, no PII beyond a first name,
concise agent language that reflects good CX. Vary the scenarios across samples.`;

function userPrompt({ vertical, intent, count }) {
  return `Vertical: ${vertical}
Intent: ${intent}
Generate ${count} distinct samples. Mix voice and chat channels where plausible.`;
}

async function callLLM(cfg) {
  const key = process.env.OPENAI_API_KEY || process.env.LLM_API_KEY;
  if (!key) return null; // triggers offline fallback

  const res = await fetch(API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: MODEL,
      temperature: 0.7,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt(cfg) },
      ],
    }),
  });

  if (!res.ok) {
    throw new Error(`LLM request failed: ${res.status} ${await res.text()}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? null;
}

/** Validate the LLM output matches our transcript schema before we trust it. */
function validate(parsed) {
  if (!parsed || !Array.isArray(parsed.samples)) throw new Error('missing samples[]');
  for (const s of parsed.samples) {
    if (!['voice', 'chat'].includes(s.channel)) throw new Error(`bad channel: ${s.channel}`);
    if (!Array.isArray(s.turns) || s.turns.length < 2) throw new Error('too few turns');
    for (const t of s.turns) {
      if (!['customer', 'agent'].includes(t.speaker)) throw new Error(`bad speaker: ${t.speaker}`);
      if (typeof t.text !== 'string' || !t.text.trim()) throw new Error('empty turn text');
    }
  }
  return parsed;
}

function offlineFallback({ vertical, intent, count }) {
  // Deterministic stand-in so the workflow is demonstrable without an API key.
  const sample = (channel) => ({
    channel,
    turns: [
      { speaker: 'customer', text: `[${vertical}] I have an issue related to ${intent}.` },
      { speaker: 'agent', text: `I can help with that — let me take a look at your account.` },
      { speaker: 'agent', text: `Done. I've resolved the ${intent} on my end.` },
    ],
  });
  return {
    intent,
    disposition: intent === 'refund' ? 'refund_issued' : 'resolved',
    samples: Array.from({ length: count }, (_, i) => sample(i % 2 ? 'chat' : 'voice')),
  };
}

async function main() {
  const cfg = args();
  loadConfig(); // reuse env plumbing
  let output;
  try {
    const raw = await callLLM(cfg);
    if (raw) {
      output = validate(JSON.parse(raw));
      console.error(`✓ Generated ${output.samples.length} sample(s) via LLM (${MODEL}).`);
    } else {
      output = offlineFallback(cfg);
      console.error('ℹ No OPENAI_API_KEY set — using deterministic offline fallback.');
    }
  } catch (err) {
    console.error(`⚠ LLM path failed (${err.message}); using offline fallback.`);
    output = offlineFallback(cfg);
  }
  // Emit JSON to stdout so it can be piped into files or the seeder.
  process.stdout.write(JSON.stringify(output, null, 2) + '\n');
}

main();

