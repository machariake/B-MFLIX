/**
 * Example B&M Flix Source Plugin — Open Cinema (Creative Commons / Blender Open Movies)
 *
 * To create your own plugin:
 * 1. Copy this file into plugins/<your-plugin-name>.js
 * 2. Export id, name, version, description, and async getItems(query)
 * 3. Click "Reload Plugins" in the Plugins tab (or restart node server.js)
 */

const OPEN_MOVIES = [
  {
    id: "tears-of-steel",
    title: "Tears of Steel",
    year: 2012,
    genre: "Sci-Fi",
    rating: 7.4,
    duration: "12m",
    director: "Ian Hubert",
    badge: "OPEN CINEMA • CC",
    poster: "assets/hero-neon-horizon.jpg",
    backdrop: "assets/hero-neon-horizon.jpg",
    synopsis:
      "In an apocalyptic Amsterdam, a group of warriors and scientists gather at the Oude Kerk to stage a desperate attempt to save the world from destructive robots.",
    videoUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4",
  },
  {
    id: "sintel",
    title: "Sintel",
    year: 2010,
    genre: "Fantasy",
    rating: 7.9,
    duration: "15m",
    director: "Colin Levy",
    badge: "OPEN CINEMA • CC",
    poster: "assets/poster-crown-of-embers.jpg",
    backdrop: "assets/poster-crown-of-embers.jpg",
    synopsis:
      "A lonely young woman named Sintel embarks on a perilous quest across frozen peaks and ancient lands to rescue a baby dragon she befriended and named Scales.",
    videoUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4",
  },
  {
    id: "big-buck-bunny",
    title: "Big Buck Bunny",
    year: 2008,
    genre: "Animation",
    rating: 7.2,
    duration: "10m",
    director: "Sacha Goedegebure",
    badge: "OPEN CINEMA • CC",
    poster: "assets/poster-solaris-drift.jpg",
    backdrop: "assets/poster-solaris-drift.jpg",
    synopsis:
      "A gentle giant rabbit's peaceful morning in the forest is interrupted by three mischievous rodents—prompting him to orchestrate an unforgettable comeback.",
    videoUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4",
  },
  {
    id: "elephants-dream",
    title: "Elephants Dream",
    year: 2006,
    genre: "Sci-Fi",
    rating: 6.9,
    duration: "11m",
    director: "Bassam Kurdali",
    badge: "OPEN CINEMA • CC",
    poster: "assets/poster-midnight-noir.jpg",
    backdrop: "assets/poster-midnight-noir.jpg",
    synopsis:
      "Two strange characters explore a surreal, infinite mechanical world where reality bends to the imagination of whoever dares to look closer.",
    videoUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4",
  },
];

module.exports = {
  id: "open-cinema",
  name: "Open Cinema (Blender CC)",
  version: "1.0.0",
  description: "Free Creative Commons open-source short films — ready to stream in full and use as a plugin template.",

  async getItems(query = "") {
    const q = String(query || "").trim().toLowerCase();
    if (!q) return OPEN_MOVIES;
    return OPEN_MOVIES.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.genre.toLowerCase().includes(q) ||
        m.synopsis.toLowerCase().includes(q)
    );
  },
};
