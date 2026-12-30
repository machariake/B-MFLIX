// BMFlix first-party playback resolver.
//
// One endpoint the UI can always rely on: GET /api/playback/resolve
// aggregates the already-configured playback sources (primary provider
// and CINE backup candidate) in parallel with
// bounded timeouts, per-source circuit breakers, and a short cache with
// stale-if-error. Upstream failures never become a 502 for the UI: the
// response is always JSON 200 with ok/degraded/streams/sources so the
// player can show an honest state and retry. Only malformed requests
// (400) and wrong methods (405) are errors.
//
// Security: upstream hosts are fixed constants (no user-supplied URLs,
// no open proxy/SSRF), stream URLs are returned only as same-origin
// proxy paths via the existing provider sanitizer, and upstream host
// names / keys are never returned to the browser.
import { sanitizeProviderPlayback, lookupSubjectMeta, indexSubjects } from "./providerProxy.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { CASPER_LIMITS, ProviderGate, providerErrorBody, providerGate, providerCall, isRetryableStatus } from "./providerGate.mjs";

// Main provider + Alice/XCASPER-confirmed fallback (2026-12-24):
// space-tech-ke.xcasper.tech, same search/detail/play endpoints,
// sequential only when the main provider fails, same Casper limits.
const PROVIDER_ORIGINS = [
  { name: "provider", origin: "https://movieapi.xcasper.tech" },
  { name: "provider-fallback", origin: "https://space-tech-ke.xcasper.tech" },
];
const CINE_ORIGINS = ["https://cine.xcasper.tech", "https://cine.xspace-tech.eu.cc"];
const CINE_ALLOWED_HOSTS = new Set(["cine.xcasper.tech", "cine.xspace-tech.eu.cc"]);
const SUBTITLE_HOSTS = new Set(["movieapi.xcasper.tech", "space-tech-ke.xcasper.tech", "pbcdnw.aoneroom.com", "pbcdn.aoneroom.com", "cacdn.hakunaymatata.com"]);
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

// Polite mode (2026-12-24, provider RAM): upstream calls are the scarce
// resource. Provider first, backup only on provider failure, single-flight
// coalescing, long caches, long circuit-open, health probe at most 5min.
export const PLAYBACK_DEFAULTS = Object.freeze({
  upstreamTimeoutMs: 6000,
  cineSearchTimeoutMs: 5_000,
  cineSearchRounds: 1,
  cineCandidateCacheTtlMs: CASPER_LIMITS.cacheTtlMs.search,
  cineCandidateStaleTtlMs: 24 * 60 * 60_000, // stale-if-search-down only
  providerGraceMs: 0,
  degradedProviderGraceMs: 0,
  cacheTtlMs: CASPER_LIMITS.cacheTtlMs.play,
  degradedCacheTtlMs: 2 * 60_000,
  staleTtlMs: 30 * 60_000,
  circuitFailureThreshold: 2,
  circuitOpenMs: 5 * 60_000,
  healthProbeIntervalMs: CASPER_LIMITS.healthProbeIntervalMs,
  rateLimitPerMinute: 20,
  maxCacheEntries: 500,
});

const bad = (status, message) => Object.assign(new Error(message), { status });
const cleanTitle = (s) => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// Provider detail titles carry catalogue suffixes ("Lucifer S1-S6",
// "Show Season 1-6", "Title (Complete Series)") that break exact-title
// backup matching. Strip only trailing season/series decorations.
export function normalizePlaybackTitle(title) {
  let t = String(title || "").trim();
  const patterns = [
    /\s*[\[(]\s*(?:complete\s+series|full\s+series|all\s+seasons?)\s*[\])]\s*$/i,
    /\s*[-–—:]?\s*s\d{1,2}\s*[-–—]\s*s?\d{1,2}\s*$/i,
    /\s*[-–—:]?\s*seasons?\s*\d{1,2}\s*[-–—]\s*\d{1,2}\s*$/i,
    /\s*[-–—:]?\s*(?:complete\s+series|full\s+series|all\s+seasons?)\s*$/i,
    /\s*[-–—:]\s*season\s*\d{1,2}\s*$/i,
  ];
  let changed = true;
  while (changed) { changed = false; for (const re of patterns) { const next = t.replace(re, "").trim(); if (next && next !== t) { t = next; changed = true; } } }
  return t;
}

export function parseResolveParams(searchParams) {
  const allowed = new Set(["subjectId", "type", "title", "year", "season", "episode"]);
  for (const key of searchParams.keys()) if (!allowed.has(key)) throw bad(400, "Unsupported playback parameter.");
  for (const key of allowed) if (searchParams.getAll(key).length > 1) throw bad(400, "Duplicate playback parameter.");
  const subjectId = searchParams.get("subjectId") || "";
  if (!/^\d{1,30}$/.test(subjectId)) throw bad(400, "Invalid subjectId.");
  const type = searchParams.get("type") || "movie";
  if (!["movie", "tv"].includes(type)) throw bad(400, "Invalid type.");
  const title = normalizePlaybackTitle(searchParams.get("title") || "");
  if (title.length > 120) throw bad(400, "Title is too long.");
  const yearRaw = searchParams.get("year");
  const year = yearRaw === null || yearRaw === "" ? 0 : Number(yearRaw);
  if (!Number.isInteger(year) || (year !== 0 && (year < 1888 || year > 2100))) throw bad(400, "Invalid year.");
  let season = 1;
  let episode = 1;
  if (type === "tv") {
    const s = searchParams.get("season");
    const e = searchParams.get("episode");
    if (s !== null && !/^\d{1,3}$/.test(s)) throw bad(400, "Invalid season.");
    if (e !== null && !/^\d{1,3}$/.test(e)) throw bad(400, "Invalid episode.");
    season = Math.max(1, Number(s) || 1);
    episode = Math.max(1, Number(e) || 1);
  } else if (searchParams.has("season") || searchParams.has("episode")) {
    throw bad(400, "Movie playback does not accept episode numbers.");
  }
  return { subjectId, type, title, year, season, episode };
}

function safeSubtitleUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || !SUBTITLE_HOSTS.has(url.hostname.toLowerCase())) return null;
    return url.href;
  } catch { return null; }
}

// Provider /api/play returns subtitles at data.subtitles (not per
// stream): { language: "English", languageCode: "en", url: "...srt" }.
// SRT is converted to VTT by the same-origin subtitle proxy.
function normalizeSubtitleEntries(entries) {
  return (Array.isArray(entries) ? entries : []).map((entry, index) => {
    const src = safeSubtitleUrl(typeof entry === "string" ? entry : entry?.url ?? entry?.src);
    if (!src) return null;
    const language = String(typeof entry === "string" ? `track-${index + 1}` : entry?.languageCode ?? entry?.lang ?? entry?.language ?? `track-${index + 1}`).slice(0, 16);
    const label = String(typeof entry === "string" ? language : entry?.label ?? entry?.name ?? entry?.language ?? language).slice(0, 40);
    return { src: `/api/playback/subtitles?url=${encodeURIComponent(src)}`, language, label };
  }).filter(Boolean).slice(0, 20);
}
function normalizeSubtitles(stream, shared = []) {
  const own = normalizeSubtitleEntries(Array.isArray(stream?.subtitles) ? stream.subtitles : stream?.captions);
  const seen = new Set(own.map((t) => t.language));
  return [...own, ...shared.filter((t) => !seen.has(t.language))].slice(0, 20);
}

// Normalize a provider /api/play payload into Playback.jsx streams.
// Reuses the existing sanitizer so only same-origin /api/media/stream
// proxy paths survive; raw upstream URLs/cookies are stripped there.
export function normalizeProviderStreams(payload, sourceName) {
  const sanitized = sanitizeProviderPlayback(payload);
  const data = sanitized?.data && typeof sanitized.data === "object" ? sanitized.data : sanitized;
  const streams = Array.isArray(data?.streams) ? data.streams : [];
  const sharedSubtitles = normalizeSubtitleEntries(data?.subtitles ?? data?.captions);
  return streams.slice(0, 12).map((stream, index) => {
    const src = typeof stream?.proxyUrl === "string" && stream.proxyUrl.startsWith("/api/media/stream?") ? stream.proxyUrl : null;
    const resolution = String(stream?.resolutions ?? "").split(/[,/ ]/)[0].replace(/p$/i, "");
    if (!src || stream?.vipLocked || !/^\d{3,4}$/.test(resolution)) return null;
    return {
      id: `${resolution}-${index}`,
      label: `${resolution}p`,
      resolution,
      format: String(stream?.format || "MP4").slice(0, 20),
      duration: Math.max(0, Number(stream?.duration) || 0),
      provider: "B&M Flix",
      src,
      downloadSrc: typeof stream?.downloadUrl === "string" && stream.downloadUrl.startsWith("/api/media/stream?") ? stream.downloadUrl : null,
      subtitles: normalizeSubtitles(stream, sharedSubtitles),
    };
  }).filter(Boolean);
}

export function pickCineCandidate(results, { type, title, year, season, episode }) {
  const wanted = cleanTitle(normalizePlaybackTitle(title));
  if (!wanted) return null;
  const rows = (Array.isArray(results) ? results : []).map((r) => ({
    id: String(r?.id || ""),
    type: r?.type === "tv" ? "tv" : r?.type === "movie" ? "movie" : "",
    title: String(r?.title || r?.name || ""),
    year: Number(r?.year) || 0,
  })).filter((r) => /^\d{1,12}$/.test(r.id) && r.type === type && cleanTitle(normalizePlaybackTitle(r.title)) === wanted && (!year || !r.year || r.year === year));
  if (!rows.length) return null;
  const score = (r) => (year && r.year === year ? 2 : r.year ? 1 : 0);
  const match = rows.reduce((best, r) => (score(r) > score(best) ? r : best), rows[0]);
  const params = new URLSearchParams({ type, id: match.id });
  if (type === "tv") { params.set("season", String(season)); params.set("episode", String(episode)); }
  return { id: "cine-final-backup", label: "Auto · Backup source", format: "MP4", resolution: "auto", provider: "CINE", src: `/api/cine/media?${params}`, downloadSrc: null, subtitles: [] };
}

class Circuit {
  constructor(now) {
    this.now = now;
    this.state = "closed"; // closed | open | half-open
    this.consecutiveFailures = 0;
    this.openedAt = 0;
    this.probeInFlight = false;
    this.lastSuccessAt = null;
    this.lastFailureAt = null;
    this.lastLatencyMs = null;
    this.lastStatus = "unknown";
  }
  tryAcquire(threshold, openMs) {
    if (this.state === "open") {
      if (this.now() - this.openedAt >= openMs && !this.probeInFlight) {
        this.state = "half-open";
        this.probeInFlight = true;
        return true;
      }
      return false;
    }
    if (this.state === "half-open") {
      if (this.probeInFlight) return false;
      this.probeInFlight = true;
      return true;
    }
    return true;
  }
  record(ok, latencyMs, status, threshold) {
    this.lastLatencyMs = latencyMs;
    this.lastStatus = status;
    this.probeInFlight = false;
    if (ok) {
      this.state = "closed";
      this.consecutiveFailures = 0;
      this.lastSuccessAt = this.now();
    } else {
      this.consecutiveFailures += 1;
      this.lastFailureAt = this.now();
      if (this.state === "half-open" || this.consecutiveFailures >= threshold) {
        this.state = "open";
        this.openedAt = this.now();
      }
    }
  }
  snapshot(name, openMs = 300_000) {
    return {
      name,
      status: this.lastStatus,
      circuit: this.state,
      consecutiveFailures: this.consecutiveFailures,
      lastLatencyMs: this.lastLatencyMs,
      lastSuccessAt: this.lastSuccessAt ? new Date(this.lastSuccessAt).toISOString() : null,
      lastFailureAt: this.lastFailureAt ? new Date(this.lastFailureAt).toISOString() : null,
      probing: this.probeInFlight,
      nextProbeAt: this.state === "open" ? new Date(this.openedAt + openMs).toISOString() : (this.lastStatus && this.lastStatus !== "ok" && this.lastFailureAt ? new Date(this.lastFailureAt + openMs).toISOString() : null),
      retryAfterSeconds: this.state === "open" ? Math.max(0, Math.ceil((this.openedAt + openMs - this.now()) / 1000)) : (this.lastStatus && this.lastStatus !== "ok" ? Math.ceil(openMs / 1000) : 0),
    };
  }
}

export function createPlaybackResolver(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  // Injected-fetch unit tests get an isolated gate + instant backoff;
  // production uses the shared global gate and real 2s/5s delays.
  const gate = options.gate || (options.fetchImpl ? new ProviderGate() : providerGate);
  const sleep = options.sleep || (options.fetchImpl ? async () => {} : ((ms) => new Promise((r) => setTimeout(r, ms))));
  const subjectMetaLookup = options.subjectMetaLookup || lookupSubjectMeta;
  const now = options.now || Date.now;
  const cfg = { ...PLAYBACK_DEFAULTS, ...(options.config || {}) };
  const circuits = new Map();
  const cache = new Map(); // key -> { at, streams, title }
  const cineCandidates = new Map(); // title key -> { at, candidate }
  // Candidate matches are deterministic; persist them best-effort so a
  // process restart does not force a fresh backup search (which is
  // exactly what fails during an upstream flap). Same-machine only.
  const candidateFile = options.candidateCacheFile || null;
  if (candidateFile) {
    try {
      const saved = JSON.parse(readFileSync(candidateFile, "utf8"));
      for (const [key, entry] of Object.entries(saved || {})) {
        if (entry?.candidate?.src?.startsWith("/api/cine/media?") && Number.isFinite(entry.at)) cineCandidates.set(key, entry);
      }
    } catch { /* first run / unreadable: start empty */ }
  }
  const persistCandidates = () => {
    if (!candidateFile) return;
    try { writeFileSync(candidateFile, JSON.stringify(Object.fromEntries(cineCandidates))); } catch { /* best effort */ }
  };
  const rateBuckets = new Map(); // ip -> { windowStart, count }
  let lastResolveParams = null;
  let probePromise = null;
  let lastProbeAt = 0;
  const circuitFor = (name) => {
    if (!circuits.has(name)) circuits.set(name, new Circuit(now));
    return circuits.get(name);
  };
  // Pre-create so /health reports every source before first resolve.
  for (const name of ["provider", "provider-fallback", "cine"]) circuitFor(name);

  async function fetchJson(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let current = url;
      for (let hop = 0; hop <= 2; hop += 1) {
        const response = await providerCall(() => fetchImpl(current, {
          method: "GET",
          headers: { accept: "application/json", "user-agent": USER_AGENT },
          redirect: "manual",
          signal: controller.signal,
        }), { gate, sleep, shouldRetry: () => false, retryableError: () => false });
        if (![301, 302, 303, 307, 308].includes(response.status)) return response;
        const location = response.headers.get("location");
        if (!location) return response;
        const next = new URL(location, current);
        // Follow redirects only between already-configured upstream hosts.
        const allowed = new Set([...PROVIDER_ORIGINS.map((p) => new URL(p.origin).hostname), ...CINE_ALLOWED_HOSTS]);
        if (next.protocol !== "https:" || !allowed.has(next.hostname.toLowerCase())) return response;
        try { await response.body?.cancel(); } catch { /* ignore */ }
        current = next;
      }
      return null;
    } finally { clearTimeout(timer); }
  }

  async function runSource(name, fn) {
    const circuit = circuitFor(name);
    if (!circuit.tryAcquire(cfg.circuitFailureThreshold, cfg.circuitOpenMs)) {
      return { name, status: "circuit-open", latencyMs: null, streams: [], title: "" };
    }
    const started = now();
    try {
      const result = await fn();
      const latencyMs = Math.max(0, now() - started);
      const ok = result.status === "ok" || result.status === "no-match";
      circuit.record(ok, latencyMs, result.status, cfg.circuitFailureThreshold);
      return { name, latencyMs, streams: [], title: "", ...result };
    } catch (error) {
      const latencyMs = Math.max(0, now() - started);
      const status = error?.name === "AbortError" ? "timeout" : "error";
      circuit.record(false, latencyMs, status, cfg.circuitFailureThreshold);
      return { name, status, latencyMs, streams: [], title: "" };
    }
  }

  async function providerSource(_primary, params, { retries = CASPER_LIMITS.retryDelaysMs.length } = {}) {
    // One logical /api/play call across main -> fallback -> main inside
    // the max-2-retry budget (2s, 5s). Fallback only when main fails.
    const sequence = [PROVIDER_ORIGINS[0], PROVIDER_ORIGINS[1], PROVIDER_ORIGINS[0]];
    let fallbackResult = { name: "provider-fallback", status: "skipped", latencyMs: null, streams: [], title: "" };
    const result = await runSource("provider", async () => {
      for (let i = 0; i <= retries; i += 1) {
        if (i) await sleep(CASPER_LIMITS.retryDelaysMs[i - 1]);
        const { name, origin } = sequence[Math.min(i, sequence.length - 1)];
        const target = new URL("/api/play", origin);
        target.searchParams.set("subjectId", params.subjectId);
        if (params.type === "tv") { target.searchParams.set("se", String(params.season)); target.searchParams.set("ep", String(params.episode)); }
        const started = now();
        let response;
        try { response = await fetchJson(target, cfg.upstreamTimeoutMs); }
        catch (error) {
          if (name === "provider-fallback") { circuitFor(name).record(false, Math.max(0, now() - started), error?.name === "AbortError" ? "timeout" : "error", cfg.circuitFailureThreshold); fallbackResult = { name, status: "error", latencyMs: Math.max(0, now() - started), streams: [], title: "" }; }
          if (i >= retries) throw error;
          continue;
        }
        if (!response || !response.ok) {
          const retryable = !response || isRetryableStatus(response.status) || [403, 404].includes(response.status);
          try { await response?.body?.cancel(); } catch { /* ignore */ }
          if (name === "provider-fallback") { circuitFor(name).record(false, Math.max(0, now() - started), "error", cfg.circuitFailureThreshold); fallbackResult = { name, status: "error", latencyMs: Math.max(0, now() - started), streams: [], title: "" }; }
          if (retryable && i < retries) continue;
          return { status: "error", streams: [] };
        }
        let payload;
        try { payload = await response.json(); } catch { return { status: "error", streams: [] }; }
        if (payload?.success === false || (payload?.code && Number(payload.code) >= 400)) {
          if (name === "provider-fallback") { circuitFor(name).record(false, Math.max(0, now() - started), "error", cfg.circuitFailureThreshold); fallbackResult = { name, status: "error", latencyMs: Math.max(0, now() - started), streams: [], title: "" }; }
          if (Number(payload?.code) >= 500 && i < retries) continue;
          return { status: "error", streams: [] };
        }
        const streams = normalizeProviderStreams(payload, name);
        const title = typeof payload?.data?.title === "string" ? payload.data.title.slice(0, 200) : "";
        if (name === "provider-fallback") { circuitFor(name).record(true, Math.max(0, now() - started), streams.length ? "ok" : "no-match", cfg.circuitFailureThreshold); fallbackResult = { name, status: streams.length ? "ok" : "no-match", latencyMs: Math.max(0, now() - started), streams: [], title: "" }; }
        return { status: streams.length ? "ok" : "no-match", streams, title };
      }
      return { status: "error", streams: [] };
    });
    // Main circuit reflects main only when fallback covered: if fallback
    // succeeded, provider result is ok but main status stays visible via
    // fallbackResult + health circuits.
    return { ...result, fallback: fallbackResult };
  }

  // Degraded titles can arrive with no title metadata at all (detail
  // 502, direct navigation, empty card cache): the CINE backup needs a
  // title to match. Recover it from the subject index harvested from
  // catalog traffic, or one /api/detail call when the id is unseen.
  async function recoverTitle(params) {
    if (params.title) return params;
    const fromMeta = (meta) => {
      const title = normalizePlaybackTitle(meta?.title || "");
      if (!title) return null;
      const year = Number(String(meta?.releaseDate || "").slice(0, 4)) || 0;
      return { ...params, title, year: params.year || (year >= 1888 && year <= 2100 ? year : 0) };
    };
    const known = fromMeta(subjectMetaLookup(params.subjectId));
    if (known) return known;
    // Search/detail/play only: recover the title with one /api/detail call.
    try {
      let response = await fetchJson(new URL(`/api/detail?subjectId=${encodeURIComponent(params.subjectId)}`, PROVIDER_ORIGINS[0].origin), cfg.upstreamTimeoutMs).catch(() => null);
      if (!response?.ok) {
        try { await response?.body?.cancel(); } catch { /* ignore */ }
        await sleep(CASPER_LIMITS.retryDelaysMs[0]);
        response = await fetchJson(new URL(`/api/detail?subjectId=${encodeURIComponent(params.subjectId)}`, PROVIDER_ORIGINS[1].origin), cfg.upstreamTimeoutMs).catch(() => null);
      }
      if (response?.ok) indexSubjects(await response.json());
      else { try { await response?.body?.cancel(); } catch { /* ignore */ } }
    } catch { /* title stays unknown */ }
    return fromMeta(subjectMetaLookup(params.subjectId)) || params;
  }

  async function cineSource(params) {
    if (!params.title) return { name: "cine", status: "skipped", latencyMs: null, streams: [], title: "" };
    // Backup search can stall on both hosts while the media itself is
    // fine. A previously matched candidate is deterministic (same
    // title/type/year/episode -> same media path), so serve it from
    // cache instead of re-searching on every resolve.
    const candidateKey = [params.type, cleanTitle(params.title), params.year || 0, params.season || 1, params.episode || 1].join("|");
    const cachedCandidate = cineCandidates.get(candidateKey);
    if (cachedCandidate && now() - cachedCandidate.at < cfg.cineCandidateCacheTtlMs) {
      circuitFor("cine").record(true, 0, "ok", cfg.circuitFailureThreshold);
      return { name: "cine", status: "ok", latencyMs: 0, streams: [cachedCandidate.candidate], title: "" };
    }
    return runSource("cine", async () => {
      // Polite: sequential hosts, primary first; fallback only if the
      // primary fails (was racing both hosts for up to 3 rounds = 6 calls).
      let rows = null;
      const searchHosts = [CINE_ORIGINS[0], CINE_ORIGINS[1], CINE_ORIGINS[0]];
      for (let i = 0; i < searchHosts.length && !Array.isArray(rows); i += 1) {
        if (i) await sleep(CASPER_LIMITS.retryDelaysMs[i - 1]);
        try {
          const target = new URL("/api/search", searchHosts[i]);
          target.searchParams.set("q", params.title.slice(0, 120));
          target.searchParams.set("page", "1");
          const response = await fetchJson(target, cfg.cineSearchTimeoutMs ?? cfg.upstreamTimeoutMs);
          if (!response || !response.ok) { try { await response?.body?.cancel(); } catch { /* ignore */ } continue; }
          const payload = await response.json();
          if (Array.isArray(payload?.result?.moviesTv)) rows = payload.result.moviesTv;
        } catch { /* retry / fallback host */ }
      }
      if (!Array.isArray(rows)) {
        // Search down but a recent match exists: stale candidate beats
        // an empty player; media host retry still applies downstream.
        if (cachedCandidate && now() - cachedCandidate.at < cfg.cineCandidateStaleTtlMs) return { status: "ok", streams: [cachedCandidate.candidate] };
        return { status: "error", streams: [] };
      }
      const candidate = pickCineCandidate(rows, params);
      if (candidate) {
        cineCandidates.set(candidateKey, { at: now(), candidate });
        if (cineCandidates.size > cfg.maxCacheEntries) cineCandidates.delete(cineCandidates.keys().next().value);
        persistCandidates();
      }
      return candidate ? { status: "ok", streams: [candidate] } : { status: "no-match", streams: [] };
    });
  }

  function cacheKey(params) {
    return [params.subjectId, params.type, params.season, params.episode, cleanTitle(params.title), params.year].join("|");
  }

  const inflight = new Map(); // cacheKey -> Promise (single-flight)
  async function resolve(params) {
    lastResolveParams = params;
    const key = cacheKey(params);
    if (inflight.has(key)) return inflight.get(key);
    const promise = resolveOnce(params, key).finally(() => inflight.delete(key));
    inflight.set(key, promise);
    return promise;
  }
  async function resolveOnce(params, key) {
    const cached = cache.get(key);
    const age = cached ? now() - cached.at : Infinity;
    const freshTtl = cached?.degraded ? Math.min(cfg.cacheTtlMs, cfg.degradedCacheTtlMs ?? 120_000) : cfg.cacheTtlMs;
    const providerRecovered = ["ok", "no-match"].includes(circuitFor("provider").lastStatus);
    if (cached && age < freshTtl && !(cached.degraded && providerRecovered)) {
      return { ok: true, degraded: Boolean(cached.degraded), cached: true, stale: false, title: cached.title, streams: cached.streams, sources: [...circuits.entries()].map(([name, c]) => ({ name, status: c.lastStatus, latencyMs: c.lastLatencyMs })), retryAfterSeconds: cached.degraded ? 30 : 0 };
    }
    const effective = await recoverTitle(params);
    // Polite: provider first and alone. Backup search only runs when the
    // provider fails to return streams (was: parallel every resolve).
    const provider = await providerSource(PROVIDER_ORIGINS[0], effective);
    let cine = { name: "cine", status: "skipped", latencyMs: null, streams: [], title: "" };
    if (!provider.streams?.length) cine = await cineSource(effective);
    const streams = provider.streams?.length ? provider.streams : (cine.streams || []);
    const sources = [provider, provider.fallback, cine].filter(Boolean).map(({ name, status, latencyMs }) => ({ name, status, latencyMs }));
    const degraded = !["ok", "no-match"].includes(provider.status) || streams.length === 0;
    const title = provider.title || effective.title || "";
    if (streams.length) {
      cache.set(key, { at: now(), streams, title, degraded });
      if (cache.size > cfg.maxCacheEntries) cache.delete(cache.keys().next().value);
      return { ok: true, degraded, cached: false, stale: false, title, streams, sources, retryAfterSeconds: 0 };
    }
    if (cached && age < cfg.staleTtlMs) {
      return { ok: true, degraded: true, cached: true, stale: true, title: cached.title, streams: cached.streams, sources, retryAfterSeconds: 60 };
    }
    return { ok: false, degraded: true, cached: false, stale: false, title, titleKnown: Boolean(title), streams: [], sources, retryAfterSeconds: 60 };
  }

  // Auto-probe recovery: when a provider circuit is due for half-open,
  // health checks kick a single background probe with the last resolved
  // title so recovery is detected without waiting for the next viewer.
  function maybeAutoProbe() {
    // Polite: health GET serves cached state; upstream probe at most
    // once per healthProbeIntervalMs (5min), single-flight.
    if (probePromise || !lastResolveParams) return;
    if (now() - lastProbeAt < (cfg.healthProbeIntervalMs ?? 300_000)) return;
    const due = PROVIDER_ORIGINS.some((p) => {
      const c = circuitFor(p.name);
      return c.state === "open" && now() - c.openedAt >= cfg.circuitOpenMs && !c.probeInFlight;
    });
    if (!due) return;
    lastProbeAt = now();
    probePromise = Promise.all(PROVIDER_ORIGINS.map((p) => providerSource(p, lastResolveParams, { retries: 0 })))
      .catch(() => {}).finally(() => { probePromise = null; });
  }
  function health() {
    maybeAutoProbe();
    const sources = [...circuits.entries()].map(([name, c]) => c.snapshot(name, cfg.circuitOpenMs));
    return {
      ok: true,
      // Only the main provider drives the degraded flag; backup state is
      // reported per-source without pinning the whole player degraded.
      degraded: sources.some((s) => s.name === "provider" && (s.circuit === "open" || ["error", "timeout", "circuit-open"].includes(s.status)))
        && !sources.some((s) => s.name === "provider-fallback" && ["ok", "no-match"].includes(s.status)),
      sources,
      cache: { entries: cache.size, backupCandidates: cineCandidates.size },
      checkedAt: new Date(now()).toISOString(),
    };
  }

  function rateLimited(ip) {
    const windowMs = 60_000;
    const bucket = rateBuckets.get(ip);
    if (!bucket || now() - bucket.windowStart >= windowMs) {
      rateBuckets.set(ip, { windowStart: now(), count: 1 });
      return false;
    }
    bucket.count += 1;
    return bucket.count > cfg.rateLimitPerMinute;
  }

  return { resolve, health, rateLimited, circuits, cache, maybeAutoProbe, get probePromise() { return probePromise; } };
}

export function srtToVtt(text) {
  const body = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n")
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2")
    .replace(/^\d+\n(?=\d{2}:\d{2}:\d{2}\.)/gm, "");
  return body.startsWith("WEBVTT") ? body : `WEBVTT\n\n${body}`;
}

// Subtitles come only from /api/play data.subtitles (no /api/captions
// endpoint is ever called). Converted captions cache for 1 day.
const subtitleCache = new Map(); // url -> {at, body}
export async function proxySubtitle(urlParam, response, fetchImpl = globalThis.fetch, options = {}) {
  const target = safeSubtitleUrl(urlParam || "");
  if (!target) { sendJson(response, 400, providerErrorBody({ endpoint: "subtitles", status: 400, code: "provider_bad_request", message: "Invalid subtitle URL.", retryAfterSeconds: 0 })); return; }
  const cached = subtitleCache.get(target);
  if (cached && Date.now() - cached.at < CASPER_LIMITS.cacheTtlMs.captions) {
    response.statusCode = 200;
    response.setHeader("Content-Type", "text/vtt; charset=utf-8");
    response.setHeader("Cache-Control", "public, max-age=86400");
    response.setHeader("X-BMFlix-Cache", "hit");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Content-Length", String(Buffer.byteLength(cached.body)));
    response.end(cached.body);
    return;
  }
  try {
    let current = target;
    let upstream = null;
    for (let hop = 0; hop <= 2; hop += 1) {
      const attempt = () => fetchImpl(current, { headers: { accept: "text/vtt,text/plain,*/*", "user-agent": USER_AGENT }, redirect: "manual", signal: AbortSignal.timeout(10_000) });
      // Gate only provider-hosted captions; CDN subtitle hosts are not
      // provider API calls but still get the same retry policy.
      upstream = await providerCall(attempt, { gate: options.gate || new ProviderGate(), sleep: options.sleep || (async () => {}), shouldRetry: (r) => isRetryableStatus(r.status), onRetry: (_i, r) => { try { r?.body?.cancel(); } catch { /* ignore */ } } });
      if (![301,302,303,307,308].includes(upstream.status)) break;
      const next = new URL(upstream.headers.get("location") || "", current);
      if (!safeSubtitleUrl(next.href)) { upstream = null; break; }
      current = next.href;
    }
    if (!upstream?.ok) { sendJson(response, 502, providerErrorBody({ endpoint: "subtitles", status: 502, message: "Subtitles unavailable for this source." })); return; }
    const text = (await upstream.text()).slice(0, 2_000_000);
    if (!/WEBVTT|-->/.test(text.slice(0, 5000))) { sendJson(response, 502, providerErrorBody({ endpoint: "subtitles", status: 502, code: "provider_bad_response", message: "Subtitle format not supported." })); return; }
    const body = srtToVtt(text);
    subtitleCache.set(target, { at: Date.now(), body });
    if (subtitleCache.size > 500) subtitleCache.delete(subtitleCache.keys().next().value);
    response.statusCode = 200;
    response.setHeader("Content-Type", "text/vtt; charset=utf-8");
    response.setHeader("Cache-Control", "public, max-age=86400");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Content-Length", String(Buffer.byteLength(body)));
    response.end(body);
  } catch { try { sendJson(response, 502, providerErrorBody({ endpoint: "subtitles", status: 502, message: "Subtitles unavailable for this source." })); } catch { /* ignore */ } }
}

const defaultResolver = createPlaybackResolver({ candidateCacheFile: "/tmp/bmflix-cine-candidates.json" });

function sendJson(response, status, payload) {
  const body = JSON.stringify(payload);
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Content-Length", String(Buffer.byteLength(body)));
  response.end(body);
}

export function createPlaybackHandler(resolver = defaultResolver) {
  return async function handlePlaybackRequest(request, response) {
    try {
      const url = new URL(request.url || "/", "http://bmflix.local");
      if (!["/api/playback/resolve", "/api/playback/health", "/api/playback/subtitles"].includes(url.pathname)) {
        sendJson(response, 404, { ok: false, error: "Not found." });
        return;
      }
      if (request.method !== "GET") {
        response.setHeader("Allow", "GET");
        sendJson(response, 405, { ok: false, error: "Method not allowed." });
        return;
      }
      if (url.pathname === "/api/playback/subtitles") { await proxySubtitle(url.searchParams.get("url"), response); return; }
      if (url.pathname === "/api/playback/health") {
        sendJson(response, 200, resolver.health());
        return;
      }
      let params;
      try { params = parseResolveParams(url.searchParams); }
      catch (error) { sendJson(response, error.status || 400, { ok: false, error: error.message || "Invalid playback request." }); return; }
      const ip = String(request.headers?.["x-forwarded-for"] || request.socket?.remoteAddress || "unknown").split(",")[0].trim().slice(0, 64);
      if (resolver.rateLimited(ip)) {
        sendJson(response, 200, { ok: false, degraded: true, cached: false, stale: false, title: params.title, streams: [], sources: [{ name: "resolver", status: "rate-limited", latencyMs: null }], retryAfterSeconds: 60 });
        return;
      }
      const result = await resolver.resolve(params);
      sendJson(response, 200, result);
    } catch {
      // Last-resort guard: the resolver must never crash the UI.
      try {
        sendJson(response, 200, { ok: false, degraded: true, cached: false, stale: false, title: "", streams: [], sources: [{ name: "resolver", status: "error", latencyMs: null }], retryAfterSeconds: 60 });
      } catch { try { response.destroy(); } catch { /* ignore */ } }
    }
  };
}

export const handlePlaybackRequest = createPlaybackHandler();
