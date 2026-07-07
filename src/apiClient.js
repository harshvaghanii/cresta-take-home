import { log } from './logger.js';

/**
 * Error type that carries HTTP context so callers can branch on status.
 */
export class ApiError extends Error {
  constructor(message, { status, body, cause } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
    this.cause = cause;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * A small, resilient REST client tailored to the mock CRM API.
 *
 * Resilience features (the interesting bit for "REST fluency"):
 *   - Bearer auth on every request.
 *   - Automatic retry with exponential backoff + jitter for transient
 *     failures (network errors, 429, 5xx).
 *   - Respects the `Retry-After` header on 429 rate limits.
 *   - Fails fast (no retry) on non-transient 4xx like 401/403/400 — retrying
 *     an auth error just wastes time before a demo.
 *   - A `dryRun` mode that logs the intended request instead of sending it,
 *     so the script is safe to run against a real environment while iterating.
 */
export class ApiClient {
  constructor({ baseUrl, token, dryRun = false, maxRetries = 4, timeoutMs = 15000 }) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.token = token;
    this.dryRun = dryRun;
    this.maxRetries = maxRetries;
    this.timeoutMs = timeoutMs;
  }

  #url(path, query) {
    const url = new URL(`${this.baseUrl}${path}`);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
      }
    }
    return url.toString();
  }

  #isTransient(status) {
    return status === 429 || (status >= 500 && status <= 599);
  }

  #backoffMs(attempt, retryAfterSeconds) {
    if (retryAfterSeconds) return retryAfterSeconds * 1000;
    const base = Math.min(1000 * 2 ** attempt, 8000); // 1s,2s,4s,8s cap
    const jitter = Math.floor(Math.random() * 250);
    return base + jitter;
  }

  async request(method, path, { query, body } = {}) {
    const url = this.#url(path, query);

    if (this.dryRun) {
      if (method === 'GET') {
        // Don't touch the network in dry-run; return a benign empty result.
        log.info(`[dry-run] ${method} ${url}`);
        return path === '/metrics' ? { metrics: [] } : [];
      }
      log.info(`[dry-run] ${method} ${url} ${body ? JSON.stringify(body) : ''}`);
      // Return a plausible fake resource so downstream code keeps flowing.
      return { id: `dry_${Math.random().toString(36).slice(2, 8)}`, ...body };
    }

    let lastErr;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await fetch(url, {
          method,
          headers: {
            Authorization: `Bearer ${this.token}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        });

        const text = await res.text();
        const payload = text ? safeJson(text) : null;

        if (res.ok) return payload;

        // Non-2xx handling.
        if (res.status === 401 || res.status === 403) {
          throw new ApiError(
            `Auth failed (${res.status}). Check API_TOKEN / permissions.`,
            { status: res.status, body: payload },
          );
        }
        if (res.status === 400 || res.status === 404 || res.status === 422) {
          throw new ApiError(
            `Request rejected (${res.status}) for ${method} ${path}.`,
            { status: res.status, body: payload },
          );
        }

        if (this.#isTransient(res.status)) {
          const retryAfter = Number(res.headers.get('retry-after')) || 0;
          lastErr = new ApiError(`Transient error ${res.status}`, {
            status: res.status,
            body: payload,
          });
          if (attempt < this.maxRetries) {
            const wait = this.#backoffMs(attempt, retryAfter);
            log.warn(
              `${method} ${path} -> ${res.status}. Retry ${attempt + 1}/${this.maxRetries} in ${wait}ms`,
            );
            await sleep(wait);
            continue;
          }
        }

        throw new ApiError(`Unexpected ${res.status} for ${method} ${path}`, {
          status: res.status,
          body: payload,
        });
      } catch (err) {
        clearTimeout(timer);
        // Non-retryable ApiErrors bubble straight up.
        if (err instanceof ApiError && !this.#isTransient(err.status)) throw err;

        // Network / abort / DNS errors -> treat as transient.
        const isNetwork = err.name === 'AbortError' || err.name === 'TypeError' || err.code;
        if (isNetwork || (err instanceof ApiError && this.#isTransient(err.status))) {
          lastErr = err instanceof ApiError ? err : new ApiError(
            `Network error: ${err.message}`,
            { cause: err },
          );
          if (attempt < this.maxRetries) {
            const wait = this.#backoffMs(attempt);
            log.warn(
              `${method} ${path} network/transient failure (${err.message}). Retry ${attempt + 1}/${this.maxRetries} in ${wait}ms`,
            );
            await sleep(wait);
            continue;
          }
        }
        throw err;
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr ?? new ApiError(`Failed ${method} ${path} after ${this.maxRetries} retries`);
  }

  // Convenience wrappers mirroring the API spec.
  listAgents(query) {
    return this.request('GET', '/agents', { query });
  }
  createAgent(agent) {
    return this.request('POST', '/agents', { body: agent });
  }
  updateAgent(id, patch) {
    return this.request('PUT', `/agents/${id}`, { body: patch });
  }
  listConversations(query) {
    return this.request('GET', '/conversations', { query });
  }
  createConversation(conversation) {
    return this.request('POST', '/conversations', { body: conversation });
  }
  deleteConversation(id) {
    return this.request('DELETE', `/conversations/${id}`);
  }
  metrics(query) {
    return this.request('GET', '/metrics', { query });
  }
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

