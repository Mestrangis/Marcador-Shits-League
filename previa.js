// ============================================================
//  PREVIA DEL PARTIDO (overlay)
//  Rotación: escena del logo → alineaciones → logo → …
//  Todo (animación del logo, fondo, presentación) solo funciona mientras la
//  previa está a la vista: al ocultarla se para y se libera.
// ============================================================
import { LOGO_PATH } from './previa-logo.js';
import { cartaGrande, normalizarCarta } from './cartas.js';

export const PREVIA_POR_DEFECTO = {
    activa: false,
    subtitulo: 'El partido empieza en breve',
    pasarAlEmpezar: true,
    yaEmpezo: false,
    reinicio: 0,
    destacado: 3,        // s: jugador destacado en pantalla
    entrada: 0.65,       // s: entrada del jugador
    vuelo: 250,          // ms: vuelo de la carta a su hueco
    logo: 20,            // s: tiempo del logo en cada vuelta
    completas: 10,       // s: alineaciones completas antes de volver al logo
    giro: 10             // s: cada cuánto gira el logo
};

// Estilos de la previa. Un estilo nuevo (p. ej. «en llamas») añade aquí su
// entrada (clase CSS con sus colores y su logo) y se activa con cambiarTema().
// El cambio de logo se hace solo cuando el logo está de canto, en mitad de un giro.
export const TEMAS_PREVIA = {
    liga: {
        clase: 'tema-liga',
        logo: {
            frente: LOGO_PATH,                 // silueta de la cara delantera y del grosor
            atras: LOGO_PATH,                  // silueta de la cara trasera
            colorFrente: ['#ffffff', '#f7fffa', '#e2f3e8'],
            colorCanto: t => `hsl(0,0%,${100 - t * 22}%)`,   // t = 0 delante, 1 detrás
            colorAtras: '#f4f4f4'
        }
    }
};

const CAPAS = 28, GROSOR = 56;
const GIRO = 1.3;                      // s que dura la doble vuelta
const W = 201, H = 230, GAP_X = 40, GAP_Y = 22, Y0 = 300;
const CX = 560, CY = 545;              // centro de la carta destacada
const ALTO_DESTACADA = 780;            // px de alto de la carta destacada

const io = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
const limitar = (x, a, b) => Math.min(b, Math.max(a, x));

export function crearPrevia({ antesDe, capas = CAPAS }) {
    let raiz = null, stage = null;
    const $ = {};
    let cfg = { ...PREVIA_POR_DEFECTO };
    let jugadores = [];
    let visible = false;
    let corrida = 0;
    let tema = 'liga', temaPendiente = null;
    let animaciones = [];
    let rect = { x: 0, y: 0, w: innerWidth, h: innerHeight };

    // ---------- DOM (se crea la primera vez que se muestra) ----------
    function construir() {
        if (raiz) return;
        raiz = document.createElement('div');
        raiz.id = 'previa';
        raiz.innerHTML = `
<div id="previa-stage">
    <div id="previa-halo-x"><div id="previa-halo"></div></div>
    <div id="previa-puntos"></div>
    <div class="escena" id="previa-escena-logo">
        <div id="previa-logo-halo"></div>
        <div id="previa-logo3d"><div id="previa-giro"></div></div>
        <img id="previa-marca" src="assets/images/marca-shits-league.png" alt="Shits League">
        <div id="previa-sub" class="kick"></div>
    </div>
    <div class="escena" id="previa-escena-ali">
        <div id="previa-ali-titulo"><div class="kick">Shits League · Hoy</div><div class="big">Las <span class="g">alineaciones</span></div></div>
        <div class="eq verde" id="previa-eq-verde"><div class="kick">Equipo</div><div class="big">Verde</div></div>
        <div class="eq negro" id="previa-eq-negro"><div class="kick">Equipo</div><div class="big">Negro</div></div>
        <div id="previa-vs">VS</div>
        <div id="previa-dest"><div class="velo"></div><div id="previa-dorsal"></div>
            <div class="info"><div class="kick" id="previa-dest-eq"></div><div class="big nombre" id="previa-dest-nombre"></div><div class="big num" id="previa-dest-num"></div></div>
        </div>
        <div id="previa-cartas"></div>
    </div>
</div>`;
        antesDe.parentNode.insertBefore(raiz, antesDe);
        raiz.querySelectorAll('[id]').forEach(el => { $[el.id.replace('previa-', '')] = el; });
        $.info = raiz.querySelector('#previa-dest .info');
        stage = $.stage;
        raiz.className = TEMAS_PREVIA[tema].clase;
        construirLogo();
        colocar(rect.x, rect.y, rect.w, rect.h);
        pintarSubtitulo();
    }

    // ---------- Logo 3D por capas ----------
    let brillo = null;
    function construirLogo() {
        const l = TEMAS_PREVIA[tema].logo;
        let svgs = '';
        for (let i = capas; i >= 0; i--) {
            const z = -GROSOR / 2 + (GROSOR * (capas - i) / capas);
            const delante = i === 0;
            const relleno = delante ? 'url(#previa-lg)' : l.colorCanto(i / capas);
            svgs += `<svg viewBox="0 0 544 543" style="transform:translateZ(${delante ? GROSOR / 2 + .5 : z}px)">`
                + (delante ? `<defs><linearGradient id="previa-lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${l.colorFrente[0]}"/><stop offset=".45" stop-color="${l.colorFrente[1]}"/><stop offset="1" stop-color="${l.colorFrente[2]}"/></linearGradient><linearGradient id="previa-sh" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><clipPath id="previa-cp"><path d="${l.frente}" clip-rule="evenodd"/></clipPath></defs>` : '')
                + `<path d="${l.frente}" fill="${relleno}" fill-rule="evenodd"/>`
                + (delante ? '<g clip-path="url(#previa-cp)"><rect id="previa-brillo" x="-400" y="-50" width="220" height="700" fill="url(#previa-sh)" transform="rotate(20 272 272)"/></g>' : '')
                + '</svg>';
        }
        svgs += `<svg viewBox="0 0 544 543" style="transform:translateZ(${-GROSOR / 2 - .5}px) rotateY(180deg)"><path d="${l.atras}" fill="${l.colorAtras}" fill-rule="evenodd" transform="translate(544 0) scale(-1 1)"/></svg>`;
        $.giro.innerHTML = svgs;
        brillo = raiz.querySelector('#previa-brillo');
        brilloX = -400;
    }

    function aplicarTema(nombre) {
        tema = nombre;
        temaPendiente = null;
        raiz.className = TEMAS_PREVIA[tema].clase;
        construirLogo();
    }

    // Cambia de estilo. Si el logo está a la vista, espera al siguiente giro
    // y cambia el logo justo cuando está de canto.
    function cambiarTema(nombre) {
        if (!TEMAS_PREVIA[nombre] || nombre === tema) return;
        if (!raiz) { tema = nombre; return; }
        if (rafLogo) temaPendiente = nombre;
        else aplicarTema(nombre);
    }

    // ---------- Animación del logo (solo con la escena del logo a la vista) ----------
    let rafLogo = 0, t0 = 0, ultimoGiro = -99, ryAnterior = null, brilloX = -400;
    function frameLogo(ahora) {
        rafLogo = requestAnimationFrame(frameLogo);
        const t = (ahora - t0) / 1000;
        if (t - ultimoGiro >= cfg.giro) ultimoGiro = t;
        const g = limitar((t - ultimoGiro) / GIRO, 0, 1);
        const avance = io(g);
        const ry = Math.sin(t * 1.1) * 18 + avance * 720;
        const rx = Math.sin(t * .7) * 8;
        const fy = Math.sin(t * 1.2) * 12;
        // Cambio de logo: a mitad del giro, al pasar de canto (ry = 90 + k·180)
        if (temaPendiente && g > 0 && g < 1 && avance >= .5 && ryAnterior !== null
            && Math.floor((ry - 90) / 180) !== Math.floor((ryAnterior - 90) / 180)) aplicarTema(temaPendiente);
        ryAnterior = ry;
        $.giro.style.transform = `translateY(${fy.toFixed(2)}px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(${(1 + Math.sin(g * Math.PI) * .06).toFixed(4)})`;
        const bx = Math.round(-400 + limitar((t - ultimoGiro - GIRO + .2) / 1.1, 0, 1) * 1300);
        if (bx !== brilloX && brillo) { brilloX = bx; brillo.setAttribute('x', bx); }
        $['logo-halo'].style.opacity = (.8 + Math.sin(t * 2) * .2 + Math.sin(g * Math.PI) * .3).toFixed(3);
    }
    function arrancarLogo() {
        if (rafLogo) return;
        t0 = performance.now();
        ultimoGiro = -cfg.giro + 1.5;   // primer giro a los 1,5 s
        ryAnterior = null;
        rafLogo = requestAnimationFrame(frameLogo);
    }
    function pararLogo() {
        if (rafLogo) cancelAnimationFrame(rafLogo);
        rafLogo = 0;
        if (temaPendiente) aplicarTema(temaPendiente);
    }

    // ---------- Utilidades ----------
    const esperar = ms => new Promise(r => setTimeout(r, ms));
    // Espera los segundos de cfg[clave]; si se cambian mientras espera, cuenta el valor nuevo
    async function esperarConfig(clave, id) {
        const inicio = performance.now();
        while (id === corrida && performance.now() - inicio < cfg[clave] * 1000) await esperar(200);
    }
    function animar(el, keyframes, opciones) {
        const a = el.animate(keyframes, { fill: 'forwards', ...opciones });
        animaciones.push(a);
        a.finished.then(() => { animaciones = animaciones.filter(x => x !== a); }, () => {});
        return a;
    }
    async function terminada(a) { try { await a.finished; } catch (e) {} }
    function cargarImagen(url) {
        return new Promise(res => {
            const img = new Image();
            const fin = () => res();
            img.onload = () => (img.decode ? img.decode() : Promise.resolve()).then(fin, fin);
            img.onerror = fin;
            setTimeout(fin, 1500);
            img.src = url;
        });
    }

    function pintarSubtitulo() {
        if (!raiz) return;
        const texto = (cfg.subtitulo || '').trim() || PREVIA_POR_DEFECTO.subtitulo;
        if ($.sub.textContent !== texto) $.sub.textContent = texto;
    }

    // ---------- Escenas ----------
    let temporizadorParar = null;
    function verLogo() {
        clearTimeout(temporizadorParar);
        $['escena-ali'].classList.remove('visible');
        $['escena-logo'].classList.add('visible');
        arrancarLogo();
    }
    function verAlineaciones() {
        $['escena-logo'].classList.remove('visible');
        $['escena-ali'].classList.add('visible');
        // Cuando el logo ya no se ve (fundido de 0,8 s) se para su animación
        clearTimeout(temporizadorParar);
        temporizadorParar = setTimeout(pararLogo, 850);
    }

    function equipos() {
        const de = eq => jugadores.filter(j => j.equipo === eq);
        return { verde: de('LOCAL'), negro: de('VISITANTE') };
    }

    // Huecos de la cuadrícula: 3 por fila hasta 9 jugadores; si hay más, se
    // buscan las columnas que dejan las cartas más grandes y se reducen
    // (sin pasar de 760 px de ancho, para no tapar el «VS» del centro).
    function huecos(n, centroX) {
        let cols = 3, s = 1;
        if (n > 9) {
            let mejor = null;
            for (let c = 3; c <= 10; c++) {
                const filas = Math.ceil(n / c);
                const e = Math.min(1, 760 / (c * W + (c - 1) * GAP_X), 750 / (filas * H + (filas - 1) * GAP_Y));
                if (!mejor || e > mejor.s + 1e-6) mejor = { c, s: e };
            }
            cols = mejor.c; s = mejor.s;
        }
        const w = W * s, h = H * s, gx = GAP_X * s, gy = GAP_Y * s;
        const out = [];
        for (let i = 0; i < n; i++) {
            const fila = Math.floor(i / cols), enFila = Math.min(cols, n - fila * cols), col = i % cols;
            const anchoFila = enFila * w + (enFila - 1) * gx;
            out.push({ x: centroX - anchoFila / 2 + col * (w + gx), y: Y0 + fila * (h + gy), w, h });
        }
        return out;
    }

    function limpiarAlineaciones() {
        animaciones.forEach(a => { try { a.cancel(); } catch (e) {} });
        animaciones = [];
        if (!raiz) return;
        $.cartas.innerHTML = '';
        ['ali-titulo', 'eq-verde', 'eq-negro', 'vs'].forEach(i => $[i].classList.remove('visible'));
        $.dest.style.opacity = 0;
    }

    function nombreDe(j) { return j.nombreCorto || j.nombreCompleto || ''; }
    function dorsalDe(j) {
        const n = j.dorsal;
        return n === null || n === undefined || n === '' || isNaN(Number(n)) ? null : String(Math.trunc(Number(n)));
    }

    async function presentar(j, equipo, hueco, id) {
        if (id !== corrida) return;
        const carta = j.carta ? cartaGrande(normalizarCarta(j.carta)) : null;
        if (carta) await cargarImagen(carta);
        if (id !== corrida) return;

        const el = document.createElement('div');
        el.className = 'carta encima' + (carta ? '' : ' sin-carta');
        if (carta) el.style.backgroundImage = `url("${carta}")`;
        else {
            const span = document.createElement('span');
            span.textContent = nombreDe(j);
            el.appendChild(span);
        }
        Object.assign(el.style, { left: hueco.x + 'px', top: hueco.y + 'px', width: hueco.w + 'px', height: hueco.h + 'px' });
        $.cartas.appendChild(el);
        if (!carta) {
            // El nombre lo más grande posible sin salirse del hueco
            const span = el.firstChild;
            span.style.whiteSpace = 'nowrap';
            let fs = Math.round(hueco.w * .2);
            span.style.fontSize = fs + 'px';
            while (fs > 8 && span.scrollWidth > hueco.w * .84) span.style.fontSize = (fs -= 2) + 'px';
        }

        const escala = ALTO_DESTACADA / hueco.h;
        const dx = CX - (hueco.x + hueco.w / 2), dy = CY - (hueco.y + hueco.h / 2);

        $['dest-eq'].textContent = 'Equipo ' + equipo;
        const dn = $['dest-nombre'];
        dn.textContent = nombreDe(j);
        dn.style.letterSpacing = '.04em';
        dn.style.fontSize = '190px';
        for (let fs = 190; fs > 90 && dn.scrollWidth > 860; fs -= 10) dn.style.fontSize = fs + 'px';
        const dorsal = dorsalDe(j);
        $['dest-num'].textContent = dorsal ? '#' + dorsal : '';
        $['dest-num'].style.display = dorsal ? '' : 'none';
        $.dorsal.textContent = dorsal || '';

        // Cada tramo lleva su propia duración y su propio suavizado.
        // 1) Entrada
        const entrada = cfg.entrada * 1000;
        const quieto = cfg.destacado * 1000;
        if (dorsal) animar($.dorsal, [{ transform: 'translateX(120px)' }, { transform: 'translateX(-120px)' }],
            { duration: entrada + quieto + cfg.vuelo, easing: 'linear' });
        animar($.dest, [{ opacity: 0 }, { opacity: 1 }], { duration: entrada * .8, easing: 'ease-out' });
        animar($.info, [{ opacity: 0, transform: 'translateX(80px)' }, { opacity: 1, transform: 'none' }],
            { duration: entrada * .7, delay: entrada * .5, easing: 'cubic-bezier(.2,.7,.2,1)' });
        animar(dn, [{ letterSpacing: '.3em' }, { letterSpacing: '.04em' }],
            { duration: entrada * .8, delay: entrada * .5, easing: 'ease-out', fill: 'backwards' });
        await terminada(animar(el, [
            { opacity: 0, transform: `translate(${dx - 200}px,${dy}px) scale(${escala * 1.15}) rotateY(-60deg)` },
            { opacity: 1, transform: `translate(${dx}px,${dy}px) scale(${escala}) rotateY(0deg)` }
        ], { duration: entrada, easing: 'cubic-bezier(.2,.8,.2,1)' }));
        if (id !== corrida) return;

        // 2) Pausa (la duración se lee ahora: si se cambia el slider, vale para este jugador)
        await terminada(animar(el, [
            { opacity: 1, transform: `translate(${dx}px,${dy}px) scale(${escala})` },
            { opacity: 1, transform: `translate(${dx}px,${dy - 10}px) scale(${escala * 1.02})` }
        ], { duration: cfg.destacado * 1000, easing: 'linear' }));
        if (id !== corrida) return;

        // 3) Vuelo a su hueco
        const vuelo = cfg.vuelo;
        animar($.dest, [{ opacity: 1 }, { opacity: 0 }], { duration: vuelo, easing: 'ease-in' });
        animar($.info, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-40px)' }], { duration: vuelo, easing: 'ease-in' });
        await terminada(animar(el, [
            { opacity: 1, transform: `translate(${dx}px,${dy - 10}px) scale(${escala * 1.02})` },
            { opacity: 1, transform: 'translate(0,0) scale(1)' }
        ], { duration: vuelo, easing: 'ease-in' }));
        el.classList.remove('encima');
    }

    async function alineaciones(id) {
        const { verde, negro } = equipos();
        limpiarAlineaciones();
        await esperar(400);
        if (id !== corrida) return;
        $['ali-titulo'].classList.add('visible');
        await esperar(900);
        const grupos = [[verde, 'Verde', 'eq-verde', 480], [negro, 'Negro', 'eq-negro', 1440]];
        for (const [lista, nombre, cab, cx] of grupos) {
            if (id !== corrida) return;
            if (!lista.length) continue;
            $[cab].classList.add('visible');
            const hs = huecos(lista.length, cx);
            for (let i = 0; i < lista.length; i++) {
                if (id !== corrida) return;
                await presentar(lista[i], nombre, hs[i], id);
            }
        }
        if (id !== corrida) return;
        $.vs.classList.add('visible');
    }

    // ---------- Rotación ----------
    let escena = null;
    async function rotacion(id, empezarPor) {
        let paso = empezarPor;
        while (id === corrida) {
            if (paso === 'logo') {
                escena = 'logo';
                verLogo();
                await esperarConfig('logo', id);
                paso = 'alineaciones';
            } else {
                const { verde, negro } = equipos();
                if (!verde.length && !negro.length) {   // nadie en Verde ni en Negro: solo el logo
                    if (escena !== 'logo') paso = 'logo';
                    else await esperarConfig('logo', id);
                    continue;
                }
                escena = 'alineaciones';
                verAlineaciones();
                await alineaciones(id);
                if (id !== corrida) return;
                await esperarConfig('completas', id);
                paso = 'logo';
            }
        }
    }

    async function empezar(paso) {
        const id = ++corrida;
        limpiarAlineaciones();
        // Se espera a la fuente (está en el propio servidor) para medir bien los nombres
        try { await Promise.race([document.fonts.load('900 100px "Rubik Previa"'), esperar(1500)]); } catch (e) {}
        if (id !== corrida) return;
        rotacion(id, paso);
    }

    // ---------- API ----------
    function colocar(x, y, w, h) {
        rect = { x, y, w, h };
        if (!raiz) return;
        Object.assign(raiz.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
        const f = Math.min(w / 1920, h / 1080);
        stage.style.transform = `scale(${f})`;
        stage.style.left = ((w - 1920 * f) / 2) + 'px';
        stage.style.top = ((h - 1080 * f) / 2) + 'px';
    }

    function mostrar(si) {
        if (si === visible) return;
        visible = si;
        if (si) {
            construir();
            document.body.classList.add('modo-previa');
            escena = null;
            empezar('logo');
        } else {
            corrida++;
            limpiarAlineaciones();
            clearTimeout(temporizadorParar);
            pararLogo();
            escena = null;
            if (raiz) { $['escena-logo'].classList.remove('visible'); $['escena-ali'].classList.remove('visible'); }
            document.body.classList.remove('modo-previa');
        }
    }

    let reinicioVisto = null;
    function aplicarConfig(datos) {
        cfg = { ...PREVIA_POR_DEFECTO, ...(datos || {}) };
        pintarSubtitulo();
        // «Volver a empezar las alineaciones»: solo cuenta un reinicio nuevo
        const reinicio = cfg.reinicio || 0;
        const nuevo = reinicioVisto !== null && reinicio !== reinicioVisto;
        reinicioVisto = reinicio;
        mostrar(!!cfg.activa);
        if (nuevo && visible) {
            const { verde, negro } = equipos();
            if (verde.length || negro.length) empezar('alineaciones');
        }
    }

    function aplicarJugadores(lista) { jugadores = Array.isArray(lista) ? lista : []; }

    return {
        colocar, mostrar, aplicarConfig, aplicarJugadores, cambiarTema,
        get estado() { return { visible, escena, corrida, logoAnimando: !!rafLogo, capas, tema }; }
    };
}
