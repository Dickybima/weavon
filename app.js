// Weavon — Radar Cuaca Dunia
// Peta: Leaflet + OpenStreetMap | Radar: RainViewer | Geocoding & cuaca: Open-Meteo
// Semua layanan gratis dan tidak butuh API key.

const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const WX_URL = 'https://api.open-meteo.com/v1/forecast';
const RADAR_URL = 'https://api.rainviewer.com/public/weather-maps.json';

// ---------- Peta ----------
const map = L.map('map', { zoomControl: false, worldCopyJump: true }).setView([10, 20], 3);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 18,
  attribution: '&copy; OpenStreetMap contributors | Radar &copy; RainViewer | Cuaca &copy; Open-Meteo',
}).addTo(map);
L.control.zoom({ position: 'bottomright' }).addTo(map);

let marker = null;

// ---------- Kode cuaca WMO -> teks & ikon ----------
const WMO = {
  0: ['Cerah', '☀️', '🌙'], 1: ['Cerah berawan', '🌤️', '🌙'], 2: ['Berawan sebagian', '⛅', '☁️'],
  3: ['Mendung', '☁️', '☁️'], 45: ['Berkabut', '🌫️'], 48: ['Kabut beku', '🌫️'],
  51: ['Gerimis ringan', '🌦️'], 53: ['Gerimis', '🌦️'], 55: ['Gerimis lebat', '🌧️'],
  56: ['Gerimis beku', '🌧️'], 57: ['Gerimis beku lebat', '🌧️'],
  61: ['Hujan ringan', '🌦️'], 63: ['Hujan sedang', '🌧️'], 65: ['Hujan lebat', '🌧️'],
  66: ['Hujan beku', '🌧️'], 67: ['Hujan beku lebat', '🌧️'],
  71: ['Salju ringan', '🌨️'], 73: ['Salju', '🌨️'], 75: ['Salju lebat', '❄️'], 77: ['Butiran salju', '🌨️'],
  80: ['Hujan lokal ringan', '🌦️'], 81: ['Hujan lokal', '🌧️'], 82: ['Hujan lokal deras', '⛈️'],
  85: ['Hujan salju', '🌨️'], 86: ['Hujan salju lebat', '❄️'],
  95: ['Badai petir', '⛈️'], 96: ['Badai petir + es', '⛈️'], 99: ['Badai petir + es lebat', '⛈️'],
};
function wmo(code, isDay = 1) {
  const w = WMO[code] || ['Tidak diketahui', '❓'];
  return { text: w[0], icon: !isDay && w[2] ? w[2] : w[1] };
}
function windDir(deg) {
  const dirs = ['U', 'TL', 'T', 'Tg', 'S', 'BD', 'B', 'BL'];
  return dirs[Math.round(deg / 45) % 8];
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

// ---------- Pencarian kota ----------
const form = document.getElementById('search-form');
const input = document.getElementById('search-input');
const list = document.getElementById('suggestions');
let results = [];
let activeIdx = -1;
let debounce;

async function geocode(q) {
  const url = `${GEO_URL}?name=${encodeURIComponent(q)}&count=8&language=id&format=json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Geocoding gagal');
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
    } catch { /* abaikan, user bisa tekan Enter */ }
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
    if (!r.length) return toast(`Lokasi "${q}" tidak ditemukan`);
    choose(r[0]);
  } catch {
    toast('Gagal mencari lokasi. Periksa koneksi internet.');
  }
});

function choose(r) {
  list.hidden = true;
  input.value = r.name;
  input.blur();
  goTo(r.latitude, r.longitude, { name: r.name, sub: placeLabel(r) }, 10);
}

// ---------- Pindah ke lokasi + detail cuaca ----------
function goTo(lat, lon, place, zoom) {
  map.flyTo([lat, lon], zoom ?? Math.max(map.getZoom(), 8), { duration: 1.5 });
  if (marker) marker.setLatLng([lat, lon]);
  else marker = L.marker([lat, lon]).addTo(map);
  marker.bindTooltip(place.name).openTooltip();
  showWeather(lat, lon, place);
  history.replaceState(null, '', `#${lat.toFixed(4)},${lon.toFixed(4)},${encodeURIComponent(place.name)}`);
}

map.on('click', (e) => {
  const { lat, lng } = e.latlng.wrap();
  goTo(lat, lng, { name: `${lat.toFixed(3)}, ${lng.toFixed(3)}`, sub: 'Titik yang dipilih di peta' }, map.getZoom());
});

const panel = document.getElementById('panel');
const body = document.getElementById('panel-body');
document.getElementById('panel-close').onclick = () => (panel.hidden = true);
let wxRequest = 0;

async function showWeather(lat, lon, place) {
  const reqId = ++wxRequest;
  panel.hidden = false;
  body.innerHTML = `<div class="place-name">${esc(place.name)}</div><div class="place-sub">${esc(place.sub)}</div><div class="loading">Memuat cuaca…</div>`;

  const params = new URLSearchParams({
    latitude: lat, longitude: lon, timezone: 'auto', forecast_days: 7, wind_speed_unit: 'kmh',
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,visibility',
    hourly: 'temperature_2m,precipitation_probability,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,sunrise,sunset,uv_index_max',
  });

  try {
    const res = await fetch(`${WX_URL}?${params}`);
    if (!res.ok) throw new Error();
    const d = await res.json();
    if (reqId !== wxRequest) return; // sudah ada permintaan lebih baru
    body.innerHTML = renderWeather(d, place);
  } catch {
    if (reqId !== wxRequest) return;
    body.querySelector('.loading').textContent = 'Gagal memuat data cuaca. Coba lagi.';
  }
}

function renderWeather(d, place) {
  const c = d.current;
  const now = wmo(c.weather_code, c.is_day);
  const localTime = c.time.slice(11, 16);
  const tz = d.timezone_abbreviation || d.timezone;

  // 24 jam ke depan mulai dari jam sekarang (waktu lokal lokasi)
  const startIdx = Math.max(0, d.hourly.time.findIndex((t) => t >= c.time.slice(0, 13)));
  const hours = d.hourly.time.slice(startIdx, startIdx + 24).map((t, k) => {
    const i = startIdx + k;
    const w = wmo(d.hourly.weather_code[i], d.hourly.is_day[i]);
    const p = d.hourly.precipitation_probability[i];
    return `<div><div>${t.slice(11, 16)}</div><div class="i" title="${w.text}">${w.icon}</div><b>${Math.round(d.hourly.temperature_2m[i])}°</b>${p != null ? `<div class="rain">💧${p}%</div>` : ''}</div>`;
  }).join('');

  const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const days = d.daily.time.map((t, i) => {
    const w = wmo(d.daily.weather_code[i]);
    const label = i === 0 ? 'Hari ini' : `${dayNames[new Date(t + 'T12:00').getDay()]} ${t.slice(8, 10)}/${t.slice(5, 7)}`;
    const p = d.daily.precipitation_probability_max[i];
    return `<tr><td>${label}</td><td title="${w.text}">${w.icon}</td><td class="rain">${p != null ? `💧${p}%` : ''}</td><td><b>${Math.round(d.daily.temperature_2m_max[i])}°</b> / ${Math.round(d.daily.temperature_2m_min[i])}°</td></tr>`;
  }).join('');

  const vis = c.visibility != null ? `${(c.visibility / 1000).toFixed(1)} km` : '–';

  return `
    <div class="place-name">${esc(place.name)}</div>
    <div class="place-sub">${esc(place.sub)} · ${d.latitude.toFixed(2)}, ${d.longitude.toFixed(2)} · Jam lokal ${localTime} ${esc(tz)}</div>
    <div class="now">
      <div class="icon">${now.icon}</div>
      <div>
        <div class="temp">${Math.round(c.temperature_2m)}°C</div>
        <div class="desc">${now.text}</div>
        <div class="feels">Terasa ${Math.round(c.apparent_temperature)}°C</div>
      </div>
    </div>
    <div class="grid">
      <div>💧 Kelembapan<b>${c.relative_humidity_2m}%</b></div>
      <div>🌬️ Angin<b>${Math.round(c.wind_speed_10m)} km/j ${windDir(c.wind_direction_10m)}</b></div>
      <div>💨 Hembusan<b>${Math.round(c.wind_gusts_10m)} km/j</b></div>
      <div>🌧️ Curah hujan<b>${c.precipitation} mm</b></div>
      <div>☁️ Tutupan awan<b>${c.cloud_cover}%</b></div>
      <div>🧭 Tekanan<b>${Math.round(c.pressure_msl)} hPa</b></div>
      <div>👁️ Jarak pandang<b>${vis}</b></div>
      <div>🔆 Indeks UV<b>${d.daily.uv_index_max[0] ?? '–'}</b></div>
      <div>🌅 Terbit<b>${d.daily.sunrise[0].slice(11, 16)}</b></div>
      <div>🌇 Terbenam<b>${d.daily.sunset[0].slice(11, 16)}</b></div>
    </div>
    <h3>24 jam ke depan</h3>
    <div class="hourly">${hours}</div>
    <h3>7 hari ke depan</h3>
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
    // tampilkan frame terbaru dari data "past" (paling dekat dengan sekarang)
    showFrame((data.radar.past || frames).length - 1);
  } catch {
    timeLabel.textContent = 'Radar tidak tersedia';
  }
}

function layerFor(i) {
  const f = frames[i];
  if (!layers[f.path]) {
    // color scheme 2, smooth 1, snow 1. Radar RainViewer hanya sampai zoom 7, di atas itu diperbesar.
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
  // pre-load frame berikutnya supaya animasi mulus
  const next = layerFor((i + 1) % frames.length);
  if (showBox.checked && !map.hasLayer(next)) next.addTo(map);

  const t = new Date(frames[i].time * 1000);
  const isFuture = frames[i].time * 1000 > Date.now();
  timeLabel.textContent = `${t.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}${isFuture ? ' (prakiraan)' : ''}`;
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
setInterval(() => { // perbarui daftar frame radar tiap 10 menit
  stop();
  Object.values(layers).forEach((l) => map.removeLayer(l));
  layers = {};
  loadRadar();
}, 10 * 60 * 1000);

// ---------- Buka lokasi dari URL (#lat,lon,nama) agar bisa dibagikan ----------
const hash = decodeURIComponent(location.hash.slice(1));
if (hash) {
  const [lat, lon, ...name] = hash.split(',');
  if (!isNaN(+lat) && !isNaN(+lon)) goTo(+lat, +lon, { name: name.join(',') || `${lat}, ${lon}`, sub: '' }, 10);
}
