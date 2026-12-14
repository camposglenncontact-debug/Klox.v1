/* Tablero de tareas, marcos del canvas y guía de estilo, against the Firebase emulators and the fake Supabase (tests/serve.js). */
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const SITE = 'http://127.0.0.1:5173/', URL0 = SITE + '?emu=1', FS = 'http://127.0.0.1:8080/v1/projects/demo-klox/databases/(default)/documents';
const res = []; const ok = (name, cond, extra) => { const l = (cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : ''); res.push(l); if (process.env.V) console.log(l); };
const adminGet = async path => (await fetch(`${FS}/${path}`, { headers: { Authorization: 'Bearer owner' }, signal: AbortSignal.timeout(10000) })).json();
const out = n => __dirname + '/out/' + n;
async function open(b, email, name, url, opts = {}){
  const ctx = await b.newContext({ viewport: opts.viewport || { width: 1360, height: 860 }, colorScheme: opts.dark ? 'dark' : 'light' });
  const p = await ctx.newPage(); p.logs = []; (global.__pages = global.__pages || []).push(p);
  p.on('console', m => { if (m.type() === 'error') p.logs.push(m.text().slice(0, 200)); });
  p.on('pageerror', e => p.logs.push('PAGEERR ' + e.message));
  await p.goto(url || URL0);
  if (email){ await p.waitForSelector('#appGate button', { timeout: 15000 }); await p.evaluate(([e, n]) => window.__emuSignIn(e, n), [email, name]); }
  return p;
}
const onDesk = (p, t = 15000) => p.waitForFunction(() => document.querySelector('#appGate')?.hidden && window.APP_SITE?.desk(), null, { timeout: t }).then(() => true, () => false);
const E = async (p, fn, arg) => { await p.waitForFunction(() => typeof window.__k === 'function', null, { timeout: 15000 }); return Promise.race([p.evaluate(([src, a]) => window.__k(`(${src})(${a})`), [fn.toString(), JSON.stringify(arg ?? null)]),
  new Promise((_, no) => setTimeout(() => no(new Error('la página no responde: ' + fn.toString().slice(0, 90))), 20000))]); };
const until = (p, fn, arg, t = 8000) => p.waitForFunction(fn, arg, { timeout: t }).then(() => true, () => false);
async function pickTemplate(p, name){
  await E(p, () => { closeOverlay(); openTemplates(document.querySelector('#tabs .tab.add') || document.body); });
  await p.click(`.pop .tpl:has-text("${name}")`); await p.waitForTimeout(700);
}
async function dragTo(p, from, to){
  const a = await (await p.$(from)).boundingBox(), z = await (await p.$(to)).boundingBox();
  await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await p.mouse.down();
  await p.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 4, { steps: 3 });
  await p.mouse.move(z.x + z.width / 2, z.y + Math.min(z.height / 2, 90), { steps: 12 }); await p.mouse.up(); await p.waitForTimeout(600);
}

(async () => {
  setTimeout(() => { console.log(res.join('\n')); console.log('WATCHDOG: la prueba se trabó'); process.exit(2); }, 170000).unref();
  execSync('sh ' + __dirname + '/seed.sh');
  const b = await chromium.launch();
  const c = await open(b, 'carlos@test.com', 'Carlos');
  ok('Carlos entra', await onDesk(c)); await c.waitForTimeout(3000);
  const D = new URL(c.url()).searchParams.get('d');

  /* ---- tablero de tareas en una nota nueva: también crea su cronograma ---- */
  await E(c, () => newNote()); await c.waitForTimeout(900);
  await E(c, () => closeOverlay());
  const tplNames = await c.$$eval('.tpl b', a => a.map(x => x.textContent));
  ok('plantillas nuevas en la lista', tplNames.includes('Tablero de tareas') && tplNames.includes('Guía de estilo'), tplNames.join(', '));
  await c.click('.tpl:has-text("Tablero de tareas")'); await c.waitForTimeout(1200);
  const st0 = await E(c, () => ({ type: curBlock()?.type, tabs: [...document.querySelectorAll('#tabs .tab')].map(t => t.textContent).filter(Boolean), cols: [...document.querySelectorAll('.tk-col h2')].map(x => x.textContent), btn: !document.querySelector('#btnTask').hidden, src: document.querySelector('#tkSrcT').textContent }));
  ok('tablero de tareas con sus 4 columnas', st0.type === 'tasks' && st0.cols.join('|') === 'Por hacer|En curso|En revisión|Hecho', JSON.stringify(st0));
  ok('se creó un Cronograma en la misma nota', st0.tabs.includes('Cronograma') && st0.src === 'Cronograma', st0.tabs.join(', '));
  /* nueva tarea sin fecha */
  await c.click('#btnTask'); await c.waitForSelector('#e_title');
  const dlg = await E(c, () => ({ h: document.querySelector('.pop h2').textContent, start: document.querySelector('#e_start').value, stat: document.querySelector('#e_tstat')?.value }));
  ok('el diálogo dice "Nueva tarea", sin fecha y en Por hacer', dlg.h === 'Nueva tarea' && dlg.start === '' && dlg.stat === 'todo', JSON.stringify(dlg));
  await c.fill('#e_title', 'Animar la intro'); await c.click('.pop .btn.blue'); await c.waitForTimeout(1200);
  await c.click('#btnTask'); await c.waitForSelector('#e_title'); await c.fill('#e_title', 'Sonido del menú');
  await c.fill('#e_start', '2026-12-20'); await c.fill('#e_end', '2026-12-22'); await c.click('.pop .btn.blue'); await c.waitForTimeout(1200);
  const cards = await c.$$eval('.tk-card', a => a.map(x => ({ id: x.querySelector('.c-id').textContent, t: x.querySelector('.c-title').textContent, col: x.closest('.col').dataset.col, when: x.querySelector('.tk-date').textContent })));
  ok('las tareas tienen ID TAREA-###', cards.length === 2 && cards.every(x => /^TAREA-\d{3}$/.test(x.id)) && new Set(cards.map(x => x.id)).size === 2, JSON.stringify(cards));
  ok('la tarea sin fecha dice "Sin fecha"', cards.some(x => x.t === 'Animar la intro' && x.when === 'Sin fecha'));
  await c.screenshot({ path: out('tareas-tablero.png') });
  /* arrastrar a Hecho la marca como hecha */
  await dragTo(c, '.tk-card:has-text("Animar la intro")', '.tk-col[data-col="done"]');
  const ev = await E(c, () => { const e = S.events.find(x => x.title === 'Animar la intro'); return { tstat: e.tstat, done: !!e.doneAt, col: [...document.querySelectorAll('.tk-card')].find(x => /Animar la intro/.test(x.textContent))?.closest('.col')?.dataset.col }; });
  ok('arrastrar a "Hecho" la marca como hecha', ev.done && ev.col === 'done', JSON.stringify(ev));
  await c.waitForTimeout(800);
  const evs = await adminGet(`desks/${D}/events`);
  const intro = (evs.documents || []).find(d => d.fields?.title?.stringValue === 'Animar la intro');
  ok('queda guardado en la base (estado, hecho, número)', intro && intro.fields.tstat?.stringValue === 'done' && !!intro.fields.doneAt && !!intro.fields.num, JSON.stringify(intro?.fields || {}).slice(0, 160));
  /* columnas: agregar una */
  await c.click('.tk-addcol'); await c.fill('#ask_in', 'Bloqueado'); await c.keyboard.press('Enter'); await c.waitForTimeout(800);
  const cols2 = await c.$$eval('.tk-col h2', a => a.map(x => x.textContent));
  ok('columna nueva antes de "Hecho"', cols2.join('|') === 'Por hacer|En curso|En revisión|Bloqueado|Hecho', cols2.join('|'));
  /* el cronograma muestra las tareas sin fecha */
  await E(c, () => { const b = blocksOf(S.noteId).find(x => x.type === 'calendar'); selectBlock(b.id); setCal({ view: 'timeline' }); }); await c.waitForTimeout(800);
  const nd = await E(c, () => ({ cap: document.querySelector('.tl-ndl')?.textContent, rows: [...document.querySelectorAll('.tl-row.nd .t')].map(x => x.textContent), bars: document.querySelectorAll('.tl-bar').length }));
  ok('el cronograma lista "Sin fecha" y la barra de la otra', /Sin fecha/.test(nd.cap || '') && nd.rows.includes('Animar la intro') && nd.bars >= 1, JSON.stringify(nd));
  await c.screenshot({ path: out('tareas-cronograma.png') });
  /* mis pendientes: una tarea sin fecha asignada a mí */
  await E(c, async () => { const e = S.events.find(x => x.title === 'Sonido del menú'); await S.db.collection('events').doc(e.id).update({ who: S.me.id, start: null, end: null }); }); await c.waitForTimeout(800);
  const pend = await E(c, () => { const it = myTasks(S.me.id).find(x => x.title === 'Sonido del menú'); return it ? { b: bucketOf(it), m: taskMeta(it) } : null; });
  ok('en Mis pendientes sale como "Sin fecha" con su ID', pend && pend.b === 'nodate' && /^TAREA-\d{3} · Sin fecha/.test(pend.m), JSON.stringify(pend));

  /* ---- Lista y Red del tablero de tareas ---- */
  await E(c, () => { selectBlock(blocksOf(S.noteId).find(x => x.type === 'tasks').id); return true; }); await c.waitForTimeout(500);
  ok('el tablero de tareas tiene Tablero / Lista / Red', await c.$eval('#tkViews', e => !e.hidden && getComputedStyle(e).display !== 'none'));
  await c.click('#tkvList'); await c.waitForSelector('.tk-table tbody tr');
  const rows = await c.$$eval('.tk-table tbody tr', a => a.map(r => [...r.cells].map(td => td.textContent.trim())));
  ok('Lista: una fila por tarea con ID, estado y fechas', rows.length === 2 && rows.every(r => /^TAREA-\d{3}$/.test(r[0])) && rows.some(r => /Sonido del menú/.test(r[1]) && /Sin fecha/.test(r[3])), JSON.stringify(rows));
  await c.selectOption('.tk-table tr:has-text("Sonido del menú") .tk-stsel', 'doing'); await c.waitForTimeout(900);
  const st2 = await E(c, () => S.events.find(x => x.title === 'Sonido del menú').tstat);
  ok('Lista: cambiar el estado ahí mismo la mueve de columna', st2 === 'doing', st2);
  await c.screenshot({ path: out('tareas-lista.png') });
  await c.click('.tk-table tr:has-text("Sonido del menú") td.tdesc'); await c.waitForSelector('#e_title');
  ok('Lista: tocar la fila abre la tarea', await c.$eval('#e_title', e => e.value) === 'Sonido del menú');
  await E(c, () => closeOverlay()); await c.waitForTimeout(400);
  await c.click('#tkvGraph'); await c.waitForSelector('.graph-wrap .gn-task'); await c.waitForTimeout(1800);
  const gr = await E(c, () => ({ tasks: document.querySelectorAll('.gn-task').length, cols: [...document.querySelectorAll('.gn-col .gh')].map(x => x.textContent), people: document.querySelectorAll('.gn-person').length, title: document.querySelector('.gpanel h3')?.textContent }));
  ok('Red: tareas con su columna y su encargado', gr.tasks === 2 && gr.cols.includes('Hecho') && gr.cols.includes('En curso') && gr.people === 1 && gr.title === 'Red de tareas', JSON.stringify(gr));
  const tids = await E(c, () => ({ a: S.events.find(x => x.title === 'Sonido del menú').id, b: S.events.find(x => x.title === 'Animar la intro').id }));
  await E(c, x => { nodeClick(G.nodes.get('e:' + x.a)); return true; }, tids); await c.waitForTimeout(300);
  await c.click('.gpanel button:has-text("Unir con otra tarea")');
  ok('Red: pide tocar la otra tarea', /Toca la tarea que quieres unir/.test(await c.textContent('.ghint')));
  await E(c, x => { nodeClick(G.nodes.get('e:' + x.b)); return true; }, tids); await c.waitForTimeout(1200);
  const ln = await E(c, x => ({ rel: !!S.events.find(e => e.id === x.a).rel?.[x.b], edges: G.edges.filter(e => e.kind === 'link').length, hilos: document.querySelector('.gpanel')?.textContent.includes('Hilos (1)') }), tids);
  const dbRel = (await adminGet(`desks/${D}/events/${tids.a}`)).fields?.rel?.mapValue?.fields?.[tids.b];
  ok('Red: unir dos tareas con un hilo y se guarda', ln.rel && ln.edges === 1 && !!dbRel, JSON.stringify(ln));
  await c.screenshot({ path: out('tareas-red.png') });
  await c.click('.gpanel .glist .rm'); await c.waitForTimeout(1000);
  const ln2 = await E(c, x => ({ rel: !!S.events.find(e => e.id === x.a).rel?.[x.b], edges: G.edges.filter(e => e.kind === 'link').length }), tids);
  const dbRel2 = (await adminGet(`desks/${D}/events/${tids.a}`)).fields?.rel?.mapValue?.fields?.[tids.b];
  ok('Red: romper el hilo', !ln2.rel && ln2.edges === 0 && !dbRel2, JSON.stringify(ln2));
  /* la red de bugs sigue igual después */
  const bugNet = await E(c, async () => { const tn = S.noteId; openApp(LEGACY_NOTE); await new Promise(r => setTimeout(r, 400)); selectBlock(LEGACY_BLOCK); setView('graph'); await new Promise(r => setTimeout(r, 600));
    const o = { title: document.querySelector('.gpanel h3')?.textContent, tasks: document.querySelectorAll('.gn-task').length }; setView('board'); openApp(tn); return o; });
  ok('la Red de bugs sigue funcionando', bugNet.title === 'Red de bugs' && bugNet.tasks === 0, JSON.stringify(bugNet));
  await c.waitForTimeout(500);
  await E(c, () => { selectBlock(blocksOf(S.noteId).find(x => x.type === 'tasks').id); return true; }); await c.waitForTimeout(300);
  await c.click('#tkvBoard'); await c.waitForSelector('.tk-card');

  /* ---- marcos en el canvas ---- */
  await pickTemplate(c, 'Canvas'); await c.waitForSelector('.cv');
  await E(c, () => { cvAdd('note', { x: 0, y: 0 }, { text: 'Captura 1' }); cvAdd('note', { x: 260, y: 40 }, { text: 'Captura 2' }); }); await c.waitForTimeout(500);
  await E(c, () => { CV.sel = new Set(cvItems(CV.bid).filter(i => i.t === 'note').map(i => i.id)); cvPaint(); }); await c.waitForTimeout(300);
  const wrapBtn = await c.$('.cv-selt button:has-text("Poner en un marco")');
  ok('"Poner en un marco" en la barra de lo seleccionado', !!wrapBtn);
  await wrapBtn.click(); await c.waitForSelector('#fr_q');
  await c.fill('#fr_q', 'intro'); await c.waitForTimeout(200);
  const hits = await c.$$eval('.fr-list .gitem', a => a.map(x => x.textContent));
  ok('el buscador del marco encuentra la tarea por título', hits.length === 1 && /TAREA-\d{3}Animar la intro/.test(hits[0]), JSON.stringify(hits));
  await c.click('.fr-list .gitem'); await c.waitForTimeout(800);
  const fr = await E(c, () => { const f = cvItems(CV.bid).find(i => i.t === 'frame'); const inside = frInside(f, cvItems(CV.bid)).length;
    return { ref: f.ref, inside, lab: document.querySelector('.cv-it.frame .cv-fr-lab')?.textContent, z: [...document.querySelectorAll('.cv-it')].sort((p, q) => p.style.zIndex - q.style.zIndex).map(e => e.classList.contains('frame')) }; });
  ok('el marco lleva el ID y título de la tarea', fr.ref?.k === 'e' && /^TAREA-\d{3}Animar la intro$/.test(fr.lab || ''), JSON.stringify(fr));
  ok('el marco agrupa las dos capturas y queda detrás', fr.inside === 2 && fr.z[0] === true, JSON.stringify(fr.z));
  await E(c, () => cvFit()); await c.waitForTimeout(400);
  await c.screenshot({ path: out('marco-canvas.png') });
  /* mover el marco mueve lo de adentro */
  const before = await E(c, () => cvItems(CV.bid).filter(i => i.t === 'note').map(i => i.x));
  const lab = await (await c.$('.cv-fr-lab')).boundingBox();
  await c.mouse.move(lab.x + 30, lab.y + lab.height / 2); await c.mouse.down(); await c.mouse.move(lab.x + 60, lab.y + 40, { steps: 6 }); await c.mouse.move(lab.x + 130, lab.y + 60, { steps: 6 }); await c.mouse.up(); await c.waitForTimeout(600);
  const after = await E(c, () => cvItems(CV.bid).filter(i => i.t === 'note').map(i => i.x));
  ok('mover el marco mueve lo de adentro', after.every((x, i) => x > before[i] + 20), before + ' → ' + after);
  /* desde la tarea se ve su marco */
  const back = await E(c, async () => { const e = S.events.find(x => x.title === 'Animar la intro'); const cal = findBlock(e.blockId); openEvent(e, cal, null, null, { task: true });
    await new Promise(r => setTimeout(r, 300)); return { sec: !!document.querySelector('.pop .block-sec .lbl') && [...document.querySelectorAll('.pop .lbl')].some(x => /canvas/.test(x.textContent)), id: document.querySelector('.pop .ev-id')?.textContent, stat: document.querySelector('#e_tstat')?.value }; });
  ok('la tarea muestra su marco del canvas, su ID y su estado', back.sec && /^TAREA-/.test(back.id || '') && back.stat === 'done', JSON.stringify(back));
  await c.screenshot({ path: out('tarea-con-marco.png') });
  await c.click('.pop .gitem:has-text("Canvas")'); await c.waitForTimeout(900);
  ok('desde la tarea se abre el canvas en su marco', await E(c, () => curBlock()?.type === 'canvas' && [...CV.sel].some(id => cvItems(CV.bid).find(i => i.id === id)?.t === 'frame')));

  /* ---- marco vinculado a un bug del kanban ---- */
  const bugRes = await E(c, async () => { const kb = S.blocks.find(b => b.type === 'kanban'); if (!kb) return 'sin kanban';
    await S.db.collection('tickets').add({ title: 'Se cae al saltar', status: 'nuevo', priority: 4, num: 12, blockId: kb.id, order: 0, createdAt: Date.now(), updatedAt: Date.now() }); return 'ok'; });
  await c.waitForTimeout(600);
  if (bugRes === 'ok'){
    await E(c, () => { const id = cvAdd('frame', { x: 900, y: 0 }, { z: 0 }); CV.sel = new Set([id]); cvPaint(); frLinkDialog(id, null); }); await c.waitForSelector('#fr_q');
    await c.fill('#fr_q', 'BUG-012'); await c.waitForTimeout(200); await c.click('.fr-list .gitem'); await c.waitForTimeout(600);
    const labs = await c.$$eval('.cv-fr-lab', a => a.map(x => x.textContent));
    ok('marco con el ID y título de un bug', labs.some(t => t === 'BUG-012Se cae al saltar'), JSON.stringify(labs));
    const badge = await E(c, async () => { const kb = S.blocks.find(b => b.type === 'kanban'); const n = notesList().find(x => x.id === kb.noteId); openApp(n.id); await new Promise(r => setTimeout(r, 400)); selectBlock(kb.id); await new Promise(r => setTimeout(r, 500));
      const card = [...document.querySelectorAll('.card')].find(x => /Se cae al saltar/.test(x.textContent)); return card?.querySelector('.c-fr')?.textContent || null; });
    ok('la tarjeta del bug muestra que está en un marco', badge === '1', String(badge));
  } else ok('marco con un bug', false, bugRes);

  /* ---- guía de estilo ---- */
  await E(c, () => { const n = notesList().find(x => blocksOf(x.id).some(b => b.type === 'tasks')); openApp(n.id); }); await c.waitForTimeout(600);
  await pickTemplate(c, 'Guía de estilo'); await c.waitForSelector('.sg-scale', { timeout: 8000 }).catch(() => {});
  const sg = await E(c, () => ({ scales: [...document.querySelectorAll('.sg-scale')].map(s => [...s.querySelectorAll('.sg-end')].map(x => x.textContent).join(' ↔ ')), zone: !!document.querySelector('.sg-zone') }));
  ok('la guía trae 3 escalas de inicio con su zona objetivo', sg.scales.length === 3 && sg.zone, JSON.stringify(sg));
  /* poner referencias (como si se subieran) */
  const IMG = await E(c, async () => { const mk = async (col, txt) => { const cv = document.createElement('canvas'); cv.width = 320; cv.height = 240; const g = cv.getContext('2d');
      g.fillStyle = col; g.fillRect(0, 0, 320, 240); g.fillStyle = 'rgba(255,255,255,.85)'; g.font = 'bold 54px sans-serif'; g.fillText(txt, 40, 140);
      const bl = await new Promise(r => cv.toBlob(r, 'image/png')); return (await uploadImage(new File([bl], txt + '.png', { type: 'image/png' })))?.id; };
    return [await mk('#c96f53', 'A'), await mk('#3d5a80', 'B'), await mk('#81b29a', 'C'), await mk('#e0b860', 'D'), await mk('#6d597a', 'E')]; });
  ok('se suben las imágenes de referencia', IMG.every(Boolean), JSON.stringify(IMG));
  await E(c, IMG => { const b = curBlock(), s = styDoc(b.id).scales[0]; const ref = (i) => ({ src: IMG[i], by: S.me.id, at: Date.now() });
    STY.write(b.id, { scales: { [s.id]: { refs: { r1: { ...ref(0), x: .2, label: 'Muy realista' }, r2: { ...ref(1), x: .55, label: 'La que queremos' }, r3: { ...ref(2), x: .58 } } } } }); }, IMG);
  await c.waitForTimeout(700);
  const marks = await c.$$eval('.sg-scale:first-of-type .sg-ref', a => a.map(x => x.className));
  ok('las referencias marcan si caen dentro de la zona objetivo', marks.length === 3 && marks.filter(x => / in/.test(x)).length === 2 && marks.filter(x => / out/.test(x)).length === 1, JSON.stringify(marks));
  /* mover la zona objetivo */
  const z = await (await c.$('.sg-scale:first-of-type .sg-zone')).boundingBox();
  await c.mouse.move(z.x + z.width / 2, z.y + z.height / 2); await c.mouse.down(); await c.mouse.move(z.x + z.width / 2 - 40, z.y + 10, { steps: 5 }); await c.mouse.move(z.x + z.width / 2 - 200, z.y + 10, { steps: 8 }); await c.mouse.up(); await c.waitForTimeout(700);
  const moved = await E(c, () => { const s = styDoc(curBlock().id).scales[0]; return { a: s.a, b: s.b }; });
  ok('la zona objetivo se mueve arrastrándola', moved.a < .4, JSON.stringify(moved));
  await c.screenshot({ path: out('guia-escalas.png') });
  await c.click('.sg-tabs button:has-text("Matriz")'); await c.waitForTimeout(400);
  await E(c, IMG => { const b = curBlock(); STY.write(b.id, { matrix: { refs: { m1: { src: IMG[3], x: .7, y: .3, label: 'Nuestro' }, m2: { src: IMG[4], x: .2, y: .8 } } } }); }, IMG); await c.waitForTimeout(900);
  const mx = await E(c, () => ({ labs: [...document.querySelectorAll('.sg-alab')].map(x => x.textContent), zone: !!document.querySelector('.sg-mzone'), refs: [...document.querySelectorAll('.sg-plot .sg-ref')].map(x => x.className) }));
  ok('matriz con 4 extremos, recuadro "Nuestro estilo" y referencias', mx.labs.length === 4 && mx.zone && mx.refs.some(x => / in/.test(x)) && mx.refs.some(x => / out/.test(x)), JSON.stringify(mx));
  await c.screenshot({ path: out('guia-matriz.png') });
  await c.click('.sg-tabs button:has-text("Límites")'); await c.waitForTimeout(300);
  await c.click('.sg-rcol.yes .add-row'); await c.fill('#sg_t', 'Siluetas claras y colores cálidos'); await c.click('.pop .btn.blue'); await c.waitForTimeout(300);
  await c.click('.sg-rcol.no .add-row'); await c.fill('#sg_t', 'Texturas hiperrealistas'); await c.click('.pop .btn.blue'); await c.waitForTimeout(700);
  await E(c, IMG => { STY.write(curBlock().id, { rails: { y2: { side: 'yes', src: IMG[1], text: 'Así se ve la intro', o: 1 }, n2: { side: 'no', src: IMG[0], text: '', o: 2 } } }); }, IMG); await c.waitForTimeout(900);
  const rails = await E(c, () => ({ yes: [...document.querySelectorAll('.sg-rcol.yes .sg-rcard')].map(x => x.textContent), no: [...document.querySelectorAll('.sg-rcol.no .sg-rcard')].map(x => x.textContent) }));
  ok('límites: "Sí queremos" y "No queremos" con nota', rails.yes.includes('Siluetas claras y colores cálidos') && rails.no.includes('Texturas hiperrealistas') && rails.yes.length === 2 && rails.no.length === 2, JSON.stringify(rails));
  await c.screenshot({ path: out('guia-limites.png') });
  await c.waitForTimeout(800);
  const sdoc = await adminGet(`desks/${D}/styles`);
  ok('la guía se guarda en la base del escritorio', (sdoc.documents || []).length === 1 && !!sdoc.documents[0].fields?.rails, (sdoc.documents || []).length + ' docs');

  /* ---- vista de quien solo mira: alguien con el link (solo ver, sin cuenta) ---- */
  const a = await open(b, null, null, `${URL0}&d=${D}`);
  ok('una visita entra con el link de ver', await onDesk(a, 20000)); await a.waitForTimeout(2500);
  const ro = await E(a, async () => { const n = notesList().find(x => blocksOf(x.id).some(b => b.type === 'tasks')); if (!n) return 'sin nota'; openApp(n.id); await new Promise(r => setTimeout(r, 600));
    selectBlock(blocksOf(n.id).find(b => b.type === 'tasks').id); await new Promise(r => setTimeout(r, 400));
    const t = { canWrite: S.canWrite, cards: document.querySelectorAll('.tk-card').length, add: !!document.querySelector('.tk-addcol'), btn: !document.querySelector('#btnTask').hidden };
    selectBlock(blocksOf(n.id).find(b => b.type === 'style').id); await new Promise(r => setTimeout(r, 400));
    return { ...t, sgro: !!document.querySelector('.sg.ro'), sgAdd: !!document.querySelector('.sg-add') }; });
  ok('la visita ve las tareas y la guía sin poder cambiarlas', ro.cards === 2 && ro.canWrite === false && !ro.add && !ro.btn && ro.sgro && !ro.sgAdd, JSON.stringify(ro));
  await a.screenshot({ path: out('guia-solo-ver.png') });

  for (const p of global.__pages) if (p.logs.length) ok('sin errores en consola (' + (p === c ? 'Carlos' : 'visita') + ')', false, p.logs.join(' | ').slice(0, 400));
  console.log(res.join('\n')); console.log(`${res.filter(x => x.startsWith('PASS')).length}/${res.length}`);
  await b.close(); process.exit(res.some(x => x.startsWith('FAIL')) ? 1 : 0);
})().catch(async e => { console.error(e); console.log(res.join('\n')); for (const p of global.__pages || []) console.log('URL', p.url(), 'LOGS', p.logs.join(' | ').slice(0, 600)); process.exit(1); });
