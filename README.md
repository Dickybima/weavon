# Weavon — Radar Cuaca Dunia

Ketik nama kota (misal **Washington**), peta langsung terbang ke lokasi itu dan panel detail cuaca muncul.

## Fitur
- Pencarian kota seluruh dunia dengan saran otomatis (pakai ↑/↓ lalu Enter)
- Peta langsung zoom ke lokasi + penanda
- Detail cuaca: suhu, terasa seperti, kelembapan, angin, hembusan, curah hujan, awan, tekanan, jarak pandang, UV, matahari terbit/terbenam
- Prakiraan per jam (24 jam) dan harian (7 hari), dalam jam lokal lokasi tersebut
- Overlay radar hujan global dengan animasi ±2 jam terakhir + prakiraan singkat
- Klik titik mana pun di peta untuk melihat cuacanya
- Link bisa dibagikan: `index.html#38.8951,-77.0364,Washington`

## Menjalankan
Tidak perlu build atau API key. Jalankan server statis di folder ini:

```bash
python3 -m http.server 8000
```

Lalu buka http://localhost:8000. Bisa juga di-host di GitHub Pages / Netlify / Vercel.

## Sumber data (gratis, tanpa API key)
- Peta: [OpenStreetMap](https://www.openstreetmap.org) via [Leaflet](https://leafletjs.com)
- Radar: [RainViewer API](https://www.rainviewer.com/api.html) (resolusi radar asli maks. zoom 7)
- Geocoding & cuaca: [Open-Meteo](https://open-meteo.com)

Catatan: layanan gratis ini punya batas pemakaian wajar. Untuk trafik besar, pertimbangkan paket berbayar atau server proxy dengan cache.
