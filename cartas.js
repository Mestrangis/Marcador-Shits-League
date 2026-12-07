// ============================================================
//  cartas.js — Qué archivo de carta usar en cada sitio
//
//  assets/cartas/Nombre.webp       → carta grande (~900 px de alto), para el overlay
//  assets/cartas/mini/Nombre.webp  → miniatura (~240 px), para los botones del panel
//  URL de Cloudinary               → se pide el tamaño con una transformación
//  Los originales están en cartas-originales/ y la app no los carga nunca.
// ============================================================

const RE_LOCAL = /^(?:\.\/)?assets\/cartas\/([^/]+)\.(?:png|webp|jpe?g)$/i;
const RE_CLOUDINARY = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/i;

// Rutas antiguas (assets/cartas/Nombre.png) → la versión optimizada (.webp)
export function normalizarCarta(url) {
    if (!url) return null;
    const m = String(url).trim().match(RE_LOCAL);
    return m ? `assets/cartas/${m[1]}.webp` : String(url).trim();
}

function conTransformacion(url, t) {
    const m = url.match(RE_CLOUDINARY);
    return m ? m[1] + t + '/' + m[2] : null;
}

// Para la animación de gol del overlay
export function cartaGrande(url) {
    const n = normalizarCarta(url);
    if (!n) return null;
    return conTransformacion(n, 'c_limit,h_900,f_auto,q_auto') || n;
}

// Para los botones y listas del panel
export function cartaMini(url) {
    const n = normalizarCarta(url);
    if (!n) return null;
    const m = n.match(RE_LOCAL);
    if (m) return `assets/cartas/mini/${m[1]}.webp`;
    return conTransformacion(n, 'c_limit,w_240,f_auto,q_auto') || n;
}
