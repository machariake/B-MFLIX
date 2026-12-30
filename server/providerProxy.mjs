import { Buffer } from "node:buffer";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { CASPER_LIMITS, providerErrorBody, providerGate, withProviderCall, isRetryableStatus } from "./providerGate.mjs";

const PROVIDER_ORIGIN = "https://movieapi.xcasper.tech";
// Alice/XCASPER confirmed fallback (2026-12-24): same search/detail/play
// endpoints, sequential only when the main provider fails, same limits.
const PROVIDER_FALLBACK_ORIGIN = "https://space-tech-ke.xcasper.tech";
export const PROVIDER_ORIGINS = Object.freeze([PROVIDER_ORIGIN, PROVIDER_FALLBACK_ORIGIN]);
// Casper standards: provider API endpoints are /api/search, /api/detail
// and /api/play only (no /api/captions; subtitles come from /api/play
// data.subtitles). "subject-meta" is a first-party BMFlix route that
// only ever derives from cached data or one /api/search call; it is not
// a provider endpoint. Former rich-detail/seasons/recommend/trending/
// hot/coming-soon/staff/live-schedule provider calls are removed: the
// client derives those views from search/detail (see xcasperClient.js).
const CATALOG_PARAMS = Object.freeze({
      search: ["keyword", "subjectType", "page", "perPage"],
      detail: ["subjectId"],
      play: ["subjectId", "se", "ep"],
      "subject-meta": ["subjectId", "title"],
});
const RESPONSE_HEADERS = ["accept-ranges", "cache-control", "content-disposition", "content-length", "content-range", "content-type", "etag", "last-modified"];
// The provider refuses requests without a browser-looking User-Agent (403
// "Automated requests are not allowed"), so non-browser callers need a fallback.
const CATALOG_TIMEOUT_MS = 8000;
const MEDIA_HEADER_TIMEOUT_MS = 15000;
const DEFAULT_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function fail(status, message) {
      const error = new Error(message);
      error.status = status;
      return error;
}

function readSingleParams(searchParams, allowed) {
      const result = new URLSearchParams();
      for (const key of searchParams.keys()) {
            if (!allowed.has(key)) throw fail(400, "Unsupported request parameter.");
      }
      for (const key of allowed) {
            const values = searchParams.getAll(key);
            if (values.length > 1) throw fail(400, "Duplicate request parameter.");
            if (values.length === 1) result.set(key, values[0]);
      }
      return result;
}

function validateCatalogParams(endpoint, params) {
      const values = readSingleParams(params, new Set(CATALOG_PARAMS[endpoint]));
      for (const key of ["page", "perPage", "subjectType", "se", "ep"]) {
            const value = values.get(key);
            if (value !== null && (!/^\d{1,4}$/.test(value) || Number(value) < 0)) throw fail(400, "Invalid numeric request parameter.");
      }
      for (const key of ["subjectId", "staffId"]) {
            const value = values.get(key);
            if (value !== null && !/^[A-Za-z0-9_-]{1,80}$/.test(value)) throw fail(400, "Invalid catalog identifier.");
      }
      const keyword = values.get("keyword");
      if (keyword !== null && keyword.length > 120) throw fail(400, "Search text is too long.");
      return values;
}

function validateMediaParams(params) {
      const values = readSingleParams(params, new Set(["subjectId", "resolution", "se", "ep", "download"]));
      if (!/^\d{1,30}$/.test(values.get("subjectId") || "")) throw fail(400, "Invalid media identifier.");
      if (!/^\d{3,4}$/.test(values.get("resolution") || "")) throw fail(400, "Invalid media quality.");
      for (const key of ["se", "ep"]) {
            const value = values.get(key);
            if (value !== null && !/^\d{1,3}$/.test(value)) throw fail(400, "Invalid episode selection.");
      }
      const download = values.get("download");
      if (download !== null && download !== "1") throw fail(400, "Invalid media mode.");
      return values;
}

function safeProviderMediaPath(value, isDownload = false) {
      if (typeof value !== "string") return null;
      try {
            const url = new URL(value);
            if (url.protocol !== "https:" || !["movieapi.xcasper.tech", "space-tech-ke.xcasper.tech"].includes(url.hostname.toLowerCase()) || url.username || url.password || url.port || url.pathname !== "/api/bff/stream") return null;
            const allowed = new Set(["subjectId", "resolution", "se", "ep", ...(isDownload ? ["download"] : [])]);
            const params = readSingleParams(url.searchParams, allowed);
            if (!/^\d{1,30}$/.test(params.get("subjectId") || "") || !/^\d{3,4}$/.test(params.get("resolution") || "")) return null;
            for (const key of ["se", "ep"]) if (params.has(key) && !/^\d{1,3}$/.test(params.get(key))) return null;
            if (isDownload ? params.get("download") !== "1" : params.has("download")) return null;
            return `/api/media/stream?${params.toString()}`;
      } catch { return null; }
}

export function sanitizeProviderPlayback(payload) {
      if (!payload || typeof payload !== "object") return payload;
      const sanitized = { ...payload };
      delete sanitized.provider;
      delete sanitized.creator;
      const data = sanitized.data && typeof sanitized.data === "object" ? { ...sanitized.data } : sanitized;
      if (Array.isArray(data.streams)) {
            data.streams = data.streams.slice(0, 12).map((stream) => ({
                  ...stream,
                  url: undefined,
                  signCookie: undefined,
                  signHeaderKey: undefined,
                  proxyUrl: safeProviderMediaPath(stream?.proxyUrl, false) || "",
                  downloadUrl: safeProviderMediaPath(stream?.downloadUrl, true) || undefined,
            }));
      }
      if (sanitized.data && typeof sanitized.data === "object") sanitized.data = data;
      return sanitized;
}

export function getProviderTarget(requestUrl, kind = "catalog") {
      const incoming = new URL(requestUrl, "http://bmflix.local");
      if (kind === "media") {
            if (incoming.pathname !== "/api/media/stream") throw fail(404, "Not found.");
            const params = validateMediaParams(incoming.searchParams);
            const target = new URL("/api/bff/stream", PROVIDER_ORIGIN);
            target.search = params.toString();
            return target;
      }
      const prefix = "/api/catalog/";
      if (!incoming.pathname.startsWith(prefix)) throw fail(404, "Not found.");
      const endpoint = incoming.pathname.slice(prefix.length);

      // The browser client exposes playback as /api/catalog/playback/{id};
      // the provider names the same resource /api/play with query params.
      const playbackMatch = endpoint.match(/^playback\/(\d{1,30})$/);
      if (playbackMatch) {
            const playbackParams = readSingleParams(incoming.searchParams, new Set(["season", "episode"]));
            for (const key of ["season", "episode"]) {
                  const value = playbackParams.get(key);
                  if (value !== null && !/^\d{1,3}$/.test(value)) throw fail(400, "Invalid episode selection.");
            }
            const target = new URL("/api/play", PROVIDER_ORIGIN);
            const outgoing = new URLSearchParams({ subjectId: playbackMatch[1] });
            if (playbackParams.get("season")) outgoing.set("se", playbackParams.get("season"));
            if (playbackParams.get("episode")) outgoing.set("ep", playbackParams.get("episode"));
            target.search = outgoing.toString();
            return target;
      }

      if (!Object.hasOwn(CATALOG_PARAMS, endpoint)) throw fail(404, "Not found.");
      const params = validateCatalogParams(endpoint, incoming.searchParams);
      const target = new URL(`/api/${endpoint}`, PROVIDER_ORIGIN);
      target.search = params.toString();
      return target;
}

function respondError(response, status, message, endpoint = "detail") {
      response.statusCode = status;
      response.setHeader("Content-Type", "application/json; charset=utf-8");
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.end(JSON.stringify(providerErrorBody({ endpoint, status, code: status === 404 ? "provider_not_found" : status === 400 ? "provider_bad_request" : "provider_unavailable", message, retryAfterSeconds: status >= 500 ? 30 : 0 })));
}

const catalogCache = new Map(); // url -> {at, body, contentType}
// Subject index harvested from every catalog list/detail response that
// passes through, so a degraded detail can recover title/year/poster
// even on direct navigation with no card cache.
const subjectIndex = new Map();
// Catalog listings name one TV subject per season ("Lucifer S1" ... "Lucifer
// S6", sometimes "Lucifer S1-S6") under the SAME subjectId, while detail
// returns the plain title and the seasons endpoint can 502. Harvest that
// season evidence and merge it per subjectId so subject-meta can report
// six seasons instead of collapsing to an estimated 1x12.
export function parseSeasonEvidence(title = "") {
      const text = String(title);
      const range = text.match(/\bS(\d{1,2})\s*[-–—]\s*S?(\d{1,2})\b/i) || text.match(/\bseasons?\s*(\d{1,2})\s*[-–—]\s*(\d{1,2})\b/i);
      if (range) {
            const start = Math.max(1, Number(range[1])); const end = Math.min(50, Number(range[2]));
            if (end >= start) return Array.from({ length: end - start + 1 }, (_, i) => start + i);
      }
      const single = text.match(/\bS(\d{1,2})\s*$/i) || text.match(/\bseason\s*(\d{1,2})\s*$/i);
      if (single) { const n = Number(single[1]); if (n >= 1 && n <= 50) return [n]; }
      return [];
}
function seasonEvidenceSeasons(numbers, priorSeasons = []) {
      const prior = new Map((Array.isArray(priorSeasons) ? priorSeasons : []).map((s) => [Number(s.season_number ?? s.season), s]));
      return [...new Set(numbers)].filter((n) => Number.isInteger(n) && n >= 1 && n <= 50).sort((a, b) => a - b)
            .map((n) => prior.get(n) || { season_number: n, episode_count: 0, estimated: true });
}
export function indexSubjects(payload) {
      let found = 0;
      const visit = (value, depth) => {
            if (!value || typeof value !== "object" || depth > 6 || found > 400) return;
            if (Array.isArray(value)) { value.forEach((v) => visit(v, depth + 1)); return; }
            const id = value.subjectId ?? value.subject_id;
            const title = value.title ?? value.name;
            if (id && title && (value.cover || value.poster || value.poster_path || value.releaseDate || value.release_date)) {
                  const key = String(id);
                  const prior = subjectIndex.get(key) || {};
                  const evidence = [...new Set([...(prior.seasonNumbers || []), ...parseSeasonEvidence(title),
                        ...(Array.isArray(value.seasonNumbers) ? value.seasonNumbers.map(Number) : []),
                        ...(Array.isArray(value.seasons) ? value.seasons.map((s) => Number(s?.season_number ?? s?.season ?? s?.number)) : [])])]
                        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 50).sort((a, b) => a - b);
                  const declared = Math.max(Number(value.number_of_seasons) || 0, Number(value.totalSeasons) || 0, Number(prior.number_of_seasons) || 0, evidence.length ? Math.max(...evidence) : 0);
                  const allNumbers = declared > evidence.length ? Array.from({ length: declared }, (_, i) => i + 1) : evidence;
                  const rawTitle = String(title).slice(0, 180);
                  const keepTitle = evidence.length ? rawTitle.replace(/\s*[-–—:]?\s*(?:S\d{1,2}(?:\s*[-–—]\s*S?\d{1,2})?|seasons?\s*\d{1,2}(?:\s*[-–—]\s*\d{1,2})?)\s*$/i, "").trim() || rawTitle : rawTitle;
                  subjectIndex.set(key, { subjectId: key, subjectType: value.subjectType ?? value.subject_type ?? prior.subjectType ?? (value.media_type === "tv" ? 2 : 1), title: keepTitle, description: String(value.description ?? value.overview ?? prior.description ?? "").slice(0, 2000), releaseDate: [prior.releaseDate, value.releaseDate ?? value.release_date ?? value.first_air_date].filter(Boolean).sort()[0] ?? "", duration: Number(value.duration) || prior.duration || 0, genre: value.genre ?? value.genres ?? prior.genre ?? "", cover: value.cover ?? (value.poster_path ? { url: value.poster_path } : value.poster ?? prior.cover ?? null), stills: value.stills ?? value.backdrop_path ?? prior.stills ?? null, imdbRatingValue: value.imdbRatingValue ?? value.vote_average ?? prior.imdbRatingValue ?? "", detailPath: value.detailPath ?? value.detail_path ?? prior.detailPath ?? "", seasonNumbers: allNumbers, number_of_seasons: declared, seasons: seasonEvidenceSeasons(allNumbers, [...(prior.seasons || []), ...(Array.isArray(value.seasons) ? value.seasons.map((s) => ({ season_number: Number(s?.season_number ?? s?.season ?? s?.number), episode_count: Math.max(0, Number(s?.episode_count ?? s?.episodes ?? s?.episodeCount) || 0), estimated: !(Number(s?.episode_count ?? s?.episodes ?? s?.episodeCount) > 0) })) : [])]), seasonsEstimated: true, indexedAt: Date.now() });
                  found += 1;
            }
            Object.values(value).forEach((v) => visit(v, depth + 1));
      };
      visit(payload, 0);
      while (subjectIndex.size > 2000) subjectIndex.delete(subjectIndex.keys().next().value);
      return found;
}
export function lookupSubjectMeta(id) { return subjectIndex.get(String(id)) || null; }
// Casper cache TTLs: search 10m, detail 1h, play 5m.
const CATALOG_CACHE_TTLS = new Map([
      ["/api/search", CASPER_LIMITS.cacheTtlMs.search],
      ["/api/detail", CASPER_LIMITS.cacheTtlMs.detail],
      ["/api/play", CASPER_LIMITS.cacheTtlMs.play],
]);
const catalogInflight = new Map(); // cacheKey -> Promise (single-flight)
const subjectMetaWarmAt = new Map(); // subjectId -> last warm attempt
export async function proxyProviderRequest(request, response, kind = "catalog") {
      if (!["GET", "HEAD"].includes(request.method)) {
            response.setHeader("Allow", "GET, HEAD");
            respondError(response, 405, "Method not allowed.");
            return;
      }

      let target;
      try {
            target = getProviderTarget(request.url || "/", kind);
      } catch (error) {
            respondError(response, error.status || 400, error.message || "Invalid request.");
            return;
      }

      try {
            const headers = { accept: kind === "media" ? (request.headers.accept || "*/*") : "application/json", "user-agent": DEFAULT_USER_AGENT };
            const userAgent = request.headers["user-agent"];
            if (typeof userAgent === "string" && userAgent.length > 4 && userAgent.length <= 512) headers["user-agent"] = userAgent;
            if (kind === "media" && request.headers.range) headers.range = request.headers.range;
            if (kind === "media" && request.headers["if-range"]) headers["if-range"] = request.headers["if-range"];
            const cacheTtl = kind === "catalog" ? CATALOG_CACHE_TTLS.get(target.pathname) : undefined;
            const cacheKey = cacheTtl ? target.pathname + target.search : null;
            const cachedEntry = cacheKey ? catalogCache.get(cacheKey) : null;
            if (cachedEntry && Date.now() - cachedEntry.at < cacheTtl && request.method === "GET") {
                  response.statusCode = 200; response.setHeader("Content-Type", cachedEntry.contentType); response.setHeader("Cache-Control", `public, max-age=${Math.floor(cacheTtl / 1000)}, stale-while-revalidate=3600`); response.setHeader("X-BMFlix-Cache", "hit"); response.setHeader("Content-Length", String(cachedEntry.body.byteLength)); response.end(cachedEntry.body); return;
            }
            if (target.pathname === "/api/subject-meta") {
                  const subjectId = target.searchParams.get("subjectId") || "";
                  let meta = lookupSubjectMeta(subjectId);
                  const needsSeasons = meta && Number(meta.subjectType) === 2 && !(Number(meta.number_of_seasons) > 1);
                  if (!meta || needsSeasons) {
                        // Warm the index from public catalog lists + recommendations.
                        // For a TV title whose seasons are unknown, also search its
                        // base title: listings carry same-id season variants
                        // ("Lucifer S1".."S6") that indexSubjects merges into
                        // season evidence even when detail/seasons fail.
                        const baseTitle = String(meta?.title || target.searchParams.get("title") || "").replace(/\s*[-–—:]?\s*(?:S\d{1,2}(?:\s*[-–—]\s*S?\d{1,2})?|seasons?\s*\d{1,2}(?:\s*[-–—]\s*\d{1,2})?)\s*$/i, "").trim();
                        // Polite: at most ONE upstream warm call per subject
                        // per 10min (was 6 parallel list/search calls).
                        const lastWarm = subjectMetaWarmAt.get(subjectId) || 0;
                        if (Date.now() - lastWarm > 10 * 60_000) {
                              subjectMetaWarmAt.set(subjectId, Date.now());
                              // Search/detail only: without a base title there is
                              // nothing polite to call, so serve what is indexed.
                              if (baseTitle) {
                                    const path = `/api/search?keyword=${encodeURIComponent(baseTitle)}&subjectType=0&page=1&perPage=24`;
                                    const cached = catalogCache.get(path);
                                    if (cached && Date.now() - cached.at < CASPER_LIMITS.cacheTtlMs.search) { try { indexSubjects(JSON.parse(cached.body.toString("utf8"))); } catch { /* ignore */ } }
                                    else {
                                          const { value: res, release } = await withProviderCall(
                                                (i) => fetch(new URL(path, i === 1 ? PROVIDER_FALLBACK_ORIGIN : PROVIDER_ORIGIN), { headers: { accept: "application/json", "user-agent": DEFAULT_USER_AGENT }, redirect: "error", signal: AbortSignal.timeout(CATALOG_TIMEOUT_MS) }),
                                                { shouldRetry: (r) => isRetryableStatus(r.status) || [403, 404].includes(r.status), onRetry: (_i, r) => { try { r?.body?.cancel(); } catch { /* ignore */ } } },
                                          ).catch(() => ({ value: null, release: () => {} }));
                                          try {
                                                if (res?.ok) {
                                                      const body = Buffer.from(await res.arrayBuffer());
                                                      catalogCache.set(path, { at: Date.now(), body, contentType: res.headers.get("content-type") || "application/json; charset=utf-8" });
                                                      try { indexSubjects(JSON.parse(body.toString("utf8"))); } catch { /* ignore */ }
                                                } else { try { await res?.body?.cancel(); } catch { /* ignore */ } }
                                          } finally { release(); }
                                    }
                              }
                        }
                        meta = lookupSubjectMeta(subjectId);
                  }
                  const body = Buffer.from(JSON.stringify({ success: Boolean(meta), data: meta }));
                  response.statusCode = 200; response.setHeader("Content-Type", "application/json; charset=utf-8");
                  response.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=3600");
                  response.setHeader("Content-Length", String(body.byteLength));
                  if (request.method === "HEAD") response.end(); else response.end(body);
                  return;
            }
            const timeoutMs = kind === "media" ? MEDIA_HEADER_TIMEOUT_MS : CATALOG_TIMEOUT_MS;
            // Bound time-to-headers only so a long media stream is not
            // aborted mid-playback once it has started.
            const fetchBounded = async (url) => {
                  let source = "primary";
                  const attempt = async (i) => {
                        // Sequential fallback only when main fails, inside
                        // the same logical retry budget: main, fallback, main.
                        const origin = i === 1 ? PROVIDER_FALLBACK_ORIGIN : PROVIDER_ORIGIN;
                        source = i === 1 ? "fallback" : "primary";
                        const targetUrl = new URL(url.pathname + url.search, origin);
                        const controller = new AbortController();
                        const timer = setTimeout(() => controller.abort(), timeoutMs);
                        try { return await fetch(targetUrl, { method: request.method, headers, redirect: "error", signal: controller.signal }); }
                        finally { clearTimeout(timer); }
                  };
                  // Gate: 60/min global, max 4 concurrent, max 2 retries
                  // (2s then 5s). Slot held until the body is consumed.
                  const gated = await withProviderCall(attempt, {
                        shouldRetry: (r) => isRetryableStatus(r.status) || [403, 404].includes(r.status),
                        onRetry: (_i, r) => { try { r?.body?.cancel(); } catch { /* ignore */ } },
                  });
                  return { ...gated, source };
            };
            let upstream; let releaseUpstream = () => {};
            if (cacheKey && catalogInflight.has(cacheKey)) {
                  // Coalesce concurrent identical catalog requests: wait for
                  // the in-flight fetch, then serve from cache if it landed.
                  await Promise.race([catalogInflight.get(cacheKey).catch(() => {}), new Promise((r) => setTimeout(r, 9000))]);
                  const landed = catalogCache.get(cacheKey);
                  if (landed && Date.now() - landed.at < cacheTtl && request.method === "GET") {
                        response.statusCode = 200; response.setHeader("Content-Type", landed.contentType); response.setHeader("Cache-Control", `public, max-age=${Math.floor(cacheTtl / 1000)}, stale-while-revalidate=3600`); response.setHeader("X-BMFlix-Cache", "coalesced"); response.setHeader("Content-Length", String(landed.body.byteLength)); response.end(landed.body); return;
                  }
            }
            let releaseInflight = null;
            if (cacheKey) catalogInflight.set(cacheKey, new Promise((r) => { releaseInflight = r; }));
            let upstreamSource = "primary";
            try { const gated = await fetchBounded(target); upstream = gated.value; releaseUpstream = gated.release; upstreamSource = gated.source; } catch { upstream = null; if (cacheKey) { catalogInflight.delete(cacheKey); releaseInflight?.(); } }
            if (!upstream) throw new Error("The media provider is unavailable.");
            response.statusCode = upstream.status;
            response.setHeader("Cache-Control", cacheKey && upstream.ok ? `public, max-age=${Math.floor(cacheTtl / 1000)}, stale-while-revalidate=3600` : "no-store");
            response.setHeader("X-Content-Type-Options", "nosniff");

            if (kind === "media") {
                  for (const name of RESPONSE_HEADERS) {
                        const value = upstream.headers.get(name);
                        if (value) response.setHeader(name, value);
                  }
                  try {
                        if (request.method === "HEAD" || !upstream.body) { response.end(); return; }
                        await pipeline(Readable.fromWeb(upstream.body), response);
                  } finally { releaseUpstream(); }
                  return;
            }

            let body;
            try { body = Buffer.from(await upstream.arrayBuffer()); } finally { releaseUpstream(); }
            if (body.byteLength > 10 * 1024 * 1024) {
                  respondError(response, 502, "Upstream response is too large.", target.pathname.replace("/api/", ""));
                  return;
            }
            if (upstream.ok && target.pathname !== "/api/play") {
                  // Never expose upstream hosts/provider internals to clients:
                  // search/detail payloads carry source.url + provider fields.
                  try {
                        const parsed = JSON.parse(body.toString("utf8"));
                        for (const holder of [parsed, parsed?.data]) {
                              if (holder && typeof holder === "object") {
                                    delete holder.source;
                                    delete holder.provider;
                                    delete holder.creator;
                              }
                        }
                        // Strip upstream media URLs / trace internals anywhere
                        // in the payload (trailer.videoAddress.url, ops, ...).
                        const strip = (v, depth = 0) => {
                              if (!v || typeof v !== "object" || depth > 8) return;
                              if (Array.isArray(v)) { v.forEach((x) => strip(x, depth + 1)); return; }
                              delete v.ops;
                              if (v.videoAddress && typeof v.videoAddress === "object") delete v.videoAddress.url;
                              Object.values(v).forEach((x) => strip(x, depth + 1));
                        };
                        strip(parsed);
                        body = Buffer.from(JSON.stringify(parsed));
                  } catch { /* non-JSON catalog body passes through */ }
            }
            if (upstream.ok && target.pathname === "/api/play") {
                  try {
                        body = Buffer.from(JSON.stringify(sanitizeProviderPlayback(JSON.parse(body.toString("utf8")))));
                  } catch {
                        respondError(response, 502, "The playback response could not be read.", "play");
                        return;
                  }
            }
            if (upstream.ok) { try { indexSubjects(JSON.parse(body.toString("utf8"))); } catch { /* non-JSON catalog body */ } }
            const contentType = upstream.headers.get("content-type") || "application/json; charset=utf-8";
            if (cacheKey && upstream.ok) { catalogCache.set(cacheKey, { at: Date.now(), body, contentType }); if (catalogCache.size > 500) catalogCache.delete(catalogCache.keys().next().value); catalogInflight.delete(cacheKey); releaseInflight?.(); } else if (cacheKey) { catalogInflight.delete(cacheKey); releaseInflight?.(); }
            if (cacheKey && target.pathname !== "/api/play" && !upstream.ok && cachedEntry && Date.now() - cachedEntry.at < 60 * 60_000) {
                  response.statusCode = 200; response.setHeader("Content-Type", cachedEntry.contentType); response.setHeader("X-BMFlix-Cache", "stale"); response.setHeader("Content-Length", String(cachedEntry.body.byteLength)); response.end(cachedEntry.body); return;
            }
            response.setHeader("Content-Type", contentType);
            response.setHeader("Content-Length", String(body.byteLength));
            if (request.method === "HEAD") response.end();
            else response.end(body);
      } catch {
            if (!response.headersSent) respondError(response, 502, "The requested resource is temporarily unavailable.");
            else response.destroy();
      }
}
