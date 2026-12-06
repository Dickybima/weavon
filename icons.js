// Weavon icon set: line icons for the UI and colored weather illustrations (no emoji).
(function () {
  const UI = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    locate: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
    play: '<path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" fill="currentColor" stroke="none"/>',
    pause: '<rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    droplet: '<path d="M12 3.5s6 6.3 6 10.8a6 6 0 0 1-12 0C6 9.8 12 3.5 12 3.5z"/>',
    wind: '<path d="M3 9h10.5a3 3 0 1 0-3-3"/><path d="M3 13h15a3 3 0 1 1-3 3"/><path d="M3 17h6"/>',
    gust: '<path d="M3 8h8a2.5 2.5 0 1 0-2.5-2.5"/><path d="M3 12h14a3 3 0 1 1-3 3"/><path d="M3 16h5M6 20h4"/>',
    rain: '<path d="M7 15a4.5 4.5 0 1 1 .9-8.9A5.5 5.5 0 0 1 18 8.5a3.3 3.3 0 0 1 0 6.5z"/><path d="M8 18.5l-1 2M12 18.5l-1 2M16 18.5l-1 2"/>',
    cloud: '<path d="M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19 10a4 4 0 0 1 0 8z"/>',
    gauge: '<path d="M4.5 18a8.5 8.5 0 1 1 15 0"/><path d="m12 15 3.5-5"/><circle cx="12" cy="15.5" r="1.3" fill="currentColor"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
    sunrise: '<path d="M3 19h18M6.5 15.5a5.5 5.5 0 0 1 11 0"/><path d="M12 3v6M9 6l3-3 3 3"/>',
    sunset: '<path d="M3 19h18M6.5 15.5a5.5 5.5 0 0 1 11 0"/><path d="M12 9V3M9 6l3 3 3-3"/>',
    thermo: '<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    pin: '<path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l6.4-6.4"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2" fill="currentColor"/><circle cx="4.5" cy="12" r="1.2" fill="currentColor"/><circle cx="4.5" cy="18" r="1.2" fill="currentColor"/>',
    home: '<path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
    x: '<path d="M17.8 3h3.1l-6.8 7.7L22 21h-6.2l-4.9-6.3L5.3 21H2.2l7.3-8.3L2 3h6.4l4.4 5.8zm-1.1 16.2h1.7L7.4 4.7H5.6z" fill="currentColor" stroke="none"/>',
    shield: '<path d="M12 3 5 6v5.5c0 4.4 3 8.3 7 9.5 4-1.2 7-5.1 7-9.5V6z"/><path d="m9 12 2 2 4-4"/>',
  };

  function ui(name, size = 20, extra = '') {
    return `<svg class="ico ${extra}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${UI[name] || ''}</svg>`;
  }

  // Brand mark: radar scope on black, sweep in the accent color
  function logo(size = 30) {
    const id = 'lg' + Math.random().toString(36).slice(2, 7);
    return `<svg class="logo-mark" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
      <defs><linearGradient id="${id}" x1="16" y1="16" x2="26" y2="8" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#38bdf8" stop-opacity=".15"/><stop offset="1" stop-color="#38bdf8"/></linearGradient></defs>
      <rect x=".5" y=".5" width="31" height="31" rx="9" fill="#0a0a0a" stroke="#2a2a2a"/>
      <circle cx="16" cy="16" r="9.5" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="1.3"/>
      <circle cx="16" cy="16" r="5" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.3"/>
      <path d="M16 16 L22.7 9.3 A9.5 9.5 0 0 1 25.5 16 Z" fill="url(#${id})"/>
      <circle cx="21.5" cy="12.6" r="1.3" fill="#38bdf8"/>
      <circle cx="16" cy="16" r="1.6" fill="#fff"/></svg>`;
  }

  // ---- Weather illustrations (64x64) ----
  const C = { sun: '#fbbf24', sunRay: '#f59e0b', moon: '#e5e7eb', cloud: '#e5e7eb', cloudLine: '#9ca3af', dark: '#6b7280', darkLine: '#9ca3af', rain: '#38bdf8', snow: '#bae6fd', bolt: '#facc15' };
  const sunG = (x, y, r) => `<g stroke="${C.sunRay}" stroke-width="2.6" stroke-linecap="round">${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
    const rad = (a * Math.PI) / 180, r1 = r + 4, r2 = r + 8;
    return `<line x1="${(x + Math.cos(rad) * r1).toFixed(1)}" y1="${(y + Math.sin(rad) * r1).toFixed(1)}" x2="${(x + Math.cos(rad) * r2).toFixed(1)}" y2="${(y + Math.sin(rad) * r2).toFixed(1)}"/>`;
  }).join('')}</g><circle cx="${x}" cy="${y}" r="${r}" fill="${C.sun}"/>`;
  const moonG = (x, y, r) => `<path d="M${x + r * 0.35} ${y - r} A${r} ${r} 0 1 0 ${x + r} ${y + r * 0.45} A${r * 0.8} ${r * 0.8} 0 0 1 ${x + r * 0.35} ${y - r}z" fill="${C.moon}"/>`;
  const cloudG = (dy = 0, dark = false) => `<path transform="translate(0 ${dy})" d="M19 50h27a10.5 10.5 0 0 0 1.6-20.9A15 15 0 0 0 19.7 31.2 9.5 9.5 0 0 0 19 50z" fill="${dark ? C.dark : C.cloud}" stroke="${dark ? C.darkLine : C.cloudLine}" stroke-width="2"/>`;
  const drops = (n, len) => `<g stroke="${C.rain}" stroke-width="3" stroke-linecap="round">${[22, 32, 42].slice(0, n).map((x) => `<line x1="${x}" y1="47" x2="${x - 3}" y2="${47 + len}"/>`).join('')}</g>`;
  const flakes = `<g fill="${C.snow}">${[[22, 51], [32, 56], [42, 51]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3"/>`).join('')}</g>`;
  const bolt = `<path d="M33 40l-7 11h6l-3 10 10-13h-6l4-8z" fill="${C.bolt}"/>`;
  const fog = `<g stroke="${C.cloudLine}" stroke-width="3" stroke-linecap="round"><line x1="14" y1="50" x2="50" y2="50"/><line x1="18" y1="57" x2="46" y2="57"/></g>`;

  function kind(code) {
    if (code === 0) return 'clear';
    if (code === 1 || code === 2) return 'partly';
    if (code === 3) return 'cloudy';
    if (code === 45 || code === 48) return 'fog';
    if (code >= 51 && code <= 57) return 'drizzle';
    if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
    if (code >= 95) return 'storm';
    return 'cloudy';
  }

  function wx(code, isDay = 1, size = 40) {
    const k = kind(code);
    const orb = (x, y, r) => (isDay ? sunG(x, y, r) : moonG(x, y, r));
    let body;
    switch (k) {
      case 'clear': body = isDay ? sunG(32, 32, 12) : moonG(30, 32, 15); break;
      case 'partly': body = orb(24, 22, 9) + cloudG(2); break;
      case 'cloudy': body = cloudG(-6, false) + `<g transform="translate(-8 -14) scale(.75)" opacity=".9">${cloudG(0, true)}</g>`; break;
      case 'fog': body = cloudG(-10) + fog; break;
      case 'drizzle': body = cloudG(-10) + drops(3, 5); break;
      case 'rain': body = cloudG(-10) + drops(3, 10); break;
      case 'snow': body = cloudG(-12) + flakes; break;
      case 'storm': body = cloudG(-12, true) + bolt; break;
    }
    return `<svg class="wx" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">${body}</svg>`;
  }

  window.Icons = { ui, wx, logo, kind };

  // Replace <i data-icon="name"></i> placeholders in static HTML
  function hydrate(root = document) {
    root.querySelectorAll('[data-icon]').forEach((el) => {
      const n = el.dataset.icon;
      el.outerHTML = n === 'logo' ? logo(+el.dataset.size || 30) : ui(n, +el.dataset.size || 20);
    });
    root.querySelectorAll('[data-wx]').forEach((el) => {
      el.outerHTML = wx(+el.dataset.wx, el.dataset.day !== '0', +el.dataset.size || 40);
    });
  }
  window.Icons.hydrate = hydrate;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => hydrate());
  else hydrate();
})();
