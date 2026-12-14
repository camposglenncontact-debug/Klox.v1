/* El ojito: the desk's owner hides notes, and nobody else's browser receives them (Firebase emulators + tests/serve.js). */
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const SITE = 'http://127.0.0.1:5173/', URL0 = SITE + '?emu=1', FS = 'http://127.0.0.1:8080/v1/projects/demo-klox/databases/(default)/documents';
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts';
const res = []; const ok = (name, cond, extra) => { const l = (cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : ''); res.push(l); if (process.env.V) console.log(l); };
const adminGet = async path => (await fetch(`${FS}/${path}`, { headers: { Authorization: 'Bearer owner' }, signal: AbortSignal.timeout(10000) })).json();
const has = async path => !!(await adminGet(path)).fields;
const ids = async path => ((await adminGet(path)).documents || []).map(d => d.name.split('/').pop());
const out = n => __dirname + '/out/' + n;
async function googleToken(email){
  const r = await (await fetch(`${AUTH}:signInWithIdp?key=fake-api-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ postBody: 'id_token=' + encodeURIComponent(JSON.stringify({ sub: 'g-' + email, email, email_verified: true })) + '&providerId=google.com', requestUri: 'http://localhost', returnSecureToken: true }) })).json();
  return r.idToken;
}
async function anonToken(){ return (await (await fetch(`${AUTH}:signUp?key=fake-api-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"returnSecureToken":true}' })).json()).idToken; }
const rest = (token, method, path, body) => fetch(`${FS}/${path}`, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10000) }).then(r => r.status);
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
/* what a page has in memory: is anything of the hidden note there? */
const seen = p => E(p, () => ({ notes: notesList().map(n => n.id), tickets: S.allTickets.map(t => t.id), comments: S.comments.map(c => c.ticketId), links: S.links.map(l => l.id),
  events: S.events.map(e => e.id), canvas: Object.keys(S.canvas || {}), ties: S.ties.map(t => t.id), blocks: S.blocks.map(b => b.id), groups: S.groups.map(g => g.id) }));
const SECRET = { notes: 'nSec', tickets: 'tS', comments: 'tS', links: 'l1', events: 'eS', canvas: 'bV', ties: 'ty1', blocks: 'bK' };
const leaks = s => Object.entries(SECRET).filter(([k, v]) => s[k].includes(v)).map(([k]) => k);

(async () => {
  setTimeout(() => { console.log(res.join('\n')); console.log('WATCHDOG: la prueba se trabó'); process.exit(2); }, 170000).unref();
  execSync('sh ' + __dirname + '/seed.sh');
  const b = await chromium.launch();
  const c = await open(b, 'carlos@test.com', 'Carlos');
  ok('Carlos entra', await onDesk(c)); await c.waitForTimeout(3000);
  const D = new URL(c.url()).searchParams.get('d');

  /* ---- a note with a bit of everything, in a group, tied to the first note ---- */
  await E(c, async () => {
    const db = S.db, t = Date.now();
    await db.collection('notes').doc('nSec').set({ title: 'Plan secreto', createdBy: 'uCARLOS', createdAt: t, updatedAt: t, order: 5 });
    await db.collection('notes').doc('nIdeas').set({ title: 'Ideas', createdBy: 'uCARLOS', createdAt: t, updatedAt: t, order: 6 });
    await db.collection('groups').doc('gA').set({ title: 'Juntas', createdBy: 'uCARLOS', createdAt: t, updatedAt: t });
    await db.collection('notes').doc('nSec').update({ groupId: 'gA' }); await db.collection('notes').doc('nIdeas').update({ groupId: 'gA' });
    await db.collection('blocks').doc('bK').set({ noteId: 'nSec', type: 'kanban', title: 'Bugs secretos', order: 0, createdAt: t });
    await db.collection('blocks').doc('bC').set({ noteId: 'nSec', type: 'calendar', title: 'Cronograma', order: 1, createdAt: t });
    await db.collection('blocks').doc('bV').set({ noteId: 'nSec', type: 'canvas', title: 'Canvas', order: 2, createdAt: t });
    await db.collection('tickets').doc('tS').set({ title: 'Jefe final', num: 7, status: 'nuevo', blockId: 'bK', order: 0, createdAt: t });
    await db.collection('comments').doc('cS').set({ ticketId: 'tS', author: 'uCARLOS', text: 'shh', at: t });
    await db.collection('tickets').doc('tP').set({ title: 'Menú lento', num: 3, status: 'nuevo', blockId: 'k-incidencias', order: 0, createdAt: t });
    await db.collection('tickets').doc('tOld').set({ title: 'Reporte de antes', num: 1, status: 'nuevo', order: 1, createdAt: t });
    await db.collection('links').doc('l1').set({ a: 'tS', b: 'tP', at: t });
    await db.collection('events').doc('eS').set({ title: 'Grabar tráiler', num: 4, blockId: 'bC', start: null, end: null, createdAt: t });
    await db.collection('canvas').doc('bV').set({ blockId: 'bV', items: { x1: { t: 'note', x: 0, y: 0, w: 100, h: 80, text: 'boceto' } } });
    await db.collection('ties').doc('ty1').set({ a: 'nSec', b: 'incidencias', label: 'Jefes', by: 'uCARLOS', at: t });
    await APP_SITE.setPerson('ana@test.com', 'edit');
    return true;
  });
  await c.waitForTimeout(800);

  /* ---- Ana edits Carlos's desk; she sees the note before it is hidden ---- */
  const a = await open(b, 'ana@test.com', 'Ana'); await onDesk(a); await a.waitForTimeout(1500);
  await a.goto(`${URL0}&d=${D}`);
  ok('Ana entra al escritorio de Carlos con permiso de editar', await onDesk(a) && await until(a, () => APP_SITE.desk()?.role === 'edit'));
  await a.waitForTimeout(2500);
  const a0 = await seen(a);
  ok('antes de ocultarla, Ana ve "Plan secreto" y todo lo de adentro', leaks(a0).length === Object.keys(SECRET).length, leaks(a0).join(','));
  const vis = await open(b, null, null, `${URL0}&d=${D}`);
  ok('una visita sin cuenta entra con el link', await onDesk(vis)); await vis.waitForTimeout(2000);
  ok('Ana no ve el ojito (no es su escritorio)', await E(a, () => { openApp('nSec'); return true; }).then(() => a.waitForTimeout(600)).then(() => a.$eval('#eyeBtn', e => e.hidden)));

  /* ---- Carlos hides it with the eye in the note's bar ---- */
  await E(c, () => { openApp('nSec'); return true; }); await c.waitForTimeout(700);
  const eye0 = await c.$eval('#eyeBtn', e => ({ hidden: e.hidden, label: e.getAttribute('aria-label'), on: e.classList.contains('on') }));
  ok('Carlos ve el ojito junto al candado', !eye0.hidden && !eye0.on && /Ocultar/.test(eye0.label), JSON.stringify(eye0));
  await c.click('#eyeBtn');
  ok('aviso de que solo Carlos la ve', await until(c, () => /solo tú ves “Plan secreto”.*Salió de su grupo/.test(document.querySelector('#toast')?.textContent || document.body.innerText)));
  await c.waitForTimeout(1500);
  const eye1 = await c.$eval('#eyeBtn', e => ({ on: e.classList.contains('on'), pressed: e.getAttribute('aria-pressed') }));
  ok('el ojito queda cerrado', eye1.on && eye1.pressed === 'true', JSON.stringify(eye1));
  await c.screenshot({ path: out('ojito-nota.png') });
  const where = {
    note: [await has(`desks/${D}/h_notes/nSec`), await has(`desks/${D}/notes/nSec`)],
    blocks: (await ids(`desks/${D}/h_blocks`)).sort().join(','), tickets: (await ids(`desks/${D}/h_tickets`)).join(','),
    comments: (await ids(`desks/${D}/h_comments`)).join(','), links: (await ids(`desks/${D}/h_links`)).join(','), events: (await ids(`desks/${D}/h_events`)).join(','),
    canvas: (await ids(`desks/${D}/h_canvas`)).join(','), ties: (await ids(`desks/${D}/h_ties`)).join(','), left: (await ids(`desks/${D}/tickets`)).sort().join(',')
  };
  ok('la nota y todo lo suyo pasan a la parte oculta', where.note[0] && !where.note[1] && where.blocks === 'bC,bK,bV' && where.tickets === 'tS' && where.comments === 'cS'
    && where.links === 'l1' && where.events === 'eS' && where.canvas === 'bV' && where.ties === 'ty1' && where.left === 'tOld,tP', JSON.stringify(where));
  const hn = await adminGet(`desks/${D}/h_notes/nSec`), gA = await has(`desks/${D}/groups/gA`), ideas = await adminGet(`desks/${D}/notes/nIdeas`);
  ok('sale de su grupo, y el grupo de una sola nota se deshace', !hn.fields.groupId && !gA && !ideas.fields.groupId, JSON.stringify({ g: hn.fields.groupId, gA, ideas: ideas.fields.groupId }));
  const hm = await adminGet(`desks/${D}/meta/hidmax`);
  ok('se guarda el número más alto oculto (BUG y TAREA)', hm.fields?.t?.integerValue === '7' && hm.fields?.e?.integerValue === '4', JSON.stringify(hm.fields));

  /* ---- Carlos still has all of it ---- */
  const c1 = await seen(c);
  ok('Carlos sigue viendo la nota y todo lo de adentro', leaks(c1).length === Object.keys(SECRET).length, leaks(c1).join(','));
  ok('la ventanita muestra el ojito cerrado y "solo tú la ves"', await E(c, () => { minimizeApp(); return true; }).then(() => c.waitForTimeout(900)).then(() => c.$eval('.appb[data-note="nSec"]', e => !!e.querySelector('.w-title svg.hidm') && /solo tú la ves/.test(e.querySelector('.owner').textContent) && !/con Ana/.test(e.querySelector('.owner').textContent))));
  await c.screenshot({ path: out('ojito-escritorio.png') });
  /* his changes to it stay hidden; new things in it are hidden from the start */
  await E(c, async () => {
    await S.db.collection('tickets').doc('tS').update({ title: 'Jefe final (v2)', updatedAt: Date.now() });
    await S.db.collection('tickets').add({ title: 'Otro secreto', num: 8, status: 'nuevo', blockId: 'bK', order: 2, createdAt: Date.now() });
    await S.db.collection('blocks').doc('bN').set({ noteId: 'nSec', type: 'notepad', title: 'Notas', order: 3, text: 'ideas', createdAt: Date.now() });
    await S.db.collection('styles').doc('bN').set({ scales: {} });
    return true;
  });
  await c.waitForTimeout(900);
  const ht = await adminGet(`desks/${D}/h_tickets/tS`), hts = await ids(`desks/${D}/h_tickets`), vt = await ids(`desks/${D}/tickets`);
  ok('lo que Carlos cambia o crea en la nota oculta sigue oculto', ht.fields?.title?.stringValue === 'Jefe final (v2)' && hts.length === 2 && vt.length === 2
    && await has(`desks/${D}/h_blocks/bN`) && await has(`desks/${D}/h_styles/bN`) && !(await has(`desks/${D}/styles/bN`)), JSON.stringify({ hts, vt }));

  /* ---- Ana, without reloading: it is gone, and the database refuses her ---- */
  await a.waitForTimeout(1200);
  const a1 = await seen(a);
  ok('a Ana se le quita al momento (sin recargar)', leaks(a1).length === 0 && a1.notes.includes('nIdeas') && a1.tickets.includes('tP'), leaks(a1).join(',') || JSON.stringify(a1.notes));
  await a.reload(); await onDesk(a); await a.waitForTimeout(2500);
  const a2 = await seen(a);
  ok('al recargar, a Ana tampoco le llega nada de la nota', leaks(a2).length === 0 && !a2.blocks.includes('bN'), leaks(a2).join(','));
  ok('Ana no tiene ojito ni marcas de notas ocultas', await a.$$eval('svg.hidm', x => x.length) === 0 && await a.evaluate(() => !APP_SITE.canHide()));
  const at = await googleToken('ana@test.com');
  const r = { list: await rest(at, 'GET', `desks/${D}/h_notes`), get: await rest(at, 'GET', `desks/${D}/h_tickets/tS`), write: await rest(at, 'PATCH', `desks/${D}/h_notes/x`, { fields: { title: { stringValue: 'x' } } }) };
  ok('la base de datos le niega a Ana leer o escribir lo oculto', r.list === 403 && r.get === 403 && r.write === 403, JSON.stringify(r));
  const num = await E(a, () => ({ t: APP_SITE.hidMax('t'), e: evMaxNum() }));
  ok('los números nuevos de Ana no repiten los ocultos (el más alto oculto es BUG-008)', num.t === 8 && num.e >= 4, JSON.stringify(num));
  await a.screenshot({ path: out('ojito-ana.png') });

  /* ---- a visitor without an account ---- */
  await vis.reload(); await onDesk(vis); await vis.waitForTimeout(2500);
  const v1 = await seen(vis);
  ok('la visita sin cuenta tampoco recibe la nota', leaks(v1).length === 0, leaks(v1).join(','));
  const vt2 = await anonToken();
  ok('la base de datos le niega lo oculto a la visita', await rest(vt2, 'GET', `desks/${D}/h_notes`) === 403);

  /* ---- an oculta note does not join groups ---- */
  await E(c, () => { groupNotes(notesList().find(n => n.id === 'nIdeas'), notesList().find(n => n.id === 'nSec')); return true; });
  ok('una nota oculta no entra a un grupo', await until(c, () => /no puede estar en un grupo/.test(document.body.innerText)) && !(await ids(`desks/${D}/groups`)).length);

  /* ---- the list in Compartir: show it again ---- */
  await c.click('#shareBtn'); await c.waitForSelector('#sh_n_nSec'); await c.waitForTimeout(700);
  const lst = await c.$$eval('.sh-note', a => a.map(x => x.textContent));
  ok('Compartir tiene la lista "Qué notas ven los demás"', lst.some(t => /Plan secreto.*Solo tú/.test(t)) && lst.some(t => /Ideas.*Todos/.test(t)), JSON.stringify(lst));
  await c.screenshot({ path: out('ojito-compartir.png') });
  await c.click('#sh_n_nSec');
  ok('al tocarla se ve otra vez', await until(c, () => /se ve otra vez/.test(document.body.innerText)) && await until(c, () => /Todos/.test(document.querySelector('#sh_n_nSec')?.textContent || '')));
  await c.waitForTimeout(1200);
  const back = { h: [...await ids(`desks/${D}/h_notes`), ...await ids(`desks/${D}/h_tickets`), ...await ids(`desks/${D}/h_links`), ...await ids(`desks/${D}/h_ties`), ...await ids(`desks/${D}/h_canvas`)],
    v: [await has(`desks/${D}/notes/nSec`), await has(`desks/${D}/links/l1`), await has(`desks/${D}/ties/ty1`), await has(`desks/${D}/canvas/bV`), await has(`desks/${D}/styles/bN`), (await ids(`desks/${D}/tickets`)).length] };
  ok('todo regresa a la parte que ven todos', !back.h.length && back.v.slice(0, 5).every(Boolean) && back.v[5] === 4, JSON.stringify(back));
  await a.waitForTimeout(1200);
  const a3 = await seen(a);
  ok('Ana la vuelve a ver al momento', leaks(a3).length === Object.keys(SECRET).length, leaks(a3).join(','));
  await E(c, () => { closeOverlay(); return true; });

  /* ---- the first note (cards from before tabs) and a link that stays hidden while one end is hidden ---- */
  await E(c, () => { siteSetHidden(notesList().find(n => n.id === 'nSec'), true); return true; });
  await until(c, () => APP_SITE.isHidden('nSec')); await c.waitForTimeout(1200);
  await E(c, () => { siteSetHidden(notesList().find(n => n.id === 'incidencias'), true); return true; });
  await until(c, () => APP_SITE.isHidden('incidencias')); await c.waitForTimeout(1500);
  const leg = { h: (await ids(`desks/${D}/h_tickets`)).sort().join(','), v: (await ids(`desks/${D}/tickets`)).join(','), seed: (await adminGet(`desks/${D}/meta/seed`)).fields?.v };
  ok('al ocultar la primera nota se van también sus reportes de antes', ['tOld', 'tP', 'tS'].every(x => leg.h.split(',').includes(x)) && leg.v === '' && leg.seed?.integerValue === '1', JSON.stringify(leg));
  await a.waitForTimeout(1200);
  const a4 = await E(a, () => notesList().map(n => n.id));
  ok('a Ana no le aparece una copia nueva de la primera nota', !a4.includes('incidencias') && !a4.includes('nSec'), a4.join(','));
  await E(c, () => { siteSetHidden(notesList().find(n => n.id === 'incidencias'), false); return true; });
  await until(c, () => !APP_SITE.isHidden('incidencias')); await c.waitForTimeout(1500);
  const lk = { hl: await ids(`desks/${D}/h_links`), ht: await ids(`desks/${D}/h_ties`), tP: await has(`desks/${D}/tickets/tP`) };
  ok('el enlace con la nota que sigue oculta se queda oculto', lk.hl.includes('l1') && lk.ht.includes('ty1') && lk.tP, JSON.stringify(lk));

  /* ---- no errors on any page ---- */
  const errs = global.__pages.flatMap(p => p.logs);
  ok('sin errores en la consola', !errs.length, errs.slice(0, 4).join(' | '));
  await b.close();
  console.log(res.join('\n'));
  const fails = res.filter(x => x.startsWith('FAIL')).length;
  console.log(`\n${res.length - fails}/${res.length} PASS`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log(res.join('\n')); console.error(e); process.exit(1); });
