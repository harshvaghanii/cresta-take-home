#!/usr/bin/env node
import http from 'node:http';
import { randomUUID } from 'node:crypto';

/**
 * A tiny, dependency-free mock of the CRM/contact-center API described in the
 * exercise. It exists so the seed script is *actually runnable* end-to-end
 * without the (fictional) hosted API.
 *
 * Extras that make the seeder's resilience visible:
 *   - Rejects requests without the correct Bearer token (401).
 *   - Randomly returns 429 (with Retry-After) on ~8% of writes to exercise the
 *     client's rate-limit backoff. Disable with MOCK_FLAKY=0.
 */

const PORT = Number(process.env.MOCK_PORT) || 4000;
const TOKEN = process.env.API_TOKEN || 'demo_token_12345';
const FLAKY = process.env.MOCK_FLAKY !== '0';

const db = { agents: [], conversations: [] };

function send(res, status, body) {
  const payload = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => resolve(data ? JSON.parse(data) : {}));
  });
}

function matchDate(created, from, to) {
  if (from && new Date(created) < new Date(from)) return false;
  if (to && new Date(created) > new Date(to)) return false;
  return true;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname.replace(/^\/v1/, '');
  const q = Object.fromEntries(url.searchParams);

  // --- Auth ---
  const auth = req.headers.authorization || '';
  if (auth !== `Bearer ${TOKEN}`) {
    return send(res, 401, { error: 'unauthorized', message: 'Missing or invalid Bearer token' });
  }

  // --- Simulated rate limiting on writes ---
  const isWrite = req.method === 'POST' || req.method === 'PUT' || req.method === 'DELETE';
  if (FLAKY && isWrite && Math.random() < 0.08) {
    res.setHeader('Retry-After', '1');
    return send(res, 429, { error: 'rate_limited', message: 'Slow down' });
  }

  try {
    // GET /agents
    if (req.method === 'GET' && path === '/agents') {
      return send(res, 200, db.agents);
    }
    // POST /agents
    if (req.method === 'POST' && path === '/agents') {
      const body = await readBody(req);
      const agent = { id: db.agents.length + 1, ...body, active: true };
      db.agents.push(agent);
      return send(res, 201, agent);
    }
    // PUT /agents/:id
    const agentMatch = path.match(/^\/agents\/(.+)$/);
    if (req.method === 'PUT' && agentMatch) {
      const id = Number(agentMatch[1]);
      const agent = db.agents.find((a) => a.id === id);
      if (!agent) return send(res, 404, { error: 'not_found' });
      Object.assign(agent, await readBody(req));
      return send(res, 200, agent);
    }
    // GET /conversations
    if (req.method === 'GET' && path === '/conversations') {
      let items = db.conversations;
      if (q.status) items = items.filter((c) => c.disposition === q.status);
      if (q.agent_id) items = items.filter((c) => String(c.agent_id) === String(q.agent_id));
      items = items.filter((c) => matchDate(c.created_at, q.date_from, q.date_to));
      return send(res, 200, items);
    }
    // POST /conversations
    if (req.method === 'POST' && path === '/conversations') {
      const body = await readBody(req);
      const convo = { id: randomUUID(), created_at: new Date().toISOString(), ...body };
      db.conversations.push(convo);
      return send(res, 201, convo);
    }
    // DELETE /conversations/:id
    const convoMatch = path.match(/^\/conversations\/(.+)$/);
    if (req.method === 'DELETE' && convoMatch) {
      const id = convoMatch[1];
      const before = db.conversations.length;
      db.conversations = db.conversations.filter((c) => String(c.id) !== id);
      return send(res, before === db.conversations.length ? 404 : 204, undefined);
    }
    // GET /metrics
    if (req.method === 'GET' && path === '/metrics') {
      const groupBy = q.group_by || 'disposition';
      const buckets = {};
      for (const c of db.conversations) {
        const key = groupBy === 'agent' ? c.agent_id : groupBy === 'channel' ? c.channel : c.disposition;
        buckets[key] = buckets[key] || { count: 0, total_aht: 0 };
        buckets[key].count++;
        buckets[key].total_aht += c.handle_time_seconds || 0;
      }
      const result = Object.entries(buckets).map(([k, v]) => ({
        group: k,
        count: v.count,
        avg_handle_time: Math.round(v.total_aht / v.count),
      }));
      return send(res, 200, { group_by: groupBy, metrics: result });
    }

    return send(res, 404, { error: 'not_found', path });
  } catch (err) {
    return send(res, 500, { error: 'internal', message: err.message });
  }
});

server.listen(PORT, () => {
  console.log(`Mock CRM API listening on http://localhost:${PORT}/v1`);
  console.log(`  Token: ${TOKEN}`);
  console.log(`  Flaky mode (429 simulation): ${FLAKY ? 'ON' : 'OFF'}`);
});

