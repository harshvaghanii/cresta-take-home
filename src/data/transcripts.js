/**
 * Realistic transcript snippets keyed by "intent". Each intent maps to a
 * disposition and a base handle time (seconds) so the generated data is
 * internally consistent (e.g. fraud cases naturally run longer than a quick
 * order-status check).
 *
 * Transcripts are stored as an array of turns: { speaker, text }. This mirrors
 * how most contact-center platforms model a conversation and plays nicely with
 * the JSONB `transcript` column in the Postgres schema.
 */

const customerNames = [
  'Ava Thompson', 'Liam Nguyen', 'Olivia Garcia', 'Noah Williams', 'Emma Johnson',
  'Mateo Rossi', 'Sophia Lee', 'Lucas Martin', 'Isabella Brown', 'Ethan Davis',
  'Mia Wilson', 'Amir Hassan', 'Chloe Anderson', 'Daniel Kim', 'Grace Miller',
  'Henry Clark', 'Zoe Walker', 'Ryan Patel', 'Nora Evans', 'Leo Murphy',
  'Hannah Scott', 'Victor Ortiz', 'Lily Adams', 'Owen Reed',
];

/**
 * intent -> template. `channels` restricts where the intent can occur;
 * `baseAht` is the pre-multiplier handle time in seconds.
 */
export const INTENTS = {
  order_status: {
    disposition: 'resolved',
    tags: ['order_status', 'self_service_eligible'],
    baseAht: 180,
    channels: ['voice', 'chat'],
    turns: (name) => [
      { speaker: 'customer', text: `Hi, I placed order #48213 three days ago and it still says processing.` },
      { speaker: 'agent', text: `Thanks for reaching out, ${name.split(' ')[0]}. Let me pull that up for you.` },
      { speaker: 'agent', text: `Your order shipped this morning — tracking shows delivery by Thursday.` },
      { speaker: 'customer', text: `Oh great, thank you!` },
    ],
  },
  return_request: {
    disposition: 'order_replaced',
    tags: ['returns', 'exchange'],
    baseAht: 300,
    channels: ['voice', 'chat'],
    turns: (name) => [
      { speaker: 'customer', text: `The sweater I got is the wrong size, I need a medium instead of a large.` },
      { speaker: 'agent', text: `No problem — I can set up a free exchange. I've emailed a prepaid return label.` },
      { speaker: 'customer', text: `Perfect, appreciate it.` },
    ],
  },
  price_match: {
    disposition: 'price_matched',
    tags: ['pricing', 'price_match', 'retention'],
    baseAht: 240,
    channels: ['voice', 'chat'],
    turns: (name) => [
      { speaker: 'customer', text: `I found the same jacket $20 cheaper at another store — do you price match?` },
      { speaker: 'agent', text: `We do, ${name.split(' ')[0]}. I've verified their price and applied the match to your order.` },
      { speaker: 'customer', text: `Awesome, thanks for saving me the trip.` },
    ],
  },
  delivery_exception: {
    disposition: 'reshipment_arranged',
    tags: ['shipping', 'delivery', 'logistics'],
    baseAht: 300,
    channels: ['voice', 'chat'],
    turns: (name) => [
      { speaker: 'customer', text: `Tracking says my package was delivered but it's not here.` },
      { speaker: 'agent', text: `I'm sorry about that. I've opened a carrier investigation and queued a free reshipment.` },
      { speaker: 'agent', text: `You'll get new tracking within 24 hours — no charge for the replacement.` },
      { speaker: 'customer', text: `Thanks, that's a relief.` },
    ],
  },
  refund: {
    disposition: 'refund_issued',
    tags: ['billing', 'refund'],
    baseAht: 360,
    channels: ['voice', 'chat'],
    turns: (name) => [
      { speaker: 'customer', text: `I was charged twice for the same order, can you refund the duplicate?` },
      { speaker: 'agent', text: `I see the duplicate authorization. I've issued a refund of $64.99 to your card.` },
      { speaker: 'customer', text: `How long until it shows up?` },
      { speaker: 'agent', text: `Typically 3–5 business days.` },
    ],
  },
  billing_dispute: {
    disposition: 'escalated_to_supervisor',
    tags: ['billing', 'dispute'],
    baseAht: 540,
    channels: ['voice'],
    turns: (name) => [
      { speaker: 'customer', text: `This is the third time I've called about this charge and nobody fixed it!` },
      { speaker: 'agent', text: `I completely understand the frustration. Let me loop in my supervisor to make this right.` },
      { speaker: 'agent', text: `I'm escalating this to our billing lead who can approve the adjustment directly.` },
    ],
  },
  fraud_review: {
    disposition: 'fraud_flagged',
    tags: ['fraud', 'security'],
    baseAht: 660,
    channels: ['voice'],
    turns: (name) => [
      { speaker: 'customer', text: `There are three orders on my account I never placed.` },
      { speaker: 'agent', text: `I'm sorry to hear that. For your security I've frozen the account and flagged those orders.` },
      { speaker: 'agent', text: `I've opened a fraud case and will cancel the unauthorized orders now.` },
      { speaker: 'customer', text: `Thank you, that's a relief.` },
    ],
  },
  loyalty: {
    disposition: 'resolved',
    tags: ['loyalty', 'rewards'],
    baseAht: 150,
    channels: ['chat'],
    turns: (name) => [
      { speaker: 'customer', text: `How many points do I need for the $20 reward?` },
      { speaker: 'agent', text: `You're at 1,750 points — just 250 more for the $20 reward!` },
    ],
  },
  tech_issue: {
    disposition: 'callback_scheduled',
    tags: ['technical', 'app'],
    baseAht: 420,
    channels: ['voice', 'chat'],
    turns: (name) => [
      { speaker: 'customer', text: `The app crashes every time I try to check out.` },
      { speaker: 'agent', text: `Thanks for flagging. Our mobile team is aware — I'll schedule a callback once the fix ships.` },
    ],
  },
  no_resolution: {
    disposition: 'no_resolution',
    tags: ['general', 'follow_up_needed'],
    baseAht: 240,
    channels: ['voice', 'chat'],
    turns: (name) => [
      { speaker: 'customer', text: `I still haven't gotten the store credit you promised last week.` },
      { speaker: 'agent', text: `I don't see it applied yet — I'll file a ticket, but I can't resolve it on this contact.` },
    ],
  },
};

export const INTENT_KEYS = Object.keys(INTENTS);
export { customerNames };

