/* Subtareas: una tarea principal con pasos; la principal se completa sola. Against the Firebase emulators and the fake Supabase (tests/serve.js). */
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
async function dragTo(p, from, to){
  const a = await (await p.$(from)).boundingBox(), z = await (await p.$(to)).boundingBox();
  await p.mouse.move(a.x + a.width / 2, a.y + 14); await p.mouse.down();
  await p.mouse.move(a.x + a.width / 2 + 10, a.y + 18, { steps: 3 });
  await p.mouse.move(z.x + z.width / 2, z.y + Math.min(z.height / 2, 90), { steps: 12 }); await p.mouse.up(); await p.waitForTimeout(700);
}
const toastText = p => p.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | '));
const ev = (p, title) => E(p, t => { const e = S.events.find(x => x.title === t); return e ? { id: e.id, parent: e.parent || null, done: !!e.doneAt, start: e.start || null, end: e.end || null, num: e.num, who: e.who || null, color: e.color, tstat: e.tstat || null } : null; }, title);
const SUBS = ['Bocetos', 'Modelado', 'Texturas'];

(async () => {
  setTimeout(() => { console.log(res.join('\n')); console.log('WATCHDOG: la prueba se trabó'); process.exit(2); }, 170000).unref();
  execSync('sh ' + __dirname + '/seed.sh');
  const b = await chromium.launch();
  const c = await open(b, 'carlos@test.com', 'Carlos');
  ok('Carlos entra', await onDesk(c)); await c.waitForTimeout(3000);
  const D = new URL(c.url()).searchParams.get('d');

  /* tablero de tareas nuevo */
  await E(c, () => newNote()); await c.waitForTimeout(900);
  await E(c, () => closeOverlay());
  await c.click('.tpl:has-text("Tablero de tareas")'); await c.waitForTimeout(1200);

  /* tarea principal nueva con 3 subtareas desde el diálogo */
  await c.click('#btnTask'); await c.waitForSelector('#e_title'); await c.waitForTimeout(400);
  await c.fill('#e_title', 'Nivel 2');
  await E(c, () => { const w = S.team.find(m => m.id === S.me.id); const s = document.querySelector('#e_who'); s.value = S.me.id; s.dispatchEvent(new Event('change')); return !!w; });
  for (const t of SUBS){ await c.fill('#e_sub', t); await c.press('#e_sub', 'Enter'); await c.waitForTimeout(120); }
  const q = await E(c, () => ({ n: document.querySelectorAll('.tk-subs .tk-sub.q').length, head: document.querySelector('.tk-subs-n')?.textContent, open: !!document.querySelector('#e_title') }));
  ok('el diálogo junta las subtareas antes de crear la tarea', q.n === 3 && /3 por crear/.test(q.head || '') && q.open, JSON.stringify(q));
  await c.screenshot({ path: out('subtareas-dialogo-nueva.png') });
  await c.click('.pop .btn.blue'); await c.waitForTimeout(1800);
  const m0 = await ev(c, 'Nivel 2'), s0 = await Promise.all(SUBS.map(t => ev(c, t)));
  ok('se crean la principal y sus 3 subtareas', m0 && !m0.parent && s0.every(x => x && x.parent === m0.id), JSON.stringify({ m0, s0 }).slice(0, 300));
  ok('cada subtarea tiene su ID y toma el encargado de la principal', new Set([m0.num, ...s0.map(x => x.num)]).size === 4 && s0.every(x => x.who === m0.who && x.who), JSON.stringify(s0.map(x => [x.num, x.who])));

  /* el tablero muestra solo la principal, con su checklist */
  const card = await E(c, () => [...document.querySelectorAll('.tk-card')].map(x => ({ t: x.querySelector('.c-title').textContent, subs: [...x.querySelectorAll('.tk-cs .tk-sub .t')].map(s => s.textContent), n: x.querySelector('.tk-cs-h .n')?.textContent })));
  ok('el tablero muestra la principal con sus subtareas adentro', card.length === 1 && card[0].t === 'Nivel 2' && card[0].subs.join('|') === SUBS.join('|') && card[0].n === '0/3', JSON.stringify(card));

  /* fechas de las subtareas: la principal toma de la primera a la última */
  await E(c, async () => { const set = (t, a, z) => { const e = S.events.find(x => x.title === t); return S.db.collection('events').doc(e.id).update({ start: a, end: z }); };
    await set('Bocetos', '2026-12-16', '2026-12-18'); await set('Modelado', '2026-12-19', '2026-12-23'); await set('Texturas', '2026-12-24', '2026-12-28'); });
  await c.waitForTimeout(1500);
  const m1 = await ev(c, 'Nivel 2');
  const db1 = (await adminGet(`desks/${D}/events`)).documents.find(d => d.fields?.title?.stringValue === 'Nivel 2');
  ok('la principal dura de la primera a la última subtarea (y se guarda)', m1.start === '2026-12-16' && m1.end === '2026-12-28' && db1.fields.start?.stringValue === '2026-12-16' && db1.fields.end?.stringValue === '2026-12-28', JSON.stringify(m1));

  /* cronograma: la principal con sus subtareas debajo */
  await E(c, () => { const b = blocksOf(S.noteId).find(x => x.type === 'calendar'); selectBlock(b.id); setCal({ view: 'timeline', cursor: '2026-12-01' }); }); await c.waitForTimeout(900);
  const tl = await E(c, () => { const rows = [...document.querySelectorAll('.tl-rows .tl-row')]; const i = rows.findIndex(r => r.classList.contains('tk-main'));
    return { i, kn: rows[i]?.querySelector('.tl-kn')?.textContent, bar: !!rows[i]?.querySelector('.tl-bar.tk-main'), handles: rows[i]?.querySelectorAll('.tl-bar .h').length, subs: rows.slice(i + 1, i + 4).map(r => r.classList.contains('sub') ? r.querySelector('.tl-open .t').textContent : null), subBars: rows.slice(i + 1, i + 4).filter(r => r.querySelector('.tl-bar')).length }; });
  ok('el cronograma pone la principal y debajo sus subtareas con su barra', tl.i >= 0 && tl.kn === '0/3' && tl.bar && tl.handles === 0 && tl.subs.join('|') === SUBS.join('|') && tl.subBars === 3, JSON.stringify(tl));
  await c.screenshot({ path: out('subtareas-cronograma.png') });
  await c.click('.tl-row.tk-main .tl-car'); await c.waitForTimeout(400);
  const folded = await E(c, () => document.querySelectorAll('.tl-row.sub').length);
  await c.click('.tl-row.tk-main .tl-car'); await c.waitForTimeout(400);
  const unfolded = await E(c, () => document.querySelectorAll('.tl-row.sub').length);
  ok('las subtareas se pliegan y se despliegan', folded === 0 && unfolded === 3, folded + ' / ' + unfolded);
  /* marcar una desde el cronograma */
  await c.click('.tl-row.sub:has-text("Bocetos") .tk-chk'); await c.waitForTimeout(700);
  const kn1 = await E(c, () => document.querySelector('.tl-row.tk-main .tl-kn')?.textContent);
  ok('marcar una subtarea en el cronograma cuenta 1/3', (await ev(c, 'Bocetos')).done && kn1 === '1/3', kn1);

  /* mover la barra de la principal mueve sus subtareas */
  const bar = await (await c.$('.tl-bar.tk-main')).boundingBox();
  await c.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2); await c.mouse.down();
  await c.mouse.move(bar.x + bar.width / 2 + 20, bar.y + bar.height / 2, { steps: 3 }); await c.mouse.move(bar.x + bar.width / 2 + 72, bar.y + bar.height / 2, { steps: 8 }); await c.mouse.up(); await c.waitForTimeout(1200);
  const sh = await Promise.all(['Nivel 2', ...SUBS].map(t => ev(c, t)));
  ok('arrastrar la principal corre 2 días todas sus subtareas', sh[0].start === '2026-12-18' && sh[0].end === '2026-12-30' && sh[1].start === '2026-12-18' && sh[3].end === '2026-12-30', JSON.stringify(sh.map(x => [x.start, x.end])));

  /* Mis pendientes: las subtareas sí, la principal no */
  const pend = await E(c, () => myTasks(S.me.id).map(it => ({ t: it.title, m: taskMeta(it) })));
  ok('en Mis pendientes salen las subtareas y no la principal', SUBS.every(t => pend.some(x => x.t === t)) && !pend.some(x => x.t === 'Nivel 2'), JSON.stringify(pend.map(x => x.t)));
  ok('cada pendiente dice de qué tarea es parte', pend.filter(x => SUBS.includes(x.t)).every(x => /Parte de “Nivel 2”/.test(x.m)), pend[0]?.m);
  await E(c, () => { closeOverlay(); openPend(document.body); }); await c.waitForTimeout(900);
  await c.screenshot({ path: out('subtareas-pendientes.png') });
  /* marcar desde Mis pendientes */
  await E(c, () => { const it = myTasks(S.me.id).find(x => x.title === 'Modelado'); return toggleDone(it); }); await c.waitForTimeout(700);
  await E(c, () => closeOverlay()); await c.waitForTimeout(300);

  /* tablero: marcar la última subtarea completa la principal */
  await E(c, () => { const b = blocksOf(S.noteId).find(x => x.type === 'tasks'); selectBlock(b.id); }); await c.waitForTimeout(800);
  await c.click('.tk-card .tk-sub:has-text("Texturas") .tk-chk'); await c.waitForTimeout(900);
  const t1 = await toastText(c);
  const m2 = await ev(c, 'Nivel 2'); await c.waitForTimeout(600);
  const db2 = (await adminGet(`desks/${D}/events`)).documents.find(d => d.fields?.title?.stringValue === 'Nivel 2');
  const col2 = await E(c, () => document.querySelector('.tk-card')?.closest('.col')?.dataset.col);
  ok('al marcar todas, la principal se completa sola (y se guarda)', m2.done && !!db2.fields.doneAt?.integerValue && col2 === 'done', JSON.stringify({ m2, col2 }));
  ok('avisa que la principal quedó lista', /se completó con todas sus subtareas/.test(t1), t1);
  const pend2 = await E(c, () => myTasks(S.me.id).filter(it => !it.done).map(it => it.title));
  ok('ya no queda nada pendiente de esa tarea', !pend2.some(t => ['Nivel 2', ...SUBS].includes(t)), JSON.stringify(pend2));
  /* desmarcar una la reabre */
  await c.click('.tk-card .tk-sub:has-text("Modelado") .tk-chk'); await c.waitForTimeout(1000);
  const m3 = await ev(c, 'Nivel 2'), col3 = await E(c, () => document.querySelector('.tk-card')?.closest('.col')?.dataset.col);
  ok('desmarcar una subtarea reabre la principal (va con la más atrasada)', !m3.done && col3 === 'todo', JSON.stringify({ m3, col3 }));
  await c.screenshot({ path: out('subtareas-tablero.png') });

  /* pasar la principal a Hecho marca todas sus subtareas */
  await dragTo(c, '.tk-card:has-text("Nivel 2") .c-title', '.tk-col[data-col="done"]');
  const all = await Promise.all(['Nivel 2', ...SUBS].map(t => ev(c, t)));
  ok('pasar la principal a "Hecho" marca todas sus subtareas', all.every(x => x.done), JSON.stringify(all.map(x => x.done)));
  /* sacarla de Hecho regresa sus subtareas con ella */
  await c.waitForTimeout(3200);
  await dragTo(c, '.tk-card:has-text("Nivel 2") .c-title', '.tk-col[data-col="todo"]');
  const t2 = await toastText(c), b2 = await Promise.all(['Nivel 2', ...SUBS].map(t => ev(c, t)));
  ok('sacar la principal de "Hecho" regresa sus subtareas', b2.every(x => !x.done) && b2.slice(1).every(x => x.tstat === 'todo') && /sus 3 subtareas a “Por hacer”/.test(t2), JSON.stringify({ t2, b2: b2.map(x => [x.done, x.tstat]) }));
  /* mover la principal mueve sus subtareas pendientes */
  await c.waitForTimeout(3200);
  await dragTo(c, '.tk-card:has-text("Nivel 2") .c-title', '.tk-col[data-col="review"]');
  const b3 = await Promise.all(['Nivel 2', ...SUBS].map(t => ev(c, t)));
  ok('mover la principal a "En revisión" mueve sus subtareas', b3.every(x => x.tstat === 'review' && !x.done), JSON.stringify(b3.map(x => x.tstat)));
  /* cada subtarea cambia de estado desde la tarjeta */
  const chips = await E(c, () => [...document.querySelectorAll('.tk-card .tk-sub .tk-sst')].map(x => x.getAttribute('aria-label')));
  ok('cada subtarea de la tarjeta tiene su iconito de estado', chips.length === 3 && chips.every(x => /En revisión/.test(x)), JSON.stringify(chips));
  await c.click('.tk-card .tk-sub:has-text("Bocetos") .tk-sst'); await c.waitForSelector('.menu button');
  const mi = await E(c, () => [...document.querySelectorAll('.menu button')].map(x => x.textContent + (x.classList.contains('on') ? '*' : '')));
  await c.click('.menu button:has-text("Hecho")'); await c.waitForTimeout(700);
  await c.click('.tk-card .tk-sub:has-text("Modelado") .tk-sst'); await c.waitForSelector('.menu button');
  await c.click('.menu button:has-text("En curso")'); await c.waitForTimeout(1200);
  const b4 = await Promise.all(['Nivel 2', 'Bocetos', 'Modelado'].map(t => ev(c, t))), col4 = await E(c, () => document.querySelector('.tk-card')?.closest('.col')?.dataset.col);
  ok('la subtarea cambia de estado desde su iconito y la principal va con la más atrasada', mi.join('|') === 'Por hacer|En curso|En revisión*|Hecho' && b4[1].done && b4[2].tstat === 'doing' && b4[0].tstat === 'doing' && col4 === 'doing', JSON.stringify({ mi, b4: b4.map(x => [x.done, x.tstat]), col4 }));
  await c.screenshot({ path: out('subtareas-estados.png') });
  /* una subtarea pide ayuda: se resalta en la tarjeta */
  await E(c, () => { const x = S.events.find(e => e.title === 'Texturas'); return setStuck('e', x, { by: S.me.id, at: Date.now(), why: 'No encuentro las texturas del nivel', ask: 'all' }); }); await c.waitForTimeout(900);
  const sk = await E(c, () => ({ row: [...document.querySelectorAll('.tk-card .tk-sub.stuck .t')].map(x => x.textContent), top: document.querySelector('.tk-card .c-top .stkm')?.textContent, tip: document.querySelector('.tk-card .c-top .stkm')?.title }));
  ok('si una subtarea pide ayuda se resalta en la tarjeta y la principal avisa', sk.row.join('|') === 'Texturas' && sk.top === 'Una subtarea pide ayuda' && /texturas del nivel/.test(sk.tip || ''), JSON.stringify(sk));
  await c.screenshot({ path: out('subtareas-ayuda.png') });
  /* todas a Hecho otra vez para lo que sigue */
  await c.waitForTimeout(2500);
  await dragTo(c, '.tk-card:has-text("Nivel 2") .c-title', '.tk-col[data-col="done"]');
  const b5 = await Promise.all(['Nivel 2', ...SUBS].map(t => ev(c, t)));
  ok('pasarla a Hecho otra vez marca las que faltaban', b5.every(x => x.done), JSON.stringify(b5.map(x => x.done)));

  /* diálogo de la principal: fechas de sus subtareas y agregar otra */
  await c.click('.tk-card:has-text("Nivel 2") .c-title'); await c.waitForSelector('#e_title'); await c.waitForTimeout(400);
  const dm = await E(c, () => ({ dis: document.querySelector('#e_start').disabled && document.querySelector('#e_end').disabled, start: document.querySelector('#e_start').value, n: document.querySelectorAll('.tk-subs .tk-sub').length, head: document.querySelector('.tk-subs-n')?.textContent, hint: [...document.querySelectorAll('.pop .hint')].map(x => x.textContent).join(' ') }));
  ok('en la principal las fechas vienen de sus subtareas', dm.dis && dm.start === '2026-12-18' && /salen de sus subtareas/.test(dm.hint), JSON.stringify(dm));
  ok('el diálogo lista sus subtareas', dm.n === 3 && /3 de 3 hechas/.test(dm.head || ''), JSON.stringify(dm));
  await c.fill('#e_sub', 'Pulir luces'); await c.press('#e_sub', 'Enter'); await c.waitForTimeout(1200);
  const m5 = await ev(c, 'Nivel 2'), pl = await ev(c, 'Pulir luces');
  ok('una subtarea nueva reabre la principal', pl && pl.parent === m5.id && !m5.done, JSON.stringify({ m5, pl }));
  const st5 = await E(c, () => document.querySelector('#e_tstat')?.value);
  ok('el Estado del diálogo se actualiza (ya no dice Hecho)', st5 === 'todo', st5);
  await c.screenshot({ path: out('subtareas-dialogo.png') });
  await E(c, () => closeOverlay()); await c.waitForTimeout(400);

  /* diálogo de una subtarea */
  await c.click('.tk-card .tk-sub:has-text("Pulir luces") .tk-sub-t'); await c.waitForSelector('#e_title'); await c.waitForTimeout(400);
  const ds = await E(c, () => ({ h: document.querySelector('.pop h2').textContent, chip: document.querySelector('.tk-parchip')?.textContent, stat: document.querySelector('#e_tstat')?.value, hint: !!document.querySelector('.tk-whohint'), ack: !!document.querySelector('.pop .ackline'), help: !!document.querySelector('.pop .stk-btn'), subs: !!document.querySelector('.tk-subs') }));
  ok('la subtarea tiene la misma ficha: Estado, ✓✓ y salvavidas', ds.h === 'Editar subtarea' && /Parte de.*Nivel 2/.test(ds.chip || '') && ds.stat === 'todo' && ds.ack && ds.help && !ds.hint && !ds.subs, JSON.stringify(ds));
  await c.screenshot({ path: out('subtareas-dialogo-sub.png') });
  await c.selectOption('#e_tstat', 'done'); await c.click('.pop .btn.blue'); await c.waitForTimeout(1200);
  ok('Estado "Hecho" en la subtarea completa otra vez la principal', (await ev(c, 'Pulir luces')).done && (await ev(c, 'Nivel 2')).done);

  /* "Dentro de": una tarea suelta pasa a ser subtarea */
  await c.click('#btnTask'); await c.waitForSelector('#e_title'); await c.waitForTimeout(400); await c.fill('#e_title', 'Música del nivel'); await c.click('.pop .btn.blue'); await c.waitForTimeout(1200);
  await c.click('.tk-card:has-text("Música del nivel") .c-title'); await c.waitForSelector('#e_parent'); await c.waitForTimeout(400);
  const opts = await E(c, () => [...document.querySelectorAll('#e_parent option')].map(o => o.textContent));
  ok('"Dentro de" ofrece las tareas principales', opts.length === 2 && /Nivel 2/.test(opts[1]), JSON.stringify(opts));
  await E(c, () => { const s = document.querySelector('#e_parent'); s.value = S.events.find(x => x.title === 'Nivel 2').id; s.dispatchEvent(new Event('change')); });
  const hid = await E(c, () => document.querySelector('.tk-subs')?.hidden);
  await c.click('.pop .btn.blue'); await c.waitForTimeout(1200);
  const mu = await ev(c, 'Música del nivel'), m6 = await ev(c, 'Nivel 2');
  const cards6 = await E(c, () => [...document.querySelectorAll('.tk-card')].map(x => x.querySelector('.c-title').textContent));
  ok('la tarea pasa adentro de la principal y la reabre', mu.parent === m6.id && !m6.done && cards6.join('|') === 'Nivel 2' && hid === true, JSON.stringify({ mu, cards6, hid }));

  /* Lista y Red */
  await E(c, () => tkSetView('list')); await c.waitForTimeout(700);
  const li = await E(c, () => ({ subs: [...document.querySelectorAll('.tk-table tr.sub')].map(r => r.querySelector('.tdesc').textContent), cnt: document.querySelector('.tk-table tbody tr:not(.sub) .ev-n')?.textContent, sel: [...document.querySelectorAll('.tk-table tr.sub select.tk-stsel')].map(x => x.value) }));
  ok('la Lista pone las subtareas debajo de la principal, con su estado', li.subs.length === 5 && /4\/5/.test(li.cnt || '') && li.sel.join('|') === 'done|done|done|done|todo', JSON.stringify(li));
  await c.click('.tk-table tr.sub:has-text("Música del nivel") .tk-chk'); await c.waitForTimeout(900);
  ok('en la Lista también se marcan', (await ev(c, 'Música del nivel')).done && (await ev(c, 'Nivel 2')).done);
  await c.screenshot({ path: out('subtareas-lista.png') });
  await E(c, () => tkSetView('graph')); await c.waitForTimeout(1500);
  const gr = await E(c, () => ({ sub: G.edges.filter(e => e.kind === 'sub').length, small: document.querySelectorAll('.gn-sub').length }));
  ok('en la Red las subtareas cuelgan de su principal', gr.sub === 5 && gr.small === 5, JSON.stringify(gr));
  await c.screenshot({ path: out('subtareas-red.png') });
  await E(c, () => tkSetView('board')); await c.waitForTimeout(500);

  /* calendario del mes: la principal dice cuántas lleva */
  await E(c, () => { const b = blocksOf(S.noteId).find(x => x.type === 'calendar'); selectBlock(b.id); setCal({ view: 'month', cursor: '2026-12-01' }); }); await c.waitForTimeout(800);
  const mo = await E(c, () => [...document.querySelectorAll('.cal-weeks .ev')].filter(x => /Nivel 2/.test(x.textContent)).map(x => x.querySelector('.ev-n')?.textContent));
  ok('en el mes la principal dice cuántas subtareas lleva', mo.length >= 1 && mo.every(x => /5\/5/.test(x || '')), JSON.stringify(mo));

  /* borrar la principal borra sus subtareas */
  await E(c, () => { const b = blocksOf(S.noteId).find(x => x.type === 'tasks'); selectBlock(b.id); }); await c.waitForTimeout(600);
  await c.click('.tk-card:has-text("Nivel 2") .c-title'); await c.waitForSelector('#e_title'); await c.waitForTimeout(400);
  await c.click('.pop .btn.danger'); const dt = await E(c, () => document.querySelector('.pop .btn.danger').textContent);
  await c.click('.pop .btn.danger'); await c.waitForTimeout(1500);
  const left = await E(c, () => S.events.filter(x => ['Nivel 2', 'Bocetos', 'Modelado', 'Texturas', 'Pulir luces', 'Música del nivel'].includes(x.title)).length);
  const dbl = ((await adminGet(`desks/${D}/events`)).documents || []).length;
  ok('borrar la principal avisa y borra también sus subtareas', /sus 5 subtareas/.test(dt) && left === 0 && dbl === 0, JSON.stringify({ dt, left, dbl }));

  /* un calendario sin tablero de tareas usa la misma ficha */
  await E(c, () => newNote()); await c.waitForTimeout(900);
  await E(c, () => closeOverlay());
  await c.click('.tpl:has(b:text-is("Calendario"))'); await c.waitForTimeout(1200);
  const btn = await E(c, () => document.querySelector('#btnEvent').textContent.trim());
  await c.click('#btnEvent'); await c.waitForSelector('#e_title'); await c.waitForTimeout(400);
  const nf = await E(c, () => ({ h: document.querySelector('.pop h2').textContent, opts: [...document.querySelectorAll('#e_tstat option')].map(o => o.textContent), start: document.querySelector('#e_start').value, hint: !!document.querySelector('.tk-whohint'), subs: !!document.querySelector('.tk-subs') }));
  ok('el calendario dice "Nueva tarea" y la ficha trae Estado y Subtareas', btn === 'Nueva tarea' && nf.h === 'Nueva tarea' && nf.opts.join('|') === 'Por hacer|En curso|En revisión|Hecho' && !!nf.start && nf.subs, JSON.stringify({ btn, nf }));
  ok('sin encargado, la ficha explica lo de ✓✓ y el salvavidas', nf.hint);
  await c.screenshot({ path: out('ficha-nueva.png') });
  await c.fill('#e_title', 'Junta de arte'); await E(c, () => { const s = document.querySelector('#e_who'); s.value = S.me.id; s.dispatchEvent(new Event('change')); });
  await c.selectOption('#e_tstat', 'review'); await c.click('.pop .btn.blue'); await c.waitForTimeout(1200);
  const ja = await ev(c, 'Junta de arte');
  ok('se guarda con su ID y su estado', ja && ja.tstat === 'review' && !ja.done && ja.num > 0, JSON.stringify(ja));
  await c.click('.cal-weeks .ev:has-text("Junta de arte")'); await c.waitForSelector('#e_title'); await c.waitForTimeout(400);
  const of = await E(c, () => ({ h: document.querySelector('.pop h2').textContent, id: document.querySelector('.pop .ev-id')?.textContent, stat: document.querySelector('#e_tstat')?.value, ack: !!document.querySelector('.pop .ackline'), help: !!document.querySelector('.pop .stk-btn'), hint: !!document.querySelector('.tk-whohint') }));
  ok('con encargado la ficha muestra ✓✓ y el salvavidas', of.h === 'Editar tarea' && /^TAREA-\d{3}$/.test(of.id || '') && of.stat === 'review' && of.ack && of.help && !of.hint, JSON.stringify(of));
  await c.screenshot({ path: out('ficha-unica.png') });
  await E(c, () => closeOverlay());
  const pj = await E(c, () => { const it = myTasks(S.me.id).find(x => x.title === 'Junta de arte'); return it && taskMeta(it); });
  ok('Mis pendientes dice en qué estado va', /En revisión/.test(pj || ''), pj);

  /* celular: el cronograma con subtareas */
  const m = await open(b, null, null, `${URL0}&d=${D}`, { viewport: { width: 390, height: 844 } });
  ok('una visita entra con el link', await onDesk(m, 20000));

  for (const p of global.__pages) if (p.logs.length) ok('sin errores en consola (' + (p === c ? 'Carlos' : 'visita') + ')', false, p.logs.join(' | ').slice(0, 400));
  if (!global.__pages.some(p => p.logs.length)) ok('sin errores en consola', true);
  console.log(res.join('\n')); console.log(`${res.filter(x => x.startsWith('PASS')).length}/${res.length}`);
  await b.close(); process.exit(res.some(x => x.startsWith('FAIL')) ? 1 : 0);
})().catch(async e => { console.error(e); console.log(res.join('\n')); for (const p of global.__pages || []) console.log('URL', p.url(), 'LOGS', p.logs.join(' | ').slice(0, 600)); process.exit(1); });
