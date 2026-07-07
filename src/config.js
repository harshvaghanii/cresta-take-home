/**
 * Centralised configuration.
 *
 * Precedence (highest first):
 *   1. CLI flags        e.g. --base-url, --token, --conversations, --dry-run,
 *                            --strict-schema, --verify, --anchor-date
 *   2. Environment vars e.g. API_BASE_URL, API_TOKEN
 *   3. Hard defaults    (the values from the exercise spec)
 *
 * Keeping config in one place makes it trivial for an SE to point the
 * seeder at a different environment without touching business logic.
 */

const DEFAULTS = {
  baseUrl: 'https://demo-api.example.com/v1',
  token: 'demo_token_12345',
  numConversations: 24,
  daysWindow: 30,
  dryRun: false,
  strictSchema: false,
  verify: false,
};

/** Minimal, dependency-free CLI flag parser. Supports `--k v` and `--k=v` and boolean `--flag`. */
function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    if (key.includes('=')) {
      const [k, v] = key.split(/=(.*)/s);
      args[k] = v;
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      args[key] = argv[++i];
    } else {
      args[key] = true; // boolean flag
    }
  }
  return args;
}

function toInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

/** Parse a boolean-ish CLI/env value ("true"/true/"1" => true). */
function toBool(cliValue, envValue) {
  if (cliValue === true || cliValue === 'true') return true;
  if (envValue === '1' || envValue === 'true') return true;
  return false;
}

/**
 * Resolve the anchor timestamp (the "now" the 30-day window counts back from).
 * A fixed `--anchor-date YYYY-MM-DD` makes generated timestamps reproducible,
 * which is handy for deterministic demos and tests. Defaults to the real now.
 */
function resolveAnchorMs(value) {
  if (!value || value === true) return Date.now();
  const ms = Date.parse(`${value}T12:00:00Z`);
  if (Number.isNaN(ms)) {
    throw new Error(`Invalid --anchor-date "${value}" (expected YYYY-MM-DD).`);
  }
  return ms;
}

export function loadConfig(argv = process.argv.slice(2)) {
  const cli = parseArgs(argv);
  const env = process.env;

  return {
    baseUrl: cli['base-url'] || env.API_BASE_URL || DEFAULTS.baseUrl,
    token: cli['token'] || env.API_TOKEN || DEFAULTS.token,
    numConversations: toInt(
      cli['conversations'] ?? env.SEED_NUM_CONVERSATIONS,
      DEFAULTS.numConversations,
    ),
    daysWindow: toInt(cli['days'] ?? env.SEED_DAYS_WINDOW, DEFAULTS.daysWindow),
    dryRun:
      cli['dry-run'] === true ||
      cli['dry-run'] === 'true' ||
      env.DRY_RUN === '1' ||
      DEFAULTS.dryRun,
    // Omit fields not in the mock API spec (created_at, handle_time_seconds)
    // for maximum compatibility with a strict server implementation.
    strictSchema: toBool(cli['strict-schema'], env.SEED_STRICT_SCHEMA) || DEFAULTS.strictSchema,
    // Re-query the API after seeding and print counts as a sanity check.
    verify: toBool(cli['verify'], env.SEED_VERIFY) || DEFAULTS.verify,
    anchorMs: resolveAnchorMs(cli['anchor-date'] ?? env.SEED_ANCHOR_DATE),
  };
}

