/* Diagrama de flujo, against the Firebase emulators and the fake Supabase (tests/serve.js). */
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const SITE = 'http://127.0.0.1:5173/', URL0 = SITE + '?emu=1', FS = 'http://127.0.0.1:8080/v1/projects/demo-klox/databases/(default)/documents';
const res = []; const ok = (name, cond, extra) => { const l = (cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : ''); res.push(l); if (process.env.V) console.log(l); };
const adminGet = async path => (await fetch(`${FS}/${path}`, { headers: { Authorization: 'Bearer owner' }, signal: AbortSignal.timeout(10000) })).json();
const out = n => __dirname + '/out/' + n;
async function open(b, email, name, url, opts = {}){
  const ctx = await b.newContext({ viewport: opts.viewport || { width: 1360, height: 860 }, colorScheme: opts.dark ? 'dark' : 'light', hasTouch: !!opts.touch, isMobile: !!opts.touch, deviceScaleFactor: opts.dpr || +process.env.DPR || 1 });
  ctx.setDefaultTimeout(8000); const p = await ctx.newPage(); p.logs = [];
  p.on('console', m => { if (m.type() === 'error') p.logs.push(m.text().slice(0, 200)); });
  p.on('pageerror', e => p.logs.push('PAGEERR ' + e.message));
  await p.goto(url || URL0);
  if (email){ await p.waitForSelector('#appGate button', { timeout: 15000 }); await p.evaluate(([e, n]) => window.__emuSignIn(e, n), [email, name]); }
  return p;
}
const onDesk = (p, t = 15000) => p.waitForFunction(() => document.querySelector('#appGate')?.hidden && window.APP_SITE?.desk(), null, { timeout: t }).then(() => true, () => false);
const E = async (p, fn, arg) => { await p.waitForFunction(() => typeof window.__k === 'function', null, { timeout: 15000 }); return Promise.race([p.evaluate(([src, a]) => window.__k(`(${src})(${a})`), [fn.toString(), JSON.stringify(arg ?? null)]),
  new Promise((_, no) => setTimeout(() => no(new Error('la página no responde: ' + fn.toString().slice(0, 90))), 20000))]); };
const untilE = async (p, fn, arg, t = 8000) => { const end = Date.now() + t; for (;;){ const v = await E(p, fn, arg); if (v) return v; if (Date.now() > end) return v; await p.waitForTimeout(120); } };
const mid = async (p, sel) => { const r = await (await p.$(sel)).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
const nodeSel = (p, t) => E(p, t => { const n = flDoc(FL.bid).nodes.find(n => n.text === t); return n ? `.fl-n[data-id="${n.id}"]` : null; }, t);
const drag = async (p, a, b, steps = 10) => { await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move(a[0] + 9, a[1] + 5, { steps: 2 }); await p.mouse.move(...b, { steps }); await p.mouse.up(); await p.waitForTimeout(350); };

(async () => {
  setTimeout(() => { console.log(res.join('\n')); console.log('WATCHDOG: la prueba se trabó'); process.exit(2); }, 200000).unref();
  execSync('sh ' + __dirname + '/seed.sh');
  const b = await chromium.launch();
  const c = await open(b, 'carlos@test.com', 'Carlos');
  ok('Carlos entra', await onDesk(c)); await c.waitForTimeout(3000);
  const D = new URL(c.url()).searchParams.get('d');

  /* ---- la plantilla ---- */
  await E(c, () => newNote()); await c.waitForTimeout(900); await E(c, () => closeOverlay());
  const tpl = await c.$$eval('.tpl b', a => a.map(x => x.textContent));
  ok('sale "Diagrama de flujo" en las plantillas, junto al canvas', tpl.indexOf('Diagrama de flujo') === tpl.indexOf('Canvas') + 1, tpl.join(', '));
  await c.locator('.tpl:has-text("Diagrama de flujo")').scrollIntoViewIfNeeded(); await c.screenshot({ path: out('flujo-plantillas.png') });
  await c.click('.tpl:has-text("Diagrama de flujo")'); await c.waitForSelector('.fl-ex', { timeout: 8000 }).catch(() => 0);
  const e0 = await E(c, () => ({ type: curBlock()?.type, exs: [...document.querySelectorAll('.fl-ex>b')].map(x => x.textContent), tabs: [...document.querySelectorAll('.fl-tabs button')].map(x => x.textContent), rows: document.querySelectorAll('.fl-row').length }));
  ok('vacío ofrece los dos ejemplos y la lista de figuras', e0.type === 'flow' && e0.exs.length === 2 && e0.tabs.join('|') === 'Pasos|Sistema|Flechas y más' && e0.rows === 9, JSON.stringify(e0));
  await c.screenshot({ path: out('flujo-vacio.png') });

  /* ---- cada figura dice para qué es ---- */
  const info = await E(c, () => Object.entries({ ...FL_KINDS, ...FL_EDGES }).filter(([, K]) => !(K.n && K.d && K.ej && K.tip)).map(([k]) => k));
  ok('todas las figuras y flechas traen para qué son, ejemplo y consejo', info.length === 0, info.join());
  await c.click('.fl-row[data-k="dec"] .fl-q');
  const more = await c.$eval('.fl-row[data-k="dec"]', r => r.textContent);
  ok('al abrir Decisión sale su ejemplo y su consejo', /Ejemplo: ¿Hay internet\?/.test(more) && /Consejo:/.test(more), more);
  await c.click('.fl-row[data-k="dec"] .fl-q');
  ok('y se cierra', !(await c.$('.fl-row[data-k="dec"] .fl-more')));

  /* ---- armar un diagrama a mano ---- */
  await c.click('.fl-row[data-k="start"] .fl-add'); await c.waitForSelector('.fl-ta'); await c.waitForTimeout(80); await c.keyboard.type('Abrir el juego'); await c.keyboard.press('Enter'); await c.waitForTimeout(300);
  ok('tocar una figura la agrega y se escribe de una vez', !!(await nodeSel(c, 'Abrir el juego')));
  await c.click('.fl-h[data-s="b"]'); await c.waitForSelector('.fl-pick'); const pk = await c.$$eval('.fl-pick button', a => a.length);
  await c.click('.fl-pick button:has-text("Decisión")'); await c.waitForSelector('.fl-ta'); await c.waitForTimeout(80); await c.keyboard.type('¿Ya tiene cuenta?'); await c.keyboard.press('Enter'); await c.waitForTimeout(400);
  let st = await E(c, () => { const D = flDoc(FL.bid); return { n: D.nodes.map(n => n.k), e: D.edges.map(e => [D.nodes.find(n => n.id === e.a).k, D.nodes.find(n => n.id === e.b).k, e.k, e.text]) }; });
  ok('el + de abajo agrega la siguiente ya unida', pk === 18 && st.n.length === 2 && JSON.stringify(st.e) === '[["start","dec","flow",""]]', JSON.stringify(st));
  /* arrastrar desde la lista */
  const row = await mid(c, '.fl-row[data-k="proc"] .fl-ic'), stg = await (await c.$('.fl-stage')).boundingBox();
  await drag(c, row, [stg.x + stg.width - 170, stg.y + stg.height * .62]); await c.waitForSelector('.fl-ta'); await c.waitForTimeout(80); await c.keyboard.type('Crear cuenta'); await c.keyboard.press('Enter'); await c.waitForTimeout(300);
  st = await E(c, () => { const n = flDoc(FL.bid).nodes.find(n => n.text === 'Crear cuenta'); if (!n) return null; const r = FL.stage.getBoundingClientRect(); return { x: r.left + FL.view.x + (n.x + n.w / 2) * FL.view.z, y: r.top + FL.view.y + (n.y + n.h / 2) * FL.view.z, total: flDoc(FL.bid).nodes.length }; });
  ok('arrastrar de la lista la deja donde se suelta (una sola)', st && st.total === 3 && Math.abs(st.x - (stg.x + stg.width - 170)) < 14 && Math.abs(st.y - (stg.y + stg.height * .62)) < 14, JSON.stringify(st));
  /* unir arrastrando */
  const dec = await nodeSel(c, '¿Ya tiene cuenta?'), crear = await nodeSel(c, 'Crear cuenta');
  await c.mouse.click(...await mid(c, dec)); await c.waitForSelector('.fl-h[data-s="r"]');
  ok('al seleccionar una figura se abre su explicación en la lista', await c.$eval('.fl-row.on', r => r.dataset.k === 'dec' && /Ejemplo/.test(r.textContent)));
  await drag(c, await mid(c, '.fl-h[data-s="r"]'), await mid(c, crear));
  await c.mouse.click(...await mid(c, dec)); await c.waitForSelector('.fl-h[data-s="b"]');
  const h2 = await mid(c, '.fl-h[data-s="b"]'); await drag(c, h2, [h2[0], h2[1] + 120]); await c.waitForSelector('.fl-pick'); await c.click('.fl-pick button:has-text("Subproceso")'); await c.waitForSelector('.fl-ta'); await c.waitForTimeout(80); await c.keyboard.type('Iniciar sesión'); await c.keyboard.press('Enter'); await c.waitForTimeout(500);
  st = await E(c, () => { const D = flDoc(FL.bid), T = id => D.nodes.find(n => n.id === id).text; return D.edges.map(e => `${T(e.a)}>${T(e.b)}:${e.text}`); });
  ok('las flechas de una decisión dicen Sí y No solas', st.includes('¿Ya tiene cuenta?>Crear cuenta:Sí') && st.includes('¿Ya tiene cuenta?>Iniciar sesión:No'), st.join(' | '));
  /* cambiar el texto de una flecha con doble clic */
  await E(c, () => { FL.sel.clear(); flPaint(); }); const lb = await mid(c, '.fl-lb:has-text("Sí")'); await c.mouse.dblclick(...lb); await c.waitForSelector('.fl-lb input'); await c.waitForTimeout(80); await c.keyboard.type('Todavía no'); await c.keyboard.press('Enter'); await c.waitForTimeout(300);
  ok('doble clic en la flecha cambia su texto', !!(await c.$('.fl-lb:has-text("Todavía no")')));
  /* flecha con la herramienta y tipo de flecha */
  await E(c, () => { FL.sel.clear(); flPaint(); }); await c.click('.fl-tabs button:has-text("Flechas")'); await c.click('.fl-row[data-k="async"] .fl-add');
  ok('la flecha elegida dice qué tocar', /toca la figura de donde sale/.test(await c.$eval('.fl-hint', x => x.textContent)));
  await c.mouse.click(...await mid(c, crear)); await c.waitForTimeout(120); await c.mouse.click(...await mid(c, await nodeSel(c, 'Iniciar sesión'))); await c.waitForTimeout(400);
  st = await E(c, () => ({ async: flDoc(FL.bid).edges.filter(e => e.k === 'async').length, dash: getComputedStyle(document.querySelector('.fl-e.async')).strokeDasharray, on: document.querySelector('.fl-row.on')?.dataset.k }));
  ok('une las dos con flecha punteada', st.async === 1 && st.dash !== 'none' && st.on === 'async', JSON.stringify(st));
  await c.screenshot({ path: out('flujo-a-mano.png') });
  /* mover: las flechas siguen, se alinea con la de arriba */
  const ini = await nodeSel(c, 'Iniciar sesión'), before = await E(c, () => { const n = flDoc(FL.bid).nodes.find(n => n.text === 'Iniciar sesión'); return { x: n.x, y: n.y, w: n.w }; });
  const m0 = await mid(c, ini); await drag(c, m0, [m0[0] - 90, m0[1] + 20]);
  const after = await untilE(c, b => { const n = flDoc(FL.bid).nodes.find(n => n.text === 'Iniciar sesión'); return n.x !== b.x ? n : null; }, before);
  ok('arrastrar una figura la mueve', !!after && Math.abs(after.x - before.x) > 40, JSON.stringify([before, after && { x: after.x, y: after.y }]));
  const cen = await E(c, () => { const D = flDoc(FL.bid), a = D.nodes.find(n => n.k === 'dec'), n = D.nodes.find(n => n.text === 'Iniciar sesión'); const r = FL.stage.getBoundingClientRect(); return { x: r.left + FL.view.x + (a.x + a.w / 2) * FL.view.z, cx: a.x + a.w / 2 }; });
  const m1 = await mid(c, ini); await drag(c, m1, [cen.x + 4, m1[1]]);
  ok('al moverla se alinea con el centro de otra', await untilE(c, cx => { const n = flDoc(FL.bid).nodes.find(n => n.text === 'Iniciar sesión'); return Math.abs(n.x + n.w / 2 - cx) < .6; }, cen.cx));
  /* cambiar figura, color, texto largo, duplicar, borrar */
  await c.mouse.click(...await mid(c, ini)); await c.click('.cv-selt button:has-text("Cambiar figura")'); await c.click('.fl-pick button:has-text("Paso manual")'); await c.waitForTimeout(300);
  ok('cambiar figura conserva el texto y las flechas', await E(c, () => { const D = flDoc(FL.bid), n = D.nodes.find(n => n.text === 'Iniciar sesión'); return n?.k === 'man' && D.edges.some(e => e.b === n.id); }));
  await c.click('.cv-selt .cv-col[aria-label="Rosa"]'); await c.waitForTimeout(200);
  await c.keyboard.press('Escape'); await c.mouse.dblclick(...await mid(c, crear)); await c.waitForSelector('.fl-ta'); await c.waitForTimeout(80); await c.keyboard.type('Crear la cuenta con correo y contraseña, y mandar un correo para confirmar que sí es la persona correcta antes de dejarla entrar'); await c.keyboard.press('Enter'); await c.waitForTimeout(400);
  st = await E(c, () => { const n = flDoc(FL.bid).nodes.find(n => /^Crear la cuenta/.test(n.text)), t = FL.nodes.get(n.id).el.querySelector('.fl-tx'); return { h: n.h, sh: t.scrollHeight, ch: t.clientHeight }; });
  ok('con un texto largo la figura crece para que quepa', st.h > 72 && st.sh <= st.ch + 1, JSON.stringify(st));
  await c.keyboard.press('Control+d'); await c.waitForTimeout(300); const n5 = await E(c, () => flCount(FL.bid)); await c.keyboard.press('Delete'); await c.waitForTimeout(300); const n4 = await E(c, () => flCount(FL.bid));
  ok('Ctrl+D duplica y Supr borra', n5 === 5 && n4 === 4, n5 + ' ' + n4);
  await c.waitForTimeout(900);
  const bid = await E(c, () => FL.bid), raw = await adminGet(`desks/${D}/flows/${bid}`), rn = raw.fields?.nodes?.mapValue?.fields || {};
  ok('queda guardado en la base', Object.values(rn).filter(v => v.mapValue).length === 4 && Object.keys(raw.fields?.edges?.mapValue?.fields || {}).length >= 4, Object.keys(rn).length + ' figuras');

  /* ---- los ejemplos ---- */
  for (const [k, name, sel] of [['flow', 'Pasos de un proceso', 'pasos'], ['sys', 'Partes de un sistema', 'sistema']]){
    await E(c, () => { closeOverlay(); openTemplates(document.querySelector('#tabs .tab.add')); }); await c.click('.pop .tpl:has-text("Diagrama de flujo")'); await c.waitForSelector('.fl-ex'); await c.waitForTimeout(500);
    await c.click(`.fl-ex:has-text("${name}")`); await c.waitForTimeout(1000);
    const q = await E(c, k => { const D = flDoc(FL.bid), R = flRoutes(FL.bid, D), hits = []; for (const e of D.edges){ const r = R.get(e.id); for (const n of D.nodes) if (n.k !== 'zone' && n.id !== e.a && n.id !== e.b) for (let i = 1; i < r.pts.length; i++) if (flHit(r.pts[i - 1], r.pts[i], n, 2)) hits.push(e.text + '×' + n.text); }
      const kinks = D.edges.filter(e => { const A = D.nodes.find(n => n.id === e.a), B = D.nodes.find(n => n.id === e.b), P = R.get(e.id).pts; return P.length > 2 && ((Math.abs(A.x + A.w / 2 - B.x - B.w / 2) < 6) || (Math.abs(A.y + A.h / 2 - B.y - B.h / 2) < 6)); }).map(e => D.nodes.find(n => n.id === e.a).text + '>' + D.nodes.find(n => n.id === e.b).text), clip = [...document.querySelectorAll('.fl-tx')].filter(t => t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1).map(t => t.textContent); return { ex: FL_EX[k].n.length, n: D.nodes.length, e: D.edges.length, hits, clip, kinks }; }, k);
    ok(`ejemplo "${name}": completo, sin flechas encima de figuras ni textos cortados`, q.n === q.ex && !q.hits.length && !q.clip.length && !q.kinks.length, JSON.stringify(q));
    await c.screenshot({ path: out(`flujo-${sel}.png`) });
    if (sel === 'sistema') for (const t of ['oscuro']){ await c.evaluate(t => { document.body.dataset.t0 = document.body.className; document.body.className = document.body.className.replace(/tone-\w+/g, '') + ' tone-' + t; }, t); await c.waitForTimeout(250); await c.screenshot({ path: out(`flujo-${t}.png`) }); await c.evaluate(() => { document.body.className = document.body.dataset.t0; }); }
  }
  /* la zona se lleva lo que tiene adentro */
  const z0 = await E(c, () => { const D = flDoc(FL.bid), z = D.nodes.find(n => n.text === 'Servidor'), i = D.nodes.find(n => n.text === 'Partidas'), o = D.nodes.find(n => n.text === 'El juego'), r = FL.stage.getBoundingClientRect(), v = FL.view; return { p: [r.left + v.x + (z.x + 60) * v.z, r.top + v.y + (z.y + 14) * v.z], z: z.x, i: i.x, o: o.x }; });
  await drag(c, z0.p, [z0.p[0] + 40, z0.p[1] + 24]); await c.waitForTimeout(300);
  const z1 = await E(c, () => { const D = flDoc(FL.bid), x = t => D.nodes.find(n => n.text === t).x; return { z: x('Servidor'), i: x('Partidas'), o: x('El juego') }; });
  ok('mover una zona mueve lo que tiene adentro y nada más', z1.z !== z0.z && Math.abs((z1.z - z0.z) - (z1.i - z0.i)) < .01 && z1.o === z0.o, JSON.stringify([z0, z1]));

  /* ---- escritorio: miniatura ---- */
  await E(c, () => minimizeApp()); await c.waitForTimeout(900);
  ok('la nota minimizada muestra el diagrama', !!(await c.$('.w-cv .fl-th')));
  await c.screenshot({ path: out('flujo-nota.png') });

  /* ---- quien solo ve: qué significa cada figura usada ---- */
  await E(c, () => window.APP_SITE.setLink("view")).catch(() => 0); await c.waitForTimeout(500);
  const nid = await E(c, () => S.blocks.find(b => b.type === 'flow').noteId);
  const v = await open(b, null, null, SITE + '?emu=1&d=' + D);
  ok('una visita entra con el link de ver', await onDesk(v)); await v.waitForTimeout(2500);
  await E(v, a => { openApp(a.nid); }, { nid }).catch(() => 0); await v.waitForTimeout(900);
  await E(v, () => { const b = blocksOf(S.noteId).filter(x => x.type === 'flow').pop(); selectBlock(b.id); }); await v.waitForTimeout(1200);
  const ro = await E(v, () => ({ ro: FL.stage.classList.contains('ro'), h: document.querySelector('.fl-side h2')?.textContent, rows: [...document.querySelectorAll('.fl-row')].map(r => r.dataset.k), btn: document.querySelectorAll('button.fl-add').length, more: document.querySelectorAll('.fl-more').length, n: flCount(FL.bid) }));
  ok('la visita ve el diagrama con la lista de lo que significa cada figura usada', ro.ro && ro.n === 13 && /Qué significa/.test(ro.h) && ro.rows.includes('db') && !ro.rows.includes('dec') && ro.btn === 0 && ro.more === 0, JSON.stringify(ro));
  const vm = await E(v, () => { const n = flDoc(FL.bid).nodes.find(n => n.text === 'API'), r = FL.nodes.get(n.id).el.getBoundingClientRect(); return { p: [r.left + r.width / 2, r.top + r.height / 2], x: n.x }; });
  await v.mouse.click(...vm.p); await v.waitForTimeout(200);
  ok('al tocar una figura le resalta su significado, sin barra para cambiarla', await E(v, () => document.querySelector('.fl-row.on')?.dataset.k === 'api' && /Ejemplo/.test(document.querySelector('.fl-row.on').textContent) && document.querySelector('.fl-stage .cv-selt').hidden && !document.querySelector('.fl-h')));
  await v.screenshot({ path: out('flujo-visita.png') });

  /* ---- ojito: el diagrama se oculta con su nota ---- */
  const hid = await E(c, async nid => { await window.APP_SITE.setNoteHidden(nid, true); return true; }, nid).catch(e => 'ERR ' + e.message); await c.waitForTimeout(1200);
  const hf = await adminGet(`desks/${D}/h_flows`), pf = await adminGet(`desks/${D}/flows`);
  ok('con el ojito el diagrama se guarda oculto y deja de estar a la vista', hid === true && (hf.documents || []).length >= 3 && !(pf.documents || []).length, JSON.stringify([hid, (hf.documents || []).length, (pf.documents || []).length]));
  await E(c, async nid => { await window.APP_SITE.setNoteHidden(nid, false); }, nid).catch(() => 0); await c.waitForTimeout(1000);

  /* ---- borrar el bloque borra el diagrama ---- */
  await E(c, async bid => { const b = S.blocks.find(x => x.id === bid); await deleteBlockData(b); }, bid); await c.waitForTimeout(700);
  ok('borrar la pestaña borra su diagrama', !!(await adminGet(`desks/${D}/flows/${bid}`)).error);

  /* ---- celular ---- */
  const m = await open(b, 'carlos@test.com', 'Carlos', URL0, { viewport: { width: 390, height: 800 }, touch: true, dpr: 2 });
  await onDesk(m); await m.waitForTimeout(3000); await E(m, () => newNote()); await m.waitForTimeout(900); await E(m, () => closeOverlay());
  await m.locator('.tpl:has-text("Diagrama de flujo")').tap(); await m.waitForSelector('.fl-ex'); await m.waitForTimeout(500);
  await m.screenshot({ path: out('flujo-cel-vacio.png') });
  await m.tap('.fl-ex:has-text("Pasos")'); await m.waitForTimeout(900);
  await m.tap('.fl-show'); await m.waitForSelector('.fl-side .fl-row'); await m.waitForTimeout(200); await m.screenshot({ path: out('flujo-cel-lista.png') });
  const over = await m.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const k0 = await E(m, () => flCount(FL.bid)); await m.tap('.fl-row[data-k="proc"] .fl-add'); await m.waitForTimeout(500);
  const k1 = await E(m, () => ({ n: flCount(FL.bid), side: FL.sideOn, ed: !!FL.edit }));
  ok('en celular la lista se abre abajo, se toca una figura y se cierra', over <= 0 && k1.n === k0 + 1 && !k1.side && k1.ed, JSON.stringify([over, k0, k1]));
  await m.screenshot({ path: out('flujo-cel.png') });

  const errs = [c, v, m].flatMap(p => p.logs).filter(x => !/ERR_|Failed to load|net::|Content Security|fonts\.g/.test(x));
  ok('sin errores en consola', !errs.length, errs.slice(0, 4).join(' | '));
  await b.close(); if (!process.env.V) console.log(res.join('\n')); console.log(res.filter(x => x.startsWith('PASS')).length + '/' + res.length); process.exit(res.some(x => x.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { console.log(res.join('\n')); console.log('ERROR', e.message, (e.stack || '').split('\n').slice(1, 4).join('\n')); process.exit(3); });
