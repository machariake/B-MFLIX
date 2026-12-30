// B&M Flix Casper (XCASPER SPACE) features: full playback via MovieAPI
// (search -> resolve; sequential fallback + CINE backup server-side),
// TVIVU + PLUTO Live TV, Sportz live matches (playable:true only).
// All calls are same-origin /api/*; the server gate owns rate limits,
// retries and caching, so this client never retries on its own.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const cleanTitle = (s) => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
    .replace(/\s+(s\d{1,2}(\s*s?\d{1,2})?|season\s*\d{1,2}(\s*\d{1,2})?)$/, "").trim();

  async function getJSON(path, timeoutMs = 45000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(path, { signal: ctrl.signal, headers: { Accept: "application/json" } });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) throw new Error((data && (data.error || data.message)) || `Request failed (${res.status})`);
      return data;
    } finally { clearTimeout(timer); }
  }

  // ---------- shared player (reuses #localVideoModal) ----------
  let hls = null;
  let currentStreams = [];
  let currentTitle = "";

  function stopHls() {
    if (hls) { try { hls.destroy(); } catch { /* noop */ } hls = null; }
  }

  function setPlayerStatus(text) {
    const el = $("casperPlayerStatus");
    if (el) el.textContent = text || "";
  }

  function attachSource(src, kind) {
    const v = $("localVideoEl");
    const embed = $("casperEmbedEl");
    stopHls();
    if (kind === "embed") {
      v.pause(); v.removeAttribute("src"); v.style.display = "none";
      if (embed) { embed.style.display = ""; embed.src = src; }
      return;
    }
    if (embed) { embed.removeAttribute("src"); embed.style.display = "none"; }
    v.style.display = "";
    v.querySelectorAll("track").forEach((t) => t.remove());
    const isHls = kind === "hls" || /\.m3u8(\?|$)/i.test(src) || src.includes("/api/live-tv/stream/") || src.includes("/api/pluto/stream/") || src.includes("/api/sportz/hls/");
    if (isHls && window.Hls && window.Hls.isSupported()) {
      hls = new window.Hls({ liveSyncDurationCount: 3, maxLiveSyncPlaybackRate: 1.5 });
      let recoveries = 0;
      hls.on(window.Hls.Events.ERROR, (_e, data) => {
        if (!data || !data.fatal) return;
        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && recoveries < 3) { recoveries += 1; setPlayerStatus("Reconnecting…"); hls.startLoad(); }
        else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && recoveries < 3) { recoveries += 1; hls.recoverMediaError(); }
        else setPlayerStatus("This stream could not be opened right now. Try another source.");
      });
      hls.loadSource(src);
      hls.attachMedia(v);
    } else {
      v.src = src;
    }
    v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
  }

  function renderStreamControls(streams) {
    const wrap = $("casperStreamControls");
    if (!wrap) return;
    currentStreams = streams;
    if (!streams.length) { wrap.innerHTML = ""; return; }
    const first = streams[0];
    const subs = first.subtitles || [];
    wrap.innerHTML = `
      <label>Quality / Source
        <select id="casperQualitySelect" class="region-select">
          ${streams.map((s, i) => `<option value="${i}">${esc(s.label || s.quality || `Source ${i + 1}`)}</option>`).join("")}
        </select>
      </label>
      <label id="casperSubtitleWrap" style="${subs.length ? "" : "display:none"}">Subtitles
        <select id="casperSubtitleSelect" class="region-select">
          <option value="-1">Off</option>
          ${subs.map((t, i) => `<option value="${i}"${/^en/i.test(t.language || "") ? " selected" : ""}>${esc(t.label || t.language)}</option>`).join("")}
        </select>
      </label>
      <a id="casperDownloadLink" class="btn btn-secondary" href="#" download style="${first.downloadSrc ? "" : "display:none"}">⬇ Download</a>
      <span class="casper-credit">via XCASPER SPACE</span>`;
    const dl = $("casperDownloadLink");
    if (first.downloadSrc) dl.href = first.downloadSrc;
    $("casperQualitySelect").addEventListener("change", (e) => {
      const s = currentStreams[Number(e.target.value)];
      if (!s) return;
      attachSource(s.src, s.kind);
      applySubtitles(s);
      if (dl) { dl.style.display = s.downloadSrc ? "" : "none"; if (s.downloadSrc) dl.href = s.downloadSrc; }
    });
    const subSel = $("casperSubtitleSelect");
    if (subSel) subSel.addEventListener("change", () => applySubtitles(currentStreams[Number($("casperQualitySelect").value)]));
    applySubtitles(first);
  }

  function applySubtitles(stream) {
    const v = $("localVideoEl");
    v.querySelectorAll("track").forEach((t) => t.remove());
    const sel = $("casperSubtitleSelect");
    const subs = (stream && stream.subtitles) || [];
    const wrap = $("casperSubtitleWrap");
    if (wrap) wrap.style.display = subs.length ? "" : "none";
    if (!subs.length || !sel) return;
    const idx = Number(sel.value);
    if (idx < 0 || !subs[idx]) return;
    const track = document.createElement("track");
    track.kind = "subtitles";
    track.label = subs[idx].label || subs[idx].language || "Subtitles";
    track.srclang = subs[idx].language || "en";
    track.src = subs[idx].src;
    track.default = true;
    v.appendChild(track);
    if (v.textTracks[0]) v.textTracks[0].mode = "showing";
  }

  function openPlayer(title, streams, statusText) {
    currentTitle = title;
    $("localVideoTitle").textContent = title;
    const kicker = $("casperPlayerKicker");
    if (kicker) kicker.textContent = "B&M FLIX • XCASPER SPACE";
    renderStreamControls(streams);
    setPlayerStatus(statusText || "");
    if (typeof openModal === "function") openModal("localVideoModal");
    else $("localVideoModal").classList.add("open");
    if (streams.length) attachSource(streams[0].src, streams[0].kind);
  }

  // Stop HLS when the shared player modal closes.
  document.querySelectorAll('[data-close-modal="localVideoModal"]').forEach((b) =>
    b.addEventListener("click", () => {
      stopHls();
      const embed = $("casperEmbedEl");
      if (embed) embed.removeAttribute("src");
    }));

  // ---------- full playback for catalog titles ----------
  async function findSubject(movie) {
    const subjectType = movie.type === "tv" ? 2 : 1;
    const payload = await getJSON(`/api/catalog/search?keyword=${encodeURIComponent(movie.title)}&subjectType=${subjectType}&page=1&perPage=24`);
    const data = payload?.data ?? payload ?? {};
    const items = Array.isArray(data) ? data : (data.items || data.subjectList || data.subjects || data.results || []);
    const wanted = cleanTitle(movie.title);
    const year = Number(movie.year) || 0;
    const scored = items
      .filter((it) => [1, 2].includes(Number(it.subjectType)) && /^\d{1,30}$/.test(String(it.subjectId ?? "")))
      .map((it) => {
        const t = cleanTitle(it.title || it.name || "");
        const y = Number(String(it.releaseDate || "").slice(0, 4)) || 0;
        let score = t === wanted ? 4 : t.startsWith(wanted) || wanted.startsWith(t) ? 2 : 0;
        if (Number(it.subjectType) === subjectType) score += 1;
        if (year && y === year) score += 2;
        return { it, score };
      })
      .filter((x) => x.score >= 3)
      .sort((a, b) => b.score - a.score);
    return scored.length ? String(scored[0].it.subjectId) : null;
  }

  async function playCatalogTitle(movie, season, episode) {
    if (!movie) return;
    const label = movie.type === "tv" && season ? `${movie.title} S${season}E${episode || 1}` : movie.title;
    openPlayer(label, [], "Finding stream…");
    try {
      const subjectId = await findSubject(movie);
      if (!subjectId) { setPlayerStatus("No playable source found for this title yet."); return; }
      const params = new URLSearchParams({ subjectId, type: movie.type === "tv" ? "tv" : "movie", title: movie.title });
      if (movie.year) params.set("year", String(movie.year));
      if (movie.type === "tv") { params.set("season", String(season || 1)); params.set("episode", String(episode || 1)); }
      const result = await getJSON(`/api/playback/resolve?${params.toString()}`, 90000);
      const streams = (result.streams || []).map((s) => ({
        label: s.label || (s.resolution ? `${s.resolution}p` : "Source"),
        src: s.src, downloadSrc: s.downloadSrc || null, subtitles: s.subtitles || [],
      })).filter((s) => s.src);
      if (!streams.length) { setPlayerStatus("This title is unavailable right now. Please try again later."); return; }
      renderStreamControls(streams);
      setPlayerStatus(result.degraded ? "Playing via backup source." : "");
      attachSource(streams[0].src, streams[0].kind);
    } catch (err) {
      setPlayerStatus(err.message || "Playback unavailable right now.");
    }
  }

  // Detail modal Play button + episode play buttons (delegated, so the
  // existing app.js rendering stays untouched).
  const playBtn = $("modalPlayBtn");
  if (playBtn) {
    playBtn.addEventListener("click", () => {
      const movie = typeof state !== "undefined"
        ? (state.detailCache.get(state.activeMovieKey) || (typeof getItemByKey === "function" ? getItemByKey(state.activeMovieKey) : null))
        : null;
      if (!movie) return;
      if (typeof closeModal === "function") closeModal("detailModal");
      const seasonSel = $("seasonSelect");
      playCatalogTitle(movie, movie.type === "tv" ? Number(seasonSel?.value || 1) : null, 1);
    });
  }
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-casper-episode]");
    if (!btn || typeof state === "undefined") return;
    const movie = state.detailCache.get(state.activeMovieKey) || (typeof getItemByKey === "function" ? getItemByKey(state.activeMovieKey) : null);
    if (!movie) return;
    if (typeof closeModal === "function") closeModal("detailModal");
    playCatalogTitle(movie, Number(btn.dataset.casperSeason || 1), Number(btn.dataset.casperEpisode || 1));
  });

  // ---------- Live TV (TVIVU + PLUTO) ----------
  const live = { source: "tvivu", page: 1, hasMore: false, loaded: false, country: "KE", region: "us", category: "", q: "" };

  function channelCard(ch) {
    const logo = ch.logo
      ? `<img src="${esc(ch.logo)}" alt="" loading="lazy" onerror="this.remove()" />`
      : `<span class="casper-channel-initial">${esc((ch.name || "?").slice(0, 1))}</span>`;
    return `<button type="button" class="casper-channel-card" data-casper-channel="${esc(ch.slug)}" data-casper-name="${esc(ch.name)}">
      <span class="casper-channel-logo">${logo}</span>
      <span class="casper-channel-name">${esc(ch.name)}</span>
      <span class="casper-channel-meta">${esc([ch.country || (ch.region || "").toUpperCase(), ch.category].filter(Boolean).join(" • "))}</span>
    </button>`;
  }

  async function loadLiveTv(append = false) {
    const grid = $("liveTvGrid");
    const status = $("liveTvStatus");
    if (!grid) return;
    if (!append) { live.page = 1; grid.innerHTML = ""; }
    status.textContent = "Loading channels…";
    try {
      let data;
      if (live.source === "pluto") {
        const params = new URLSearchParams({ region: live.region, page: String(live.page) });
        if (live.category) params.set("category", live.category);
        if (live.q) params.set("q", live.q);
        data = await getJSON(`/api/pluto/channels?${params.toString()}`);
      } else {
        const params = new URLSearchParams({ page: String(live.page) });
        if (live.country) params.set("country", live.country);
        if (live.category) params.set("category", live.category);
        if (live.q) params.set("q", live.q);
        data = await getJSON(`/api/live-tv/channels?${params.toString()}`);
      }
      const channels = data.channels || [];
      grid.insertAdjacentHTML("beforeend", channels.map(channelCard).join(""));
      live.hasMore = Boolean(data.hasMore);
      $("liveTvMoreBtn").style.display = live.hasMore ? "" : "none";
      status.textContent = channels.length || append
        ? `${grid.children.length} channels${data.total ? ` of ${data.total}` : ""} • via XCASPER SPACE`
        : "No channels found. Try another country, region or search.";
    } catch (err) {
      status.textContent = err.message || "Live TV unavailable right now.";
    }
  }

  async function initLiveTv() {
    if (live.loaded) return;
    live.loaded = true;
    try {
      const home = await getJSON("/api/live-tv/home");
      const countrySel = $("liveTvCountrySelect");
      countrySel.innerHTML = (home.countries || []).map((c) =>
        `<option value="${esc(c.code)}"${c.code === "KE" ? " selected" : ""}>${esc(c.name || c.code)}${c.count ? ` (${c.count})` : ""}</option>`).join("");
      const catSel = $("liveTvCategorySelect");
      catSel.innerHTML = `<option value="">All categories</option>` + (home.categories || []).map((c) =>
        `<option value="${esc(c.id)}">${esc(c.label || c.id)}</option>`).join("");
      const grid = $("liveTvGrid");
      grid.innerHTML = (home.channels || []).map(channelCard).join("");
      live.hasMore = (home.channels || []).length >= 20;
      $("liveTvMoreBtn").style.display = live.hasMore ? "" : "none";
      $("liveTvStatus").textContent = `${(home.channels || []).length} Kenya channels • via XCASPER SPACE`;
    } catch (err) {
      $("liveTvStatus").textContent = err.message || "Live TV unavailable right now.";
    }
  }

  async function initPlutoFilters() {
    try {
      const home = await getJSON(`/api/pluto/home?region=${encodeURIComponent(live.region)}`);
      const regionSel = $("plutoRegionSelect");
      regionSel.innerHTML = (home.regions || []).map((r) =>
        `<option value="${esc(r.code)}"${r.code === live.region ? " selected" : ""}>${esc(r.name)}${r.count ? ` (${r.count})` : ""}</option>`).join("");
      const catSel = $("liveTvCategorySelect");
      catSel.innerHTML = `<option value="">All categories</option>` + (home.categories || []).map((c) =>
        `<option value="${esc(c.id)}">${esc(c.label || c.id)}</option>`).join("");
      const grid = $("liveTvGrid");
      grid.innerHTML = (home.channels || []).map(channelCard).join("");
      live.hasMore = Boolean(home.hasMore);
      $("liveTvMoreBtn").style.display = live.hasMore ? "" : "none";
      $("liveTvStatus").textContent = `${(home.channels || []).length} PLUTO channels${home.total ? ` of ${home.total}` : ""} • via XCASPER SPACE`;
    } catch (err) {
      $("liveTvStatus").textContent = err.message || "PLUTO unavailable right now.";
    }
  }

  function setLiveSource(source) {
    live.source = source;
    live.category = "";
    live.q = "";
    const search = $("liveTvSearchInput");
    if (search) search.value = "";
    document.querySelectorAll("[data-live-source]").forEach((b) => b.classList.toggle("active", b.dataset.liveSource === source));
    $("liveTvCountryWrap").style.display = source === "tvivu" ? "" : "none";
    $("plutoRegionWrap").style.display = source === "pluto" ? "" : "none";
    if (source === "pluto") initPlutoFilters();
    else { live.loaded = false; initLiveTv(); }
  }

  document.querySelectorAll("[data-live-source]").forEach((b) =>
    b.addEventListener("click", () => setLiveSource(b.dataset.liveSource)));
  const countrySel = $("liveTvCountrySelect");
  if (countrySel) countrySel.addEventListener("change", () => { live.country = countrySel.value; loadLiveTv(); });
  const regionSel = $("plutoRegionSelect");
  if (regionSel) regionSel.addEventListener("change", () => { live.region = regionSel.value; live.category = ""; initPlutoFilters(); });
  const catSel = $("liveTvCategorySelect");
  if (catSel) catSel.addEventListener("change", () => { live.category = catSel.value; loadLiveTv(); });
  let searchTimer = null;
  const liveSearch = $("liveTvSearchInput");
  if (liveSearch) liveSearch.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { live.q = liveSearch.value.trim(); loadLiveTv(); }, 450);
  });
  const moreBtn = $("liveTvMoreBtn");
  if (moreBtn) moreBtn.addEventListener("click", () => { live.page += 1; loadLiveTv(true); });

  document.addEventListener("click", async (e) => {
    const card = e.target.closest("[data-casper-channel]");
    if (!card) return;
    const slug = card.dataset.casperChannel;
    const name = card.dataset.casperName || slug;
    openPlayer(name, [], "Connecting to live stream…");
    try {
      const path = live.source === "pluto"
        ? `/api/pluto/watch/${encodeURIComponent(slug)}?region=${encodeURIComponent(live.region)}`
        : `/api/live-tv/watch/${encodeURIComponent(slug)}`;
      const data = await getJSON(path);
      const streams = (data.streams || []).filter((s) => s.src).map((s, i) => ({
        label: s.quality || `Stream ${i + 1}`, src: s.src, kind: s.kind || "hls", subtitles: [],
      }));
      if (!streams.length) { setPlayerStatus(`${name} is unavailable right now.`); return; }
      renderStreamControls(streams);
      setPlayerStatus("");
      attachSource(streams[0].src, streams[0].kind);
    } catch (err) {
      setPlayerStatus(err.message || "Channel unavailable right now.");
    }
  });

  // ---------- Sports (Sportz, playable:true only server-side) ----------
  const sports = { loaded: false };

  function matchCard(ev) {
    const score = ev.score ? `${ev.score.home ?? "–"} - ${ev.score.away ?? "–"}` : "";
    const badge = (team) => team && team.badge
      ? `<img src="${esc(team.badge)}" alt="" loading="lazy" onerror="this.remove()" />` : "";
    return `<div class="casper-match-card">
      <div class="casper-match-league">${esc(ev.league || ev.category || "Live")}${ev.statusText ? ` • ${esc(ev.statusText)}` : ""}</div>
      <div class="casper-match-teams">
        <span>${badge(ev.home)}${esc(ev.home?.name || ev.name || "TBD")}</span>
        <strong>${esc(score || "vs")}</strong>
        <span>${badge(ev.away)}${esc(ev.away?.name || "")}</span>
      </div>
      ${ev.channels && ev.channels.length ? `<div class="casper-match-meta">${esc(ev.channels.join(" • "))}</div>` : ""}
      ${ev.confirmedStream
        ? `<button type="button" class="btn btn-primary casper-watch-btn" data-casper-match="${esc(ev.id)}" data-casper-name="${esc(ev.name || `${ev.home?.name || ""} vs ${ev.away?.name || ""}`)}">▶ Watch live</button>`
        : `<div class="casper-match-meta">Live score only — no confirmed stream</div>`}
    </div>`;
  }

  async function loadSports() {
    const grid = $("sportsGrid");
    const status = $("sportsStatus");
    if (!grid) return;
    status.textContent = "Loading live matches…";
    try {
      const data = await getJSON("/api/sportz/live");
      const events = (data.tournaments || []).flatMap((t) => t.events || []);
      const watchable = events.filter((e) => e.confirmedStream);
      const rest = events.filter((e) => !e.confirmedStream);
      grid.innerHTML = [...watchable, ...rest].slice(0, 60).map(matchCard).join("");
      status.textContent = events.length
        ? `${events.length} live • ${watchable.length} watchable • via XCASPER SPACE`
        : "No live matches right now. Check back soon.";
    } catch (err) {
      status.textContent = err.message || "Sports unavailable right now.";
    }
  }

  const refreshBtn = $("sportsRefreshBtn");
  if (refreshBtn) refreshBtn.addEventListener("click", loadSports);

  document.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-casper-match]");
    if (!btn) return;
    const name = btn.dataset.casperName || "Live match";
    openPlayer(name, [], "Connecting to live stream…");
    try {
      const data = await getJSON(`/api/sportz/match/${encodeURIComponent(btn.dataset.casperMatch)}`, 60000);
      const streams = (data.sources || []).filter((s) => s.src && s.playable !== false).map((s, i) => ({
        label: s.label || `Source ${i + 1}`, src: s.src, kind: "hls", subtitles: [],
      }));
      if (!streams.length) { setPlayerStatus("No playable stream for this match right now."); return; }
      renderStreamControls(streams);
      setPlayerStatus("");
      attachSource(streams[0].src, "hls");
    } catch (err) {
      setPlayerStatus(err.message || "Match stream unavailable right now.");
    }
  });

  // ---------- section switching (nav + tabs) ----------
  function showSection(which) {
    const liveSection = $("live-tv-section");
    const sportsSection = $("sports-section");
    if (liveSection) liveSection.style.display = which === "live" ? "" : "none";
    if (sportsSection) sportsSection.style.display = which === "sports" ? "" : "none";
    document.querySelectorAll("[data-casper-nav]").forEach((a) =>
      a.classList.toggle("active", a.dataset.casperNav === which));
    if (which === "live") { initLiveTv(); liveSection.scrollIntoView({ behavior: "smooth" }); }
    if (which === "sports") { if (!sports.loaded) { sports.loaded = true; loadSports(); } sportsSection.scrollIntoView({ behavior: "smooth" }); }
  }
  document.querySelectorAll("[data-casper-nav]").forEach((a) =>
    a.addEventListener("click", (e) => { e.preventDefault(); showSection(a.dataset.casperNav); }));
  // Catalog nav/tabs hide the Casper sections again.
  document.querySelectorAll("[data-nav-mode], .cat-tab").forEach((a) =>
    a.addEventListener("click", () => showSection("catalog")));
})();
