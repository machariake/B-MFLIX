// B&M Flix Casper (XCASPER SPACE) integrations dispatcher.
// MovieAPI search/detail/play (+ sequential fallback, CINE backup only
// when the provider family fails), TVIVU Live TV, Sportz (playable:true
// only) and PLUTO. Shared polite gate in providerGate.mjs: 60 calls/min
// global, max 4 concurrent, max 2 retries (2s/5s), caches, no prewarm.
// Clients only ever see same-origin /api/* URLs; upstream hosts/tokens
// stay server-side. Credit: XCASPER SPACE.
import { proxyProviderRequest } from "./providerProxy.mjs";
import { handlePlaybackRequest } from "./playbackResolver.mjs";
import { proxyCineRequest } from "./cineProxy.mjs";
import { handleLiveTvRequest } from "./liveTvProxy.mjs";
import { handleSportzRequest } from "./sportzProxy.mjs";
import { handlePlutoRequest } from "./plutoProxy.mjs";

export function isCasperPath(pathname) {
  return pathname.startsWith("/api/catalog/")
    || pathname === "/api/media/stream"
    || pathname.startsWith("/api/playback/")
    || pathname.startsWith("/api/cine/")
    || pathname.startsWith("/api/live-tv/")
    || pathname.startsWith("/api/sportz/")
    || pathname.startsWith("/api/pluto/");
}

export async function handleCasperRequest(req, res, pathname) {
  try {
    if (pathname.startsWith("/api/playback/")) return await handlePlaybackRequest(req, res);
    if (pathname.startsWith("/api/live-tv/")) return await handleLiveTvRequest(req, res);
    if (pathname.startsWith("/api/sportz/")) return await handleSportzRequest(req, res);
    if (pathname.startsWith("/api/pluto/")) return await handlePlutoRequest(req, res);
    if (pathname.startsWith("/api/cine/")) return await proxyCineRequest(req, res);
    const kind = pathname === "/api/media/stream" ? "media" : "catalog";
    return await proxyProviderRequest(req, res, kind);
  } catch (error) {
    console.error("casper dispatch failed", error?.message || error);
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: "Service temporarily unavailable.", credit: "XCASPER SPACE" }));
    } else {
      res.destroy();
    }
  }
}
