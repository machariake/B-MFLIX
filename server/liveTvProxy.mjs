// Live TV (TVIVU API by XCASPER SPACE, user-directed 2026-12-28).
// Same Casper politeness contract as the movie provider: shared global
// gate (60 calls/min, max 4 concurrent), max 2 retries (2s/5s), no
// prewarm, long caches + single-flight. Upstream host is allowlisted;
// clients only ever see same-origin /api/live-tv/* URLs.
import { providerGate, withProviderCall, isRetryableStatus } from "./providerGate.mjs";

export const LIVE_TV_ORIGIN = "https://tvivu.xcasper.tech";
const TTL = { categories: 60 * 60_000, countries: 60 * 60_000, browse: 10 * 60_000, watch: 5 * 60_000 };
const cache = new Map(); // key -> {expires, value}
// TVIVU payloads carry no logo fields (checked browse/watch/channels/
// trending/latest 2026-12-28). Real logos come from the iptv-org logo
// index (fetched once, cached 24h, fail-soft to initials) plus curated
// official logos for Kenya channels missing there.
const CURATED_LOGOS = {
  ntv: "https://static.ntvkenya.co.ke/assets/favicons/apple-touch-icon-144x144.png",
  k24: "https://upload.wikimedia.org/wikipedia/en/5/59/K24_TV_Logo_Variant.jpg",
};
const normKey = (v) => String(v || "").toLowerCase().replace(/\.[a-z]{2}$/, "").replace(/[^a-z0-9]/g, "");
// Citizen was removed from TVIVU (paid channel; Casper/Alice 2026-12-28:
// Kenya search 0, player 404). Drop it defensively everywhere rather
// than waiting on a refresh: listings, search, watch and stream.
export function isRemovedLiveTvChannel(channel) {
  const slug = typeof channel === "string" ? channel : channel?.slug;
  const name = typeof channel === "string" ? "" : channel?.name;
  return /citizen/.test(normKey(slug)) || /citizen/.test(normKey(name));
}
export function logoKeysFor(channel) {
  const keys = new Set();
  for (const raw of [channel?.slug, channel?.name]) {
    let k = normKey(raw); if (!k) continue; keys.add(k);
    for (const suffix of ["kenya", "news", "live", "tv", "channel", "digital"]) {
      if (k.endsWith(suffix) && k.length > suffix.length + 1) { k = k.slice(0, -suffix.length); keys.add(k); }
    }
  }
  return [...keys];
}
let logoIndex = null; let logoIndexAt = 0; let logoInflight = null;
export async function loadLogoIndex(fetchImpl = fetch) {
  if (logoIndex && Date.now() - logoIndexAt < 24 * 60 * 60_000) return logoIndex;
  if (logoInflight) return logoInflight;
  logoInflight = (async () => {
    try {
      const res = await fetchImpl("https://iptv-org.github.io/api/logos.json", { headers: { "User-Agent": "BMFlix/1.0" }, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(String(res.status));
      const list = await res.json(); const map = new Map();
      for (const item of Array.isArray(list) ? list : []) {
        if (!item?.channel || !/^https:\/\//.test(item.url || "")) continue;
        const key = normKey(item.channel);
        if (!map.has(key) || item.in_use) map.set(key, item.url);
      }
      logoIndex = map; logoIndexAt = map.size ? Date.now() : Date.now() - 23 * 60 * 60_000;
    } catch { logoIndex = logoIndex || new Map(); logoIndexAt = Date.now() - 23 * 60 * 60_000; }
    return logoIndex;
  })().finally(() => { logoInflight = null; });
  return logoInflight;
}
// Logos are served same-origin: hotlinked imgur/wikimedia logos
// returned 200 server-side yet rendered as initials in the browser
// (2026-12-28), so clients never load logo hosts directly.
export const logoProxyUrl = (url) => `/api/live-tv/logo?u=${encodeURIComponent(url)}`;
export async function enrichLogos(channels, fetchImpl) {
  const index = await loadLogoIndex(fetchImpl);
  return (channels || []).map((ch) => {
    if (ch.logo) return { ...ch, logo: logoProxyUrl(ch.logo) };
    for (const key of logoKeysFor(ch)) {
      const url = CURATED_LOGOS[key] || index.get(key);
      if (url) return { ...ch, logo: logoProxyUrl(url) };
    }
    return ch;
  });
}
export async function isKnownLogoUrl(url, fetchImpl) {
  if (!/^https:\/\//.test(url || "")) return false;
  if (Object.values(CURATED_LOGOS).includes(url)) return true;
  const index = await loadLogoIndex(fetchImpl);
  for (const v of index.values()) if (v === url) return true;
  return false;
}
const inflight = new Map();

export function normalizeChannel(raw = {}) {
  const slug = String(raw.slug || "").trim();
  if (!slug) return null;
  return {
    slug,
    name: String(raw.name || slug).trim(),
    category: raw.glyph || raw.category || null,
    country: raw.countryCode || raw.country || null,
    language: raw.languageCode || raw.language || null,
    featured: Boolean(raw.isFeatured),
    viewCount: typeof raw.viewCount === "number" ? raw.viewCount : null,
    logo: typeof raw.logo === "string" && /^https:\/\//.test(raw.logo) ? raw.logo : null,
  };
}
export function normalizeChannels(list) {
  const seen = new Set(); const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const ch = normalizeChannel(raw);
    if (ch && !isRemovedLiveTvChannel(ch) && !seen.has(ch.slug)) { seen.add(ch.slug); out.push(ch); }
  }
  return out;
}
// Only relay/embed URLs on the allowlisted upstream host may be proxied.
export function isAllowedStreamUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && u.hostname === "tvivu.xcasper.tech"
      && /^\/(s|embed|play|p)\//.test(u.pathname);
  } catch { return false; }
}
export function normalizeWatch(payload, slug) {
  if (isRemovedLiveTvChannel(slug) || isRemovedLiveTvChannel(payload?.channel)) {
    return { ok: false, channel: { slug, name: slug }, playable: false, streams: [], credit: "XCASPER SPACE" };
  }
  const streams = (Array.isArray(payload?.streams) ? payload.streams : [])
    .filter((s) => s && s.playable !== false && isAllowedStreamUrl(s.stream || s.player || ""))
    .map((s, i) => ({
      index: typeof s.index === "number" ? s.index : i,
      kind: s.streamType === "youtube" || s.platform === "youtube" || String(s.stream).includes("/embed/") ? "embed" : "hls",
      quality: s.quality || null,
      src: `/api/live-tv/stream/${encodeURIComponent(slug)}/${typeof s.index === "number" ? s.index : i}`,
    }));
  return {
    ok: true,
    channel: normalizeChannel({ ...(payload?.channel || {}), slug }) || { slug, name: slug },
    playable: streams.length > 0,
    streams,
    credit: "XCASPER SPACE",
  };
}
// Rewrite an HLS playlist so segments/keys stay same-origin (allowlisted host only).
export function rewritePlaylist(text, baseUrl) {
  return String(text).split(/\r?\n/).map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (trimmed.startsWith("#")) {
      return line.replace(/URI="([^"]+)"/g, (m, uri) => {
        try {
          const abs = new URL(uri, baseUrl).href;
          return isAllowedStreamUrl(abs) || new URL(abs).hostname === "tvivu.xcasper.tech"
            ? `URI="/api/live-tv/segment?u=${encodeURIComponent(abs)}"` : m;
        } catch { return m; }
      });
    }
    try {
      const abs = new URL(trimmed, baseUrl).href;
      if (new URL(abs).hostname !== "tvivu.xcasper.tech") return line;
      return `/api/live-tv/segment?u=${encodeURIComponent(abs)}`;
    } catch { return line; }
  }).join("\n");
}

// --- Embed failure detection -------------------------------------------
// A dead YouTube live event ("This live event is no longer available")
// still loads as a perfectly valid iframe, so the parent page cannot
// tell it apart from a working channel. Embed pages are therefore
// re-served same-origin with a watchdog that posts player signals
// (playing / buffering / waiting / unstarted / error) to the parent,
// which auto-tries the next source or shows honest unavailable.
export function extractYouTubeEmbedId(html) {
  const match = String(html || "").match(/youtube(?:-nocookie)?\.com\/embed\/([\w-]{6,20})/i);
  return match ? match[1] : null;
}
const escapeHtml = (v) => String(v || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export function embedPlayerHtml(videoId, title = "Live TV") {
  const id = /^[\w-]{6,20}$/.test(videoId || "") ? videoId : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>html,body{margin:0;height:100%;background:#000}#player{position:absolute;inset:0;width:100%;height:100%;border:0}</style>
</head><body><div id="player"></div>
<script>
(function () {
  var send = function (event, code) {
    try { parent.postMessage({ type: "bmflix-live-tv", event: event, code: code || null, path: location.pathname }, location.origin); } catch (e) {}
  };
  var apiTimer = setTimeout(function () { send("error", "api-timeout"); }, 12000);
  window.onYouTubeIframeAPIReady = function () {
    clearTimeout(apiTimer);
    new YT.Player("player", {
      videoId: ${JSON.stringify(id)},
      playerVars: { autoplay: 1, playsinline: 1, rel: 0, modestbranding: 1 },
      events: {
        onReady: function (e) { try { e.target.playVideo(); } catch (err) {} },
        onStateChange: function (e) {
          if (e.data === YT.PlayerState.PLAYING) send("playing");
          else if (e.data === YT.PlayerState.BUFFERING) send("buffering");
          else if (e.data === YT.PlayerState.CUED || e.data === YT.PlayerState.PAUSED) send("waiting");
          else if (e.data === YT.PlayerState.ENDED) send("error", "ended");
          else send("unstarted");
        },
        onError: function (e) { send("error", e.data); }
      }
    });
  };
  var tag = document.createElement("script");
  tag.src = "https://www.youtube.com/iframe_api";
  tag.onerror = function () { clearTimeout(apiTimer); send("error", "api-load"); };
  document.head.appendChild(tag);
})();
<\/script></body></html>`;
}
// Non-YouTube embed page: keep the provider page, inject a watchdog
// that reports nested video/iframe signals to the parent.
export function injectEmbedWatchdog(html) {
  const script = `<script>(function(){var send=function(event){try{parent.postMessage({type:"bmflix-live-tv",event:event,path:location.pathname},location.origin);}catch(e){}};send("loaded");var watch=function(){document.querySelectorAll("video").forEach(function(v){v.addEventListener("playing",function(){send("playing");});v.addEventListener("error",function(){send("error");},true);});document.querySelectorAll("iframe").forEach(function(f){f.addEventListener("load",function(){send("inner-loaded");});f.addEventListener("error",function(){send("error");});});};if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",watch);else watch();})();<\/script>`;
  const text = String(html || "");
  return /<\/body>/i.test(text) ? text.replace(/<\/body>/i, `${script}</body>`) : text + script;
}
export function transformEmbedHtml(html) {
  const videoId = extractYouTubeEmbedId(html);
  if (videoId) {
    const title = (String(html).match(/<title>([^<]*)<\/title>/i) || [])[1] || "Live TV";
    return embedPlayerHtml(videoId, title.replace(/\s+/g, " ").trim());
  }
  return injectEmbedWatchdog(html);
}

async function upstreamJson(path, { fetchImpl = fetch, gate = providerGate, sleep } = {}) {
  const { value, release } = await withProviderCall(async () => {
    const res = await fetchImpl(`${LIVE_TV_ORIGIN}${path}`, {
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
const clean = (v, max = 80) => String(v || "").trim().slice(0, max).replace(/[^\w .&'/-]/g, "");

export async function handleLiveTvRequest(request, response, options = {}) {
  const url = new URL(request.url || "/", "http://bmflix.local");
  const path = url.pathname;
  if (request.method !== "GET") return sendJson(response, 405, { ok: false, error: "Method not allowed." });
  try {
    if (path === "/api/live-tv/home") {
      const [cats, countries, kenya] = await Promise.all([
        cached("v2:categories", TTL.categories, () => upstreamJson("/api/categories", options)),
        cached("v2:countries", TTL.countries, () => upstreamJson("/api/geo/countries", options)),
        cached("v2:browse:KE:1", TTL.browse, () => upstreamJson("/api/browse?country=KE&page=1", options)),
      ]);
      const kenyaChannels = normalizeChannels(kenya.value.items || kenya.value.channels);
      // Geo counts can lag removals (Kenya still said 20 after Citizen
      // left, browse total 18): reconcile KE + grand total with browse.
      const kenyaTotal = typeof kenya.value.total === "number" ? kenya.value.total : kenyaChannels.length;
      let totalChannels = 0;
      const countryList = (countries.value.countries || []).map((c) => {
        const count = c.code === "KE" ? Math.min(c.count || kenyaTotal, kenyaTotal) : (c.count || 0);
        totalChannels += count;
        return { code: c.code, name: c.name, count };
      });
      return sendJson(response, 200, {
        ok: true, credit: "XCASPER SPACE",
        categories: (cats.value.categories || []).map((c) => ({ id: c.glyph, label: c.label, count: c.count })),
        countries: countryList,
        channels: await enrichLogos(kenyaChannels, options.fetchImpl),
        totalChannels,
      }, 600);
    }
    if (path === "/api/live-tv/channels") {
      const category = clean(url.searchParams.get("category"), 30);
      const country = clean(url.searchParams.get("country"), 3).toUpperCase();
      const q = clean(url.searchParams.get("q"));
      const page = Math.min(200, Math.max(1, Number(url.searchParams.get("page")) || 1));
      const qs = new URLSearchParams({ page: String(page) });
      if (category) qs.set("glyph", category);
      if (country) qs.set("country", country);
      if (q) qs.set("q", q);
      const { value } = await cached(`v3:browse:${qs}`, TTL.browse, () => upstreamJson(`/api/browse?${qs}`, options));
      const rawItems = value.items || value.channels || value.results || [];
      let normalized = normalizeChannels(rawItems);
      // Upstream browse can ignore q when country is set (searching a
      // removed channel in Kenya returned all 18): filter locally so
      // search always filters within the selected country/category.
      if (q) { const needle = q.toLowerCase(); normalized = normalized.filter((c) =>
        `${c.name} ${c.slug} ${c.category || ""}`.toLowerCase().includes(needle)); }
      if (country) normalized = normalized.filter((c) => !c.country || String(c.country).toUpperCase() === country);
      const channels = await enrichLogos(normalized, options.fetchImpl);
      const removedHere = Math.max(0, (Array.isArray(rawItems) ? rawItems.length : 0) - channels.length);
      const upstreamTotal = value.total ?? value.count ?? null;
      return sendJson(response, 200, {
        ok: true, credit: "XCASPER SPACE", channels, page,
        total: q ? channels.length : typeof upstreamTotal === "number" ? Math.max(channels.length, upstreamTotal - removedHere) : upstreamTotal,
        hasMore: q ? false : value.hasMore ?? (channels.length >= 20),
      }, 600);
    }
    const watchMatch = path.match(/^\/api\/live-tv\/watch\/([a-z0-9-]+)$/i);
    if (watchMatch) {
      const slug = watchMatch[1];
      if (isRemovedLiveTvChannel(slug)) return sendJson(response, 404, { ok: false, error: "Channel not found.", credit: "XCASPER SPACE" });
      const { value } = await cached(`v2:watch:${slug}`, TTL.watch, () => upstreamJson(`/api/watch/${encodeURIComponent(slug)}`, options));
      return sendJson(response, 200, normalizeWatch(value, slug), 300);
    }
    const streamMatch = path.match(/^\/api\/live-tv\/stream\/([a-z0-9-]+)\/(\d+)$/i);
    if (streamMatch) {
      const [, slug, indexRaw] = streamMatch;
      if (isRemovedLiveTvChannel(slug)) return sendJson(response, 404, { ok: false, error: "Channel not found.", credit: "XCASPER SPACE" });
      const { value } = await cached(`v2:watch:${slug}`, TTL.watch, () => upstreamJson(`/api/watch/${encodeURIComponent(slug)}`, options));
      const stream = (value.streams || []).find((s) => String(s.index) === indexRaw);
      const target = stream?.stream || stream?.player;
      if (!target || !isAllowedStreamUrl(target)) return sendJson(response, 404, { ok: false, error: "Stream unavailable." });
      return proxyStream(request, response, target, options);
    }
    if (path === "/api/live-tv/logo") {
      const target = url.searchParams.get("u") || "";
      // Only logos the server itself assigned (index/curated) may be
      // proxied — this is not an open image proxy.
      if (!(await isKnownLogoUrl(target, options.fetchImpl))) return sendJson(response, 400, { ok: false, error: "Unknown logo." });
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
    if (path === "/api/live-tv/segment") {
      const target = url.searchParams.get("u") || "";
      let parsed; try { parsed = new URL(target); } catch { return sendJson(response, 400, { ok: false, error: "Bad segment." }); }
      if (parsed.protocol !== "https:" || parsed.hostname !== "tvivu.xcasper.tech") return sendJson(response, 400, { ok: false, error: "Segment host not allowed." });
      return proxyStream(request, response, parsed.href, options);
    }
    return sendJson(response, 404, { ok: false, error: "Unknown Live TV route." });
  } catch (error) {
    const status = error?.status === 404 ? 404 : 502;
    return sendJson(response, status, { ok: false, error: status === 404 ? "Channel not found." : "Live TV is temporarily unavailable. Please try again.", credit: "XCASPER SPACE" });
  }
}
async function proxyStream(request, response, target, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  // Stream delivery on explicit play is not an API call (same rule as
  // movie playback): segments must not consume the 60/min API gate.
  const upstream = await fetchImpl(target, {
    headers: { "User-Agent": "BMFlix/1.0", ...(request.headers?.range ? { Range: request.headers.range } : {}) },
    signal: AbortSignal.timeout(60_000), redirect: "follow",
  });
  const release = () => {};
  try {
    const finalHost = (() => { try { return new URL(upstream.url || target).hostname; } catch { return ""; } })();
    if (finalHost && finalHost !== "tvivu.xcasper.tech") return sendJson(response, 502, { ok: false, error: "Stream unavailable." });
    const type = upstream.headers.get("content-type") || "";
    response.statusCode = upstream.status;
    if (/mpegurl|m3u8/i.test(type) || /\.m3u8(\?|$)/i.test(target)) {
      const text = await upstream.text();
      response.setHeader("Content-Type", "application/vnd.apple.mpegurl");
      response.setHeader("Cache-Control", "no-store");
      return response.end(rewritePlaylist(text, upstream.url || target));
    }
    if (/text\/html/i.test(type)) {
      // Embed page: re-serve same-origin with the failure watchdog so
      // a dead embed can be detected and the next source tried.
      const html = await upstream.text();
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.setHeader("Cache-Control", "no-store");
      return response.end(html.length < 1_000_000 ? transformEmbedHtml(html) : html);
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
  } finally { release(); }
}
export const __test = { cache, inflight, TTL, resetLogos: () => { logoIndex = null; logoIndexAt = 0; } };
