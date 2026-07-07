/**
 * Agent roster for a Retail contact-center demo.
 *
 * Design choices for demo realism:
 *   - 6 agents across 2 teams ("Tier 1 Support", "Tier 2 Escalations").
 *   - Distinct, believable skill sets per role (Tier 2 has fraud/de-escalation).
 *   - A stable `ref` key so conversations can reference agents before we know
 *     the server-assigned IDs.
 *   - `profile` metadata drives the *intentional data patterns* (see
 *     conversations.js) — e.g. `slowHandler` produces higher handle times.
 */

export const TEAMS = {
  TIER1: 'Tier 1 Support',
  TIER2: 'Tier 2 Escalations',
};

export const AGENTS = [
  {
    ref: 'maya',
    name: 'Maya Rodriguez',
    team: TEAMS.TIER1,
    skills: ['order_status', 'returns', 'chat'],
    profile: { channelBias: 'chat', ahtMultiplier: 1.0 },
  },
  {
    ref: 'james',
    name: 'James Chen',
    team: TEAMS.TIER1,
    skills: ['billing', 'order_status', 'voice'],
    profile: { channelBias: 'voice', ahtMultiplier: 0.9 },
  },
  {
    ref: 'sarah',
    name: 'Sarah Kim',
    team: TEAMS.TIER1,
    skills: ['returns', 'loyalty', 'chat', 'voice'],
    profile: { channelBias: 'chat', ahtMultiplier: 1.05 },
  },
  {
    ref: 'priya',
    name: 'Priya Patel',
    team: TEAMS.TIER2,
    skills: ['fraud', 'refunds', 'voice', 'de_escalation'],
    profile: { channelBias: 'voice', ahtMultiplier: 1.2 },
  },
  {
    ref: 'diego',
    name: 'Diego Alvarez',
    team: TEAMS.TIER2,
    skills: ['technical', 'loyalty', 'chat'],
    profile: { channelBias: 'chat', ahtMultiplier: 1.1 },
  },
  {
    // INTENTIONAL PATTERN: Tom is the clear outlier on handle time.
    // In a dashboard this surfaces as "one agent with notably higher AHT".
    ref: 'tom',
    name: 'Tom Becker',
    team: TEAMS.TIER2,
    skills: ['fraud', 'technical', 'voice'],
    profile: { channelBias: 'voice', ahtMultiplier: 2.1, slowHandler: true },
  },
];

