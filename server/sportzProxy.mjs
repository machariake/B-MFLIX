// XSPACE2 SPORTZ (XCASPER SPACE, user-approved 2026-12-28).
// Same Casper politeness contract: shared global gate 60/min, max 4
// concurrent, max 2 retries (2s/5s), no prewarm, caches+single-flight.
// HLS sources only: DASH URLs and any keys are stripped server-side
// and never reach clients. Upstream host allowlisted; same-origin only.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { providerGate, withProviderCall, isRetryableStatus } from "./providerGate.mjs";
export const SPORTZ_ORIGIN = "https://sportz.xcasper.tech";
const HOST = "sportz.xcasper.tech";
const TTL = { live: 60_000, matches: 5 * 60_000, sports: 10 * 60_000, match: 5 * 60_000, standings: 60 * 60_000, highlights: 30 * 60_000 };
const cache = new Map(); const inflight = new Map();
const img = (v) => { try { const u = new URL(v); return u.hostname === HOST && u.pathname === "/api/img" ? `/api/sportz/img?${u.searchParams}` : null; } catch { return null; } };
// Match HLS sources are unlabelled ("Admin N"): the feed behind a
// generic broadcaster channel (Sky Sport 1 NZ, DAZN, Event SD Stream)
// may be showing something else entirely — darts under a cricket
// label, 2026-12-28. A specific match stream is only confirmed when
// a sport-specific channel is listed (Sky Sports Cricket, Willow
// Cricket) and no generic broadcaster contaminates the list, unless
// EPG/event tokens confirm it (none in payload today). 24/7 channels
// are the content themselves, always confirmed.
const SPORT_TOKENS = { cricket: ["cricket"], football: ["football", "soccer", "premier league", "la liga", "bundesliga", "serie a", "champions league"],
  rugby: ["rugby"], tennis: ["tennis"], golf: ["golf"], basketball: ["basketball", "nba"], hockey: ["hockey", "nhl"],
  fight: ["ufc", "boxing", "fight"], "american-football": ["nfl", "american football"], motorsport: ["f1", "formula", "motogp"] };
export function isGenericBroadcaster(name = "") {
  const n = String(name).toLowerCase();
  return /\bsky sports?\s*\d/.test(n) || /^sky sports?$/.test(n.trim()) || /\bdazn\b/.test(n)
    || /event\s+(sd|hd)?\s*stream/.test(n) || /\b(bein|supersport|espn|fox sports?)\s*\d/.test(n)
    || /main event/.test(n) || /^sky sports?\s+(nz|uk|au|usa?)$/.test(n.trim());
}
export function isSportSpecificChannel(event = {}, name = "") {
  const n = String(name).toLowerCase();
  return (SPORT_TOKENS[event.category] || [event.category]).filter(Boolean).some((t) => n.includes(t));
}
const isEventPlaceholder = (name = "") => /event\s+(sd|hd)?\s*stream/i.test(String(name));
// Upstream probe (Casper fix 2026-12-29 night): detail sources carry
// playable/format from probing the first segment — real TS/fMP4 is
// playable:true (sorted first upstream), GIF-disguised/unreachable
// is playable:false. Only playable:true may be offered as watchable.
// Back-compat: field absent (older payloads) keeps legacy rules.
export const isPlayableSource = (src) => src?.playable === true
  && !/^(gif|unreachable|unknown|dash)$/i.test(String(src?.format || ""));
const hasPlayableField = (src) => typeof src?.playable === "boolean";
export function hasConfirmedStream(e = {}) {
  if (e.playable === false) return false;
  if (!Array.isArray(e.sources) || !e.sources.length) return false;
  // Object sources with probe results: watchable only if at least
  // one HLS source probed playable. Code-only lists fall through.
  const probed = e.sources.filter((s) => s && typeof s === "object" && hasPlayableField(s));
  if (probed.length && !probed.some((s) => s.kind === "hls" && isPlayableSource(s))) return false;
  if (e.always_live) return true;
  const names = (e.tv_channels || []).map((c) => c?.name).filter(Boolean);
  if (names.some((n) => isSportSpecificChannel(e, n)) && !names.some((n) => isGenericBroadcaster(n))) return true;
  // Live list carries only source codes (["c"], no streams/watch):
  // detail streams are exact-match HLS labelled with the listed
  // channel (Melbourne Victory-Wellington, 2026-12-29). Card may
  // offer Watch when codes exist and a real channel is listed;
  // normalizeMatch re-confirms per exact-labelled detail source
  // and strips Admin/generic-placeholder feeds (darts case).
  return e.status === "live" && names.some((n) => !isEventPlaceholder(n));
}
export function scoreOf(e = {}) {
  const home = e.score?.home ?? e.home?.score ?? null;
  const away = e.score?.away ?? e.away?.score ?? null;
  return home === null && away === null ? null : { home, away };
}
export function normalizeEvent(e = {}) {
  if (!e.id) return null;
  const confirmed = hasConfirmedStream(e);
  const score = scoreOf(e);
  return { id: String(e.id), name: e.name || "", category: e.category || "", league: e.league || "", status: e.status || "",
    statusText: e.status_text || e.statusText || null, score, start: e.start || null,
    alwaysLive: Boolean(e.always_live), poster: img(e.poster), leagueLogo: img(e.league_logo),
    home: { name: e.home?.name || "", badge: img(e.home?.badge), score: score?.home ?? null },
    away: { name: e.away?.name || "", badge: img(e.away?.badge), score: score?.away ?? null },
    channels: (e.tv_channels || []).map((c) => c.name).filter(Boolean).slice(0, 4),
    confirmedStream: confirmed, hasStream: confirmed };
}
export function normalizeTournaments(payload) {
  return (payload?.tournaments || []).map((t) => ({ category: t.category || "", league: t.league || "", logo: img(t.logo),
    events: (t.events || []).map(normalizeEvent).filter(Boolean) })).filter((t) => t.events.length);
}
export function normalizeMatch(payload, tvSources = []) {
  const rawEvent = payload?.event || {};
  const event = normalizeEvent({ ...rawEvent, sources: payload?.sources || rawEvent.sources });
  const p = payload?.prediction || null;
  // Event score/status wins; prediction may still say "pre"/Scheduled
  // for a match already live upstream (2026-12-29).
  const score = event?.score
    ? { detail: event.statusText, home: event.score.home, away: event.score.away, venue: p?.venue || null }
    : p ? { detail: p.statusDetail || null, home: p.home?.score ?? null, away: p.away?.score ?? null, venue: p.venue || null } : null;
  const channelNames = new Set((rawEvent.tv_channels || []).map((c) => String(c?.name || "").toLowerCase()));
  const legacyConfirmed = event && (event.alwaysLive
    || ((rawEvent.tv_channels || []).some((c) => isSportSpecificChannel(rawEvent, c?.name))
      && !(rawEvent.tv_channels || []).some((c) => isGenericBroadcaster(c?.name))));
  const sources = (payload?.sources || [])
    .filter((src) => src?.kind === "hls" && typeof src.hls === "string"
      // Probed sources: playable:true only (GIF/false never offered).
      // Unprobed (field absent): legacy exact/legacy rules below.
      && (!hasPlayableField(src) || isPlayableSource(src)))
    .map((src) => {
      // Relative /api/hls/<matchId>?i=N (or same-host absolute) only;
      // foreign hosts never proxied. Served same-origin.
      let u; try { u = new URL(src.hls, SPORTZ_ORIGIN); } catch { return null; }
      const m = u.pathname.match(/^\/api\/hls\/([\w-]+)$/);
      if (u.hostname !== HOST || !m) return null;
      const index = Number(u.searchParams.get("i") ?? src.index ?? 0);
      const rawLabel = src.label || `Source ${index + 1}`;
      const exactChannel = channelNames.has(rawLabel.toLowerCase()) && !isEventPlaceholder(rawLabel);
      // Probed playable:true Admin source is attached to this exact
      // match and segment-proven (Tottenham-Brighton Admin advancing,
      // Alice 2026-12-30): watchable, Admin label stripped. Unprobed
      // Admin keeps legacy stripping (darts contamination case).
      const probedPlayable = hasPlayableField(src) && isPlayableSource(src);
      if (!event?.alwaysLive && !exactChannel && !legacyConfirmed && !probedPlayable) return null;
      const label = /^admin\b/i.test(rawLabel) ? `Source ${index + 1}` : rawLabel;
      return { index, label, kind: "hls", channel: exactChannel,
        playable: hasPlayableField(src) ? true : null,
        format: typeof src.format === "string" ? src.format.slice(0, 16) : null,
        src: `/api/sportz/hls/${encodeURIComponent(m[1])}/${index}` };
    }).filter(Boolean)
    // Probed-playable first (upstream sorts too; never trust order).
    .sort((a, b) => (b.playable === true) - (a.playable === true));
  for (const tv of tvSources) if (!sources.some((x) => x.src === tv.src)) sources.push(tv);
  if (event) { event.confirmedStream = sources.length > 0; event.hasStream = sources.length > 0; }
  return { ok: true, credit: "XCASPER SPACE", event, sources, playable: sources.length > 0,
    // Honest reason when every probed HLS source failed the probe.
    probeFailed: sources.length === 0
      && !(payload?.sources || []).some((x) => x?.kind === "hls" && isPlayableSource(x))
      && (payload?.sources || []).some((x) => x?.kind === "hls" && hasPlayableField(x) && !isPlayableSource(x)),
    unconfirmed: sources.length === 0,
    dashOnly: sources.length === 0 && (payload?.sources || []).some((x) => x?.kind === "dash"), score };
}
export function normalizeStandings(payload) {
  const groups = [];
  const walk = (node) => {
    const entries = node?.standings?.entries;
    if (Array.isArray(entries) && entries.length) groups.push({ name: node.name || "Standings", rows: entries.map((en, i) => {
      const stat = (n) => en.stats?.find((s) => s.name === n)?.displayValue ?? en.stats?.find((s) => s.name === n)?.value ?? null;
      return { rank: stat("rank") ?? i + 1, team: en.team?.displayName || en.team?.name || "", played: stat("gamesPlayed"), won: stat("wins"), drawn: stat("ties"), lost: stat("losses"), goalDifference: stat("pointDifferential"), points: stat("points") };
    }) });
    (node?.children || []).forEach(walk);
  };
  walk(payload?.standings);
  return { ok: true, credit: "XCASPER SPACE", name: payload?.standings?.name || "", groups };
}
const segPathOf = (v) => {
  try {
    const u = new URL(v, SPORTZ_ORIGIN);
    if (u.hostname !== HOST) return null;
    return `${u.pathname}${u.search}`;
  } catch { return null; }
};
// Nested fMP4 variant playlists (playable:true, 2026-12-30) carry
// relative segment/init URIs (010290.m4s, init.m4s) resolved against
// the origin playlist URL inside the relay seg token. The relay
// signature covers only the original u (resolved segment = 403
// "invalid or expired segment link", live-checked), so resolved
// segments are fetched direct from origin behind our own minted
// AES-GCM token (stable derived key, PLUTO cross-machine lesson):
// clients can never supply an arbitrary URL. Foreign absolute URLs
// in playlists stay untouched/never proxied.
const segTokenKey = () => createHash("sha256")
  .update(`bmflix-sportz-seg-v1:${process.env.SPORTZ_SEG_TOKEN_KEY || ""}`).digest();
const b64u = (b) => Buffer.from(b).toString("base64url");
export function mintSegToken(url) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", segTokenKey(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify({ u: url, exp: Date.now() + 10 * 60_000 }), "utf8"), cipher.final()]);
  return `tok.${b64u(iv)}.${b64u(cipher.getAuthTag())}.${b64u(data)}`;
}
export function readSegToken(token) {
  try {
    const [, iv, tag, data] = String(token).split(".");
    const decipher = createDecipheriv("aes-256-gcm", segTokenKey(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    const payload = JSON.parse(Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8"));
    if (!payload.u || payload.exp < Date.now()) return null;
    const u = new URL(payload.u);
    if (u.protocol !== "https:" || /^(localhost|.*\.local)$/i.test(u.hostname)
      || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname)) return null;
    return u.toString();
  } catch { return null; }
}
function relayRelative(uri, baseSegPath) {
  if (!baseSegPath || !uri || /[\s\\]/.test(uri) || /^[a-z][a-z0-9+.-]*:/i.test(uri) || uri.startsWith("//")) return null;
  try {
    const base = new URL(baseSegPath, SPORTZ_ORIGIN);
    if (base.pathname !== "/api/seg") return null;
    const origin = base.searchParams.get("u") || "";
    if (!/^https:\/\//i.test(origin)) return null;
    const resolved = new URL(uri, origin);
    if (resolved.protocol !== "https:") return null;
    return `/api/sportz/seg?u=${encodeURIComponent(mintSegToken(resolved.toString()))}`;
  } catch { return null; }
}
export function rewriteSportzPlaylist(text, baseSegPath = null) {
  return String(text).split(/\r?\n/).map((line) => {
    const t = line.trim();
    if (t.startsWith("#")) return line.replace(/URI="([^"]+)"/g, (m, uri) => {
      const path = segPathOf(uri);
      if (path && isAllowedSegPath(path)) return `URI="/api/sportz/seg?u=${encodeURIComponent(path)}"`;
      const rel = relayRelative(uri, baseSegPath);
      return rel ? `URI="${rel}"` : m;
    });
    const path = t ? segPathOf(t) : null;
    if (path && isAllowedSegPath(path)) return `/api/sportz/seg?u=${encodeURIComponent(path)}`;
    return relayRelative(t, baseSegPath) || line;
  }).join("\n");
}
// Segment tokens legitimately contain ".." inside the query string
// (checked live 2026-12-28: rejecting it 400'd every segment). Only
// the pathname must be exactly an allowlisted relay route.
export function isAllowedSegPath(v) {
  if (typeof v !== "string" || /[\s\\]/.test(v)) return false;
  try {
    const u = new URL(v, SPORTZ_ORIGIN);
    return u.hostname === HOST && (/^\/api\/(seg|img)$/.test(u.pathname) || /^\/api\/hls\/[\w-]+$/.test(u.pathname));
  } catch { return false; }
}
const normName = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
// A generic channel (e.g. "Sky Sport") being the listed broadcaster
// does NOT mean its current programme is this match — it showed darts
// under a cricket label (2026-12-28). TV fallback is only plausible
// when the channel itself is the 24/7 event, or its name carries a
// distinctive team/league token from this event. Otherwise honest
// unavailable beats wrong content.
const GENERIC = new Set(["sport","sports","channel","network","league","division","premier","live","tv","hd","the","and","women","mens","first","super","world","cup","grand","prix"]);
export function isPlausibleTvFallback(event = {}, channelName = "") {
  if (event.always_live) return normName(channelName) === normName(event.name);
  const chan = normName(channelName);
  const tokens = [event.home?.name, event.away?.name, event.league].filter(Boolean)
    .flatMap((v) => String(v).toLowerCase().split(/[^a-z0-9]+/))
    .filter((w) => w.length >= 4 && !GENERIC.has(w));
  return tokens.some((w) => chan.includes(w));
}
export function tvSourcesFromSearch(payload, wantedName, event = null) {
  const want = normName(wantedName);
  return (payload?.channels || [])
    .filter((c) => /^[0-9a-f]{6,16}$/i.test(c?.id || "") && normName(c.name) === want
      && (!event || isPlausibleTvFallback(event, c.name)))
    .map((c) => ({ index: 0, label: `${c.name} channel`, kind: "hls", tv: true, src: `/api/sportz/hls/${encodeURIComponent(c.id)}/0` }));
}
async function tvFallbackSources(payload, options) {
  const event = payload?.event || {};
  const listed = (event.tv_channels || []).map((c) => c?.name).filter(Boolean);
  const names = [...new Set([...(event.always_live ? [event.name] : []), ...listed]
    .filter((n) => isPlausibleTvFallback(event, n)))].slice(0, 3);
  const out = [];
  for (const name of names) {
    try {
      const v = await cached(`tvsearch:${normName(name)}`, TTL.sports,
        () => upstreamJson(`/api/tv/search?q=${encodeURIComponent(name)}`, options));
      out.push(...tvSourcesFromSearch(v, name, event));
    } catch { /* fallback is best-effort; honest empty stays */ }
    if (out.length >= 3) break;
  }
  return out.slice(0, 3);
}
async function upstreamJson(path, options = {}) {
  const { value, release } = await withProviderCall(async () => {
    const res = await (options.fetchImpl || fetch)(`${SPORTZ_ORIGIN}${path}`, { headers: { Accept: "application/json", "User-Agent": "BMFlix/1.0" }, signal: AbortSignal.timeout(20_000), redirect: "error" });
    if (isRetryableStatus(res.status)) { await res.arrayBuffer().catch(() => {}); const e = new Error(`upstream ${res.status}`); e.status = res.status; throw e; }
    return res;
  }, { gate: options.gate || providerGate, sleep: options.sleep });
  try { if (!value.ok) { const e = new Error(`upstream ${value.status}`); e.status = value.status; throw e; } return await value.json(); }
  finally { release(); }
}
async function cached(key, ttl, loader) {
  const hit = cache.get(key); if (hit && hit.expires > Date.now()) return hit.value;
  if (inflight.has(key)) return inflight.get(key);
  const p = loader().then((v) => { cache.set(key, { expires: Date.now() + ttl, value: v }); return v; }).finally(() => inflight.delete(key));
  inflight.set(key, p); return p;
}
function sendJson(res, status, body, secs = 0) { res.statusCode = status; res.setHeader("Content-Type", "application/json; charset=utf-8"); res.setHeader("Cache-Control", secs ? `public, max-age=${secs}, stale-while-revalidate=3600` : "no-store"); res.end(JSON.stringify(body)); }
const clean = (v, n = 60) => String(v || "").trim().slice(0, n).replace(/[^\w .&'/-]/g, "");
// Delivery resilience (2026-12-29 live football 0/5): upstream
// playlist intermittently 502/hangs and the segment relay can hang
// with zero bytes for 100s+ (GIF-wrapped origin segments it must
// convert). Passing a 502 body through as octet-stream killed
// hls.js instantly; hanging segments held the player at 0:00 until
// the client gave up. Bounded retries within Casper limits
// (max 2 retries, 2s/5s backoff), per-attempt timeouts, honest
// 502 JSON after retries so the player can retry/fail over.
const sleepMs = (options, ms) => options.sleep ? options.sleep(ms) : new Promise((r) => setTimeout(r, ms));
async function fetchDelivery(path, options, { headers = {}, timeoutMs = 15_000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const upstream = await (options.fetchImpl || fetch)(`${SPORTZ_ORIGIN}${path}`,
      { headers: { "User-Agent": "BMFlix/1.0", ...headers }, signal: ctrl.signal, redirect: "follow" });
    const host = (() => { try { return new URL(upstream.url || SPORTZ_ORIGIN).hostname; } catch { return ""; } })();
    if (host && host !== HOST) { await upstream.body?.cancel().catch(() => {}); const e = new Error("foreign host"); e.status = 502; throw e; }
    return { upstream, ctrl, timer };
  } catch (e) { clearTimeout(timer); throw e; }
}
const retryableDelivery = (status) => [429, 502, 503, 504].includes(status);
async function proxyPlaylist(req, res, path, options) {
  let lastStatus = 502;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await sleepMs(options, attempt === 1 ? 2_000 : 5_000);
    try {
      const { upstream, timer } = await fetchDelivery(path, options, { timeoutMs: options.deliveryTimeoutMs || 15_000 });
      try {
        const text = await upstream.text();
        if (upstream.ok && text.trimStart().startsWith("#EXTM3U")) {
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
          res.setHeader("Cache-Control", "no-store");
          res.setHeader("X-Accel-Buffering", "no");
          return res.end(rewriteSportzPlaylist(text));
        }
        lastStatus = upstream.status || 502;
        if (!retryableDelivery(lastStatus) && upstream.ok) break;
      } finally { clearTimeout(timer); }
    } catch { lastStatus = 502; }
  }
  return sendJson(res, 502, { ok: false, error: "Stream unavailable right now. Try again in a moment.", credit: "XCASPER SPACE" });
}
async function proxyDelivery(req, res, path, options = {}) {
  if (path.startsWith("/api/hls/")) return proxyPlaylist(req, res, path, options);
  const isSeg = path.startsWith("/api/seg");
  // Segment: initial + 1 retry. First-byte budget 20s per attempt:
  // a relay that has sent nothing by then is hung, not slow, and
  // holding the socket only blocks failover. Body may then stream
  // for up to 60s total.
  const attempts = isSeg ? 2 : 1;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt) await sleepMs(options, 2_000);
    let ctrl; let timer;
    try {
      const got = await fetchDelivery(path, options, {
        headers: req.headers?.range ? { Range: req.headers.range } : {},
        timeoutMs: options.deliveryTimeoutMs || (isSeg ? 20_000 : 30_000),
      });
      const upstream = got.upstream; ctrl = got.ctrl; timer = got.timer;
      if (!upstream.ok && retryableDelivery(upstream.status) && attempt < attempts - 1) {
        clearTimeout(timer); await upstream.body?.cancel().catch(() => {}); continue;
      }
      const type = upstream.headers.get("content-type") || "";
      if (/mpegurl|m3u8/i.test(type)) {
        const text = await upstream.text(); clearTimeout(timer);
        if (text.trimStart().startsWith("#EXTM3U")) {
          res.statusCode = upstream.status;
          res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
          res.setHeader("Cache-Control", "no-store");
          return res.end(rewriteSportzPlaylist(text, path));
        }
        if (attempt < attempts - 1) continue;
        return sendJson(res, 502, { ok: false, error: "Stream unavailable right now. Try again in a moment.", credit: "XCASPER SPACE" });
      }
      // Read the first chunk before sending headers so a hung relay
      // fails within the first-byte budget instead of sending a
      // 200 that never delivers (hls.js treats that as fatal).
      const reader = upstream.body?.getReader();
      let first = null;
      if (reader) {
        req.on?.("close", () => { ctrl.abort(); reader.cancel().catch(() => {}); });
        first = await reader.read();
        if (first.done && isSeg && attempt < attempts - 1) { clearTimeout(timer); continue; }
        // Nested variant playlist disguised as image/* (fMP4
        // playable sources): detect by content, rewrite relative
        // segment/init URIs through the relay, serve as mpegurl.
        if (isSeg && first && !first.done
          && Buffer.from(first.value).toString("utf8", 0, 16).trimStart().startsWith("#EXTM3U")) {
          const chunks = [Buffer.from(first.value)];
          for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(Buffer.from(value)); }
          clearTimeout(timer);
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
          res.setHeader("Cache-Control", "no-store");
          res.setHeader("X-Accel-Buffering", "no");
          return res.end(rewriteSportzPlaylist(Buffer.concat(chunks).toString("utf8"), path));
        }
      }
      clearTimeout(timer);
      const bodyTimer = setTimeout(() => ctrl.abort(), 60_000);
      res.statusCode = upstream.status;
      // Origin segments are GIF-wrapped; a converted segment must
      // never reach the player labelled image/* (native HLS
      // rejects it). Segments are TS unless proven otherwise.
      res.setHeader("Content-Type", isSeg && (!type || /^image\//i.test(type)) ? "video/MP2T" : (type || "application/octet-stream"));
      for (const h of ["content-length", "content-range", "accept-ranges"]) { const v = upstream.headers.get(h); if (v) res.setHeader(h, v); }
      res.setHeader("Cache-Control", path.startsWith("/api/img") ? "public, max-age=86400" : "no-store");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders?.();
      try {
        if (first && !first.done) {
          if (!res.write(Buffer.from(first.value))) await new Promise((r) => res.once("drain", r));
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!res.write(Buffer.from(value))) await new Promise((r) => res.once("drain", r));
          }
        }
      } finally { clearTimeout(bodyTimer); }
      return res.end();
    } catch (e) {
      clearTimeout(timer);
      if (attempt < attempts - 1 && !res.headersSent) continue;
      if (!res.headersSent) return sendJson(res, 502, { ok: false, error: "Stream unavailable right now. Try again in a moment.", credit: "XCASPER SPACE" });
      return res.end();
    }
  }
  return sendJson(res, 502, { ok: false, error: "Stream unavailable right now. Try again in a moment.", credit: "XCASPER SPACE" });
}
// Direct origin segment behind a minted token (nested fMP4 only).
async function proxyDirectSegment(req, res, url, options = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), options.deliveryTimeoutMs || 20_000);
  try {
    const upstream = await (options.fetchImpl || fetch)(url, {
      headers: { "User-Agent": "BMFlix/1.0", ...(req.headers?.range ? { Range: req.headers.range } : {}) },
      signal: ctrl.signal, redirect: "follow",
    });
    if (!upstream.ok && upstream.status !== 206) {
      clearTimeout(timer); await upstream.body?.cancel().catch(() => {});
      return sendJson(res, 502, { ok: false, error: "Stream unavailable right now. Try again in a moment.", credit: "XCASPER SPACE" });
    }
    const reader = upstream.body?.getReader();
    let first = null;
    if (reader) { req.on?.("close", () => { ctrl.abort(); reader.cancel().catch(() => {}); }); first = await reader.read(); }
    if (first && !first.done && Buffer.from(first.value).toString("utf8", 0, 16).trimStart().startsWith("#EXTM3U")) {
      const chunks = [Buffer.from(first.value)];
      for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(Buffer.from(value)); }
      clearTimeout(timer);
      res.statusCode = 200; res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
      res.setHeader("Cache-Control", "no-store"); res.setHeader("X-Accel-Buffering", "no");
      return res.end(rewriteSportzPlaylist(Buffer.concat(chunks).toString("utf8"),
        `/api/seg?u=${encodeURIComponent(url)}`));
    }
    clearTimeout(timer);
    const bodyTimer = setTimeout(() => ctrl.abort(), 60_000);
    res.statusCode = upstream.status;
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/octet-stream");
    for (const h of ["content-length", "content-range", "accept-ranges"]) { const v = upstream.headers.get(h); if (v) res.setHeader(h, v); }
    res.setHeader("Cache-Control", "no-store"); res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
    try {
      if (first && !first.done) {
        if (!res.write(Buffer.from(first.value))) await new Promise((r) => res.once("drain", r));
        for (;;) { const { done, value } = await reader.read(); if (done) break;
          if (!res.write(Buffer.from(value))) await new Promise((r) => res.once("drain", r)); }
      }
    } finally { clearTimeout(bodyTimer); }
    return res.end();
  } catch {
    clearTimeout(timer);
    if (!res.headersSent) return sendJson(res, 502, { ok: false, error: "Stream unavailable right now. Try again in a moment.", credit: "XCASPER SPACE" });
    return res.end();
  }
}
export async function handleSportzRequest(request, response, options = {}) {
  const url = new URL(request.url || "/", "http://bmflix.local"); const path = url.pathname;
  if (request.method !== "GET") return sendJson(response, 405, { ok: false, error: "Method not allowed." });
  try {
    if (path === "/api/sportz/live") { const v = await cached("live", TTL.live, () => upstreamJson("/api/live", options)); return sendJson(response, 200, { ok: true, credit: "XCASPER SPACE", tournaments: normalizeTournaments(v) }, 60); }
    if (path === "/api/sportz/sports") { const v = await cached("sports", TTL.sports, () => upstreamJson("/api/sports", options)); return sendJson(response, 200, { ok: true, credit: "XCASPER SPACE", sports: v.sports || [] }, 600); }
    if (path === "/api/sportz/matches") { const date = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("date") || "") ? url.searchParams.get("date") : new Date().toISOString().slice(0, 10);
      const v = await cached(`matches:${date}`, TTL.matches, () => upstreamJson(`/api/matches?date=${date}`, options));
      return sendJson(response, 200, { ok: true, credit: "XCASPER SPACE", date, total: v.total ?? null, tournaments: normalizeTournaments(v) }, 300); }
    if (path === "/api/sportz/standings") { const sport = clean(url.searchParams.get("sport"), 20) || "soccer"; const league = clean(url.searchParams.get("league"), 20) || "eng.1";
      const v = await cached(`standings:${sport}:${league}`, TTL.standings, () => upstreamJson(`/api/standings?sport=${encodeURIComponent(sport)}&league=${encodeURIComponent(league)}`, options));
      return sendJson(response, 200, normalizeStandings(v), 3600); }
    const m = path.match(/^\/api\/sportz\/match\/([\w-]+)$/);
    if (m) { const v = await cached(`v5:match:${m[1]}`, TTL.match, () => upstreamJson(`/api/match/${encodeURIComponent(m[1])}`, options));
      // TV fallback also when HLS exists but every source probed
      // unplayable (GIF/unreachable) — plausible-channel rules apply.
      const hasHls = (v.sources || []).some((x) => x?.kind === "hls" && x.hls && (!hasPlayableField(x) || isPlayableSource(x)));
      const tv = hasHls ? [] : await tvFallbackSources(v, options);
      return sendJson(response, 200, normalizeMatch(v, tv), 60); }
    const h = path.match(/^\/api\/sportz\/hls\/([\w-]+)\/(\d+)$/);
    if (h) return proxyDelivery(request, response, `/api/hls/${encodeURIComponent(h[1])}?i=${h[2]}`, options);
    if (path === "/api/sportz/seg") { const u = url.searchParams.get("u") || "";
      if (u.startsWith("tok.")) { const direct = readSegToken(u); if (!direct) return sendJson(response, 400, { ok: false, error: "Bad segment." }); return proxyDirectSegment(request, response, direct, options); }
      if (!isAllowedSegPath(u)) return sendJson(response, 400, { ok: false, error: "Bad segment." }); return proxyDelivery(request, response, u, options); }
    if (path === "/api/sportz/img") { const u = url.searchParams.get("u") || ""; if (!/^[\w+/=-]+$/.test(u)) return sendJson(response, 400, { ok: false, error: "Bad image." }); return proxyDelivery(request, response, `/api/img?u=${encodeURIComponent(u)}`, options); }
    return sendJson(response, 404, { ok: false, error: "Unknown Sportz route." });
  } catch (e) { const s = e?.status === 404 ? 404 : 502; return sendJson(response, s, { ok: false, error: s === 404 ? "Match not found." : "Sportz is temporarily unavailable. Fixtures below still work.", credit: "XCASPER SPACE" }); }
}
export const __test = { cache, TTL };
