import assert from 'node:assert/strict';
import test from 'node:test';

import { loadConfig } from '../src/config.js';
import { AGENTS, TEAMS } from '../src/data/agents.js';
import { generateConversations } from '../src/data/conversations.js';
import { ApiClient, ApiError } from '../src/apiClient.js';
import { toRequestBody } from '../src/seed.js';

const FIXED_ANCHOR = Date.parse('2026-07-02T12:00:00Z');

/** AGENTS with fake server-assigned ids, as the seeder would have after creation. */
function agentsWithIds() {
  return AGENTS.map((a, i) => ({ ...a, id: i + 1 }));
}

test('agent roster: 5+ agents across 2 teams with distinct skills', () => {
  assert.ok(AGENTS.length >= 5, 'at least 5 agents');
  const teams = new Set(AGENTS.map((a) => a.team));
  assert.equal(teams.size, 2);
  assert.deepEqual([...teams].sort(), [TEAMS.TIER2, TEAMS.TIER1].sort());
  for (const a of AGENTS) {
    assert.ok(Array.isArray(a.skills) && a.skills.length >= 3, `${a.name} has a real skill set`);
  }
  // Skill sets should not all be identical.
  const distinct = new Set(AGENTS.map((a) => a.skills.slice().sort().join(',')));
  assert.ok(distinct.size >= 4, 'skill sets are varied across agents');
});

test('generateConversations: count, channels, and 30-day spread', () => {
  const convos = generateConversations(agentsWithIds(), {
    numConversations: 24,
    daysWindow: 30,
    anchorMs: FIXED_ANCHOR,
  });

  assert.equal(convos.length, 24);

  const channels = new Set(convos.map((c) => c.channel));
  assert.ok(channels.has('voice') && channels.has('chat'), 'both channels present');

  const days = new Set(convos.map((c) => c.created_at.slice(0, 10)));
  assert.ok(days.size >= 10, 'conversations spread across many days');

  // All timestamps fall inside the 30-day window ending at the anchor.
  const windowStart = FIXED_ANCHOR - 31 * 24 * 60 * 60 * 1000;
  for (const c of convos) {
    const t = Date.parse(c.created_at);
    assert.ok(t <= FIXED_ANCHOR && t >= windowStart, 'timestamp within window');
  }
});

test('generateConversations: Tom Becker is the handle-time outlier (baked-in insight)', () => {
  const convos = generateConversations(agentsWithIds(), {
    numConversations: 60,
    daysWindow: 30,
    anchorMs: FIXED_ANCHOR,
  });

  const totals = new Map();
  for (const c of convos) {
    const cur = totals.get(c._agentRef) ?? { sum: 0, n: 0 };
    cur.sum += c.handle_time_seconds;
    cur.n += 1;
    totals.set(c._agentRef, cur);
  }
  const averages = [...totals.entries()].map(([ref, { sum, n }]) => [ref, sum / n]);
  averages.sort((a, b) => b[1] - a[1]);
  assert.equal(averages[0][0], 'tom', 'Tom has the highest average handle time');
});

test('generateConversations: fraud/escalation spike disposition appears', () => {
  const convos = generateConversations(agentsWithIds(), {
    numConversations: 40,
    daysWindow: 30,
    anchorMs: FIXED_ANCHOR,
  });
  const dispositions = new Set(convos.map((c) => c.disposition));
  assert.ok(
    dispositions.has('fraud_flagged') || dispositions.has('escalated_to_supervisor'),
    'spike-related disposition present',
  );
});

test('generateConversations: deterministic for a fixed seed + anchor', () => {
  const a = generateConversations(agentsWithIds(), { numConversations: 24, daysWindow: 30, anchorMs: FIXED_ANCHOR });
  const b = generateConversations(agentsWithIds(), { numConversations: 24, daysWindow: 30, anchorMs: FIXED_ANCHOR });
  assert.deepEqual(
    a.map((c) => [c.created_at, c.disposition, c.channel]),
    b.map((c) => [c.created_at, c.disposition, c.channel]),
  );
});

test('loadConfig: CLI flags override, including strict/verify/anchor', () => {
  const cfg = loadConfig([
    '--base-url', 'https://example.test/v1',
    '--token', 'abc',
    '--conversations', '30',
    '--days', '14',
    '--dry-run',
    '--strict-schema',
    '--verify',
    '--anchor-date', '2026-07-02',
  ]);

  assert.equal(cfg.baseUrl, 'https://example.test/v1');
  assert.equal(cfg.token, 'abc');
  assert.equal(cfg.numConversations, 30);
  assert.equal(cfg.daysWindow, 14);
  assert.equal(cfg.dryRun, true);
  assert.equal(cfg.strictSchema, true);
  assert.equal(cfg.verify, true);
  assert.equal(cfg.anchorMs, Date.parse('2026-07-02T12:00:00Z'));
});

test('loadConfig: invalid anchor date is rejected', () => {
  assert.throws(() => loadConfig(['--anchor-date', 'not-a-date']), /Invalid --anchor-date/);
});

test('toRequestBody: strict mode omits non-spec fields', () => {
  const convo = {
    agent_id: 1,
    _agentRef: 'maya',
    customer_name: 'Ava Thompson',
    channel: 'chat',
    transcript: [{ speaker: 'agent', text: 'hi' }],
    tags: ['returns'],
    disposition: 'resolved',
    handle_time_seconds: 200,
    created_at: '2026-06-10T10:00:00.000Z',
  };

  const strict = toRequestBody(convo, true);
  assert.deepEqual(Object.keys(strict).sort(), [
    'agent_id', 'channel', 'customer_name', 'disposition', 'tags', 'transcript',
  ]);
  assert.equal(Object.hasOwn(strict, '_agentRef'), false);

  const full = toRequestBody(convo, false);
  assert.equal(full.handle_time_seconds, 200);
  assert.equal(full.created_at, '2026-06-10T10:00:00.000Z');
  assert.equal(Object.hasOwn(full, '_agentRef'), false);
});

test('ApiClient: auth errors (401) fail fast, no retries', async () => {
  let calls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
  };
  try {
    const client = new ApiClient({ baseUrl: 'https://example.test/v1', token: 'bad', maxRetries: 3 });
    await assert.rejects(
      () => client.listAgents(),
      (err) => err instanceof ApiError && err.status === 401,
    );
    assert.equal(calls, 1, 'no retries on auth failure');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('ApiClient: retries a 429 then succeeds', async () => {
  let calls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) {
      return new Response(JSON.stringify({ error: 'rate_limited' }), {
        status: 429,
        headers: { 'retry-after': '0' },
      });
    }
    return new Response(JSON.stringify([{ id: 1 }]), { status: 200 });
  };
  try {
    const client = new ApiClient({ baseUrl: 'https://example.test/v1', token: 'ok', maxRetries: 2 });
    const res = await client.listAgents();
    assert.deepEqual(res, [{ id: 1 }]);
    assert.equal(calls, 2, 'one retry then success');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

