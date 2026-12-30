# B&M Flix — Frontend + Self-Hosted Node Backend

Zero-dependency Node.js backend + movie web app with persistent JSON storage, HTTP 206 video range streaming for your own files, and a configurable catalog metadata proxy.

## Quick Start

```bash
node server.js
```

Open **http://localhost:8088** in your browser.

## Configuration (`config.json`)

Created automatically on first run (or override via environment variables `PORT`, `HOST`, `CATALOG_API_ORIGIN`):

```json
{
  "port": 8088,
  "host": "127.0.0.1",
  "catalogApiOrigin": "https://cine.xspace-tech.eu.cc"
}
```

## Catalog API (CINE API)

Catalog, search, trending, Top 10, home rows, collections, details, cast/people,
trailers, watch providers, seasons/episodes and insights are loaded live from
**https://cine.xspace-tech.eu.cc** through the server's allowlisted `/api/*` proxy
(`catalogApiOrigin` in `config.json`, changeable in the admin panel). If the API
is unreachable the app falls back to B&M Originals.

## Casper APIs (XCASPER SPACE)

Full playback, Live TV and live Sports use the Casper APIs through gated,
cached, same-origin server proxies in `server/*.mjs` (clients never see
upstream hosts or tokens; credit: **XCASPER SPACE**):

- **MovieAPI** — catalog titles get a **▶ Play** button (and per-episode play
  for TV): search/detail/play with quality + subtitle pickers and downloads
  in the player. The fallback host is used sequentially only when the main
  provider fails, and the CINE backup only when the provider family fails.
- **Live TV** — TVIVU channels (Kenya default, country/category/search) and
  PLUTO channels (10 regions, category/search) in the Live TV section.
- **Sports** — Sportz live matches; only probe-verified `playable:true`
  streams get a Watch live button, everything else is honest live score only.

Polite-use standards are enforced server-side for every Casper call:
60 calls/minute global, max 4 concurrent, max 2 retries (2s/5s), caches
(search 10m, detail 1h, play 5m, captions 1d), no prewarming, subtitles only
from `/api/play` `data.subtitles`.

## Bundled Free Film (legal full playback)

This bundle includes one complete film you can play and download in full:
**Big Buck Bunny** (2008, 9m 56s) at `videos/big-buck-bunny.mp4`, seeded in
`data/db.json` so it appears in your library / B&M Originals with
**▶ Play Full Video** and **⬇ Download**.

Attribution: © 2008 Blender Foundation (peach.blender.org), directed by
Sacha Goedegebure, licensed under **Creative Commons Attribution 3.0
(CC BY 3.0)** — https://creativecommons.org/licenses/by/3.0/ — source:
https://archive.org/details/BigBuckBunny_124. The bundled copy was re-encoded
to a smaller 640×360 H.264/AAC MP4 for this package; the poster
(`assets/poster-big-buck-bunny.jpg`) is a frame from the film. Keep this
credit if you redistribute it.

The detail Download button is for local / user-added / CC titles with their
own file; catalog titles get quality downloads inside the Casper player.

## Self-Hosting Your Own Movies (`videos/`)

1. Drop any `.mp4`, `.webm`, `.ogg`, or `.m3u8` file into the `videos/` folder.
2. Click **+ Add Movie** in the B&M Flix navbar and pick your file from the dropdown (or paste your own hosted video URL).
3. Open the movie in **B&M Originals** and click **▶ Play Full Video** — `server.js` streams it with full HTTP `206 Partial Content` byte-range seeking at `/media/<filename>`, or **⬇ Download** to save the file.

## Backend REST API Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/backend/health` | Backend health, config origin, local video & DB counts |
| `GET` | `/backend/videos` | Lists playable video files in `videos/` |
| `GET` | `/media/:filename` | Streams local video files with HTTP `206` range seeking |
| `GET` | `/backend/movies` | Returns your saved movies from `data/db.json` |
| `POST` | `/backend/movies` | Adds a movie (`title`, `genre`, `year`, `synopsis`, `videoUrl`, …) |
| `DELETE` | `/backend/movies/:id` | Deletes a saved movie by ID |
| `GET` / `PUT` | `/backend/watchlist` | Reads or saves your Watchlist in `data/db.json` |
| `GET` / `POST` | `/backend/reviews` | Reads or posts star ratings & reviews in `data/db.json` |
| `GET` / `POST` | `/backend/bookings` | Reads or saves seat bookings in `data/db.json` |
| `GET` | `/api/*` | Allowlisted catalog/discovery proxy (home, trending, top10, search, genres, providers, lists, details, people, insights, status) |
| `GET` | `/api/catalog/search\|detail\|play`, `/api/media/stream`, `/api/playback/resolve` | MovieAPI full playback (XCASPER SPACE, gated/cached) |
| `GET` | `/api/live-tv/*`, `/api/pluto/*` | TVIVU + PLUTO Live TV channels/watch/stream (XCASPER SPACE) |
| `GET` | `/api/sportz/live`, `/api/sportz/match/:id`, `/api/sportz/hls/*` | Sportz live matches, playable streams only (XCASPER SPACE) |

## Writing Your Own Plugin (`plugins/*.js`)

Drop any `.js` file into the `plugins/` folder (see `plugins/open-cinema.js` as a working template):

```js
module.exports = {
  id: "my-custom-source",
  name: "My Custom Source",
  version: "1.0.0",
  description: "My own media catalog plugin",

  async getItems(query = "") {
    return [
      {
        id: "item-1",
        title: "My Film",
        year: 2026,
        genre: "Sci-Fi",
        rating: 8.5,
        duration: "1h 45m",
        director: "Director Name",
        poster: "assets/hero-neon-horizon.jpg",
        backdrop: "assets/hero-neon-horizon.jpg",
        synopsis: "Short description.",
        videoUrl: "/media/my-film.mp4", // or your hosted direct video URL
      },
    ];
  },
};
```

Open the **🧩 Plugins** tab and click **🔄 Reload Plugins** to hot-load your new plugin without restarting `server.js`.
