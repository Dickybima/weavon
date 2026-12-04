// Weavon — World Weather Radar Agent
// Map: Leaflet + OpenStreetMap/CARTO | Radar: RainViewer | Geocoding & weather: Open-Meteo
// All services are free and need no API key.

const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const WX_URL = 'https://api.open-meteo.com/v1/forecast';
const RADAR_URL = 'https://api.rainviewer.com/public/weather-maps.json';
const { ui, wx } = window.Icons;

// ---------- Visitor's locale (decides default units, 12/24h clock and date order) ----------
const LOCALE = (navigator.languages && navigator.languages[0]) || navigator.language || 'en-US';
let REGION = '';
try { REGION = new Intl.Locale(LOCALE).maximize().region || ''; } catch { /* old browser */ }
const IMPERIAL_REGIONS = ['US', 'LR', 'MM']; // countries that use °F / mph
const USE_12H = new Intl.DateTimeFormat(LOCALE, { hour: 'numeric' }).resolvedOptions().hour12 ?? false;
const MONTH_FIRST = REGION === 'US';

// ---------- Map (world view; jumps to the visitor if they already allowed location) ----------
const map = L.map('map', { zoomControl: false, worldCopyJump: true, minZoom: 2 }).setView([20, 0], 2);
L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
  maxZoom: 19, subdomains: 'abcd',
  attribution: '&copy; OpenStreetMap contributors &copy; CARTO | Radar &copy; RainViewer | Weather &copy; Open-Meteo',
}).addTo(map);
L.control.zoom({ position: 'bottomright' }).addTo(map);

const markerIcon = L.divIcon({ className: 'pulse-marker', html: '<span class="ring"></span><span class="dot"></span>', iconSize: [24, 24] });
let marker = null;
let currentPlace = null; // { lat, lon, place } shown in the panel

// ---------- Units (default from the visitor's country, choice saved in the browser) ----------
const savedUnits = localStorage.getItem('weavon-units');
let metric = savedUnits ? savedUnits === 'metric' : !IMPERIAL_REGIONS.includes(REGION);
const unitBtns = document.querySelectorAll('.units button');
function updateUnits() { unitBtns.forEach((b) => b.classList.toggle('on', (b.dataset.unit === 'metric') === metric)); }
updateUnits();
unitBtns.forEach((b) => (b.onclick = () => {
  const m = b.dataset.unit === 'metric';
  if (m === metric) return;
  metric = m;
  localStorage.setItem('weavon-units', metric ? 'metric' : 'imperial');
  updateUnits();
  if (currentPlace) showWeather(currentPlace.lat, currentPlace.lon, currentPlace.place);
}));

// ---------- Weather codes -> text ----------
const WMO = {
  0: 'Clear sky', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Freezing fog',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Heavy freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Heavy freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Light showers', 81: 'Showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Heavy snow showers',
  95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Severe thunderstorm',
};
const wmoText = (code) => WMO[code] || 'Unknown';

// Background of the weather card follows the sky
function skyFor(code, isDay) {
  if (!isDay) return 'linear-gradient(150deg, #1e1b4b 0%, #312e81 55%, #4338ca 100%)';
  return {
    clear: 'linear-gradient(150deg, #38bdf8 0%, #3b82f6 60%, #6366f1 100%)',
    partly: 'linear-gradient(150deg, #60a5fa 0%, #6366f1 100%)',
    cloudy: 'linear-gradient(150deg, #64748b 0%, #7c8ba1 60%, #94a3b8 100%)',
    fog: 'linear-gradient(150deg, #64748b 0%, #94a3b8 100%)',
    drizzle: 'linear-gradient(150deg, #475569 0%, #3b82f6 100%)',
    rain: 'linear-gradient(150deg, #334155 0%, #2563eb 100%)',
    snow: 'linear-gradient(150deg, #38bdf8 0%, #818cf8 100%)',
    storm: 'linear-gradient(150deg, #1e1b4b 0%, #475569 100%)',
  }[window.Icons.kind(code)];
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
    .map((r, i) => `<li data-i="${i}" class="${i === activeIdx ? 'active' : ''}">${ui('pin', 18)}<div><b>${esc(r.name)}</b><small>${esc(placeLabel(r))}</small></div></li>`)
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
  map.flyTo([lat, lon], zoom ?? Math.max(map.getZoom(), 8), { duration: 1.6 });
  if (marker) marker.setLatLng([lat, lon]);
  else marker = L.marker([lat, lon], { icon: markerIcon }).addTo(map);
  marker.bindTooltip(esc(place.name), { direction: 'top', offset: [0, -12] }).openTooltip();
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
  panel.classList.add('plain');
  body.innerHTML = `<div class="loading">
      <div class="skel" style="height:190px"></div>
      <div class="skel" style="height:56px"></div><div class="skel" style="height:56px"></div>
      <div class="skel" style="height:96px"></div></div>`;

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
    panel.classList.remove('plain');
  } catch {
    if (reqId !== wxRequest) return;
    body.innerHTML = `<div class="error">Could not load weather data for ${esc(place.name)}. Please try again.</div>`;
  }
}

const stat = (icon, label, value) =>
  `<div class="stat"><div class="ico-wrap">${ui(icon, 18)}</div><div><span>${label}</span><b>${value}</b></div></div>`;

function renderWeather(d, place) {
  const c = d.current;
  const tz = d.timezone_abbreviation || d.timezone;
  const speed = metric ? 'km/h' : 'mph';
  const precip = metric ? `${c.precipitation} mm` : `${c.precipitation} in`;
  // Visibility comes in meters or feet depending on the request; normalize to meters first
  const visM = c.visibility == null ? null : (d.current_units?.visibility === 'ft' ? c.visibility * 0.3048 : c.visibility);
  const vis = visM == null ? '–' : metric ? `${(visM / 1000).toFixed(1)} km` : `${(visM / 1609.34).toFixed(1)} mi`;
  const pressure = metric ? `${Math.round(c.pressure_msl)} hPa` : `${(c.pressure_msl * 0.02953).toFixed(2)} inHg`;
  const hi = Math.round(d.daily.temperature_2m_max[0]);
  const lo = Math.round(d.daily.temperature_2m_min[0]);

  // Next 24 hours starting from the current hour (location's local time)
  const startIdx = Math.max(0, d.hourly.time.findIndex((t) => t >= c.time.slice(0, 13)));
  const hours = d.hourly.time.slice(startIdx, startIdx + 24).map((t, k) => {
    const i = startIdx + k;
    const p = d.hourly.precipitation_probability[i];
    return `<div class="hour ${k === 0 ? 'now-h' : ''}">
      <span>${k === 0 ? 'Now' : clock(t, true)}</span>
      ${wx(d.hourly.weather_code[i], d.hourly.is_day[i], 34)}
      <b>${Math.round(d.hourly.temperature_2m[i])}°</b>
      <span class="pop">${p ? `${ui('droplet', 11)}${p}%` : ''}</span></div>`;
  }).join('');

  // 7-day list with temperature range bars on a shared scale
  const weekMin = Math.min(...d.daily.temperature_2m_min);
  const weekMax = Math.max(...d.daily.temperature_2m_max);
  const span = Math.max(1, weekMax - weekMin);
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const days = d.daily.time.map((t, i) => {
    const dt = new Date(t + 'T12:00');
    const md = MONTH_FIRST ? `${dt.getMonth() + 1}/${dt.getDate()}` : `${dt.getDate()}/${dt.getMonth() + 1}`;
    const p = d.daily.precipitation_probability_max[i];
    const mn = d.daily.temperature_2m_min[i];
    const mx = d.daily.temperature_2m_max[i];
    const left = ((mn - weekMin) / span) * 100;
    const width = Math.max(4, ((mx - mn) / span) * 100);
    return `<li class="day" title="${wmoText(d.daily.weather_code[i])}">
      <span class="dname">${i === 0 ? 'Today' : `${dayNames[dt.getDay()]} <small style="color:var(--ink-3)">${md}</small>`}</span>
      ${wx(d.daily.weather_code[i], 1, 30)}
      <span class="pop">${p ? `${ui('droplet', 11)}${p}%` : ''}</span>
      <span class="range"><span class="lo">${Math.round(mn)}°</span><span class="bar"><i style="left:${left}%;width:${width}%"></i></span><span class="hi">${Math.round(mx)}°</span></span>
    </li>`;
  }).join('');

  return `
    <div class="hero-card" style="--sky:${skyFor(c.weather_code, c.is_day)}">
      <div class="place-name">${esc(place.name)}</div>
      <div class="place-sub">${place.sub ? esc(place.sub) + ' · ' : ''}Local time ${clock(c.time)} ${esc(tz)}</div>
      <div class="now">
        <div class="temp">${Math.round(c.temperature_2m)}<sup>°${metric ? 'C' : 'F'}</sup></div>
        ${wx(c.weather_code, c.is_day, 96)}
      </div>
      <div class="now-meta">
        <div><div class="desc">${wmoText(c.weather_code)}</div><div class="feels">Feels like ${Math.round(c.apparent_temperature)}°</div></div>
        <div class="hilo">H ${hi}° &nbsp; L ${lo}°</div>
      </div>
    </div>
    <div class="stats">
      ${stat('droplet', 'Humidity', `${c.relative_humidity_2m}%`)}
      ${stat('wind', 'Wind', `${windDir(c.wind_direction_10m)} ${Math.round(c.wind_speed_10m)} ${speed}`)}
      ${stat('gust', 'Gusts', `${Math.round(c.wind_gusts_10m)} ${speed}`)}
      ${stat('rain', 'Precipitation', precip)}
      ${stat('cloud', 'Cloud cover', `${c.cloud_cover}%`)}
      ${stat('gauge', 'Pressure', pressure)}
      ${stat('eye', 'Visibility', vis)}
      ${stat('sun', 'UV index', d.daily.uv_index_max[0] ?? '–')}
      ${stat('sunrise', 'Sunrise', clock(d.daily.sunrise[0]))}
      ${stat('sunset', 'Sunset', clock(d.daily.sunset[0]))}
    </div>
    <div class="section-title">${ui('clock', 15)} Next 24 hours</div>
    <div class="hourly">${hours}</div>
    <div class="section-title">${ui('calendar', 15)} 7-day forecast</div>
    <ul class="daily">${days}</ul>`;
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
    timeLabel.textContent = 'Radar offline';
  }
}

function layerFor(i) {
  const f = frames[i];
  if (!layers[f.path]) {
    // color scheme 2, smoothing on, snow on. RainViewer radar goes up to zoom 7; above that it is upscaled.
    layers[f.path] = L.tileLayer(`${radarHost}${f.path}/256/{z}/{x}/{y}/2/1_1.png`, {
      opacity: 0, zIndex: 10, maxNativeZoom: 7, maxZoom: 19,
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
  const pct = frames.length > 1 ? (i / (frames.length - 1)) * 100 : 100;
  slider.style.background = `linear-gradient(90deg, var(--accent) ${pct}%, #e2e8f0 ${pct}%)`;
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
  timeLabel.textContent = `${t.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: USE_12H })}${isFuture ? ' · forecast' : ''}`;
}

function setPlayIcon(playing) {
  playBtn.innerHTML = ui(playing ? 'pause' : 'play', 16);
  playBtn.setAttribute('aria-label', playing ? 'Pause radar' : 'Play radar');
}
function stop() { clearInterval(playTimer); playTimer = null; setPlayIcon(false); }
playBtn.onclick = () => {
  if (playTimer) return stop();
  setPlayIcon(true);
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

// ---------- Start: ?q=city (from Home), #lat,lon,name (shared link), or the visitor's location ----------
const hash = decodeURIComponent(location.hash.slice(1));
const query = new URLSearchParams(location.search).get('q');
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
