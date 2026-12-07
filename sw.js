const CACHE_NAME = 'marcador-v5';

const ASSETS_TO_CACHE = [
    './',
    './index.html',
    './overlay.html',
    './sync.js',
    './reloj.js',
    './servicios.js',
    './assets/sonidos/bocina.mp3',
    './assets/sonidos/pitido.mp3',
    './jugadores.json',
    './manifest.json',
    './assets/icons/icon-192.png',
    './assets/icons/icon-512.png',
    './assets/images/fondo.png',
    './assets/images/caja_cronometro.png',
    './assets/images/caja_parte.png',
    './assets/images/caja_goleador_local.png',
    './assets/images/caja_goleador_visitante.png',
    './assets/images/escudo_local.png',
    './assets/images/escudo_visitante.png'
];

self.addEventListener('install', (e) => {
    e.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(ASSETS_TO_CACHE))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys().then(keys =>
            Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
        ).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (e) => {
    const url = new URL(e.request.url);

    if (url.origin !== location.origin || e.request.method !== 'GET') return;

    // Primero la red (así todos los archivos son siempre de la misma versión);
    // la caché solo se usa si no hay conexión.
    e.respondWith(
        fetch(e.request).then(resp => {
            if (resp && resp.status === 200) {
                const clone = resp.clone();
                caches.open(CACHE_NAME).then(cache => cache.put(e.request, clone));
            }
            return resp;
        }).catch(() =>
            caches.match(e.request).then(cached => cached || Response.error())
        )
    );
});
