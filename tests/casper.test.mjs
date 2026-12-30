import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { CASPER_LIMITS } from "../server/providerGate.mjs";
import { isCasperPath } from "../server/casper.mjs";
import { normalizeMatch, isPlayableSource } from "../server/sportzProxy.mjs";
import { normalizePlutoWatch } from "../server/plutoProxy.mjs";
import { normalizeWatch, isRemovedLiveTvChannel } from "../server/liveTvProxy.mjs";
import { normalizeProviderStreams } from "../server/playbackResolver.mjs";

test("Casper polite limits are exact", () => {
  assert.equal(CASPER_LIMITS.ratePerMinute, 60);
  assert.equal(CASPER_LIMITS.maxConcurrent, 4);
  assert.deepEqual([...CASPER_LIMITS.retryDelaysMs], [2000, 5000]);
  assert.equal(CASPER_LIMITS.cacheTtlMs.search, 10 * 60_000);
  assert.equal(CASPER_LIMITS.cacheTtlMs.detail, 60 * 60_000);
  assert.equal(CASPER_LIMITS.cacheTtlMs.play, 5 * 60_000);
  assert.equal(CASPER_LIMITS.cacheTtlMs.captions, 24 * 60 * 60_000);
  assert.deepEqual([...CASPER_LIMITS.endpoints], ["/api/search", "/api/detail", "/api/play"]);
});

test("Casper routes do not clash with the CINE catalog proxy", () => {
  for (const p of ["/api/catalog/search", "/api/media/stream", "/api/playback/resolve",
    "/api/cine/media", "/api/live-tv/home", "/api/sportz/live", "/api/pluto/home"]) {
    assert.equal(isCasperPath(p), true, p);
  }
  for (const p of ["/api/search", "/api/trending", "/api/movie/123", "/backend/health"]) {
    assert.equal(isCasperPath(p), false, p);
  }
});

test("Sportz: only playable:true HLS is watchable, GIF/false stripped", () => {
  const payload = {
    event: { id: "m1", name: "A vs B", category: "football", status: "live", tv_channels: [] },
    sources: [
      { kind: "hls", label: "Admin 1", hls: "/api/hls/m1?i=0", playable: false, format: "gif" },
      { kind: "hls", label: "Admin 2", hls: "/api/hls/m1?i=1", playable: true, format: "fmp4" },
      { kind: "dash", label: "DASH", hls: "/api/hls/m1?i=2", playable: true, format: "dash" },
    ],
  };
  const out = normalizeMatch(payload);
  assert.equal(out.sources.length, 1);
  assert.equal(out.sources[0].playable, true);
  assert.equal(out.sources[0].label, "Source 2"); // Admin label stripped
  assert.ok(out.sources[0].src.startsWith("/api/sportz/hls/"));
  assert.equal(isPlayableSource({ playable: true, format: "gif" }), false);
});

test("PLUTO watch: same-origin streams, no Beta label", () => {
  const out = normalizePlutoWatch(
    { channel: { slug: "tv-land-drama", name: "TV Land Drama" },
      streams: [{ index: 0, playable: true, stream: "https://pluto.xcasper.tech/s/tv-land-drama?region=us" }] },
    "tv-land-drama", "us");
  assert.equal(out.playable, true);
  assert.equal(out.beta, undefined);
  assert.ok(out.streams[0].src.startsWith("/api/pluto/stream/"));
  assert.ok(!JSON.stringify(out).includes("pluto.xcasper.tech"));
});

test("TVIVU watch: same-origin streams, Citizen removed", () => {
  const out = normalizeWatch(
    { channel: { slug: "ktn-news", name: "KTN News" },
      streams: [{ index: 0, playable: true, stream: "https://tvivu.xcasper.tech/s/ktn-news" }] },
    "ktn-news");
  assert.equal(out.playable, true);
  assert.ok(out.streams[0].src.startsWith("/api/live-tv/stream/"));
  assert.equal(isRemovedLiveTvChannel("citizen-tv"), true);
});

test("MovieAPI streams: same-origin only, subtitles from data.subtitles", () => {
  const streams = normalizeProviderStreams({
    data: {
      streams: [{ resolutions: "720", format: "MP4",
        proxyUrl: "https://movieapi.xcasper.tech/api/bff/stream?subjectId=123&resolution=720", downloadUrl: "https://movieapi.xcasper.tech/api/bff/stream?subjectId=123&resolution=720&download=1",
        url: "https://upstream.example/secret.mp4" }],
      subtitles: [{ language: "English", languageCode: "en", url: "https://movieapi.xcasper.tech/subs/en.srt" }],
    },
  }, "provider");
  assert.equal(streams.length, 1);
  assert.equal(streams[0].label, "720p");
  assert.ok(streams[0].src.startsWith("/api/media/stream"));
  assert.equal(streams[0].subtitles.length, 1);
  assert.ok(streams[0].subtitles[0].src.startsWith("/api/playback/subtitles"));
  assert.ok(!JSON.stringify(streams).includes("upstream.example"));
});

test("No MovieFlix or cinejoy branding in Casper integration", () => {
  const files = ["casper.js", "index.html", ...readdirSync("server").map((f) => `server/${f}`)];
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    assert.ok(!/movieflix/i.test(text), f);
    assert.ok(!/cinejoy/i.test(text), f);
  }
});
