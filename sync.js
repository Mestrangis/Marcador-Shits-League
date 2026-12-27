// ============================================================
//  sync.js — Sincronización por Ably, pensada para un wifi malo
//
//  El estado va en secciones independientes, cada una en su mensaje:
//    marcador  · goles, goleadores y color          (partido.js)
//    plantilla · jugadores (solo cuando cambian)
//    pantalla  · zona segura del overlay
//    youtube   · vídeo de YouTube en el overlay
//    crono     · último comando del cronómetro (incluye la parte)
//  Cada mensaje lleva { rev, de, datos }: `rev` es la revisión de esa sección
//  y `de` el id del cliente que lo envía. Solo se acepta una revisión mayor
//  que la que ya se tiene (si empatan, gana el id mayor, para que todos
//  acaben igual). Al publicar se usa la revisión más alta vista + 1.
//
//  Al abrirse, nadie publica nada hasta estar sincronizado: espera a que
//  Ably conecte, pide el estado y se queda con la revisión más alta. Si en
//  unos 4 s no contesta nadie (más si Ably mide mucha latencia), usa su copia
//  local (sin publicarla). La copia local es provisional: lo que llegue por
//  la red la sustituye siempre, aunque llegue tarde.
//  A cada petición contesta un único cliente: el overlay o, si no hay,
//  el panel sincronizado con el id menor.
//
//  Mensajes sueltos (no son estado): gol, sonido, aviso, ping/pong.
// ============================================================

import { fusionarMarcador, migrarEstadoV1 } from './partido.js';

const ABLY_API_KEY = 'uCTK1Q.6yX8Eg:JOYqaUCKbdvjnC6OWYLh1PbFMmDssY-Swq_0g89www4';
const CHANNEL_NAME = 'marcador-futbol-shitsleague';
const STORAGE_KEY = 'marcador-estado-v2';
const STORAGE_KEY_V1 = 'marcador-estado';
const ESPERA_RESPUESTA = 4000;   // sin respuesta en este tiempo → copia local

export const SECCIONES = ['marcador', 'plantilla', 'pantalla', 'youtube', 'crono', 'previa', 'estiloMarcador', 'celebraciones'];
export const CLIENTE_ID = 'c' + Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 9);

const FUSIONES = { marcador: fusionarMarcador };

let rol = 'panel';
let ably = null;
let canal = null;
let sincronizado = false;
let comoSincronizado = null;
let temporizadorSync = null;
let reintentoSync = null;

const secciones = {};    // nombre → { rev, de, datos }
const maxRev = {};       // nombre → revisión más alta vista
// Secciones que solo vienen de la copia local de este dispositivo: pueden ser de
// otro día, así que cualquier versión que llegue por la red las sustituye
// (aunque su revisión sea menor) y nunca se reenvían a los demás.
const provisionales = new Set();

const cb = { seccion: {}, sincronizado: [], conexion: [], gol: [], sonido: [], aviso: [], presencia: [], latencia: [], desfase: [] };
const avisar = (lista, ...args) => lista.forEach(f => { try { f(...args); } catch (e) { console.error(e); } });

// ------------------------------------------------------------
//  Copia local (localStorage)
// ------------------------------------------------------------
function cargarLocal() {
    let datos = null;
    try { datos = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch (e) {}
    if (!datos) {
        try { datos = migrarEstadoV1(JSON.parse(localStorage.getItem(STORAGE_KEY_V1))); } catch (e) {}
    }
    if (!datos) return;
    SECCIONES.forEach(n => {
        const s = datos[n];
        if (s && typeof s.rev === 'number') { secciones[n] = s; maxRev[n] = s.rev; provisionales.add(n); }
    });
}

let temporizadorGuardar = null;
function guardarLocal() {
    if (temporizadorGuardar) return;
    temporizadorGuardar = setTimeout(() => {
        temporizadorGuardar = null;
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(secciones)); } catch (e) {}
    }, 400);
}
window.addEventListener('pagehide', () => {
    if (temporizadorGuardar) { clearTimeout(temporizadorGuardar); temporizadorGuardar = null; }
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(secciones)); } catch (e) {}
});

// ------------------------------------------------------------
//  Revisiones
// ------------------------------------------------------------
function gana(entrante, actual) {
    if (!actual) return true;
    return entrante.rev > actual.rev || (entrante.rev === actual.rev && entrante.de > actual.de);
}

function recibirSeccion(nombre, msg) {
    if (!SECCIONES.includes(nombre) || !msg || typeof msg.rev !== 'number' || msg.datos === undefined) return;
    maxRev[nombre] = Math.max(maxRev[nombre] || 0, msg.rev);
    const actual = secciones[nombre];
    if (actual && actual.rev === msg.rev && actual.de === msg.de) { provisionales.delete(nombre); return; }   // ya lo tengo
    if (provisionales.has(nombre)) {
        // Lo de la red manda sobre la copia local (y no se mezcla con ella)
        provisionales.delete(nombre);
        secciones[nombre] = msg;
        guardarLocal();
        avisar(cb.seccion[nombre] || [], msg.datos, msg);
        return;
    }
    const fusion = FUSIONES[nombre];
    if (gana(msg, actual)) {
        secciones[nombre] = msg;
        guardarLocal();
        avisar(cb.seccion[nombre] || [], msg.datos, msg);
        // Lo que yo tenía y el nuevo no (p. ej. un gol marcado a la vez en otro panel)
        if (fusion && actual && puedeFusionar()) {
            const f = fusion(msg.datos, actual.datos);
            if (f) publicarSeccion(nombre, f, true);
        }
    } else if (fusion && actual && puedeFusionar()) {
        const f = fusion(actual.datos, msg.datos);
        if (f) publicarSeccion(nombre, f, true);
    }
}

function puedeFusionar() { return sincronizado && rol === 'panel'; }

function publicarSeccion(nombre, datos, avisarLocal) {
    const rev = Math.max(maxRev[nombre] || 0, secciones[nombre] ? secciones[nombre].rev : 0) + 1;
    const msg = { rev, de: CLIENTE_ID, datos };
    maxRev[nombre] = rev;
    secciones[nombre] = msg;
    provisionales.delete(nombre);
    guardarLocal();
    if (canal) canal.publish(nombre, msg).catch(() => {});
    if (avisarLocal) avisar(cb.seccion[nombre] || [], datos, msg);
    return msg;
}

// ------------------------------------------------------------
//  Arranque y sincronización inicial
// ------------------------------------------------------------
// Lo de la copia local que en la red no existe (p. ej. un cronómetro de otro día)
// se descarta: se avisa con datos = null
function descartarProvisionales() {
    if (!provisionales.size) return;
    provisionales.forEach(n => {
        delete secciones[n];
        avisar(cb.seccion[n] || [], null, null);
    });
    provisionales.clear();
    guardarLocal();
}

// como: 'red' (alguien contestó) o 'local' (nadie contestó a tiempo: copia local).
// Si después de 'local' llega la respuesta, se pasa a 'red'.
function marcarSincronizado(como) {
    if (sincronizado && !(como === 'red' && comoSincronizado === 'local')) return;
    if (como === 'red') descartarProvisionales();
    const yaLoEstaba = sincronizado;
    sincronizado = true;
    comoSincronizado = como;
    clearTimeout(temporizadorSync); clearTimeout(reintentoSync);
    if (!yaLoEstaba && canal) canal.presence.update({ rol, sinc: true }).catch(() => {});
    avisar(cb.sincronizado, como);
}

function pedirEstado() {
    if (canal) canal.publish('solicitar_estado', { de: CLIENTE_ID }).catch(() => {});
}

let esperandoRespuesta = false;
// ------------------------------------------------------------
//  Reloj común: la hora del servidor de Ably
//  Cada aparato tiene su propia hora (puede ir segundos adelantada o
//  atrasada). Todo lo que se compara entre aparatos (cronómetro, goles,
//  sonidos, avisos) usa ahora(), que es la hora de este aparato corregida
//  con la diferencia medida con el servidor de Ably.
// ------------------------------------------------------------
let desfase = null;            // ms que hay que sumar a Date.now() (null = sin medir)
let midiendoHora = false;
const MEDIR_HORA_CADA = 5 * 60 * 1000;

// Hora común en ms. Sin medida todavía, la del aparato.
export function ahora() { return Date.now() + (desfase || 0); }
// Diferencia medida (ms, servidor − aparato) o null
export function desfaseReloj() { return desfase; }
export function onDesfase(f) { cb.desfase.push(f); if (desfase !== null) f(desfase); }

async function medirHora() {
    if (!ably || midiendoHora || ably.connection.state !== 'connected') return;
    midiendoHora = true;
    try {
        let mejor = null;
        // 3 muestras; vale la de menor ida y vuelta (la menos afectada por la red)
        for (let i = 0; i < 3; i++) {
            const t0 = Date.now(), p0 = performance.now();
            const servidor = await Promise.race([ably.time(), new Promise((_, no) => setTimeout(no, 5000, new Error('sin respuesta')))]);
            const rtt = performance.now() - p0;
            const d = (Number(servidor) + rtt / 2) - (t0 + rtt);
            if (!mejor || rtt < mejor.rtt) mejor = { rtt, d };
        }
        desfase = Math.round(mejor.d);
        avisar(cb.desfase, desfase);
    } catch (e) {
        console.warn('sync.js: no se pudo medir la hora del servidor', e);
    } finally {
        midiendoHora = false;
    }
}
setInterval(medirHora, MEDIR_HORA_CADA);

async function alConectar() {
    medirHora();
    pedirEstado();
    if (sincronizado || esperandoRespuesta) return;
    esperandoRespuesta = true;
    // Con buena red se espera 4 s. Con mucha latencia hace falta más: la petición
    // y la respuesta cruzan la red dos veces cada una (ida y vuelta a Ably).
    const t0 = performance.now();
    let rtt = 3000;
    try { rtt = await Promise.race([ably.connection.ping(), new Promise(ok => setTimeout(ok, 3000, 3000))]); } catch (e) {}
    const espera = Math.min(15000, Math.max(ESPERA_RESPUESTA, 3 * (Number(rtt) || 0) + 1000));
    const quedan = Math.max(0, espera - (performance.now() - t0));
    if (sincronizado) return;
    // Se repite la petición por si la primera se perdió
    reintentoSync = setTimeout(pedirEstado, quedan / 2);
    temporizadorSync = setTimeout(() => marcarSincronizado('local'), quedan);
}

async function elegidoParaResponder(pide) {
    try {
        const miembros = await Promise.race([
            canal.presence.get(),
            new Promise((_, ko) => setTimeout(() => ko(new Error('presencia lenta')), 1500))
        ]);
        const candidatos = miembros.filter(m => m.clientId !== pide && m.data && m.data.sinc);
        if (!candidatos.some(m => m.clientId === CLIENTE_ID)) candidatos.push({ clientId: CLIENTE_ID, data: { rol, sinc: true } });
        const de = r => candidatos.filter(m => m.data.rol === r).map(m => m.clientId).sort();
        return de('overlay')[0] || de('panel')[0];
    } catch (e) {
        return CLIENTE_ID;   // sin datos de presencia: contesta (mejor dos respuestas que ninguna)
    }
}

async function responderSolicitud(msg) {
    if (!sincronizado || !msg || msg.de === CLIENTE_ID) return;
    if (await elegidoParaResponder(msg.de) !== CLIENTE_ID) return;
    canal.publish('estado_completo', { para: msg.de, de: CLIENTE_ID, secciones }).catch(() => {});
}

function recibirEstadoCompleto(msg) {
    if (!msg || !msg.secciones || msg.de === CLIENTE_ID) return;
    const suyas = msg.secciones;
    SECCIONES.forEach(n => { if (suyas[n]) recibirSeccion(n, suyas[n]); });
    if (msg.para !== CLIENTE_ID) return;
    marcarSincronizado('red');
    // Si quien contesta va por detrás en algo que cambié yo en esta sesión (p. ej.
    // mientras estaba sin conexión), se le reenvía tal cual, sin cambiar la revisión.
    // Lo que solo venía de la copia local de este dispositivo no se reenvía nunca.
    SECCIONES.forEach(n => {
        const mia = secciones[n];
        if (mia && mia.de === CLIENTE_ID && (!suyas[n] || gana(mia, suyas[n]))) canal.publish(n, mia).catch(() => {});
    });
}

function cargarSDK() {
    return new Promise((resolve, reject) => {
        if (window.Ably) { resolve(); return; }
        const script = document.createElement('script');
        script.src = 'https://cdn.ably.com/lib/ably.min-2.js';
        script.onload = resolve;
        script.onerror = () => reject(new Error('No se pudo cargar el SDK de Ably'));
        document.head.appendChild(script);
    });
}

let presenciaCache = [];
async function refrescarPresencia() {
    try { presenciaCache = await canal.presence.get(); } catch (e) { return; }
    avisar(cb.presencia, presenciaCache);
}

export async function iniciarSync(opciones = {}) {
    rol = opciones.rol || 'panel';
    try {
        await cargarSDK();
    } catch (e) {
        console.error('sync.js:', e);
        avisar(cb.conexion, 'failed');
        return;
    }
    ably = new window.Ably.Realtime({ key: ABLY_API_KEY, clientId: CLIENTE_ID, echoMessages: false });
    canal = ably.channels.get(CHANNEL_NAME);

    ['connected', 'connecting', 'disconnected', 'suspended', 'closed', 'failed'].forEach(ev => {
        ably.connection.on(ev, () => {
            avisar(cb.conexion, ev);
            if (ev === 'connected') alConectar();
        });
    });

    SECCIONES.forEach(n => canal.subscribe(n, m => recibirSeccion(n, m.data)));
    canal.subscribe('solicitar_estado', m => responderSolicitud(m.data));
    canal.subscribe('estado_completo', m => recibirEstadoCompleto(m.data));
    canal.subscribe('gol', m => avisar(cb.gol, m.data));
    canal.subscribe('sonido', m => avisar(cb.sonido, m.data));
    canal.subscribe('aviso', m => avisar(cb.aviso, m.data));
    canal.subscribe('ping', m => {
        // El overlay contesta los pings para que el panel mida la latencia
        if (rol === 'overlay' && m.data && m.data.de) canal.publish('pong', { para: m.data.de, n: m.data.n }).catch(() => {});
    });
    canal.subscribe('pong', m => {
        const d = m.data;
        if (!d || d.para !== CLIENTE_ID || !pingsEnviados.has(d.n)) return;
        const rtt = Math.round(performance.now() - pingsEnviados.get(d.n));
        pingsEnviados.clear();
        avisar(cb.latencia, rtt);
    });

    canal.presence.subscribe(() => refrescarPresencia());
    canal.presence.enter({ rol, sinc: sincronizado }).catch(() => {});
    if (ably.connection.state === 'connected') alConectar();
}

// ------------------------------------------------------------
//  API
// ------------------------------------------------------------
cargarLocal();

export function leerSeccion(nombre) { return secciones[nombre] ? secciones[nombre].datos : null; }
export function revisionDe(nombre) { return secciones[nombre] ? secciones[nombre].rev : 0; }
export function onSeccion(nombre, f) { (cb.seccion[nombre] = cb.seccion[nombre] || []).push(f); }

// Publica una sección. No hace nada hasta estar sincronizado.
export function publicar(nombre, datos) {
    if (!sincronizado) return null;
    return publicarSeccion(nombre, datos, false);
}

export function estaSincronizado() { return sincronizado; }
export function formaDeSincronizar() { return comoSincronizado; }
export function onSincronizado(f) { cb.sincronizado.push(f); if (sincronizado) f(comoSincronizado); }
// Para trabajar sin conexión cuando Ably no llega a conectar
export function sincronizarSinConexion() { marcarSincronizado('local'); }

export function onConexionCambiada(f) {
    cb.conexion.push(f);
    f(ably ? ably.connection.state : 'connecting');
}

export function publicarGol(evento) { if (canal && sincronizado) canal.publish('gol', evento).catch(() => {}); }
export function onGol(f) { cb.gol.push(f); }

export function publicarSonido(nombre) { if (canal) canal.publish('sonido', { nombre, ts: ahora() }).catch(() => {}); }
export function onSonido(f) { cb.sonido.push(f); }

export function publicarAviso(aviso) { if (canal) canal.publish('aviso', { ...aviso, ts: ahora() }).catch(() => {}); }
export function onAviso(f) { cb.aviso.push(f); }

export function onPresencia(f) { cb.presencia.push(f); f(presenciaCache); }

let numPing = 0;
const pingsEnviados = new Map();
export function enviarPing() {
    if (!canal || !ably || ably.connection.state !== 'connected') return false;
    numPing++;
    pingsEnviados.set(numPing, performance.now());
    if (pingsEnviados.size > 5) pingsEnviados.delete(pingsEnviados.keys().next().value);
    canal.publish('ping', { de: CLIENTE_ID, n: numPing }).catch(() => {});
    return true;
}
export function onLatencia(f) { cb.latencia.push(f); }
export function estadoConexion() { return ably ? ably.connection.state : 'connecting'; }
