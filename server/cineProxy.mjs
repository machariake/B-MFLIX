import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { CASPER_LIMITS, providerErrorBody, providerGate, withProviderCall, isRetryableStatus } from "./providerGate.mjs";

const ORIGIN = "https://cine.xcasper.tech";
const FALLBACK = "https://cine.xspace-tech.eu.cc";
const ALLOWED_HOSTS = new Set(["cine.xcasper.tech", "cine.xspace-tech.eu.cc"]);
const JSON_TIMEOUT_MS = 5000;
const MEDIA_HEADER_TIMEOUT_MS = 15000;
// Upstream cold transcodes can take well over the old 12s first-byte
// budget, and the gateway itself flaps with ~10s 502s on both hosts.
// Cancelling at 12s and retrying reset the transcode every round, so
// playback never started and the browser saw a format error from the
// 502 JSON. Give each attempt a real first-byte budget and enough
// rounds to ride out a flap, capped by a total budget.
// Casper: max 2 retries, backoff 2s then 5s (initial + 2 retries).
export const MEDIA_RETRY_POLICY = Object.freeze({
  retries: 2,
  rounds: 3,
  headerTimeoutMs: MEDIA_HEADER_TIMEOUT_MS,
  firstChunkTimeoutMs: 15000,
  totalBudgetMs: 60000,
  backoffMs: (retry) => CASPER_LIMITS.retryDelaysMs[retry - 1] ?? 5000,
});
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const allowedHeaders = ["accept-ranges", "cache-control", "content-length", "content-range", "content-type", "etag", "last-modified"];
const bad = (status, message) => Object.assign(new Error(message), { status });

function singleParams(params, allowed) {
  for (const key of params.keys()) if (!allowed.includes(key)) throw bad(400, "Unsupported CINE parameter.");
  for (const key of allowed) if (params.getAll(key).length > 1) throw bad(400, "Duplicate CINE parameter.");
  return params;
}
function youtubeKey(value) {
  if (typeof value !== "string") return "";
  try {
    const u = new URL(value); const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const key = host === "youtu.be" ? u.pathname.split("/").filter(Boolean)[0] : ["youtube.com", "m.youtube.com", "youtube-nocookie.com"].includes(host) ? (u.searchParams.get("v") || u.pathname.split("/")[2]) : "";
    return u.protocol === "https:" && !u.username && !u.password && !u.port && /^[\w-]{11}$/.test(key || "") ? key : "";
  } catch { return ""; }
}
function sanitizeSearch(payload) {
  const rows = payload?.result?.moviesTv;
  return { results: (Array.isArray(rows) ? rows : []).slice(0, 30).map((r) => ({ id: String(r?.id || ""), type: r?.type === "tv" ? "tv" : r?.type === "movie" ? "movie" : "", title: String(r?.title || r?.name || "").slice(0, 180), year: Number(r?.year) || 0 })).filter((r) => /^\d{1,12}$/.test(r.id) && r.type && r.title) };
}
function sanitizeDetail(payload) {
  const r = payload?.result || {};
  const trailers = (Array.isArray(r.trailers) ? r.trailers : []).map((t) => {
    const key = /^[\w-]{11}$/.test(String(t?.key || "")) ? String(t.key) : youtubeKey(t?.url);
    return key ? { key, site: "YouTube", type: "Trailer", name: String(t?.name || "Official trailer").slice(0, 100), url: `https://www.youtube.com/watch?v=${key}` } : null;
  }).filter(Boolean).slice(0, 12);
  return { result: { id: String(r.id || ""), type: r.type === "tv" ? "tv" : "movie", title: String(r.title || r.name || "").slice(0, 180), year: Number(r.year) || 0, trailers } };
}
export function getCineTarget(requestUrl) {
  const u = new URL(requestUrl, "http://bmflix.local");
  if (u.pathname === "/api/cine/search") {
    const p = singleParams(u.searchParams, ["q"]); const q = p.get("q") || "";
    if (!q.trim() || q.length > 120) throw bad(400, "Invalid CINE search text.");
    const path = `/api/search?q=${encodeURIComponent(q.trim())}&page=1`; return { kind: "search", url: new URL(path, ORIGIN), fallback: new URL(path, FALLBACK) };
  }
  const m = u.pathname.match(/^\/api\/cine\/(movie|tv)\/(\d{1,12})$/);
  if (m) { const path = `/api/${m[1]}/${m[2]}`; return { kind: "detail", type: m[1], url: new URL(path, ORIGIN), fallback: new URL(path, FALLBACK) }; }
  if (u.pathname === "/api/cine/media") {
    const p = singleParams(u.searchParams, ["type", "id", "season", "episode", "host", "attempt"]); const type = p.get("type"), id = p.get("id"); const host = p.get("host"); if (host && !["primary", "fallback"].includes(host)) throw bad(400, "Invalid CINE host selection."); if (p.get("attempt") && !/^\d{1,3}$/.test(p.get("attempt"))) throw bad(400, "Invalid CINE attempt. Prewarm is not supported.");
    if (!/^(movie|tv)$/.test(type || "") || !/^\d{1,12}$/.test(id || "")) throw bad(400, "Invalid CINE media selection.");
    let path;
    if (type === "movie") { if (p.has("season") || p.has("episode")) throw bad(400, "Movie playback does not accept episode numbers."); path = `/api/play/${id}`; }
    else { const s = p.get("season"), e = p.get("episode"); if (!/^\d{1,3}$/.test(s || "") || !/^\d{1,3}$/.test(e || "") || Number(s) < 1 || Number(e) < 1) throw bad(400, "Invalid episode selection."); path = `/api/play/tv/${id}/${s}/${e}`; }
    return { kind: "media", host: host || "", path, url: new URL(path, ORIGIN), fallback: new URL(path, FALLBACK) };
  }
  throw bad(404, "Not found.");
}
function sendError(res, status, message, endpoint = "play") { res.statusCode = status; res.setHeader("Content-Type", "application/json; charset=utf-8"); res.setHeader("Cache-Control", "no-store"); res.end(JSON.stringify(providerErrorBody({ endpoint, status, code: status === 503 ? "provider_busy" : status >= 500 ? "provider_unavailable" : "provider_bad_request", message, retryAfterSeconds: status >= 500 ? 30 : 0 }))); }
// Browsers seek inside MP4s (moov atom is often at the end) with Range
// requests. The CINE upstream ignores Range and returns 200 + the whole
// file, so playback never starts. Slice the upstream stream ourselves
// and answer a proper 206 so the browser can fetch head/tail chunks.
export function parseByteRange(header, total) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || "").trim());
  if (!m || !Number.isSafeInteger(total) || total <= 0) return null;
  let start, end;
  if (m[1] === "" && m[2] === "") return null;
  if (m[1] === "") { const suffix = Number(m[2]); if (!suffix) return null; start = Math.max(0, total - suffix); end = total - 1; }
  else { start = Number(m[1]); end = m[2] === "" ? total - 1 : Math.min(Number(m[2]), total - 1); }
  if (start >= total) return { unsatisfiable: true, total };
  if (end < start) return null;
  return { start, end, total };
}
export function createRangeSliceStream(start, end) {
  let skipped = 0, sent = 0;
  const wanted = end - start + 1;
  return new Transform({
    transform(chunk, _enc, cb) {
      let buf = chunk;
      if (skipped < start) {
        const skip = Math.min(buf.length, start - skipped);
        skipped += skip; buf = buf.subarray(skip);
      }
      if (buf.length && sent < wanted) {
        const piece = buf.subarray(0, wanted - sent);
        sent += piece.length; this.push(piece);
      }
      cb();
    },
  });
}
async function fetchBounded(url, options, timeoutMs, externalSignal, { retry = false } = {}) {
  const attempt = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
    try {
      let current = url;
      for (let hop = 0; hop <= 2; hop += 1) {
        const response = await fetch(current, { ...options, redirect: "manual", signal: controller.signal });
        if (![301, 302, 303, 307, 308].includes(response.status)) return response;
        const location = response.headers.get("location");
        if (!location) return response;
        const next = new URL(location, current);
        if (next.protocol !== "https:" || !ALLOWED_HOSTS.has(next.hostname.toLowerCase())) return response;
        try { await response.body?.cancel(); } catch { /* ignore */ }
        current = next;
      }
      return null;
    } finally { clearTimeout(timer); externalSignal?.removeEventListener?.("abort", onExternalAbort); }
  };
  // Every backup call passes the Casper gate (60/min, max 4 concurrent).
  // Media retries are sequenced by the caller across hosts; JSON calls
  // retry here (max 2, backoff 2s then 5s).
  return withProviderCall(attempt, retry
    ? { shouldRetry: (r) => isRetryableStatus(r?.status), onRetry: (_i, r) => { try { r?.body?.cancel(); } catch { /* ignore */ } } }
    : { shouldRetry: () => false, retryableError: () => false });
}

export function sniffMediaType(chunk) {
  const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk || []);
  if (b.length >= 8 && ["ftyp", "styp", "moov", "moof", "mdat", "free", "skip"].includes(b.subarray(4, 8).toString("ascii"))) return "video/mp4";
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video/webm";
  if (b.subarray(0, 7).toString("ascii") === "#EXTM3U") return "application/vnd.apple.mpegurl";
  return "";
}
async function readFirstChunk(response, timeoutMs = MEDIA_RETRY_POLICY.firstChunkTimeoutMs) {
  if (!response?.body) throw new Error("empty media body");
  const reader = response.body.getReader();
  let timer;
  try {
    const first = await Promise.race([
      reader.read(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("first byte timeout")), timeoutMs); }),
    ]);
    if (first.done || !first.value?.length) throw new Error("empty media body");
    return { reader, firstChunk: Buffer.from(first.value) };
  } catch (error) {
    try { await reader.cancel(); } catch { /* ignore */ }
    throw error;
  } finally { clearTimeout(timer); }
}
async function* mediaChunks(reader, firstChunk) {
  yield firstChunk;
  for (;;) { const { done, value } = await reader.read(); if (done) return; if (value?.length) yield Buffer.from(value); }
}

// No prewarm and no warm-stream pool (Casper standards): a stream is
// only started by an explicit play request.
// Polite concurrency caps: upstream transcodes are RAM-heavy on the
// provider side. Cap simultaneous media streams globally/per-IP/per-title.
export const MEDIA_CONCURRENCY = Object.freeze({ global: 4, perIp: 2, perTitle: 2 });
const activeMedia = { global: 0, byIp: new Map(), byTitle: new Map() };
function acquireMedia(ip, titleKey) {
  if (activeMedia.global >= MEDIA_CONCURRENCY.global) return null;
  if ((activeMedia.byIp.get(ip) || 0) >= MEDIA_CONCURRENCY.perIp) return null;
  if ((activeMedia.byTitle.get(titleKey) || 0) >= MEDIA_CONCURRENCY.perTitle) return null;
  activeMedia.global += 1;
  activeMedia.byIp.set(ip, (activeMedia.byIp.get(ip) || 0) + 1);
  activeMedia.byTitle.set(titleKey, (activeMedia.byTitle.get(titleKey) || 0) + 1);
  let released = false;
  return () => {
    if (released) return; released = true;
    activeMedia.global = Math.max(0, activeMedia.global - 1);
    for (const [map, key] of [[activeMedia.byIp, ip], [activeMedia.byTitle, titleKey]]) {
      const n = (map.get(key) || 1) - 1;
      if (n <= 0) map.delete(key); else map.set(key, n);
    }
  };
}
export function activeMediaCount() { return activeMedia.global; }

// Backup search/detail response cache: search 10m, detail 1h.
const cineJsonCache = new Map();
const cineJsonInflight = new Map();

export async function proxyCineRequest(req, res) {
  if (!["GET", "HEAD"].includes(req.method)) { res.setHeader("Allow", "GET, HEAD"); return sendError(res, 405, "Method not allowed."); }
  let target; try { target = getCineTarget(req.url || "/"); } catch (e) { return sendError(res, e.status || 400, e.message || "Invalid request."); }
  const endpoint = target.kind === "media" ? "play" : target.kind;
  const headers = { "user-agent": UA, accept: target.kind === "media" ? (req.headers.accept || "*/*") : "application/json" };
  const clientAbort = new AbortController();
  res.on?.("close", () => { if (!res.writableEnded && req.socket?.destroyed) clientAbort.abort(); });
  req.on?.("close", () => { if (req.socket?.destroyed) clientAbort.abort(); });
  let releaseMedia = null;
  if (target.kind === "media" && req.method === "GET") {
    const ip = String(req.headers?.["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim().slice(0, 64);
    releaseMedia = acquireMedia(ip, target.path);
    if (!releaseMedia) { res.setHeader("Retry-After", "10"); return sendError(res, 503, "Playback is busy right now. Please retry in a few seconds.", endpoint); }
    res.on?.("close", () => releaseMedia());
  }
  if (target.kind === "media" && typeof req.headers.range === "string" && /^bytes=(?:\d+-\d*|\d*-\d+)$/.test(req.headers.range)) headers.range = req.headers.range;
  if (target.kind === "media" && typeof req.headers["if-range"] === "string") headers["if-range"] = req.headers["if-range"].slice(0, 200);
  let releaseGate = () => {};
  try {
    const timeoutMs = target.kind === "media" ? MEDIA_HEADER_TIMEOUT_MS : JSON_TIMEOUT_MS;
    let source = "primary";
    let upstream = null;
    let mediaReader = null; let mediaFirstChunk = null; let sniffedType = ""; let mediaAttempts = 0;
    if (target.kind !== "media" && req.method === "GET") {
      const ttl = target.kind === "search" ? CASPER_LIMITS.cacheTtlMs.search : CASPER_LIMITS.cacheTtlMs.detail;
      const key = target.url.pathname + target.url.search;
      const cached = cineJsonCache.get(key);
      if (cached && Date.now() - cached.at < ttl) {
        res.statusCode = 200; res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", `public, max-age=${Math.floor(ttl / 1000)}`);
        res.setHeader("X-BMFlix-Cache", "hit");
        return res.end(cached.body);
      }
      if (cineJsonInflight.has(key)) {
        await cineJsonInflight.get(key).catch(() => {});
        const landed = cineJsonCache.get(key);
        if (landed && Date.now() - landed.at < ttl) {
          res.statusCode = 200; res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.setHeader("Cache-Control", `public, max-age=${Math.floor(ttl / 1000)}`);
          res.setHeader("X-BMFlix-Cache", "coalesced");
          return res.end(landed.body);
        }
      }
      let releaseInflight;
      cineJsonInflight.set(key, new Promise((r) => { releaseInflight = r; }));
      try {
        // Sequential hosts, primary first; fallback only on failure.
        // Each host call is gated and retried max 2 (2s then 5s) only
        // when it is the sole remaining option is not assumed: to keep
        // the logical-call retry budget, retries happen across hosts:
        // attempt 1 primary, retry 1 fallback (2s), retry 2 primary (5s).
        const hosts = [["primary", target.url], ["fallback", target.fallback], ["primary", target.url]];
        for (let i = 0; i < hosts.length && !upstream; i += 1) {
          if (i) await new Promise((r) => setTimeout(r, CASPER_LIMITS.retryDelaysMs[i - 1]));
          const [name, url] = hosts[i];
          try {
            const gated = await fetchBounded(url, { method: req.method, headers }, timeoutMs, clientAbort.signal);
            if (gated.value?.ok) { upstream = gated.value; releaseGate = gated.release; source = name; }
            else { try { await gated.value?.body?.cancel(); } catch { /* ignore */ } gated.release(); if (i === hosts.length - 1) { upstream = gated.value; source = name; } }
          } catch { /* next retry/host */ }
        }
        if (!upstream) return sendError(res, 502, "Backup playback is temporarily unavailable.", endpoint);
        let json;
        try { json = await upstream.json(); } finally { releaseGate(); releaseGate = () => {}; }
        const clean = target.kind === "search" ? sanitizeSearch(json) : sanitizeDetail(json);
        const body = JSON.stringify(clean);
        if (upstream.ok) {
          cineJsonCache.set(key, { at: Date.now(), body });
          if (cineJsonCache.size > 500) cineJsonCache.delete(cineJsonCache.keys().next().value);
        }
        res.statusCode = upstream.ok ? 200 : upstream.status;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Cache-Control", `public, max-age=${Math.floor(ttl / 1000)}`);
        return res.end(body);
      } finally { cineJsonInflight.delete(key); releaseInflight?.(); }
    }
    if (target.kind === "media" && req.method === "GET") {
      // Explicit play only, sequential hosts, initial + max 2 retries
      // with 2s then 5s backoff. No prewarm, no racing hosts.
      const ordered = target.host === "fallback"
        ? [["fallback", target.fallback], ["primary", target.url], ["fallback", target.fallback]]
        : [["primary", target.url], ["fallback", target.fallback], ["primary", target.url]];
      const mediaStartedAt = Date.now();
      for (let i = 0; i < ordered.length && !upstream && !clientAbort.signal.aborted; i += 1) {
        if (i) {
          if (Date.now() - mediaStartedAt > MEDIA_RETRY_POLICY.totalBudgetMs) break;
          await new Promise((r) => setTimeout(r, CASPER_LIMITS.retryDelaysMs[i - 1]));
        }
        const [name, url] = ordered[i];
        mediaAttempts = i + 1;
        let gated = null;
        try {
          gated = await fetchBounded(url, { method: req.method, headers }, timeoutMs, clientAbort.signal);
          const upstreamRes = gated.value;
          if (!upstreamRes?.ok) { try { await upstreamRes?.body?.cancel(); } catch { /* ignore */ } gated.release(); source = name; continue; }
          const type = upstreamRes.headers.get("content-type") || "";
          if (!/^video\//i.test(type) && !/mpegurl/i.test(type) && !/octet-stream/i.test(type)) { try { await upstreamRes.body?.cancel(); } catch { /* ignore */ } gated.release(); continue; }
          const { reader, firstChunk } = await readFirstChunk(upstreamRes);
          const sniffed = sniffMediaType(firstChunk);
          if (!sniffed && !/^video\//i.test(type)) { try { await reader.cancel(); } catch { /* ignore */ } gated.release(); continue; }
          upstream = upstreamRes; source = name; mediaReader = reader; mediaFirstChunk = firstChunk; sniffedType = sniffed;
          releaseGate = gated.release;
        } catch { gated?.release(); source = name; }
      }
    } else {
      // HEAD media: one gated call, no retry storm for a probe.
      try {
        const gated = await fetchBounded(target.url, { method: req.method, headers }, timeoutMs, clientAbort.signal);
        upstream = gated.value; releaseGate = gated.release;
      } catch { upstream = null; }
    }
    if (mediaAttempts) res.setHeader("X-BMFlix-Media-Attempts", String(mediaAttempts));
    if (!upstream) return sendError(res, 502, "Backup playback is temporarily unavailable.", endpoint);
    const type = sniffedType || upstream.headers.get("content-type") || "";
    if (upstream.ok && !/^video\//i.test(type) && !/mpegurl/i.test(type) && !/octet-stream/i.test(type)) { releaseGate(); return sendError(res, 502, "Backup returned an unsupported media response.", endpoint); }
    res.setHeader("Cache-Control", "no-store"); res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Accel-Buffering", "no");
    const total = Number(upstream.headers.get("content-length")) || 0;
    const range = upstream.status === 200 && total > 0 ? parseByteRange(req.headers.range, total) : null;
    try {
      if (range?.unsatisfiable) {
        res.statusCode = 416; res.setHeader("Content-Range", `bytes */${total}`); res.setHeader("Accept-Ranges", "bytes");
        try { await upstream.body?.cancel(); } catch { /* ignore */ }
        return res.end();
      }
      if (range) {
        res.statusCode = 206;
        res.setHeader("Content-Type", type || "video/mp4");
        res.setHeader("Accept-Ranges", "bytes");
        res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${total}`);
        res.setHeader("Content-Length", String(range.end - range.start + 1));
        const etag = upstream.headers.get("etag"); if (etag) res.setHeader("ETag", etag);
        if (req.method === "HEAD" || !upstream.body) { try { await upstream.body?.cancel(); } catch { /* ignore */ } return res.end(); }
        res.flushHeaders?.();
        const rangeSource = mediaReader ? Readable.from(mediaChunks(mediaReader, mediaFirstChunk)) : Readable.fromWeb(upstream.body);
        await pipeline(rangeSource, createRangeSliceStream(range.start, range.end), res); return;
      }
      res.statusCode = upstream.status;
      for (const h of allowedHeaders) { const v = upstream.headers.get(h); if (v) res.setHeader(h, v); }
      if (sniffedType) res.setHeader("Content-Type", sniffedType);
      if (upstream.ok && total > 0) res.setHeader("Accept-Ranges", "bytes");
      if (req.method === "HEAD" || !upstream.body) return res.end();
      res.flushHeaders?.();
      await pipeline(mediaReader ? Readable.from(mediaChunks(mediaReader, mediaFirstChunk)) : Readable.fromWeb(upstream.body), res); return;
    } finally { releaseGate(); }
  } catch { releaseGate(); if (!res.headersSent) sendError(res, 502, "Backup playback is temporarily unavailable.", endpoint); else res.destroy(); }
}
