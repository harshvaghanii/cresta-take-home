#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { log } from './logger.js';
import { ApiClient, ApiError } from './apiClient.js';
import { AGENTS } from './data/agents.js';
import { generateConversations } from './data/conversations.js';

/**
 * Seeds the demo environment:
 *   1. Verifies connectivity / auth up front (fail fast before a demo).
 *   2. Creates the agent roster (idempotent-ish: reuses existing by name).
 *   3. Generates + creates conversations with realistic distributions.
 *   4. Prints a summary of the *intentional insights* baked into the data.
 *
 * Every network call goes through ApiClient, which handles auth errors, 429
 * rate limits, 5xx and network failures with retry + backoff.
 */
async function main() {
  const cfg = loadConfig();
  log.step('Cresta demo seeder');
  log.info(`Target: ${cfg.baseUrl}`);
  log.info(
    `Config: ${cfg.numConversations} conversations over ${cfg.daysWindow} days` +
      (cfg.dryRun ? ' [DRY RUN]' : ''),
  );

  const api = new ApiClient({ baseUrl: cfg.baseUrl, token: cfg.token, dryRun: cfg.dryRun });

  // 1) Preflight: confirm we can reach the API and the token works.
  await preflight(api, cfg);

  // 2) Seed agents.
  log.step('Seeding agents');
  const agentsWithIds = await seedAgents(api);

  // 3) Seed conversations.
  log.step('Seeding conversations');
  const conversations = generateConversations(agentsWithIds, {
    numConversations: cfg.numConversations,
    daysWindow: cfg.daysWindow,
    anchorMs: cfg.anchorMs,
  });
  const created = await seedConversations(api, conversations, cfg);

  // 4) Report.
  printSummary(agentsWithIds, created);

  // 5) Optional post-seed verification against the live API.
  if (cfg.verify) await verify(api);

  log.success('Demo environment seeded successfully. 🎉');
}

async function preflight(api, cfg) {
  log.step('Preflight checks');
  if (cfg.dryRun) {
    log.info('Dry run enabled — skipping live connectivity check.');
    return;
  }
  try {
    const agents = await api.listAgents();
    const count = Array.isArray(agents) ? agents.length : (agents?.data?.length ?? 0);
    log.success(`Auth OK. API reachable (found ${count} existing agent(s)).`);
  } catch (err) {
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
      log.error('Authentication failed. Verify API_TOKEN and try again.');
    } else if (err instanceof ApiError) {
      log.error(`Preflight failed (HTTP ${err.status}). ${err.message}`);
    } else {
      log.error(`Preflight failed — could not reach ${cfg.baseUrl}. ${err.message}`);
    }
    log.warn('Tip: run against the bundled mock server:');
    log.warn('  npm run mock   # in one terminal');
    log.warn('  node src/seed.js --base-url http://localhost:4000/v1');
    process.exit(1);
  }
}

async function seedAgents(api) {
  // Reuse existing agents by name so re-runs don't create duplicates.
  let existing = [];
  try {
    const res = await api.listAgents();
    existing = Array.isArray(res) ? res : res?.data ?? [];
  } catch {
    existing = [];
  }
  const byName = new Map(existing.map((a) => [a.name, a]));

  const results = [];
  for (const agent of AGENTS) {
    const payload = { name: agent.name, team: agent.team, skills: agent.skills };
    let saved = byName.get(agent.name);
    if (saved) {
      log.info(`Agent exists, reusing: ${agent.name} (#${saved.id})`);
    } else {
      saved = await api.createAgent(payload);
      log.success(`Created agent: ${agent.name} [${agent.team}] (#${saved.id})`);
    }
    results.push({ ...agent, id: saved.id });
  }
  return results;
}

async function seedConversations(api, conversations, cfg = {}) {
  const created = [];
  let failures = 0;
  for (const [idx, convo] of conversations.entries()) {
    // Strip internal-only fields (and non-spec fields in strict mode) before sending.
    const body = toRequestBody(convo, cfg.strictSchema);
    try {
      const saved = await api.createConversation(body);
      created.push({ ...convo, id: saved.id });
      log.info(
        `(${idx + 1}/${conversations.length}) ${convo.channel.padEnd(5)} | ` +
          `${convo.disposition.padEnd(24)} | agent ${convo._agentRef} | ${convo.created_at.slice(0, 10)}`,
      );
    } catch (err) {
      failures++;
      log.error(`Failed to create conversation ${idx + 1}: ${err.message}`);
      // Keep going — one bad record shouldn't abort the whole seed.
    }
  }
  if (failures) log.warn(`${failures} conversation(s) failed to seed.`);
  return created;
}

/**
 * Build the POST /conversations request body from an internal conversation.
 * Always drops the internal `_agentRef`. In strict-schema mode it also omits
 * fields not listed in the exercise's API spec (`created_at`,
 * `handle_time_seconds`) so the seeder works against a strict server.
 */
export function toRequestBody(convo, strictSchema = false) {
  const { _agentRef, handle_time_seconds, created_at, ...spec } = convo;
  if (strictSchema) return spec; // agent_id, customer_name, channel, transcript, tags, disposition
  return { ...spec, handle_time_seconds, created_at };
}

/** Re-query the API after seeding and print counts as a sanity check. */
async function verify(api) {
  log.step('Verifying API state');
  try {
    const agentsRes = await api.listAgents();
    const convosRes = await api.listConversations();
    const agentCount = Array.isArray(agentsRes) ? agentsRes.length : (agentsRes?.data?.length ?? 0);
    const convoCount = Array.isArray(convosRes) ? convosRes.length : (convosRes?.data?.length ?? 0);
    log.success(`Verified: ${agentCount} agent(s), ${convoCount} conversation(s) via GET.`);
  } catch (err) {
    log.warn(`Verification skipped/failed: ${err.message}`);
  }
}

function printSummary(agents, conversations) {
  log.step('Seed summary & baked-in insights');

  const byAgent = new Map();
  const byDisposition = new Map();
  const byChannel = new Map();
  for (const c of conversations) {
    const a = byAgent.get(c._agentRef) ?? { count: 0, totalAht: 0 };
    a.count++;
    a.totalAht += c.handle_time_seconds;
    byAgent.set(c._agentRef, a);
    byDisposition.set(c.disposition, (byDisposition.get(c.disposition) ?? 0) + 1);
    byChannel.set(c.channel, (byChannel.get(c.channel) ?? 0) + 1);
  }

  console.log('\n  Avg handle time by agent (seconds):');
  for (const agent of agents) {
    const stats = byAgent.get(agent.ref);
    if (!stats) continue;
    const avg = Math.round(stats.totalAht / stats.count);
    const flag = agent.profile.slowHandler ? '   ← OUTLIER (baked-in insight)' : '';
    console.log(`    ${agent.name.padEnd(18)} ${String(avg).padStart(4)}s over ${stats.count} convos${flag}`);
  }

  console.log('\n  Conversations by disposition:');
  for (const [d, n] of [...byDisposition.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`    ${d.padEnd(24)} ${n}`);
  }

  console.log('\n  Conversations by channel:');
  for (const [ch, n] of byChannel.entries()) console.log(`    ${ch.padEnd(6)} ${n}`);

  console.log(
    '\n  Insights to demo:\n' +
      '    • Tom Becker shows a much higher average handle time than peers.\n' +
      '    • A fraud/escalation spike appears in week 3 of the 30-day window.\n' +
      '    • Tier 1 skews chat, Tier 2 skews voice.\n',
  );
}

// Only run when executed directly (`node src/seed.js`), so this module can be
// imported by tests without kicking off a live seed.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((err) => {
    log.error(`Fatal: ${err.stack || err.message}`);
    process.exit(1);
  });
}

export { main };

