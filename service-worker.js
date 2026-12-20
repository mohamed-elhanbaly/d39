/* D39 PWA service worker — كاش مسبق كامل للعمل دون إنترنت.
   عند أي تعديل على الملفات غيّر رقم VERSION ليُحدَّث الكاش عند المستخدمين. */
const VERSION = 'd39-v1';
const CORE = VERSION + '-core';
const RUNTIME = VERSION + '-runtime';

const PRECACHE = [
  './', 'index.html', 'manifest.json',
  'report.pdf', 'video.mp4',
  'pdf.min.mjs', 'pdf.worker.min.mjs',
  'fonts/Montserrat-latin.woff',
  'icons/icon.svg', 'icons/favicon-32.png', 'icons/apple-touch-icon.png',
  'icons/icon-48.png', 'icons/icon-72.png', 'icons/icon-96.png', 'icons/icon-128.png', 'icons/icon-144.png',
  'icons/icon-192.png', 'icons/icon-256.png', 'icons/icon-384.png', 'icons/icon-512.png',
  'icons/maskable-192.png', 'icons/maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CORE);
    await Promise.all(PRECACHE.map(async (url) => {
      const res = await fetch(new Request(url, { cache: 'reload' }));
      if (!res.ok) throw new Error('precache failed: ' + url + ' ' + res.status);
      await cache.put(new Request(url), res);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) {
      if (!k.startsWith(VERSION)) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

// خدمة طلبات Range (يحتاجها بعض المتصفحات لملفات الفيديو/PDF) من الكاش
async function rangeResponse(request, cached) {
  const buf = await cached.arrayBuffer();
  const m = /bytes=(\d*)-(\d*)/.exec(request.headers.get('range') || '');
  let start = m && m[1] ? parseInt(m[1], 10) : 0;
  let end = m && m[2] ? parseInt(m[2], 10) : buf.byteLength - 1;
  if (m && !m[1] && m[2]) { start = Math.max(0, buf.byteLength - parseInt(m[2], 10)); end = buf.byteLength - 1; }
  end = Math.min(end, buf.byteLength - 1);
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': cached.headers.get('Content-Type') || 'application/octet-stream',
      'Content-Range': 'bytes ' + start + '-' + end + '/' + buf.byteLength,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes'
    }
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // خطوط Google (اختيارية): تُخزَّن عند أول اتصال ثم تعمل دون إنترنت
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith((async () => {
      const cache = await caches.open(RUNTIME);
      const cached = await cache.match(req);
      const net = fetch(req).then((res) => { if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()); return res; }).catch(() => null);
      if (cached) { event.waitUntil(net); return cached; }
      const res = await net;
      if (res) return res;
      return url.hostname === 'fonts.googleapis.com'
        ? new Response('/* offline */', { status: 200, headers: { 'Content-Type': 'text/css' } })
        : Response.error();
    })());
    return;
  }

  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CORE);
    // التنقل: دائمًا من الكاش (ignoreSearch لأن start_url فيه ?source=pwa)
    if (req.mode === 'navigate') {
      const page = await cache.match('index.html', { ignoreSearch: true });
      if (page) return page;
      try { return await fetch(req); } catch (e) { return Response.error(); }
    }
    let cached = await cache.match(req, { ignoreSearch: true });
    if (!cached) cached = await (await caches.open(RUNTIME)).match(req, { ignoreSearch: true });
    if (cached) {
      if (req.headers.has('range')) return rangeResponse(req, cached);
      return cached;
    }
    try {
      const res = await fetch(req);
      if (res && res.ok) (await caches.open(RUNTIME)).put(req, res.clone());
      return res;
    } catch (e) {
      return Response.error();
    }
  })());
});
