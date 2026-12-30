// Casper provider standards (Alice/XCASPER, 2026-12-24):
// - at most 60 provider calls/minute globally (token bucket, 1 token/sec)
// - at most 4 provider calls in flight
// - at most 2 retries per logical call, backoff 2s then 5s
// - cache TTLs: search 10m, detail 1h, play 5m, captions/subtitles 1d
// - provider API endpoints: /api/search, /api/detail, /api/play only
//   (no /api/captions; subtitles come from /api/play data.subtitles;
//   the stream URL returned by /api/play is delivery, not an API call)
// - no prewarm; health probes at most once per 5 minutes
// Attribution wording/placement and the TECH SPACE KE fallback are
// pending Casper clarification: neither is implemented here.
export const CASPER_LIMITS = Object.freeze({
  ratePerMinute: 60,
  maxConcurrent: 4,
  retryDelaysMs: Object.freeze([2_000, 5_000]),
  cacheTtlMs: Object.freeze({
    search: 10 * 60_000,
    detail: 60 * 60_000,
    play: 5 * 60_000,
    captions: 24 * 60 * 60_000,
  }),
  healthProbeIntervalMs: 5 * 60_000,
  endpoints: Object.freeze(["/api/search", "/api/detail", "/api/play"]),
});

// Documented error format for provider failures surfaced to clients:
// { ok:false, error:"<human message>", code:"provider_<kind>",
//   endpoint:"search|detail|play|stream|subtitles", status:<http>,
//   retryAfterSeconds:<n> }
export function providerErrorBody({ endpoint = "play", status = 502, code = "provider_unavailable", message = "The provider is temporarily unavailable.", retryAfterSeconds = 30 } = {}) {
  return { ok: false, error: message, code, endpoint, status, retryAfterSeconds };
}

export class ProviderGate {
  constructor({ ratePerMinute = CASPER_LIMITS.ratePerMinute, maxConcurrent = CASPER_LIMITS.maxConcurrent, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    this.capacity = ratePerMinute;
    this.tokens = ratePerMinute;
    this.refillPerMs = ratePerMinute / 60_000;
    this.maxConcurrent = maxConcurrent;
    this.active = 0;
    this.now = now;
    this.sleep = sleep;
    this.lastRefill = now();
    this.queue = [];
    this.calls = 0;
  }
  refill() {
    const t = this.now();
    this.tokens = Math.min(this.capacity, this.tokens + (t - this.lastRefill) * this.refillPerMs);
    this.lastRefill = t;
  }
  async acquire() {
    // FIFO queue: a caller waits for both a token and a concurrency slot,
    // so the upstream never sees >60 starts/min or >4 in flight.
    return new Promise((resolve) => {
      this.queue.push(resolve);
      this.pump();
    });
  }
  pump() {
    this.refill();
    while (this.queue.length && this.active < this.maxConcurrent && this.tokens >= 1) {
      this.tokens -= 1;
      this.active += 1;
      this.calls += 1;
      const resolve = this.queue.shift();
      let released = false;
      resolve(() => {
        if (released) return;
        released = true;
        this.active = Math.max(0, this.active - 1);
        this.pump();
      });
    }
    if (this.queue.length && this.active < this.maxConcurrent && this.tokens < 1) {
      const waitMs = Math.ceil((1 - this.tokens) / this.refillPerMs);
      this.sleep(waitMs).then(() => this.pump());
    }
  }
  snapshot() {
    this.refill();
    return { calls: this.calls, active: this.active, queued: this.queue.length, tokens: Math.floor(this.tokens) };
  }
}

export const providerGate = new ProviderGate();

// Run one logical provider call through the gate with at most 2 retries
// (backoff 2s, then 5s). `attempt` performs a single upstream call and
// may return a Response-like value; `shouldRetry(value)` decides whether
// a returned value is retryable (e.g. HTTP 429/5xx). Thrown errors are
// retryable unless `retryableError(error)` returns false. Each attempt
// consumes a rate token and a concurrency slot; the slot is released
// between retries so backoff never holds provider concurrency.
export async function withProviderCall(attempt, { gate = providerGate, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), shouldRetry = () => false, retryableError = () => true, onRetry = null } = {}) {
  let lastError;
  for (let i = 0; i <= CASPER_LIMITS.retryDelaysMs.length; i += 1) {
    const release = await gate.acquire();
    try {
      const value = await attempt(i);
      if (i < CASPER_LIMITS.retryDelaysMs.length && shouldRetry(value)) {
        release();
        onRetry?.(i, value);
        await sleep(CASPER_LIMITS.retryDelaysMs[i]);
        continue;
      }
      return { value, release };
    } catch (error) {
      release();
      lastError = error;
      if (i >= CASPER_LIMITS.retryDelaysMs.length || !retryableError(error)) throw error;
      onRetry?.(i, error);
      await sleep(CASPER_LIMITS.retryDelaysMs[i]);
    }
  }
  throw lastError;
}

// Convenience for JSON calls where the caller does not need to hold the
// concurrency slot while reading the body beyond the attempt itself.
export async function providerCall(attempt, options = {}) {
  const { value, release } = await withProviderCall(attempt, options);
  try { return value; } finally { release(); }
}

export const isRetryableStatus = (status) => status === 429 || status >= 500;
