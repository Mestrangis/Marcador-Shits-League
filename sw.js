// ============================================================
//  Service worker
//  - assets/ (imágenes, cartas, sonidos, iconos): primero la caché y luego la red.
//    Se guardan la primera vez que se usan. No cambian salvo que se suba otra
//    versión: en ese caso, sube VERSION para que se vuelvan a descargar.
//  - HTML, JS, jugadores.json: primero la red, pero si en 3 s no contesta
//    se usa la copia en caché (y la red sigue actualizándola por detrás).
// ============================================================
const VERSION = 'marcador-v11';
const CACHE_ASSETS = VERSION + '-assets';
const CACHE_PAGINAS = VERSION + '-paginas';
const ESPERA_RED = 3000;

const PAGINAS = [
    './index.html',
    './overlay.html',
    './sync.js',
    './partido.js',
    './cartas.js',
    './reloj.js',
    './servicios.js',
    './previa.js',
    './previa-logo.js',
    './previa.css',
    './explosion.js',
    './marcador-llamas.js',
    './marcador-cifras.js',
    './jugadores.json',
    './manifest.json'
];

// Lo que necesita la previa del overlay: se guarda ya al instalar, para que
// funcione aunque el ordenador del overlay se quede sin internet
const ASSETS_PREVIOS = [
    './assets/fuentes/Rubik-latin.woff2',
    './assets/images/marca-shits-league.png',
    './assets/videos/llamas/bum.mp4',
    './assets/videos/llamas/aviva.mp4',
    './assets/videos/llamas/med-arde.mp4',
    './assets/videos/llamas/suelo-ancho-arde.mp4',
    './assets/fuentes/Anton-latin.woff2',
    './assets/images/caja_cronometro_llamas.png',
    './assets/images/caja_parte_llamas.png',
    './assets/images/caja_goleador_local_llamas.png',
    './assets/images/caja_goleador_visitante_llamas.png'
];
// Los vídeos de las cifras (num-0 … num-9) se guardan la primera vez que arden

self.addEventListener('install', (e) => {
    e.waitUntil((async () => {
        // Las páginas, para poder abrir la app aunque la red falle
        // (la caché HTTP del navegador evita descargarlas dos veces)
        const paginas = await caches.open(CACHE_PAGINAS);
        await Promise.all(PAGINAS.map(u => paginas.add(u).catch(() => {})));
        const assets = await caches.open(CACHE_ASSETS);
        await Promise.all(ASSETS_PREVIOS.map(u => assets.add(u).catch(() => {})));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys.filter(k => k !== CACHE_ASSETS && k !== CACHE_PAGINAS).map(k => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (e) => {
    const url = new URL(e.request.url);
    if (url.origin !== location.origin || e.request.method !== 'GET') return;
    if (url.pathname.includes('/assets/')) e.respondWith(primeroCache(e.request));
    else e.respondWith(primeroRed(e));
});

async function primeroCache(req) {
    const cache = await caches.open(CACHE_ASSETS);
    const rango = req.headers.get('range');
    if (rango) return conRango(cache, req, rango);
    const guardada = await cache.match(req, { ignoreSearch: true });
    if (guardada) return guardada;
    const resp = await fetch(req);
    if (resp && resp.status === 200) cache.put(req, resp.clone()).catch(() => {});
    return resp;
}

// Los vídeos se piden por trozos (cabecera Range). Se guarda el archivo entero
// y se contesta con el trozo pedido (206), como haría el servidor.
async function conRango(cache, req, rango) {
    let entera = await cache.match(req.url, { ignoreSearch: true });
    if (!entera) {
        const resp = await fetch(req.url);
        if (!resp || resp.status !== 200) return fetch(req);
        await cache.put(req.url, resp.clone()).catch(() => {});
        entera = resp;
    }
    const datos = await entera.arrayBuffer();
    const total = datos.byteLength;
    const m = /bytes=(\d*)-(\d*)/.exec(rango);
    let ini = m && m[1] !== '' ? Number(m[1]) : 0;
    let fin = m && m[2] !== '' ? Number(m[2]) : total - 1;
    if (m && m[1] === '' && m[2] !== '') { ini = Math.max(0, total - Number(m[2])); fin = total - 1; }
    fin = Math.min(fin, total - 1);
    if (ini >= total || ini > fin) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } });
    return new Response(datos.slice(ini, fin + 1), {
        status: 206,
        headers: {
            'Content-Type': entera.headers.get('Content-Type') || 'video/mp4',
            'Content-Range': `bytes ${ini}-${fin}/${total}`,
            'Content-Length': String(fin - ini + 1),
            'Accept-Ranges': 'bytes'
        }
    });
}

async function primeroRed(e) {
    const req = e.request;
    const cache = await caches.open(CACHE_PAGINAS);
    const deRed = fetch(req).then(resp => {
        if (resp && resp.status === 200) cache.put(req, resp.clone()).catch(() => {});
        return resp;
    });
    e.waitUntil(deRed.then(() => {}, () => {}));   // que termine de actualizar la caché aunque se conteste antes
    const buscarEnCache = async () => {
        const r = await cache.match(req, { ignoreSearch: true });
        if (r) return r;
        // "/" es la misma página que "index.html"
        return new URL(req.url).pathname.endsWith('/') ? cache.match('./index.html') : null;
    };

    let temporizador;
    const tardaDemasiado = new Promise(ok => { temporizador = setTimeout(ok, ESPERA_RED, 'tarde'); });
    try {
        const primero = await Promise.race([deRed, tardaDemasiado]);
        if (primero !== 'tarde') return primero;
        // La red va lenta: si hay copia se usa ya; si no, se sigue esperando
        const guardada = await buscarEnCache();
        return guardada || await deRed;
    } catch (err) {
        const guardada = await buscarEnCache();
        return guardada || Response.error();
    } finally {
        clearTimeout(temporizador);
    }
}
