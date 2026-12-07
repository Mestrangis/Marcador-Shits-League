// ============================================================
//  partido.js — El marcador como lista de goles
//
//  La sección "marcador" que se sincroniza es:
//    { partidoId, goles: [{ id, lado, nombre, minuto, ts }], borrados: [id], color }
//  Cada gol tiene un id único, así que si dos paneles marcan a la vez
//  se pueden juntar los dos goles sin perder ninguno (fusionarMarcador).
//  Deshacer un gol lo apunta en "borrados" para que no vuelva a aparecer.
// ============================================================

export function nuevoId(prefijo = 'g') {
    return prefijo + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function marcadorVacio(color = 'white') {
    return { partidoId: nuevoId('p'), goles: [], borrados: [], color };
}

// Sin marcador todavía: todos los clientes parten del mismo partido ("inicial"),
// así los goles que se marquen a la vez desde dos paneles se pueden juntar
export function normalizarMarcador(m) {
    if (!m || !Array.isArray(m.goles)) return { partidoId: 'inicial', goles: [], borrados: [], color: 'white' };
    return {
        partidoId: m.partidoId || 'p0',
        goles: m.goles.filter(g => g && g.id).slice().sort(ordenGoles),
        borrados: Array.isArray(m.borrados) ? m.borrados : [],
        color: m.color === 'black' ? 'black' : 'white'
    };
}

function ordenGoles(a, b) { return (a.ts - b.ts) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); }

// Lo que se muestra: goles de cada equipo y goleadores (el último en marcar, al final)
export function resumenMarcador(m) {
    const r = { golesLocal: 0, golesVisitante: 0, goleadoresLocal: [], goleadoresVisitante: [] };
    if (!m) return r;
    const lados = { LOCAL: new Map(), VISITANTE: new Map() };
    for (const g of m.goles.slice().sort(ordenGoles)) {
        const mapa = lados[g.lado];
        if (!mapa) continue;
        if (g.lado === 'LOCAL') r.golesLocal++; else r.golesVisitante++;
        const minutos = mapa.get(g.nombre) || [];
        mapa.delete(g.nombre);              // vuelve a ponerse al final
        mapa.set(g.nombre, minutos.concat(g.minuto));
    }
    r.goleadoresLocal = [...lados.LOCAL].map(([nombre, minutos]) => ({ nombre, minutos }));
    r.goleadoresVisitante = [...lados.VISITANTE].map(([nombre, minutos]) => ({ nombre, minutos }));
    return r;
}

// Junta en `base` lo que `otro` tiene y `base` no (goles nuevos y goles deshechos).
// Devuelve el marcador fusionado, o null si `otro` no aporta nada.
export function fusionarMarcador(base, otro) {
    if (!base || !otro || base.partidoId !== otro.partidoId) return null;
    const borrados = new Set([...base.borrados, ...otro.borrados]);
    const ids = new Set(base.goles.map(g => g.id));
    const nuevos = otro.goles.filter(g => !ids.has(g.id) && !borrados.has(g.id));
    const hayQueQuitar = base.goles.some(g => borrados.has(g.id));
    if (!nuevos.length && !hayQueQuitar && borrados.size === base.borrados.length) return null;
    return {
        ...base,
        goles: base.goles.filter(g => !borrados.has(g.id)).concat(nuevos).sort(ordenGoles),
        borrados: [...borrados]
    };
}

// Estado guardado por la versión anterior (un único mensaje "estado") → secciones nuevas
export function migrarEstadoV1(v1) {
    if (!v1 || typeof v1 !== 'object') return null;
    const s = {};
    const env = datos => ({ rev: 0, de: 'v1', datos });
    const p = v1._panel;
    if (p) {
        const goles = [];
        let ts = 1;
        [['LOCAL', p.historialLocal, p.registroGolesLocal], ['VISITANTE', p.historialVisitante, p.registroGolesVisitante]].forEach(([lado, hist, reg]) => {
            const usados = {};
            (hist || []).forEach(nombre => {
                const i = usados[nombre] = (usados[nombre] ?? -1) + 1;
                const minuto = ((reg || {})[nombre] || [])[i] || '';
                goles.push({ id: 'v1-' + lado + '-' + ts, lado, nombre, minuto, ts: ts++ });
            });
        });
        s.marcador = env({ partidoId: 'v1', goles, borrados: [], color: p.colorMarcador === 'black' ? 'black' : 'white' });
    }
    if (Array.isArray(v1.plantilla)) s.plantilla = env({ jugadores: v1.plantilla, referenciaRepo: v1.referenciaRepo || '', guardadoTs: v1.guardadoTs || 0 });
    if (v1.pantalla) s.pantalla = env(v1.pantalla);
    if (v1.youtube) s.youtube = env(v1.youtube);
    if (v1.comandoCrono) s.crono = env(v1.comandoCrono);
    return s;
}
