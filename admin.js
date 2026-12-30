let cachedMovies = [];
let toastTimer = null;

function escapeHTML(str) {
  return String(str || "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

async function api(path, method = "GET", body = null) {
  const res = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok || data.status === false) {
    throw new Error(data.message || `HTTP ${res.status}`);
  }
  return data;
}

async function loadDashboard() {
  try {
    const [health, cfg, moviesRes, videosRes, pluginsRes, sourcesRes, bookingsRes] = await Promise.all([
      api("/backend/health"),
      api("/backend/config"),
      api("/backend/movies"),
      api("/backend/videos"),
      api("/backend/plugins"),
      api("/backend/sources"),
      api("/backend/bookings"),
    ]);

    document.getElementById("backendStatusPill").classList.remove("offline");
    document.getElementById("backendStatusText").textContent = "BACKEND • ONLINE";

    document.getElementById("statMovies").textContent = health.customMoviesCount || 0;
    document.getElementById("statVideos").textContent = health.localVideosCount || 0;
    document.getElementById("statPlugins").textContent = health.pluginsCount || 0;
    document.getElementById("statSources").textContent = health.sourcesCount || 0;
    document.getElementById("statWatchlist").textContent = health.watchlistCount || 0;

    const bookingsMap = bookingsRes.bookings || {};
    const totalSeats = Object.values(bookingsMap).reduce((sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0), 0);
    document.getElementById("statBookings").textContent = totalSeats;

    document.getElementById("catalogOriginInput").value = (cfg.config && cfg.config.catalogApiOrigin) || "";

    cachedMovies = moviesRes.movies || [];
    renderMovies(cachedMovies);
    renderVideos(videosRes.videos || []);
    renderPlugins(pluginsRes.plugins || []);
    renderSources(sourcesRes.sources || []);
    renderBookings(bookingsMap);
  } catch (err) {
    document.getElementById("backendStatusPill").classList.add("offline");
    document.getElementById("backendStatusText").textContent = "BACKEND OFFLINE";
    showToast(`Error: ${err.message}`);
  }
}

function renderMovies(movies) {
  document.getElementById("savedMoviesCount").textContent = `${movies.length} ${movies.length === 1 ? "movie" : "movies"}`;
  const el = document.getElementById("adminMoviesList");
  if (!movies.length) {
    el.innerHTML = `<div class="empty-state">No custom movies saved yet. Use the form above to add a movie or video link.</div>`;
    return;
  }
  el.innerHTML = movies
    .map(
      (m) => `
      <div class="item-row">
        <div class="item-row-info">
          <div class="item-row-title">${escapeHTML(m.title)} <span style="color:var(--text-muted); font-weight:500;">(${m.year || "2026"} • ${escapeHTML(m.genre)})</span></div>
          <div class="item-row-meta">${m.videoUrl ? `🎬 Video: <code>${escapeHTML(m.videoUrl)}</code>` : "No video URL attached yet"}</div>
        </div>
        <div class="row-actions">
          <button class="btn btn-secondary btn-sm" data-edit-movie="${escapeHTML(m.id)}">Edit</button>
          <button class="btn btn-danger btn-sm" data-delete-movie="${escapeHTML(m.id)}">Delete</button>
        </div>
      </div>`
    )
    .join("");

  el.querySelectorAll("[data-edit-movie]").forEach((btn) => {
    btn.addEventListener("click", () => startEditMovie(btn.dataset.editMovie));
  });

  el.querySelectorAll("[data-delete-movie]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await api(`/backend/movies/${encodeURIComponent(btn.dataset.deleteMovie)}`, "DELETE");
        showToast("Movie deleted.");
        loadDashboard();
      } catch (err) {
        showToast(err.message);
      }
    });
  });
}

function renderVideos(videos) {
  const select = document.getElementById("mLocalVideo");
  select.innerHTML =
    `<option value="">— ${videos.length ? "Select a video from /videos" : "Drop .mp4/.webm files in /videos"} —</option>` +
    videos.map((v) => `<option value="${escapeHTML(v.url)}">${escapeHTML(v.name)} (${v.sizeMB} MB)</option>`).join("");

  const el = document.getElementById("adminVideosList");
  if (!videos.length) {
    el.innerHTML = `<div class="empty-state" style="padding:24px;">No video files in <code>videos/</code> yet. Drop an <code>.mp4</code> or <code>.webm</code> file there and click Rescan.</div>`;
    return;
  }
  el.innerHTML = videos
    .map(
      (v) => `
      <div class="item-row">
        <div class="item-row-info">
          <div class="item-row-title">${escapeHTML(v.name)}</div>
          <div class="item-row-meta"><code>${escapeHTML(v.url)}</code> • ${v.sizeMB} MB</div>
        </div>
        <div class="row-actions">
          <button class="btn btn-secondary btn-sm" data-use-video="${escapeHTML(v.url)}">Use in Form</button>
        </div>
      </div>`
    )
    .join("");

  el.querySelectorAll("[data-use-video]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.getElementById("mVideoUrl").value = btn.dataset.useVideo;
      showToast("Filled video URL into form!");
    });
  });
}

function renderSources(sources) {
  document.getElementById("savedSourcesCount").textContent = `${sources.length} connected`;
  const el = document.getElementById("adminSourcesList");
  if (!sources.length) {
    el.innerHTML = `<div class="empty-state" style="padding:22px;">No external API sources connected yet. Add any live JSON endpoint above and click <strong>Test Live API</strong>.</div>`;
    return;
  }
  el.innerHTML = sources
    .map(
      (s) => `
      <div class="item-row">
        <div class="item-row-info">
          <div class="item-row-title">🔌 ${escapeHTML(s.name)}</div>
          <div class="item-row-meta"><code>${escapeHTML(s.url)}</code>${s.description ? ` — ${escapeHTML(s.description)}` : ""}</div>
        </div>
        <div class="row-actions">
          <button class="btn btn-secondary btn-sm" data-test-source="${escapeHTML(s.url)}">⚡ Test</button>
          <button class="btn btn-danger btn-sm" data-delete-source="${escapeHTML(s.id)}">Remove</button>
        </div>
      </div>`
    )
    .join("");

  el.querySelectorAll("[data-test-source]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      btn.textContent = "Testing…";
      try {
        const res = await api("/backend/sources/test", "POST", { url: btn.dataset.testSource });
        showToast(`✓ HTTP ${res.httpStatus} (${res.latencyMs}ms) — ${res.itemsDetected} items detected`);
      } catch (err) {
        showToast(`✗ ${err.message}`);
      } finally {
        btn.disabled = false;
        btn.textContent = "⚡ Test";
      }
    });
  });

  el.querySelectorAll("[data-delete-source]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await api(`/backend/sources/${encodeURIComponent(btn.dataset.deleteSource)}`, "DELETE");
        showToast("API source removed.");
        loadDashboard();
      } catch (err) {
        showToast(err.message);
      }
    });
  });
}

document.getElementById("testSourceBtn").addEventListener("click", async () => {
  const url = document.getElementById("srcUrl").value.trim();
  const out = document.getElementById("testSourceResult");
  if (!url) {
    out.textContent = "Enter a JSON API URL first.";
    return;
  }
  out.textContent = "Testing live connection…";
  try {
    const res = await api("/backend/sources/test", "POST", { url });
    out.style.color = "#7bf1a8";
    out.textContent = `✓ Live! HTTP ${res.httpStatus} in ${res.latencyMs}ms • ${res.itemsDetected} items detected${res.sampleTitle ? ` (e.g. "${res.sampleTitle}")` : ""}`;
  } catch (err) {
    out.style.color = "#ff8088";
    out.textContent = `✗ ${err.message}`;
  }
});

document.getElementById("sourceForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = {
    name: document.getElementById("srcName").value.trim(),
    url: document.getElementById("srcUrl").value.trim(),
    description: document.getElementById("srcDesc").value.trim(),
  };
  try {
    await api("/backend/sources", "POST", payload);
    e.target.reset();
    document.getElementById("testSourceResult").textContent = "";
    showToast(`Connected "${payload.name}"!`);
    loadDashboard();
  } catch (err) {
    showToast(`Could not save source: ${err.message}`);
  }
});

function renderPlugins(plugins) {
  const el = document.getElementById("adminPluginsList");
  if (!plugins.length) {
    el.innerHTML = `<div class="empty-state" style="padding:24px;">No plugins loaded from <code>plugins/</code>.</div>`;
    return;
  }
  el.innerHTML = plugins
    .map(
      (p) => `
      <div class="item-row">
        <div class="item-row-info">
          <div class="item-row-title">🧩 ${escapeHTML(p.name)} <span style="color:var(--text-muted); font-size:0.8rem;">v${escapeHTML(p.version)}</span></div>
          <div class="item-row-meta"><code>plugins/${escapeHTML(p.file)}</code> — ${escapeHTML(p.description)}</div>
        </div>
      </div>`
    )
    .join("");
}

function renderBookings(bookingsMap) {
  const entries = Object.entries(bookingsMap);
  document.getElementById("savedBookingsCount").textContent = `${entries.length} ${entries.length === 1 ? "showtime" : "showtimes"}`;
  const el = document.getElementById("adminBookingsList");
  if (!entries.length) {
    el.innerHTML = `<div class="empty-state" style="padding:24px;">No premiere seat bookings saved yet.</div>`;
    return;
  }
  el.innerHTML = entries
    .map(
      ([key, seats]) => `
      <div class="item-row">
        <div class="item-row-info">
          <div class="item-row-title">${escapeHTML(key)}</div>
          <div class="item-row-meta">Seats: ${escapeHTML((seats || []).join(", "))}</div>
        </div>
        <div class="row-actions">
          <button class="btn btn-danger btn-sm" data-clear-booking="${escapeHTML(key)}">Clear</button>
        </div>
      </div>`
    )
    .join("");

  el.querySelectorAll("[data-clear-booking]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await api(`/backend/bookings/${encodeURIComponent(btn.dataset.clearBooking)}`, "DELETE");
        showToast("Booking cleared.");
        loadDashboard();
      } catch (err) {
        showToast(err.message);
      }
    });
  });
}

// Edit / Reset Movie Form
function startEditMovie(id) {
  const m = cachedMovies.find((x) => String(x.id) === String(id));
  if (!m) return;
  document.getElementById("editMovieId").value = m.id;
  document.getElementById("mTitle").value = m.title || "";
  document.getElementById("mGenre").value = m.genre || "Drama";
  document.getElementById("mYear").value = m.year || 2026;
  document.getElementById("mDuration").value = m.duration || "2h 00m";
  document.getElementById("mRating").value = m.rating || 8.5;
  document.getElementById("mDirector").value = m.director || "B&M Studios";
  document.getElementById("mVideoUrl").value = m.videoUrl || "";
  document.getElementById("mPoster").value = m.poster || "";
  document.getElementById("mSynopsis").value = m.synopsis || "";
  document.getElementById("movieFormHeading").textContent = `✏️ Editing "${m.title}"`;
  document.getElementById("saveMovieBtn").textContent = "Update Movie";
  document.getElementById("cancelEditBtn").style.display = "inline-flex";
  document.getElementById("adminMovieForm").scrollIntoView({ behavior: "smooth", block: "center" });
}

function resetMovieForm() {
  document.getElementById("adminMovieForm").reset();
  document.getElementById("editMovieId").value = "";
  document.getElementById("movieFormHeading").textContent = "➕ Add Movie / Video Link";
  document.getElementById("saveMovieBtn").textContent = "Save Movie to Backend";
  document.getElementById("cancelEditBtn").style.display = "none";
}

document.getElementById("cancelEditBtn").addEventListener("click", resetMovieForm);

document.getElementById("mLocalVideo").addEventListener("change", (e) => {
  if (e.target.value) document.getElementById("mVideoUrl").value = e.target.value;
});

document.getElementById("adminMovieForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const editId = document.getElementById("editMovieId").value;
  const genre = document.getElementById("mGenre").value;
  const posterPool = {
    "Sci-Fi": "assets/poster-solaris-drift.jpg",
    Action: "assets/poster-shadow-protocol.jpg",
    Thriller: "assets/poster-shadow-protocol.jpg",
    Fantasy: "assets/poster-crown-of-embers.jpg",
    Drama: "assets/poster-midnight-noir.jpg",
    Crime: "assets/poster-velvet-vault.jpg",
  };
  const payload = {
    title: document.getElementById("mTitle").value.trim(),
    genre,
    year: Number(document.getElementById("mYear").value) || 2026,
    duration: document.getElementById("mDuration").value.trim() || "2h 00m",
    rating: Number(document.getElementById("mRating").value) || 8.5,
    director: document.getElementById("mDirector").value.trim() || "B&M Studios",
    videoUrl: document.getElementById("mVideoUrl").value.trim() || document.getElementById("mLocalVideo").value,
    poster: document.getElementById("mPoster").value.trim() || posterPool[genre] || "assets/hero-neon-horizon.jpg",
    synopsis: document.getElementById("mSynopsis").value.trim(),
  };

  try {
    if (editId) {
      await api(`/backend/movies/${encodeURIComponent(editId)}`, "PUT", payload);
      showToast(`Updated "${payload.title}"!`);
    } else {
      await api("/backend/movies", "POST", payload);
      showToast(`Added "${payload.title}" to B&M Flix!`);
    }
    resetMovieForm();
    loadDashboard();
  } catch (err) {
    showToast(`Save failed: ${err.message}`);
  }
});

// Save Catalog API Origin
document.getElementById("configForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const origin = document.getElementById("catalogOriginInput").value.trim();
  try {
    const res = await api("/backend/config", "PUT", { catalogApiOrigin: origin });
    document.getElementById("catalogOriginInput").value = res.config.catalogApiOrigin;
    showToast(`Saved Catalog API URL: ${res.config.catalogApiOrigin}`);
  } catch (err) {
    showToast(`Config error: ${err.message}`);
  }
});

// Reload Plugins & Refresh Buttons
document.getElementById("adminReloadPluginsBtn").addEventListener("click", async () => {
  try {
    const res = await api("/backend/plugins/reload", "POST");
    showToast(`Reloaded ${res.count} plugin${res.count === 1 ? "" : "s"}!`);
    loadDashboard();
  } catch (err) {
    showToast(err.message);
  }
});

document.getElementById("rescanVideosBtn").addEventListener("click", () => {
  loadDashboard();
  showToast("Rescanned videos/ folder.");
});

document.getElementById("refreshAllBtn").addEventListener("click", () => {
  loadDashboard();
  showToast("Dashboard refreshed.");
});

loadDashboard();
