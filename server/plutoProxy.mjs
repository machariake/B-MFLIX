// PLUTO Live TV (PLUTO API by XCASPER SPACE; Casper: free to
// integrate, no terms, no Beta label, do not spam). Same politeness
// contract: shared gate, caches, single-flight. Clients only see
// same-origin /api/pluto/* URLs, and playlist segment/key/variant
// URLs are rewritten to opaque same-origin tokens so relay URLs and
// upstream links never reach the client.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { providerGate, withProviderCall, isRetryableStatus } from "./providerGate.mjs";

export const PLUTO_ORIGIN = "https://pluto.xcasper.tech";
export const PLUTO_REGIONS = Object.freeze(["us", "uk", "fr", "de", "br", "au", "ca", "es", "it", "mx"]);
const TTL = { regions: 60 * 60_000, categories: 60 * 60_000, channels: 10 * 60_000, watch: 5 * 60_000 };
const cache = new Map(); // key -> {expires, value}
const inflight = new Map();

export const cleanRegion = (v) => {
  const r = String(v || "us").trim().toLowerCase();
  return PLUTO_REGIONS.includes(r) ? r : "us";
};
const cleanText = (v, max = 80) => String(v || "").trim().slice(0, max).replace(/[<>"`\\]/g, "").replace(/\s+/g, " ");

export function plutoLogoUrl(logo) {
  try {
    const u = new URL(String(logo || ""));
    if (u.protocol !== "https:" || u.hostname !== "images.pluto.tv") return null;
    if (u.pathname === "/MISSING" || !/^\/(channels|assets)\//.test(u.pathname)) return null;
    return `/api/pluto/logo?u=${encodeURIComponent(u.href)}`;
  } catch { return null; }
}
export function normalizePlutoChannel(raw = {}, region = "us") {
  const slug = String(raw.slug || "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) return null;
  return {
    slug,
    name: String(raw.name || slug).trim(),
    category: raw.category || null,
    region: cleanRegion(raw.region || region),
    summary: raw.summary && raw.summary !== "TBD" ? String(raw.summary).trim().slice(0, 180) : null,
    logo: plutoLogoUrl(raw.logo),
  };
}
export function normalizePlutoChannels(list, region = "us") {
  const seen = new Set(); const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const ch = normalizePlutoChannel(raw, region);
    if (ch && !seen.has(ch.slug)) { seen.add(ch.slug); out.push(ch); }
  }
  return out;
}
// Only relay URLs on the allowlisted upstream host may be proxied.
export function isAllowedPlutoStreamUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && u.hostname === "pluto.xcasper.tech"
      && /^(\/s\/|\/api\/stream$|\/p\/)/.test(u.pathname);
  } catch { return false; }
}
export function normalizePlutoWatch(payload, slug, region = "us") {
  const r = cleanRegion(region);
  const streams = (Array.isArray(payload?.streams) ? payload.streams : [])
    .filter((s) => s && s.playable !== false && isAllowedPlutoStreamUrl(s.stream || ""))
    .map((s, i) => ({
      index: typeof s.index === "number" ? s.index : i,
      kind: "hls",
      quality: s.quality || null,
      src: `/api/pluto/stream/${encodeURIComponent(slug)}/${typeof s.index === "number" ? s.index : i}?region=${r}`,
    }));
  const channel = normalizePlutoChannel({ ...(payload?.channel || {}), slug, region: r }, r) || { slug, name: slug, category: null, region: r, summary: null, logo: null };
  return { ok: true, channel, playable: streams.length > 0, streams, credit: "XCASPER SPACE" };
}

// Opaque segment tokens. Two stateless forms, because Fly can route
// consecutive playlist requests to different machines (measured live
// 2026-12-29: server-side token map minted on one machine 400ed on
// the next), and embedding a ~2.5k-char upstream variant URL in the
// client URL (even encrypted, ~3.5k chars) hung through the
// Cloudflare/nginx path (2k-char URLs return at once, 3.5k hang):
// - Master-playlist refs are short and reconstructable:
//   t=m.<slug>.<region>.<index>.variant<n>|media<n> — the server
//   refetches the (briefly cached) master and picks that URI.
// - Variant-playlist segment/key URIs are short upstream (~231
//   chars), so they travel as AES-256-GCM tokens (~340 chars). The
//   token key MUST be identical on every machine: a per-process
//   random key made key/segment requests 400 whenever Fly routed
//   them to a different machine than the one that minted the token
//   (measured live 2026-12-29: same key URL 400/200/400, segment
//   206/206/400), so hls.js died on its first key fetch and the
//   channel showed unavailable. The key is derived from a stable
//   server-side value (env override PLUTO_SEGMENT_TOKEN_KEY); it is
//   never shipped to the client. This is opacity for relay URLs,
//   not protection of a secret: the token itself is the bearer.
// Nothing upstream-shaped (host, relay path, encoded origin URL) is
// visible to the client either way.
const tokenKey = createHash("sha256")
  .update(process.env.PLUTO_SEGMENT_TOKEN_KEY || "bmflix-pluto-segment-token-v1")
  .digest();
export function encodeSegmentToken(target) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", tokenKey, iv);
  const body = Buffer.concat([cipher.update(String(target), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}
export function decodeSegmentToken(token) {
  try {
    const raw = Buffer.from(String(token || ""), "base64url");
    if (raw.length < 12 + 16 + 1 || raw.length > 4096) return null;
    const decipher = createDecipheriv("aes-256-gcm", tokenKey, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  } catch { return null; }
}
export const masterRefToken = ({ slug, region, index }, kind, n) =>
  `m.${slug}.${cleanRegion(region)}.${index}.${kind}${n}`;
export function parseMasterRef(token) {
  const m = String(token || "").match(/^m\.([a-z0-9-]+)\.([a-z]{2})\.(\d+)\.(variant|media)(\d+)$/);
  if (!m || !PLUTO_REGIONS.includes(m[2])) return null;
  return { slug: m[1], region: m[2], index: Number(m[3]), kind: m[4], n: Number(m[5]) };
}
// Rewrite an HLS playlist so variants/segments/keys/subtitles stay
// same-origin. With a master context, variant/media URIs become
// short reconstructable refs; otherwise allowlisted-host URIs become
// encrypted tokens. Foreign lines are left untouched, never proxied.
export function rewritePlutoPlaylist(text, baseUrl, context = null) {
  let variant = 0; let media = 0;
  const rewrite = (uri, isMedia) => {
    try {
      const abs = new URL(uri, baseUrl).href;
      if (new URL(abs).hostname !== "pluto.xcasper.tech") return uri;
      if (context) return `/api/pluto/segment?t=${masterRefToken(context, isMedia ? "media" : "variant", isMedia ? media++ : variant++)}`;
      return `/api/pluto/segment?t=${encodeSegmentToken(abs)}`;
    } catch { return uri; }
  };
  return String(text).split(/\r?\n/).flatMap((line) => {
    const trimmed = line.trim();
    if (!trimmed) return [line];
    // Master only: drop separate AUDIO/SUBTITLES renditions. Measured
    // 2026-12-29 TV Land Drama: every variant already carries muxed
    // AAC (ffprobe avc1.64001f + mp4a.40.2), while the alt-audio
    // playlist resolves through a per-machine cached master, so
    // variant/audio can land on different upstream sessions and
    // hls.js stalls black at 0:00 syncing them. Muxed-only also
    // halves upstream playlist/segment requests (don't spam).
    if (context && trimmed.startsWith("#EXT-X-MEDIA:")) return [];
    if (trimmed.startsWith("#")) {
      let out = line.replace(/URI="([^"]+)"/g, (m, uri) => `URI="${rewrite(uri, true)}"`);
      if (context) out = out.replace(/,(?:AUDIO|SUBTITLES)="[^"]*"/g, "");
      return [out];
    }
    return [rewrite(trimmed, false)];
  }).join("\n");
}
// Extract master URIs in the same enumeration rewritePlutoPlaylist
// used: bare lines are variants, URI="..." attributes are media.
export function masterPlaylistRefs(text, baseUrl) {
  const variants = []; const media = [];
  for (const line of String(text).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("#")) {
      for (const m of line.matchAll(/URI="([^"]+)"/g)) {
        try { const abs = new URL(m[1], baseUrl).href; if (new URL(abs).hostname === "pluto.xcasper.tech") media.push(abs); } catch { /* skip */ }
      }
    } else {
      try { const abs = new URL(trimmed, baseUrl).href; if (new URL(abs).hostname === "pluto.xcasper.tech") variants.push(abs); } catch { /* skip */ }
    }
  }
  return { variants, media };
}
const masterCache = new Map(); // slug:region:index -> {expires, text, baseUrl}
// Master/variant URIs carry an upstream session. Caching the master
// 10 minutes meant every variant refresh reused that session until
// it rotated/expired, then playback stalled fatally (~1:44 into TV
// Land Drama, 2026-12-29) with no fresh-master path. 90s keeps the
// session fresh (watch JSON stays cached/gated; master fetch is
// stream delivery) and failures below invalidate + refetch once.
const MASTER_TTL_MS = 90_000;
function invalidateMaster(slug, region, index) {
  masterCache.delete(`${slug}:${region}:${index}`);
  cache.delete(`watch:${region}:${slug}`);
}
async function loadMasterPlaylist(slug, region, index, options, fresh = false) {
  const key = `${slug}:${region}:${index}`;
  const hit = masterCache.get(key);
  if (!fresh && hit && hit.expires > Date.now()) return hit;
  const value = await loadWatch(slug, region, options, fresh);
  const stream = (value.streams || []).find((s) => String(s.index) === String(index));
  if (!stream || stream.playable === false || !isAllowedPlutoStreamUrl(stream.stream || "")) {
    if (!fresh) { invalidateMaster(slug, region, index); return loadMasterPlaylist(slug, region, index, options, true); }
    return null;
  }
  const upstream = await (options.fetchImpl || fetch)(stream.stream, {
    headers: { "User-Agent": "BMFlix/1.0" }, signal: AbortSignal.timeout(60_000), redirect: "follow",
  });
  if (!upstream.ok) {
    await upstream.arrayBuffer().catch(() => {});
    if (!fresh) { invalidateMaster(slug, region, index); return loadMasterPlaylist(slug, region, index, options, true); }
    return null;
  }
  const entry = { text: await upstream.text(), baseUrl: upstream.url || stream.stream, expires: Date.now() + MASTER_TTL_MS };
  masterCache.set(key, entry);
  return entry;
}

async function upstreamJson(path, { fetchImpl = fetch, gate = providerGate, sleep } = {}) {
  const { value, release } = await withProviderCall(async () => {
    const res = await fetchImpl(`${PLUTO_ORIGIN}${path}`, {
      headers: { Accept: "application/json", "User-Agent": "BMFlix/1.0" },
      signal: AbortSignal.timeout(20_000), redirect: "error",
    });
    if (isRetryableStatus(res.status)) { await res.arrayBuffer().catch(() => {}); const e = new Error(`upstream ${res.status}`); e.status = res.status; throw e; }
    return res;
  }, { gate, sleep });
  try {
    if (!value.ok) { const e = new Error(`upstream ${value.status}`); e.status = value.status; throw e; }
    return await value.json();
  } finally { release(); }
}
async function cached(key, ttl, loader) {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return { value: hit.value, cached: true };
  if (inflight.has(key)) return { value: await inflight.get(key), cached: true };
  const promise = loader().then((value) => { cache.set(key, { expires: Date.now() + ttl, value }); return value; })
    .finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return { value: await promise, cached: false };
}
function sendJson(response, status, body, cacheSeconds = 0) {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", cacheSeconds ? `public, max-age=${cacheSeconds}, stale-while-revalidate=3600` : "no-store");
  response.end(JSON.stringify(body));
}
const channelsPage = (value, region, page) => {
  const channels = normalizePlutoChannels(value.items || value.channels, region);
  const total = typeof value.total === "number" ? value.total : channels.length;
  const totalPages = typeof value.totalPages === "number" ? value.totalPages : (channels.length ? page : 0);
  return { channels, total, totalPages, hasMore: page < totalPages };
};
async function loadChannels({ region, category, q, page }, options) {
  let path;
  if (q) path = `/api/search?${new URLSearchParams({ q, region, page: String(page) })}`;
  else if (category) path = `/api/browse?${new URLSearchParams({ region, category, page: String(page) })}`;
  else path = `/api/channels?${new URLSearchParams({ region, page: String(page), limit: "30" })}`;
  const { value } = await cached(`channels:${path}`, TTL.channels, () => upstreamJson(path, options));
  return channelsPage(value, region, page);
}
async function loadWatch(slug, region, options, fresh = false) {
  const key = `watch:${region}:${slug}`;
  if (fresh) {
    // Bounded same-channel reload: bypass the 5-minute watch cache
    // so a rotated upstream session is replaced. Still one gated
    // upstream call, only on explicit play/reload (no spam).
    const value = await upstreamJson(`/api/watch/${encodeURIComponent(slug)}?region=${region}`, options);
    cache.set(key, { expires: Date.now() + TTL.watch, value });
    return value;
  }
  const { value } = await cached(key, TTL.watch,
    () => upstreamJson(`/api/watch/${encodeURIComponent(slug)}?region=${region}`, options));
  return value;
}

export async function handlePlutoRequest(request, response, options = {}) {
  const url = new URL(request.url || "/", "http://bmflix.local");
  const path = url.pathname;
  if (request.method !== "GET") return sendJson(response, 405, { ok: false, error: "Method not allowed." });
  try {
    if (path === "/api/pluto/home") {
      const region = cleanRegion(url.searchParams.get("region"));
      const [regions, categories, page] = await Promise.all([
        cached("regions", TTL.regions, () => upstreamJson("/api/regions", options)),
        cached(`categories:${region}`, TTL.categories, () => upstreamJson(`/api/categories?region=${region}`, options)),
        loadChannels({ region, category: "", q: "", page: 1 }, options),
      ]);
      return sendJson(response, 200, {
        ok: true, credit: "XCASPER SPACE", region,
        regions: (regions.value.regions || [])
          .filter((r) => PLUTO_REGIONS.includes(String(r.region || "").toLowerCase()))
          .map((r) => ({ code: String(r.region).toLowerCase(), name: r.name || String(r.region).toUpperCase(), count: r.channels ?? null })),
        categories: (categories.value.categories || []).map((c) => ({ id: c.name, label: c.name, count: c.count ?? null })),
        channels: page.channels, total: page.total, totalPages: page.totalPages, hasMore: page.hasMore, page: 1,
      }, 600);
    }
    if (path === "/api/pluto/channels") {
      const region = cleanRegion(url.searchParams.get("region"));
      const category = cleanText(url.searchParams.get("category"), 60);
      const q = cleanText(url.searchParams.get("q"));
      const page = Math.min(200, Math.max(1, Number(url.searchParams.get("page")) || 1));
      const result = await loadChannels({ region, category, q, page }, options);
      return sendJson(response, 200, { ok: true, credit: "XCASPER SPACE", region, page, ...result }, 600);
    }
    const watchMatch = path.match(/^\/api\/pluto\/watch\/([a-z0-9-]+)$/i);
    if (watchMatch) {
      const slug = watchMatch[1].toLowerCase();
      const region = cleanRegion(url.searchParams.get("region"));
      return sendJson(response, 200, normalizePlutoWatch(await loadWatch(slug, region, options), slug, region), 300);
    }
    const streamMatch = path.match(/^\/api\/pluto\/stream\/([a-z0-9-]+)\/(\d+)$/i);
    if (streamMatch) {
      const slug = streamMatch[1].toLowerCase();
      const region = cleanRegion(url.searchParams.get("region"));
      const index = Number(streamMatch[2]);
      const master = await loadMasterPlaylist(slug, region, index, options, url.searchParams.has("fresh"));
      if (!master) return sendJson(response, 404, { ok: false, error: "Stream unavailable." });
      response.statusCode = 200;
      response.setHeader("Content-Type", "application/vnd.apple.mpegurl");
      response.setHeader("Cache-Control", "no-store");
      return response.end(rewritePlutoPlaylist(master.text, master.baseUrl, { slug, region, index }));
    }
    if (path === "/api/pluto/segment") {
      const ref = parseMasterRef(url.searchParams.get("t"));
      if (ref) {
        const master = await loadMasterPlaylist(ref.slug, ref.region, ref.index, options);
        const refs = master ? masterPlaylistRefs(master.text, master.baseUrl) : null;
        const target = refs?.[ref.kind === "media" ? "media" : "variants"]?.[ref.n];
        if (!target) return sendJson(response, 404, { ok: false, error: "Stream unavailable." });
        // Variant refresh on a rotated/expired upstream session:
        // invalidate master+watch and retry once with a fresh
        // master instead of handing hls.js a fatal playlist error.
        return proxyPlutoStream(request, response, target, options, null, async () => {
          invalidateMaster(ref.slug, ref.region, ref.index);
          const freshMaster = await loadMasterPlaylist(ref.slug, ref.region, ref.index, options, true);
          const freshRefs = freshMaster ? masterPlaylistRefs(freshMaster.text, freshMaster.baseUrl) : null;
          return freshRefs?.[ref.kind === "media" ? "media" : "variants"]?.[ref.n] || null;
        });
      }
      const target = decodeSegmentToken(url.searchParams.get("t"));
      let parsed; try { parsed = new URL(target || ""); } catch { return sendJson(response, 400, { ok: false, error: "Bad segment." }); }
      if (parsed.protocol !== "https:" || parsed.hostname !== "pluto.xcasper.tech") {
        return sendJson(response, 400, { ok: false, error: "Segment host not allowed." });
      }
      return proxyPlutoStream(request, response, parsed.href, options);
    }
    if (path === "/api/pluto/logo") {
      const target = url.searchParams.get("u") || "";
      // Only channel artwork on the provider image host, never an
      // open image proxy.
      if (!plutoLogoUrl(target)) return sendJson(response, 400, { ok: false, error: "Unknown logo." });
      const upstream = await (options.fetchImpl || fetch)(target, {
        headers: { "User-Agent": "BMFlix/1.0", Accept: "image/*" },
        signal: AbortSignal.timeout(15_000), redirect: "follow",
      });
      const type = upstream.headers.get("content-type") || "";
      if (!upstream.ok || !/^image\//i.test(type)) return sendJson(response, 502, { ok: false, error: "Logo unavailable." });
      const bytes = Buffer.from(await upstream.arrayBuffer());
      if (bytes.length > 2_000_000) return sendJson(response, 502, { ok: false, error: "Logo unavailable." });
      response.statusCode = 200;
      response.setHeader("Content-Type", type);
      response.setHeader("Cache-Control", "public, max-age=604800, stale-while-revalidate=86400");
      return response.end(bytes);
    }
    return sendJson(response, 404, { ok: false, error: "Unknown PLUTO route." });
  } catch (error) {
    const status = error?.status === 404 ? 404 : 502;
    return sendJson(response, status, {
      ok: false, credit: "XCASPER SPACE",
      error: status === 404 ? "Channel not found." : "PLUTO is temporarily unavailable. Please try again.",
    });
  }
}
async function proxyPlutoStream(request, response, target, options = {}, context = null, retryResolve = null) {
  const fetchImpl = options.fetchImpl || fetch;
  // Stream delivery on explicit play is not an API call (same rule as
  // movie playback): segments must not consume the 60/min API gate.
  const upstream = await fetchImpl(target, {
    headers: { "User-Agent": "BMFlix/1.0", ...(request.headers?.range ? { Range: request.headers.range } : {}) },
    signal: AbortSignal.timeout(30_000), redirect: "follow",
  });
  if (!upstream.ok && retryResolve) {
    await upstream.arrayBuffer().catch(() => {});
    const freshTarget = await retryResolve().catch(() => null);
    if (freshTarget) return proxyPlutoStream(request, response, freshTarget, options, context, null);
  }
  const finalHost = (() => { try { return new URL(upstream.url || target).hostname; } catch { return ""; } })();
  if (finalHost && finalHost !== "pluto.xcasper.tech") return sendJson(response, 502, { ok: false, error: "Stream unavailable." });
  const type = upstream.headers.get("content-type") || "";
  response.statusCode = upstream.status;
  if (/mpegurl|m3u8/i.test(type) || /\.m3u8(\?|$)/i.test(target)) {
    const text = await upstream.text();
    if (retryResolve && !text.includes("#EXTINF")) {
      const freshTarget = await retryResolve().catch(() => null);
      if (freshTarget) return proxyPlutoStream(request, response, freshTarget, options, context, null);
    }
    response.setHeader("Content-Type", "application/vnd.apple.mpegurl");
    response.setHeader("Cache-Control", "no-store");
    return response.end(rewritePlutoPlaylist(text, upstream.url || target, context));
  }
  if (type) response.setHeader("Content-Type", type);
  for (const h of ["content-length", "content-range", "accept-ranges"]) {
    const v = upstream.headers.get(h); if (v) response.setHeader(h, v);
  }
  response.setHeader("Cache-Control", "no-store");
  if (!upstream.body) return response.end();
  const reader = upstream.body.getReader();
  request.on?.("close", () => reader.cancel().catch(() => {}));
  for (;;) { const { done, value } = await reader.read(); if (done) break; response.write(Buffer.from(value)); }
  return response.end();
}
export const __test = { cache, inflight, TTL, masterCache };
