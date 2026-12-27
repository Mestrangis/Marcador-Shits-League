// ============================================================
//  EXPLOSIÓN entre estilos (verde ⇄ en llamas), para la previa y el marcador.
//  1) Lo que se indique se encoge hasta un punto de luz.
//  2) Destello blanco y bum.mp4 a pantalla completa, por encima de todo.
//  3) En el destello (cuando no se ve nada) se cambia de estilo por debajo.
//
//  Es una capa del tamaño de la zona segura entera. El mix-blend-mode: screen
//  va en el contenedor, no en el vídeo: si fuera en el vídeo, el contenedor lo
//  aislaría y se vería el negro del vídeo en vez de sumarse al fondo.
// ============================================================
export const VIDEO_BUM = 'assets/videos/llamas/bum.mp4';

const esperar = ms => new Promise(r => setTimeout(r, ms));

export function crearExplosion(padre) {
    const capa = document.createElement('div');
    capa.className = 'fx-capa';
    capa.innerHTML = '<div class="fx-centro"><i class="fx-punto"></i></div><i class="fx-luz"></i>';
    const centro = capa.querySelector('.fx-centro');
    const punto = capa.querySelector('.fx-punto');
    const luz = capa.querySelector('.fx-luz');

    // El vídeo se crea ya (y empieza a descargarse) para que la primera explosión no se corte
    const bum = document.createElement('video');
    bum.className = 'fx-bum';
    bum.muted = true; bum.playsInline = true; bum.preload = 'auto';
    bum.setAttribute('muted', ''); bum.setAttribute('playsinline', '');
    bum.src = VIDEO_BUM;
    capa.insertBefore(bum, luz);
    padre.appendChild(capa);

    let actual = null;   // { id, destello, alDestello, anims, fin }
    let contador = 0;

    function colocar(x, y, w, h) {
        Object.assign(capa.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
        const f = Math.min(w / 1920, h / 1080);
        centro.style.transform = `scale(${f})`;
        centro.style.left = ((w - 1920 * f) / 2) + 'px';
        centro.style.top = ((h - 1080 * f) / 2) + 'px';
    }

    function terminar(e) {
        if (actual !== e) return;
        e.anims.forEach(a => { try { a.cancel(); } catch (x) {} });
        bum.pause(); bum.style.transition = ''; bum.style.opacity = 0;
        capa.classList.remove('activo');
        actual = null;
        e.fin();
    }

    // encoger: [{ el, keyframes? }] (por defecto, escala de 1 a 0,05)
    // x, y: dónde sale el punto de luz, en coordenadas del lienzo de 1920×1080
    function explotar({ x = 960, y = 300, encoger = [], alDestello }) {
        if (actual) cortar();
        let fin;
        const hecho = new Promise(r => { fin = r; });
        const e = actual = { id: ++contador, destello: false, alDestello, anims: [], fin };
        const animar = (el, kf, op) => { const a = el.animate(kf, { fill: 'forwards', ...op }); e.anims.push(a); return a; };
        const vigente = () => actual === e;

        capa.classList.add('activo');
        punto.style.left = x + 'px'; punto.style.top = y + 'px';
        animar(punto, [{ opacity: 0, transform: 'scale(.2)' }, { opacity: 1, transform: 'scale(1)', offset: .55 }, { opacity: 1, transform: 'scale(.35)', offset: .92 }, { opacity: 0, transform: 'scale(.1)' }], { duration: 1100 });
        const encogidas = encoger.filter(o => o && o.el).map(o => animar(o.el,
            o.keyframes || [{ scale: '1' }, { scale: '1', offset: .3 }, { scale: '.05' }],
            { duration: 1050, easing: 'cubic-bezier(.6,0,.9,.4)' }));

        (async () => {
            await esperar(1100); if (!vigente()) return;
            try { bum.currentTime = 0; } catch (x) {}
            bum.play().catch(() => {});
            bum.style.transition = ''; bum.style.opacity = 1;
            animar(bum, [{ transform: 'scale(1.15)' }, { transform: 'scale(1.75)' }], { duration: 2900, easing: 'cubic-bezier(.1,.7,.3,1)' });
            animar(luz, [{ opacity: 1 }, { opacity: 1, offset: .22 }, { opacity: 0 }], { duration: 750, easing: 'ease-out' });
            await esperar(120); if (!vigente()) return;
            encogidas.forEach(a => a.cancel());
            e.destello = true;
            if (alDestello) alDestello();
            await esperar(2200); if (!vigente()) return;
            bum.style.transition = 'opacity .6s'; bum.style.opacity = 0;
            await esperar(650);
            terminar(e);
        })();
        return hecho;
    }

    // Corta la explosión en curso (p. ej. llega un gol). Si aún no había
    // llegado al destello, el cambio de estilo se hace ya.
    function cortar() {
        const e = actual;
        if (!e) return;
        if (!e.destello) { e.destello = true; if (e.alDestello) e.alDestello(); }
        terminar(e);
    }

    return {
        colocar, explotar, cortar,
        get activa() { return !!actual; },
        bum
    };
}
