// ============================================================
//  PREVIA DEL PARTIDO (overlay)
//  Rotación: logo → alineaciones → logo → …
//  Dos estilos, Verde y En llamas. Se pasa de uno a otro con una explosión,
//  solo durante el logo y nunca durante una celebración de gol: las
//  alineaciones salen enteras en el estilo en que haya acabado el logo.
//
//  Ocupa la zona segura entera, tenga la forma que tenga: el fondo (puntos,
//  halos, negro, resplandor, chispas, el velo y el dorsal gigante) llena toda
//  la zona, y el contenido va centrado con la misma escala que el marcador.
//
//  Todo (animaciones, vídeos, canvas) solo funciona mientras la previa está a
//  la vista: al ocultarla se para y los vídeos se pausan.
// ============================================================
import { LOGO_PATH } from './previa-logo.js';
import { cartaGrande, normalizarCarta } from './cartas.js';

export const PREVIA_POR_DEFECTO = {
    activa: false,
    estilo: 'alternando',   // 'verde' | 'llamas' | 'alternando'
    alternar: 'veces',      // 'veces' (en cada tramo de logo) | 'minutos'
    veces: 3,               // explosiones repartidas en cada tramo de logo
    minutos: 2,             // o una cada X minutos (esperando a que vuelva el logo)
    subtitulo: 'El partido empieza en breve',
    pasarAlEmpezar: true,
    yaEmpezo: false,
    reinicio: 0,
    logo: 60,               // s: duración del logo antes de las alineaciones
    destacado: 3,           // s: jugador destacado en pantalla
    entrada: 0.65,          // s: entrada del jugador
    vuelo: 250,             // ms: salto de la carta a su hueco
    completas: 10           // s: pausa con la alineación completa y el «VS»
};

export const VIDEOS_MEDALLON = {
    aviva: 'assets/videos/llamas/aviva.mp4',
    arde: 'assets/videos/llamas/med-arde.mp4'
};

// Logo 3D del estilo verde (el de llamas es el vídeo del medallón)
const LOGO = {
    path: LOGO_PATH,
    colorFrente: ['#ffffff', '#f7fffa', '#e2f3e8'],
    colorCanto: t => `hsl(0,0%,${100 - t * 22}%)`,   // t = 0 delante, 1 detrás
    colorAtras: '#f4f4f4'
};

const CAPAS = 28, GROSOR = 56;
const GIRO = 1.3;                      // s que dura la doble vuelta
const GIRO_CADA = 10;                  // s entre giros
const W = 201, H = 230, GAP_X = 40, GAP_Y = 22, Y0 = 300;
const CX = 560, CY = 545;              // centro de la carta destacada
const ALTO_DESTACADA = 780;            // px de alto de la carta destacada
const N_CHISPAS = 70;

const io = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
const limitar = (x, a, b) => Math.min(b, Math.max(a, x));

function crearVideo(src, bucle) {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.loop = !!bucle;
    v.preload = 'auto';
    v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
    v.src = src;
    return v;
}

// fx: la capa de explosión compartida (explosion.js)
// ocupado(): true mientras hay una celebración de gol (entonces no se explota)
export function crearPrevia({ antesDe, fx, ocupado = () => false, capas = CAPAS }) {
    let raiz = null, stage = null;
    const $ = {};
    let cfg = { ...PREVIA_POR_DEFECTO };
    let jugadores = [];
    let visible = false;
    let corrida = 0;
    let estilo = 'verde';
    let escena = null;
    let enExplosion = false;
    let animaciones = [];
    let rect = { x: 0, y: 0, w: innerWidth, h: innerHeight };
    let ultimoCambio = 0;        // cuándo cambió de estilo por última vez (modo «cada X minutos»)
    const eventos = [];          // registro de lo que pasa (para las pruebas)
    const evento = (tipo, extra) => { eventos.push({ tipo, t: Math.round(performance.now()), escena, estilo, ...extra }); if (eventos.length > 300) eventos.shift(); };

    // Los vídeos del medallón se crean (y empiezan a descargarse) al abrir el overlay
    const vAviva = crearVideo(VIDEOS_MEDALLON.aviva);
    const vArde = crearVideo(VIDEOS_MEDALLON.arde, true);
    vAviva.className = vArde.className = 'vmed';
    vAviva.id = 'previa-aviva'; vArde.id = 'previa-arde';
    const videos = [vAviva, vArde];

    // ---------- DOM (se crea la primera vez que se muestra) ----------
    // #previa-stage es un lienzo «ampliado»: mide lo que la zona segura en
    // píxeles del lienzo de 1920×1080 y lleva su misma escala. Lo de fondo va
    // a todo su tamaño; el contenido va en .centro (1920×1080 centrado).
    function construir() {
        if (raiz) return;
        raiz = document.createElement('div');
        raiz.id = 'previa';
        raiz.innerHTML = `
<div id="previa-stage">
    <div id="previa-fondo-llamas" class="solo-llamas"><div id="previa-fuego"></div><div class="arriba"></div></div>
    <canvas id="previa-brasas" class="solo-llamas"></canvas>
    <div id="previa-puntos" class="solo-verde"></div>
    <div class="centro"><div id="previa-halo-x" class="solo-verde"><div id="previa-halo"></div></div></div>
    <div class="escena" id="previa-escena-logo">
        <div class="centro" id="previa-centro-logo">
            <div id="previa-logo-halo"></div>
            <div id="previa-logo3d"><div id="previa-giro"></div></div>
            <img id="previa-marca" src="assets/images/marca-shits-league.png" alt="Shits League">
            <div id="previa-en-llamas" class="kick solo-llamas">En llamas</div>
            <div id="previa-sub" class="kick"></div>
        </div>
    </div>
    <div class="escena" id="previa-escena-ali">
        <div id="previa-dest"><div class="velo"></div><div id="previa-dorsal"></div>
            <div class="centro"><div class="info"><div class="kick" id="previa-dest-eq"></div><div class="big nombre" id="previa-dest-nombre"></div><div class="big num" id="previa-dest-num"></div></div></div>
        </div>
        <div class="centro">
            <div id="previa-ali-titulo"><div class="kick">Shits League · Hoy</div><div class="big">Las <span class="g">alineaciones</span></div></div>
            <div class="eq verde" id="previa-eq-verde"><div class="kick">Equipo</div><div class="big">Verde</div></div>
            <div class="eq negro" id="previa-eq-negro"><div class="kick">Equipo</div><div class="big">Negro</div></div>
            <div id="previa-vs">VS</div>
            <div id="previa-cartas"></div>
        </div>
    </div>
</div>`;
        antesDe.parentNode.insertBefore(raiz, antesDe);
        raiz.querySelectorAll('[id]').forEach(el => { $[el.id.replace('previa-', '')] = el; });
        $.info = raiz.querySelector('#previa-dest .info');
        $['centro-logo'].insertBefore(vArde, $.marca);
        $['centro-logo'].insertBefore(vAviva, $.marca);
        stage = $.stage;
        ctxBrasas = $.brasas.getContext('2d');
        construirLogo();
        ponerClaseEstilo();
        colocar(rect.x, rect.y, rect.w, rect.h);
        pintarSubtitulo();
    }

    // ---------- Logo 3D por capas ----------
    let brillo = null;
    function construirLogo() {
        const l = LOGO;
        let svgs = '';
        for (let i = capas; i >= 0; i--) {
            const z = -GROSOR / 2 + (GROSOR * (capas - i) / capas);
            const delante = i === 0;
            const relleno = delante ? 'url(#previa-lg)' : l.colorCanto(i / capas);
            svgs += `<svg viewBox="0 0 544 543" style="transform:translateZ(${delante ? GROSOR / 2 + .5 : z}px)">`
                + (delante ? `<defs><linearGradient id="previa-lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${l.colorFrente[0]}"/><stop offset=".45" stop-color="${l.colorFrente[1]}"/><stop offset="1" stop-color="${l.colorFrente[2]}"/></linearGradient><linearGradient id="previa-sh" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><clipPath id="previa-cp"><path d="${l.path}" clip-rule="evenodd"/></clipPath></defs>` : '')
                + `<path d="${l.path}" fill="${relleno}" fill-rule="evenodd"/>`
                + (delante ? '<g clip-path="url(#previa-cp)"><rect id="previa-brillo" x="-400" y="-50" width="220" height="700" fill="url(#previa-sh)" transform="rotate(20 272 272)"/></g>' : '')
                + '</svg>';
        }
        svgs += `<svg viewBox="0 0 544 543" style="transform:translateZ(${-GROSOR / 2 - .5}px) rotateY(180deg)"><path d="${l.path}" fill="${l.colorAtras}" fill-rule="evenodd" transform="translate(544 0) scale(-1 1)"/></svg>`;
        $.giro.innerHTML = svgs;
        brillo = raiz.querySelector('#previa-brillo');
        brilloX = -400;
    }

    // ---------- Vídeos del medallón ----------
    const tocar = v => { try { v.currentTime = 0; } catch (e) {} v.play().catch(() => {}); };
    const verVideo = (v, o, ms = 250) => { v.style.transition = `opacity ${ms}ms`; v.style.opacity = o; };
    function pausarVideos() { videos.forEach(v => { v.pause(); verVideo(v, 0, 0); }); }
    let temporizadoresVideo = [];
    function despuesVideo(ms, fn) { temporizadoresVideo.push(setTimeout(fn, ms)); }
    function cancelarTemporizadoresVideo() { temporizadoresVideo.forEach(clearTimeout); temporizadoresVideo = []; }

    // Medallón en llamas: solo se reproduce con el logo a la vista
    function medallonArde() {
        if (estilo !== 'llamas' || !visible || temporizadoresVideo.length) return;
        if (vArde.paused) vArde.play().catch(() => {});
        verVideo(vArde, 1, 400);
    }

    // ---------- Estilos ----------
    function ponerClaseEstilo() { if (raiz) raiz.className = 'tema-' + estilo; }

    // Cambio directo, sin animación (al mostrar la previa o al reiniciarla)
    function ponerEstilo(e) {
        estilo = e;
        cancelarTemporizadoresVideo();
        ponerClaseEstilo();
        pausarVideos();
        if (escena === 'logo') medallonArde();
    }

    // En el destello de la explosión, cuando no se ve nada
    function cambiarEnElDestello(destino) {
        estilo = destino;
        cancelarTemporizadoresVideo();
        ponerClaseEstilo();
        if (destino === 'llamas') {
            vArde.pause(); verVideo(vArde, 0, 0);
            tocar(vAviva); verVideo(vAviva, 1, 0);
            // Primero aviva.mp4 y luego med-arde.mp4 en bucle
            despuesVideo(4300, () => {
                tocar(vArde); verVideo(vArde, 1, 400);
                despuesVideo(400, () => verVideo(vAviva, 0, 400));
                despuesVideo(850, () => { vAviva.pause(); temporizadoresVideo = []; });
            });
        } else {
            [vArde, vAviva].forEach(v => { v.pause(); verVideo(v, 0, 0); });
            girarYa();
        }
        evento('destello', { hacia: destino });
    }

    async function explosion(id, destino) {
        enExplosion = true;
        evento('explosion', { hacia: destino });
        girarYa();
        const encoger = [{ el: $.giro }];
        if (estilo === 'llamas') encoger.push({ el: vArde, keyframes: [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1)', offset: .3 }, { transform: 'scale(.05)', opacity: 0 }] });
        try {
            await fx.explotar({ x: 960, y: 300, encoger, alDestello: () => { if (id === corrida) cambiarEnElDestello(destino); } });
        } finally {
            enExplosion = false;
            ultimoCambio = performance.now();
            evento('fin-explosion');
        }
    }

    // ---------- Animación por frames: logo, resplandor y chispas ----------
    let raf = 0, t0 = 0, ultimoGiro = -99, brilloX = -400, logoActivo = false;
    let ctxBrasas = null, tPrevChispas = 0, anchoChispas = 0, altoChispas = 0;
    const nuevaChispa = edad => ({ x: Math.random() * anchoChispas, y: altoChispas + 20 - edad * (altoChispas + 20), v: 18 + Math.random() * 40, r: .8 + Math.random() * 1.8, f: Math.random() * 6, d: Math.random() * 30 - 15 });
    let chispas = [];
    const girarYa = () => { ultimoGiro = (performance.now() - t0) / 1000; };

    function frame(ahora) {
        raf = requestAnimationFrame(frame);
        const t = (ahora - t0) / 1000;
        if (logoActivo) {
            if (t - ultimoGiro >= GIRO_CADA) ultimoGiro = t;
            const g = limitar((t - ultimoGiro) / GIRO, 0, 1);
            // En llamas el logo 3D no se ve (está el vídeo): no se mueve, salvo en la explosión
            if (estilo === 'verde' || enExplosion) {
                const ry = Math.sin(t * 1.1) * 18 + io(g) * 720;
                const rx = Math.sin(t * .7) * 8;
                const fy = Math.sin(t * 1.2) * 12;
                $.giro.style.transform = `translateY(${fy.toFixed(2)}px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(${(1 + Math.sin(g * Math.PI) * .06).toFixed(4)})`;
                const bx = Math.round(-400 + limitar((t - ultimoGiro - GIRO + .2) / 1.1, 0, 1) * 1300);
                if (bx !== brilloX && brillo) { brilloX = bx; brillo.setAttribute('x', bx); }
            }
            $['logo-halo'].style.opacity = (.8 + Math.sin(t * 2) * .2 + Math.sin(g * Math.PI) * .3).toFixed(3);
        }
        if (estilo === 'llamas') {
            $.fuego.style.opacity = (.75 + Math.sin(t * 7) * .08 + Math.sin(t * 13.3) * .06 + Math.sin(t * 2.1) * .1).toFixed(3);
            dibujarChispas(t);
        }
    }
    function dibujarChispas(t) {
        const dt = Math.min(.05, Math.max(0, t - tPrevChispas)); tPrevChispas = t;
        const c2 = ctxBrasas;
        c2.clearRect(0, 0, anchoChispas, altoChispas);
        c2.globalCompositeOperation = 'lighter';
        for (const c of chispas) {
            c.y -= c.v * dt; c.x += Math.sin(t * 1.5 + c.f) * c.d * dt;
            if (c.y < -10) Object.assign(c, nuevaChispa(0));
            const a = limitar(c.y / altoChispas, 0, 1) * (.6 + Math.sin(t * 8 + c.f) * .4);
            c2.fillStyle = `rgba(255,${120 + Math.round(c.f * 15)},40,${a.toFixed(3)})`;
            c2.beginPath(); c2.arc(c.x, c.y, c.r, 0, 6.3); c2.fill();
        }
    }
    function arrancarFrames() {
        if (raf) return;
        t0 = performance.now(); tPrevChispas = 0;
        raf = requestAnimationFrame(frame);
    }
    function pararFrames() { if (raf) cancelAnimationFrame(raf); raf = 0; }

    // ---------- Utilidades ----------
    const esperar = ms => new Promise(r => setTimeout(r, ms));
    async function esperarConfig(clave, id) {
        const inicio = performance.now();
        while (id === corrida && performance.now() - inicio < cfg[clave] * 1000) await esperar(200);
    }
    function animar(el, keyframes, opciones) {
        const a = el.animate(keyframes, { fill: 'forwards', ...opciones });
        animaciones.push(a);
        const quitar = () => { animaciones = animaciones.filter(x => x !== a); };
        a.finished.then(quitar, quitar);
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
    let temporizadorLogo = null;
    function verLogo() {
        clearTimeout(temporizadorLogo);
        escena = 'logo';
        $['escena-ali'].classList.remove('visible');
        $['escena-logo'].classList.add('visible');
        if (!logoActivo) { logoActivo = true; ultimoGiro = (performance.now() - t0) / 1000 - GIRO_CADA + 1.5; }
        medallonArde();
        evento('escena');
    }
    function verAlineaciones() {
        escena = 'alineaciones';
        $['escena-logo'].classList.remove('visible');
        $['escena-ali'].classList.add('visible');
        evento('escena');
        // Cuando el logo ya no se ve (fundido de 0,8 s) se para su animación y su vídeo
        clearTimeout(temporizadorLogo);
        temporizadorLogo = setTimeout(() => {
            logoActivo = false;
            cancelarTemporizadoresVideo();
            [vArde, vAviva].forEach(v => { v.pause(); verVideo(v, 0, 0); });
        }, 850);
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
    // En llamas, la carta roja si la tiene
    function cartaDe(j) {
        const url = estilo === 'llamas' && j.cartaLlamas ? j.cartaLlamas : j.carta;
        return url ? cartaGrande(normalizarCarta(url)) : null;
    }

    async function presentar(j, equipo, hueco, id) {
        if (id !== corrida) return;
        const carta = cartaDe(j);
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
        evento('jugador', { nombre: nombreDe(j), carta });

        // Cada tramo lleva su propia duración y su propio suavizado.
        // 1) Entrada
        const entrada = cfg.entrada * 1000;
        if (dorsal) animar($.dorsal, [{ transform: 'translateX(120px)' }, { transform: 'translateX(-120px)' }],
            { duration: entrada + cfg.destacado * 1000 + cfg.vuelo, easing: 'linear' });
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

        // 3) Salto a su hueco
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
        evento('vs');
    }

    // ---------- Rotación ----------
    const estiloFijo = () => cfg.estilo === 'verde' || cfg.estilo === 'llamas' ? cfg.estilo : null;
    const otro = () => estilo === 'verde' ? 'llamas' : 'verde';

    // Tramo del logo. Con un estilo fijo, una explosión solo si hay que cambiar
    // a él. En «Alternando»: N explosiones repartidas por igual en el logo, o
    // una cada X minutos (si toca durante las alineaciones, espera al logo).
    // Nunca explota durante una celebración de gol: espera a que acabe.
    // Los ajustes se leen en cada vuelta del bucle: los sliders valen al momento.
    async function tramoLogo(id) {
        verLogo();
        const inicio = performance.now();
        let hechas = 0;
        while (id === corrida) {
            const ahora = performance.now(), t = ahora - inicio;
            const fijo = estiloFijo();
            let toca = null;
            if (fijo) {
                if (fijo !== estilo && t > 1500) toca = fijo;
            } else if (cfg.alternar === 'minutos') {
                if (ahora - ultimoCambio >= cfg.minutos * 60000) toca = otro();
            } else {
                const n = limitar(Math.round(cfg.veces || 0), 0, 5);
                if (hechas < n && t >= cfg.logo * 1000 * (hechas + 1) / (n + 1)) toca = otro();
            }
            if (toca && !ocupado() && !fx.activa) {
                if (!fijo && cfg.alternar !== 'minutos') hechas++;
                await explosion(id, toca);
                continue;
            }
            if (t >= cfg.logo * 1000) return;
            await esperar(100);
        }
    }

    async function rotacion(id) {
        while (id === corrida) {
            await tramoLogo(id);
            if (id !== corrida) return;
            const { verde, negro } = equipos();
            if (!verde.length && !negro.length) continue;   // nadie en Verde ni en Negro: solo el logo
            verAlineaciones();
            await alineaciones(id);
            if (id !== corrida) return;
            await esperarConfig('completas', id);
        }
    }

    async function empezar() {
        const id = ++corrida;
        limpiarAlineaciones();
        cancelarTemporizadoresVideo();
        if (enExplosion) fx.cortar();
        enExplosion = false;
        escena = null;
        logoActivo = false;
        ponerEstilo(estiloFijo() || 'verde');
        ultimoCambio = performance.now();
        // Se espera a la fuente (está en el propio servidor) para medir bien los nombres
        try { await Promise.race([document.fonts.load('900 100px "Rubik Previa"'), esperar(1500)]); } catch (e) {}
        if (id !== corrida) return;
        evento('empezar');
        rotacion(id);
    }

    // ---------- API ----------
    function colocar(x, y, w, h) {
        rect = { x, y, w, h };
        if (!raiz) return;
        Object.assign(raiz.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
        const f = Math.min(w / 1920, h / 1080);
        const ancho = w / f, alto = h / f;              // la zona segura, en píxeles del lienzo
        stage.style.width = ancho + 'px';
        stage.style.height = alto + 'px';
        stage.style.transform = `scale(${f})`;
        stage.style.setProperty('--ox', ((ancho - 1920) / 2) + 'px');
        stage.style.setProperty('--oy', ((alto - 1080) / 2) + 'px');
        // Las chispas se dibujan a media resolución en todo el ancho
        const cw = Math.max(2, Math.round(ancho / 2)), ch = Math.max(2, Math.round(alto / 2));
        if (cw !== anchoChispas || ch !== altoChispas) {
            anchoChispas = cw; altoChispas = ch;
            $.brasas.width = cw; $.brasas.height = ch;
            chispas = Array.from({ length: Math.round(N_CHISPAS * cw / 960) }, () => nuevaChispa(Math.random()));
        }
    }

    function mostrar(si) {
        if (si === visible) return;
        visible = si;
        if (si) {
            construir();
            document.body.classList.add('modo-previa');
            arrancarFrames();
            empezar();
        } else {
            corrida++;
            if (enExplosion) fx.cortar();
            limpiarAlineaciones();
            clearTimeout(temporizadorLogo);
            cancelarTemporizadoresVideo();
            pararFrames();
            pausarVideos();
            logoActivo = false;
            enExplosion = false;
            escena = null;
            if (raiz) {
                raiz.getAnimations({ subtree: true }).forEach(a => { if (!(a instanceof CSSAnimation)) a.cancel(); });
                $['escena-logo'].classList.remove('visible');
                $['escena-ali'].classList.remove('visible');
            }
            document.body.classList.remove('modo-previa');
            evento('ocultar');
        }
    }

    let reinicioVisto = null;
    function aplicarConfig(datos) {
        cfg = { ...PREVIA_POR_DEFECTO, ...(datos || {}) };
        pintarSubtitulo();
        // «Volver a empezar la previa»: solo cuenta un reinicio nuevo
        const reinicio = cfg.reinicio || 0;
        const nuevo = reinicioVisto !== null && reinicio !== reinicioVisto;
        reinicioVisto = reinicio;
        if (nuevo && visible && cfg.activa) { empezar(); return; }
        mostrar(!!cfg.activa);
    }

    function aplicarJugadores(lista) { jugadores = Array.isArray(lista) ? lista : []; }

    return {
        colocar, mostrar, aplicarConfig, aplicarJugadores,
        get estado() {
            return {
                visible, escena, estilo, enExplosion, corrida, capas,
                animando: !!raf,
                videosReproduciendo: videos.filter(v => !v.paused).map(v => v.id),
                eventos: eventos.slice()
            };
        }
    };
}
