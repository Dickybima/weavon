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
  if (typeof loadCityWeather === 'function') loadCityWeather(); // also re-renders the table in the new units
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

// ---------- Real-time station observations (US National Weather Service) ----------
// api.weather.gov is free, needs no key and allows browser requests. Readings come from
// the official weather station nearest to the place (usually an airport, updated about hourly).
const NWS_URL = 'https://api.weather.gov';
const OBS_MAX_AGE_MIN = 180; // ignore readings older than 3 hours
const stationCache = new Map(); // "lat,lon" -> { id, name }

async function nwsGet(path) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await fetch(NWS_URL + path, { headers: { Accept: 'application/geo+json' }, signal: ctrl.signal });
    if (!res.ok) throw new Error(`NWS ${res.status}`);
    return await res.json();
  } finally { clearTimeout(timer); }
}

// Rough box around the US (incl. Alaska, Hawaii, Puerto Rico); outside it we skip NWS entirely
const inUS = (lat, lon) => lat > 17 && lat < 72 && lon > -180 && lon < -64;

async function nearestStation(lat, lon) {
  const key = `${lat.toFixed(3)},${lon.toFixed(3)}`;
  if (stationCache.has(key)) return stationCache.get(key);
  const point = await nwsGet(`/points/${lat.toFixed(4)},${lon.toFixed(4)}`);
  const list = await nwsGet(new URL(point.properties.observationStations).pathname);
  const f = list.features && list.features[0];
  if (!f) throw new Error('No station');
  const st = { id: f.properties.stationIdentifier, name: f.properties.name };
  stationCache.set(key, st);
  return st;
}

// NWS describes the sky in words; map it to the WMO codes our icons use
function codeFromText(text) {
  const t = (text || '').toLowerCase();
  if (!t) return null;
  if (t.includes('thunder')) return 95;
  if (t.includes('freezing') || t.includes('sleet') || t.includes('ice pellets')) return 66;
  if (t.includes('snow')) return t.includes('heavy') ? 75 : t.includes('light') ? 71 : 73;
  if (t.includes('drizzle')) return 51;
  if (t.includes('shower')) return t.includes('heavy') ? 82 : 80;
  if (t.includes('rain')) return t.includes('heavy') ? 65 : t.includes('light') ? 61 : 63;
  if (t.includes('fog') || t.includes('mist') || t.includes('haze') || t.includes('smoke')) return 45;
  if (t.includes('overcast')) return 3;
  if (t.includes('mostly cloudy') || t.includes('partly') || t.includes('cloud')) return 2;
  if (t.includes('mostly clear') || t.includes('mostly sunny')) return 1;
  if (t.includes('clear') || t.includes('fair') || t.includes('sunny')) return 0;
  return null;
}

// Latest reading of a station, in SI units, or null if missing or too old
async function latestObs(st) {
  const data = await nwsGet(`/stations/${encodeURIComponent(st.id)}/observations/latest`);
  const p = data.properties || {};
  const time = new Date(p.timestamp);
  const ageMin = (Date.now() - time) / 60000;
  const v = (k) => (p[k] && p[k].value != null ? p[k].value : null);
  if (isNaN(ageMin) || ageMin > OBS_MAX_AGE_MIN || v('temperature') == null) return null;
  const icon = p.icon || '';
  return {
    stationId: st.id,
    stationName: p.stationName || st.name || st.id,
    time, ageMin: Math.max(0, Math.round(ageMin)),
    text: p.textDescription || '',
    code: codeFromText(p.textDescription),
    isDay: icon.includes('/night/') ? 0 : icon.includes('/day/') ? 1 : null,
    tempC: v('temperature'),
    feelsC: v('windChill') ?? v('heatIndex'),
    rh: v('relativeHumidity'),
    windKmh: v('windSpeed'),
    windDir: v('windDirection'),
    gustKmh: v('windGust'),
    pressurePa: v('seaLevelPressure') ?? v('barometricPressure'),
    visM: v('visibility'),
    precipMm: v('precipitationLastHour'),
  };
}

// Unit helpers for station data (SI in, display units out)
const tOut = (c) => (metric ? c : c * 9 / 5 + 32);
const sOut = (kmh) => (metric ? kmh : kmh / 1.609344);
const ago = (min) => (min < 1 ? 'just now' : min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ${min % 60} min ago`);

// ---------- US cities table (right side). A row works like a search result. ----------
// [name, state, lat, lon, NWS station]  stations are the official airport/city weather stations
const US_CITIES = [
  ['Albuquerque', 'New Mexico', 35.0844, -106.6504, 'KABQ'], ['Anchorage', 'Alaska', 61.2181, -149.9003, 'PANC'],
  ['Atlanta', 'Georgia', 33.749, -84.388, 'KATL'], ['Austin', 'Texas', 30.2672, -97.7431, 'KAUS'],
  ['Billings', 'Montana', 45.7833, -108.5007, 'KBIL'], ['Boise', 'Idaho', 43.615, -116.2023, 'KBOI'],
  ['Boston', 'Massachusetts', 42.3601, -71.0589, 'KBOS'], ['Buffalo', 'New York', 42.8864, -78.8784, 'KBUF'],
  ['Charlotte', 'North Carolina', 35.2271, -80.8431, 'KCLT'], ['Cheyenne', 'Wyoming', 41.14, -104.8202, 'KCYS'],
  ['Chicago', 'Illinois', 41.8781, -87.6298, 'KMDW'], ['Cleveland', 'Ohio', 41.4993, -81.6944, 'KCLE'],
  ['Dallas', 'Texas', 32.7767, -96.797, 'KDAL'], ['Denver', 'Colorado', 39.7392, -104.9903, 'KDEN'],
  ['Detroit', 'Michigan', 42.3314, -83.0458, 'KDTW'], ['El Paso', 'Texas', 31.7619, -106.485, 'KELP'],
  ['Fargo', 'North Dakota', 46.8772, -96.7898, 'KFAR'], ['Honolulu', 'Hawaii', 21.3069, -157.8583, 'PHNL'],
  ['Houston', 'Texas', 29.7604, -95.3698, 'KHOU'], ['Indianapolis', 'Indiana', 39.7684, -86.1581, 'KIND'],
  ['Jackson', 'Mississippi', 32.2988, -90.1848, 'KJAN'], ['Juneau', 'Alaska', 58.3019, -134.4197, 'PAJN'],
  ['Kansas City', 'Missouri', 39.0997, -94.5786, 'KMCI'], ['Las Vegas', 'Nevada', 36.1699, -115.1398, 'KLAS'],
  ['Little Rock', 'Arkansas', 34.7465, -92.2896, 'KLIT'], ['Los Angeles', 'California', 34.0522, -118.2437, 'KCQT'],
  ['Memphis', 'Tennessee', 35.1495, -90.049, 'KMEM'], ['Miami', 'Florida', 25.7617, -80.1918, 'KMIA'],
  ['Milwaukee', 'Wisconsin', 43.0389, -87.9065, 'KMKE'], ['Minneapolis', 'Minnesota', 44.9778, -93.265, 'KMSP'],
  ['Nashville', 'Tennessee', 36.1627, -86.7816, 'KBNA'], ['New Orleans', 'Louisiana', 29.9511, -90.0715, 'KMSY'],
  ['New York', 'New York', 40.7128, -74.006, 'KNYC'], ['Oklahoma City', 'Oklahoma', 35.4676, -97.5164, 'KOKC'],
  ['Omaha', 'Nebraska', 41.2565, -95.9345, 'KOMA'], ['Orlando', 'Florida', 28.5383, -81.3792, 'KMCO'],
  ['Philadelphia', 'Pennsylvania', 39.9526, -75.1652, 'KPHL'], ['Phoenix', 'Arizona', 33.4484, -112.074, 'KPHX'],
  ['Pittsburgh', 'Pennsylvania', 40.4406, -79.9959, 'KPIT'], ['Portland', 'Maine', 43.6591, -70.2568, 'KPWM'],
  ['Portland', 'Oregon', 45.5152, -122.6784, 'KPDX'], ['Raleigh', 'North Carolina', 35.7796, -78.6382, 'KRDU'],
  ['Sacramento', 'California', 38.5816, -121.4944, 'KSAC'], ['Salt Lake City', 'Utah', 40.7608, -111.891, 'KSLC'],
  ['San Antonio', 'Texas', 29.4241, -98.4936, 'KSAT'], ['San Diego', 'California', 32.7157, -117.1611, 'KSAN'],
  ['San Francisco', 'California', 37.7749, -122.4194, 'KSFO'], ['Seattle', 'Washington', 47.6062, -122.3321, 'KSEA'],
  ['St. Louis', 'Missouri', 38.627, -90.1994, 'KSTL'], ['Tampa', 'Florida', 27.9506, -82.4572, 'KTPA'],
  ['Tucson', 'Arizona', 32.2226, -110.9747, 'KTUS'], ['Washington', 'District of Columbia', 38.9072, -77.0369, 'KDCA'],
];
const cityPanel = document.getElementById('cities');
const cityList = document.getElementById('city-list');
const cityFilter = document.getElementById('city-filter');
let cityNow = []; // model values { temperature_2m, weather_code, is_day } per city, same order as US_CITIES
let cityObs = []; // real-time station readings per city (null where unavailable)
let activeCity = -1;

function renderCities() {
  const q = cityFilter.value.trim().toLowerCase();
  const rows = US_CITIES.map(([name, state], i) => {
    if (q && !`${name} ${state}`.toLowerCase().includes(q)) return '';
    const c = cityNow[i];
    const o = cityObs[i];
    const temp = o ? tOut(o.tempC) : c ? c.temperature_2m : null;
    const code = o && o.code != null ? o.code : c ? c.weather_code : null;
    const day = o && o.isDay != null ? o.isDay : c ? c.is_day : 1;
    const tip = o ? `${o.stationId}: ${o.text || 'observed'} ${ago(o.ageMin)}` : 'Model estimate';
    return `<li><button type="button" data-i="${i}" class="${i === activeCity ? 'active' : ''}" title="${esc(tip)}">
      <span class="c-name"><b>${esc(name)}</b><small>${esc(state)}</small></span>
      ${code != null ? wx(code, day, 26) : '<span class="c-wx"></span>'}
      <span class="c-temp${o ? ' live' : ''}">${temp != null ? Math.round(temp) + '°' : '–'}</span>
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

// Real-time readings for every city, a few requests at a time to go easy on the NWS servers
async function loadCityObs() {
  const results = new Array(US_CITIES.length).fill(null);
  let next = 0;
  async function worker() {
    while (next < US_CITIES.length) {
      const i = next++;
      const [, , , , id] = US_CITIES[i];
      try { results[i] = await latestObs({ id, name: id }); } catch { results[i] = null; }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  cityObs = results;
  const live = results.filter(Boolean).length;
  document.getElementById('cities-note').textContent = live
    ? `Live station readings · NWS · ${live}/${US_CITIES.length} stations · ${new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: USE_12H })}`
    : 'Model estimates · Open-Meteo';
  renderCities();
}

cityList.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-i]');
  if (btn) pickCity(+btn.dataset.i);
});
// Select a row of the US table: fly there with its own NWS station and start the radar
function pickCity(i) {
  const [name, state, lat, lon, id] = US_CITIES[i];
  activeCity = i;
  renderCities();
  input.value = name;
  goTo(lat, lon, { name, sub: `${state}, United States`, station: { id, name: id } }, 8);
  playRadar();
  if (matchMedia('(max-width: 720px)').matches) cityPanel.classList.remove('open');
}
cityFilter.addEventListener('input', renderCities);
document.getElementById('cities-btn').onclick = () => cityPanel.classList.toggle('open');
document.getElementById('cities-close').onclick = () => cityPanel.classList.remove('open');
renderCities();
loadCityWeather();
loadCityObs();
setInterval(loadCityWeather, 15 * 60 * 1000);
setInterval(loadCityObs, 10 * 60 * 1000);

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

  // Real-time reading from the nearest US station (falls back to model data if unavailable)
  const obsPromise = place.station || inUS(lat, lon)
    ? (place.station ? Promise.resolve(place.station) : nearestStation(lat, lon)).then(latestObs).catch(() => null)
    : Promise.resolve(null);

  try {
    const res = await fetch(`${WX_URL}?${params}`);
    if (!res.ok) throw new Error();
    const d = await res.json();
    const obs = await obsPromise;
    if (reqId !== wxRequest) return; // a newer request has started
    body.innerHTML = renderWeather(d, place, obs);
  } catch {
    if (reqId !== wxRequest) return;
    body.innerHTML = `<div class="error">Could not load weather data for ${esc(place.name)}. Please try again.</div>`;
  }
}

const stat = (icon, label, value) =>
  `<div class="stat"><div class="ico-wrap">${ui(icon, 18)}</div><div><span>${label}</span><b>${value}</b></div></div>`;

function renderWeather(d, place, obs) {
  const c = d.current;
  const tz = d.timezone_abbreviation || d.timezone;
  const speed = metric ? 'km/h' : 'mph';
  const o = obs || {};
  const has = (k) => o[k] != null;

  // "Now" values: station reading where available, otherwise the model value
  const now = {
    temp: has('tempC') ? tOut(o.tempC) : c.temperature_2m,
    feels: has('feelsC') ? tOut(o.feelsC) : has('tempC') ? tOut(o.tempC) : c.apparent_temperature,
    rh: has('rh') ? Math.round(o.rh) : c.relative_humidity_2m,
    windDir: has('windDir') ? o.windDir : c.wind_direction_10m,
    wind: has('windKmh') ? sOut(o.windKmh) : c.wind_speed_10m,
    gust: has('gustKmh') ? sOut(o.gustKmh) : has('windKmh') ? sOut(o.windKmh) : c.wind_gusts_10m,
    code: has('code') ? o.code : c.weather_code,
    isDay: has('isDay') ? o.isDay : c.is_day,
    text: o.text || wmoText(c.weather_code),
  };
  const precipLabel = has('precipMm') ? 'Precip (last hour)' : 'Precipitation';
  const precip = has('precipMm')
    ? (metric ? `${o.precipMm.toFixed(1)} mm` : `${(o.precipMm / 25.4).toFixed(2)} in`)
    : (metric ? `${c.precipitation} mm` : `${c.precipitation} in`);
  // Visibility: station meters, or model meters/feet depending on the request
  const visM = has('visM') ? o.visM : c.visibility == null ? null : (d.current_units?.visibility === 'ft' ? c.visibility * 0.3048 : c.visibility);
  const vis = visM == null ? '–' : metric ? `${(visM / 1000).toFixed(1)} km` : `${(visM / 1609.34).toFixed(1)} mi`;
  const hPa = has('pressurePa') ? o.pressurePa / 100 : c.pressure_msl;
  const pressure = metric ? `${Math.round(hPa)} hPa` : `${(hPa * 0.02953).toFixed(2)} inHg`;
  const source = obs
    ? `<div class="source live" title="${esc(o.stationName)}"><span class="dot"></span>Live · observed ${ago(o.ageMin)} at ${esc(o.stationId)}${o.stationName !== o.stationId ? ` (${esc(o.stationName)})` : ''} · NWS</div>`
    : `<div class="source"><span class="dot"></span>Model estimate · Open-Meteo, updated every 15 min</div>`;
  const hi = Math.round(d.daily.temperature_2m_max[0]);
  const lo = Math.round(d.daily.temperature_2m_min[0]);

  // Next 24 hours starting from the current hour (location's local time)
  const startIdx = Math.max(0, d.hourly.time.findIndex((t) => t >= c.time.slice(0, 13)));
  const hours = d.hourly.time.slice(startIdx, startIdx + 24).map((t, k) => {
    const i = startIdx + k;
    const p = d.hourly.precipitation_probability[i];
    return `<div class="hour ${k === 0 ? 'now-h' : ''}">
      <span>${k === 0 ? 'Now' : clock(t, true)}</span>
      ${k === 0 ? wx(now.code, now.isDay, 34) : wx(d.hourly.weather_code[i], d.hourly.is_day[i], 34)}
      <b>${Math.round(k === 0 ? now.temp : d.hourly.temperature_2m[i])}°</b>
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
    <div class="hero-card" style="--tint:${skyFor(now.code, now.isDay)}">
      <div class="place-name">${esc(place.name)}</div>
      <div class="place-sub">${place.sub ? esc(place.sub) + ' · ' : ''}Local time ${clock(c.time)} ${esc(tz)}</div>
      <div class="now">
        <div class="temp">${Math.round(now.temp)}<sup>°${metric ? 'C' : 'F'}</sup></div>
        ${wx(now.code, now.isDay, 96)}
      </div>
      <div class="now-meta">
        <div><div class="desc">${esc(now.text)}</div><div class="feels">Feels like ${Math.round(now.feels)}°</div></div>
        <div class="hilo">H ${hi}° &nbsp; L ${lo}°</div>
      </div>
      ${source}
    </div>
    <div class="stats">
      ${stat('droplet', 'Humidity', `${now.rh}%`)}
      ${stat('wind', 'Wind', now.wind < 1 ? 'Calm' : `${now.windDir == null ? '' : windDir(now.windDir) + ' '}${Math.round(now.wind)} ${speed}`)}
      ${stat('gust', 'Gusts', `${Math.round(now.gust)} ${speed}`)}
      ${stat('rain', precipLabel, precip)}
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
// Links from the Home footer: ?us=City (a row of the US table), ?cities=1 (open the table), ?search=1 (focus search)
const hash = decodeURIComponent(location.hash.slice(1));
const urlParams = new URLSearchParams(location.search);
const query = urlParams.get('q');
const wantLocate = urlParams.get('locate') === '1'; // from Home "my location" button
const usCity = (urlParams.get('us') || '').toLowerCase();
const usIndex = usCity ? US_CITIES.findIndex(([name]) => name.toLowerCase() === usCity) : -1;
if (urlParams.get('cities') === '1') {
  history.replaceState(null, '', location.pathname);
  cityPanel.classList.add('open');
  if (!matchMedia('(pointer: coarse)').matches) cityFilter.focus();
}
if (urlParams.get('search') === '1') {
  history.replaceState(null, '', location.pathname);
  input.focus();
}
if (usIndex >= 0) {
  pickCity(usIndex);
} else if (query || usCity) {
  const q = query || urlParams.get('us');
  input.value = q;
  geocode(q)
    .then((r) => (r.length ? choose(r[0]) : toast(`No results for "${q}"`)))
    .catch(() => toast('Search failed. Check your internet connection.'));
} else if (wantLocate) {
  history.replaceState(null, '', location.pathname);
  locate();
} else if (hash) {
  const [lat, lon, ...name] = hash.split(',');
  if (!isNaN(+lat) && !isNaN(+lon)) goTo(+lat, +lon, { name: name.join(',') || `${lat}, ${lon}`, sub: '' }, 10);
} else if (navigator.permissions) {
  // Show the visitor's own weather on open, but only if they already allowed location
  // before (never pops up a permission prompt on page load).
  navigator.permissions.query({ name: 'geolocation' }).then((p) => p.state === 'granted' && locate(true)).catch(() => {});
}
