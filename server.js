const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data");
const VIDEOS_DIR = path.join(ROOT, "videos");
const PLUGINS_DIR = path.join(ROOT, "plugins");
const DB_PATH = path.join(DATA_DIR, "db.json");
const CONFIG_PATH = path.join(ROOT, "config.json");

// Ensure backend folders & default files exist
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(VIDEOS_DIR, { recursive: true });
fs.mkdirSync(PLUGINS_DIR, { recursive: true });

// Dynamic Plugin Loader (plugins/*.js)
const loadedPlugins = new Map();

function loadPlugins() {
  loadedPlugins.clear();
  if (!fs.existsSync(PLUGINS_DIR)) return [];
  const files = fs.readdirSync(PLUGINS_DIR).filter((f) => f.endsWith(".js"));
  for (const file of files) {
    const fullPath = path.join(PLUGINS_DIR, file);
    try {
      delete require.cache[require.resolve(fullPath)];
      const mod = require(fullPath);
      if (mod && mod.id && mod.name && typeof mod.getItems === "function") {
        loadedPlugins.set(String(mod.id), {
          id: String(mod.id),
          name: String(mod.name),
          version: String(mod.version || "1.0.0"),
          description: String(mod.description || ""),
          file,
          getItems: mod.getItems,
        });
      }
    } catch (err) {
      console.warn(`Failed to load plugin ${file}:`, err.message);
    }
  }
  return Array.from(loadedPlugins.values());
}

loadPlugins();

const DEFAULT_CONFIG = {
  port: 8088,
  host: "127.0.0.1",
  catalogApiOrigin: "https://cine.xspace-tech.eu.cc",
};

if (!fs.existsSync(CONFIG_PATH)) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(DEFAULT_CONFIG, null, 2));
}

function loadConfig() {
  try {
    return { ...DEFAULT_CONFIG, ...JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")) };
  } catch {
    return DEFAULT_CONFIG;
  }
}

const config = loadConfig();
const PORT = Number(process.env.PORT) || config.port;
const HOST = process.env.HOST || config.host;
let UPSTREAM_ORIGIN = process.env.CATALOG_API_ORIGIN || config.catalogApiOrigin;

const DEFAULT_DB = {
  movies: [],
  sources: [],
  watchlist: [],
  reviews: {},
  bookings: {},
};

function readDB() {
  try {
    if (!fs.existsSync(DB_PATH)) {
      fs.writeFileSync(DB_PATH, JSON.stringify(DEFAULT_DB, null, 2));
      return { ...DEFAULT_DB };
    }
    return { ...DEFAULT_DB, ...JSON.parse(fs.readFileSync(DB_PATH, "utf8")) };
  } catch {
    return { ...DEFAULT_DB };
  }
}

function writeDB(db) {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}

// Allowlisted catalog/discovery routes only
const ALLOWED_CATALOG_PREFIXES = [
  "/api/home",
  "/api/trending",
  "/api/top10",
  "/api/movies",
  "/api/series",
  "/api/discover",
  "/api/search",
  "/api/genres",
  "/api/providers",
  "/api/lists",
  "/api/movie/",
  "/api/tv/",
  "/api/person/",
  "/api/insights/",
  "/api/status",
];

function isAllowedCatalogPath(pathname) {
  return ALLOWED_CATALOG_PREFIXES.some((prefix) =>
    prefix.endsWith("/")
      ? pathname.startsWith(prefix)
      : pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".ogg": "video/ogg",
  ".m3u8": "application/vnd.apple.mpegurl",
  ".vtt": "text/vtt; charset=utf-8",
};

function sendJSON(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(JSON.stringify(payload));
}

function parseBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function fetchRemoteJSON(targetUrl, redirectsLeft = 5, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(targetUrl);
      if (!["http:", "https:"].includes(parsed.protocol)) {
        return reject(new Error("Only http:// and https:// URLs are allowed"));
      }
    } catch {
      return reject(new Error("Invalid URL"));
    }

    const start = Date.now();
    const client = parsed.protocol === "https:" ? https : http;
    const req = client.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === "https:" ? 443 : 80),
        path: parsed.pathname + parsed.search,
        method: "GET",
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) BMFlix/2.0",
          Accept: "application/json",
        },
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode || 502;
        const loc = res.headers.location;
        if ([301, 302, 303, 307, 308].includes(status) && loc && redirectsLeft > 0) {
          res.resume();
          return resolve(fetchRemoteJSON(new URL(loc, targetUrl).toString(), redirectsLeft - 1, timeoutMs));
        }
        let raw = "";
        res.on("data", (chunk) => {
          raw += chunk;
          if (raw.length > 5 * 1024 * 1024) {
            req.destroy();
            reject(new Error("Upstream response exceeded 5MB limit"));
          }
        });
        res.on("end", () => {
          const latencyMs = Date.now() - start;
          try {
            const json = JSON.parse(raw);
            resolve({ status, latencyMs, json });
          } catch {
            reject(new Error(`HTTP ${status}: Response is not valid JSON`));
          }
        });
      }
    );
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Request timed out"));
    });
    req.on("error", reject);
    req.end();
  });
}

function extractItemsFromJSON(json) {
  if (Array.isArray(json)) return json;
  if (!json || typeof json !== "object") return [];
  const candidates = [
    json.items,
    json.results,
    json.movies,
    json.data,
    json.result && json.result.results,
    json.result && json.result.items,
    json.result && json.result.moviesTv,
    json.result && json.result.movies,
  ];
  for (const c of candidates) {
    if (Array.isArray(c)) return c;
  }
  return [];
}

// Proxy allowlisted catalog metadata routes to configured upstream
function proxyCatalogRequest(targetUrl, res, redirectsLeft = 5, retriesLeft = 1) {
  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return sendJSON(res, 400, { status: false, message: "Invalid upstream URL" });
  }

  const client = parsed.protocol === "https:" ? https : http;
  const upstreamReq = client.request(
    {
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === "https:" ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) BMFlix/2.0",
        Accept: "application/json",
      },
      timeout: 35000,
    },
    (upstreamRes) => {
      const status = upstreamRes.statusCode || 502;
      const loc = upstreamRes.headers.location;
      if ([301, 302, 303, 307, 308].includes(status) && loc && redirectsLeft > 0) {
        upstreamRes.resume();
        const next = new URL(loc, targetUrl);
        // Never let an upstream redirect bounce the proxy onto a non-catalog route.
        if (!isAllowedCatalogPath(next.pathname)) {
          return sendJSON(res, 502, { status: false, message: "Upstream redirected outside the catalog routes" });
        }
        return proxyCatalogRequest(next.toString(), res, redirectsLeft - 1);
      }

      const headers = {
        "Content-Type": upstreamRes.headers["content-type"] || "application/json; charset=utf-8",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, max-age=120",
      };
      if (upstreamRes.headers["content-encoding"]) {
        headers["Content-Encoding"] = upstreamRes.headers["content-encoding"];
      }
      res.writeHead(status, headers);
      upstreamRes.pipe(res);
    }
  );

  let timedOut = false;
  upstreamReq.on("timeout", () => {
    timedOut = true;
    upstreamReq.destroy();
    if (!res.headersSent) sendJSON(res, 504, { status: false, message: "Upstream catalog timeout" });
  });

  upstreamReq.on("error", (err) => {
    if (res.headersSent || timedOut) return;
    // Catalog GETs are idempotent: retry once on a transient connection drop.
    if (retriesLeft > 0) {
      return setTimeout(() => proxyCatalogRequest(targetUrl, res, redirectsLeft, retriesLeft - 1), 500);
    }
    sendJSON(res, 502, { status: false, message: `Upstream error: ${err.message}` });
  });

  upstreamReq.end();
}

// HTTP 206 Range Streaming for self-hosted files in /videos
function streamLocalVideo(req, res, filename) {
  const safeName = path.basename(decodeURIComponent(filename));
  const videoPath = path.join(VIDEOS_DIR, safeName);
  if (!videoPath.startsWith(VIDEOS_DIR) || !fs.existsSync(videoPath)) {
    return sendJSON(res, 404, { status: false, message: "Video file not found in /videos" });
  }

  const stat = fs.statSync(videoPath);
  const fileSize = stat.size;
  const ext = path.extname(videoPath).toLowerCase();
  const contentType = MIME[ext] || "application/octet-stream";
  const range = req.headers.range;

  if (range) {
    const parts = range.replace(/bytes=/, "").split("-");
    let start = parseInt(parts[0], 10);
    let end = parts[1] ? parseInt(parts[1], 10) : NaN;
    if (isNaN(start) && !isNaN(end)) {
      // Suffix range "bytes=-N": last N bytes of the file.
      start = Math.max(fileSize - end, 0);
      end = fileSize - 1;
    } else if (isNaN(end)) {
      end = Math.min(start + 1024 * 1024 * 2 - 1, fileSize - 1);
    } else {
      end = Math.min(end, fileSize - 1);
    }
    if (isNaN(start) || start >= fileSize || end < start) {
      res.writeHead(416, { "Content-Range": `bytes */${fileSize}` });
      return res.end();
    }
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${fileSize}`,
      "Accept-Ranges": "bytes",
      "Content-Length": chunkSize,
      "Content-Type": contentType,
    });
    fs.createReadStream(videoPath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      "Content-Length": fileSize,
      "Accept-Ranges": "bytes",
      "Content-Type": contentType,
    });
    fs.createReadStream(videoPath).pipe(res);
  }
}

// Local Backend REST API (/backend/*)
async function handleBackendApi(req, res, pathname) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    });
    return res.end();
  }

  // Config GET & PUT (updates config.json + live upstream origin)
  if (pathname === "/backend/config" && req.method === "GET") {
    return sendJSON(res, 200, {
      status: true,
      config: {
        port: PORT,
        host: HOST,
        catalogApiOrigin: UPSTREAM_ORIGIN,
      casperApis: casperModule ? ["movieapi", "tvivu", "sportz", "pluto"] : [],
      credit: "XCASPER SPACE",
      },
    });
  }

  if (pathname === "/backend/config" && req.method === "PUT") {
    try {
      const body = await parseBody(req);
      if (!body.catalogApiOrigin) {
        return sendJSON(res, 400, { status: false, message: "catalogApiOrigin is required" });
      }
      const parsed = new URL(String(body.catalogApiOrigin).trim());
      if (!["http:", "https:"].includes(parsed.protocol)) {
        return sendJSON(res, 400, { status: false, message: "URL must start with http:// or https://" });
      }
      const cleanOrigin = parsed.origin;
      UPSTREAM_ORIGIN = cleanOrigin;
      const nextConfig = { ...loadConfig(), catalogApiOrigin: cleanOrigin };
      fs.writeFileSync(CONFIG_PATH, JSON.stringify(nextConfig, null, 2));
      return sendJSON(res, 200, { status: true, config: nextConfig });
    } catch (err) {
      return sendJSON(res, 400, { status: false, message: `Invalid URL: ${err.message}` });
    }
  }

  // Health & config overview
  if (pathname === "/backend/health" && req.method === "GET") {
    const videos = fs
      .readdirSync(VIDEOS_DIR)
      .filter((f) => /\.(mp4|webm|ogg|m3u8)$/i.test(f));
    const db = readDB();
    return sendJSON(res, 200, {
      status: true,
      backend: "B&M Flix Backend v2",
      port: PORT,
      catalogApiOrigin: UPSTREAM_ORIGIN,
      casperApis: casperModule ? ["movieapi", "tvivu", "sportz", "pluto"] : [],
      credit: "XCASPER SPACE",
      localVideosCount: videos.length,
      pluginsCount: loadedPlugins.size,
      sourcesCount: (db.sources || []).length,
      customMoviesCount: db.movies.length,
      watchlistCount: db.watchlist.length,
    });
  }

  // Connected External API Sources (/backend/sources)
  if (pathname === "/backend/sources" && req.method === "GET") {
    return sendJSON(res, 200, { status: true, sources: readDB().sources || [] });
  }

  if (pathname === "/backend/sources" && req.method === "POST") {
    try {
      const body = await parseBody(req);
      if (!body.name || !body.url) {
        return sendJSON(res, 400, { status: false, message: "name and url are required" });
      }
      const parsed = new URL(String(body.url).trim());
      if (!["http:", "https:"].includes(parsed.protocol)) {
        return sendJSON(res, 400, { status: false, message: "URL must start with http:// or https://" });
      }
      const db = readDB();
      if (!Array.isArray(db.sources)) db.sources = [];
      const source = {
        id: `src-${Date.now()}`,
        name: String(body.name).trim(),
        url: parsed.toString(),
        description: String(body.description || "").trim(),
        addedAt: new Date().toISOString(),
      };
      db.sources.unshift(source);
      writeDB(db);
      return sendJSON(res, 201, { status: true, source });
    } catch (err) {
      return sendJSON(res, 400, { status: false, message: err.message });
    }
  }

  if (pathname === "/backend/sources/test" && req.method === "POST") {
    try {
      const body = await parseBody(req);
      if (!body.url) return sendJSON(res, 400, { status: false, message: "url is required" });
      const { status, latencyMs, json } = await fetchRemoteJSON(String(body.url).trim());
      const items = extractItemsFromJSON(json);
      return sendJSON(res, 200, {
        status: true,
        httpStatus: status,
        latencyMs,
        itemsDetected: items.length,
        sampleTitle: items[0] ? items[0].title || items[0].name || "Item #1" : null,
      });
    } catch (err) {
      return sendJSON(res, 502, { status: false, message: err.message });
    }
  }

  const sourceItemsMatch = pathname.match(/^\/backend\/sources\/([^/]+)\/items$/);
  if (sourceItemsMatch && req.method === "GET") {
    const srcId = decodeURIComponent(sourceItemsMatch[1]);
    const db = readDB();
    const src = (db.sources || []).find((s) => s.id === srcId);
    if (!src) return sendJSON(res, 404, { status: false, message: "API source not found" });
    try {
      const { json } = await fetchRemoteJSON(src.url);
      const rawItems = extractItemsFromJSON(json);
      const items = rawItems.slice(0, 60).map((it, idx) => ({
        id: it.id || `${src.id}-${idx}`,
        title: it.title || it.name || it.originalTitle || `Item ${idx + 1}`,
        year: it.year || (it.releaseDate ? Number(String(it.releaseDate).slice(0, 4)) : 2026),
        genre: it.genre || (Array.isArray(it.genres) && it.genres[0] ? (it.genres[0].name || it.genres[0]) : "Stream"),
        rating: Number(it.rating || it.vote_average || 8.0),
        duration: it.duration || (it.runtime ? `${it.runtime}m` : "HD"),
        director: it.director || src.name,
        poster: it.poster || it.image || it.thumbnail || "assets/hero-neon-horizon.jpg",
        backdrop: it.backdrop || it.poster || it.image || "assets/hero-neon-horizon.jpg",
        synopsis: it.synopsis || it.overview || it.description || `Loaded live from ${src.name}.`,
        videoUrl: it.videoUrl || it.streamUrl || it.video || it.url || "",
      }));
      return sendJSON(res, 200, { status: true, source: src, items });
    } catch (err) {
      return sendJSON(res, 502, { status: false, message: `Failed to fetch ${src.name}: ${err.message}` });
    }
  }

  if (pathname.startsWith("/backend/sources/") && req.method === "DELETE") {
    const srcId = decodeURIComponent(pathname.replace("/backend/sources/", ""));
    const db = readDB();
    db.sources = (db.sources || []).filter((s) => s.id !== srcId);
    writeDB(db);
    return sendJSON(res, 200, { status: true });
  }

  // Plugins list, hot-reload, and item retrieval
  if (pathname === "/backend/plugins" && req.method === "GET") {
    const plugins = Array.from(loadedPlugins.values()).map(({ id, name, version, description, file }) => ({
      id,
      name,
      version,
      description,
      file,
    }));
    return sendJSON(res, 200, { status: true, plugins });
  }

  if (pathname === "/backend/plugins/reload" && req.method === "POST") {
    const reloaded = loadPlugins().map(({ id, name, version, description, file }) => ({
      id,
      name,
      version,
      description,
      file,
    }));
    return sendJSON(res, 200, { status: true, count: reloaded.length, plugins: reloaded });
  }

  const pluginItemsMatch = pathname.match(/^\/backend\/plugins\/([^/]+)\/items$/);
  if (pluginItemsMatch && req.method === "GET") {
    const pluginId = decodeURIComponent(pluginItemsMatch[1]);
    const plugin = loadedPlugins.get(pluginId);
    if (!plugin) return sendJSON(res, 404, { status: false, message: `Plugin "${pluginId}" not found` });
    try {
      const parsed = new URL(req.url, `http://${HOST}:${PORT}`);
      const q = parsed.searchParams.get("q") || "";
      const items = await plugin.getItems(q);
      return sendJSON(res, 200, {
        status: true,
        plugin: { id: plugin.id, name: plugin.name, version: plugin.version, description: plugin.description },
        items: Array.isArray(items) ? items : [],
      });
    } catch (err) {
      return sendJSON(res, 500, { status: false, message: `Plugin error: ${err.message}` });
    }
  }

  // List video files available in /videos folder
  if (pathname === "/backend/videos" && req.method === "GET") {
    const files = fs
      .readdirSync(VIDEOS_DIR)
      .filter((f) => /\.(mp4|webm|ogg|m3u8)$/i.test(f))
      .map((name) => {
        const stat = fs.statSync(path.join(VIDEOS_DIR, name));
        return {
          name,
          url: `/media/${encodeURIComponent(name)}`,
          sizeMB: Number((stat.size / (1024 * 1024)).toFixed(2)),
        };
      });
    return sendJSON(res, 200, { status: true, videos: files });
  }

  // Custom Movies CRUD
  if (pathname === "/backend/movies" && req.method === "GET") {
    const db = readDB();
    return sendJSON(res, 200, { status: true, movies: db.movies });
  }

  if (pathname === "/backend/movies" && req.method === "POST") {
    try {
      const body = await parseBody(req);
      if (!body.title || !body.synopsis) {
        return sendJSON(res, 400, { status: false, message: "title and synopsis are required" });
      }
      const db = readDB();
      const movie = {
        id: body.id || `custom-${Date.now()}`,
        title: String(body.title).trim(),
        genre: String(body.genre || "Drama").trim(),
        year: Number(body.year) || new Date().getFullYear(),
        duration: String(body.duration || "2h 00m").trim(),
        rating: Math.min(10, Math.max(1, Number(body.rating) || 8.5)),
        director: String(body.director || "B&M Studios").trim(),
        synopsis: String(body.synopsis).trim(),
        poster: body.poster || "",
        videoUrl: body.videoUrl ? String(body.videoUrl).trim() : "",
        createdAt: new Date().toISOString(),
      };
      db.movies.unshift(movie);
      writeDB(db);
      return sendJSON(res, 201, { status: true, movie });
    } catch (err) {
      return sendJSON(res, 400, { status: false, message: err.message });
    }
  }

  if (pathname.startsWith("/backend/movies/") && req.method === "PUT") {
    try {
      const id = decodeURIComponent(pathname.replace("/backend/movies/", ""));
      const body = await parseBody(req);
      const db = readDB();
      const idx = db.movies.findIndex((m) => String(m.id) === id);
      if (idx < 0) return sendJSON(res, 404, { status: false, message: "Movie not found" });
      db.movies[idx] = {
        ...db.movies[idx],
        title: body.title !== undefined ? String(body.title).trim() : db.movies[idx].title,
        genre: body.genre !== undefined ? String(body.genre).trim() : db.movies[idx].genre,
        year: body.year !== undefined ? Number(body.year) || db.movies[idx].year : db.movies[idx].year,
        duration: body.duration !== undefined ? String(body.duration).trim() : db.movies[idx].duration,
        rating: body.rating !== undefined ? Math.min(10, Math.max(1, Number(body.rating) || 8.5)) : db.movies[idx].rating,
        director: body.director !== undefined ? String(body.director).trim() : db.movies[idx].director,
        synopsis: body.synopsis !== undefined ? String(body.synopsis).trim() : db.movies[idx].synopsis,
        poster: body.poster !== undefined ? String(body.poster).trim() : db.movies[idx].poster,
        videoUrl: body.videoUrl !== undefined ? String(body.videoUrl).trim() : db.movies[idx].videoUrl,
        updatedAt: new Date().toISOString(),
      };
      writeDB(db);
      return sendJSON(res, 200, { status: true, movie: db.movies[idx] });
    } catch (err) {
      return sendJSON(res, 400, { status: false, message: err.message });
    }
  }

  if (pathname.startsWith("/backend/movies/") && req.method === "DELETE") {
    const id = decodeURIComponent(pathname.replace("/backend/movies/", ""));
    const db = readDB();
    const before = db.movies.length;
    db.movies = db.movies.filter((m) => String(m.id) !== id);
    writeDB(db);
    return sendJSON(res, 200, { status: true, deleted: before - db.movies.length });
  }

  // Watchlist sync
  if (pathname === "/backend/watchlist" && req.method === "GET") {
    return sendJSON(res, 200, { status: true, watchlist: readDB().watchlist });
  }

  if (pathname === "/backend/watchlist" && req.method === "PUT") {
    try {
      const body = await parseBody(req);
      const db = readDB();
      db.watchlist = Array.isArray(body.watchlist) ? body.watchlist : [];
      writeDB(db);
      return sendJSON(res, 200, { status: true, count: db.watchlist.length });
    } catch (err) {
      return sendJSON(res, 400, { status: false, message: err.message });
    }
  }

  // Reviews sync
  if (pathname === "/backend/reviews" && req.method === "GET") {
    return sendJSON(res, 200, { status: true, reviews: readDB().reviews });
  }

  if (pathname === "/backend/reviews" && req.method === "POST") {
    try {
      const body = await parseBody(req);
      if (!body.movieKey || !body.text) {
        return sendJSON(res, 400, { status: false, message: "movieKey and text are required" });
      }
      const db = readDB();
      if (!db.reviews[body.movieKey]) db.reviews[body.movieKey] = [];
      const entry = {
        rating: Math.min(5, Math.max(1, Number(body.rating) || 5)),
        text: String(body.text).slice(0, 240),
        date: new Date().toLocaleDateString(),
      };
      db.reviews[body.movieKey].unshift(entry);
      writeDB(db);
      return sendJSON(res, 201, { status: true, review: entry });
    } catch (err) {
      return sendJSON(res, 400, { status: false, message: err.message });
    }
  }

  // Seat Bookings sync
  if (pathname === "/backend/bookings" && req.method === "GET") {
    return sendJSON(res, 200, { status: true, bookings: readDB().bookings });
  }

  if (pathname === "/backend/bookings" && req.method === "POST") {
    try {
      const body = await parseBody(req);
      if (!body.bookingKey || !Array.isArray(body.seats) || !body.seats.length) {
        return sendJSON(res, 400, { status: false, message: "bookingKey and seats[] are required" });
      }
      const db = readDB();
      db.bookings[body.bookingKey] = [...(db.bookings[body.bookingKey] || []), ...body.seats];
      writeDB(db);
      return sendJSON(res, 201, { status: true, booked: db.bookings[body.bookingKey] });
    } catch (err) {
      return sendJSON(res, 400, { status: false, message: err.message });
    }
  }

  if (pathname.startsWith("/backend/bookings/") && req.method === "DELETE") {
    const key = decodeURIComponent(pathname.replace("/backend/bookings/", ""));
    const db = readDB();
    delete db.bookings[key];
    writeDB(db);
    return sendJSON(res, 200, { status: true });
  }

  return sendJSON(res, 404, { status: false, message: "Unknown backend endpoint" });
}

// Casper (XCASPER SPACE) APIs: MovieAPI/TVIVU/Sportz/PLUTO gated proxies
// (ESM modules in server/*.mjs, loaded once; no prewarm).
let casperModule = null;
const casperReady = import("./server/casper.mjs")
  .then((m) => { casperModule = m; })
  .catch((err) => console.warn("Casper APIs unavailable:", err.message));

const server = http.createServer((req, res) => {
  const reqUrl = req.url || "/";
  const parsedUrl = new URL(reqUrl, `http://${HOST}:${PORT}`);
  const pathname = parsedUrl.pathname;

  // 1. Local Backend REST API
  if (pathname.startsWith("/backend/")) {
    return handleBackendApi(req, res, pathname);
  }

  // 2. Self-hosted Video Streaming (/media/<file>)
  if (pathname.startsWith("/media/")) {
    return streamLocalVideo(req, res, pathname.replace("/media/", ""));
  }

  // 3. Casper APIs (MovieAPI playback, TVIVU, Sportz, PLUTO) — gated,
  // cached, same-origin only. Checked before the CINE catalog proxy.
  if (casperModule && casperModule.isCasperPath(pathname)) {
    return casperModule.handleCasperRequest(req, res, pathname);
  }
  if (/^\/api\/(catalog|playback|cine|live-tv|sportz|pluto)\//.test(pathname) || pathname === "/api/media/stream") {
    return casperReady.then(() => {
      if (casperModule) return casperModule.handleCasperRequest(req, res, pathname);
      return sendJSON(res, 502, { ok: false, error: "Casper APIs unavailable.", credit: "XCASPER SPACE" });
    });
  }

  // 4. Allowlisted Catalog Metadata Proxy (/api/*)
  if (pathname.startsWith("/api/")) {
    if (!isAllowedCatalogPath(pathname)) {
      return sendJSON(res, 403, {
        status: false,
        message: "Only catalog and discovery metadata routes are proxied here. Use /media/<file> for your own hosted videos.",
      });
    }
    return proxyCatalogRequest(`${UPSTREAM_ORIGIN}${reqUrl}`, res);
  }

  // 5. Static Frontend Files (/admin -> admin.html)
  const urlPath = decodeURIComponent(pathname);
  const mappedPath = urlPath === "/" ? "index.html" : urlPath === "/admin" || urlPath === "/admin/" ? "admin.html" : urlPath;
  const filePath = path.join(ROOT, mappedPath);
  if (
    !filePath.startsWith(ROOT) ||
    filePath.startsWith(DATA_DIR) ||
    filePath.startsWith(PLUGINS_DIR) ||
    filePath.startsWith(path.join(ROOT, "server")) ||
    filePath === CONFIG_PATH ||
    filePath === __filename
  ) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end("Not Found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    res.end(data);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`B&M Flix Backend v2 running at http://${HOST}:${PORT}`);
  console.log(`- Catalog API origin: ${UPSTREAM_ORIGIN}`);
  console.log(`- Local videos folder: ${VIDEOS_DIR}`);
  console.log(`- Database file: ${DB_PATH}`);
});
