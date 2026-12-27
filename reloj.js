// ============================================================
//  reloj.js — Cálculo del cronómetro y del tiempo de descuento
//
//  Lo usan el panel y el overlay. Cada cliente calcula el tiempo
//  a partir del último comando del cronómetro (no se envía nada
//  cada segundo).
//
//  El comando guarda en `segundosEnPausa` los segundos "brutos":
//    - Ascendente: pueden pasar del minuto Fin (lo que sobra es descuento).
//    - Descendente: pueden ser negativos (lo que baja de 0 es descuento).
// ============================================================

import { ahora } from './sync.js';

// Segundos brutos (sin limitar) en este instante.
// tsReferencia está en la hora común (la del servidor de Ably), no en la del aparato.
export function segundosBrutos(cmd) {
    if (!cmd) return 0;
    let s = cmd.segundosEnPausa || 0;
    if (cmd.accion === 'arrancar' && cmd.config) {
        const transcurrido = (ahora() - cmd.tsReferencia) / 1000;
        s = cmd.config.esAscendente ? s + transcurrido : s - transcurrido;
    }
    return s;
}

// { principal, descuento }: segundos enteros. `descuento` es null si no hay descuento.
export function estadoReloj(cmd) {
    if (!cmd || !cmd.config) return { principal: 0, descuento: null };
    const c = cmd.config;
    const bruto = segundosBrutos(cmd);
    if (c.esAscendente) {
        const limite = (c.limiteMinutos || 0) * 60;
        if (bruto >= limite) return { principal: limite, descuento: Math.floor(bruto - limite) };
        return { principal: Math.max(0, Math.floor(bruto)), descuento: null };
    }
    if (bruto <= 0) return { principal: 0, descuento: Math.floor(-bruto) };
    return { principal: Math.ceil(bruto), descuento: null };
}

// Momento (ms) en que el reloj llega al final de la parte, o null si no está corriendo
// o ya estaba en el descuento cuando se envió el comando.
export function momentoFinParte(cmd) {
    if (!cmd || cmd.accion !== 'arrancar' || !cmd.config) return null;
    const c = cmd.config;
    const restante = c.esAscendente
        ? (c.limiteMinutos || 0) * 60 - (cmd.segundosEnPausa || 0)
        : (cmd.segundosEnPausa || 0);
    if (restante <= 0) return null;
    return cmd.tsReferencia + restante * 1000;
}

export function formatoTiempo(segs) {
    segs = Math.max(0, Math.floor(segs));
    const m = Math.floor(segs / 60);
    const s = segs % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

export function formatoDescuento(segs) {
    return '+' + formatoTiempo(segs);
}
