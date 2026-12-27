// ============================================================
//  MARCADOR EN LLAMAS (overlay)
//  · Fondo: negro, resplandor naranja que parpadea, suelo de fuego
//    (suelo-ancho-arde.mp4) y chispas. Ocupa la zona segura entera.
//  · Goles con las cifras de fuego: el dibujo de cada número (CIFRAS) y,
//    detrás, su vídeo num-X. Arde solo el que va ganando: el que pierde sale
//    en gris y, con empate, los dos en blanco sin fuego.
//  Los vídeos y el canvas solo funcionan con el estilo en llamas a la vista;
//  los num-X solo se cargan para las cifras que están ardiendo.
// ============================================================
import { CIFRAS } from './marcador-cifras.js';

export const VIDEO_SUELO = 'assets/videos/llamas/suelo-ancho-arde.mp4';
export const videoCifra = d => `assets/videos/llamas/num-${d}.mp4`;
const N_CHISPAS = 60;
const limitar = (x, a, b) => Math.min(b, Math.max(a, x));

function crearVideo(src, bucle) {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.loop = !!bucle;
    v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
    v.preload = 'auto';
    v.src = src;
    return v;
}

// fondo: contenedor a pantalla completa (dentro del lienzo ampliado)
// cifras: contenedor de los números (dentro del 1920×1080 centrado)
export function crearMarcadorLlamas({ fondo, cifras }) {
    fondo.innerHTML = '<div class="ml-resplandor"></div><canvas class="ml-brasas"></canvas>';
    const resplandor = fondo.querySelector('.ml-resplandor');
    const canvas = fondo.querySelector('.ml-brasas');
    const ctx = canvas.getContext('2d');
    let suelo = null;             // se crea la primera vez que hace falta

    let activo = false;           // estilo en llamas y marcador a la vista
    let resultado = null;
    let raf = 0, tPrev = 0, ancho = 0, alto = 0, chispas = [];
    const nueva = edad => ({ x: Math.random() * ancho, y: alto + 20 - edad * (alto + 20), v: 16 + Math.random() * 36, r: .7 + Math.random() * 1.6, f: Math.random() * 6, d: Math.random() * 30 - 15 });

    function colocar(anchoLogico, altoLogico) {
        const cw = Math.max(2, Math.round(anchoLogico / 2)), ch = Math.max(2, Math.round(altoLogico / 2));
        if (cw === ancho && ch === alto) return;
        ancho = cw; alto = ch;
        canvas.width = cw; canvas.height = ch;
        chispas = Array.from({ length: Math.round(N_CHISPAS * cw / 960) }, () => nueva(Math.random()));
    }

    function frame(ahora) {
        raf = requestAnimationFrame(frame);
        const t = ahora / 1000, dt = Math.min(.05, Math.max(0, t - tPrev)); tPrev = t;
        ctx.clearRect(0, 0, ancho, alto);
        ctx.globalCompositeOperation = 'lighter';
        for (const c of chispas) {
            c.y -= c.v * dt; c.x += Math.sin(t * 1.5 + c.f) * c.d * dt;
            if (c.y < -10) Object.assign(c, nueva(0));
            const a = limitar(c.y / alto, 0, 1) * (.6 + Math.sin(t * 8 + c.f) * .4);
            ctx.fillStyle = `rgba(255,${120 + Math.round(c.f * 15)},40,${a.toFixed(3)})`;
            ctx.beginPath(); ctx.arc(c.x, c.y, c.r, 0, 6.3); ctx.fill();
        }
        resplandor.style.opacity = (.75 + Math.sin(t * 7) * .08 + Math.sin(t * 13.3) * .06 + Math.sin(t * 2.1) * .1).toFixed(3);
    }

    // Cada número: «gana» (blanco, y con fuego si va por delante) o «pierde» (gris)
    function numero(n, otro) {
        const clase = n >= otro ? 'gana' : 'pierde';
        const arde = n > otro;
        const digitos = String(n).split('');
        return `<span class="num ${clase}${digitos.length > 1 ? ' dos' : ''}">`
            + digitos.map(d => `<span class="cif"${arde ? ` data-arde="${d}"` : ''}><svg viewBox="0 0 384 512" aria-hidden="true"><path d="${CIFRAS[d]}"/></svg></span>`).join('')
            + '</span>';
    }

    function ponerResultado(l, v) {
        const clave = l + '-' + v;
        if (clave === resultado) return;
        resultado = clave;
        cifras.innerHTML = numero(l, v) + '<span class="guion"></span>' + numero(v, l);
        sincronizarVideos();
    }

    // Los vídeos num-X: solo los de las cifras que arden, y solo con el estilo a la vista
    function sincronizarVideos() {
        cifras.querySelectorAll('.cif[data-arde]').forEach(c => {
            let v = c.querySelector('video');
            if (activo) {
                if (!v) { v = crearVideo(videoCifra(c.dataset.arde), true); c.insertBefore(v, c.firstChild); }
                if (v.paused) v.play().catch(() => {});
            } else if (v) v.pause();
        });
    }

    function activar(si) {
        if (si === activo) return;
        activo = si;
        if (si) {
            if (!suelo) { suelo = crearVideo(VIDEO_SUELO, true); suelo.className = 'ml-suelo'; fondo.insertBefore(suelo, canvas); }
            suelo.play().catch(() => {});
            tPrev = performance.now() / 1000;
            if (!raf) raf = requestAnimationFrame(frame);
        } else {
            if (suelo) suelo.pause();
            if (raf) cancelAnimationFrame(raf);
            raf = 0;
        }
        sincronizarVideos();
    }

    return {
        colocar, ponerResultado, activar,
        get estado() {
            const vids = [...fondo.querySelectorAll('video'), ...cifras.querySelectorAll('video')];
            return {
                activo, animando: !!raf,
                videos: vids.map(v => ({ src: v.getAttribute('src').split('/').pop(), reproduciendo: !v.paused })),
                cifrasArdiendo: [...cifras.querySelectorAll('.cif[data-arde]')].map(c => c.dataset.arde)
            };
        }
    };
}
