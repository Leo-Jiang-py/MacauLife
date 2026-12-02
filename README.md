# MacauLife 澳門通

A trilingual (繁體中文 / Português / English) civic dashboard for Macau residents: a real, zoomable Leaflet street map with the complete public bus network (91 TCM & Transmac routes), live weather, a MOP currency converter, border-crossing links, and a civic directory.

No build step, no framework, no bundler — plain HTML/CSS/JS. Tailwind and Leaflet load from public CDNs at runtime.

## Folder structure

```
macaulife/
├── index.html          the whole app shell (Tailwind + Leaflet via CDN)
├── css/style.css        small custom layer on top of Tailwind utilities
├── js/i18n.js           all trilingual strings
├── js/app.js            all app logic: map, search/highlight, weather, FX, civic cards
├── data/routes.json      91 real bus routes: road-level geometry + named stop sequences
└── data/stops.json       437 unique physical stops, each tagged with every route that serves it
```

## 1 — Run it locally

Static files can't `fetch()` their own JSON over `file://` in most browsers, so serve the folder instead of double-clicking `index.html`:

```bash
cd macaulife
python3 -m http.server 8080
# then open http://localhost:8080
```

(Any static server works — `npx serve`, VS Code's "Live Server" extension, etc.)

## 2 — Deploy free on GitHub Pages

```bash
cd macaulife
git init
git add .
git commit -m "MacauLife initial commit"
git branch -M main
git remote add origin https://github.com/<your-username>/macaulife.git
git push -u origin main
```

Then in the repo: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` / root**. Your site is live at `https://<your-username>.github.io/macaulife/` within a minute or two.

## 3 — Or deploy free on Vercel

```bash
npm i -g vercel
cd macaulife
vercel --prod
```

Accept the defaults (it's a static site, no framework/build command needed). Vercel gives you an HTTPS URL immediately.

## Data sources & honest limitations

- **Bus routes & stops** — real road-following geometry and real stop names, built from the community-maintained [`macau-bus-data`](https://github.com/ngsiolei/macau-bus-data) project, which republishes data originally sourced from DSAT (Macau's Transport Bureau). It's a snapshot, not a live feed — route *numbers and shapes* don't change often, but if DSAT revises a route, this data will lag until re-synced. For **live arrival times at a specific stop**, the app links out to the official tracker at `bis.dsat.gov.mo` — there is no public, CORS-enabled API for that, so it can't be embedded directly.
- **Weather** — live current conditions from the free [Open-Meteo](https://open-meteo.com) API (no key required).
- **Typhoon/rainstorm signal** — Macau's Meteorological Bureau (SMG) does not publish an open, CORS-enabled API for the currently hoisted signal, so the app shows the signal reference table (what each signal means) and links directly to SMG's site rather than fabricating a "live" number. If you later find or build a signal feed, wire it into `loadWeather()` / `#home-signal` / `#w-signal` in `js/app.js`.
- **Currency** — live MOP exchange rates from [open.er-api.com](https://www.exchangerate-api.com/) (free tier, no key).
- **Border crossing status** — Macau's Public Security Police (FSM) does not expose a public real-time queue API either, so these are direct links to the official crossing-status pages rather than embedded live data.

## Re-generating the bus data

The two files in `data/` were built from the raw `macau-bus-data` repo with a small Python script (Douglas–Peucker line simplification + stop de-duplication by `parentCode`). If you want to refresh them from a newer copy of that repo, ask whoever maintains this project for `build_latlng_data.py`, or write your own: it just needs to walk `routes.json` + `geojson/*.json` + `stops.json` and emit the same shape consumed by `js/app.js`:

```json
// data/routes.json
{ "bounds": [[south,west],[north,east]],
  "routes": [{ "code","cht","por","agency",
                "paths": [[[lat,lng], ...], ...],
                "directions": [{ "name", "stops": [{"code","cht","por","lat","lng"}, ...] }] }] }

// data/stops.json
[{ "code","cht","por","lat","lng","routes": ["3","10", ...] }]
```

## License / attribution

This is an independent community project, not affiliated with the Macau SAR Government. Bus data credit: the `macau-bus-data` contributors and DSAT's published data. Map tiles credit: OpenStreetMap contributors, CARTO, and Esri (see the attribution shown on the map itself).
