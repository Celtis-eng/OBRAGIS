'use strict';
/* OBRA-GIS · Combinar obras: juntar el paquete de otro técnico con la obra que ya tienes, registro a registro.
   Parte de la app (los ficheros js/ se cargan en orden desde index.html y comparten el ámbito global).
   - Cada actuación, anotación y capa lleva un identificador global (gid) que viaja en los paquetes: así se reconoce
     el mismo registro en dos móviles aunque cada uno lo guarde con su propio id.
   - Los borrados dejan una «lápida» (tomb:<obra>) que también viaja: lo que se borró en un móvil no reaparece al combinar.
   - Gana el cambio más reciente; si los dos móviles cambiaron lo mismo, se dice cuál se ha quedado. Se puede deshacer. */
const gidOf = r => (r && (r.gid || r.id)) || '';
// Clave de reserva para obras importadas antes de 1.20.6 (sin gid): tipo + fecha de creación (viaja intacta en los paquetes)
const altKeyAct = a => `a|${a.type}|${a.created || 0}`;
const altKeyNote = n => `n|${n.created || 0}|${Math.round((+n.lat || 0) * 1e5)}|${Math.round((+n.lng || 0) * 1e5)}`;

/* ---- Lápidas de lo borrado ---- */
let tombSkip = 0; // al borrar una obra entera no hacen falta lápidas
const TOMB_MAX = 5000;
async function tombsOf(obraId) { try { return (await DB.get('kv', 'tomb:' + obraId)) || []; } catch (e) { return []; } }
async function tombAdd(obraId, list) {
  if (!obraId || !list.length) return;
  const t = await tombsOf(obraId), have = new Set(t.map(x => x.id));
  list.forEach(x => { if (!have.has(x.id)) t.push(x); });
  await DB.put('kv', t.slice(-TOMB_MAX), 'tomb:' + obraId).catch(() => {});
}
{ const del0 = DB.del;
  DB.del = async (s, k) => {
    if (!tombSkip && (s === 'acts' || s === 'notes')) {
      try {
        const r = (s === 'acts' ? acts.get(k) : notes.get(k)) || await DB.get(s, k);
        if (r && r.obraId) await tombAdd(r.obraId, [{ id: gidOf(r), alt: s === 'acts' ? altKeyAct(r) : altKeyNote(r), tipo: s === 'acts' ? 'actuacion' : 'anotacion', fecha: new Date().toISOString() }]);
      } catch (e) { /* la lápida es una ayuda: el borrado sigue */ }
    }
    return del0(s, k);
  };
}

/* ---- Combinar ---- */
let mergeUndo = null;
const recT = r => r.updated || r.created || 0;
const actSig = a => JSON.stringify([a.type, a.side, Math.round(a.d0 * 2), Math.round(a.d1 * 2), a.params || {}, (a.text || '').trim(), a.prio || '', (a.media || []).length]);
const noteSig = n => JSON.stringify([(n.title || '').trim(), (n.text || '').trim(), Math.round(n.lat * 1e6), Math.round(n.lng * 1e6), (n.media || []).length, n.ficha ? 1 : 0]);
const mediaUnion = (a, b) => { const out = [...(a || [])], seen = new Set(out.map(m => m.kind + '|' + m.t + '|' + (m.blob ? m.blob.size : 0)));
  (b || []).forEach(m => { const k = m.kind + '|' + m.t + '|' + (m.blob ? m.blob.size : 0); if (!seen.has(k)) { seen.add(k); out.push(m); } }); return out; };

async function mergeObraPackage(zip, pre, meta, exists, fname) {
  toast('Combinando la obra…', 15000);
  const obraId = exists.id;
  const [L0, N0, A0] = await Promise.all([DB.all('layers'), DB.all('notes'), DB.all('acts')]);
  const myLays = L0.filter(x => x.obraId === obraId), myNotes = N0.filter(x => x.obraId === obraId), myActs = A0.filter(x => x.obraId === obraId);
  const snap = { layers: myLays.map(x => ({ ...x })), notes: myNotes.map(x => ({ ...x })), acts: myActs.map(x => ({ ...x })), tomb: await tombsOf(obraId) };
  const myTomb = new Set(snap.tomb.flatMap(x => [x.id, x.alt]).filter(Boolean));
  const res = { capas: 0, nuevas: [], actualizadas: [], borradas: [], conflictos: [], yaBorradas: 0 };
  const readFC = async path => { const f = zip.file(pre + path); return f ? JSON.parse(await f.async('string')).features || [] : []; };
  const readMedia = async list => {
    const out = [];
    for (const m of list || []) {
      const f = zip.file(pre + m.archivo); if (!f) continue;
      const ext = m.archivo.split('.').pop().toLowerCase();
      out.push({ id: uid(), kind: { foto: 'photo', video: 'video', audio: 'audio' }[m.tipo] || 'photo', blob: new Blob([await f.async('arraybuffer')], { type: m.mime || MIME_EXT[ext] || '' }), mime: m.mime || MIME_EXT[ext] || '', t: Date.parse(m.fecha) || Date.now(), ...(m.origen ? { from: m.origen } : {}) });
    }
    return out;
  };
  const idMap = {}; const writes = []; // se escribe todo al final: si algo falla al leer el paquete, la obra queda como estaba
  try {
    // 1) Capas: la misma (por gid o por tipo y nombre) se conserva tal cual; las nuevas se añaden; los anchos se suman
    for (const c of meta.capas || []) {
      const g = c.id_global || c.id;
      const mine = myLays.find(l => gidOf(l) === g || l.id === g) || myLays.find(l => (l.type || 'kml') === c.tipo && l.name === c.nombre);
      if (mine) {
        idMap[c.id] = mine.id;
        if (c.anchos && typeof c.anchos === 'object') { const w = { ...(mine.widths || {}) }; let ch = false; for (const [k, v] of Object.entries(c.anchos)) if (!(k in w)) { w[k] = v; ch = true; } if (ch) writes.push(['layers', { ...mine, widths: w }]); }
        continue;
      }
      const nid = uid(); idMap[c.id] = nid;
      const base = { id: nid, gid: g, obraId, type: c.tipo, name: c.nombre, folder: c.carpeta, order: c.orden, visible: c.visible, opacity: c.opacidad, created: Date.parse(c.creada) || Date.now() };
      if (c.dibujada) base.drawn = true;
      if (c.tipo === 'kml') { const f = zip.file(pre + c.archivo); if (!f) continue; Object.assign(base, { text: await f.async('string'), color: c.color || PALETTE[0] }); }
      if (c.tipo === 'wms') Object.assign(base, { kind: c.servicio, url: c.url, layers: c.capas_wms, info: c.consulta, cover: c.cobertura, attribution: c.atribucion, maxNative: c.zoom_max_nativo || undefined });
      if (c.tipo === 'photos') base.order = 0;
      if (c.anchos) base.widths = c.anchos;
      if (c.pk_cada_m) base.pkStep = c.pk_cada_m;
      if (c.elementos_ocultos) base.hiddenFeats = c.elementos_ocultos;
      if (DEFAULT_FOLDER[c.tipo] === c.carpeta) delete base.folder;
      writes.push(['layers', base]); res.capas++;
    }
    // 2) Actuaciones y anotaciones, registro a registro
    const merge = async (kind, feats, mine, build, sig, alt, label) => {
      const byG = new Map(mine.map(r => [gidOf(r), r])), byAlt = new Map(mine.map(r => [alt(r), r]));
      for (const ft of feats) {
        const P = await build(ft); const g = gidOf(P);
        const L = byG.get(g) || byAlt.get(alt(P));
        if (!L) {
          if (myTomb.has(g) || myTomb.has(alt(P))) { res.yaBorradas++; continue; } // la borraste tú: no vuelve
          writes.push([kind, { ...P, id: uid(), obraId }]); res.nuevas.push(label(P)); continue;
        }
        if (sig(L) === sig(P)) { const mu = mediaUnion(L.media, P.media); if (mu.length !== (L.media || []).length) writes.push([kind, { ...L, media: mu }]); continue; }
        if (recT(P) > recT(L)) { writes.push([kind, { ...L, ...P, id: L.id, gid: gidOf(L), obraId, media: mediaUnion(P.media, L.media) }]); res.actualizadas.push(label(P)); continue; }
        // la tuya es más reciente: se queda; si en el otro móvil también se cambió, se avisa
        if (P.updated) res.conflictos.push(`${label(P)}: cambiada en los dos móviles; se queda la tuya (más reciente)`);
        const mu = mediaUnion(L.media, P.media); if (mu.length !== (L.media || []).length) writes.push([kind, { ...L, media: mu }]);
      }
    };
    await merge('acts', await readFC('datos/actuaciones.geojson'), myActs, async ft => {
      const p = ft.properties, gm = ft.geometry;
      const coords = gm.type === 'LineString' ? gm.coordinates.map(c => [c[1], c[0]]) : [[gm.coordinates[1], gm.coordinates[0]]];
      return { gid: p.id_global || p.id, layerId: idMap[p.capa_id] || null, featIdx: p.elemento, traceName: p.traza, layerName: p.capa, d0: p.pk_inicio_m, d1: p.pk_fin_m, type: p.tipo, side: p.margen_cod || 'izq', text: p.descripcion,
        created: Date.parse(p.fecha) || Date.now(), updated: Date.parse(p.actualizada) || undefined, params: cleanActParams(p.parametros), prio: ACT_PRIO[p.prioridad_cod] ? p.prioridad_cod : '', coords, media: await readMedia(p.multimedia) };
    }, actSig, altKeyAct, a => `${a.type} ${SIDE_ABBR[a.side] || ''} PK ${fmtPK(a.d0)}${a.d1 > a.d0 ? '–' + fmtPK(a.d1) : ''}`);
    await merge('notes', [...await readFC('datos/anotaciones.geojson'), ...await readFC('datos/fotos_importadas.geojson')], myNotes, async ft => {
      const p = ft.properties, [lng, lat] = ft.geometry.coordinates;
      return { gid: p.id_global || p.id, layerId: p.capa_id ? idMap[p.capa_id] || null : null, lat, lng, title: p.titulo, text: p.texto, created: Date.parse(p.fecha) || Date.now(), updated: Date.parse(p.actualizada) || undefined,
        src: p.origen_posicion, acc: p.precision_m, alt: p.altitud_m, dir: p.orientacion_grados, ficha: p.ficha || undefined, media: await readMedia(p.multimedia) };
    }, noteSig, altKeyNote, n => `Anotación «${n.title || 'sin título'}»`);
    // 3) Lo que se borró en el otro móvil se quita aquí, salvo que lo hayas cambiado después
    const theirTomb = Array.isArray(meta.borrados) ? meta.borrados : [];
    for (const t of theirTomb) {
      const list = t.tipo === 'anotacion' ? myNotes : myActs, alt = t.tipo === 'anotacion' ? altKeyNote : altKeyAct;
      const L = list.find(r => gidOf(r) === t.id || (t.alt && alt(r) === t.alt)); if (!L) continue;
      if (writes.some(([k, r]) => r && r.id === L.id)) continue;
      const lab = t.tipo === 'anotacion' ? `Anotación «${L.title || 'sin título'}»` : `${L.type} PK ${fmtPK(L.d0)}`;
      if (recT(L) > (Date.parse(t.fecha) || 0)) { res.conflictos.push(`${lab}: se borró en el otro móvil, pero la cambiaste después; se queda`); continue; }
      writes.push([t.tipo === 'anotacion' ? 'notes' : 'acts', null, L.id]); res.borradas.push(lab);
    }
  } catch (e) {
    console.error(e); toast(`No se pudo combinar ${fname}: ${e.message || e}. Tu obra sigue como estaba.`, 9000); return;
  }
  // 4) Escribir (las lápidas del otro móvil se suman a las tuyas)
  tombSkip++;
  try {
    for (const [k, r, delId] of writes) { if (r) await DB.put(k, r); else await DB.del(k, delId); }
  } finally { tombSkip--; }
  if (Array.isArray(meta.borrados)) await tombAdd(obraId, meta.borrados.filter(x => x && x.id).map(x => ({ id: String(x.id), alt: x.alt, tipo: x.tipo, fecha: x.fecha })));
  const fcF = zip.file(pre + 'datos/fichas_inspeccion.json'); // fichas de inspección: solo si aquí no hay ninguna
  if (fcF) { try { const cur = await DB.get('kv', 'ficha:' + obraId); if (!cur || !Object.keys(cur).length) { await fichaPackImport(zip, pre, obraId, idMap); } } catch (e) { /* nada */ } }
  mergeUndo = { obraId, snap };
  settings.obraMod = { ...(settings.obraMod || {}), [obraId]: Date.now() }; saveSettings();
  await loadObra(obraId, false);
  mergeSummary(exists.name, res);
}
function mergeSummary(name, r) {
  const li = (arr, max = 12) => arr.length ? `<ul class="mlist">${arr.slice(0, max).map(x => `<li>${esc(x)}</li>`).join('')}${arr.length > max ? `<li>… y ${arr.length - max} más</li>` : ''}</ul>` : '';
  const nada = !r.capas && !r.nuevas.length && !r.actualizadas.length && !r.borradas.length;
  const b = openSheet(`<h2>Obra combinada</h2><p class="sub">«${esc(name)}» con el paquete recibido</p>
    ${nada ? '<p><b>Ya estaba todo</b>: el paquete no trae nada que no tengas.</p>' : ''}
    ${r.nuevas.length ? `<h3 class="sh">${plural(r.nuevas.length, 'registro nuevo', 'registros nuevos')}</h3>${li(r.nuevas)}` : ''}
    ${r.actualizadas.length ? `<h3 class="sh">${plural(r.actualizadas.length, 'actualizado', 'actualizados')} (cambiados después en el otro móvil)</h3>${li(r.actualizadas)}` : ''}
    ${r.borradas.length ? `<h3 class="sh">${plural(r.borradas.length, 'quitado', 'quitados')} (se borraron en el otro móvil)</h3>${li(r.borradas)}` : ''}
    ${r.capas ? `<p>${plural(r.capas, 'capa nueva', 'capas nuevas')}.</p>` : ''}
    ${r.yaBorradas ? `<p class="hint">${plural(r.yaBorradas, 'registro del paquete no se ha añadido', 'registros del paquete no se han añadido')} porque lo${r.yaBorradas === 1 ? '' : 's'} habías borrado tú.</p>` : ''}
    ${r.conflictos.length ? `<div class="fwarn" role="alert"><b>Revisa:</b>${li(r.conflictos, 20)}</div>` : ''}
    <div class="acts"><button class="btn pri full" data-a="ok">Hecho</button>${nada ? '' : '<button class="btn full" data-a="undo">Deshacer la combinación</button>'}</div>`);
  b.querySelector('[data-a=ok]').onclick = () => closeSheet();
  const u = b.querySelector('[data-a=undo]'); if (u) u.onclick = () => undoMerge();
}
async function undoMerge() {
  const m = mergeUndo; if (!m) return; mergeUndo = null;
  const [L0, N0, A0] = await Promise.all([DB.all('layers'), DB.all('notes'), DB.all('acts')]);
  tombSkip++;
  try {
    for (const [s, all, prev] of [['layers', L0, m.snap.layers], ['notes', N0, m.snap.notes], ['acts', A0, m.snap.acts]]) {
      const keep = new Set(prev.map(x => x.id));
      for (const x of all.filter(x => x.obraId === m.obraId && !keep.has(x.id))) await DB.del(s, x.id);
      for (const x of prev) await DB.put(s, x);
    }
  } finally { tombSkip--; }
  await DB.put('kv', m.snap.tomb, 'tomb:' + m.obraId).catch(() => {});
  closeSheet(); await loadObra(m.obraId, false); toast('Combinación deshecha: la obra está como antes.', 5000);
}
