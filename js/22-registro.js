'use strict';
/* OBRA-GIS · Registro de errores: se guarda en el dispositivo (los últimos 500 apuntes) y se puede enviar con un toque.
   Parte de la app (los ficheros js/ se cargan en orden desde index.html y comparten el ámbito global).
   Apunta: errores de la app, avisos, mensajes mostrados y fichas abiertas (para saber qué se estaba haciendo).
   No sale del móvil salvo que lo envíes tú desde Menú › Ajustes › «Registro de errores». */
const LOG_KIND = { error: 'ERROR', aviso: 'aviso', mensaje: 'mensaje', ficha: 'ficha', inicio: 'INICIO' };
let logT = null, logReady = false;
function logSave() { if (!logReady) return; clearTimeout(logT); logT = setTimeout(() => DB.put('kv', LOGBUF.slice(-LOG_MAX), 'log').catch(() => {}), 1500); }
(async () => {
  try { const old = (await DB.get('kv', 'log')) || []; LOGBUF.unshift(...old.filter(e => e && e.t)); if (LOGBUF.length > LOG_MAX) LOGBUF.splice(0, LOGBUF.length - LOG_MAX); } catch (e) { /* sin registro anterior */ }
  logReady = true;
  logEv('inicio', `OBRA-GIS v${APP_VERSION} · ${NATIVE ? 'app Android' : 'navegador'} · ${navigator.userAgent}`);
})();
// guardar en cuanto la app pasa a segundo plano (Android puede cerrarla sin avisar)
document.addEventListener('visibilitychange', () => { if (document.hidden && logReady) DB.put('kv', LOGBUF.slice(-LOG_MAX), 'log').catch(() => {}); });
const logErrors = (days = 7) => LOGBUF.filter(e => e.k === 'error' && e.t > Date.now() - days * 864e5).length;
function logText() {
  const d = t => new Date(t).toLocaleString('es-ES');
  const head = [`Registro de OBRA-GIS v${APP_VERSION}`, `Generado: ${d(Date.now())}`, `Dispositivo: ${NATIVE ? 'app Android' : 'navegador'} · ${navigator.userAgent}`,
    `Pantalla: ${screen.width}×${screen.height} · ${navigator.onLine ? 'con conexión' : 'sin conexión'}`, `Errores en los últimos 7 días: ${logErrors()}`, ''];
  return head.concat(LOGBUF.map(e => `${d(e.t)}  [${LOG_KIND[e.k] || e.k}] ${e.m}${e.x ? '\n      ' + e.x.replace(/\n/g, '\n      ') : ''}`)).join('\n');
}
function registroSheet() {
  const last = LOGBUF.slice(-150).reverse(), nErr = logErrors();
  const b = openSheet(`<h2>Registro de errores</h2><p class="sub">${nErr ? `<b>${plural(nErr, 'error', 'errores')}</b> en los últimos 7 días` : 'Sin errores en los últimos 7 días'} · ${LOGBUF.length} apuntes guardados</p>
    <p class="hint">Si algo falla, envía este registro: dice qué pasó, cuándo y qué estabas haciendo. Se guarda solo en tu móvil y solo sale si lo envías tú.</p>
    <div class="acts"><button class="btn pri full" data-a="send">Enviar el registro</button></div>
    <div class="loglist">${last.map(e => `<div class="logrow ${e.k}"><small>${new Date(e.t).toLocaleString('es-ES')} · ${esc(LOG_KIND[e.k] || e.k)}</small><div>${esc(e.m)}</div>${e.x ? `<details><summary>Detalle</summary><pre>${esc(e.x)}</pre></details>` : ''}</div>`).join('') || '<p class="empty">Todavía no hay nada apuntado.</p>'}</div>
    <div class="acts"><button class="btn full" data-a="clear">Vaciar el registro</button></div>`);
  b.querySelector('[data-a=send]').onclick = () => saveBlob(new Blob([logText()], { type: 'text/plain' }), `registro_OBRA-GIS_${stamp()}.txt`).catch(e => toast('No se pudo preparar el registro: ' + (e.message || e)));
  b.querySelector('[data-a=clear]').onclick = async () => { if (!confirm('¿Vaciar el registro de errores?')) return; LOGBUF.length = 0; await DB.put('kv', [], 'log').catch(() => {}); registroSheet(); };
}
