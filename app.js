// Weavon — World Weather Radar Agent
// Map: Leaflet + OpenStreetMap | Radar: RainViewer | Geocoding & weather: Open-Meteo
// All services are free and need no API key.

const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const WX_URL = 'https://api.open-meteo.com/v1/forecast';
const RADAR_URL = 'https://api.rainviewer.com/public/weather-maps.json';
// ---------- Visitor's locale (decides default units, 12/24h clock and date order) ----------
const LOCALE = (navigator.languages && navigator.languages[0]) || navigator.language || 'en-US';
let REGION = '';
try { REGION = new Intl.Locale(LOCALE).maximize().region || ''; } catch { /* old browser */ }
const IMPERIAL_REGIONS = ['US', 'LR', 'MM']; // countries that use °F / mph
const USE_12H = new Intl.DateTimeFormat(LOCALE, { hour: 'numeric' }).resolvedOptions().hour12 ?? false;
const MONTH_FIRST = REGION === 'US';

// ---------- Map (world view; jumps to the visitor if they already allowed location) ----------
const map = L.map('map', { zoomControl: false, worldCopyJump: true }).setView([20, 0], 2);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 18,
  attribution: '&copy; OpenStreetMap contributors | Radar &copy; RainViewer | Weather &copy; Open-Meteo',
}).addTo(map);
L.control.zoom({ position: 'bottomright' }).addTo(map);

let marker = null;
let currentPlace = null; // { lat, lon, place } of the location shown in the panel

// ---------- Units (default from the visitor's country, choice saved in the browser) ----------
const savedUnits = localStorage.getItem('weavon-units');
let metric = savedUnits ? savedUnits === 'metric' : !IMPERIAL_REGIONS.includes(REGION);
const unitBtn = document.getElementById('unit-toggle');
function updateUnitBtn() { unitBtn.textContent = metric ? '°C' : '°F'; unitBtn.title = metric ? 'Switch to °F' : 'Switch to °C'; }
updateUnitBtn();
unitBtn.onclick = () => {
  metric = !metric;
  localStorage.setItem('weavon-units', metric ? 'metric' : 'imperial');
  updateUnitBtn();
  if (currentPlace) showWeather(currentPlace.lat, currentPlace.lon, currentPlace.place);
};

// ---------- WMO weather codes -> text & icon ----------
const WMO = {
  0: ['Clear', '☀️', '🌙'], 1: ['Mostly clear', '🌤️', '🌙'], 2: ['Partly cloudy', '⛅', '☁️'],
  3: ['Overcast', '☁️', '☁️'], 45: ['Fog', '🌫️'], 48: ['Freezing fog', '🌫️'],
  51: ['Light drizzle', '🌦️'], 53: ['Drizzle', '🌦️'], 55: ['Heavy drizzle', '🌧️'],
  56: ['Freezing drizzle', '🌧️'], 57: ['Heavy freezing drizzle', '🌧️'],
  61: ['Light rain', '🌦️'], 63: ['Rain', '🌧️'], 65: ['Heavy rain', '🌧️'],
  66: ['Freezing rain', '🌧️'], 67: ['Heavy freezing rain', '🌧️'],
  71: ['Light snow', '🌨️'], 73: ['Snow', '🌨️'], 75: ['Heavy snow', '❄️'], 77: ['Snow grains', '🌨️'],
  80: ['Light showers', '🌦️'], 81: ['Showers', '🌧️'], 82: ['Heavy showers', '⛈️'],
  85: ['Snow showers', '🌨️'], 86: ['Heavy snow showers', '❄️'],
  95: ['Thunderstorm', '⛈️'], 96: ['Thunderstorm with hail', '⛈️'], 99: ['Severe thunderstorm with hail', '⛈️'],
};
function wmo(code, isDay = 1) {
  const w = WMO[code] || ['Unknown', '❓'];
  return { text: w[0], icon: !isDay && w[2] ? w[2] : w[1] };
}
function windDir(deg) {
  return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];
}
// "2026-12-04T07:45" -> "7:45 AM" or "07:45", following the visitor's clock preference
function clock(iso, short = false) {
  const [h, m] = iso.slice(11, 16).split(':').map(Number);
  if (!USE_12H) return iso.slice(11, 16);
  const ampm = h < 12 ? 'AM' : 'PM';
  const h12 = h % 12 || 12;
  return short && m === 0 ? `${h12} ${ampm}` : `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Toast ----------
let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 3500);
}

// ---------- City search ----------
const form = document.getElementById('search-form');
const input = document.getElementById('search-input');
const list = document.getElementById('suggestions');
let results = [];
let activeIdx = -1;
let debounce;

async function geocode(q) {
  const url = `${GEO_URL}?name=${encodeURIComponent(q)}&count=8&language=en&format=json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Geocoding failed');
  const data = await res.json();
  return data.results || [];
}

function placeLabel(r) {
  return [r.admin1, r.country].filter(Boolean).join(', ');
}

function renderSuggestions() {
  if (!results.length) { list.hidden = true; return; }
  list.innerHTML = results
    .map((r, i) => `<li data-i="${i}" class="${i === activeIdx ? 'active' : ''}"><b>${esc(r.name)}</b> <small>${esc(placeLabel(r))}</small></li>`)
    .join('');
  list.hidden = false;
}

input.addEventListener('input', () => {
  clearTimeout(debounce);
  const q = input.value.trim();
  if (q.length < 2) { results = []; renderSuggestions(); return; }
  debounce = setTimeout(async () => {
    try {
      results = await geocode(q);
      activeIdx = -1;
      renderSuggestions();
    } catch { /* ignore; the user can still press Enter */ }
  }, 250);
});

input.addEventListener('keydown', (e) => {
  if (list.hidden) return;
  if (e.key === 'ArrowDown') { activeIdx = Math.min(activeIdx + 1, results.length - 1); renderSuggestions(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { activeIdx = Math.max(activeIdx - 1, 0); renderSuggestions(); e.preventDefault(); }
  else if (e.key === 'Escape') { list.hidden = true; }
});

list.addEventListener('mousedown', (e) => {
  const li = e.target.closest('li');
  if (!li) return;
  e.preventDefault();
  choose(results[+li.dataset.i]);
});

document.addEventListener('click', (e) => { if (!form.contains(e.target)) list.hidden = true; });

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = input.value.trim();
  if (!q) return;
  if (!list.hidden && results.length) return choose(results[Math.max(activeIdx, 0)]);
  try {
    const r = await geocode(q);
    if (!r.length) return toast(`No results for "${q}"`);
    choose(r[0]);
  } catch {
    toast('Search failed. Check your internet connection.');
  }
});

function choose(r) {
  list.hidden = true;
  input.value = r.name;
  input.blur();
  goTo(r.latitude, r.longitude, { name: r.name, sub: placeLabel(r) }, 10);
}

// ---------- "My location" (browser GPS) ----------
function locate(quiet = false) {
  if (!navigator.geolocation) return quiet || toast('Your browser does not support location.');
  if (!quiet) toast('Finding your location…');
  navigator.geolocation.getCurrentPosition(
    (pos) => goTo(pos.coords.latitude, pos.coords.longitude, { name: 'My location', sub: 'Based on your device' }, 10),
    () => quiet || toast('Location access denied or unavailable.'),
    { enableHighAccuracy: false, timeout: 10000 },
  );
}
document.getElementById('locate-btn').onclick = () => locate();

// ---------- Fly to a place + show weather ----------
function goTo(lat, lon, place, zoom) {
  map.flyTo([lat, lon], zoom ?? Math.max(map.getZoom(), 8), { duration: 1.5 });
  if (marker) marker.setLatLng([lat, lon]);
  else marker = L.marker([lat, lon]).addTo(map);
  marker.bindTooltip(place.name).openTooltip();
  showWeather(lat, lon, place);
  history.replaceState(null, '', `${location.pathname}#${lat.toFixed(4)},${lon.toFixed(4)},${encodeURIComponent(place.name)}`);
}

map.on('click', (e) => {
  const { lat, lng } = e.latlng.wrap();
  goTo(lat, lng, { name: `${lat.toFixed(3)}, ${lng.toFixed(3)}`, sub: 'Selected point on the map' }, map.getZoom());
});

const panel = document.getElementById('panel');
const body = document.getElementById('panel-body');
document.getElementById('panel-close').onclick = () => (panel.hidden = true);
let wxRequest = 0;

async function showWeather(lat, lon, place) {
  currentPlace = { lat, lon, place };
  const reqId = ++wxRequest;
  panel.hidden = false;
  body.innerHTML = `<div class="place-name">${esc(place.name)}</div><div class="place-sub">${esc(place.sub)}</div><div class="loading">Loading weather…</div>`;

  const params = new URLSearchParams({
    latitude: lat, longitude: lon, timezone: 'auto', forecast_days: 7,
    temperature_unit: metric ? 'celsius' : 'fahrenheit',
    wind_speed_unit: metric ? 'kmh' : 'mph',
    precipitation_unit: metric ? 'mm' : 'inch',
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility',
    hourly: 'temperature_2m,precipitation_probability,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,sunrise,sunset,uv_index_max',
  });

  try {
    const res = await fetch(`${WX_URL}?${params}`);
    if (!res.ok) throw new Error();
    const d = await res.json();
    if (reqId !== wxRequest) return; // a newer request has started
    body.innerHTML = renderWeather(d, place);
  } catch {
    if (reqId !== wxRequest) return;
    body.querySelector('.loading').textContent = 'Could not load weather data. Please try again.';
  }
}

function renderWeather(d, place) {
  const c = d.current;
  const now = wmo(c.weather_code, c.is_day);
  const tz = d.timezone_abbreviation || d.timezone;
  const T = metric ? '°C' : '°F';
  const speed = metric ? 'km/h' : 'mph';
  const precip = metric ? `${c.precipitation} mm` : `${c.precipitation} in`;
  // Visibility comes in meters or feet depending on the request; normalize to meters first
  const visM = c.visibility == null ? null : (d.current_units?.visibility === 'ft' ? c.visibility * 0.3048 : c.visibility);
  const vis = visM == null ? '–' : metric ? `${(visM / 1000).toFixed(1)} km` : `${(visM / 1609.34).toFixed(1)} mi`;
  const pressure = metric ? `${Math.round(c.pressure_msl)} hPa` : `${(c.pressure_msl * 0.02953).toFixed(2)} inHg`;

  // Next 24 hours starting from the current hour (location's local time)
  const startIdx = Math.max(0, d.hourly.time.findIndex((t) => t >= c.time.slice(0, 13)));
  const hours = d.hourly.time.slice(startIdx, startIdx + 24).map((t, k) => {
    const i = startIdx + k;
    const w = wmo(d.hourly.weather_code[i], d.hourly.is_day[i]);
    const p = d.hourly.precipitation_probability[i];
    return `<div><div>${k === 0 ? 'Now' : clock(t, true)}</div><div class="i" title="${w.text}">${w.icon}</div><b>${Math.round(d.hourly.temperature_2m[i])}°</b>${p != null ? `<div class="rain">💧${p}%</div>` : ''}</div>`;
  }).join('');

  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const days = d.daily.time.map((t, i) => {
    const w = wmo(d.daily.weather_code[i]);
    const dt = new Date(t + 'T12:00');
    const md = MONTH_FIRST ? `${dt.getMonth() + 1}/${dt.getDate()}` : `${dt.getDate()}/${dt.getMonth() + 1}`;
    const label = i === 0 ? 'Today' : `${dayNames[dt.getDay()]} ${md}`;
    const p = d.daily.precipitation_probability_max[i];
    return `<tr><td>${label}</td><td title="${w.text}">${w.icon}</td><td class="rain">${p != null ? `💧${p}%` : ''}</td><td><b>${Math.round(d.daily.temperature_2m_max[i])}°</b> / ${Math.round(d.daily.temperature_2m_min[i])}°</td></tr>`;
  }).join('');

  return `
    <div class="place-name">${esc(place.name)}</div>
    <div class="place-sub">${esc(place.sub)}${place.sub ? ' · ' : ''}${d.latitude.toFixed(2)}, ${d.longitude.toFixed(2)} · Local time ${clock(c.time)} ${esc(tz)}</div>
    <div class="now">
      <div class="icon">${now.icon}</div>
      <div>
        <div class="temp">${Math.round(c.temperature_2m)}${T}</div>
        <div class="desc">${now.text}</div>
        <div class="feels">Feels like ${Math.round(c.apparent_temperature)}${T}</div>
      </div>
    </div>
    <div class="grid">
      <div>💧 Humidity<b>${c.relative_humidity_2m}%</b></div>
      <div>🌬️ Wind<b>${windDir(c.wind_direction_10m)} ${Math.round(c.wind_speed_10m)} ${speed}</b></div>
      <div>💨 Gusts<b>${Math.round(c.wind_gusts_10m)} ${speed}</b></div>
      <div>🌧️ Precipitation<b>${precip}</b></div>
      <div>☁️ Cloud cover<b>${c.cloud_cover}%</b></div>
      <div>🧭 Pressure<b>${pressure}</b></div>
      <div>👁️ Visibility<b>${vis}</b></div>
      <div>🔆 UV index<b>${d.daily.uv_index_max[0] ?? '–'}</b></div>
      <div>🌅 Sunrise<b>${clock(d.daily.sunrise[0])}</b></div>
      <div>🌇 Sunset<b>${clock(d.daily.sunset[0])}</b></div>
    </div>
    <h3>Next 24 hours</h3>
    <div class="hourly">${hours}</div>
    <h3>7-day forecast</h3>
    <table class="daily">${days}</table>`;
}

// ---------- Radar (RainViewer) ----------
const slider = document.getElementById('radar-slider');
const playBtn = document.getElementById('radar-play');
const timeLabel = document.getElementById('radar-time');
const showBox = document.getElementById('radar-show');
let frames = [];
let layers = {};
let frameIdx = 0;
let playTimer = null;
let radarHost = '';

async function loadRadar() {
  try {
    const res = await fetch(RADAR_URL);
    const data = await res.json();
    radarHost = data.host;
    frames = [...(data.radar.past || []), ...(data.radar.nowcast || [])];
    if (!frames.length) throw new Error();
    slider.max = frames.length - 1;
    // start on the most recent observed frame (closest to now)
    showFrame((data.radar.past || frames).length - 1);
  } catch {
    timeLabel.textContent = 'Radar unavailable';
  }
}

function layerFor(i) {
  const f = frames[i];
  if (!layers[f.path]) {
    // color scheme 2, smoothing on, snow on. RainViewer radar goes up to zoom 7; above that it is upscaled.
    layers[f.path] = L.tileLayer(`${radarHost}${f.path}/256/{z}/{x}/{y}/2/1_1.png`, {
      opacity: 0, zIndex: 10, maxNativeZoom: 7, maxZoom: 18,
    });
  }
  return layers[f.path];
}

function showFrame(i) {
  if (!frames.length) return;
  i = (i + frames.length) % frames.length;
  const prev = frames[frameIdx] && layers[frames[frameIdx].path];
  frameIdx = i;
  slider.value = i;
  const layer = layerFor(i);
  if (showBox.checked) {
    if (!map.hasLayer(layer)) layer.addTo(map);
    layer.setOpacity(0.7);
  }
  if (prev && prev !== layer) prev.setOpacity(0);
  // preload the next frame so the animation is smooth
  const next = layerFor((i + 1) % frames.length);
  if (showBox.checked && !map.hasLayer(next)) next.addTo(map);

  const t = new Date(frames[i].time * 1000);
  const isFuture = frames[i].time * 1000 > Date.now();
  timeLabel.textContent = `${t.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: USE_12H })}${isFuture ? ' (forecast)' : ''}`;
}

function stop() { clearInterval(playTimer); playTimer = null; playBtn.textContent = '▶'; }
playBtn.onclick = () => {
  if (playTimer) return stop();
  playBtn.textContent = '⏸';
  playTimer = setInterval(() => showFrame(frameIdx + 1), 700);
};
slider.oninput = () => { stop(); showFrame(+slider.value); };
showBox.onchange = () => {
  if (showBox.checked) showFrame(frameIdx);
  else { stop(); Object.values(layers).forEach((l) => map.removeLayer(l)); }
};

loadRadar();
setInterval(() => { // refresh the radar frame list every 10 minutes
  stop();
  Object.values(layers).forEach((l) => map.removeLayer(l));
  layers = {};
  loadRadar();
}, 10 * 60 * 1000);

// ---------- Open a location from the URL (#lat,lon,name) so links can be shared ----------
const hash = decodeURIComponent(location.hash.slice(1));
const query = new URLSearchParams(location.search).get('q'); // from the Home page search box
if (query) {
  input.value = query;
  geocode(query)
    .then((r) => (r.length ? choose(r[0]) : toast(`No results for "${query}"`)))
    .catch(() => toast('Search failed. Check your internet connection.'));
} else if (hash) {
  const [lat, lon, ...name] = hash.split(',');
  if (!isNaN(+lat) && !isNaN(+lon)) goTo(+lat, +lon, { name: name.join(',') || `${lat}, ${lon}`, sub: '' }, 10);
} else if (navigator.permissions) {
  // Show the visitor's own weather on open, but only if they already allowed location
  // before (never pops up a permission prompt on page load).
  navigator.permissions.query({ name: 'geolocation' }).then((p) => p.state === 'granted' && locate(true)).catch(() => {});
}
