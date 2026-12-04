// Weavon — World Weather Radar Agent
// Map: Leaflet + OpenStreetMap | Radar: RainViewer | Geocoding & weather: Open-Meteo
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
// Standard OpenStreetMap tiles (free, no API key)
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19, className: 'basemap',
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors | Radar &copy; RainViewer | Weather &copy; Open-Meteo',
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
  if (typeof loadCityWeather === 'function') loadCityWeather();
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

// A faint tint in the weather card hints at the sky (kept subtle on the black theme)
function skyFor(code, isDay) {
  if (!isDay) return 'rgba(129, 140, 248, .16)';
  return {
    clear: 'rgba(251, 191, 36, .16)', partly: 'rgba(56, 189, 248, .14)', cloudy: 'rgba(161, 161, 170, .12)',
    fog: 'rgba(161, 161, 170, .12)', drizzle: 'rgba(56, 189, 248, .16)', rain: 'rgba(56, 189, 248, .2)',
    snow: 'rgba(186, 230, 253, .16)', storm: 'rgba(250, 204, 21, .14)',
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
  goTo(r.latitude, r.longitude, { name: r.name, sub: placeLabel(r) }, 8);
  playRadar();
  if (activeCity !== -1) { activeCity = -1; renderCities(); }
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

// ---------- US cities table (right side). A row works like a search result. ----------
const US_CITIES = [
  ['Albuquerque', 'New Mexico', 35.0844, -106.6504], ['Anchorage', 'Alaska', 61.2181, -149.9003],
  ['Atlanta', 'Georgia', 33.749, -84.388], ['Austin', 'Texas', 30.2672, -97.7431],
  ['Billings', 'Montana', 45.7833, -108.5007], ['Boise', 'Idaho', 43.615, -116.2023],
  ['Boston', 'Massachusetts', 42.3601, -71.0589], ['Buffalo', 'New York', 42.8864, -78.8784],
  ['Charlotte', 'North Carolina', 35.2271, -80.8431], ['Cheyenne', 'Wyoming', 41.14, -104.8202],
  ['Chicago', 'Illinois', 41.8781, -87.6298], ['Cleveland', 'Ohio', 41.4993, -81.6944],
  ['Dallas', 'Texas', 32.7767, -96.797], ['Denver', 'Colorado', 39.7392, -104.9903],
  ['Detroit', 'Michigan', 42.3314, -83.0458], ['El Paso', 'Texas', 31.7619, -106.485],
  ['Fargo', 'North Dakota', 46.8772, -96.7898], ['Honolulu', 'Hawaii', 21.3069, -157.8583],
  ['Houston', 'Texas', 29.7604, -95.3698], ['Indianapolis', 'Indiana', 39.7684, -86.1581],
  ['Jackson', 'Mississippi', 32.2988, -90.1848], ['Juneau', 'Alaska', 58.3019, -134.4197],
  ['Kansas City', 'Missouri', 39.0997, -94.5786], ['Las Vegas', 'Nevada', 36.1699, -115.1398],
  ['Little Rock', 'Arkansas', 34.7465, -92.2896], ['Los Angeles', 'California', 34.0522, -118.2437],
  ['Memphis', 'Tennessee', 35.1495, -90.049], ['Miami', 'Florida', 25.7617, -80.1918],
  ['Milwaukee', 'Wisconsin', 43.0389, -87.9065], ['Minneapolis', 'Minnesota', 44.9778, -93.265],
  ['Nashville', 'Tennessee', 36.1627, -86.7816], ['New Orleans', 'Louisiana', 29.9511, -90.0715],
  ['New York', 'New York', 40.7128, -74.006], ['Oklahoma City', 'Oklahoma', 35.4676, -97.5164],
  ['Omaha', 'Nebraska', 41.2565, -95.9345], ['Orlando', 'Florida', 28.5383, -81.3792],
  ['Philadelphia', 'Pennsylvania', 39.9526, -75.1652], ['Phoenix', 'Arizona', 33.4484, -112.074],
  ['Pittsburgh', 'Pennsylvania', 40.4406, -79.9959], ['Portland', 'Maine', 43.6591, -70.2568],
  ['Portland', 'Oregon', 45.5152, -122.6784], ['Raleigh', 'North Carolina', 35.7796, -78.6382],
  ['Sacramento', 'California', 38.5816, -121.4944], ['Salt Lake City', 'Utah', 40.7608, -111.891],
  ['San Antonio', 'Texas', 29.4241, -98.4936], ['San Diego', 'California', 32.7157, -117.1611],
  ['San Francisco', 'California', 37.7749, -122.4194], ['Seattle', 'Washington', 47.6062, -122.3321],
  ['St. Louis', 'Missouri', 38.627, -90.1994], ['Tampa', 'Florida', 27.9506, -82.4572],
  ['Tucson', 'Arizona', 32.2226, -110.9747], ['Washington', 'District of Columbia', 38.9072, -77.0369],
];
const cityPanel = document.getElementById('cities');
const cityList = document.getElementById('city-list');
const cityFilter = document.getElementById('city-filter');
let cityNow = []; // current { temperature_2m, weather_code, is_day } per city, same order as US_CITIES
let activeCity = -1;

function renderCities() {
  const q = cityFilter.value.trim().toLowerCase();
  const rows = US_CITIES.map(([name, state], i) => {
    if (q && !`${name} ${state}`.toLowerCase().includes(q)) return '';
    const c = cityNow[i];
    return `<li><button type="button" data-i="${i}" class="${i === activeCity ? 'active' : ''}">
      <span class="c-name"><b>${esc(name)}</b><small>${esc(state)}</small></span>
      ${c ? wx(c.weather_code, c.is_day, 26) : '<span class="c-wx"></span>'}
      <span class="c-temp">${c ? Math.round(c.temperature_2m) + '°' : '–'}</span>
    </button></li>`;
  }).join('');
  cityList.innerHTML = rows || '<li class="c-empty">No matching city</li>';
}

// One request for every city's current conditions (Open-Meteo accepts lists of coordinates)
async function loadCityWeather() {
  const params = new URLSearchParams({
    latitude: US_CITIES.map((c) => c[2]).join(','),
    longitude: US_CITIES.map((c) => c[3]).join(','),
    current: 'temperature_2m,weather_code,is_day',
    temperature_unit: metric ? 'celsius' : 'fahrenheit',
    timezone: 'auto',
  });
  try {
    const res = await fetch(`${WX_URL}?${params}`);
    if (!res.ok) throw new Error();
    const data = await res.json();
    cityNow = (Array.isArray(data) ? data : [data]).map((d) => d.current);
  } catch { /* the table still works without temperatures */ }
  renderCities();
}

cityList.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-i]');
  if (!btn) return;
  const i = +btn.dataset.i;
  const [name, state, lat, lon] = US_CITIES[i];
  activeCity = i;
  renderCities();
  input.value = name;
  goTo(lat, lon, { name, sub: `${state}, United States` }, 8);
  playRadar();
  if (matchMedia('(max-width: 720px)').matches) cityPanel.classList.remove('open');
});
cityFilter.addEventListener('input', renderCities);
document.getElementById('cities-btn').onclick = () => cityPanel.classList.toggle('open');
document.getElementById('cities-close').onclick = () => cityPanel.classList.remove('open');
renderCities();
loadCityWeather();
setInterval(loadCityWeather, 15 * 60 * 1000);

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
      <span class="dname">${i === 0 ? 'Today' : `${dayNames[dt.getDay()]} <small>${md}</small>`}</span>
      ${wx(d.daily.weather_code[i], 1, 30)}
      <span class="pop">${p ? `${ui('droplet', 11)}${p}%` : ''}</span>
      <span class="range"><span class="lo">${Math.round(mn)}°</span><span class="bar"><i style="left:${left}%;width:${width}%"></i></span><span class="hi">${Math.round(mx)}°</span></span>
    </li>`;
  }).join('');

  return `
    <div class="hero-card" style="--tint:${skyFor(c.weather_code, c.is_day)}">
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
  slider.style.background = `linear-gradient(90deg, var(--accent) ${pct}%, #2a2a2a ${pct}%)`;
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
// Start the radar animation (used when a place is picked from search or a city label)
function playRadar() {
  if (!showBox.checked) { showBox.checked = true; showFrame(frameIdx); }
  if (!playTimer) { setPlayIcon(true); playTimer = setInterval(() => showFrame(frameIdx + 1), 700); }
}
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
