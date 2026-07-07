import { INTENTS, INTENT_KEYS, customerNames } from './transcripts.js';

/**
 * Deterministic PRNG (mulberry32) so re-running the seed produces the same
 * demo dataset — important when an SE needs a stable, repeatable environment.
 */
function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const between = (rng, min, max) => min + rng() * (max - min);

/** Which conversation intents each agent skill unlocks. */
const SKILL_TO_INTENTS = {
  order_status: ['order_status', 'delivery_exception'],
  returns: ['return_request', 'price_match'],
  billing: ['refund', 'billing_dispute'],
  refunds: ['refund'],
  fraud: ['fraud_review'],
  de_escalation: ['billing_dispute'],
  technical: ['tech_issue'],
  loyalty: ['loyalty'],
};

function allowedIntents(agent) {
  const set = new Set();
  for (const skill of agent.skills) {
    (SKILL_TO_INTENTS[skill] || []).forEach((i) => set.add(i));
  }
  set.add('no_resolution'); // every agent can hit this generic outcome
  return [...set];
}

/**
 * Build the conversation dataset.
 *
 * Intentional data patterns (each is called out so a reviewer can find them):
 *  1) HANDLE-TIME OUTLIER — Tom Becker (profile.slowHandler) has a ~2x AHT
 *     multiplier, so he lights up any "avg handle time by agent" chart.
 *  2) DISPOSITION SPIKE — days 14–20 (week 3) skew heavily toward
 *     `fraud_flagged` / `escalated_to_supervisor`, simulating a fraud wave that
 *     a dashboard's time-series would show as an obvious spike.
 *  3) CHANNEL MIX — Tier 1 leans chat, Tier 2 leans voice, matching real orgs.
 */
export function generateConversations(agents, { numConversations, daysWindow, seed = 42, anchorMs = Date.now() }) {
  const rng = mulberry32(seed);
  const now = anchorMs;
  const dayMs = 24 * 60 * 60 * 1000;
  const conversations = [];

  for (let i = 0; i < numConversations; i++) {
    // Skew timestamps slightly toward recent days for realism, but cover the
    // whole window.
    const dayOffset = Math.floor(between(rng, 0, daysWindow));
    const inSpikeWeek = dayOffset >= 10 && dayOffset <= 16; // ~week 3 back from now

    const agent = weightedAgent(rng, agents, inSpikeWeek);
    const intent = chooseIntent(rng, agent, inSpikeWeek);
    const spec = INTENTS[intent];

    const channel = chooseChannel(rng, agent, spec);
    const customer = pick(rng, customerNames);

    // Handle time = base * agent multiplier * noise, in seconds.
    const noise = between(rng, 0.8, 1.3);
    const handleTime = Math.round(spec.baseAht * agent.profile.ahtMultiplier * noise);

    const createdAt = new Date(
      now - dayOffset * dayMs - Math.floor(between(rng, 0, dayMs)),
    ).toISOString();

    conversations.push({
      agent_id: agent.id,
      _agentRef: agent.ref, // internal only; stripped before POST
      customer_name: customer,
      channel,
      transcript: spec.turns(customer),
      tags: spec.tags,
      disposition: spec.disposition,
      // Extra metadata most CRMs accept; drives the AHT insight.
      handle_time_seconds: handleTime,
      created_at: createdAt,
    });
  }

  // Sort oldest -> newest so seeding order looks natural in an activity feed.
  conversations.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  return conversations;
}

function weightedAgent(rng, agents, inSpikeWeek) {
  // During the fraud spike, bias toward Tier 2 (fraud/escalation) agents.
  const weights = agents.map((a) => {
    if (inSpikeWeek && a.team === 'Tier 2 Escalations') return 3;
    return 1;
  });
  return weightedPick(rng, agents, weights);
}

function chooseIntent(rng, agent, inSpikeWeek) {
  const options = allowedIntents(agent);
  if (inSpikeWeek) {
    // Prefer fraud / dispute intents if this agent can handle them.
    const spikey = options.filter((i) => i === 'fraud_review' || i === 'billing_dispute');
    if (spikey.length && rng() < 0.7) return pick(rng, spikey);
  }
  return pick(rng, options);
}

function chooseChannel(rng, agent, spec) {
  const allowed = spec.channels;
  if (allowed.length === 1) return allowed[0];
  // Respect the agent's channel bias ~70% of the time.
  if (allowed.includes(agent.profile.channelBias) && rng() < 0.7) {
    return agent.profile.channelBias;
  }
  return pick(rng, allowed);
}

function weightedPick(rng, items, weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

export { INTENT_KEYS };

