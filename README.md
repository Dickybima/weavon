# Weavon — World Weather Radar Agent

Type a city name (e.g. **Washington**) and the agent flies the map straight to it, overlays live rain radar and opens a weather details panel.

## Pages
- `index.html` — **Home**: menu, project explanation (About, Features, How it works, Data sources) and a quick search box
- `radar.html` — **Radar Agent**: the interactive world weather radar map. served as `/radar`. `/radar?q=Washington` opens it straight on a city
  - `?us=Las Vegas` opens a city from the US table with its live NWS station
  - `?cities=1` opens the US cities table, `?search=1` focuses the search box, `?locate=1` uses your location
- `privacy.html`, `terms.html` — Privacy and Terms of use, served as `/privacy` and `/terms`

## Features
- Worldwide city search with live suggestions (use ↑/↓ and Enter)
- Map flies to the location and drops a marker
- **My location** button (uses your browser's location). If a visitor has allowed location before, the site opens on their own weather automatically
- Current conditions: temperature, feels like, humidity, wind, gusts, precipitation, cloud cover, pressure, visibility, UV index, sunrise/sunset
- In the US, current conditions come from the nearest official weather station (National Weather Service, usually updated hourly), marked "Live" with the station and how long ago it reported. Elsewhere, and if a station has no recent reading, they come from the Open-Meteo model (updated every 15 min). Forecasts always come from Open-Meteo
- Hourly (24 h) and daily (7-day) forecast in the location's local time
- Adapts to each visitor's browser settings: °F/mph/inches for US visitors, °C/km/h/mm for most other countries, plus a 12- or 24-hour clock and month/day or day/month dates. The °F/°C button overrides the units and the choice is remembered
- Animated global rain radar (about the last 2 hours plus a short forecast)
- A table of 52 US cities on the right with live temperature and conditions (filterable). Clicking a city flies there, opens its forecast and starts the radar animation, just like picking a search result
- Click anywhere on the map to see the weather there
- Shareable links: `/radar#38.8951,-77.0364,Washington` (old `index.html#…` links redirect automatically)

## Running
No build step and no API keys. Live at https://www.weavon.world.

Links have no `.html` at the end (`/radar`, `/privacy`, `/terms`). On Vercel this comes from `cleanUrls` in `vercel.json`, which also redirects old `.html` links. Locally, use a server that does the same:

```bash
npx serve .
```

Then open http://localhost:3000 for the Home page.

## Data sources (free, no API key)
- Map: [OpenStreetMap](https://www.openstreetmap.org) via [Leaflet](https://leafletjs.com)
- Radar: [RainViewer API](https://www.rainviewer.com/api.html) (native radar resolution up to zoom 7)
- Geocoding & weather: [Open-Meteo](https://open-meteo.com)
- Real-time US readings: [National Weather Service API](https://www.weather.gov/documentation/services-web-api) station observations (api.weather.gov)

These free services have fair-use limits; for heavy traffic, consider a paid plan or a caching proxy.
