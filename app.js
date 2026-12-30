const API_BASE = window.location.protocol.startsWith("http")
  ? ""
  : "https://cine.xspace-tech.eu.cc";

const STORAGE_KEYS = {
  watchlist: "bmflix_watchlist_v2",
  reviews: "bmflix_reviews_v1",
  progress: "bmflix_progress_v2",
  customMovies: "bmflix_custom_movies_v1",
  bookings: "bmflix_bookings_v1",
};

const FALLBACK_POSTER = "assets/hero-neon-horizon.jpg";

// Local B&M Originals (also used as graceful offline fallback)
const BM_ORIGINALS = [
  {
    id: "orig-neon-horizon",
    source: "local",
    type: "movie",
    title: "Neon Horizon",
    tagline: "Every memory in the skyline has a price.",
    genre: "Sci-Fi",
    genres: ["Sci-Fi", "Thriller"],
    year: 2026,
    duration: "2h 18m",
    rating: 9.1,
    maturity: "PG-13",
    badge: "B&M ORIGINAL • 4K HDR",
    director: "Elena Vance",
    cast: "Marcus Cole, Nia Kamau, Kenji Sato",
    audio: "Dolby Atmos • 4K Ultra HD",
    poster: "assets/hero-neon-horizon.jpg",
    backdrop: "assets/hero-neon-horizon.jpg",
    synopsis:
      "In a rain-drenched megacity where human memories are traded on encrypted rooftops, a rogue investigator uncovers a blackout conspiracy capable of erasing an entire generation overnight.",
    captions: [
      "\"The rain never washes away what the city remembers.\"",
      "\"Sector 9 just went dark. Every archive is gone.\"",
      "\"If they rewrite tonight, tomorrow never happens.\"",
      "NEON HORIZON — A B&M Flix Original.",
    ],
  },
  {
    id: "orig-shadow-protocol",
    source: "local",
    type: "movie",
    title: "Shadow Protocol",
    tagline: "No backup. No signal. One bridge out.",
    genre: "Action",
    genres: ["Action", "Thriller"],
    year: 2026,
    duration: "2h 06m",
    rating: 8.7,
    maturity: "R",
    badge: "B&M ORIGINAL",
    director: "Darius Okafor",
    cast: "Idris Vance, Clara Mendes, Devon Cross",
    audio: "Dolby Atmos • IMAX Enhanced",
    poster: "assets/poster-shadow-protocol.jpg",
    backdrop: "assets/poster-shadow-protocol.jpg",
    synopsis:
      "Burned by his own agency during a midnight extraction, an elite field operative has ninety minutes to cross a locked-down city and expose the mole orchestrating an international strike.",
    captions: [
      "\"Bridge lockdown in sixty seconds. Find the package.\"",
      "\"They activated Shadow Protocol—we're on our own.\"",
      "SHADOW PROTOCOL — B&M Flix Original.",
    ],
  },
  {
    id: "orig-solaris-drift",
    source: "local",
    type: "movie",
    title: "Solaris Drift",
    tagline: "Beyond the last ring, time stops obeying us.",
    genre: "Sci-Fi",
    genres: ["Sci-Fi", "Adventure"],
    year: 2025,
    duration: "2h 34m",
    rating: 9.3,
    maturity: "PG-13",
    badge: "B&M ORIGINAL",
    director: "Sora Takahashi",
    cast: "Amina Yusuf, Liam Mercer, Dr. Hannah Cho",
    audio: "Spatial Audio • 4K HDR10+",
    poster: "assets/poster-solaris-drift.jpg",
    backdrop: "assets/poster-solaris-drift.jpg",
    synopsis:
      "When a deep-space survey vessel receives a distress beacon from an uncharted golden-ringed exoplanet, its crew must risk permanent time dilation to bring home humanity's first lost pioneers.",
    captions: [
      "\"Approaching the golden ring. Gravity shear at 84%.\"",
      "\"That signal isn't from the past... it's from us.\"",
      "SOLARIS DRIFT — B&M Flix Original.",
    ],
  },
  {
    id: "orig-crown-of-embers",
    source: "local",
    type: "movie",
    title: "Crown of Embers",
    tagline: "When the sky turns crimson, the citadel wakes.",
    genre: "Fantasy",
    genres: ["Fantasy", "Action"],
    year: 2026,
    duration: "2h 29m",
    rating: 8.9,
    maturity: "PG-13",
    badge: "B&M ORIGINAL",
    director: "Tessa Lindholm",
    cast: "Kaelen Storm, Zuri Adebayo, Rowan Blake",
    audio: "Dolby Atmos • 4K Ultra HD",
    poster: "assets/poster-crown-of-embers.jpg",
    backdrop: "assets/poster-crown-of-embers.jpg",
    synopsis:
      "Exiled from the Obsidian Wastes, a lone guardian crosses the burning chasm to reclaim an ancient crown before a dormant volcanic empire awakens to consume the seven realms.",
    captions: [
      "\"For three centuries the forge stayed silent.\"",
      "\"Tonight, the Crown of Embers calls its true heir.\"",
      "CROWN OF EMBERS — B&M Flix Original.",
    ],
  },
  {
    id: "orig-midnight-nairobi",
    source: "local",
    type: "movie",
    title: "Midnight in Nairobi",
    tagline: "Every headlight hides a witness.",
    genre: "Drama",
    genres: ["Drama", "Mystery"],
    year: 2025,
    duration: "1h 58m",
    rating: 8.8,
    maturity: "R",
    badge: "CRITICS' PICK",
    director: "Wanjiku Mwangi",
    cast: "Brian Otieno, Faith Njeri, Malik Hassan",
    audio: "Dolby Digital+ • 4K",
    poster: "assets/poster-midnight-noir.jpg",
    backdrop: "assets/poster-midnight-noir.jpg",
    synopsis:
      "Over one rain-soaked midnight across glowing downtown streets, a late-shift jazz radio host and a mysterious passenger piece together the truth behind a vanished photojournalist.",
    captions: [
      "\"You're listening to Midnight FM. Stay dry out there.\"",
      "\"By sunrise, the whole city will hear this tape.\"",
      "MIDNIGHT IN NAIROBI — B&M Flix Original.",
    ],
  },
  {
    id: "orig-velvet-vault",
    source: "local",
    type: "movie",
    title: "The Velvet Vault",
    tagline: "Twelve lasers. One breath. Zero margin.",
    genre: "Crime",
    genres: ["Crime", "Thriller"],
    year: 2026,
    duration: "2h 02m",
    rating: 8.6,
    maturity: "PG-13",
    badge: "B&M ORIGINAL",
    director: "Julian Moreau",
    cast: "Sophia Laurent, Andre Silva, Maya Brooks",
    audio: "Dolby Atmos • 4K HDR",
    poster: "assets/poster-velvet-vault.jpg",
    backdrop: "assets/poster-velvet-vault.jpg",
    synopsis:
      "A retired architectural illusionist assembles a four-person crew for one dazzling gala night inside an impenetrable art-deco casino vault—only to discover someone else is already inside.",
    captions: [
      "\"The laser grid cycles every eleven seconds.\"",
      "\"Smile for the cameras. Plan B starts now.\"",
      "THE VELVET VAULT — B&M Flix Original.",
    ],
  },
];

// Global State
const state = {
  apiOnline: false,
  genresMap: new Map(),
  genresList: [],
  providersList: [],
  selectedProviderId: "all",
  region: localStorage.getItem("bmflix_region_v1") || "US",
  catalog: [],
  homeRows: null,
  homeRowsVisible: 8,
  homeRowsSignature: "",
  collections: [],
  activeList: null,
  plugins: [],
  sources: [],
  activePlugin: null,
  apiStatus: null,
  heroMovies: [],
  itemRegistry: new Map(),
  detailCache: new Map(),
  customMovies: loadJSON(STORAGE_KEYS.customMovies, []),
  watchlist: loadJSON(STORAGE_KEYS.watchlist, []),
  reviews: loadJSON(STORAGE_KEYS.reviews, {}),
  progress: loadJSON(STORAGE_KEYS.progress, {}),
  bookings: loadJSON(STORAGE_KEYS.bookings, {}),
  mode: "trending",
  selectedGenreId: "all",
  sortBy: "default",
  searchQuery: "",
  page: 1,
  totalPages: 1,
  heroIndex: 0,
  activeMovieKey: null,
  selectedStar: 5,
  player: {
    movieKey: null,
    playing: false,
    seconds: 0,
    duration: 120,
    captionsOn: true,
    quality: "4K HDR",
    timer: null,
    useYouTube: false,
    trailerKey: null,
    trailerUrl: null,
  },
  booking: {
    movieKey: null,
    showtime: "7:30 PM",
    selectedSeats: [],
  },
};

// Storage Helpers
function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

function escapeHTML(str) {
  return String(str || "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function formatRuntime(mins) {
  if (!mins || isNaN(mins)) return "";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}

// Normalize API or local item into a unified movie object
function normalizeApiItem(raw) {
  const mediaType = raw.type === "tv" ? "tv" : "movie";
  const key = raw.needsResolve ? `${mediaType}:list-${raw.id}` : `${mediaType}:${raw.id}`;
  const rawGenreIds = Array.isArray(raw.genreIds)
    ? raw.genreIds
    : typeof raw.genreIds === "string"
    ? raw.genreIds.split(/\s+/).map(Number).filter(Boolean)
    : [];

  const genreNames =
    Array.isArray(raw.genres) && raw.genres.length
      ? raw.genres.map((g) => (typeof g === "string" ? g : g.name))
      : rawGenreIds.map((id) => state.genresMap.get(Number(id))).filter(Boolean);

  const primaryGenre = genreNames[0] || (mediaType === "tv" ? "TV Series" : "Cinema");
  const poster = raw.poster || raw.backdrop || FALLBACK_POSTER;
  const backdrop = raw.backdrop || raw.poster || FALLBACK_POSTER;

  const item = {
    key,
    id: raw.id,
    source: raw.needsResolve ? "api-list" : "api",
    needsResolve: Boolean(raw.needsResolve),
    type: mediaType,
    rank: raw.rank || raw.position || null,
    title: raw.title || raw.originalTitle || "Untitled",
    tagline: raw.tagline || "",
    genre: primaryGenre,
    genres: genreNames.length ? genreNames : [primaryGenre],
    genreIds: rawGenreIds,
    year: raw.year || (raw.releaseDate ? Number(String(raw.releaseDate).slice(0, 4)) : ""),
    releaseDate: raw.releaseDate || "",
    duration: raw.runtime ? formatRuntime(raw.runtime) : raw.seasons ? `${raw.seasons} Seasons` : mediaType === "tv" ? "TV Series" : "HD",
    rating: Number(raw.rating || 0),
    votes: raw.votes || 0,
    maturity: mediaType === "tv" ? "TV-14" : "PG-13",
    badge: raw.rank ? `TOP #${raw.rank}` : mediaType === "tv" ? "TV SERIES" : "LIVE HD",
    director: Array.isArray(raw.directors) && raw.directors.length
      ? raw.directors.map((d) => d.name || d).join(", ")
      : "",
    castList: Array.isArray(raw.cast) ? raw.cast : [],
    cast: Array.isArray(raw.cast) && raw.cast.length
      ? raw.cast.slice(0, 5).map((c) => c.name || c).join(", ")
      : "",
    // Keep only official-trailer playback fields (drop any download URLs the API includes)
    trailers: Array.isArray(raw.trailers)
      ? raw.trailers.map((t) => ({ name: t.name || "", type: t.type || "", key: t.key || "", url: t.url || "" }))
      : [],
    providers: raw.providers && typeof raw.providers === "object" ? raw.providers : null,
    homepage: raw.homepage || "",
    similar: Array.isArray(raw.youMightAlsoLike) && raw.youMightAlsoLike.length
      ? raw.youMightAlsoLike
      : Array.isArray(raw.similar)
      ? raw.similar
      : [],
    seasonList: Array.isArray(raw.seasonList) ? raw.seasonList : [],
    seasons: raw.seasons || null,
    episodes: raw.episodes || null,
    status: raw.status || "",
    audio: "CINE API • HD / 4K",
    poster,
    backdrop,
    synopsis: raw.overview || raw.description || "Explore details, cast, and where to watch live from CINE API.",
    captions: [
      `"Now featuring ${raw.title || "this title"} on B&M Flix."`,
      `"${(raw.overview || "").slice(0, 95)}${(raw.overview || "").length > 95 ? "..." : ""}"`,
      `${String(raw.title || "").toUpperCase()} — Live via CINE API.`,
    ],
  };

  registerItem(item);
  return item;
}

function normalizeLocalItem(raw) {
  const key = raw.key || `local:${raw.id}`;
  const item = {
    ...raw,
    key,
    source: "local",
    type: raw.type || "movie",
    genres: raw.genres || [raw.genre || "Drama"],
  };
  registerItem(item);
  return item;
}

function registerItem(item) {
  if (!item || !item.key) return;
  const existing = state.itemRegistry.get(item.key);
  state.itemRegistry.set(item.key, existing ? { ...existing, ...item } : item);
}

function getItemByKey(key) {
  return state.itemRegistry.get(key) || state.watchlist.find((w) => w.key === key) || null;
}

// Fetch Wrapper
async function apiFetch(path, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}${path}`, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data && data.status === false) throw new Error(data.message || "API returned false status");
    setApiStatus(true);
    return data.result !== undefined ? data.result : data;
  } finally {
    clearTimeout(timer);
  }
}

function setApiStatus(online, label) {
  state.apiOnline = online;
  const pill = document.getElementById("apiStatusPill");
  const text = document.getElementById("apiStatusText");
  pill.classList.toggle("offline", !online);
  text.textContent = label || (online ? "CINE API • LIVE" : "OFFLINE FALLBACK");
}

// Toast
let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

// Navbar Scroll
window.addEventListener("scroll", () => {
  document.getElementById("navbar").classList.toggle("scrolled", window.scrollY > 36);
});

// Skeleton Loading Cards
function showCatalogSkeletons(count = 10) {
  const grid = document.getElementById("movieGrid");
  grid.innerHTML = Array.from({ length: count })
    .map(
      () => `
      <div class="skeleton-card">
        <div class="skeleton-poster"></div>
        <div class="skeleton-lines">
          <div class="skeleton-line" style="width:76%"></div>
          <div class="skeleton-line" style="width:48%"></div>
        </div>
      </div>`
    )
    .join("");
}

// Hero Showcase
function renderHero() {
  const featured = state.heroMovies.length ? state.heroMovies : BM_ORIGINALS.map(normalizeLocalItem);
  const movie = featured[state.heroIndex % featured.length];
  if (!movie) return;

  document.getElementById("heroBackdrop").style.backgroundImage = `url('${movie.backdrop}')`;
  document.getElementById("heroTag").textContent = movie.rank
    ? `TOP #${movie.rank} TODAY • CINE API`
    : movie.badge || "FEATURED ON B&M FLIX";
  document.getElementById("heroTitle").textContent = movie.title;
  document.getElementById("heroDesc").textContent = movie.synopsis;
  document.getElementById("heroMeta").innerHTML = `
    <span class="meta-rating">★ ${Number(movie.rating || 0).toFixed(1)}</span>
    ${movie.year ? `<span>${movie.year}</span>` : ""}
    <span>${escapeHTML(movie.duration)}</span>
    <span class="meta-chip">${escapeHTML(movie.type === "tv" ? "TV SERIES" : "MOVIE")}</span>
    <span class="meta-chip">${escapeHTML(movie.genre)}</span>
  `;

  const inList = isInWatchlist(movie.key);
  const heroListBtn = document.getElementById("heroListBtn");
  heroListBtn.textContent = inList ? "✓ In My List" : "+ My List";
  heroListBtn.classList.toggle("saved", inList);

  heroListBtn.onclick = () => toggleWatchlist(movie.key);
  document.getElementById("heroWatchBtn").onclick = () => openDetails(movie.key, true);
  document.getElementById("heroBookBtn").onclick = () => openBooking(movie.key);
  document.getElementById("heroInfoBtn").onclick = () => openDetails(movie.key, false);

  const switcher = document.getElementById("heroSwitcher");
  switcher.innerHTML = featured
    .slice(0, 6)
    .map(
      (m, idx) =>
        `<button class="hero-dot ${idx === state.heroIndex % Math.min(6, featured.length) ? "active" : ""}" aria-label="Show ${escapeHTML(m.title)}" data-hero-idx="${idx}"></button>`
    )
    .join("");

  switcher.querySelectorAll("[data-hero-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.heroIndex = Number(btn.dataset.heroIdx);
      renderHero();
    });
  });
}

setInterval(() => {
  if (!document.querySelector(".modal-backdrop.open") && state.heroMovies.length > 1) {
    state.heroIndex = (state.heroIndex + 1) % Math.min(6, state.heroMovies.length);
    renderHero();
  }
}, 9000);

// Official Streaming Provider Filter Strip
const PREFERRED_PROVIDER_IDS = [8, 9, 337, 350, 15, 1899, 531, 386, 283, 73, 300, 207, 11];

function renderProviderBar() {
  const bar = document.getElementById("providerBar");
  if (!bar) return;

  const byId = new Map(state.providersList.map((p) => [Number(p.id), p]));
  const featured = PREFERRED_PROVIDER_IDS.map((id) => byId.get(id)).filter(Boolean);
  const extras = state.providersList.filter((p) => !PREFERRED_PROVIDER_IDS.includes(Number(p.id))).slice(0, Math.max(0, 12 - featured.length));
  const list = [...featured, ...extras];

  if (!list.length) {
    bar.style.display = "none";
    return;
  }

  bar.style.display = "flex";
  bar.innerHTML = [
    `<button class="provider-chip ${state.selectedProviderId === "all" ? "active" : ""}" data-provider-id="all">🌐 All Platforms</button>`,
    ...list.map(
      (p) => `
      <button class="provider-chip ${String(state.selectedProviderId) === String(p.id) ? "active" : ""}" data-provider-id="${p.id}">
        ${p.logo ? `<img src="${escapeHTML(p.logo)}" alt="${escapeHTML(p.name)}" loading="lazy" />` : ""}
        <span>${escapeHTML(p.name)}</span>
      </button>`
    ),
  ].join("");

  bar.querySelectorAll("[data-provider-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedProviderId = btn.dataset.providerId;
      state.searchQuery = "";
      document.getElementById("searchInput").value = "";
      if (state.mode === "originals" || state.mode === "top10") {
        state.mode = "popular";
        document.querySelectorAll(".cat-tab").forEach((b) => b.classList.toggle("active", b.dataset.mode === "popular"));
      }
      renderProviderBar();
      loadCatalog(1, false);
    });
  });
}

// Genre Pills
function renderGenrePills() {
  const container = document.getElementById("genrePills");
  const baseGenres = state.genresList.length
    ? state.genresList.slice(0, 12)
    : [
        { id: "Sci-Fi", name: "Sci-Fi" },
        { id: "Action", name: "Action" },
        { id: "Fantasy", name: "Fantasy" },
        { id: "Drama", name: "Drama" },
        { id: "Crime", name: "Crime" },
      ];

  const pills = [{ id: "all", name: "All Genres" }, ...baseGenres];
  container.innerHTML = pills
    .map(
      (g) =>
        `<button class="genre-pill ${String(state.selectedGenreId) === String(g.id) ? "active" : ""}" data-genre-id="${g.id}">${escapeHTML(g.name)}</button>`
    )
    .join("");

  container.querySelectorAll("[data-genre-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedGenreId = btn.dataset.genreId;
      state.searchQuery = "";
      document.getElementById("searchInput").value = "";
      renderGenrePills();
      loadCatalog(1, false);
    });
  });
}

// Movie Card Template
function createMovieCard(movie, showProgress = false) {
  const inList = isInWatchlist(movie.key);
  const progEntry = state.progress[movie.key];
  const progressPct = typeof progEntry === "object" ? progEntry.pct : progEntry || 0;

  return `
    <article class="movie-card">
      <div class="poster-wrap" data-action="details" data-key="${escapeHTML(movie.key)}">
        <img src="${escapeHTML(movie.poster)}" alt="${escapeHTML(movie.title)} poster" loading="lazy" onerror="this.src='${FALLBACK_POSTER}'" />
        <span class="poster-badge">${escapeHTML(movie.badge || movie.genre)}</span>
        <span class="poster-rating">★ ${Number(movie.rating || 0).toFixed(1)}</span>
        ${movie.rank ? `<span class="rank-ribbon">#${movie.rank}</span>` : ""}
        <div class="poster-overlay">
          <button class="icon-btn play" data-action="watch" data-key="${escapeHTML(movie.key)}" title="Where to Watch Officially" aria-label="Where to watch ${escapeHTML(movie.title)}">📺</button>
          <div style="display:flex; gap:8px;">
            <button class="icon-btn" data-action="book" data-key="${escapeHTML(movie.key)}" title="Book Premiere Seats" aria-label="Book seats for ${escapeHTML(movie.title)}">🎟</button>
            <button class="icon-btn ${inList ? "saved" : ""}" data-action="watchlist" data-key="${escapeHTML(movie.key)}" title="${inList ? "Remove from My List" : "Add to My List"}" aria-label="Toggle My List">${inList ? "✓" : "+"}</button>
          </div>
        </div>
        ${
          showProgress && progressPct > 0
            ? `<div class="progress-track"><div class="progress-fill" style="width:${Math.min(100, progressPct)}%"></div></div>`
            : ""
        }
      </div>
      <div class="card-body">
        <h3 class="card-title" data-action="details" data-key="${escapeHTML(movie.key)}">${escapeHTML(movie.title)}</h3>
        <div class="card-meta">
          <span>${movie.year || "2026"} • ${escapeHTML(movie.type === "tv" ? "TV" : movie.duration)}</span>
          <span class="card-genre">${escapeHTML(movie.genre)}</span>
        </div>
      </div>
    </article>
  `;
}

// Render Current Catalog Grid
function renderCatalog() {
  renderHomeRows();
  let list = [...state.catalog];

  if (state.sortBy === "rating") list.sort((a, b) => (b.rating || 0) - (a.rating || 0));
  else if (state.sortBy === "newest") list.sort((a, b) => (b.year || 0) - (a.year || 0));
  else if (state.sortBy === "title") list.sort((a, b) => a.title.localeCompare(b.title));

  const modeLabels = {
    trending: "Trending Worldwide",
    top10: "Top 10 Today on CINE API",
    popular: "Popular Movies",
    top_rated: "Top Rated Movies",
    now_playing: "Now Playing in Theaters",
    series: "Popular TV Series",
    originals: "B&M Flix Originals & Custom Library",
    lists: state.activeList ? state.activeList.title : "Curated Collections",
    plugins: state.activePlugin ? state.activePlugin.name : "Installed Plugins",
  };

  let heading = modeLabels[state.mode] || "Catalog";
  if (state.searchQuery.trim()) {
    heading = `Search Results for "${state.searchQuery.trim()}"`;
  } else if (state.selectedProviderId !== "all" && state.mode !== "originals") {
    const prov = state.providersList.find((p) => String(p.id) === String(state.selectedProviderId));
    const pName = prov ? prov.name : "Streaming Platform";
    const gSuffix =
      state.selectedGenreId !== "all"
        ? ` • ${state.genresMap.get(Number(state.selectedGenreId)) || state.selectedGenreId}`
        : "";
    heading = `Streaming on ${pName}${gSuffix}`;
  } else if (state.selectedGenreId !== "all" && state.mode !== "originals") {
    const gName = state.genresMap.get(Number(state.selectedGenreId)) || state.selectedGenreId;
    heading = `${gName} ${state.mode === "series" ? "Series" : "Movies"}`;
  }

  document.getElementById("catalogHeading").textContent = heading;
  document.getElementById("catalogCount").textContent = `${list.length} ${list.length === 1 ? "title" : "titles"} loaded`;

  const grid = document.getElementById("movieGrid");
  renderListHeader();
  if (state.mode === "lists" && !state.activeList && !state.searchQuery.trim()) {
    document.getElementById("catalogCount").textContent = `${state.collections.length} collections`;
    grid.innerHTML = `<div class="collection-grid">${state.collections
      .map(
        (c) => `
        <button class="collection-card" data-list-id="${escapeHTML(c.id)}">
          <h3>${escapeHTML(c.title)}</h3>
          <p>${escapeHTML(c.description || "")}</p>
          <div class="collection-tags">${(c.tags || []).map((t) => `<span class="collection-tag">${escapeHTML(t)}</span>`).join("")}</div>
        </button>`
      )
      .join("")}</div>`;
    grid.querySelectorAll("[data-list-id]").forEach((btn) => {
      btn.addEventListener("click", () => openCollection(btn.dataset.listId));
    });
    document.getElementById("loadMoreWrap").style.display = "none";
    return;
  }
  if (state.mode === "plugins" && !state.activePlugin && !state.searchQuery.trim()) {
    const total = state.plugins.length + state.sources.length;
    document.getElementById("catalogCount").textContent = `${total} source${total === 1 ? "" : "s"} connected`;
    const pluginCards = state.plugins.map(
      (p) => `
        <button class="collection-card" data-plugin-id="${escapeHTML(p.id)}" data-source-kind="plugin">
          <h3>🧩 ${escapeHTML(p.name)}</h3>
          <p>${escapeHTML(p.description || "Custom B&M Flix plugin source.")}</p>
          <div class="collection-tags">
            <span class="collection-tag">v${escapeHTML(p.version)}</span>
            <span class="collection-tag">plugins/${escapeHTML(p.file)}</span>
          </div>
        </button>`
    );
    const sourceCards = state.sources.map(
      (s) => `
        <button class="collection-card" data-plugin-id="${escapeHTML(s.id)}" data-source-kind="api">
          <h3>🔌 ${escapeHTML(s.name)}</h3>
          <p>${escapeHTML(s.description || s.url)}</p>
          <div class="collection-tags">
            <span class="collection-tag">LIVE API SOURCE</span>
            <span class="collection-tag">ADMIN</span>
          </div>
        </button>`
    );
    grid.innerHTML = `<div class="collection-grid">${
      total
        ? [...sourceCards, ...pluginCards].join("")
        : `<div class="empty-state" style="grid-column:1 / -1;">No plugins or API sources yet. Add them in <a href="/admin" style="color:#ff6b74; text-decoration:underline;">/admin</a> or drop a <code>.js</code> file into <code>plugins/</code>.</div>`
    }</div>`;
    grid.querySelectorAll("[data-plugin-id]").forEach((btn) => {
      btn.addEventListener("click", () => openPlugin(btn.dataset.pluginId, btn.dataset.sourceKind));
    });
    document.getElementById("loadMoreWrap").style.display = "none";
    return;
  }
  if (!list.length) {
    grid.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;">No titles found here. Try another category, search term, or click <strong>+ Add Movie</strong>.</div>`;
  } else {
    grid.innerHTML = list.map((m) => createMovieCard(m)).join("");
  }

  const loadMoreWrap = document.getElementById("loadMoreWrap");
  const canLoadMore =
    state.apiOnline &&
    state.mode !== "top10" &&
    state.mode !== "originals" &&
    state.mode !== "plugins" &&
    state.page < state.totalPages;
  loadMoreWrap.style.display = canLoadMore ? "flex" : "none";
}

// Load Catalog from CINE API (or Local Originals)
async function loadCatalog(page = 1, append = false) {
  state.page = page;

  // Plugins & Connected API Sources Mode (/backend/plugins + /backend/sources)
  if (state.mode === "plugins") {
    if (!append) showCatalogSkeletons(6);
    if (!state.activePlugin) {
      const [plugRes, srcRes] = await Promise.all([
        backendRequest("/backend/plugins"),
        backendRequest("/backend/sources"),
      ]);
      state.plugins = (plugRes && plugRes.plugins) || [];
      state.sources = (srcRes && srcRes.sources) || [];
      state.catalog = [];
      state.totalPages = 1;
      renderCatalog();
      return;
    }
    const q = state.searchQuery.trim();
    const isExternalSource = state.activePlugin.kind === "api";
    const endpoint = isExternalSource
      ? `/backend/sources/${encodeURIComponent(state.activePlugin.id)}/items`
      : `/backend/plugins/${encodeURIComponent(state.activePlugin.id)}/items${q ? `?q=${encodeURIComponent(q)}` : ""}`;
    const res = await backendRequest(endpoint);
    const items = (res && res.items) || [];
    state.catalog = items.map((it) =>
      normalizeLocalItem({
        ...it,
        key: `plugin:${state.activePlugin.id}:${it.id}`,
        badge: it.badge || state.activePlugin.name.toUpperCase(),
      })
    );
    state.totalPages = 1;
    renderCatalog();
    return;
  }

  // Local Originals Mode
  if (state.mode === "originals") {
    const locals = [...state.customMovies, ...BM_ORIGINALS].map(normalizeLocalItem);
    const filtered =
      state.selectedGenreId === "all"
        ? locals
        : locals.filter((m) => {
            const gName = state.genresMap.get(Number(state.selectedGenreId)) || String(state.selectedGenreId);
            return m.genre.toLowerCase().includes(gName.toLowerCase().slice(0, 4));
          });
    state.catalog = filtered;
    state.totalPages = 1;
    renderCatalog();
    return;
  }

  if (!append) showCatalogSkeletons();
  const loadBtn = document.getElementById("loadMoreBtn");
  if (append && loadBtn) {
    loadBtn.disabled = true;
    loadBtn.textContent = "Loading…";
  }

  try {
    let endpoint = "";
    const q = state.searchQuery.trim();

    if (q) {
      endpoint = `/api/search?q=${encodeURIComponent(q)}&page=${page}`;
    } else if (state.mode === "lists" && state.activeList) {
      const limit = 40;
      endpoint = `/api/lists/${encodeURIComponent(state.activeList.id)}?limit=${limit}&offset=${(page - 1) * limit}`;
    } else if (state.mode === "lists") {
      const lr = await apiFetch("/api/lists");
      state.collections = lr.collections || [];
      state.catalog = [];
      renderCatalog();
      return;
    } else if (state.selectedProviderId !== "all" || (state.selectedGenreId !== "all" && !isNaN(Number(state.selectedGenreId)))) {
      const discoverType = state.mode === "series" ? "tv" : "movie";
      const params = new URLSearchParams({ type: discoverType, page: String(page) });
      if (state.selectedProviderId !== "all") params.set("provider", String(state.selectedProviderId));
      if (state.selectedGenreId !== "all" && !isNaN(Number(state.selectedGenreId))) params.set("genre", String(state.selectedGenreId));
      endpoint = `/api/discover?${params.toString()}`;
    } else if (state.mode === "top10") {
      endpoint = `/api/top10?type=all`;
    } else if (state.mode === "trending") {
      endpoint = `/api/trending?type=all&window=day&page=${page}`;
    } else if (state.mode === "series") {
      endpoint = `/api/series?kind=popular&page=${page}`;
    } else {
      // popular | top_rated | now_playing
      endpoint = `/api/movies?kind=${state.mode}&page=${page}`;
    }

    const res = await apiFetch(endpoint);
    const isListPage = !q && state.mode === "lists" && state.activeList;
    const rawItems = q
      ? res.moviesTv || res.results || []
      : isListPage
      ? (res.items || []).map((it) => ({ ...it, needsResolve: true }))
      : state.mode === "top10"
      ? res.items || []
      : res.results || [];

    const normalized = rawItems.map(normalizeApiItem);
    if (isListPage) {
      const total = (res.pagination && res.pagination.total) || (res.collection && res.collection.total) || normalized.length;
      state.totalPages = Math.max(1, Math.ceil(total / 40));
      if (res.collection) state.activeList = { ...state.activeList, ...res.collection };
    } else {
      state.totalPages = res.totalPages || 1;
    }

    if (append) {
      const seen = new Set(state.catalog.map((m) => m.key));
      state.catalog = [...state.catalog, ...normalized.filter((m) => !seen.has(m.key))];
    } else {
      state.catalog = normalized;
    }

    // Include matching custom local movies during search
    if (q && page === 1) {
      const localMatches = [...state.customMovies, ...BM_ORIGINALS]
        .map(normalizeLocalItem)
        .filter((m) => m.title.toLowerCase().includes(q.toLowerCase()));
      state.catalog = [...localMatches, ...state.catalog];
    }

    renderCatalog();
  } catch (err) {
    console.warn("CINE API load error:", err);
    setApiStatus(false, "OFFLINE FALLBACK");
    if (!append) {
      state.catalog = [...state.customMovies, ...BM_ORIGINALS].map(normalizeLocalItem);
      state.totalPages = 1;
      renderCatalog();
      showToast("CINE API unreachable — showing B&M Originals offline.");
    } else {
      showToast("Could not load next page right now.");
    }
  } finally {
    if (loadBtn) {
      loadBtn.disabled = false;
      loadBtn.textContent = "Load More Titles";
    }
  }
}

// Watchlist (stores snapshots so API titles survive refresh)
function isInWatchlist(key) {
  return state.watchlist.some((item) => item.key === key);
}

function renderWatchlist() {
  state.watchlist.forEach(registerItem);
  document.getElementById("watchlistCount").textContent = state.watchlist.length;
  const grid = document.getElementById("watchlistGrid");

  if (!state.watchlist.length) {
    grid.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;">Your watchlist is empty. Click <strong>+</strong> on any live movie or TV show to save it for movie night.</div>`;
    return;
  }
  grid.innerHTML = state.watchlist.map((m) => createMovieCard(m)).join("");
}

function toggleWatchlist(movieKey) {
  const movie = getItemByKey(movieKey);
  if (!movie) return;

  const idx = state.watchlist.findIndex((m) => m.key === movieKey);
  if (idx >= 0) {
    state.watchlist.splice(idx, 1);
    showToast(`Removed "${movie.title}" from My List`);
  } else {
    state.watchlist.unshift({
      key: movie.key,
      id: movie.id,
      source: movie.source,
      type: movie.type,
      title: movie.title,
      tagline: movie.tagline || "",
      genre: movie.genre,
      genres: movie.genres,
      year: movie.year,
      duration: movie.duration,
      rating: movie.rating,
      maturity: movie.maturity,
      badge: movie.badge,
      poster: movie.poster,
      backdrop: movie.backdrop,
      synopsis: movie.synopsis,
      captions: movie.captions,
    });
    showToast(`Added "${movie.title}" to My List`);
  }
  saveJSON(STORAGE_KEYS.watchlist, state.watchlist);
  backendRequest("/backend/watchlist", "PUT", { watchlist: state.watchlist });
  renderHero();
  renderCatalog();
  renderWatchlist();
  if (state.activeMovieKey === movieKey) updateDetailListButton(movieKey);
}

// Continue Watching
function renderContinueWatching() {
  const section = document.getElementById("continue-section");
  const grid = document.getElementById("continueGrid");
  const entries = Object.entries(state.progress)
    .map(([key, val]) => {
      const pct = typeof val === "object" ? val.pct : val;
      const snapshot = typeof val === "object" && val.movie ? val.movie : getItemByKey(key);
      if (snapshot) registerItem(snapshot);
      return { pct, movie: snapshot };
    })
    .filter((x) => x.movie && x.pct > 2 && x.pct < 98);

  if (!entries.length) {
    section.style.display = "none";
    return;
  }
  section.style.display = "block";
  grid.innerHTML = entries.map((x) => createMovieCard(x.movie, true)).join("");
}

// Global Click Delegation
document.addEventListener("click", (e) => {
  const target = e.target.closest("[data-action]");
  if (!target) return;
  const { action, key } = target.dataset;
  if (action === "person") {
    e.stopPropagation();
    openPerson(target.dataset.personId);
    return;
  }
  if (!key) return;

  if (action === "watch") {
    e.stopPropagation();
    openDetails(key, true);
  } else if (action === "play") {
    e.stopPropagation();
    openPlayer(key);
  } else if (action === "watchlist") {
    e.stopPropagation();
    toggleWatchlist(key);
  } else if (action === "book") {
    e.stopPropagation();
    openBooking(key);
  } else if (action === "details") {
    if (target.closest("#personModal")) closeModal("personModal");
    openDetails(key);
  }
});

// Category Tabs & Nav Links
function switchMode(newMode) {
  state.mode = newMode;
  state.activeList = null;
  state.activePlugin = null;
  state.selectedGenreId = "all";
  state.selectedProviderId = "all";
  state.searchQuery = "";
  document.getElementById("searchInput").value = "";

  document.querySelectorAll(".cat-tab").forEach((b) => b.classList.toggle("active", b.dataset.mode === newMode));
  document.querySelectorAll("[data-nav-mode]").forEach((a) => a.classList.toggle("active", a.dataset.navMode === newMode));
  renderProviderBar();
  renderGenrePills();
  renderHomeRows();
  loadCatalog(1, false);
}

document.querySelectorAll(".cat-tab").forEach((btn) => {
  btn.addEventListener("click", () => switchMode(btn.dataset.mode));
});

document.querySelectorAll("[data-nav-mode]").forEach((link) => {
  link.addEventListener("click", () => switchMode(link.dataset.navMode));
});

document.getElementById("loadMoreBtn").addEventListener("click", () => {
  loadCatalog(state.page + 1, true);
});

// Modal Helpers
function openModal(id) {
  document.getElementById(id).classList.add("open");
  document.body.style.overflow = "hidden";
}

function closeModal(id) {
  document.getElementById(id).classList.remove("open");
  if (id === "playerModal") {
    stopPlayerTimer();
    clearYouTubeFrame();
  }
  if (id === "localVideoModal") {
    const v = document.getElementById("localVideoEl");
    if (v) {
      v.pause();
      v.removeAttribute("src");
      v.load();
    }
  }
  if (!document.querySelector(".modal-backdrop.open")) {
    document.body.style.overflow = "";
  }
}

function openLocalVideo(movie) {
  if (!movie || !movie.videoUrl) return;
  const v = document.getElementById("localVideoEl");
  document.getElementById("localVideoTitle").textContent = movie.title;
  v.src = movie.videoUrl;
  openModal("localVideoModal");
  v.play().catch(() => {});
}

document.querySelectorAll("[data-close-modal]").forEach((btn) => {
  btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
});

document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) closeModal(backdrop.id);
  });
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    document.querySelectorAll(".modal-backdrop.open").forEach((m) => closeModal(m.id));
  }
});

// Live Detail Fetch & Hydration
async function fetchFullDetails(movie) {
  if (!movie) return movie;
  if (movie.needsResolve) movie = await resolveListItem(movie);
  if (!movie || movie.source !== "api") return movie;
  if (state.detailCache.has(movie.key)) return state.detailCache.get(movie.key);

  const path = movie.type === "tv" ? `/api/tv/${movie.id}` : `/api/movie/${movie.id}`;
  const raw = await apiFetch(path, 35000);
  const hydrated = normalizeApiItem({ ...raw, type: movie.type, rank: movie.rank });
  state.detailCache.set(movie.key, hydrated);
  return hydrated;
}

function getProviderDirectUrl(providerName, movieTitle, fallbackLink) {
  const q = encodeURIComponent(movieTitle || "");
  const name = String(providerName || "").toLowerCase();
  if (name.includes("netflix")) return `https://www.netflix.com/search?q=${q}`;
  if (name.includes("prime") || name.includes("amazon")) return `https://www.primevideo.com/search?phrase=${q}`;
  if (name.includes("disney")) return `https://www.disneyplus.com/search?q=${q}`;
  if (name.includes("apple")) return `https://tv.apple.com/search?term=${q}`;
  if (name.includes("hbo") || name.includes("max")) return `https://play.max.com/search?q=${q}`;
  if (name.includes("hulu")) return `https://www.hulu.com/search?q=${q}`;
  if (name.includes("paramount")) return `https://www.paramountplus.com/search/?q=${q}`;
  if (name.includes("tubi")) return `https://tubitv.com/search/${q}`;
  if (name.includes("pluto")) return `https://pluto.tv/search/details/${q}`;
  if (name.includes("crunchyroll")) return `https://www.crunchyroll.com/search?q=${q}`;
  if (name.includes("youtube")) return `https://www.youtube.com/results?search_query=${q}+full+movie`;
  if (name.includes("google play")) return `https://play.google.com/store/search?q=${q}&c=movies`;
  return fallbackLink || `https://www.justwatch.com/us/search?q=${q}`;
}

function renderWatchProviders(movie) {
  const box = document.getElementById("watchProvidersContent");
  const primaryLink = document.getElementById("modalOfficialWatchLink");
  const downloadLink = document.getElementById("modalDownloadLink");
  const regionSelect = document.getElementById("regionSelect");
  if (!box || !primaryLink) return;

  if (regionSelect) regionSelect.value = state.region;

  // Local download link: only local / user-added / CC titles with their
  // own file. Catalog titles get quality downloads in the player itself.
  if (downloadLink) {
    if (movie.source === "local" && movie.videoUrl) {
      downloadLink.href = movie.videoUrl;
      downloadLink.setAttribute("download", "");
      downloadLink.style.display = "";
    } else {
      downloadLink.removeAttribute("href");
      downloadLink.style.display = "none";
    }
  }

  if (movie.source === "local") {
    if (movie.videoUrl) {
      primaryLink.href = "#";
      primaryLink.removeAttribute("target");
      primaryLink.textContent = "▶ Play Full Video";
      primaryLink.onclick = (e) => {
        e.preventDefault();
        closeModal("detailModal");
        openLocalVideo(movie);
      };
      box.innerHTML = `<div style="font-size:0.86rem; color:#7bf1a8;">Ready to stream from your B&M Flix backend: <code>${escapeHTML(movie.videoUrl)}</code></div>`;
    } else {
      primaryLink.href = "#mylist-section";
      primaryLink.removeAttribute("target");
      primaryLink.onclick = null;
      primaryLink.textContent = "✨ B&M Original Showcase";
      box.innerHTML = `<div style="font-size:0.86rem; color:var(--text-secondary);">Local showcase title. Drop an <code>.mp4</code> into your <code>videos/</code> folder and add it via <strong>+ Add Movie</strong> to stream it here.</div>`;
    }
    return;
  }
  primaryLink.onclick = null;

  if (movie.needsResolve) {
    primaryLink.href = `https://www.justwatch.com/us/search?q=${encodeURIComponent(movie.title)}`;
    primaryLink.target = "_blank";
    primaryLink.textContent = "📺 Open Watch Options ↗";
    box.innerHTML = `<div style="font-size:0.85rem; color:var(--text-secondary);">Matching this collection title and loading streaming platforms…</div>`;
    return;
  }

  const tmdbWatchUrl = `https://www.themoviedb.org/${movie.type}/${movie.id}/watch?locale=${state.region}`;
  primaryLink.href = tmdbWatchUrl;
  primaryLink.target = "_blank";
  primaryLink.textContent = "📺 Open Watch Options ↗";

  if (!movie.providers) {
    box.innerHTML = `
      <div style="font-size:0.85rem; color:var(--text-secondary);">Loading regional streaming platforms from CINE API…</div>
      <div class="watch-fallback-actions">
        <a class="watch-provider-link" href="${tmdbWatchUrl}" target="_blank" rel="noopener noreferrer">🌐 Check TMDB / JustWatch (${state.region}) ↗</a>
        <a class="watch-provider-link" href="https://www.justwatch.com/us/search?q=${encodeURIComponent(movie.title)}" target="_blank" rel="noopener noreferrer">🔎 Search on JustWatch ↗</a>
      </div>`;
    return;
  }

  const regionData = movie.providers[state.region];
  const watchPageUrl = (regionData && regionData.link) || tmdbWatchUrl;
  primaryLink.href = watchPageUrl;

  if (!regionData) {
    const availRegions = Object.keys(movie.providers || {}).slice(0, 8);
    const hasUS = availRegions.includes("US");
    box.innerHTML = `
      <div style="font-size:0.85rem; color:var(--text-secondary); margin-bottom:10px;">
        No streaming listings found in <strong>${state.region}</strong> yet (may still be in theaters or regional licensing pending).
      </div>
      ${
        availRegions.length
          ? `<div style="font-size:0.78rem; color:var(--text-muted); margin-bottom:8px;">Available in other regions — switch to view:</div>
             <div class="watch-provider-list" style="margin-bottom:12px;">
               ${(hasUS ? ["US", ...availRegions.filter((r) => r !== "US")] : availRegions)
                 .slice(0, 6)
                 .map((r) => `<button type="button" class="genre-pill" data-switch-region="${r}">${r}</button>`)
                 .join("")}
             </div>`
          : ""
      }
      <div class="watch-fallback-actions">
        <a class="watch-provider-link" href="${tmdbWatchUrl}" target="_blank" rel="noopener noreferrer">🌐 View Official Watch Page ↗</a>
        ${movie.homepage ? `<a class="watch-provider-link" href="${escapeHTML(movie.homepage)}" target="_blank" rel="noopener noreferrer">🎬 Official Website ↗</a>` : ""}
      </div>`;

    box.querySelectorAll("[data-switch-region]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.region = btn.dataset.switchRegion;
        localStorage.setItem("bmflix_region_v1", state.region);
        renderWatchProviders(movie);
      });
    });
    return;
  }

  const tiers = [
    { key: "free", label: "Free to Stream", extraClass: "free-badge" },
    { key: "ads", label: "Free with Ads", extraClass: "free-badge" },
    { key: "flatrate", label: "Stream with Subscription", extraClass: "" },
    { key: "rent", label: "Rent", extraClass: "" },
    { key: "buy", label: "Buy Digital", extraClass: "" },
  ];

  const blocks = tiers
    .map((tier) => {
      const items = regionData[tier.key];
      if (!Array.isArray(items) || !items.length) return "";
      const seen = new Set();
      const unique = items.filter((p) => {
        if (seen.has(p.provider_id)) return false;
        seen.add(p.provider_id);
        return true;
      });
      return `
        <div class="watch-tier">
          <div class="watch-tier-label">${tier.label}</div>
          <div class="watch-provider-list">
            ${unique
              .map((p) => {
                const logo = p.logo_path ? `https://image.tmdb.org/t/p/w92${p.logo_path}` : "";
                const href = getProviderDirectUrl(p.provider_name, movie.title, watchPageUrl);
                return `
                  <a class="watch-provider-link ${tier.extraClass}" href="${escapeHTML(href)}" target="_blank" rel="noopener noreferrer" title="Find ${escapeHTML(movie.title)} on ${escapeHTML(p.provider_name)}">
                    ${logo ? `<img src="${escapeHTML(logo)}" alt="${escapeHTML(p.provider_name)}" loading="lazy" />` : ""}
                    <span>${escapeHTML(p.provider_name)} ↗</span>
                  </a>`;
              })
              .join("")}
          </div>
        </div>`;
    })
    .filter(Boolean);

  box.innerHTML =
    blocks.join("") ||
    `<div style="font-size:0.85rem; color:var(--text-secondary);">Currently theatrical or no digital listings in ${state.region}. <a href="${watchPageUrl}" target="_blank" rel="noopener noreferrer" style="color:#ff6b74; text-decoration:underline;">Check official watch page ↗</a></div>`;
}

function updateDetailListButton(movieKey) {
  const inList = isInWatchlist(movieKey);
  const btn = document.getElementById("modalListBtn");
  btn.textContent = inList ? "✓ In My List" : "+ My List";
  btn.classList.toggle("saved", inList);
}

function renderStarPicker() {
  const picker = document.getElementById("starPicker");
  picker.innerHTML = [1, 2, 3, 4, 5]
    .map(
      (n) =>
        `<button type="button" class="star-btn ${n <= state.selectedStar ? "active" : ""}" data-star="${n}" aria-label="Rate ${n} stars">★</button>`
    )
    .join("");
  picker.querySelectorAll("[data-star]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedStar = Number(btn.dataset.star);
      renderStarPicker();
    });
  });
}

function renderReviews(movieKey) {
  const list = state.reviews[movieKey] || [];
  const el = document.getElementById("reviewList");
  if (!list.length) {
    el.innerHTML = `<div style="font-size:0.84rem; color:var(--text-muted);">No reviews yet. Be the first to rate this title!</div>`;
    return;
  }
  el.innerHTML = list
    .map(
      (r) => `
      <div class="review-item">
        <div class="review-item-head">
          <span>${"★".repeat(r.rating)}${"☆".repeat(5 - r.rating)}</span>
          <span>${escapeHTML(r.date)}</span>
        </div>
        <p>${escapeHTML(r.text)}</p>
      </div>`
    )
    .join("");
}

function renderModalDetailsContent(movie) {
  document.getElementById("modalHero").style.backgroundImage = `url('${movie.backdrop}')`;
  document.getElementById("modalBadge").textContent = movie.badge || "B&M FLIX";
  document.getElementById("modalTitle").textContent = movie.title;
  document.getElementById("modalSynopsis").textContent = movie.synopsis;
  document.getElementById("modalMeta").innerHTML = `
    <span class="meta-rating">★ ${Number(movie.rating || 0).toFixed(1)}</span>
    ${movie.year ? `<span>${movie.year}</span>` : ""}
    <span>${escapeHTML(movie.duration)}</span>
    <span class="meta-chip">${escapeHTML(movie.type === "tv" ? "TV SERIES" : "MOVIE")}</span>
    <span class="meta-chip">${escapeHTML((movie.genres || [movie.genre]).slice(0, 2).join(" • "))}</span>
  `;

  document.getElementById("modalSpecs").innerHTML = `
    <div><span>${movie.type === "tv" ? "Status" : "Director"}</span>${escapeHTML(
      movie.type === "tv"
        ? movie.status || (movie.seasons ? `${movie.seasons} Seasons • ${movie.episodes || ""} Episodes` : "Streaming")
        : movie.director || (movie.source === "api" ? "Loading…" : "B&M Studios")
    )}</div>
    <div><span>Starring</span>${escapeHTML(movie.cast || (movie.source === "api" ? "Loading cast…" : "Ensemble Cast"))}</div>
    <div><span>Release</span>${escapeHTML(movie.releaseDate || String(movie.year || "2026"))}</div>
    <div><span>Tagline</span>"${escapeHTML(movie.tagline || "Discover official streaming options on B&M Flix.")}"</div>
    ${movie.homepage ? `<div><span>Official Site</span><a href="${escapeHTML(movie.homepage)}" target="_blank" rel="noopener noreferrer" style="color:#ff6b74; text-decoration:underline;">Visit Homepage ↗</a></div>` : ""}
  `;

  renderWatchProviders(movie);

  // Render Cast Strip
  const castSection = document.getElementById("modalCastSection");
  const castStrip = document.getElementById("modalCastStrip");
  if (movie.castList && movie.castList.length) {
    castSection.style.display = "block";
    castStrip.innerHTML = movie.castList
      .slice(0, 10)
      .map(
        (c) => `
        <button type="button" class="cast-card" data-action="person" data-person-id="${escapeHTML(c.id)}" title="View ${escapeHTML(c.name)}">
          <img src="${escapeHTML(c.profile || FALLBACK_POSTER)}" alt="${escapeHTML(c.name)}" loading="lazy" onerror="this.src='${FALLBACK_POSTER}'" />
          <div class="cast-card-info">
            <div class="cast-name">${escapeHTML(c.name)}</div>
            <div class="cast-role">${escapeHTML(c.character || "")}</div>
          </div>
        </button>`
      )
      .join("");
  } else {
    castSection.style.display = "none";
  }

  // Render Similar / Recommendations
  const similarSection = document.getElementById("modalSimilarSection");
  const similarStrip = document.getElementById("modalSimilarStrip");
  if (movie.similar && movie.similar.length) {
    similarSection.style.display = "block";
    const normSimilar = movie.similar.slice(0, 6).map((s) => normalizeApiItem({ ...s, type: s.type || movie.type }));
    similarStrip.innerHTML = normSimilar
      .map(
        (s) => `
        <button class="similar-card" data-action="details" data-key="${escapeHTML(s.key)}">
          <img src="${escapeHTML(s.poster)}" alt="${escapeHTML(s.title)}" loading="lazy" onerror="this.src='${FALLBACK_POSTER}'" />
          <div class="similar-card-title">${escapeHTML(s.title)}</div>
        </button>`
      )
      .join("");
  } else {
    similarSection.style.display = "none";
  }

  renderSeasons(movie);
}

async function openDetails(movieKey, focusWatch = false) {
  const movie = getItemByKey(movieKey);
  if (!movie) return;
  state.activeMovieKey = movieKey;
  state.selectedStar = 5;

  renderModalDetailsContent(movie);
  updateDetailListButton(movieKey);

  document.getElementById("modalBookBtn").onclick = () => {
    closeModal("detailModal");
    openBooking(movieKey);
  };
  document.getElementById("modalListBtn").onclick = () => toggleWatchlist(movieKey);

  renderStarPicker();
  renderReviews(movieKey);
  openModal("detailModal");

  if (focusWatch) {
    const wb = document.getElementById("watchBox");
    if (wb) setTimeout(() => wb.scrollIntoView({ behavior: "smooth", block: "nearest" }), 120);
  }

  // Hydrate full live details + watch providers from CINE API in background
  const loadingNote = document.getElementById("detailLoadingNote");
  document.getElementById("insightBox").style.display = "none";
  if ((movie.source === "api" || movie.needsResolve) && !state.detailCache.has(movieKey)) {
    loadingNote.style.display = "block";
    loadingNote.textContent = "Fetching streaming platforms, cast, seasons & recommendations from CINE API…";
    try {
      const full = await fetchFullDetails(movie);
      if (state.activeMovieKey === movieKey && full) {
        state.detailCache.set(movieKey, full);
        renderModalDetailsContent(full);
        loadInsights(full, movieKey);
      }
    } catch {
      // Keep base preview + official watch links
    } finally {
      if (state.activeMovieKey === movieKey) loadingNote.style.display = "none";
    }
  } else {
    loadingNote.style.display = "none";
    const cached = state.detailCache.get(movieKey);
    if (cached) {
      renderModalDetailsContent(cached);
      loadInsights(cached, movieKey);
    }
  }
}

document.getElementById("regionSelect").addEventListener("change", (e) => {
  state.region = e.target.value;
  localStorage.setItem("bmflix_region_v1", state.region);
  const current = state.detailCache.get(state.activeMovieKey) || getItemByKey(state.activeMovieKey);
  if (current) renderWatchProviders(current);
});

document.getElementById("reviewForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = document.getElementById("reviewInput");
  const text = input.value.trim();
  if (!text || !state.activeMovieKey) return;

  if (!state.reviews[state.activeMovieKey]) state.reviews[state.activeMovieKey] = [];
  state.reviews[state.activeMovieKey].unshift({
    rating: state.selectedStar,
    text,
    date: "Just now",
  });
  saveJSON(STORAGE_KEYS.reviews, state.reviews);
  backendRequest("/backend/reviews", "POST", { movieKey: state.activeMovieKey, rating: state.selectedStar, text });
  input.value = "";
  renderReviews(state.activeMovieKey);
  showToast("Review posted!");
});

// Interactive Trailer Player (Real YouTube Trailer from CINE API + Cinema Preview Fallback)
function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function clearYouTubeFrame() {
  const wrap = document.getElementById("youtubeWrap");
  wrap.classList.remove("active");
  wrap.innerHTML = "";
}

function showYouTubeTrailer(ytKey) {
  stopPlayerTimer();
  const wrap = document.getElementById("youtubeWrap");
  wrap.innerHTML = `<iframe src="https://www.youtube.com/embed/${encodeURIComponent(ytKey)}?autoplay=1&rel=0" title="Official Trailer" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`;
  wrap.classList.add("active");
  state.player.useYouTube = true;
  document.getElementById("playerSourceBtn").textContent = "🎞 Switch to B&M Preview";
}

function showCinemaPreview() {
  clearYouTubeFrame();
  state.player.useYouTube = false;
  if (state.player.trailerKey) {
    document.getElementById("playerSourceBtn").textContent = "🎬 Play Official Trailer";
  }
  startPlayerTimer();
}

function updatePlayerUI() {
  const p = state.player;
  const movie = getItemByKey(p.movieKey);
  if (!movie) return;

  document.getElementById("playerScrubber").value = p.seconds;
  document.getElementById("playerTime").textContent = `${formatTime(p.seconds)} / ${formatTime(p.duration)}`;
  document.getElementById("playerToggleBtn").textContent = p.playing ? "⏸ Pause" : "▶ Play";
  document.getElementById("playerStage").classList.toggle("playing", p.playing);

  const captions = movie.captions || [movie.tagline || movie.title];
  const captionIdx = Math.min(captions.length - 1, Math.floor((p.seconds / p.duration) * captions.length));
  const captionEl = document.getElementById("playerCaption");
  captionEl.style.display = p.captionsOn ? "inline-block" : "none";
  captionEl.textContent = captions[captionIdx];

  const pct = Math.round((p.seconds / p.duration) * 100);
  state.progress[movie.key] = {
    pct,
    movie: {
      key: movie.key,
      id: movie.id,
      source: movie.source,
      type: movie.type,
      title: movie.title,
      genre: movie.genre,
      year: movie.year,
      duration: movie.duration,
      rating: movie.rating,
      badge: movie.badge,
      poster: movie.poster,
      backdrop: movie.backdrop,
      synopsis: movie.synopsis,
      captions: movie.captions,
    },
  };
  saveJSON(STORAGE_KEYS.progress, state.progress);
  renderContinueWatching();
}

function stopPlayerTimer() {
  clearInterval(state.player.timer);
  state.player.timer = null;
  state.player.playing = false;
  document.getElementById("playerStage").classList.remove("playing");
}

function startPlayerTimer() {
  stopPlayerTimer();
  state.player.playing = true;
  updatePlayerUI();
  state.player.timer = setInterval(() => {
    state.player.seconds += 1;
    if (state.player.seconds >= state.player.duration) {
      state.player.seconds = state.player.duration;
      stopPlayerTimer();
      showToast("Preview finished! Ready to book premiere seats?");
    }
    updatePlayerUI();
  }, 1000);
}

async function openPlayer(movieKey) {
  const movie = getItemByKey(movieKey);
  if (!movie) return;

  const savedEntry = state.progress[movieKey];
  const savedPct = typeof savedEntry === "object" ? savedEntry.pct : savedEntry || 0;

  state.player.movieKey = movieKey;
  state.player.seconds = savedPct > 2 && savedPct < 95 ? Math.round((savedPct / 100) * state.player.duration) : 0;
  state.player.trailerKey = null;
  state.player.trailerUrl = null;
  state.player.useYouTube = false;
  clearYouTubeFrame();

  document.getElementById("playerBg").style.backgroundImage = `url('${movie.backdrop}')`;
  document.getElementById("playerTitle").textContent = movie.title;
  document.getElementById("playerTagline").textContent = movie.tagline || movie.synopsis;
  document.getElementById("playerSourceBtn").style.display = "none";
  document.getElementById("playerYtLink").style.display = "none";

  openModal("playerModal");
  startPlayerTimer();

  // Check for real official YouTube trailer from CINE API
  if (movie.source === "api") {
    try {
      const full = await fetchFullDetails(movie);
      if (state.player.movieKey !== movieKey) return;
      const official =
        (full.trailers || []).find((t) => /trailer/i.test(t.type || t.name) && t.key) ||
        (full.trailers || []).find((t) => t.key);
      if (official && official.key) {
        state.player.trailerKey = official.key;
        state.player.trailerUrl = official.url || `https://www.youtube.com/watch?v=${official.key}`;
        const srcBtn = document.getElementById("playerSourceBtn");
        const ytLink = document.getElementById("playerYtLink");
        srcBtn.style.display = "inline-flex";
        ytLink.style.display = "inline-flex";
        ytLink.href = state.player.trailerUrl;
        showYouTubeTrailer(official.key);
      }
    } catch {
      // keep cinema preview seamlessly
    }
  }
}

document.getElementById("playerSourceBtn").addEventListener("click", () => {
  if (!state.player.trailerKey) return;
  if (state.player.useYouTube) showCinemaPreview();
  else showYouTubeTrailer(state.player.trailerKey);
});

document.getElementById("playerToggleBtn").addEventListener("click", () => {
  if (state.player.useYouTube) {
    showCinemaPreview();
    return;
  }
  if (state.player.playing) {
    stopPlayerTimer();
    updatePlayerUI();
  } else {
    if (state.player.seconds >= state.player.duration) state.player.seconds = 0;
    startPlayerTimer();
  }
});

document.getElementById("playerScrubber").addEventListener("input", (e) => {
  state.player.seconds = Number(e.target.value);
  updatePlayerUI();
});

document.getElementById("playerQualityBtn").addEventListener("click", (e) => {
  state.player.quality = state.player.quality === "4K HDR" ? "1080p HD" : "4K HDR";
  e.target.textContent = state.player.quality;
  document.getElementById("playerStatusBadge").textContent = `NOW PLAYING • ${state.player.quality} DOLBY ATMOS`;
});

document.getElementById("playerCaptionsBtn").addEventListener("click", (e) => {
  state.player.captionsOn = !state.player.captionsOn;
  e.target.textContent = `CC: ${state.player.captionsOn ? "ON" : "OFF"}`;
  updatePlayerUI();
});

// Cinema Premiere Seat Booking + E-Ticket
const SHOWTIMES = ["4:15 PM", "7:30 PM", "10:15 PM"];
const SEAT_ROWS = ["A", "B", "C", "D"];
const OCCUPIED_DEFAULT = ["A3", "A4", "B5", "C2", "C6", "D4"];

function openBooking(movieKey) {
  const movie = getItemByKey(movieKey);
  if (!movie) return;
  state.booking = { movieKey, showtime: "7:30 PM", selectedSeats: [] };
  document.getElementById("bookingMovieTitle").textContent = movie.title;
  document.getElementById("ticketOutput").innerHTML = "";
  renderBookingUI();
  openModal("bookingModal");
}

function renderBookingUI() {
  const { movieKey, showtime, selectedSeats } = state.booking;
  const bookingKey = `${movieKey}_${showtime}`;
  const alreadyBooked = [...OCCUPIED_DEFAULT, ...(state.bookings[bookingKey] || [])];

  const pills = document.getElementById("showtimePills");
  pills.innerHTML = SHOWTIMES.map(
    (t) => `<button class="genre-pill ${t === showtime ? "active" : ""}" data-showtime="${t}">${t}</button>`
  ).join("");

  pills.querySelectorAll("[data-showtime]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.booking.showtime = btn.dataset.showtime;
      state.booking.selectedSeats = [];
      document.getElementById("ticketOutput").innerHTML = "";
      renderBookingUI();
    });
  });

  const grid = document.getElementById("seatGrid");
  const buttons = [];
  for (const row of SEAT_ROWS) {
    for (let num = 1; num <= 8; num++) {
      const code = `${row}${num}`;
      const isVip = row === "D";
      const isOccupied = alreadyBooked.includes(code);
      const isSelected = selectedSeats.includes(code);
      buttons.push(
        `<button class="seat ${isVip ? "vip" : ""} ${isOccupied ? "occupied" : ""} ${isSelected ? "selected" : ""}" data-seat="${code}" ${isOccupied ? "disabled" : ""}>${code}</button>`
      );
    }
  }
  grid.innerHTML = buttons.join("");

  grid.querySelectorAll("[data-seat]:not(:disabled)").forEach((btn) => {
    btn.addEventListener("click", () => {
      const code = btn.dataset.seat;
      const idx = state.booking.selectedSeats.indexOf(code);
      if (idx >= 0) state.booking.selectedSeats.splice(idx, 1);
      else state.booking.selectedSeats.push(code);
      renderBookingUI();
    });
  });

  const total = selectedSeats.reduce((sum, code) => sum + (code.startsWith("D") ? 16 : 10), 0);
  document.getElementById("selectedSeatsLabel").textContent = selectedSeats.length ? selectedSeats.join(", ") : "None";
  document.getElementById("bookingTotal").textContent = `$${total}`;
  document.getElementById("confirmBookingBtn").disabled = selectedSeats.length === 0;
}

document.getElementById("confirmBookingBtn").addEventListener("click", () => {
  const { movieKey, showtime, selectedSeats } = state.booking;
  if (!selectedSeats.length) return;
  const movie = getItemByKey(movieKey);
  const bookingKey = `${movieKey}_${showtime}`;
  state.bookings[bookingKey] = [...(state.bookings[bookingKey] || []), ...selectedSeats];
  saveJSON(STORAGE_KEYS.bookings, state.bookings);
  backendRequest("/backend/bookings", "POST", { bookingKey, seats: selectedSeats });

  const code = `BM-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
  const seatsCopy = [...selectedSeats];
  state.booking.selectedSeats = [];
  renderBookingUI();

  document.getElementById("ticketOutput").innerHTML = `
    <div class="ticket-card">
      <div>
        <div style="font-size:0.78rem; color:var(--gold); font-weight:700; letter-spacing:0.1em;">E-TICKET CONFIRMED</div>
        <div style="font-size:1.05rem; font-weight:800;">${escapeHTML(movie.title)}</div>
        <div style="font-size:0.84rem; color:var(--text-secondary);">Showtime: ${showtime} • Seats: ${seatsCopy.join(", ")}</div>
      </div>
      <div class="ticket-code">${code}</div>
    </div>
  `;
  showToast(`Booked ${seatsCopy.join(", ")} for ${movie.title}!`);
});

// ===== Full CINE API Features: Home Rows, Collections, People, Seasons, Insights, Status =====
const HOME_ROW_ORDER = ["trendingMovies", "trendingTv", "popularMovies", "popularTv", "nowPlaying", "upcoming", "topRatedMovies", "topRatedTv"];
const HOME_ROW_NAMES = {
  trendingMovies: "🔥 Trending Movies",
  trendingTv: "📺 Trending TV",
  popularMovies: "🎬 Popular Movies",
  popularTv: "⭐ Popular TV",
  nowPlaying: "🍿 Now Playing in Theaters",
  upcoming: "📅 Coming Soon",
  topRatedMovies: "🏅 Top Rated Movies",
  topRatedTv: "🏅 Top Rated TV",
};
const HOME_ROWS_INITIAL = 8;

async function loadHomeRows() {
  try {
    const home = await apiFetch("/api/home", 35000);
    const names = { ...HOME_ROW_NAMES };
    (home.providers || []).forEach((p) => {
      if (p.moviesRow) names[p.moviesRow] = `Movies on ${p.name}`;
      if (p.seriesRow) names[p.seriesRow] = `Series on ${p.name}`;
    });
    const rows = home.rows || {};
    const keys = [...HOME_ROW_ORDER.filter((k) => rows[k]), ...Object.keys(rows).filter((k) => !HOME_ROW_ORDER.includes(k))];
    state.homeRows = keys
      .map((k) => ({ key: k, title: names[k] || k, items: (rows[k] || []).map(normalizeApiItem) }))
      .filter((r) => r.items.length);
    if (!state.collections.length && Array.isArray(home.lists)) state.collections = home.lists;
    renderHomeRows();
  } catch (err) {
    console.warn("Home rows unavailable:", err);
  }
}

function renderHomeRows() {
  const section = document.getElementById("homeRowsSection");
  const container = document.getElementById("homeRows");
  if (!section || !container) return;
  const show =
    state.homeRows &&
    state.mode === "trending" &&
    !state.searchQuery.trim() &&
    state.selectedProviderId === "all" &&
    state.selectedGenreId === "all";
  if (!show) {
    section.style.display = "none";
    state.homeRowsSignature = "";
    return;
  }
  section.style.display = "block";
  const visible = Math.min(state.homeRowsVisible, state.homeRows.length);
  const signature = `${visible}/${state.homeRows.length}`;
  if (state.homeRowsSignature === signature) return;
  state.homeRowsSignature = signature;
  const rows = state.homeRows.slice(0, visible);
  const remaining = state.homeRows.length - visible;
  container.innerHTML =
    rows
      .map(
        (r) => `
      <div class="home-row">
        <div class="home-row-head">
          <h2 class="home-row-title">${escapeHTML(r.title)}</h2>
          <span class="section-subtitle">${r.items.length} titles</span>
        </div>
        <div class="home-row-track">${r.items
          .map(
            (m) => `
          <button class="similar-card" data-action="details" data-key="${escapeHTML(m.key)}" title="${escapeHTML(m.title)}">
            <img src="${escapeHTML(m.poster)}" alt="${escapeHTML(m.title)}" loading="lazy" onerror="this.src='${FALLBACK_POSTER}'" />
            <div class="similar-card-title">${escapeHTML(m.title)}</div>
          </button>`
          )
          .join("")}</div>
      </div>`
      )
      .join("") +
    `<div class="load-more-wrap" style="margin: 0 0 30px; gap: 12px;">
      ${remaining > 0 ? `<button class="btn btn-secondary" id="moreHomeRowsBtn">Show ${Math.min(8, remaining)} More Rows (${remaining} left)</button>` : ""}
      ${visible > HOME_ROWS_INITIAL ? `<button class="btn btn-secondary" id="fewerHomeRowsBtn">Show Fewer Rows</button>` : ""}
    </div>`;
  const more = document.getElementById("moreHomeRowsBtn");
  if (more) {
    more.addEventListener("click", () => {
      state.homeRowsVisible += 8;
      renderHomeRows();
    });
  }
  const fewer = document.getElementById("fewerHomeRowsBtn");
  if (fewer) {
    fewer.addEventListener("click", () => {
      state.homeRowsVisible = HOME_ROWS_INITIAL;
      renderHomeRows();
      section.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }
}

function renderListHeader() {
  const el = document.getElementById("listHeader");
  if (!el) return;
  if (state.mode === "plugins") {
    if (state.activePlugin) {
      el.innerHTML = `
        <div class="list-header">
          <div>
            <div class="hero-kicker" style="margin-bottom:8px;">🧩 PLUGIN • v${escapeHTML(state.activePlugin.version || "1.0.0")}</div>
            <p>${escapeHTML(state.activePlugin.description || "")}</p>
          </div>
          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <button class="btn btn-secondary" id="reloadPluginsBtn">🔄 Reload Plugins</button>
            <button class="btn btn-secondary" id="backToPluginsBtn">← All Plugins</button>
          </div>
        </div>`;
      document.getElementById("backToPluginsBtn").addEventListener("click", () => {
        state.activePlugin = null;
        loadCatalog(1, false);
      });
      document.getElementById("reloadPluginsBtn").addEventListener("click", reloadPluginsFromServer);
    } else {
      el.innerHTML = `
        <div class="list-header">
          <div>
            <div class="hero-kicker" style="margin-bottom:8px;">🧩 PLUGIN FOLDER: <code>plugins/*.js</code></div>
            <p>Drop your own JavaScript plugin file into <code>plugins/</code> and click Reload Plugins—no restart needed.</p>
          </div>
          <button class="btn btn-primary" id="reloadPluginsBtn">🔄 Reload Plugins</button>
        </div>`;
      document.getElementById("reloadPluginsBtn").addEventListener("click", reloadPluginsFromServer);
    }
    return;
  }
  if (state.mode !== "lists" || !state.activeList || state.searchQuery.trim()) {
    el.innerHTML = "";
    return;
  }
  const l = state.activeList;
  el.innerHTML = `
    <div class="list-header">
      <div>
        <div class="hero-kicker" style="margin-bottom:8px;">📚 COLLECTION${l.total ? ` • ${l.total} TITLES` : ""}</div>
        <p>${escapeHTML(l.description || "")}</p>
      </div>
      <button class="btn btn-secondary" id="backToCollectionsBtn">← All Collections</button>
    </div>`;
  document.getElementById("backToCollectionsBtn").addEventListener("click", () => {
    state.activeList = null;
    loadCatalog(1, false);
  });
}

function openPlugin(pluginId, kind = "plugin") {
  if (kind === "api") {
    const src = state.sources.find((s) => s.id === pluginId);
    state.activePlugin = src ? { ...src, kind: "api", version: "LIVE" } : { id: pluginId, name: pluginId, kind: "api", version: "LIVE" };
  } else {
    const p = state.plugins.find((x) => x.id === pluginId);
    state.activePlugin = p ? { ...p, kind: "plugin" } : { id: pluginId, name: pluginId, kind: "plugin" };
  }
  loadCatalog(1, false);
  document.getElementById("catalog-section").scrollIntoView({ behavior: "smooth", block: "start" });
}

async function reloadPluginsFromServer() {
  const res = await backendRequest("/backend/plugins/reload", "POST");
  if (res && res.status) {
    state.plugins = res.plugins || [];
    if (state.activePlugin) {
      state.activePlugin = state.plugins.find((p) => p.id === state.activePlugin.id) || null;
    }
    showToast(`Reloaded ${state.plugins.length} plugin${state.plugins.length === 1 ? "" : "s"}!`);
    loadCatalog(1, false);
  } else {
    showToast("Could not reload plugins — is node server.js running?");
  }
}

function openCollection(listId) {
  state.activeList = state.collections.find((c) => c.id === listId) || { id: listId, title: listId };
  loadCatalog(1, false);
  document.getElementById("catalog-section").scrollIntoView({ behavior: "smooth", block: "start" });
}

async function resolveListItem(movie) {
  try {
    const res = await apiFetch(`/api/search?q=${encodeURIComponent(movie.title)}&page=1`);
    const cands = (res.moviesTv || res.results || []).filter((c) => (c.type === "tv" ? "tv" : "movie") === movie.type);
    const t = movie.title.toLowerCase();
    const pick =
      cands.find((c) => String(c.title).toLowerCase() === t && Math.abs((c.year || 0) - (movie.year || 0)) <= 1) ||
      cands.find((c) => String(c.title).toLowerCase() === t) ||
      cands[0];
    return pick ? normalizeApiItem(pick) : movie;
  } catch {
    return movie;
  }
}

async function loadInsights(movie, movieKey) {
  const box = document.getElementById("insightBox");
  if (!box || !movie || movie.source !== "api") return;
  try {
    const data = await apiFetch(`/api/insights/${movie.type}/${movie.id}`);
    if (state.activeMovieKey !== movieKey) return;
    const parts = [];
    if (data.rank) parts.push(`<strong>#${escapeHTML(data.rank)}</strong> on today's chart`);
    if (data.fact && data.fact.text) {
      const bold = data.fact.bold || "";
      const text = escapeHTML(data.fact.text);
      parts.push(bold ? text.replace(escapeHTML(bold), `<strong>${escapeHTML(bold)}</strong>`) : text);
    }
    if (!parts.length) return;
    box.innerHTML = `📊 <span>Audience insight: ${parts.join(" • ")}</span>`;
    box.style.display = "flex";
  } catch {
    // insights are optional
  }
}

function renderSeasons(movie) {
  const section = document.getElementById("modalSeasonsSection");
  const select = document.getElementById("seasonSelect");
  if (!section || !select) return;
  if (movie.type !== "tv" || movie.source !== "api" || !movie.seasonList || !movie.seasonList.length) {
    section.style.display = "none";
    select.dataset.show = "";
    return;
  }
  section.style.display = "block";
  if (select.dataset.show === String(movie.id)) return;
  select.dataset.show = String(movie.id);
  const seasons = [...movie.seasonList].sort((a, b) => (a.season === 0) - (b.season === 0) || a.season - b.season);
  select.innerHTML = seasons
    .map((s) => `<option value="${s.season}">${escapeHTML(s.name || `Season ${s.season}`)}${s.episodes ? ` (${s.episodes} eps)` : ""}</option>`)
    .join("");
  loadSeason(movie.id, seasons[0].season);
}

async function loadSeason(showId, seasonNum) {
  const list = document.getElementById("episodeList");
  const select = document.getElementById("seasonSelect");
  select.value = String(seasonNum);
  list.innerHTML = `<div class="detail-loading-note">Loading episodes…</div>`;
  try {
    const data = await apiFetch(`/api/tv/${showId}/season/${seasonNum}`, 35000);
    if (select.dataset.show !== String(showId) || select.value !== String(seasonNum)) return;
    const eps = data.episodes || [];
    if (!eps.length) {
      list.innerHTML = `<div class="detail-loading-note">No episode details for this season yet.</div>`;
      return;
    }
    list.innerHTML = eps
      .map(
        (ep) => `
        <div class="episode-card">
          <img src="${escapeHTML(ep.still || data.poster || FALLBACK_POSTER)}" alt="${escapeHTML(ep.name)}" loading="lazy" onerror="this.src='${FALLBACK_POSTER}'" />
          <div>
            <div class="episode-title">E${ep.episode} • ${escapeHTML(ep.name || "Episode")}</div>
            <div class="episode-meta">${[
              ep.airDate ? escapeHTML(ep.airDate) : "",
              ep.runtime ? `${ep.runtime} min` : "",
              ep.rating ? `★ ${Number(ep.rating).toFixed(1)}` : "",
            ]
              .filter(Boolean)
              .join(" • ")}</div>
            <div class="episode-overview">${escapeHTML(ep.overview || "No synopsis available yet.")}</div>
            <button type="button" class="btn btn-primary casper-episode-play" data-casper-episode="${ep.episode}" data-casper-season="${seasonNum}">▶ Play episode</button>
          </div>
        </div>`
      )
      .join("");
  } catch {
    list.innerHTML = `<div class="detail-loading-note">Couldn't load this season right now.</div>`;
  }
}

document.getElementById("seasonSelect").addEventListener("change", (e) => {
  const showId = e.target.dataset.show;
  if (showId) loadSeason(showId, e.target.value);
});

async function openPerson(personId) {
  if (!personId) return;
  document.getElementById("personName").textContent = "Loading…";
  document.getElementById("personDept").textContent = "CINE API • PEOPLE";
  document.getElementById("personMeta").innerHTML = "";
  document.getElementById("personBio").textContent = "";
  document.getElementById("personCredits").innerHTML = "";
  document.getElementById("personPhoto").src = FALLBACK_POSTER;
  openModal("personModal");
  try {
    const p = await apiFetch(`/api/person/${encodeURIComponent(personId)}`, 35000);
    document.getElementById("personName").textContent = p.name || "Unknown";
    document.getElementById("personDept").textContent = (p.knownForDepartment || "Talent").toUpperCase();
    const photo = document.getElementById("personPhoto");
    photo.src = p.profile || FALLBACK_POSTER;
    photo.alt = p.name || "";
    photo.onerror = () => (photo.src = FALLBACK_POSTER);
    document.getElementById("personMeta").innerHTML = [
      p.birthday ? `<span>🎂 ${escapeHTML(p.birthday)}</span>` : "",
      p.placeOfBirth ? `<span>📍 ${escapeHTML(p.placeOfBirth)}</span>` : "",
      Array.isArray(p.credits) ? `<span class="meta-chip">${p.credits.length} credits</span>` : "",
    ].join("");
    document.getElementById("personBio").textContent = p.biography || "No biography available.";
    const credits = (p.credits || [])
      .filter((c) => c.poster)
      .sort((a, b) => (b.popularity || 0) - (a.popularity || 0))
      .slice(0, 18)
      .map(normalizeApiItem);
    document.getElementById("personCredits").innerHTML = credits
      .map(
        (s) => `
        <button class="similar-card" data-action="details" data-key="${escapeHTML(s.key)}">
          <img src="${escapeHTML(s.poster)}" alt="${escapeHTML(s.title)}" loading="lazy" onerror="this.src='${FALLBACK_POSTER}'" />
          <div class="similar-card-title">${escapeHTML(s.title)}${s.year ? ` (${s.year})` : ""}</div>
        </button>`
      )
      .join("");
  } catch {
    document.getElementById("personName").textContent = "Couldn't load this person";
  }
}

async function loadApiStatus() {
  try {
    const s = await apiFetch("/api/status");
    state.apiStatus = s;
    // Live API reports { ready, endpoints, time }; older builds reported per-feature flags.
    const featureFlags = [s.searchReady, s.detailReady, s.homeReady, s.listsReady, s.peopleReady, s.top10Ready];
    const checks = featureFlags.some((v) => v !== undefined)
      ? [
          ["Search", s.searchReady],
          ["Details", s.detailReady],
          ["Home", s.homeReady],
          ["Lists", s.listsReady],
          ["People", s.peopleReady],
          ["Top 10", s.top10Ready],
        ]
          .map(([n, ok]) => `${n} ${ok ? "✓" : "✗"}`)
          .join(" • ")
      : s.ready
      ? "catalog ready ✓"
      : "catalog not ready ✗";
    const time = s.time ? new Date(s.time).toLocaleTimeString() : "";
    const text = `CINE API status: ${s.endpoints || "?"} endpoints • ${checks}${time ? ` • checked ${time}` : ""}`;
    document.getElementById("apiFooterStatus").textContent = text;
    document.getElementById("apiStatusPill").title = text;
  } catch {
    // status is optional
  }
}

// Surprise Me Picker
document.getElementById("surpriseBtn").addEventListener("click", () => {
  const pool = state.catalog.length ? state.catalog : BM_ORIGINALS.map(normalizeLocalItem);
  const pick = pool[Math.floor(Math.random() * pool.length)];
  showToast(`🎲 Tonight's pick: ${pick.title}!`);
  openDetails(pick.key);
});

// Add Custom Movie (synced to Node backend /backend/movies)
async function refreshLocalVideosDropdown() {
  const select = document.getElementById("newLocalVideo");
  if (!select) return;
  try {
    const res = await fetch("/backend/videos");
    if (!res.ok) return;
    const data = await res.json();
    const videos = data.videos || [];
    select.innerHTML =
      `<option value="">— ${videos.length ? "Select a video from /videos" : "Drop .mp4/.webm files in /videos"} —</option>` +
      videos.map((v) => `<option value="${escapeHTML(v.url)}">${escapeHTML(v.name)} (${v.sizeMB} MB)</option>`).join("");
  } catch {
    // offline / file:// mode
  }
}

document.getElementById("openAddMovieBtn").addEventListener("click", () => {
  refreshLocalVideosDropdown();
  openModal("addMovieModal");
});

document.getElementById("addMovieForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = document.getElementById("newTitle").value.trim();
  const genre = document.getElementById("newGenre").value;
  const year = Number(document.getElementById("newYear").value) || 2026;
  const duration = document.getElementById("newDuration").value.trim() || "2h 00m";
  const rating = Number(document.getElementById("newRating").value) || 8.5;
  const director = document.getElementById("newDirector").value.trim() || "B&M Studios";
  const synopsis = document.getElementById("newSynopsis").value.trim();
  const pickedLocal = (document.getElementById("newLocalVideo") || {}).value || "";
  const typedUrl = ((document.getElementById("newVideoUrl") || {}).value || "").trim();
  const videoUrl = pickedLocal || typedUrl;
  if (!title || !synopsis) return;

  const posterPool = {
    "Sci-Fi": "assets/poster-solaris-drift.jpg",
    Action: "assets/poster-shadow-protocol.jpg",
    Thriller: "assets/poster-shadow-protocol.jpg",
    Fantasy: "assets/poster-crown-of-embers.jpg",
    Drama: "assets/poster-midnight-noir.jpg",
    Crime: "assets/poster-velvet-vault.jpg",
  };
  const artwork = posterPool[genre] || FALLBACK_POSTER;

  const payload = {
    id: `custom-${Date.now()}`,
    title,
    tagline: videoUrl ? "Hosted on your B&M Flix media server." : "Added directly to your B&M Flix library.",
    genre,
    genres: [genre],
    year,
    duration,
    rating: Math.min(10, Math.max(1, rating)),
    maturity: "PG-13",
    badge: videoUrl ? "MY VIDEO" : "MY UPLOAD",
    director,
    cast: "B&M Flix Custom Cast",
    audio: "4K Ultra HD",
    poster: artwork,
    backdrop: artwork,
    videoUrl,
    synopsis,
  };

  await backendRequest("/backend/movies", "POST", payload);
  const newMovie = normalizeLocalItem(payload);
  state.customMovies.unshift(newMovie);
  saveJSON(STORAGE_KEYS.customMovies, state.customMovies);

  e.target.reset();
  closeModal("addMovieModal");
  switchMode("originals");
  showToast(`Saved "${title}" to your backend library!`);
});

// Live Debounced Search & Sort
let searchDebounce = null;
document.getElementById("searchInput").addEventListener("input", (e) => {
  state.searchQuery = e.target.value;
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(() => {
    if (state.mode === "originals" && state.searchQuery.trim()) {
      state.mode = "trending";
      document.querySelectorAll(".cat-tab").forEach((b) => b.classList.toggle("active", b.dataset.mode === "trending"));
    }
    loadCatalog(1, false);
  }, 350);
});

document.getElementById("sortSelect").addEventListener("change", (e) => {
  state.sortBy = e.target.value;
  renderCatalog();
});

// Backend sync helper (silently falls back to localStorage if opened without server.js)
async function backendRequest(path, method = "GET", body = null) {
  if (!window.location.protocol.startsWith("http")) return null;
  try {
    const res = await fetch(path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function hydrateFromLocalBackend() {
  const [moviesRes, wlRes, revRes, bookRes] = await Promise.all([
    backendRequest("/backend/movies"),
    backendRequest("/backend/watchlist"),
    backendRequest("/backend/reviews"),
    backendRequest("/backend/bookings"),
  ]);
  if (moviesRes && Array.isArray(moviesRes.movies) && moviesRes.movies.length) {
    state.customMovies = moviesRes.movies.map(normalizeLocalItem);
    saveJSON(STORAGE_KEYS.customMovies, state.customMovies);
  }
  if (wlRes && Array.isArray(wlRes.watchlist) && wlRes.watchlist.length) {
    state.watchlist = wlRes.watchlist;
    saveJSON(STORAGE_KEYS.watchlist, state.watchlist);
  }
  if (revRes && revRes.reviews && Object.keys(revRes.reviews).length) {
    state.reviews = { ...state.reviews, ...revRes.reviews };
    saveJSON(STORAGE_KEYS.reviews, state.reviews);
  }
  if (bookRes && bookRes.bookings && Object.keys(bookRes.bookings).length) {
    state.bookings = { ...state.bookings, ...bookRes.bookings };
    saveJSON(STORAGE_KEYS.bookings, state.bookings);
  }
}

// Bootstrap Live Connection to CINE API
async function initApp() {
  document.getElementById("yearNow").textContent = new Date().getFullYear();
  await hydrateFromLocalBackend();
  BM_ORIGINALS.forEach(normalizeLocalItem);
  state.customMovies.forEach(normalizeLocalItem);
  renderWatchlist();
  renderContinueWatching();
  showCatalogSkeletons();

  try {
    const [genresRes, providersRes, top10Res, trendingRes] = await Promise.all([
      apiFetch("/api/genres?type=movie"),
      apiFetch("/api/providers?type=movie").catch(() => ({ providers: [] })),
      apiFetch("/api/top10?type=movie"),
      apiFetch("/api/trending?type=all&window=day&page=1"),
    ]);

    const genres = genresRes.genres || [];
    state.genresList = genres;
    genres.forEach((g) => state.genresMap.set(Number(g.id), g.name));

    state.providersList = providersRes.providers || [];

    const top10Items = (top10Res.items || []).map(normalizeApiItem);
    const trendingItems = (trendingRes.results || []).map(normalizeApiItem);

    state.heroMovies = top10Items.length ? top10Items.slice(0, 6) : trendingItems.slice(0, 6);
    state.catalog = trendingItems.length ? trendingItems : top10Items;
    state.totalPages = trendingRes.totalPages || 1;

    renderProviderBar();
    renderGenrePills();
    renderHero();
    renderCatalog();
    showToast("Connected live to CINE API!");
    loadHomeRows();
    loadApiStatus();
  } catch (err) {
    console.warn("Initial CINE API connection failed:", err);
    setApiStatus(false, "OFFLINE FALLBACK");
    state.heroMovies = BM_ORIGINALS.slice(0, 4).map(normalizeLocalItem);
    state.catalog = [...state.customMovies, ...BM_ORIGINALS].map(normalizeLocalItem);
    renderGenrePills();
    renderHero();
    renderCatalog();
    showToast("Could not reach CINE API — running in offline mode.");
  }
}

initApp();
