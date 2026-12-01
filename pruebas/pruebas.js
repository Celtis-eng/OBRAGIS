// Batería de pruebas automáticas de OBRA-GIS. Uso (desde la carpeta del repositorio):
//   python3 -m http.server 8765 &   y luego   node pruebas/pruebas.js
// Devuelve código de salida 1 si falla alguna comprobación (así GitHub marca la entrega en rojo).
const { abrir, ok, resumen, DATOS } = require('./entorno.js');
const { leerBC3 } = require('./bc3check.js');
const esperar = ms => new Promise(r => setTimeout(r, ms));
const fs = require('fs'), path = require('path');

async function pkYNumeros() {
  const { browser, page: p, errores } = await abrir();
  const r = await p.evaluate(() => ({
    pk: [fmtPK(999.6), fmtPK(1999.5), fmtPK(0), fmtPK(12345)].join(' '),
    lee: ['1+250', '1250', '1.250', '1,250', '250 m', 'PK 1+250', '1+250,5'].map(parsePK).join(' '),
    num: ['4,5', '4.5', '4,5 m', '1.234,5', '20cm', 'abc'].map(parseNum).map(String).join(' '),
    csv: csvQ('=HYPERLINK("x")') + ' ' + csvQ('-3,5'),
  }));
  ok('PK sin «0+1000»', r.pk === '1+000 2+000 0+000 12+345', r.pk);
  ok('Lectura de PK', r.lee === '1250 1250 1250 1250 250 1250 1250.5', r.lee);
  ok('Lectura de números', r.num === '4.5 4.5 4.5 1234.5 20 NaN', r.num);
  ok('CSV a prueba de fórmulas', r.csv === `"'=HYPERLINK(""x"")" "-3,5"`, r.csv);
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function geometriaYPendientes() {
  const { browser, page: p, errores } = await abrir();
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml', DATOS + 'parcela_1ha.kml']); await esperar(700);
  const g = await p.evaluate(() => { const a = [...layers.values()].find(x => x.rec.name === 'parcela_1ha').feats[0], t = [...layers.values()].find(x => x.rec.name === 'pendientes_rangos').feats[0]; return { area: a.area, per: a.length, len: t.length }; });
  ok('Parcela de 1 ha', Math.abs(g.area - 10000) < 5 && Math.abs(g.per - 400) < 0.5, `${g.area.toFixed(1)} m² · ${g.per.toFixed(2)} m`);
  ok('Traza de 1.800 m', Math.abs(g.len - 1800) < 0.5, g.len.toFixed(2) + ' m');
  await p.evaluate(() => { const e = [...layers.values()].find(x => x.rec.name === 'pendientes_rangos'); slopeSheet(e.feats[0], e.rec, 0, e.feats[0].length, { autorun: true }); }); await esperar(1500);
  const cl = await p.evaluate(() => ($('#slClass') ? $('#slClass').innerText : '').replace(/\t/g, ' | '));
  ok('Tramificación 900/300/400/200 m', /Menor del 5 % \| 900 m/.test(cl) && /5 y el 10 % \| 300 m/.test(cl) && /10 y el 20 % \| 400 m/.test(cl) && /20 % o más \| 200 m/.test(cl), cl.split('\n').slice(1, 5).join(' / '));
  const kml = `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Hueco</name><Polygon><outerBoundaryIs><LinearRing><coordinates>-2.93,37.61 -2.928866,37.61 -2.928866,37.610898 -2.93,37.610898 -2.93,37.61</coordinates></LinearRing></outerBoundaryIs><innerBoundaryIs><LinearRing><coordinates>-2.929717,37.610225 -2.92915,37.610225 -2.92915,37.610674 -2.929717,37.610674 -2.929717,37.610225</coordinates></LinearRing></innerBoundaryIs></Polygon></Placemark><Placemark><name>Espacios</name><LineString><coordinates>-2.93, 37.61, 0 -2.92, 37.61, 0</coordinates></LineString></Placemark></Document></kml>`;
  await p.evaluate(async k => handleIncoming([new File([k], 'hueco.kml', { type: 'application/vnd.google-earth.kml+xml' })]), kml); await esperar(600);
  const h = await p.evaluate(() => { const e = [...layers.values()].find(x => x.rec.name === 'hueco'); return e ? { a: e.feats[0].area, l: e.feats[1].length } : null; });
  ok('Polígono con hueco y coordenadas con espacios', h && h.a > 7300 && h.a < 7700 && h.l > 800 && h.l < 900, JSON.stringify(h));
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function actuacionesYBorradores() {
  const { browser, page: p, errores } = await abrir({ tactil: true });
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(600);
  const nueva = (d0, d1, type) => p.evaluate(([d0, d1, type]) => { const e = [...layers.values()][0]; openActEditor({ rec: e.rec, f: e.feats[0], d0, d1, type }); }, [d0, d1, type]).then(() => esperar(450));
  await nueva(100, 300, 'Zahorra artificial');
  await p.fill('#pf_w', '4,2'); await p.fill('#pf_e', '20'); await p.dispatchEvent('#pf_e', 'input');
  const m = await p.evaluate(() => $('#aMeas').innerText.replace(/\s+/g, ''));
  ok('Mediciones de zahorra', /Superficie840m²/.test(m) && /Volumen168m³/.test(m) && /Pesoestimado378t/.test(m), m);
  await p.click('[data-a=save]'); await esperar(300);
  await nueva(600, 620, 'Sobreancho / abanico'); await p.fill('#pf_S', '3'); await p.dispatchEvent('#pf_S', 'input');
  ok('Abanico triangular ½·L·S', /30 m²/.test(await p.evaluate(() => $('#aMeas').innerText)));
  await p.click('[data-a=save]'); await esperar(300);
  // borrador: se cierra sin guardar y se recupera tras recargar
  await nueva(1000, 1000, 'Escollera'); await p.fill('#aText', 'falta escollera'); await p.click('#sheetX'); await esperar(300);
  await p.reload(); await esperar(1500);
  ok('Borrador recuperable tras cerrar y recargar', await p.evaluate(() => !!$('#draftBar') && !$('#draftBar').hidden));
  await p.click('#draftBar [data-d=go]'); await esperar(400);
  ok('El texto del borrador vuelve', await p.evaluate(() => $('#aText') && $('#aText').value === 'falta escollera'));
  await p.fill('#pf_e', '', { timeout: 500 }).catch(() => {});
  await p.fill('#pf_h', '-3'); await p.click('[data-a=save]'); await esperar(300);
  ok('Rechaza valores imposibles (mensaje junto al campo)', await p.evaluate(() => !!$('#aText') && /Altura/.test(($('#ferr_pf_h') || {}).textContent || '') && $('#pf_h').getAttribute('aria-invalid') === 'true'), await p.evaluate(() => ($('#ferr_pf_h') || {}).textContent));
  await p.fill('#pf_h', '2'); await p.fill('#pf_b', '1,5'); await p.fill('#aPk1', '1+050'); await p.dispatchEvent('#aPk1', 'change'); await esperar(100);
  await p.click('[data-a=save]'); await esperar(300);
  const res = await p.evaluate(() => [...acts.values()].map(a => `${a.type}:${a.d0}-${a.d1}`).sort().join(' '));
  ok('Tres actuaciones guardadas (con el PK cambiado justo antes de guardar)', res === 'Escollera:1000-1050 Sobreancho / abanico:600-620 Zahorra artificial:100-300', res);
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function tramoAndandoYRepetir() {
  const { browser, ctx, page: p, errores } = await abrir({ tactil: true, geo: { latitude: 37.61, longitude: -2.93 } });
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(600);
  const enPK = d => p.evaluate(d => { const f = [...layers.values()][0].feats[0], q = pointAtPK(f, d); return { latitude: q.lat + 0.00002, longitude: q.lng }; }, d);
  await ctx.setGeolocation(await enPK(100)); await esperar(200);
  await p.evaluate(() => walkStartSheet()); await esperar(450);
  await p.selectOption('#wType', 'Limpieza de cunetas'); await esperar(200); await p.click('[data-a=wgo]'); await esperar(1500);
  ok('Tramo empezado (barra visible)', await p.evaluate(() => !!walkAct && !$('#walkBar').hidden), await p.evaluate(() => $('#walkBar') && $('#walkBar').innerText.replace(/\s+/g, ' ')));
  await ctx.setGeolocation(await enPK(450)); await esperar(300);
  await p.click('#walkBar [data-w=end]'); await esperar(1500);
  const d = await p.evaluate(() => actDraft && [Math.round(actDraft.d0), Math.round(actDraft.d1), actDraft.type]);
  ok('Terminar aquí abre el editor con el tramo 100–450', d && Math.abs(d[0] - 100) <= 2 && Math.abs(d[1] - 450) <= 2 && d[2] === 'Limpieza de cunetas', JSON.stringify(d));
  await esperar(800); await p.click('[data-a=save]'); await esperar(400);
  await p.evaluate(() => repeatLastAct()); await esperar(450);
  const r = await p.evaluate(() => actDraft && [Math.round(actDraft.d0), actDraft.type, actDraft.side]);
  ok('Repetir la última empieza donde acabó', r && Math.abs(r[0] - 450) <= 2 && r[1] === 'Limpieza de cunetas'&& r[2] === 'ambos', JSON.stringify(r));
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

const ACTS3 = () => {
  const e = [...layers.values()][0], f = e.feats[0];
  const mk = (type, d0, d1, side, params) => ({ id: uid(), obraId: settings.activeObra, layerId: e.rec.id, featIdx: 0, traceName: f.name, layerName: e.rec.name, d0, d1, type, side, text: '', media: [], created: Date.now(), coords: segmentCoords(f, d0, d1), params, prio: '' });
  return [mk('Zahorra artificial', 100, 300, 'eje', { w: 4, e: 20 }), mk('Limpieza de cunetas', 0, 500, 'ambos', {}), mk('Escollera', 1000, 1050, 'izq', { h: 2, b: 1.5 }), mk('Caño / obra de drenaje', 700, 700, 'eje', { n: 2, dia: 600, lt: 8 })];
};
async function bc3() {
  const { browser, page: p, errores } = await abrir();
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(600);
  // los 40 tipos del catálogo (y uno antiguo con caracteres raros): el BC3 lo lee un lector independiente y cada partida suma su total
  const todo = await p.evaluate(() => {
    const e = [...layers.values()][0], f = e.feats[0], P = { w: 4.2, e: 20, h: 2, b: 1.5, S: 3, n: 2, dia: 600, lt: 8, dot: 1.2, area: 50, vol: 12 };
    const list = ACT_ITEMS.map((it, i) => { const params = {}; it.fields.forEach(k => { if (P[k]) params[k] = P[k]; }); const d0 = 10 + i * 37.3, d1 = d0 + 123.456;
      return { id: 'x' + i, type: it.name, traceName: 'Camino Ñandú', d0, d1, side: i % 3 ? 'ambos' : 'izq', params, coords: segmentCoords(f, d0, d1) }; });
    list.push({ id: 'z', type: 'Tipo antiguo | con ~ y \\ raros', traceName: 'Traza «€»', d0: 0, d1: 10, side: 'eje', params: {}, coords: [] });
    return Array.from(encodeANSI(buildBC3(list, 'Obra «€» ñ')));
  });
  const r = leerBC3(new Uint8Array(todo));
  ok('BC3 de los 40 tipos sin errores de formato y con líneas que suman el total', !r.errores.length && Object.keys(r.M).length === 41, r.errores.slice(0, 3).join(' / '));
  // base de precios con coma decimal: propuestas, unidad y precio de la partida, exportación desde el botón
  await p.evaluate(async src => { for (const a of (0, eval)('(' + src + ')')()) { await DB.put('acts', a); acts.set(a.id, a); } }, ACTS3.toString());
  await p.evaluate(() => bc3Sheet()); await esperar(500);
  await p.setInputFiles('#inBase', DATOS + 'base_precios_prueba.bc3'); await esperar(900);
  const filas = await p.evaluate(() => [...document.querySelectorAll('.bc3row')].map(r => [r.querySelector('b').textContent, r.querySelector('[data-k=code]').value, r.querySelector('[data-k=unit]').value, r.querySelector('[data-k=price]').value]));
  const F = Object.fromEntries(filas.map(x => [x[0], x.slice(1)]));
  ok('Precio de la base con coma (24,80 €, no 24)', F['Zahorra artificial'] && F['Zahorra artificial'][0] === 'E03ZA020' && F['Zahorra artificial'][2] === '24,8', JSON.stringify(F['Zahorra artificial']));
  ok('Propuestas sin códigos repetidos', new Set(filas.map(x => x[1]).filter(Boolean)).size === filas.filter(x => x[1]).length, JSON.stringify(filas));
  // el caño se asigna a mano a la partida «ud» de la base: la unidad cambia sola (2 ud, no 16 m)
  await p.fill('.bc3row:has-text("Caño") [data-k=code]', 'E06OF010'); await p.dispatchEvent('.bc3row:has-text("Caño") [data-k=code]', 'change'); await esperar(200);
  ok('Al elegir una partida de la base se toma su unidad', await p.evaluate(() => document.querySelector('.bc3row:has(b) [data-k=unit]') && [...document.querySelectorAll('.bc3row')].find(r => /Caño/.test(r.innerText)).querySelector('[data-k=unit]').value === 'ud'));
  await esperar(400);
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 8000 }), p.click('[data-a=exp]')]);
  const buf = require('fs').readFileSync(await dl.path()); const x = leerBC3(new Uint8Array(buf));
  const cano = Object.entries(x.C).find(([, c]) => /Caño/.test(c.resumen));
  ok('BC3 exportado con el botón: sin errores', !x.errores.length, x.errores.join(' / '));
  ok('Caño medido en ud con 1.250 €/ud', cano && cano[0] === 'E06OF010' && cano[1].unit === 'ud' && x.M.E06OF010.total === 2 && cano[1].precio === 1250, JSON.stringify(cano) + JSON.stringify(x.M.E06OF010));
  // ajustes BC3 dañados (p. ej. de un paquete manipulado) y tipos personalizados parecidos
  const rob = await p.evaluate(() => { settings.bc3Map = { 'Zahorra artificial': { unit: 'valueOf', price: -5, code: 'Z😀1' }, 'Escollera': { unit: 'constructor', price: 1e300 } };
    const L = actsSorted().concat(['Tipo A', 'Tipo B', 'Tipo C'].map((t, i) => ({ ...actsSorted()[0], id: 'q' + i, type: t })));
    return { txt: buildBC3(L, 'x'), u: bc3Map('Zahorra artificial').unit, pz: bc3Map('Zahorra artificial').price, pe: bc3Map('Escollera').price, codes: ['Tipo A', 'Tipo B', 'Tipo C'].map(bc3AutoCode) }; });
  const rb = leerBC3(new TextEncoder().encode(rob.txt));
  ok('Ajustes BC3 dañados: unidad y precio válidos, sin notación científica', rob.u === 'm3' && rob.pz === 0 && rob.pe === 0 && !/e\+/.test(rob.txt) && !rb.errores.length, JSON.stringify([rob.u, rob.pz, rob.pe, rb.errores.slice(0, 2)]));
  ok('Tipos personalizados parecidos con códigos distintos', new Set(rob.codes).size === 3, rob.codes.join(' '));
  await p.evaluate(() => { settings.bc3Map = {}; bc3Sheet(); }); await esperar(500);
  // base realista: no propone precios básicos (material «a pie de planta») ni partidas de otra cosa para el caño
  await p.evaluate(() => { const e = [...layers.values()][0], f = e.feats[0]; const a = { ...actsSorted()[0], id: 'ag1', type: 'Aglomerado asfáltico en caliente', d0: 400, d1: 600, side: 'eje', params: { w: 4, e: 5 }, coords: segmentCoords(f, 400, 600) }; acts.set(a.id, a); closeSheet(); bc3Sheet(); }); await esperar(500);
  await p.setInputFiles('#inBase', DATOS + 'base_realista.bc3'); await esperar(900);
  const R = Object.fromEntries(await p.evaluate(() => [...document.querySelectorAll('.bc3row')].map(r => [r.querySelector('b').textContent, r.querySelector('[data-k=code]').value])));
  ok('Base realista: aglomerado → partida (no el material), caño → tubo (no la limpieza)', R['Aglomerado asfáltico en caliente'] === 'U03AC010' && R['Caño / obra de drenaje'] !== 'U01LOD010' && R['Limpieza de cunetas'] === 'U05LC010', JSON.stringify(R));
  await p.evaluate(() => { acts.delete('ag1'); closeSheet(); bc3Sheet(); }); await esperar(500);
  ok('La ficha BC3 se abre aunque los ajustes estuvieran dañados', await p.evaluate(() => document.querySelectorAll('.bc3row').length === 4));
  ok('Nombre del BC3 con fecha y hora', /_\d{4}-\d\d-\d\d_\d{6}\.bc3$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function paqueteYEnvio() {
  const { browser, page: p, errores } = await abrir();
  // obra vacía: no se envía nada
  const vac = await p.evaluate(async () => { let k = 0; const o = window.saveBlob; window.saveBlob = async () => { k++; return { where: 'DOWNLOAD' }; }; await sendToOffice(); await new Promise(r => setTimeout(r, 450)); document.querySelector('#sheetBody [data-a=go]').click(); await new Promise(r => setTimeout(r, 800)); window.saveBlob = o; return [k, $('#toast').textContent]; });
  ok('Obra vacía: avisa y no envía', vac[0] === 0 && /vacía/.test(vac[1]), JSON.stringify(vac));
  await p.evaluate(() => closeSheet());
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(600);
  await p.evaluate(async src => { for (const a of (0, eval)('(' + src + ')')()) { await DB.put('acts', a); acts.set(a.id, a); } }, ACTS3.toString());
  const pk = await p.evaluate(async () => { const r = await buildObraPackage(settings.activeObra, { blobOnly: true }); const z = await JSZip.loadAsync(r.blob); return Object.keys(z.files).filter(n => /actuaciones\.geojson|obra\.json/.test(n)).length; });
  ok('Paquete de obra con datos', pk === 2);
  const envio = () => p.evaluate(async () => { const names = []; const o = window.saveBlob; window.saveBlob = async (b, n) => { names.push(n); return { where: 'DOWNLOAD' }; }; await sendToOffice(); await new Promise(r => setTimeout(r, 450)); document.querySelector('#sheetBody [data-a=go]').click(); await new Promise(r => setTimeout(r, 2500)); window.saveBlob = o; return names; });
  const n1 = await envio();
  ok('Enviar a la oficina: paquete, informe, CSV y BC3', n1.length === 4 && n1.some(n => /\.bc3$/.test(n)), n1.join(', '));
  await esperar(1100); await p.evaluate(() => closeSheet());
  const n2 = await envio();
  ok('Segundo envío sin novedades: avisa y no envía', n2.length === 0, n2.join(', '));
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function toquesYBarras() {
  const { browser, ctx, page: p, errores } = await abrir({ ancho: 360, alto: 740, tactil: true, geo: { latitude: 37.61, longitude: -2.93 } });
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(600);
  // toques seguidos en «+» (con una actuación previa, así aparece también «Repetir la última»)
  await p.evaluate(async src => { const a = (0, eval)('(' + src + ')')()[1]; await DB.put('acts', a); acts.set(a.id, a); }, ACTS3.toString());
  const bb = await p.locator('#fabNote').boundingBox(), cx = bb.x + bb.width / 2, cy = bb.y + bb.height / 2;
  const vistos = [];
  for (const w of [0, 450, 450, 450]) { await esperar(w); await p.mouse.click(cx, cy); await esperar(30); vistos.push(await p.evaluate(() => ($('#sheetBody h2') || {}).textContent || '')); }
  await esperar(500);
  ok('Toques repetidos en «+»: nunca llegan a «Enviar a la oficina» ni guardan nada', !vistos.some(t => /Enviar/.test(t)) && await p.evaluate(() => !notes.size && acts.size === 1 && !document.querySelector('#sheetBody [data-a=go]')), vistos.join(' → '));
  await p.evaluate(() => closeSheet());
  // tramo andando: lejos del camino no empieza
  await ctx.setGeolocation({ latitude: 37.62, longitude: -2.93 }); await esperar(200);
  await p.evaluate(() => walkStartSheet()); await esperar(450); await p.selectOption('#wType', 'Desbroce de márgenes'); await esperar(200); await p.click('[data-a=wgo]'); await esperar(1500);
  ok('Tramo a más de 50 m del camino: no empieza y lo dice', await p.evaluate(() => !walkAct && /acércate/.test($('#toast').textContent)), await p.evaluate(() => $('#toast').textContent + ' · ' + JSON.stringify(walkAct && [walkAct.draft.type, walkAct.draft.d0])));
  const q = await p.evaluate(() => { const f = [...layers.values()][0].feats[0], x = pointAtPK(f, 200); return { latitude: x.lat, longitude: x.lng }; });
  await ctx.setGeolocation(q); await esperar(200);
  await p.evaluate(() => walkStartSheet()); await esperar(450); await p.click('[data-wt="Desbroce de márgenes"]'); await esperar(500); await p.click('[data-wt="Desbroce de márgenes"]'); await esperar(800);
  ok('Toques de más en «Empezar tramo» solo marcan el tipo: nunca empiezan un tramo', await p.evaluate(() => !walkAct && /Desbroce/.test($('[data-a=wgo]').textContent)));
  await p.click('[data-wt="Limpieza de cunetas"]'); await esperar(200); await p.click('[data-a=wgo]'); await esperar(1500);
  // con el aviso a la vista, «Terminar aquí» y la cámara siguen accesibles
  const libre = await p.evaluate(() => { const hit = el => { const r = el.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!t && (t === el || el.contains(t)); };
    return { toast: !$('#toast').hidden, fin: hit(document.querySelector('#walkBar [data-w=end]')), foto: hit($('#fabPhoto')), mas: hit($('#fabNote')) }; });
  ok('Con el aviso y la barra del tramo, «Terminar aquí», la cámara y «+» se pueden pulsar', libre.toast && libre.fin && libre.foto && libre.mas, JSON.stringify(libre));
  ok('Margen automático según el tipo (cunetas: ambos)', await p.evaluate(() => walkAct && walkAct.draft.side === 'ambos'));
  // invertir la traza a mitad de tramo: el inicio se recalcula
  await p.evaluate(async () => { const e = [...layers.values()][0]; await reverseTrace(e.rec, e.feats[0]); }); await esperar(500);
  ok('Invertir la traza a mitad de tramo recalcula el inicio', await p.evaluate(() => walkAct && Math.abs(walkAct.draft.d0 - 1600) < 2), await p.evaluate(() => walkAct && walkAct.draft.d0));
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function borradoresYDictado() {
  const { browser, page: p, errores } = await abrir({ tactil: true, dialogo: d => d.dismiss() });
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(600);
  // la app se cierra de golpe con una anotación a medias: el texto se recupera
  await p.evaluate(() => openEditor({ ...map.getCenter(), src: 'mapa' })); await esperar(450);
  await p.fill('#nText', 'cuneta sucia junto al olivar'); await esperar(900);
  await p.reload(); await esperar(1500);
  await p.click('#draftBar [data-d=go]').catch(() => {}); await esperar(400);
  ok('Anotación a medias recuperada tras cerrar la app de golpe', await p.evaluate(() => $('#nText') && $('#nText').value === 'cuneta sucia junto al olivar'));
  await p.evaluate(() => { closeSheet(); clearDraft(); });
  // actuación de 0 m: pide confirmación (aquí se cancela) y no se guarda
  await p.evaluate(() => { const e = [...layers.values()][0]; openActEditor({ rec: e.rec, f: e.feats[0], d0: 300, d1: 300, type: 'Limpieza de cunetas' }); }); await esperar(450);
  for (let k = 0; k < 4; k++) { await p.click('[data-a=save]'); await esperar(500); }
  ok('Actuación de 0 m: ni con varios toques en «Guardar» se guarda; avisa dentro de la ficha', await p.evaluate(() => !acts.size && !!$('#aText') && !!$('#zeroWarn') && /0 m/.test($('#zeroWarn').textContent)));
  await esperar(700); await p.click('#zeroWarn [data-a=save0]'); await esperar(400);
  ok('Actuación de 0 m: «Guardar con 0 m» la guarda', await p.evaluate(() => acts.size === 1));
  await p.evaluate(() => { const e = [...layers.values()][0]; openActEditor({ rec: e.rec, f: e.feats[0], d0: 500, d1: 500, type: 'Badén' }); }); await esperar(450);
  await p.click('[data-a=save]'); await esperar(300);
  ok('Badén en un solo PK se guarda sin avisos', await p.evaluate(() => acts.size === 2));
  // varios borradores: cerrar sin guardar uno y guardar otro no borra el primero
  await p.evaluate(() => { const e = [...layers.values()][0]; openActEditor({ rec: e.rec, f: e.feats[0], d0: 800, d1: 900, type: 'Escollera' }); }); await esperar(450);
  await p.fill('#aText', 'pendiente de medir'); await esperar(400); await p.click('#sheetX'); await esperar(300);
  await p.evaluate(() => { const e = [...layers.values()][0]; openActEditor({ rec: e.rec, f: e.feats[0], d0: 1000, d1: 1100, type: 'Limpieza de cunetas' }); }); await esperar(450);
  await p.click('[data-a=save]'); await esperar(400);
  await p.evaluate(() => { const e = [...layers.values()][0]; openActEditor({ rec: e.rec, f: e.feats[0], d0: 1200, d1: 1300, type: 'Bacheo' }); }); await esperar(450); await p.click('#sheetX'); await esperar(300);
  ok('Borrador de otra actuación conservado al guardar o cerrar otras', await p.evaluate(() => !!pendingDraft && pendingDraft.data.text === 'pendiente de medir' && !$('#draftBar').hidden), await p.evaluate(() => pendingDraft && pendingDraft.data.type));
  // dictado en un navegador sin reconocimiento de voz que responda: avisa y vuelve a «Dictar texto»
  const hay = await p.evaluate(() => !!document.querySelector('.dict'));
  if (hay) { await p.click('.dict'); await esperar(7000);
    ok('Dictado sin respuesta: avisa y no se queda colgado', await p.evaluate(() => /Dictar texto/.test($('.dict').textContent) && /micrófono del teclado|permiso|dictar/i.test($('#toast').textContent)), await p.evaluate(() => $('.dict').textContent + ' · ' + $('#toast').textContent)); }
  // KMZ dañado: mensaje claro, sin repetir el nombre
  await p.setInputFiles('#inKml', { name: 'roto.kmz', mimeType: 'application/vnd.google-earth.kmz', buffer: Buffer.from('esto no es un zip') }); await esperar(800);
  const m = await p.evaluate(() => $('#toast').textContent);
  ok('KMZ dañado: aviso en español y sin nombre repetido', /dañado|no es un KMZ/.test(m) && m.split('roto.kmz').length === 2, m);
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function ronda4() {
  const { browser, page: p, errores } = await abrir({ tactil: true });
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(600);
  // volver a escribir el PK con que se abrió: se guarda lo que se ve
  await p.evaluate(() => { const e = [...layers.values()][0]; openActEditor({ rec: e.rec, f: e.feats[0], d0: 100, d1: 300, type: 'Limpieza de cunetas' }); }); await esperar(450);
  await p.fill('#aPk1', '0+400'); await p.dispatchEvent('#aPk1', 'change'); await esperar(100); await p.fill('#aPk1', '0+300'); await p.click('[data-a=save]'); await esperar(400);
  ok('PK reescrito al valor original: se guarda lo que se ve', await p.evaluate(() => [...acts.values()].some(a => Math.round(a.d1) === 300)), await p.evaluate(() => JSON.stringify([...acts.values()].map(a => [a.d0, a.d1]))));
  // editar y cerrar sin cambios: no deja borrador falso
  await p.evaluate(() => { openActEditor({ act: [...acts.values()][0] }); }); await esperar(450); await p.click('#sheetX'); await esperar(300);
  ok('Editar y cerrar sin cambios no deja «sin guardar»', await p.evaluate(() => !pendingDraft));
  // borradores: antiguo (1.18.1) migrado y guardado, entradas dañadas descartadas sin perder las buenas, otra obra no se ofrece aquí
  await p.evaluate(async () => { const e = [...layers.values()][0];
    await DB.put('kv', { kind: 'act', data: { id: 'viejo', obraId: settings.activeObra, layerId: e.rec.id, featIdx: 0, traceName: 'T', d0: 10, d1: 20, type: 'Escollera', side: 'izq', text: 'del 1.18.1', media: [], params: {} }, t: Date.now() }, 'draft');
    await DB.put('kv', { malo: { kind: 'act', data: { id: 'malo', text: 123, media: 'abc', d0: 1, d1: 2, type: 'Bacheo' } }, roto: 5, otra: { kind: 'note', data: { id: 'otra', obraId: 'OTRA', lat: 37, lng: -3, title: 'de otra obra', text: 'x', media: [] }, t: Date.now() + 5 } }, 'drafts'); });
  await p.reload(); await esperar(1500);
  const D = await p.evaluate(async () => ({ kv: Object.keys((await DB.get('kv', 'drafts')) || {}).sort().join(','), viejo: !!(await DB.get('kv', 'draft')), bar: !$('#draftBar').hidden, pend: pendingDraft && pendingDraft.data.id }));
  ok('Borradores: el antiguo se migra y se guarda, los dañados no rompen nada y los de otra obra esperan', /viejo/.test(D.kv) && /otra/.test(D.kv) && !D.viejo && D.bar && D.pend !== 'otra', JSON.stringify(D));
  // base sin «#» y con partida auxiliar presupuestada también sola; «Canon» no es «caño»; precio «1.250» y total
  await p.evaluate(async src => { await DB.put('kv', {}, 'drafts'); drafts = {}; for (const a of (0, eval)('(' + src + ')')()) { await DB.put('acts', a); acts.set(a.id, a); } closeSheet(); bc3Sheet(); }, ACTS3.toString()); await esperar(500);
  await p.setInputFiles('#inBase', DATOS + 'base_sin_almohadilla.bc3'); await esperar(900);
  const R = Object.fromEntries(await p.evaluate(() => [...document.querySelectorAll('.bc3row')].map(r => [r.querySelector('b').textContent, [r.querySelector('[data-k=code]').value, r.querySelector('[data-k=unit]').value]])));
  ok('Base sin «#»: se carga; la zahorra auxiliar se propone y el caño no es «Canon»', R['Zahorra artificial'][0] === 'P10' && R['Caño / obra de drenaje'][0] === 'P13' && R['Caño / obra de drenaje'][1] === 'ud', JSON.stringify(R));
  await p.fill('.bc3row:has-text("Escollera") [data-k=price]', '1.250'); await p.dispatchEvent('.bc3row:has-text("Escollera") [data-k=price]', 'input'); await esperar(200);
  const imp = await p.evaluate(() => [[...document.querySelectorAll('.bc3row')].find(r => /Escollera/.test(r.innerText)).querySelector('[data-imp]').textContent, $('#bc3Tot').textContent]);
  ok('Precio «1.250» = 1.250 € e importe y total a la vista', /1\.250,00 €/.test(imp[0]) && /Total/.test(imp[1]), imp.join(' | '));
  // paquete con ajustes BC3 manipulados: se sanean al importar
  const m = await p.evaluate(async () => { const r = await buildObraPackage(settings.activeObra, { blobOnly: true }); const z = await JSZip.loadAsync(r.blob); const f = Object.keys(z.files).find(n => /obra\.json$/.test(n));
    const j = JSON.parse(await z.file(f).async('string')); j.obra.id = 'otra_' + Date.now(); j.bc3 = { 'Bacheo': { unit: 'valueOf', price: -3, code: 'B|1~' }, '__proto__': { code: 'X' } }; z.file(f, JSON.stringify(j));
    settings.bc3Map = {}; await importObraPackage(new File([await z.generateAsync({ type: 'blob' })], 'p.zip')); await new Promise(r => setTimeout(r, 1500)); return JSON.stringify(settings.bc3Map.Bacheo || null); });
  ok('Ajustes BC3 manipulados en un paquete se sanean al importar', !/valueOf|-3|\||~/.test(m), m);
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function ronda5() {
  const { browser, ctx, page: p, errores } = await abrir({ tactil: true, ancho: 360, alto: 740, geo: { latitude: 37.61, longitude: -2.93 } });
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(600);
  const enPK = d => p.evaluate(d => { const f = [...layers.values()][0].feats[0], q = pointAtPK(f, d); return { latitude: q.lat + 0.00002, longitude: q.lng }; }, d);
  // el botón «Guardar con 0 m» se puede pulsar (no lo tapa la barra de guardar)
  await p.evaluate(() => { const e = [...layers.values()][0]; openActEditor({ rec: e.rec, f: e.feats[0], d0: 300, d1: 300, type: 'Limpieza de cunetas' }); }); await esperar(450);
  await p.click('[data-a=save]'); await esperar(700);
  const libre = await p.evaluate(() => { const el = document.querySelector('#zeroWarn [data-a=save0]'); if (!el) return false; const r = el.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return t === el || el.contains(t); });
  ok('«Guardar con 0 m» visible y pulsable', libre);
  await p.evaluate(() => { closeSheet(); clearDraft(); });
  // tramo: doble toque al aparecer la barra no lo termina; «Terminar y seguir» guarda y empieza el siguiente; cancelar se deshace
  await ctx.setGeolocation(await enPK(100)); await esperar(200);
  await p.evaluate(() => startWalk('Limpieza de cunetas', 'ambos', {})); await esperar(1200);
  await p.click('#walkBar [data-w=end]'); await esperar(300);
  ok('Toque de más justo al aparecer la barra: el tramo sigue', await p.evaluate(() => !!walkAct && !actDraft));
  await esperar(1300); await p.click('#walkBar [data-w=end]'); await esperar(1300);
  ok('«Terminar aquí» sin haber avanzado: avisa y no crea un tramo de 0 m', await p.evaluate(() => !!walkAct && /Aún estás/.test($('#toast').textContent)));
  await ctx.setGeolocation(await enPK(400)); await esperar(300);
  await p.click('#walkBar [data-w=split]'); await esperar(1600);
  const sp = await p.evaluate(() => ({ n: acts.size, a: [...acts.values()].map(a => [Math.round(a.d0), Math.round(a.d1), a.type]), w: walkAct && Math.round(walkAct.draft.d0) }));
  ok('«Terminar y seguir»: guarda 100–400 y empieza el siguiente en 400', sp.n === 1 && sp.a[0][0] === 100 && sp.a[0][1] === 400 && sp.w === 400, JSON.stringify(sp));
  await esperar(1600); await p.click('#walkBar [data-w=x]'); await esperar(700);
  ok('Cancelar el tramo no pregunta y se puede deshacer', await p.evaluate(() => !walkAct && !$('#undoBar').hidden));
  await p.click('#undoBar button'); await esperar(400);
  ok('Deshacer recupera el tramo', await p.evaluate(() => !!walkAct && Math.round(walkAct.draft.d0) === 400));
  // eliminar una actuación se deshace
  await p.evaluate(() => deleteAct([...acts.values()][0].id)); await esperar(700); await p.click('#undoBar button'); await esperar(400);
  ok('Eliminar una actuación se puede deshacer', await p.evaluate(() => acts.size === 1));
  // precios
  const pr = await p.evaluate(() => [parsePrice('0.125'), parsePrice('24.800'), priceAmbiguous('24.800'), parsePrice('1.250,50'), parsePrice('24,80')]);
  ok('Precios: «0.125» = 0,125 €; «24.800» se avisa; «1.250,50» y «24,80» bien', pr[0] === 0.125 && pr[1] === 24800 && pr[2] === true && pr[3] === 1250.5 && pr[4] === 24.8, JSON.stringify(pr));
  // cambiar una foto por otra en una actuación guardada sí es un cambio
  ok('Cambiar una foto por otra cuenta como cambio', await p.evaluate(() => actKey({ type: 'x', d0: 1, d1: 2, media: [{ id: 'a' }] }) !== actKey({ type: 'x', d0: 1, d1: 2, media: [{ id: 'b' }] })));
  // revisión antes de enviar
  await p.evaluate(async () => { const e = [...layers.values()][0], f = e.feats[0]; const a = { id: 'rv1', obraId: settings.activeObra, layerId: e.rec.id, featIdx: 0, traceName: f.name, layerName: e.rec.name, d0: 900, d1: 1000, type: 'Zahorra artificial', side: 'eje', text: '', media: [], created: Date.now(), coords: segmentCoords(f, 900, 1000), params: {}, prio: '' }; await DB.put('acts', a); acts.set(a.id, a); });
  await p.evaluate(() => { walkAct = null; showWalkBar(); sendToOffice(); }); await esperar(500);
  ok('Antes de enviar avisa de lo que falta (sin medidas)', await p.evaluate(() => /sin medidas/.test($('#sheetBody').innerText)));
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function ronda6() {
  const { browser, ctx, page: p, errores } = await abrir({ tactil: true, ancho: 360, alto: 740, geo: { latitude: 37.61, longitude: -2.93 } });
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(600);
  const enPK = d => p.evaluate(d => { const f = [...layers.values()][0].feats[0], q = pointAtPK(f, d); return { latitude: q.lat + 0.00002, longitude: q.lng }; }, d);
  // andando hacia PK decrecientes: el siguiente tramo empieza donde estás
  await ctx.setGeolocation(await enPK(600)); await esperar(200);
  await p.evaluate(() => startWalk('Limpieza de cunetas', 'ambos', {})); await esperar(1800);
  await ctx.setGeolocation(await enPK(530)); await esperar(300);
  await p.click('#walkBar [data-w=split]'); await esperar(1500);
  const b = await p.evaluate(() => ({ a: [...acts.values()].map(a => [Math.round(a.d0), Math.round(a.d1)]), w: walkAct && Math.round(walkAct.draft.d0) }));
  ok('Hacia atrás: «Guardar y seguir» guarda 530–600 y el siguiente empieza en 530', b.a.length === 1 && b.a[0][0] === 530 && b.a[0][1] === 600 && b.w === 530, JSON.stringify(b));
  // con «Deshacer» a la vista, los botones de la barra del tramo siguen libres (Playwright pulsa sin esperar a que se vaya)
  const libres = await p.evaluate(() => { if ($('#undoBar').hidden) return 'sin deshacer'; const hit = el => { const r = el.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!t && (t === el || el.contains(t)); };
    return ['end', 'split', 'x'].map(k => hit(document.querySelector(`#walkBar [data-w=${k}]`))).join(','); });
  ok('«Deshacer» no tapa «Terminar», «Guardar y seguir» ni la ✕', libres === 'true,true,true', libres);
  // puntual con un toque
  await p.evaluate(async () => { walkAct = null; await DB.del('kv', 'walk'); showWalkBar(); }); await ctx.setGeolocation(await enPK(700)); await esperar(200);
  await p.click('#fabNote'); await esperar(1700); await p.click('[data-pq="Caño / obra de drenaje"]'); await esperar(1500);
  ok('Caño con un toque desde el «+», en el PK donde estás', await p.evaluate(() => [...acts.values()].some(a => a.type === 'Caño / obra de drenaje' && Math.round(a.d0) === 700 && a.d1 === a.d0)));
  // tramos andando solo con tipos lineales
  await p.evaluate(() => walkStartSheet()); await esperar(500);
  ok('«Empezar tramo» no ofrece tipos puntuales', await p.evaluate(() => ![...document.querySelectorAll('[data-wt]')].some(x => ACT_POINT.has(x.dataset.wt))));
  // zahorra sin medidas: avisa dentro de la ficha
  await p.evaluate(() => { closeSheet(); const e = [...layers.values()][0]; openActEditor({ rec: e.rec, f: e.feats[0], d0: 1000, d1: 1100, type: 'Zahorra artificial' }); }); await esperar(450);
  await p.click('[data-a=save]'); await esperar(400);
  ok('Zahorra sin medidas: avisa y no guarda al primer toque', await p.evaluate(() => !!$('#measWarn') && ![...acts.values()].some(a => a.type === 'Zahorra artificial')));
  await esperar(700); await p.click('#measWarn [data-a=savenm]'); await esperar(400);
  ok('«Guardar sin medidas» la guarda', await p.evaluate(() => [...acts.values()].some(a => a.type === 'Zahorra artificial')));
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function ronda7() {
  const { browser, ctx, page: p, errores } = await abrir({ tactil: true, ancho: 360, alto: 740, geo: { latitude: 37.61, longitude: -2.93 } });
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(600);
  const enPK = d => p.evaluate(d => { const f = [...layers.values()][0].feats[0], q = pointAtPK(f, d); return { latitude: q.lat + 0.00002, longitude: q.lng }; }, d);
  // «+» › «Terminar aquí el tramo» funciona (no se lo come la espera de la barra)
  await ctx.setGeolocation(await enPK(100)); await esperar(200);
  await p.evaluate(() => startWalk('Desbroce de márgenes', 'ambos', { w: 1.5 })); await esperar(1800);
  await ctx.setGeolocation(await enPK(300)); await esperar(300);
  await p.click('#fabNote'); await esperar(1100); await p.click('#sheetBody [data-a=wend]'); await esperar(1500);
  ok('«+» › «Terminar aquí» abre el editor con el tramo', await p.evaluate(() => !!actDraft && Math.round(actDraft.d0) === 100 && Math.round(actDraft.d1) === 300), await p.evaluate(() => actDraft && [actDraft.d0, actDraft.d1]));
  await p.evaluate(() => closeSheet());
  // hacia atrás desde el editor: «Guardar y seguir andando» empieza donde está el técnico
  await p.evaluate(async () => { for (const k of Object.keys(drafts)) await clearDraft(k); });
  await ctx.setGeolocation(await enPK(620)); await esperar(200);
  await p.evaluate(() => startWalk('Limpieza de cunetas', 'ambos', {})); await esperar(1800);
  await ctx.setGeolocation(await enPK(560)); await esperar(300);
  await p.click('#walkBar [data-w=end]'); await esperar(2000); await p.click('#sheetBody [data-a=savecont]'); await esperar(1500);
  const w = await p.evaluate(() => ({ a: [...acts.values()].filter(a => a.type === 'Limpieza de cunetas').map(a => [Math.round(a.d0), Math.round(a.d1)]), w: walkAct && Math.round(walkAct.draft.d0) }));
  ok('Hacia atrás desde el editor: guarda 560–620 y sigue en 560', JSON.stringify(w.a) === '[[560,620]]' && w.w === 560, JSON.stringify(w));
  // «Deshacer» arriba: no tapa la barra del tramo ni con un puntual en medio
  await ctx.setGeolocation(await enPK(500)); await esperar(200);
  await p.click('#fabNote'); await esperar(1700); await p.click('[data-pq="Badén"]'); await esperar(1500);
  const lib = await p.evaluate(() => { const hit = el => { const r = el.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!t && (t === el || el.contains(t)); };
    return { undo: !$('#undoBar').hidden, top: $('#undoBar').getBoundingClientRect().top < 200, end: hit(document.querySelector('#walkBar [data-w=end]')), split: hit(document.querySelector('#walkBar [data-w=split]')) }; });
  ok('Con «Deshacer» a la vista, la barra del tramo sigue libre', lib.undo && lib.top && lib.end && lib.split, JSON.stringify(lib));
  ok('Badén puntual: se mide por unidad en el BC3', await p.evaluate(() => { const b = [...acts.values()].find(a => a.type === 'Badén'); return !!b && bc3Map('Badén').unit === 'ud' && actQty(b, 'ud').q === 1; }));
  // «Guardar y seguir» sin medidas conocidas abre el editor
  await p.evaluate(async () => { walkAct = null; await DB.del('kv', 'walk'); showWalkBar(); for (const a of [...acts.values()].filter(a => a.type === 'Zahorra artificial')) { acts.delete(a.id); await DB.del('acts', a.id); } });
  await ctx.setGeolocation(await enPK(800)); await esperar(200);
  await p.evaluate(() => startWalk('Zahorra artificial', 'eje', {})); await esperar(1800);
  await ctx.setGeolocation(await enPK(900)); await esperar(300);
  await p.click('#walkBar [data-w=split]'); await esperar(1500);
  ok('«Guardar y seguir» sin medidas: abre el editor para ponerlas', await p.evaluate(() => !!actDraft && actDraft.type === 'Zahorra artificial' && !!$('#pf_w') && ![...acts.values()].some(a => a.type === 'Zahorra artificial')));
  await p.evaluate(() => closeSheet());
  ok('«▶ Seguir» sigue ofreciendo el último tramo aunque después se apunte un puntual', await p.evaluate(() => { updateSeguir(); const b = $('#fabSeguir'); return !!b && !b.hidden && /Limpieza/.test(b.getAttribute('aria-label')); }));
  await p.evaluate(() => { for (const a of [...acts.values()].filter(a => a.type === 'Badén')) acts.delete(a.id); updateSeguir(); });
  ok('«▶ Seguir» junto al «+» cuando la última es un tramo', await p.evaluate(() => { const b = $('#fabSeguir'); return !!b && !b.hidden && /Limpieza/.test(b.getAttribute('aria-label')); }), await p.evaluate(() => JSON.stringify([lastAct() && lastAct().type, walkHere(), settings.simple, !!$('#fabSeguir'), $('#fabSeguir') && $('#fabSeguir').hidden])));
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function ronda8() {
  const { browser, ctx, page: p, errores } = await abrir({ tactil: true, ancho: 400, alto: 820, geo: { latitude: 37.61, longitude: -2.93 } });
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(600);
  const enPK = d => p.evaluate(d => { const f = [...layers.values()][0].feats[0], q = pointAtPK(f, d); return { latitude: q.lat + 0.00002, longitude: q.lng }; }, d);
  const tramos = t => p.evaluate(t => [...acts.values()].filter(a => a.type === t).map(a => [Math.round(a.d0), Math.round(a.d1)]).sort((x, y) => x[0] - y[0]), t);
  // un «Deshacer» viejo desaparece en cuanto se termina el tramo siguiente
  await ctx.setGeolocation(await enPK(300)); await esperar(200);
  await p.evaluate(() => startWalk('Limpieza de cunetas', 'ambos', {})); await esperar(1800);
  await ctx.setGeolocation(await enPK(400)); await esperar(300); await p.click('#walkBar [data-w=split]'); await esperar(1800);
  ok('Tras «Guardar y seguir» hay «Deshacer»', await p.evaluate(() => !$('#undoBar').hidden));
  await ctx.setGeolocation(await enPK(460)); await esperar(300); await p.click('#walkBar [data-w=end]'); await esperar(400);
  ok('Al terminar el tramo siguiente, el «Deshacer» viejo desaparece', await p.evaluate(() => $('#undoBar').hidden));
  await esperar(1800); await p.evaluate(() => { if (actDraft) { actDraft._cont = undefined; } }); await p.click('#sheetBody [data-a=save]'); await esperar(500);
  ok('Tramos 300–400 y 400–460 sin solape', JSON.stringify(await tramos('Limpieza de cunetas')) === '[[300,400],[400,460]]', JSON.stringify(await tramos('Limpieza de cunetas')));
  // PK final corregido en el editor: el siguiente tramo empieza en el PK guardado
  await ctx.setGeolocation(await enPK(600)); await esperar(200);
  await p.evaluate(() => startWalk('Desbroce de márgenes', 'ambos', { w: 1.5 })); await esperar(1800);
  await ctx.setGeolocation(await enPK(700)); await esperar(300); await p.click('#walkBar [data-w=end]'); await esperar(2000);
  await p.fill('#aPk1', '0+740'); await p.dispatchEvent('#aPk1', 'change'); await esperar(100);
  await p.click('#sheetBody [data-a=savecont]'); await esperar(1500);
  ok('PK final corregido a 0+740: el siguiente empieza en 0+740', await p.evaluate(() => walkAct && Math.round(walkAct.draft.d0) === 740), await p.evaluate(() => walkAct && walkAct.draft.d0));
  // «Guardar y seguir andando» con aviso «Sin medidas»: tras «Guardar sin medidas» sigue andando
  await p.evaluate(async () => { walkAct = null; await DB.del('kv', 'walk'); showWalkBar(); });
  await ctx.setGeolocation(await enPK(1000)); await esperar(200);
  await p.evaluate(() => startWalk('Pavimento de hormigón', 'eje', {})); await esperar(1800);
  await ctx.setGeolocation(await enPK(1100)); await esperar(300); await p.click('#walkBar [data-w=end]'); await esperar(2000);
  await p.click('#sheetBody [data-a=savecont]'); await esperar(500);
  await esperar(700); await p.click('#measWarn [data-a=savenm]'); await esperar(1500);
  ok('«Guardar sin medidas» tras «Guardar y seguir andando» sigue el tramo', await p.evaluate(() => walkAct && Math.round(walkAct.draft.d0) === 1100 && [...acts.values()].some(a => a.type === 'Pavimento de hormigón')));
  // badén: 1 ud en pantalla, CSV y BC3
  await p.evaluate(async () => { walkAct = null; await DB.del('kv', 'walk'); showWalkBar(); const e = [...layers.values()][0], f = e.feats[0];
    for (const [d0, d1, pr] of [[1300, 1300, {}], [1400, 1406, { w: 4, e: 20 }]]) { const a = { id: uid(), obraId: settings.activeObra, layerId: e.rec.id, featIdx: 0, traceName: f.name, layerName: e.rec.name, d0, d1, type: 'Badén', side: 'eje', text: '', media: [], created: Date.now(), coords: segmentCoords(f, d0, d1), params: pr, prio: '' }; await DB.put('acts', a); acts.set(a.id, a); } });
  const bd = await p.evaluate(() => { const L = actsSorted().filter(a => a.type === 'Badén'), csv = actsCSV(L).split('\r\n'), h = csv[0].split(';'), iu = h.findIndex(x => /Unidades/.test(x));
    return { csv: csv.slice(1).map(r => r.split(';')[iu].replace(/"/g, '')), bc3: L.reduce((s, a) => s + actQty(a, bc3Map('Badén').unit).q, 0), sum: actsSummary(L)[0].ud }; });
  ok('Badén: cada uno 1 ud en CSV, resumen y BC3', bd.csv.join() === '1,1' && bd.bc3 === 2 && bd.sum === 2, JSON.stringify(bd));
  // ficha «+»: un segundo toque donde estaba el «+» solo cierra la ficha
  const bb = await p.locator('#fabNote').boundingBox();
  await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); await esperar(1200);
  const n0 = await p.evaluate(() => acts.size); await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); await esperar(800);
  ok('Segundo toque en el sitio del «+» cierra la ficha sin apuntar nada', await p.evaluate(n0 => $('#sheet').hidden && acts.size === n0, n0));
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function ronda9() {
  const { browser, ctx, page: p, errores } = await abrir({ tactil: true, ancho: 400, alto: 820, geo: { latitude: 37.61, longitude: -2.93 } });
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(600);
  const enPK = d => p.evaluate(d => { const f = [...layers.values()][0].feats[0], q = pointAtPK(f, d); return { latitude: q.lat + 0.00002, longitude: q.lng }; }, d);
  // ficha «+» llena (repetir, tipos recientes): los puntuales se pueden pulsar, no los tapa «Cerrar»
  await p.evaluate(async () => { settings.actRecent = ['Limpieza de cunetas', 'Zahorra artificial', 'Desbroce de márgenes']; const e = [...layers.values()][0], f = e.feats[0];
    const a = { id: uid(), obraId: settings.activeObra, layerId: e.rec.id, featIdx: 0, traceName: f.name, layerName: e.rec.name, d0: 0, d1: 100, type: 'Limpieza de cunetas', side: 'ambos', text: '', media: [], created: Date.now(), coords: segmentCoords(f, 0, 100), params: {}, prio: '' }; await DB.put('acts', a); acts.set(a.id, a); });
  await ctx.setGeolocation(await enPK(700)); await esperar(200);
  await p.click('#fabNote'); await esperar(1700);
  const pq = await p.evaluate(() => [...document.querySelectorAll('[data-pq]')].map(el => { const r = el.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!t && (t === el || el.contains(t)); }));
  ok('Ficha «+» llena: los tres puntuales se pueden pulsar', pq.length === 3 && pq.every(Boolean), JSON.stringify(pq));
  await p.click('[data-pq="Caño / obra de drenaje"]'); await esperar(1500);
  ok('Caño de un toque guardado', await p.evaluate(() => [...acts.values()].some(a => a.type === 'Caño / obra de drenaje')));
  // caño y arqueta sin número: 1 ud en pantalla, CSV, resumen y BC3; bacheo sin «ud»
  const u = await p.evaluate(() => { const e = [...layers.values()][0], f = e.feats[0], mk = (t, pr) => ({ id: uid(), type: t, d0: 50, d1: 50, side: 'eje', params: pr, coords: segmentCoords(f, 50, 50), traceName: f.name });
    const L = [mk('Caño / obra de drenaje', {}), mk('Arqueta / pozo', {}), mk('Entronque / intersección', {}), mk('Bacheo', { area: 3, e: 5 })];
    const csv = actsCSV(L).split('\r\n'), iu = csv[0].split(';').findIndex(x => /Unidades/.test(x));
    return { csv: csv.slice(1).map(r => r.split(';')[iu].replace(/"/g, '')), bc3: L.slice(0, 3).map(a => actQty(a, bc3Map(a.type).unit).q), sum: actsSummary(L).map(r => r.type.slice(0, 4) + ':' + r.ud) }; });
  ok('Puntuales sin número: 1 ud en CSV, resumen y BC3; el bacheo no cuenta unidades', u.csv.join() === '1,1,1,' && u.bc3.join() === '1,1,1' && u.sum.some(x => x === 'Bach:0'), JSON.stringify(u));
  // hacia atrás: «Aquí» junto a «Hasta PK» alarga el tramo por abajo, sin perder metros
  await p.evaluate(async () => { for (const k of Object.keys(drafts)) await clearDraft(k); });
  await ctx.setGeolocation(await enPK(900)); await esperar(200);
  await p.evaluate(() => startWalk('Limpieza de cunetas', 'ambos', {})); await esperar(1800);
  await ctx.setGeolocation(await enPK(800)); await esperar(300); await p.click('#walkBar [data-w=end]'); await esperar(2000);
  await ctx.setGeolocation(await enPK(780)); await esperar(300); await p.click('#sheetBody [data-a=gps1]'); await esperar(1200);
  ok('Hacia atrás, «Aquí» en «Hasta PK»: tramo 780–900', await p.evaluate(() => actDraft && Math.round(actDraft.d0) === 780 && Math.round(actDraft.d1) === 900), await p.evaluate(() => actDraft && [actDraft.d0, actDraft.d1]));
  // «Guardar y seguir andando» desde el editor ofrece «Deshacer», y un toque fallido no lo borra
  await p.click('#sheetBody [data-a=savecont]'); await esperar(1500);
  ok('«Guardar y seguir andando» desde el editor: «Deshacer» y sigue en 780', await p.evaluate(() => !$('#undoBar').hidden && walkAct && Math.round(walkAct.draft.d0) === 780));
  await p.click('#walkBar [data-w=end]').catch(() => {}); await esperar(500);
  ok('Un toque ignorado en la barra no borra el «Deshacer»', await p.evaluate(() => !$('#undoBar').hidden));
  // tramo de milímetros: también avisa de 0 m
  await p.evaluate(async () => { walkAct = null; await DB.del('kv', 'walk'); showWalkBar(); closeSheet(); const e = [...layers.values()][0]; openActEditor({ rec: e.rec, f: e.feats[0], d0: 1200, d1: 1200.008, type: 'Zahorra artificial' }); }); await esperar(450);
  await p.fill('#pf_w', '4'); await p.fill('#pf_e', '20'); await p.click('[data-a=save]'); await esperar(400);
  ok('Tramo de 8 mm: avisa de 0 m y no guarda', await p.evaluate(() => !!$('#zeroWarn') && ![...acts.values()].some(a => a.type === 'Zahorra artificial')));
  // «▶ Seguir» con nombres distintos para aglomerado en caliente y en frío
  ok('Nombres cortos de «▶ Seguir» distintos', await p.evaluate(() => shortType('Aglomerado asfáltico en caliente') !== shortType('Aglomerado asfáltico en frío') && shortType('Desbroce de la traza') === 'Desbroce traza'));
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function ronda10() {
  const { browser, ctx, page: p, errores } = await abrir({ tactil: true, ancho: 400, alto: 820, geo: { latitude: 37.61, longitude: -2.93 } });
  ok('Primer uso sin plano: el mapa dice qué hacer', await p.evaluate(() => !!$('#mapEmpty') && !$('#mapEmpty').hidden && /plano/.test($('#mapEmpty').textContent)));
  ok('El aviso sin plano deja pasar los toques al mapa', await p.evaluate(() => { const r = $('#mapEmpty p').getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + 4); return !!t && !$('#mapEmpty').contains(t); }));
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(600);
  ok('Con plano cargado el aviso desaparece', await p.evaluate(() => $('#mapEmpty').hidden));
  const enPK = d => p.evaluate(d => { const f = [...layers.values()][0].feats[0], q = pointAtPK(f, d); return { latitude: q.lat + 0.00002, longitude: q.lng }; }, d);
  const atras = async (tipo = 'Limpieza de cunetas') => { // tramo andado hacia atrás de 900 a 800 y «Terminar aquí»
    await p.evaluate(async () => { walkAct = null; await DB.del('kv', 'walk'); showWalkBar(); closeSheet(); for (const k of Object.keys(drafts)) await clearDraft(k); }); await esperar(300);
    await ctx.setGeolocation(await enPK(900)); await esperar(200);
    await p.evaluate(t => { settings.actRecent = []; for (const a of [...acts.values()]) if (a.type === t) acts.delete(a.id); startWalk(t, 'ambos', {}); }, tipo); await esperar(1800);
    await ctx.setGeolocation(await enPK(800)); await esperar(300); await p.click('#walkBar [data-w=end]'); await esperar(2000); };
  // P10-1: tras «Terminar», los PK se ven y la ✕ no queda encima de «Mapa»
  await atras();
  const sx = await p.evaluate(() => { const x = $('#sheetX').getBoundingClientRect(), m = $('#sheetBody [data-a=map1]').getBoundingClientRect(), k = $('#aPk1').getBoundingClientRect();
    return { solapa: !(m.right < x.left || m.left > x.right || m.bottom < x.top || m.top > x.bottom), pkVisible: k.top >= x.bottom - 4 && k.bottom <= innerHeight }; });
  ok('Tras «Terminar»: resumen fijo con tipo y PK a la vista (P12-4)', await p.evaluate(() => { const w = $('#sheetBody .walksum'); if (!w) return false; const r = w.getBoundingClientRect(), s = $('#sheet').getBoundingClientRect(); return /Limpieza/.test(w.textContent) && /0\+800/.test(w.textContent) && r.top >= s.top - 1 && r.bottom < innerHeight; }));
  ok('Tras «Terminar»: PK a la vista y la ✕ no tapa «Mapa»', !sx.solapa && sx.pkVisible, JSON.stringify(sx));
  // M10-1: «Mapa» en «Hasta PK» con un toque real en el mapa alarga el tramo (780–900), no lo recorta
  await p.click('#sheetBody [data-a=map1]'); await esperar(500);
  const pt = await p.evaluate(() => { const f = [...layers.values()][0].feats[0], q = pointAtPK(f, 780); map.setView([q.lat, q.lng], 17, { animate: false }); const c = map.latLngToContainerPoint([q.lat, q.lng]), r = $('#map').getBoundingClientRect(); return { x: r.left + c.x, y: r.top + c.y }; }); await esperar(400);
  await p.touchscreen.tap(pt.x, pt.y); await esperar(800);
  ok('Hacia atrás, «Mapa» en «Hasta PK»: tramo 780–900 (no se pierden metros)', await p.evaluate(() => actDraft && Math.abs(actDraft.d0 - 780) < 3 && Math.round(actDraft.d1) === 900), await p.evaluate(() => actDraft && [actDraft.d0, actDraft.d1]));
  // M10-2 / A11-1: lo escrito a mano se respeta; si queda al revés se avisa en el otro PK y al guardar se pregunta
  await atras();
  await p.fill('#aPk1', '0+780'); await esperar(600); await p.press('#aPk1', 'Tab'); await esperar(300); // como una persona: la copia de trabajo ya ha guardado el borrador antes del «change»
  ok('El resumen fijo sigue a los PK escritos (A13-2)', await p.evaluate(() => /0\+780/.test($('#aSum').textContent)), await p.evaluate(() => $('#aSum').textContent));
  ok('PK escrito al revés: aviso en el otro PK, sin dar la vuelta en silencio', await p.evaluate(() => actDraft && Math.round(actDraft.d0) === 800 && Math.round(actDraft.d1) === 780 && /Desde/.test($('#aPk0rb').textContent)), await p.evaluate(() => actDraft && [actDraft.d0, actDraft.d1, $('#aPk0rb').textContent]));
  await p.evaluate(() => { actDraft.params.w = 1; }); await p.click('#sheetBody [data-a=save]'); await esperar(500);
  ok('Guardar con PK al revés pregunta (no guarda solo) y ofrece alargar 780–900 (I13-3)', await p.evaluate(() => !!$('#invWarn') && /0\+780–0\+800/.test($('#invWarn').textContent) && /alargado: 0\+780–0\+900/.test($('#invWarn').textContent)), await p.evaluate(() => ($('#invWarn') || {}).textContent));
  ok('El aviso de PK al revés va bajo los PK, sin taparlos (M13-2)', await p.evaluate(() => { const w = $('#invWarn'), r0 = $('#aPk0').getBoundingClientRect(), c = document.elementFromPoint(r0.x + r0.width / 2, r0.y + r0.height / 2); return w.previousElementSibling && w.previousElementSibling.classList.contains('pkrow') && c === $('#aPk0'); }));
  await p.fill('#aPk0', '0+780'); await p.press('#aPk0', 'Tab'); await p.fill('#aPk1', '0+900'); await p.press('#aPk1', 'Tab'); await esperar(300);
  ok('Escribiendo los dos PK queda 780–900 sin aviso', await p.evaluate(() => Math.round(actDraft.d0) === 780 && Math.round(actDraft.d1) === 900 && !$('#aPk0').classList.contains('bad') && !$('#aPk1').classList.contains('bad')), await p.evaluate(() => [actDraft.d0, actDraft.d1]));
  // A11-1: mover un tramo escribiendo «Desde» y luego «Hasta» (orden natural)
  await p.evaluate(async () => { closeSheet(); const e = [...layers.values()][0]; openActEditor({ rec: e.rec, f: e.feats[0], d0: 250, d1: 450, type: 'Zahorra artificial' }); }); await esperar(500);
  await p.fill('#aPk0', '600'); await p.press('#aPk0', 'Tab'); await p.fill('#aPk1', '700'); await p.press('#aPk1', 'Tab'); await esperar(300);
  ok('Escribiendo «Desde» 600 y «Hasta» 700 el tramo queda 600–700', await p.evaluate(() => Math.round(actDraft.d0) === 600 && Math.round(actDraft.d1) === 700 && $('#aPk1').value === '0+700' && !$('#aPk0').classList.contains('bad')), await p.evaluate(() => [actDraft.d0, actDraft.d1, $('#aPk1').value]));
  await p.evaluate(() => { closeSheet(); }); await esperar(300);
  // M10-5: «Guardar sin medidas» + «Guardar y seguir andando» → Deshacer conserva la cadena «sin medidas»
  await atras('Desbroce de márgenes'); await p.evaluate(() => { const w = $('#pf_w'); if (w) w.value = ''; });
  await p.click('#sheetBody [data-a=savecont]'); await esperar(900);
  const nm = await p.$('#sheetBody [data-a=savenm]'); ok('Desbroce sin ancho: pide medidas', !!nm); if (nm) { await nm.click(); await esperar(1500); }
  await p.click('#undoBar .mini'); await esperar(800);
  ok('Deshacer del editor mantiene la cadena «sin medidas»', await p.evaluate(() => !!walkAct && walkAct.draft._noMeasChain === true), await p.evaluate(() => walkAct && walkAct.draft._noMeasChain));
  // P10-2 y M10-4: andando, el «+» no ofrece «Desde donde acabó» y baja a su sitio sobre el pie «Cerrar»
  await esperar(1600); const r0 = await p.evaluate(() => { const r = $('#fabNote').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }); // donde está el dedo ANTES de abrir la ficha
  await p.click('#fabNote'); await esperar(1200);
  const pl = await p.evaluate(r => { const u = document.elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2).find(e => e.closest && e.closest('#sheetBody'));
    return { rep: !!$('#sheetBody [data-a=rep]'), bajo: u ? (u.closest('.plusfoot') ? 'pie' : (u.textContent || '').trim().slice(0, 30)) : 'nada' }; }, r0);
  ok('Andando, el «+» no ofrece «Desde donde acabó»', !pl.rep, JSON.stringify(pl));
  ok('Andando, bajo el «+» queda el pie «Cerrar» (o nada)', pl.bajo === 'pie' || pl.bajo === 'nada', JSON.stringify(pl));
  // M10-3: al llegar al final de la traza con «Guardar y seguir», el «Deshacer» dice «Fin del camino»
  const fin = await p.evaluate(async () => { walkAct = null; await DB.del('kv', 'walk'); showWalkBar(); closeSheet(); const e = [...layers.values()][0], f = e.feats[0];
    actDraft = { id: uid(), obraId: settings.activeObra, layerId: e.rec.id, featIdx: 0, traceName: f.name, layerName: e.rec.name, d0: f.length - 60, d1: f.length, type: 'Limpieza de cunetas', side: 'ambos', text: '', media: [], created: Date.now(), coords: [], params: {}, prio: '', _walk: true, _cont: 1, _noMeasOk: true };
    renderActEditor(); await saveAct(); return $('#undoBar').hidden ? '' : $('#undoBar').textContent; });
  ok('Fin de la traza: el «Deshacer» dice «Fin del camino»', /Fin del camino/.test(fin), fin);
  // P7-3: «Enviar a la oficina» la primera vez no muestra una casilla desactivada
  await p.evaluate(() => { hideUndo(); closeSheet(); sendToOffice(); }); await esperar(500);
  ok('Primer envío: sin casilla desactivada', await p.evaluate(() => !!$('#sheetBody [data-a=go]') && !$('#soSince')));
  // M11-5: PK mal escrito + «Guardar» avisa junto al campo y no guarda
  await p.evaluate(() => { closeSheet(); const e = [...layers.values()][0]; openActEditor({ rec: e.rec, f: e.feats[0], d0: 300, d1: 400, type: 'Zahorra artificial' }); }); await esperar(500);
  await p.fill('#aPk1', 'abc'); await p.click('#sheetBody [data-a=save]'); await esperar(400);
  ok('PK no válido: aviso junto al campo y no se guarda', await p.evaluate(() => /PK no válido/.test(($('#ferr_aPk1') || {}).textContent || '') && $('#aPk1').getAttribute('aria-invalid') === 'true' && !!$('#aText')));
  await p.evaluate(() => closeSheet());
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function copiaAutomatica() {
  const { browser, page: p, errores } = await abrir({ ancho: 400, alto: 820 });
  // Filesystem simulado (como en el móvil): guarda los ficheros en memoria
  await p.evaluate(() => { window.__abTest = true; const F = window.__fs = {};
    window.Capacitor = { Plugins: { Filesystem: {
      writeFile: async ({ path, data }) => { F[path] = data; }, appendFile: async ({ path, data }) => { F[path] += data; },
      getUri: async ({ path }) => ({ uri: 'file:///Documents/' + path }), deleteFile: async ({ path }) => { if (!(path in F)) throw new Error('no existe'); delete F[path]; },
      rename: async ({ from, to }) => { if (!(from in F)) throw new Error('no existe'); F[to] = F[from]; delete F[from]; } } } }; });
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(600);
  await p.evaluate(async () => { const e = [...layers.values()][0], f = e.feats[0];
    const a = { id: uid(), obraId: settings.activeObra, layerId: e.rec.id, featIdx: 0, traceName: f.name, layerName: e.rec.name, d0: 100, d1: 250, type: 'Limpieza de cunetas', side: 'ambos', text: 'copia', media: [], created: Date.now(), coords: segmentCoords(f, 100, 250), params: {}, prio: '' };
    await DB.put('acts', a); acts.set(a.id, a); });
  ok('Un cambio marca la obra para la copia automática', await p.evaluate(() => (settings.abDirty || []).includes(settings.activeObra)));
  const r1 = await p.evaluate(async () => { const ok = await autoBackup(true); return { ok, files: Object.keys(window.__fs), dirty: settings.abDirty }; });
  ok('Copia automática escrita en Documentos › OBRA-GIS › Copia automática (sin .tmp) y obra ya copiada', r1.ok && r1.files.length === 1 && /^OBRA-GIS\/Copia automática\/OBRA-GIS_.*\.zip$/.test(r1.files[0]) && !r1.dirty.length, JSON.stringify(r1));
  ok('Sin cambios no se repite la copia', await p.evaluate(async () => (await autoBackup(true)) === false));
  await p.evaluate(async () => { const a = [...acts.values()][0]; a.text = 'cambio'; await DB.put('acts', a); await autoBackup(true); });
  const fs2 = await p.evaluate(() => Object.keys(window.__fs).sort());
  ok('Segunda copia: se conserva la anterior', fs2.length === 2 && fs2.some(x => /_anterior\.zip$/.test(x)), JSON.stringify(fs2));
  const b64 = await p.evaluate(() => window.__fs[Object.keys(window.__fs).find(x => !/_anterior/.test(x))]);
  const b64ant = await p.evaluate(() => window.__fs[Object.keys(window.__fs).find(x => /_anterior/.test(x))]);
  await p.evaluate(async () => { const a = [...acts.values()][0]; a.text = 'tercero'; await DB.put('acts', a); await autoBackup(true); });
  ok('Tercera copia el mismo día: «_anterior» no se renueva (un error no llega a las dos copias)', await p.evaluate(b => window.__fs[Object.keys(window.__fs).find(x => /_anterior/.test(x))] === b, b64ant));
  ok('Primer arranque tras actualizar: se copian todas las obras aunque no se toquen', await p.evaluate(async () => { delete settings.abInit; settings.abDirty = []; return (await autoBackup(true)) === true; }));
  ok('Un fallo de escritura se ve en «Obras» y deja la copia buena', await p.evaluate(async b => { const F = window.Capacitor.Plugins.Filesystem, ap = F.appendFile, wr = F.writeFile; F.writeFile = async () => { throw new Error('disco lleno'); };
    const a = [...acts.values()][0]; a.text = 'cuarto'; await DB.put('acts', a); const r = await autoBackup(true); F.writeFile = wr; await obrasSheet();
    return r === false && /no se pudo copiar/.test($('#sheetBody').textContent) && Object.keys(window.__fs).filter(x => /\.zip$/.test(x)).length === 2; }, b64ant));
  ok('El estado de la copia sale en «Obras»', await p.evaluate(async () => { await obrasSheet(); return /Copia automática activada/.test($('#sheetBody').textContent); }));
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
  // Reinstalación: app vacía → «Recuperar mis obras» → se elige el .zip → la obra vuelve con su actuación
  const zipPath = path.join(__dirname, 'capturas', 'copia_auto.zip'); fs.mkdirSync(path.dirname(zipPath), { recursive: true }); fs.writeFileSync(zipPath, Buffer.from(b64, 'base64'));
  const n = await abrir({ ancho: 400, alto: 820 });
  ok('Tras reinstalar, el mapa vacío ofrece recuperar las obras', await n.page.evaluate(() => !$('#mapEmpty').hidden && !!$('#mapEmpty [data-a=restore]')));
  const antPath = path.join(__dirname, 'capturas', 'copia_auto_anterior.zip'); fs.writeFileSync(antPath, Buffer.from(b64ant, 'base64'));
  await n.page.setInputFiles('#inObra', [zipPath, antPath]); await esperar(3500); // la carpeta entera: la buena y la anterior
  ok('Recuperar la carpeta entera: queda la copia más reciente y una sola obra (M12-1)', await n.page.evaluate(async () => { const A = await DB.all('acts'); return A.some(a => a.text === 'cambio') && !A.some(a => a.text === 'copia') && (await DB.all('obras')).length <= 2; }), await n.page.evaluate(async () => JSON.stringify([(await DB.all('acts')).map(a => a.text), (await DB.all('obras')).map(o => o.name)])));
  ok('Sin errores JS', !n.errores.length, n.errores.join(' | '));
  await n.browser.close();
}

async function datosASalvo() { // 1.19.4: lo que se graba está a salvo y se graba bien
  const { browser, page: p, errores } = await abrir({ ancho: 400, alto: 820 });
  await p.evaluate(() => { window.__abTest = true; const F = window.__fs = {};
    window.Capacitor = { Plugins: { Filesystem: {
      writeFile: async ({ path, data }) => { F[path] = data; }, appendFile: async ({ path, data }) => { F[path] += data; },
      getUri: async ({ path }) => ({ uri: 'file:///Documents/' + path }), deleteFile: async ({ path }) => { if (!(path in F)) throw new Error('no existe'); delete F[path]; },
      rename: async ({ from, to }) => { if (!(from in F)) throw new Error('no existe'); F[to] = F[from]; delete F[from]; } } } }; });
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(600);
  // M11-6: puntual, «Desde» escrito más adelante mueve el punto (no crea un tramo de 50 m)
  await p.evaluate(() => { const e = [...layers.values()][0]; openActEditor({ rec: e.rec, f: e.feats[0], d0: 500, d1: 500, type: 'Arqueta / pozo' }); }); await esperar(500);
  await p.fill('#aPk0', '0+550'); await p.dispatchEvent('#aPk0', 'change'); await esperar(200);
  const m6 = await p.evaluate(() => ({ d0: actDraft.d0, d1: actDraft.d1, v1: $('#aPk1').value, rb: $('#aPk1rb').textContent }));
  await p.click('#sheetBody [data-a=save]'); await esperar(500);
  ok('Puntual: «Desde» escrito más adelante mueve el punto, sin tramo de 50 m (M11-6)', m6.d0 === 550 && m6.d1 === 550 && m6.v1 === '0+550' && !m6.rb && await p.evaluate(() => [...acts.values()].some(a => a.type === 'Arqueta / pozo' && a.d0 === 550 && a.d1 === 550)), JSON.stringify(m6));
  // ANT-4: la medición en vivo se recorta al final de la traza; con un dato mal escrito no se calcula
  const tipoW = await p.evaluate(() => ACT_ITEMS.find(i => i.fields.includes('w') && i.fields.includes('e') && !ACT_POINT.has(i.name)).name);
  const Lf = await p.evaluate(t => { const e = [...layers.values()][0], f = e.feats[0]; openActEditor({ rec: e.rec, f, d0: 100, d1: 150, type: t }); return f.length; }, tipoW); await esperar(500);
  await p.fill('#pf_w', '4'); await p.fill('#pf_e', '20'); await p.fill('#aPk1', '9+000'); await p.dispatchEvent('#aPk1', 'change'); await esperar(300);
  const lon = await p.evaluate(() => $('#aMeas').textContent);
  const exp = await p.evaluate(L => fmtLen(L - 100), Lf);
  ok('Medición en vivo recortada al final de la traza (ANT-4)', lon.includes(exp), `${lon} · esperado ${exp}`);
  await p.fill('#pf_w', '-3'); await p.dispatchEvent('#pf_w', 'input'); await esperar(200);
  ok('Con un dato mal escrito no se muestra medición', await p.evaluate(() => /Corrige el dato/.test($('#aMeas').textContent) && !$('#aMeas table')));
  await p.evaluate(() => closeSheet()); await esperar(300);
  // M12-5: obra eliminada → su copia pasa a «_borrada» y no vuelve al recuperar la carpeta entera
  await p.evaluate(async () => { const keep = settings.activeObra; const ok0 = obras.get(keep); ok0.name = 'Camino del Cerro'; await DB.put('obras', ok0); const o = await createObra('Obra que se borra');
    await DB.put('acts', { id: uid(), obraId: o.id, d0: 0, d1: 10, type: 'Badén', side: 'izq', text: 'borrar', media: [], created: Date.now(), coords: [[37, -3]], params: {}, prio: '' });
    await autoBackup(true); window.__keep = keep; });
  await p.evaluate(async () => { window.confirm = () => true; await obrasSheet(); const o = [...obras.values()].find(x => x.name === 'Obra que se borra'); $(`#sheetBody [data-delo="${o.id}"]`).click(); });
  await esperar(1200);
  const fsAfter = await p.evaluate(() => Object.keys(window.__fs));
  ok('Al eliminar una obra su copia no se borra: pasa a «_borrada» y se anota en la lista de eliminadas', fsAfter.some(x => /Obra_que_se_borra.*_borrada\.zip$/i.test(x) || /que_se_borra.*_borrada\.zip$/i.test(x)) && fsAfter.some(x => /OBRA-GIS_obras_eliminadas_.*\.zip$/.test(x)) && !fsAfter.some(x => /se_borra[^/]*_[a-z0-9]{4}\.zip$/i.test(x)), JSON.stringify(fsAfter));
  const dir = path.join(__dirname, 'capturas', 'carpeta_copia'); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const files = await p.evaluate(() => Object.entries(window.__fs).filter(([k]) => /\.zip$/.test(k)).map(([k, v]) => [k.split('/').pop(), v]));
  const paths = files.map(([n, v]) => { const fp = path.join(dir, n); fs.writeFileSync(fp, Buffer.from(v, 'base64')); return fp; });
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
  // reinstalación: se elige la carpeta entera
  const n = await abrir({ ancho: 400, alto: 820 });
  await n.page.setInputFiles('#inObra', paths); await esperar(4000);
  const st = await n.page.evaluate(async () => (await DB.all('obras')).map(o => o.name));
  ok('Recuperar la carpeta entera: no vuelve la obra eliminada (M12-5)', !st.includes('Obra que se borra') && st.length >= 1, JSON.stringify(st));
  ok('Tras recuperar no queda «Mi primera obra» vacía (M13-10)', !st.includes('Mi primera obra') && st.includes('Camino del Cerro'), JSON.stringify(st));
  const borr = paths.find(x => /_borrada\.zip$/.test(x));
  await n.page.setInputFiles('#inObra', [borr]); await esperar(2500);
  ok('Elegida a mano, la copia de una obra eliminada sí se recupera', await n.page.evaluate(async () => (await DB.all('obras')).some(o => o.name === 'Obra que se borra')));
  ok('Sin errores JS', !n.errores.length, n.errores.join(' | '));
  await n.browser.close();
}

async function importarVarios() { // 1.19.5: varios ficheros, carpetas y .zip que no son paquete de obra
  const { browser, page: p, errores } = await abrir({ ancho: 400, alto: 820 });
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(600);
  const kmlTxt = fs.readFileSync(DATOS + 'ejemplo-red-riego.kml', 'utf8'), jpg = fs.readFileSync(DATOS + 'foto_con_gps.jpg').toString('base64');
  const z = await p.evaluate(async ([kml, jpg]) => {
    const b64 = async b => { const r = new FileReader(); return new Promise(ok => { r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(b); }); };
    const e = [...layers.values()][0], f = e.feats[0];
    const a = { id: uid(), obraId: settings.activeObra, layerId: e.rec.id, featIdx: 0, traceName: f.name, layerName: e.rec.name, d0: 10, d1: 60, type: 'Limpieza de cunetas', side: 'ambos', text: 'obra A', media: [], created: Date.now(), coords: segmentCoords(f, 10, 60), params: {}, prio: '' };
    await DB.put('acts', a); acts.set(a.id, a); const oa = obras.get(settings.activeObra); oa.name = 'Obra A'; await DB.put('obras', oa);
    const A = (await exportObraPackage(oa.id, { blobOnly: true, silent: true })).blob;
    const ob = await createObra('Obra B'); await DB.put('acts', { ...a, id: uid(), obraId: ob.id, text: 'obra B' });
    const B = (await exportObraPackage(ob.id, { blobOnly: true, silent: true })).blob;
    const bin = Uint8Array.from(atob(jpg), c => c.charCodeAt(0));
    const plano = new JSZip(); plano.file('Camino/red.kml', kml); plano.file('Camino/fotos/foto1.jpg', bin);
    const drive = new JSZip(); drive.file('Copias/OBRA-GIS_Obra_A.zip', A); drive.file('Copias/OBRA-GIS_Obra_B.zip', B); drive.file('Copias/red.kml', kml);
    return { A: await b64(A), plano: await b64(await plano.generateAsync({ type: 'blob' })), drive: await b64(await drive.generateAsync({ type: 'blob' })) };
  }, [kmlTxt, jpg]);
  await browser.close();
  const dir = path.join(__dirname, 'capturas', 'importar'); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(path.join(dir, 'carpeta', 'sub'), { recursive: true });
  const F = n => path.join(dir, n);
  fs.writeFileSync(F('plano_y_fotos.zip'), Buffer.from(z.plano, 'base64')); fs.writeFileSync(F('drive.zip'), Buffer.from(z.drive, 'base64'));
  fs.writeFileSync(F('roto.zip'), Buffer.from('PK\x03\x04 esto no es un zip de verdad'));
  fs.copyFileSync(DATOS + 'ejemplo-red-riego.kml', path.join(dir, 'carpeta', 'red.kml')); fs.writeFileSync(path.join(dir, 'carpeta', 'sub', 'OBRA-GIS_Obra_A.zip'), Buffer.from(z.A, 'base64'));
  fs.writeFileSync(path.join(dir, 'carpeta', 'notas.txt'), 'nada');
  const n = await abrir({ ancho: 400, alto: 820 }); const q = n.page;
  await q.evaluate(() => { window.__t = []; const t0 = window.toast; window.toast = (m, ...r) => { window.__t.push(String(m)); return t0(m, ...r); }; });
  const L0 = await q.evaluate(() => layers.size);
  await q.setInputFiles('#inObra', [F('plano_y_fotos.zip')]); await esperar(3500);
  const r1 = await q.evaluate(() => ({ t: window.__t.slice(), capas: layers.size }));
  ok('Un .zip con planos y fotos ya no sale como «dañado» y se importa', !r1.t.some(m => /dañado/.test(m)) && r1.capas > 0, JSON.stringify(r1));
  await q.evaluate(() => { window.__t = []; }); await q.setInputFiles('#inAny', [F('drive.zip')]); await esperar(6000);
  const r2 = await q.evaluate(async () => ({ obras: (await DB.all('obras')).map(o => o.name), t: window.__t.slice() }));
  ok('Un .zip con varias obras dentro (carpeta de Drive) recupera todas', r2.obras.includes('Obra A') && r2.obras.includes('Obra B'), JSON.stringify(r2));
  await q.evaluate(() => { window.__t = []; }); await q.setInputFiles('#inAny', [F('roto.zip')]); await esperar(1500);
  ok('Un .zip roto de verdad sí avisa de que está dañado', await q.evaluate(() => window.__t.some(m => /roto\.zip/.test(m) && /dañado/.test(m))), await q.evaluate(() => JSON.stringify(window.__t)));
  await q.evaluate(async () => { window.__t = []; for (const o of [...obras.values()]) if (o.name === 'Obra A') { await deleteObraData(o.id); await DB.del('obras', o.id); obras.delete(o.id); } });
  const L1 = await q.evaluate(() => layers.size);
  await q.setInputFiles('#inAny', [DATOS + 'ejemplo-red-riego.kml', DATOS + 'parcela_1ha.kml', DATOS + 'foto_con_gps.jpg']); await esperar(4000);
  ok('Varios ficheros mezclados a la vez (dos KML y una foto)', await q.evaluate(L1 => [...layers.values()].filter(e => /ejemplo-red-riego|parcela_1ha/.test(e.rec.name)).length >= 2, L1), await q.evaluate(() => JSON.stringify([...layers.values()].map(e => e.rec.name))));
  await q.evaluate(() => { window.__t = []; }); await q.setInputFiles('#inDir', path.join(dir, 'carpeta')); await esperar(5000);
  const r5 = await q.evaluate(async () => ({ obras: (await DB.all('obras')).map(o => o.name), t: window.__t.slice() }));
  ok('Una carpeta entera con subcarpetas: plano y obra', r5.obras.includes('Obra A'), JSON.stringify(r5));
  ok('Importar: los botones «Varios ficheros» y «Una carpeta»', await q.evaluate(() => { importMenu(); const ok = !!$('#sheetBody [data-a=many]') && !$('#sheetBody [data-a=dir]').hidden; closeSheet(); return ok; }));
  ok('Sin errores JS', !n.errores.length, n.errores.join(' | '));
  await n.browser.close();
}

async function variasEnTramo() { // 1.19.6: varias actuaciones en el mismo tramo, copiar el tramo y doble toque
  const { browser, ctx, page: p, errores } = await abrir({ tactil: true, geo: { latitude: 37.61, longitude: -2.93 } });
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(600);
  const enPK = d => p.evaluate(d => { const f = [...layers.values()][0].feats[0], q = pointAtPK(f, d); return { latitude: q.lat + 0.00002, longitude: q.lng }; }, d);
  await ctx.setGeolocation(await enPK(100)); await esperar(200);
  await p.evaluate(() => walkStartSheet()); await esperar(450);
  await p.selectOption('#wType', 'Refino y planeo sin aporte'); await esperar(150); await p.selectOption('#wType', 'Zahorra artificial'); await esperar(150);
  ok('Empezar tramo: se pueden marcar varios tipos', await p.evaluate(() => /Refino.*\+.*Zahorra/.test($('[data-a=wgo]').textContent)), await p.evaluate(() => $('[data-a=wgo]').textContent));
  await p.click('[data-a=wgo]'); await esperar(1500);
  ok('La barra dice los dos tipos', await p.evaluate(() => /\+/.test($('#walkBar').innerText)));
  await ctx.setGeolocation(await enPK(400)); await esperar(300);
  await p.click('#walkBar [data-w=end]'); await esperar(1600);
  const e1 = await p.evaluate(() => ({ t: actDraft.type, b: $('#sheetBody [data-a=save]').textContent }));
  ok('Al terminar se abre el primero y el botón pasa al siguiente', e1.t === 'Refino y planeo sin aporte' && /pasar a/.test(e1.b), JSON.stringify(e1));
  await p.evaluate(() => { document.querySelectorAll('[data-pf]').forEach(i => { i.value = i.dataset.pf === 'w' ? '4' : i.dataset.pf === 'e' ? '20' : '1'; }); });
  await esperar(700); await p.click('#sheetBody [data-a=save]'); await esperar(900);
  const e2 = await p.evaluate(() => actDraft && { t: actDraft.type, d0: Math.round(actDraft.d0), d1: Math.round(actDraft.d1) });
  ok('Después se abre el segundo tipo con los mismos PK', e2 && e2.t === 'Zahorra artificial' && Math.abs(e2.d0 - 100) <= 2 && Math.abs(e2.d1 - 400) <= 2, JSON.stringify(e2));
  await p.evaluate(() => { document.querySelectorAll('[data-pf]').forEach(i => { i.value = i.dataset.pf === 'w' ? '4' : i.dataset.pf === 'e' ? '20' : '1'; }); });
  await esperar(300); await p.click('#sheetBody [data-a=save]'); await esperar(900);
  const L = await p.evaluate(() => [...acts.values()].map(a => [a.type, Math.round(a.d0), Math.round(a.d1), Object.keys(a).filter(k => k[0] === '_').length]));
  ok('Quedan las dos actuaciones en el mismo tramo, sin datos internos', L.length === 2 && L.every(x => Math.abs(x[1] - 100) <= 2 && Math.abs(x[2] - 400) <= 2 && x[3] === 0), JSON.stringify(L));
  // copiar el tramo de una actuación guardada (apertura de cuneta → cuneta revestida)
  await p.evaluate(() => { const a = [...acts.values()].find(x => x.type === 'Refino y planeo sin aporte'); viewAct(a.id); }); await esperar(500);
  await p.click('#sheetBody [data-a=sametramo]'); await esperar(600);
  const e3 = await p.evaluate(() => actDraft && { t: actDraft.type, d0: Math.round(actDraft.d0), d1: Math.round(actDraft.d1), nuevo: !acts.has(actDraft.id) });
  ok('«Otra actuación en este mismo tramo» copia traza y PK', e3 && e3.nuevo && !e3.t && Math.abs(e3.d0 - 100) <= 2 && Math.abs(e3.d1 - 400) <= 2, JSON.stringify(e3));
  await p.selectOption('#aType', 'Cuneta revestida'); await esperar(400);
  await p.evaluate(() => { document.querySelectorAll('[data-pf]').forEach(i => { i.value = '1'; }); });
  await p.click('#sheetBody [data-a=savesame]'); await esperar(900);
  const e4 = await p.evaluate(() => ({ n: acts.size, nuevo: actDraft && !acts.has(actDraft.id), d0: actDraft && Math.round(actDraft.d0) }));
  ok('«Guardar y añadir otra en este tramo» guarda y abre otra con los mismos PK', e4.n === 3 && e4.nuevo && Math.abs(e4.d0 - 100) <= 2, JSON.stringify(e4));
  await p.evaluate(() => closeSheet()); await esperar(400);
  // doble toque: acerca en el punto tocado
  const z0 = await p.evaluate(() => map.getZoom()); const r = await p.evaluate(() => { const b = $('#map').getBoundingClientRect(); return { x: b.left + b.width * 0.3, y: b.top + b.height * 0.4 }; });
  const ll0 = await p.evaluate(r => { const q = map.containerPointToLatLng([r.x - $('#map').getBoundingClientRect().left, r.y - $('#map').getBoundingClientRect().top]); return [q.lat, q.lng]; }, r);
  await p.mouse.dblclick(r.x, r.y); await esperar(900);
  const z1 = await p.evaluate(ll0 => { const c = map.getCenter(), b = map.getBounds(); return { z: map.getZoom(), dentro: b.contains(L.latLng(ll0)) }; }, ll0);
  ok('Doble toque en el mapa: acerca en el punto tocado', z1.z === z0 + 1 && z1.dentro, JSON.stringify({ z0, ...z1 }));
  await p.evaluate(() => startMeasure && startMeasure()); await esperar(300); const z2 = await p.evaluate(() => map.getZoom());
  await p.mouse.dblclick(r.x, r.y); await esperar(800);
  ok('Midiendo, el doble toque no acerca (cada toque es un punto)', await p.evaluate(z2 => map.getZoom() === z2, z2));
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function ronda120() { // 1.20.0: editar trazas, asas de actuación, servicios al tocar, leyenda, MTN y sin conexión
  const { browser, page: p, errores } = await abrir({ ancho: 400, alto: 820 });
  await p.setInputFiles('#inKml', [DATOS + 'ejemplo-red-riego.kml']); await esperar(700);
  const r = await p.evaluate(async () => { const e = [...layers.values()][0]; const f = e.feats.filter(x => x.length > 100)[0]; const fi = e.feats.indexOf(f);
    const a = { id: uid(), obraId: settings.activeObra, layerId: e.rec.id, featIdx: fi, traceName: f.name, layerName: e.rec.name, d0: 300, d1: 500, type: 'Limpieza de cunetas', side: 'ambos', text: '', media: [], created: Date.now(), coords: segmentCoords(f, 300, 500), params: {}, prio: '' };
    await DB.put('acts', a); acts.set(a.id, a); drawActs(); const q = pointAtPK(f, 300);
    startGeomEdit(e.rec, f, L.latLng(f.start)); const s0 = f.start;
    geomEdit.extend = 'start'; geomEditTap(L.latLng(s0[0] - 0.0012, s0[1] - 0.0015)); const n1 = geomEdit.pts.length;
    await saveGeomEdit(); const nf = layers.get(e.rec.id).feats[fi], a2 = acts.get(a.id), q2 = pointAtPK(nf, a2.d0);
    const kmlOk = /coordinates/.test((await DB.get('layers', e.rec.id)).text) && parseKML((await DB.get('layers', e.rec.id)).text).feats[fi].length > f.length + 100;
    return { L0: f.length, L1: nf.length, n1, d0: a2.d0, mov: L.latLng(q2.lat, q2.lng).distanceTo([q.lat, q.lng]), kmlOk, bar: !!$('#geBar') && $('#geBar').hidden }; });
  ok('Editar traza: alargar por el inicio la guarda en el KML', r.L1 > r.L0 + 100 && r.kmlOk && r.bar, JSON.stringify(r));
  ok('Al alargar, la actuación se queda en su sitio y su PK se recalcula', r.mov < 1 && r.d0 > 400, JSON.stringify(r));
  ok('«Deshacer» la edición de la traza vuelve a la original', await p.evaluate(async L0 => { await new Promise(r => setTimeout(r, 700)); $('#undoBar button').click(); await new Promise(r => setTimeout(r, 900)); const f = [...layers.values()][0].feats.filter(x => x.length > 100)[0]; return Math.abs(f.length - L0) < 1; }, r.L0));
  ok('Editar actuación: asas A y B en el mapa', await p.evaluate(async () => { openActEditor({ act: [...acts.values()][0] }); await new Promise(r => setTimeout(r, 300)); const n = actHandles.getLayers().length; closeSheet(); await new Promise(r => setTimeout(r, 100)); return n === 2 && actHandles.getLayers().length === 0; }));
  ok('Arrastrar el asa B mueve el PK final', await p.evaluate(async () => { const a = [...acts.values()][0]; openActEditor({ act: a }); await new Promise(r => setTimeout(r, 300)); const ctx = featOf(a), q = pointAtPK(ctx.f, 900); const hB = actHandles.getLayers()[1]; hB.setLatLng([q.lat, q.lng]); hB.fire('drag'); hB.fire('dragend'); const v = $('#aPk1').value; closeSheet(); return v === fmtPK(900); }));
  // servicios: un toque en el mapa consulta las capas visibles; el doble toque no
  await p.evaluate(async () => { await addService(CATALOG.find(c => c.name === 'Líneas eléctricas')); closeSheet(); });
  await esperar(600);
  const pt = await p.evaluate(() => { const b = $('#map').getBoundingClientRect(); return { x: b.left + b.width * 0.5, y: b.top + 120 }; });
  await p.mouse.dblclick(pt.x, pt.y); await esperar(700);
  ok('Doble toque con servicios visibles: acerca y no abre la consulta', await p.evaluate(() => $('#sheet').hidden));
  await esperar(600); await p.mouse.click(pt.x, pt.y); await esperar(900);
  ok('Un toque en el mapa con servicios visibles muestra qué hay en ese punto', await p.evaluate(() => !$('#sheet').hidden && /Servicios en este punto/.test($('#sheetBody').textContent)), await p.evaluate(() => JSON.stringify({ hidden: $('#sheet').hidden, h: ($('#sheetBody h2') || {}).textContent, q: wmsQueryable().length, el: document.elementFromPoint(200, 180) && document.elementFromPoint(200, 180).className })));
  ok('Botón «Leyenda» con servicios visibles y su hoja', await p.evaluate(async () => { closeSheet(); await new Promise(r => setTimeout(r, 400)); const bt = $('#legendBtn'); if (!bt || bt.hidden) return false; bt.click(); return /Leyenda/.test($('#sheetBody h2').textContent) && !!$('#sheetBody .legend img'); }));
  ok('Mapa base topográfico MTN25 (IGN) a máxima resolución', await p.evaluate(() => !!BASES.mtn && /mapa-raster.*layer=MTN/.test(URL_MTN) && CATALOG.find(c => /Mapa topográfico MTN25/.test(c.name)).maxNative === 20));
  ok('Sin conexión: se puede guardar también el topográfico', await p.evaluate(() => zoneUrls({ kind: 'view', bounds: map.getBounds() }, { zMax: 12, orto: false, mtn: true }).every(u => /mapa-raster/.test(u))));
  ok('Dirección de una tesela de otro nivel (para ampliar la guardada)', await p.evaluate(() => { const t = L.tileLayer(URL_PNOA); t._map = map; return /tilematrix=11&tilerow=7&tilecol=5/.test(tileUrlAt(t, 5, 7, 11)); }));
  ok('Demarcaciones hidrográficas en el catálogo y en el kit de afecciones', await p.evaluate(() => { const c = CATALOG.find(x => /Demarcaciones hidrográficas/.test(x.name)); return !!c && c.layers === 'demarcac_hidrograf_phc' && AFECCIONES_KIT.includes(c.name); }));
  ok('La consulta de la demarcación dice la vertiente (atlántica o mediterránea)', await p.evaluate(() => { const rec = { layers: 'demarcac_hidrograf_phc' };
    const m = parseInfo('<table><tr><th>Código</th><th>Nombre</th></tr><tr><td>ES060</td><td>Cuencas Mediterráneas Andaluzas</td></tr></table>', 'html', rec);
    const a = parseInfo('<table><tr><td>Nombre</td><td>Guadalquivir</td></tr></table>', 'html', rec);
    return m[0][0][1] === 'Mediterránea' && a[0][0][1] === 'Atlántica'; }));
  ok('Gestor de capas: subir/bajar dentro de las opciones (el nombre usa todo el ancho)', await p.evaluate(() => { openDrawer(); const has = !!document.querySelector('#drawer .lrow [data-up]'); closeDrawer(); return !has; }));
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function ronda1202() { // 1.20.2: servicios → KML, sin mapa base, actuaciones visibles de lejos
  const { browser, page: p, errores } = await abrir({ ancho: 400, alto: 820 });
  const json = JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { id_dera: 1, nombre: 'ATARFE_CAMINORO', tension_kV: 66 }, geometry: { type: 'MultiLineString', coordinates: [[[-3.69676197, 37.22443047], [-3.6900, 37.2200], [-3.6800, 37.2150]]] } }] });
  const gml = `<?xml version="1.0"?><wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs" xmlns:gml="http://www.opengis.net/gml" xmlns:ms="http://mapserver.gis.umn.edu/mapserver"><gml:featureMember><ms:Inventario_VVPP><gml:boundedBy><gml:Envelope><gml:lowerCorner>37.1 -3.6</gml:lowerCorner></gml:Envelope></gml:boundedBy><ms:msGeometry><gml:LineString srsName="EPSG:4326"><gml:posList>37.172173 -3.535598 37.172148 -3.535797 37.172048 -3.536074</gml:posList></gml:LineString></ms:msGeometry><ms:OBJECTID>18723</ms:OBJECTID><ms:NOMBRE>VEREDA DE LA CUESTA DE CANTALOBOS</ms:NOMBRE><ms:MUNICIPIO>Granada</ms:MUNICIPIO></ms:Inventario_VVPP></gml:featureMember></wfs:FeatureCollection>`;
  const pedidas = [];
  await p.route(/SERVICE=WFS/i, route => { const u = route.request().url(); pedidas.push(u); return route.fulfill({ body: /ideandalucia/.test(u) ? json : gml, contentType: /ideandalucia/.test(u) ? 'application/json' : 'text/xml', headers: { 'access-control-allow-origin': '*' } }); });
  await esperar(1500); await p.evaluate(() => { settings.eulaAccepted = EULA_VERSION; settings.welcomed = true; closeSheet(); }); // la bienvenida no debe tapar la hoja (en CI tarda más)
  await p.evaluate(async () => { for (const n of ['Líneas eléctricas', 'Vías pecuarias (inventario REDIAM)']) await addService(CATALOG.find(c => c.name === n), true); closeSheet(); map.setView([37.2, -3.6], 12); });
  await esperar(500);
  await p.evaluate(() => { const ids = [...layers.values()].filter(e => typeOf(e.rec) === 'wms').map(e => e.rec.id); wfsSheet(ids); }); await esperar(700); // la ficha ignora los toques de sus primeros 350 ms
  await p.click('#sheetBody [data-a=go]');
  await p.waitForFunction(() => /carpeta/.test(($('#wfsRes') || {}).textContent || ''), null, { timeout: 15000 }).catch(() => {});
  const r = await p.evaluate(() => ({ kml: [...layers.values()].filter(e => typeOf(e.rec) === 'kml').map(e => [e.rec.name, e.feats.length, e.feats[0].name, e.feats[0].start, (e.feats[0].attrs || []).length]), res: $('#wfsRes').textContent }));
  ok('Servicios → KML: crea una capa KML por servicio con sus elementos y atributos', r.kml.length === 2 && r.kml.some(k => /Líneas/.test(k[0]) && k[2] === 'ATARFE_CAMINORO' && k[4] >= 2) && r.kml.some(k => /VEREDA/.test(k[2])), JSON.stringify(r));
  ok('Las coordenadas quedan en su sitio (también si el servidor da latitud primero)', r.kml.every(k => k[3][0] > 37 && k[3][0] < 38 && k[3][1] < -3 && k[3][1] > -4), JSON.stringify(r.kml.map(k => k[3])));
  ok('La zona se pide en grados con su sistema (WFS 1.1.0)', pedidas.length === 2 && pedidas.every(u => /VERSION=1\.1\.0/.test(u) && /urn%3Aogc%3Adef%3Acrs%3AEPSG%3A%3A4326/.test(u)), pedidas.join(' | '));
  ok('Selección de capas: botón «Servicios → KML»', await p.evaluate(async () => { closeSheet(); selMode = true; [...layers.values()].filter(e => typeOf(e.rec) === 'wms').forEach(e => selIds.add(e.rec.id)); openDrawer(); await renderDrawer(); const b = document.querySelector('#drawer [data-s=wfs]'); const ok = b && !b.disabled; selMode = false; selIds.clear(); closeDrawer(); return ok; }));
  ok('Sin mapa base: fondo blanco y fondo negro', await p.evaluate(async () => { await setBase('blanco'); const w = getComputedStyle($('#map')).backgroundColor; await setBase('negro'); const k = getComputedStyle($('#map')).backgroundColor; await setBase('pnoa'); return w === 'rgb(255, 255, 255)' && k === 'rgb(0, 0, 0)' && !document.body.classList.contains('nobase'); }));
  ok('Actuaciones visibles con el mapa muy alejado (marca en el centro)', await p.evaluate(async () => { const e = [...layers.values()].find(x => typeOf(x.rec) === 'kml'), f = e.feats[0], c = f.parts[0].c;
    const a = { id: uid(), obraId: settings.activeObra, layerId: e.rec.id, featIdx: 0, traceName: f.name, layerName: e.rec.name, d0: 0, d1: 50, type: 'Limpieza de cunetas', side: 'ambos', text: '', media: [], created: Date.now(), coords: [c[0], c[1]], params: {}, prio: '' };
    acts.set(a.id, a); map.setView(c[0], 9); await new Promise(r => setTimeout(r, 400)); drawActs(); const n = actsLayer.getLayers().filter(l => l instanceof L.CircleMarker).length; acts.delete(a.id); drawActs(); return n >= 1; }));
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function ronda1203() { // 1.20.3: seguir mi posición, longitudes y huecos de anchos, «cargando» de los servicios
  const { browser, ctx, page: p, errores } = await abrir({ ancho: 400, alto: 820, geo: { latitude: 37.6131, longitude: -2.916 } });
  await p.setInputFiles('#inKml', [DATOS + 'ejemplo-red-riego.kml']); await esperar(700);
  await p.evaluate(() => locate()); await esperar(1200);
  ok('La diana sigue mi posición', await p.evaluate(() => followMe && $('#fabLocate').classList.contains('follow')));
  await ctx.setGeolocation({ latitude: 37.6140, longitude: -2.9140 }); await esperar(1500);
  ok('Al moverme, el mapa me sigue', await p.evaluate(() => map.getCenter().distanceTo([37.6140, -2.9140]) < 15), await p.evaluate(() => JSON.stringify(map.getCenter())));
  const b = await p.evaluate(() => { const r = $('#map').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await p.mouse.move(b.x, b.y); await p.mouse.down(); await p.mouse.move(b.x + 120, b.y + 60, { steps: 8 }); await p.mouse.up(); await esperar(300);
  ok('Al arrastrar el mapa deja de seguirme (y mi punto sigue visible)', await p.evaluate(() => !followMe && !!meMarker && map.hasLayer(meMarker)));
  await ctx.setGeolocation({ latitude: 37.6150, longitude: -2.9120 }); await esperar(1200);
  ok('Sin seguir, el mapa no se mueve solo', await p.evaluate(() => map.getCenter().distanceTo([37.6150, -2.9120]) > 50));
  await p.evaluate(() => locate()); await esperar(900);
  ok('Al volver a pulsar la diana se centra en mí', await p.evaluate(() => followMe && map.getCenter().distanceTo([37.6150, -2.9120]) < 15));
  const w = await p.evaluate(() => { const e = [...layers.values()][0], f = e.feats.filter(x => x.length > 100)[0];
    const d = { mode: 'changes', points: [{ d: 100, w: 4 }, { d: 400, w: 5 }, { d: 600, w: 4 }] }; const g = widthGaps(d, f), h = widthResultsHtml(widthStats(widthSegments(d, f)), d, f);
    const di = { mode: 'interval', points: [{ d: 0, w: 4 }, { d: 20, w: NaN }, { d: 40, w: 4.5 }] };
    return { g: g.gaps.map(x => [Math.round(x.a), Math.round(x.b)]), long: /Longitud de cada ancho/.test(h) && /Traza sin ancho asignado/.test(h), sin: widthGaps(di, f).sinDato.length, txt: h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 400) }; });
  ok('Anchos: longitud de cada ancho y aviso de la traza sin ancho', w.long && w.g[0][0] === 0 && w.g[0][1] === 100 && w.sin === 1, JSON.stringify(w));
  ok('Servicios: aviso de «cargando» y de «sin respuesta»', await p.evaluate(async () => { await addService(CATALOG.find(c => c.name === 'Líneas eléctricas'), true); const e = [...layers.values()].find(x => typeOf(x.rec) === 'wms');
    e.tile.off('load'); e.tile.fire('loading'); svcState.get(e.rec.id).t -= 1000; svcPaint(); await new Promise(r => setTimeout(r, 400)); const a = !!$('#svcLoad') && !$('#svcLoad').hidden && /Cargando|Sin respuesta/.test($('#svcLoad').textContent);
    svcState.delete(e.rec.id); svcPaint(); await new Promise(r => setTimeout(r, 400)); const b2 = $('#svcLoad').hidden; return a && b2; }));
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function estilos() { // 1.20.5: etiquetas y marcadores configurables; fotos importadas con su propio color
  const { browser, page: p, errores } = await abrir({ ancho: 400, alto: 820 });
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(700);
  const r = await p.evaluate(async () => {
    const e = [...layers.values()][0], f = e.feats[0], q = pointAtPK(f, 300);
    map.setView([q.lat, q.lng], 16); await new Promise(r => setTimeout(r, 400));
    const blob = new Blob([new Uint8Array([255, 216, 255])], { type: 'image/jpeg' });
    const hecha = { id: uid(), obraId: settings.activeObra, lat: q.lat, lng: q.lng, title: 'Hecha', text: '', created: Date.now(), media: [{ id: uid(), kind: 'photo', blob, mime: 'image/jpeg', t: Date.now() }] };
    const gal = { ...hecha, id: uid(), title: 'De la galería', media: [{ ...hecha.media[0], id: uid(), from: 'galeria' }] };
    for (const n of [hecha, gal]) { notes.set(n.id, n); drawNote(n); }
    const col = id => getComputedStyle(noteMarkers.get(id).getElement().querySelector('.pin > span')).backgroundColor;
    const c0 = [col(hecha.id), col(gal.id)];
    estilosSheet(); await new Promise(r => setTimeout(r, 200));
    const fire = (el, v) => { if (el.type === 'checkbox') el.checked = v; else el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
    const row = k => $(`.labrow[data-k="${k}"]`);
    fire(row('pk').querySelector('[data-f=color]'), '#ff0000'); fire(row('pk').querySelector('[data-f=size]'), '18'); fire(row('pk').querySelector('[data-f=shape]'), 'pastilla');
    fire(row('kml').querySelector('[data-f=show]'), true);
    fire(row('notes').querySelector('[data-f=show]'), true);
    fire($('[data-pc=photoImp]'), '#ff00ff');
    await new Promise(r => setTimeout(r, 300));
    const pk = $('.pk-label span'), pks0 = pk && getComputedStyle(pk), pks = pks0 && { color: pks0.color, fontSize: pks0.fontSize, borderRadius: pks0.borderRadius }; const dbg = [document.querySelectorAll('.pk-label').length, namesLayer.getLayers().length, map.getZoom(), map.getCenter()];
    const kml = [...document.querySelectorAll('.kml-label span')].map(s => s.textContent);
    const ntl = getComputedStyle(noteMarkers.get(gal.id).getElement().querySelector('.ntl')).display;
    const c1 = col(gal.id), guardado = JSON.parse(JSON.stringify((await DB.get('kv', 'settings')).lab || {}));
    $('#sheetBody [data-a=reset]').click(); await new Promise(r => setTimeout(r, 200));
    return { c0, c1, pk: pks && [pks.color, pks.fontSize, pks.borderRadius], kml, fname: f.name, ntl, guardado, reset: !settings.lab && getComputedStyle($('.pk-label span')).color, kmlTras: document.querySelectorAll('.kml-label').length, dbg };
  });
  ok('Fotos importadas o de la galería con otro color que las hechas con la app', r.c0[0] === 'rgb(25, 113, 194)' && r.c0[1] === 'rgb(12, 166, 120)', JSON.stringify(r.c0));
  ok('Color de las fotos importadas configurable', r.c1 === 'rgb(255, 0, 255)', r.c1);
  ok('Etiquetas de PK: color, tamaño y forma cambian al momento', r.pk && r.pk[0] === 'rgb(255, 0, 0)' && r.pk[1] === '18px' && parseFloat(r.pk[2]) > 100, JSON.stringify(r.pk));
  ok('Nombres de los elementos KML visibles si se activan', r.kml.includes(r.fname), JSON.stringify([r.kml, r.dbg]));
  ok('Títulos de las anotaciones visibles si se activan', r.ntl !== 'none', r.ntl);
  ok('El estilo se guarda en los ajustes', r.guardado.pk && r.guardado.pk.color === '#ff0000', JSON.stringify(r.guardado));
  ok('Restablecer vuelve a los valores de fábrica', r.reset === 'rgb(255, 255, 255)' && r.kmlTras === 0, JSON.stringify([r.reset, r.kmlTras]));
  ok('Sin errores', !errores.length, errores.join(' | '));
  await browser.close();
}
async function ronda1206() { // 1.20.6: correcciones de la revisión de expertos
  const { browser, page: p, errores } = await abrir({ ancho: 400, alto: 820 });
  const med = await p.evaluate(() => {
    const mk = (type, side, d1, params) => ({ type, side, d0: 0, d1, params });
    const q = (a, u) => actQty(a, u).q;
    return { exc: q(mk('Excavación / desmonte', 'ambos', 100, { w: 1, h: 0.5 }), 'm3'), ter: q(mk('Terraplén / relleno', 'ambos', 100, { w: 1, h: 0.5 }), 'm3'),
      des: q(mk('Desbroce de márgenes', 'ambos', 100, { w: 1.5 }), 'm'), est: q(mk('Estabilización de suelos', 'eje', 200, { w: 4, e: 25, pct: 3, mat: 'Con cal' }), 't'),
      estDs: actMeasure(mk('Estabilización de suelos', 'eje', 200, { w: 4, e: 25, pct: 3, ds: 2 })).t, bac: actMeasure(mk('Bacheo', 'eje', 0, { area: 12, e: 5, mat: 'Con aglomerado' })).t,
      esc: actMeasure(mk('Escollera', 'izq', 30, { h: 2, b: 1.5 })).t, cunU: defaultUnit(actItem('Cuneta revestida')), cunT: actMeasure(mk('Cuneta revestida', 'ambos', 100, { b: 1.2, e: 10 })).t || 0,
      rows: actMeasRows(mk('Estabilización de suelos', 'eje', 200, { w: 4, e: 25, pct: 3, mat: 'Con cemento' })).map(r => r.join(': ')).join(' | ') };
  });
  ok('Excavación y terraplén en ambos márgenes: el doble (100 m³)', med.exc === 100 && med.ter === 100, JSON.stringify(med));
  ok('Desbroce de márgenes en metros: ×2 márgenes (200 m)', med.des === 200);
  ok('Estabilización: toneladas de conglomerante con densidad 1,9 por defecto o la escrita', Math.abs(med.est - 11.4) < 0.01 && Math.abs(med.estDs - 12) < 0.01 && /Conglomerante: 11,4 t de cemento/.test(med.rows), med.rows);
  ok('Bacheo con aglomerado y escollera en toneladas', Math.abs(med.bac - 1.44) < 0.01 && Math.abs(med.esc - 171) < 0.01);
  ok('Cuneta revestida: en metros por defecto y sin «peso estimado»', med.cunU === 'm' && !med.cunT);
  // Afecciones: una excepción OGC no es una afección; la demarcación es un dato de contexto
  const af = await p.evaluate(() => {
    let thrown = null; try { parseInfo('<?xml version="1.0"?><ServiceExceptionReport><ServiceException>msWMSLoadGetMapParams(): Invalid layer(s)</ServiceException></ServiceExceptionReport>', 'html'); } catch (e) { thrown = e.ogc; }
    const rep = { rows: [{ svc: 'Demarcaciones hidrográficas (vertiente atlántica o mediterránea)', el: 'Guadalquivir', org: 'x' }, { svc: 'Vías pecuarias (inventario REDIAM)', el: 'Cordel', org: 'y' }], services: [{ name: 'Antenas', dead: true, error: 'Invalid layer' }], targets: [] };
    afecSplitCtx(rep);
    return { thrown, ctx: rep.ctx.map(c => c.el), rows: rep.rows.map(r => r.el), st: afecSvcState(rep.services[0]), ant: CATALOG.find(c => /Antenas/.test(c.name)).url, kit: AFECCIONES_KIT.includes('Bienes protegidos (puntos)') };
  });
  ok('Una excepción del servicio (capa no válida) se detecta y no sale como afección', /Invalid layer/.test(af.thrown || ''), af.thrown);
  ok('La demarcación hidrográfica va como dato de contexto, no como afección', af.ctx.join() === 'Guadalquivir' && af.rows.join() === 'Cordel' && /Error del servicio/.test(af.st), JSON.stringify(af));
  ok('Catálogo: URL de Antenas corregida y «Bienes protegidos (puntos)» fuera del kit', /DERA_g9_transport_com/.test(af.ant) && !af.kit, af.ant);
  // Combinar obras: lo del otro móvil entra, lo borrado allí se quita, lo tuyo se queda; se puede deshacer
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(700);
  const mg = await p.evaluate(async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const e = [...layers.values()][0], f = e.feats[0];
    const mkAct = async (type, d0, d1, text) => { const a = { id: uid(), obraId: settings.activeObra, layerId: e.rec.id, featIdx: 0, traceName: f.name, layerName: e.rec.name, d0, d1, type, side: 'izq', text, media: [], created: Date.now(), coords: segmentCoords(f, d0, d1), params: {}, prio: '' }; await DB.put('acts', a); acts.set(a.id, a); await sleep(5); return a; };
    const X = await mkAct('Limpieza de cunetas', 0, 100, 'original'), Y = await mkAct('Zahorra artificial', 100, 200, 'zahorra'), V = await mkAct('Badén', 300, 300, 'baden');
    // paquete del «otro móvil»: X cambiada, Y borrada, Z nueva
    const r = await buildObraPackage(settings.activeObra, { blobOnly: true, silent: true }); hideUndo();
    const z = await JSZip.loadAsync(r.blob), root = Object.keys(z.files).find(n => /obra\.json$/.test(n)).replace('obra.json', '');
    const meta = JSON.parse(await z.file(root + 'obra.json').async('string')), fa = JSON.parse(await z.file(root + 'datos/actuaciones.geojson').async('string'));
    const now = Date.now() + 1000, iso = new Date(now).toISOString();
    const fx = fa.features.find(x => x.properties.id === X.id); fx.properties.descripcion = 'cambiada en el otro móvil'; fx.properties.actualizada = iso;
    fa.features = fa.features.filter(x => x.properties.id !== Y.id);
    const fz = JSON.parse(JSON.stringify(fx)); fz.properties.id = fz.properties.id_global = 'zzz-otro'; fz.properties.tipo = 'Cuneta revestida'; fz.properties.fecha = iso; fz.properties.actualizada = null; fa.features.push(fz);
    meta.exportado = new Date(now + 1000).toISOString(); meta.borrados = [{ id: Y.id, alt: altKeyAct(Y), tipo: 'actuacion', fecha: iso }];
    z.file(root + 'obra.json', JSON.stringify(meta)); z.file(root + 'datos/actuaciones.geojson', JSON.stringify(fa));
    const pkg = new File([await z.generateAsync({ type: 'blob' })], 'otro.zip');
    // en este móvil, mientras: W nueva y V borrada
    const W = await mkAct('Desbroce de márgenes', 400, 500, 'mía'); await DB.del('acts', V.id); acts.delete(V.id);
    const pr = importObraPackage(pkg); await sleep(500);
    const dlg = { merge: !!$('#sheetBody [data-m=merge]') && $('#sheetBody [data-m=merge]').classList.contains('pri'), replacePri: $('#sheetBody [data-m=replace]').classList.contains('pri') };
    $('#sheetBody [data-m=merge]').click(); await pr; await sleep(500);
    const all = () => [...acts.values()].map(a => a.type + ':' + (a.text || '')).sort();
    const after = all(), summary = $('#sheetBody').textContent;
    $('#sheetBody [data-a=undo]').click(); await sleep(700);
    const undone = all();
    return { dlg, after, summary: summary.replace(/\s+/g, ' ').slice(0, 400), undone };
  });
  ok('Importar una obra que ya existe: «Combinar» es el botón principal y «Reemplazar» no', mg.dlg.merge && !mg.dlg.replacePri, JSON.stringify(mg.dlg));
  ok('Combinar: entra la nueva, se actualiza la cambiada, se quita la borrada allí y se queda la tuya', JSON.stringify(mg.after) === JSON.stringify(['Cuneta revestida:cambiada en el otro móvil', 'Desbroce de márgenes:mía', 'Limpieza de cunetas:cambiada en el otro móvil'].sort()), JSON.stringify(mg.after));
  ok('Combinar: lo que borraste tú no vuelve (Badén) y el resumen lo dice', !mg.after.some(x => /Badén/.test(x)) && /registro nuevo/.test(mg.summary) && /quitado/.test(mg.summary) && /habías borrado tú/.test(mg.summary), mg.summary);
  ok('Deshacer la combinación deja la obra como estaba', JSON.stringify(mg.undone) === JSON.stringify(['Desbroce de márgenes:mía', 'Limpieza de cunetas:original', 'Zahorra artificial:zahorra'].sort()), JSON.stringify(mg.undone));
  // Reemplazar pide confirmación
  ok('«Reemplazar» pide confirmación y ofrece combinar', await p.evaluate(async () => { const pr = askImportMode('X', Date.now(), Date.now() - 1000); await new Promise(r => setTimeout(r, 300)); $('#sheetBody [data-m=replace]').click(); await new Promise(r => setTimeout(r, 300)); const t = /se perderá/.test($('#sheetBody').textContent) && !!$('#sheetBody [data-r=merge]'); $('#sheetBody [data-r=back]').click(); await new Promise(r => setTimeout(r, 300)); const back = !!$('#sheetBody [data-m=merge]'); $('#sheetBody [data-m=""]').click(); const v = await pr; return t && back && v === null; }));
  ok('Plural: «1 foto» / «sin fotos» en el listado', await p.evaluate(() => { actList(); const t = $('#sheetBody').textContent; closeSheet(); return !/\b1 fotos\b|\b0 fotos\b/.test(t) && /sin fotos/.test(t); }));
  ok('Sin errores', !errores.length, errores.join(' | '));
  await browser.close();
}
async function registro() { // 1.20.7: registro de errores que se guarda en el móvil y se puede enviar
  const { browser, page: p, errores } = await abrir({ ancho: 400, alto: 820 });
  await esperar(500);
  await p.evaluate(() => { setTimeout(() => { throw new Error('fallo de prueba A'); }, 0); Promise.reject(new Error('fallo de prueba B')); toast('Aviso de prueba'); });
  await esperar(2200);
  const r1 = await p.evaluate(async () => ({ mem: LOGBUF.map(e => e.k + ':' + e.m), db: ((await DB.get('kv', 'log')) || []).length }));
  ok('Registro: apunta errores, promesas sin capturar y mensajes', r1.mem.some(x => /error:.*fallo de prueba A/.test(x)) && r1.mem.some(x => /error:Sin capturar: fallo de prueba B/.test(x)) && r1.mem.some(x => /mensaje:Aviso de prueba/.test(x)) && r1.mem.some(x => /^inicio:OBRA-GIS v/.test(x)), JSON.stringify(r1.mem.slice(-6)));
  ok('Registro: se guarda en el dispositivo', r1.db > 3, String(r1.db));
  await p.reload(); await esperar(1500);
  const r2 = await p.evaluate(() => LOGBUF.some(e => /fallo de prueba A/.test(e.m)) && LOGBUF.filter(e => e.k === 'inicio').length >= 2);
  ok('Registro: sigue ahí después de cerrar y abrir la app', r2);
  const dl = p.waitForEvent('download', { timeout: 5000 }).catch(() => null);
  const r3 = await p.evaluate(async () => { closeSheet(); registroSheet(); await new Promise(r => setTimeout(r, 500)); const t = $('#sheetBody').textContent; $('#sheetBody [data-a=send]').click(); return /errores? en los últimos 7 días/.test(t) && /fallo de prueba A/.test(t); });
  const d = await dl; let txt = ''; if (d) { const fs = require('fs'); txt = fs.readFileSync(await d.path(), 'utf8'); }
  ok('Registro: se ve en Ajustes y se envía como texto con versión y dispositivo', r3 && /Registro de OBRA-GIS v/.test(txt) && /fallo de prueba B/.test(txt), txt.slice(0, 200));
  await browser.close();
}
async function cauces() { // 1.20.4: cruces con cauces, zona de servidumbre y policía, y vaguadas del terreno
  const { browser, page: p, errores } = await abrir({ ancho: 400, alto: 820 });
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(700);
  const r = await p.evaluate(async () => {
    const e = [...layers.values()][0], f = e.feats[0], q = pointAtPK(f, 500), q2 = pointAtPK(f, 501);
    // cauce perpendicular a la traza en el PK 500
    const dx = q2.lng - q.lng, dy = q2.lat - q.lat, k = 0.004 / Math.hypot(dx, dy);
    const a = [q.lat - dx * k, q.lng + dy * k], b = [q.lat + dx * k, q.lng - dy * k];
    const text = `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Barranco del Lobo</name><LineString><coordinates>${a[1]},${a[0]} ${q.lng},${q.lat} ${b[1]},${b[0]}</coordinates></LineString></Placemark></Document></kml>`;
    const rec = { id: uid(), obraId: settings.activeObra, type: 'kml', name: 'Cauces de prueba', text, color: '#1c7ed6', visible: true, opacity: 1, order: nextOrder(), created: Date.now() };
    await DB.put('layers', rec); registerLayer(rec);
    cauceSheet(); await new Promise(r => setTimeout(r, 200));
    const marcada = $(`[data-cau="${rec.id}"]`).checked && !$(`[data-cau="${e.rec.id}"]`).checked;
    $('#sheetBody [data-a=run]').click(); await new Promise(r => setTimeout(r, 300));
    const res = cauceRes.out.find(x => x.e === e);
    // vaguada: perfil con un hondo de 3 m en el PK 800
    profileElevations = async (ff, pts) => ({ z: pts.map(pt => { const d = pkAt(ff, L.latLng(pt.lat, pt.lng)).d; return 600 + d * 0.01 - Math.max(0, 3 - Math.abs(d - 800) / 10); }), label: 'prueba' });
    $('#sheetBody [data-a=vag]').click(); await new Promise(r => setTimeout(r, 1500));
    return { marcada, cruces: res.cruces.map(c => [Math.round(c.d), c.name]), pol: res.pol.map(x => [Math.round(x.a), Math.round(x.b)]), serv: res.serv.map(x => [Math.round(x.a), Math.round(x.b)]), vag: (cauceRes.vag || []).map(v => [Math.round(v.d), v.mapped, +v.depth.toFixed(1)]), html: /cruce/.test($('#cauRes').textContent) };
  });
  ok('Cauces: las capas con nombre de cauce se marcan solas', r.marcada, JSON.stringify(r));
  ok('Cruce de un cauce con la traza en su PK', r.cruces.length === 1 && Math.abs(r.cruces[0][0] - 500) <= 2 && r.cruces[0][1] === 'Barranco del Lobo', JSON.stringify(r.cruces));
  ok('Zona de policía (100 m) y de servidumbre (5 m) alrededor del cruce', r.pol.length === 1 && Math.abs(r.pol[0][0] - 400) <= 4 && Math.abs(r.pol[0][1] - 600) <= 4 && r.serv.length === 1 && r.serv[0][1] - r.serv[0][0] <= 14, JSON.stringify([r.pol, r.serv]));
  ok('Vaguada del terreno sin cartografiar detectada en su PK', r.vag.some(v => Math.abs(v[0] - 800) <= 10 && v[1] === false && v[2] >= 2), JSON.stringify(r.vag));
  ok('Resultado como capa KML', await p.evaluate(async () => { $('#cauRes [data-a=kml]').click(); await new Promise(r => setTimeout(r, 500)); const l = [...layers.values()].find(e => /zona de policía \(resultado\)/i.test(e.rec.name)); return !!l && l.feats.some(f => /Cruce/.test(f.name)) && l.feats.some(f => /Vaguada/.test(f.name)); }));
  ok('Catálogo: red hidrográfica 1:10.000 de la Junta y cauces 1:25.000 del IGN en el kit de afecciones', await p.evaluate(() => ['Red hidrográfica 1:10.000 (Junta, BCA10)', 'Cauces 1:25.000 (IGN, hidrografía del MTN25)'].every(n => CATALOG.some(c => c.name === n) && AFECCIONES_KIT.includes(n)) && wfsOk({ type: 'wms', url: 'https://servicios.idee.es/wms-inspire/hidrografia', layers: 'x', wfsUrl: 'https://servicios.idee.es/wfs-inspire/hidrografia', wfsType: '/watercourse/' })));
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function pendientesViejos() {
  const { browser, page: p, errores } = await abrir({ ancho: 400, alto: 820 });
  await p.setInputFiles('#inKml', [DATOS + 'pendientes_rangos.kml']); await esperar(600);
  const ids = await p.evaluate(async () => { const e = [...layers.values()][0], f = e.feats[0], out = [];
    for (const [d0, d1] of [[0, 50], [100, 150], [200, 250]]) { const a = { id: uid(), obraId: settings.activeObra, layerId: e.rec.id, featIdx: 0, traceName: f.name, layerName: e.rec.name, d0, d1, type: 'Limpieza de cunetas', side: 'ambos', text: '', media: [], created: Date.now(), coords: segmentCoords(f, d0, d1), params: {}, prio: '' }; await DB.put('acts', a); acts.set(a.id, a); out.push(a.id); }
    return out; });
  await p.evaluate(async ids => { await deleteAct(ids[0]); await deleteAct(ids[1]); }, ids); await esperar(700);
  ok('Dos borrados seguidos: la barra lo dice', await p.evaluate(() => /2 actuaciones eliminadas/.test($('#undoBar').textContent)));
  await p.click('#undoBar .mini'); await esperar(500);
  ok('Un «Deshacer» recupera las dos (M6-7)', await p.evaluate(ids => ids.every(id => acts.has(id)), ids));
  await p.evaluate(() => { const e = [...layers.values()][0]; openActEditor({ rec: e.rec, f: e.feats[0], d0: 1000, d1: 1000, type: 'Otro' }); }); await esperar(500);
  await p.fill('#aOther', 'Hito kilométrico'); await p.click('#sheetBody [data-a=save]'); await esperar(500);
  ok('«Otro» puntual con nombre propio se guarda sin pedir 0 m (M7-7)', await p.evaluate(() => !$('#zeroWarn') && [...acts.values()].some(a => a.type === 'Hito kilométrico')));
  ok('Un borrado cuenta como cambio de la obra (L13-1b)', await p.evaluate(async () => { const t0 = Date.now(); const a = [...acts.values()].find(x => x.type === 'Limpieza de cunetas'); await deleteAct(a.id); return (settings.obraMod || {})[settings.activeObra] >= t0; }));
  ok('«La obra ya existe» con paquete más antiguo: aviso y «Reemplazar» no es el botón principal (L13-1)', await p.evaluate(async () => { hideUndo(); const pr = askImportMode('X', Date.now() - 15000, Date.now()); await new Promise(r => setTimeout(r, 300));
    const ok1 = /más antiguo/.test($('#sheetBody').textContent) && !$('#sheetBody [data-m=replace]').classList.contains('pri') && /:\d\d:\d\d/.test($('#sheetBody').textContent); $('#sheetBody [data-m=""]').click(); await pr; return ok1; }));
  ok('«Otro» con nombre propio: con unidades sale en ud y con su campo al reabrir (L13-3)', await p.evaluate(() => { const it = actItem('Hito kilométrico'); return it.fields.includes('n') && bc3Map('Hito kilométrico').unit === 'ud'; }));
  ok('Badén guardado en «m» por versiones antiguas sale por unidad (M8-4)', await p.evaluate(() => { settings.bc3Map = { 'Badén': { unit: 'm' } }; return bc3Map('Badén').unit === 'ud'; }));
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

async function modoSencillo() {
  const { browser, page: p, errores } = await abrir({ ancho: 360, alto: 740, tactil: true });
  await p.evaluate(() => { settings.simple = true; applySimple(); openDrawer(); }); await esperar(300);
  ok('Modo sencillo oculta herramientas técnicas', await p.evaluate(() => document.body.classList.contains('simple') && getComputedStyle(document.querySelector('[data-t=calc]')).display === 'none'));
  await p.evaluate(() => { closeDrawer(); importMenu(); }); await esperar(300);
  ok('Modo sencillo: sin WMS ni previo BC3 al importar', await p.evaluate(() => getComputedStyle(document.querySelector('#sheetBody [data-a=service]')).display === 'none' && getComputedStyle(document.querySelector('#sheetBody [data-a=previo]')).display === 'none'));
  ok('Letra más grande', await p.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize) >= 18));
  ok('Sin errores JS', !errores.length, errores.join(' | '));
  await browser.close();
}

(async () => {
  for (const t of [pkYNumeros, geometriaYPendientes, actuacionesYBorradores, tramoAndandoYRepetir, bc3, paqueteYEnvio, toquesYBarras, borradoresYDictado, ronda4, ronda5, ronda6, ronda7, ronda8, ronda9, ronda10, copiaAutomatica, datosASalvo, importarVarios, variasEnTramo, ronda120, ronda1202, ronda1203, cauces, estilos, ronda1206, registro, pendientesViejos, modoSencillo]) {
    console.log(`\n— ${t.name}`);
    try { await t(); } catch (e) { ok(t.name + ' terminó sin excepciones', false, e.message.split('\n')[0]); }
  }
  process.exit(resumen() ? 1 : 0);
})();
