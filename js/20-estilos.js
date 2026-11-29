'use strict';
/* OBRA-GIS · Estilo de etiquetas y marcadores: color, fondo, tamaño, forma y si se ven.
   Parte de la app (los ficheros js/ se cargan en orden desde index.html y comparten el ámbito global).
   Las etiquetas del mapa (PK, actuaciones, anchos, nombres de los elementos KML y títulos de anotaciones) y los
   marcadores (fotos hechas con la app, fotos importadas, vídeos, notas de voz y notas) se configuran en Menú › Ajustes. */
const LAB_DEF = {
  pk: { t: 'Puntos kilométricos (PK)', ej: '1+250', color: '#ffffff', bg: '#102018', size: 12, shape: 'texto', show: true },
  act: { t: 'Actuaciones', ej: 'Limpieza de cunetas AM', color: '#ffffff', bg: '#0b1a12', size: 12.5, shape: 'caja', show: true },
  w: { t: 'Anchos del camino', ej: '4,50 m', color: '#1f1a00', bg: '#ffd43b', size: 11, shape: 'caja', show: true },
  kml: { t: 'Nombres de los elementos KML', ej: 'Ramal principal R-1', color: '#ffffff', bg: '#102018', size: 12, shape: 'texto', show: false, layerColor: true },
  notes: { t: 'Títulos de anotaciones y fotos', ej: 'Caño aterrado', color: '#14231d', bg: '#ffffff', size: 11, shape: 'pastilla', show: false },
};
const PIN_DEF = { size: 34, shape: 'gota', colors: { photo: '#1971c2', photoImp: '#0ca678', video: '#9c36b5', audio: '#2b8a3e', note: '#e8590c' } };
const PIN_NAMES = { photo: 'Fotos hechas con la app', photoImp: 'Fotos importadas', video: 'Vídeos', audio: 'Notas de voz', note: 'Notas sin foto' };
const SHAPES = { texto: 'Solo texto (con halo)', caja: 'Caja', pastilla: 'Pastilla redondeada', borde: 'Con borde' };
const labOf = k => ({ ...LAB_DEF[k], ...((settings.lab || {})[k] || {}) });
const pinCfg = () => { const p = settings.pins || {}; return { ...PIN_DEF, ...p, colors: { ...PIN_DEF.colors, ...(p.colors || {}) } }; };
const LAB_SEL = { pk: '.pk-label span', act: '.act-label span', w: '.w-label span', kml: '.kml-label span', notes: '.pin .ntl' };
function labRule(k) {
  const c = labOf(k), sel = LAB_SEL[k], halo = `0 0 2px ${c.bg},0 0 3px ${c.bg},0 0 4px ${c.bg}`;
  if (!c.show) return `${sel}{display:none!important}`;
  const box = c.shape === 'texto' ? `background:transparent!important;border:0!important;padding:0!important;text-shadow:${halo}!important;box-shadow:none!important;`
    : c.shape === 'borde' ? `background:color-mix(in srgb,${c.bg} 80%,transparent)!important;${k === 'act' ? 'border-style:solid!important;border-width:2px 2px 2px 5px!important;' : `border:2px solid ${c.color}!important;`}padding:1px 6px!important;border-radius:4px!important;text-shadow:none!important;`
    : `background:${c.bg}!important;padding:2px 7px!important;border-radius:${c.shape === 'pastilla' ? '999px' : '3px'}!important;text-shadow:none!important;`;
  return `${sel}{color:${c.color}!important;font-size:${c.size}px!important;${box}${k === 'act' && (c.shape === 'caja' || c.shape === 'pastilla') ? 'border-left-width:5px!important;border-left-style:solid!important;' : ''}}`;
}
function labApply() {
  let el = $('#labStyle'); if (!el) { el = document.createElement('style'); el.id = 'labStyle'; document.head.appendChild(el); }
  const p = pinCfg(), k = p.size / 34;
  const shape = p.shape === 'circulo' ? 'border-radius:50%!important;transform:none!important;' : p.shape === 'cuadrado' ? 'border-radius:7px!important;transform:none!important;' : '';
  el.textContent = Object.keys(LAB_DEF).map(labRule).join('\n') + `
.leaflet-marker-icon .pin{transform:scale(${k});transform-origin:50% 95%}
.pin span{${shape}}
.pin.photo{--c:${p.colors.photo}}.pin.photo.imp{--c:${p.colors.photoImp}}.pin.video{--c:${p.colors.video}}.pin.audio{--c:${p.colors.audio}}.pin.note{--c:${p.colors.note}}
.kml-label span{position:absolute;transform:translate(-50%,-50%);white-space:nowrap;font-weight:700;font-family:system-ui,sans-serif}
.pin .ntl{position:absolute;left:50%;top:44px;transform:translateX(-50%);white-space:nowrap;font-style:normal;font-weight:700;font-family:system-ui,sans-serif;max-width:180px;overflow:hidden;text-overflow:ellipsis}`;
}
// Nombres de los elementos KML sobre el mapa (si se activan): en el punto, a mitad de la línea o en el centro del polígono
const namesLayer = L.layerGroup().addTo(map);
function drawNames() {
  namesLayer.clearLayers(); const c = labOf('kml'); if (!c.show || map.getZoom() < 14) return;
  const b = map.getBounds().pad(0.1); let n = 0;
  for (const e of layers.values()) {
    if (typeOf(e.rec) !== 'kml' || !e.rec.visible || !e.feats) continue;
    e.feats.forEach((f, i) => {
      if (n > 600 || (typeof isFeatHidden === 'function' && isFeatHidden(e.rec, i))) return;
      let q = f.type === 'ln' ? pointAtPK(f, f.length / 2) : { lat: f.start[0], lng: f.start[1] };
      if (f.type === 'ln' && !b.contains([q.lat, q.lng])) { // la mitad queda fuera: el nombre va en el vértice visible más cercano al centro de la pantalla
        const cen = map.getCenter(); let best = null, bd = Infinity;
        f.parts.forEach(pt => pt.t === 'ln' && pt.c.forEach(c => { if (!b.contains(c)) return; const dd = cen.distanceTo(c); if (dd < bd) { bd = dd; best = c; } }));
        if (best) q = { lat: best[0], lng: best[1] };
      }
      if (!b.contains([q.lat, q.lng])) return;
      const col = c.layerColor ? (e.rec.color || c.color) : c.color;
      L.marker([q.lat, q.lng], { interactive: false, keyboard: false, pane: 'pk', icon: L.divIcon({ className: 'kml-label', html: `<span style="${c.layerColor ? `color:${esc(col)}!important` : ''}">${esc(f.name)}</span>`, iconSize: [0, 0] }) }).addTo(namesLayer); n++;
    });
  }
}
{ const pk0 = drawPK; drawPK = function () { pk0.apply(this, arguments); drawNames(); }; }
function redrawLabels() { labApply(); drawPK(); drawActs(); if (typeof drawWidths === 'function') drawWidths(); notes.forEach(n => drawNote(n)); }
function estilosSheet() {
  const lab = { ...LAB_DEF }; Object.keys(lab).forEach(k => { lab[k] = labOf(k); }); const pin = pinCfg();
  const sample = (k, c) => `<span class="labprev" style="color:${c.color};font-size:${c.size}px;${c.shape === 'texto' ? `text-shadow:0 0 2px ${c.bg},0 0 3px ${c.bg},0 0 4px ${c.bg}` : c.shape === 'borde' ? `border:2px solid ${c.color};background:color-mix(in srgb,${c.bg} 80%,transparent);padding:1px 6px;border-radius:4px` : `background:${c.bg};padding:2px 7px;border-radius:${c.shape === 'pastilla' ? '999px' : '3px'}`}${k === 'act' && c.shape !== 'texto' ? ';border-left:5px solid #2b8a3e' : ''}">${esc(c.ej)}</span>`;
  const b = openSheet(`<h2>Etiquetas y marcadores</h2><p class="sub">Cómo se ven en el mapa. Los cambios se aplican al momento.</p>
    ${Object.keys(lab).map(k => { const c = lab[k]; return `<div class="labrow" data-k="${k}">
      <div class="labhead"><label class="opt"><input type="checkbox" data-f="show" ${c.show ? 'checked' : ''}><b>${esc(c.t)}</b></label><div class="labsample">${sample(k, c)}</div></div>
      <div class="labctl"><label>Texto<input type="color" data-f="color" value="${c.color}"></label><label>Fondo<input type="color" data-f="bg" value="${c.bg}"></label>
        <label>Forma<select data-f="shape">${Object.entries(SHAPES).map(([v, t]) => `<option value="${v}" ${c.shape === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="grow">Tamaño <output>${c.size}</output><input type="range" min="8" max="22" step="0.5" data-f="size" value="${c.size}"></label>
        ${k === 'kml' ? `<label class="opt"><input type="checkbox" data-f="layerColor" ${c.layerColor ? 'checked' : ''}>Texto del color de su capa</label>` : ''}</div></div>`; }).join('')}
    <h3 class="sh">Marcadores de anotaciones y fotos</h3>
    <div class="labctl pins"><label>Forma<select id="pinShape"><option value="gota" ${pin.shape === 'gota' ? 'selected' : ''}>Gota</option><option value="circulo" ${pin.shape === 'circulo' ? 'selected' : ''}>Círculo</option><option value="cuadrado" ${pin.shape === 'cuadrado' ? 'selected' : ''}>Cuadrado</option></select></label>
      <label class="grow">Tamaño <output>${pin.size}</output><input type="range" min="24" max="52" step="2" id="pinSize" value="${pin.size}"></label></div>
    <div class="pincols">${Object.entries(PIN_NAMES).map(([k, t]) => `<label class="pincol"><input type="color" data-pc="${k}" value="${pin.colors[k]}"><span>${t}</span></label>`).join('')}</div>
    <p class="hint">Las fotos importadas (con GPS, por marca de agua o de la galería) llevan su propio color para distinguirlas de las que haces con la app.</p>
    <div class="acts"><button class="btn full" data-a="reset">Volver a los valores de fábrica</button></div>`);
  const save = () => { saveSettings(); redrawLabels(); };
  b.querySelectorAll('.labrow').forEach(row => { const k = row.dataset.k;
    row.querySelectorAll('[data-f]').forEach(inp => inp.addEventListener('input', () => {
      const f = inp.dataset.f, v = inp.type === 'checkbox' ? inp.checked : inp.type === 'range' ? +inp.value : inp.value;
      settings.lab = { ...(settings.lab || {}), [k]: { ...((settings.lab || {})[k] || {}), [f]: v } };
      if (inp.type === 'range') inp.parentNode.querySelector('output').textContent = inp.value;
      row.querySelector('.labsample').innerHTML = sample(k, labOf(k)); save(); })); });
  const setPin = patch => { settings.pins = { ...(settings.pins || {}), ...patch }; save(); };
  $('#pinSize').addEventListener('input', e => { e.target.parentNode.querySelector('output').textContent = e.target.value; setPin({ size: +e.target.value }); });
  $('#pinShape').addEventListener('change', e => setPin({ shape: e.target.value }));
  b.querySelectorAll('[data-pc]').forEach(inp => inp.addEventListener('input', () => setPin({ colors: { ...((settings.pins || {}).colors || {}), [inp.dataset.pc]: inp.value } })));
  b.querySelector('[data-a=reset]').onclick = () => { delete settings.lab; delete settings.pins; save(); estilosSheet(); toast('Etiquetas y marcadores como de fábrica.'); };
}
labApply();
