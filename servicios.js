// ============================================================
//  servicios.js — GitHub (cartas y jugadores.json) y Cloudinary (subidas)
//
//  El token de GitHub y la configuración de Cloudinary se guardan SOLO
//  en el localStorage de cada dispositivo. Nunca se envían por Ably.
// ============================================================

export const REPO = { owner: 'Mestrangis', nombre: 'Marcador-Shits-League', rama: 'main' };

const TOKEN_KEY = 'marcador-github-token';
const CLOUDINARY_KEY = 'marcador-cloudinary';
const API_CONTENIDOS = `https://api.github.com/repos/${REPO.owner}/${REPO.nombre}/contents/`;

// --- Token de GitHub ---

export function leerToken() { return localStorage.getItem(TOKEN_KEY) || ''; }
export function guardarToken(token) { localStorage.setItem(TOKEN_KEY, token.trim()); }
export function borrarToken() { localStorage.removeItem(TOKEN_KEY); }

function cabecerasGitHub() {
    const h = { 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    const token = leerToken();
    if (token) h.Authorization = 'Bearer ' + token;
    return h;
}

function errorGitHub(status) {
    const textos = {
        401: 'el token no es válido o ha caducado',
        403: 'el token no tiene permiso de escritura en Contents (o se ha superado el límite de GitHub)',
        404: 'no se encuentra el repositorio (¿el token incluye este repo?)',
        409: 'jugadores.json ha cambiado mientras se guardaba; vuelve a intentarlo',
        422: 'GitHub ha rechazado los datos'
    };
    return new Error(textos[status] || ('error de GitHub ' + status));
}

// Lista las imágenes de assets/cartas/ (el repo es público: funciona también sin token)
export async function listarCartas() {
    const r = await fetch(API_CONTENIDOS + 'assets/cartas?ref=' + REPO.rama, { headers: cabecerasGitHub(), cache: 'no-store' });
    if (!r.ok) throw errorGitHub(r.status);
    const lista = await r.json();
    return lista
        .filter(f => f.type === 'file' && /\.(png|jpe?g|webp|gif)$/i.test(f.name))
        .map(f => ({ nombre: f.name.replace(/\.[^.]+$/, ''), ruta: f.path }));
}

function base64ATexto(b64) {
    const bin = atob(b64.replace(/\s/g, ''));
    return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}

function textoABase64(texto) {
    const bytes = new TextEncoder().encode(texto);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
}

// Lee jugadores.json del repo, aplica `construir(datosActuales)` y lo sube con un commit.
// Devuelve el objeto guardado.
export async function guardarJugadoresEnRepo(construir, mensaje) {
    if (!leerToken()) throw new Error('no hay token de GitHub en este dispositivo');
    for (let intento = 0; intento < 2; intento++) {
        const r = await fetch(API_CONTENIDOS + 'jugadores.json?ref=' + REPO.rama, { headers: cabecerasGitHub(), cache: 'no-store' });
        if (!r.ok) throw errorGitHub(r.status);
        const actual = await r.json();
        const nuevo = construir(JSON.parse(base64ATexto(actual.content)));
        const put = await fetch(API_CONTENIDOS + 'jugadores.json', {
            method: 'PUT',
            headers: { ...cabecerasGitHub(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: mensaje,
                content: textoABase64(JSON.stringify(nuevo, null, 2) + '\n'),
                sha: actual.sha,
                branch: REPO.rama
            })
        });
        if (put.ok) return nuevo;
        if (put.status === 409 && intento === 0) continue;   // alguien lo cambió justo ahora: se reintenta
        throw errorGitHub(put.status);
    }
}

// --- Cloudinary (subida "unsigned" con upload preset) ---

export function leerConfigCloudinary() {
    let guardada = {};
    try { guardada = JSON.parse(localStorage.getItem(CLOUDINARY_KEY)) || {}; } catch (e) {}
    return { nube: 'dnd3g3zgm', preset: '', ...guardada };
}

export function guardarConfigCloudinary(config) {
    localStorage.setItem(CLOUDINARY_KEY, JSON.stringify({ nube: (config.nube || '').trim(), preset: (config.preset || '').trim() }));
}

// Reduce una imagen en el navegador antes de subirla (como mucho `alto` px de alto).
// WebP con transparencia si el navegador sabe generarlo; si no (Safari), PNG.
export async function reducirImagen(archivo, alto = 900) {
    const url = URL.createObjectURL(archivo);
    try {
        const img = await new Promise((ok, ko) => {
            const i = new Image();
            i.onload = () => ok(i);
            i.onerror = () => ko(new Error('no se puede leer la imagen'));
            i.src = url;
        });
        if (img.naturalHeight <= alto && archivo.size < 400 * 1024) return archivo;   // ya es pequeña
        const escala = Math.min(1, alto / img.naturalHeight);
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * escala);
        c.height = Math.round(img.naturalHeight * escala);
        const ctx = c.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, c.width, c.height);
        const aBlob = (tipo, q) => new Promise(ok => c.toBlob(ok, tipo, q));
        let blob = await aBlob('image/webp', 0.88);
        if (!blob || blob.type !== 'image/webp') blob = await aBlob('image/png');
        if (!blob) return archivo;
        const ext = blob.type === 'image/webp' ? 'webp' : 'png';
        const nombre = (archivo.name || 'carta').replace(/\.[^.]+$/, '') + '.' + ext;
        return new File([blob], nombre, { type: blob.type });
    } finally {
        URL.revokeObjectURL(url);
    }
}

// tipo: 'image' o 'video'. alProgresar(fraccion de 0 a 1). Devuelve la URL https del archivo subido.
export function subirACloudinary(archivo, tipo, alProgresar) {
    const { nube, preset } = leerConfigCloudinary();
    if (!nube || !preset) return Promise.reject(new Error('configura la nube y el upload preset de Cloudinary en PREPARACIÓN'));
    return new Promise((resolve, reject) => {
        const datos = new FormData();
        datos.append('file', archivo);
        datos.append('upload_preset', preset);
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `https://api.cloudinary.com/v1_1/${encodeURIComponent(nube)}/${tipo}/upload`);
        xhr.upload.onprogress = (e) => { if (e.lengthComputable && alProgresar) alProgresar(e.loaded / e.total); };
        xhr.onload = () => {
            let r = null;
            try { r = JSON.parse(xhr.responseText); } catch (e) {}
            if (xhr.status >= 200 && xhr.status < 300 && r && r.secure_url) resolve(r.secure_url);
            else reject(new Error((r && r.error && r.error.message) || ('Cloudinary respondió ' + xhr.status)));
        };
        xhr.onerror = () => reject(new Error('no hay conexión con Cloudinary'));
        xhr.send(datos);
    });
}
