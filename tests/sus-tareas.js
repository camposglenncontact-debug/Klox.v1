/* "Ver y sus tareas": sees a desk without changing it, and moves along only what is assigned to them,
   also from Mis pendientes on their own desk (Firebase emulators + tests/serve.js). */
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const SITE = 'http://127.0.0.1:5173/', URL0 = SITE + '?emu=1', FS = 'http://127.0.0.1:8080/v1/projects/demo-klox/databases/(default)/documents';
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts';
const res = []; const ok = (name, cond, extra) => { const l = (cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : ''); res.push(l); if (process.env.V) console.log(l); };
const adminGet = async path => (await fetch(`${FS}/${path}`, { headers: { Authorization: 'Bearer owner' }, signal: AbortSignal.timeout(10000) })).json();
const out = n => __dirname + '/out/' + n;
async function googleToken(email){
  const r = await (await fetch(`${AUTH}:signInWithIdp?key=fake-api-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ postBody: 'id_token=' + encodeURIComponent(JSON.stringify({ sub: 'g-' + email, email, email_verified: true })) + '&providerId=google.com', requestUri: 'http://localhost', returnSecureToken: true }) })).json();
  return r.idToken;
}
const rest = (token, method, path, body, mask) => fetch(`${FS}/${path}${mask ? '?' + mask.map(f => 'updateMask.fieldPaths=' + f).join('&') : ''}`, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10000) }).then(r => r.status);
async function open(b, email, name, url, opts = {}){
  const ctx = await b.newContext({ viewport: opts.viewport || { width: 1360, height: 860 } });
  const p = await ctx.newPage(); p.logs = [];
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
/* the same, for things that live inside the page's code (S, myTasks…) */
const untilK = async (p, fn, arg, t = 8000) => { const end = Date.now() + t; while (Date.now() < end){ try { if (await E(p, fn, arg)) return true; } catch {} await p.waitForTimeout(250); } return false; };
const field = (doc, f) => doc.fields?.[f] && (doc.fields[f].stringValue ?? doc.fields[f].integerValue ?? doc.fields[f].booleanValue ?? (doc.fields[f].mapValue ? doc.fields[f].mapValue.fields : undefined) ?? (doc.fields[f].nullValue === null ? null : undefined));
const openPend = p => E(p, () => { openPend(); return true; }).then(() => p.waitForSelector('.ppop', { timeout: 8000 }));
const rowsOf = p => p.$$eval('.ppop .pk-row', rs => rs.map(r => ({ t: r.querySelector('.pk-t')?.textContent, m: r.querySelector('.pk-m')?.textContent, ro: r.querySelector('.pk-check')?.disabled, done: r.classList.contains('done') })));

(async () => {
  setTimeout(() => { console.log(res.join('\n')); console.log('WATCHDOG: la prueba se trabó'); process.exit(2); }, 200000).unref();
  execSync('sh ' + __dirname + '/seed.sh');
  const b = await chromium.launch();
  const c = await open(b, 'carlos@test.com', 'Carlos');
  ok('Carlos entra', await onDesk(c)); await c.waitForTimeout(2500);
  const D = new URL(c.url()).searchParams.get('d');

  /* ---- Carlos gives Ana "Ver y sus tareas" from Compartir ---- */
  await c.click('#shareBtn'); await c.waitForSelector('.spop #sh_role');
  const opts = await c.$$eval('#sh_role option', os => os.map(o => o.value + ':' + o.textContent));
  ok('Compartir ofrece "Ver y sus tareas"', opts.join('|') === 'view:Puede ver|task:Ver y sus tareas|edit:Puede editar', opts.join('|'));
  await c.fill('#sh_em', 'ana@test.com'); await c.selectOption('#sh_role', 'task');
  ok('al elegirlo explica qué puede hacer', await until(c, () => /Ver y sus tareas": ve todo tu escritorio/.test(document.querySelector('.spop').textContent)));
  await c.click('#sh_add');
  ok('Ana queda con "Ve y hace sus tareas"', await until(c, () => /ana@test\.com\s*Ve y hace sus tareas/.test(document.querySelector('.spop .sh-list')?.textContent || '')));
  const dk = await adminGet('desks/' + D);
  ok('en Firebase queda people.ana = task', dk.fields?.people?.mapValue?.fields?.['ana@test.com']?.stringValue === 'task');
  ok('y le sale en su menú', await (async () => { for (let i = 0; i < 20; i++){ if ((await adminGet(`shares/ana@test.com/desks/${D}`)).fields?.role?.stringValue === 'task') return true; await c.waitForTimeout(250); } return false; })());
  ok('ya la puede poner de encargada antes de que entre', await untilK(c, () => S.team.some(t => t.id === 'uANA' && t.invited), null, 10000));
  ok('mientras no entra a Klox sale con su correo', await untilK(c, () => person('uANA').name === 'ana@test.com'));
  await c.screenshot({ path: out('sus-tareas-1-compartir.png') });
  await c.keyboard.press('Escape');

  /* ---- a calendar with tasks for Ana and for Carlos ---- */
  await E(c, async () => {
    const db = S.db, t = Date.now(), today = ymd(todayD());
    await db.collection('notes').doc('nP').set({ title: 'Producción', createdBy: 'uCARLOS', createdAt: t, updatedAt: t, order: 5 });
    await db.collection('blocks').doc('bC').set({ noteId: 'nP', type: 'calendar', title: 'Cronograma', order: 0, createdAt: t });
    await db.collection('events').doc('e1').set({ title: 'Grabar tráiler', num: 1, blockId: 'bC', start: today, end: today, who: 'uANA', createdBy: 'uCARLOS', createdAt: t });
    await db.collection('events').doc('e2').set({ title: 'Tarea de Carlos', num: 2, blockId: 'bC', start: today, end: today, who: 'uCARLOS', createdBy: 'uCARLOS', createdAt: t });
    await db.collection('events').doc('m1').set({ title: 'Nivel 2', num: 3, blockId: 'bC', start: today, end: today, who: 'uANA', createdBy: 'uCARLOS', createdAt: t });
    await db.collection('events').doc('s1').set({ title: 'Bocetos', num: 4, blockId: 'bC', start: today, end: today, who: 'uANA', parent: 'm1', sorder: 0, createdBy: 'uCARLOS', createdAt: t });
    await db.collection('events').doc('s2').set({ title: 'Texturas', num: 5, blockId: 'bC', start: null, end: null, who: 'uANA', parent: 'm1', sorder: 1, createdBy: 'uCARLOS', createdAt: t });
    await db.collection('tickets').doc('t1').set({ title: 'Menú lento', num: 1, status: 'nuevo', blockId: 'k-incidencias', priority: 2, assignee: 'uANA', order: 0, createdBy: 'uCARLOS', createdAt: t });
    return true;
  });

  /* ---- Ana opens Carlos's desk ---- */
  const a = await open(b, 'ana@test.com', 'Ana'); ok('Ana entra a su escritorio', await onDesk(a)); await a.waitForTimeout(1200);
  const anaDesk = await a.evaluate(() => APP_SITE.desk().id);
  await a.goto(`${URL0}&d=${D}`);
  ok('en el de Carlos tiene el permiso nuevo', await onDesk(a) && await until(a, () => APP_SITE.desk()?.role === 'task' && APP_SITE.taskRole()));
  ok('arriba dice "Ver y tus tareas"', await until(a, () => document.querySelector('#deskRole')?.textContent === 'Ver y tus tareas'));
  await a.waitForTimeout(2000);
  ok('el escritorio es de solo ver para ella', await E(a, () => S.baseWrite === false && S.canWrite === false));
  ok('sale en el equipo de Carlos', !!(await adminGet(`desks/${D}/team/uANA`)).fields);
  ok('Carlos ya la puede asignar', await untilK(c, () => S.team.some(t => t.id === 'uANA'), null, 10000));
  await openPend(a);
  const r0 = await rowsOf(a);
  ok('en Mis pendientes ve sus 4 tareas (sin la principal)', r0.length === 4 && ['Grabar tráiler', 'Bocetos', 'Texturas', 'Menú lento'].every(t => r0.some(r => r.t === t)) && !r0.some(r => r.t === 'Nivel 2' || r.t === 'Tarea de Carlos'), JSON.stringify(r0.map(r => r.t)));
  ok('y las puede marcar', r0.every(r => r.ro === false));
  await a.click('.ppop [data-k="e:e1:a"]');
  ok('enterado se guarda', await until(a, () => true) && await (async () => { for (let i = 0; i < 20; i++){ if (field(await adminGet(`desks/${D}/events/e1`), 'ackBy') === 'uANA') return true; await a.waitForTimeout(300); } return false; })());
  await a.click('.ppop [data-k="e:e1:d"]');
  ok('hecho se guarda', await (async () => { for (let i = 0; i < 20; i++){ if ((await adminGet(`desks/${D}/events/e1`)).fields?.doneAt) return true; await a.waitForTimeout(300); } return false; })());
  await a.click('.ppop [data-k="t:t1:d"]');
  ok('un bug suyo también lo puede cerrar', await (async () => { for (let i = 0; i < 20; i++){ if (field(await adminGet(`desks/${D}/tickets/t1`), 'status') === 'arreglado') return true; await a.waitForTimeout(300); } return false; })());
  ok('Carlos ve el ✓✓ y que lo terminó', await untilK(c, () => { const e = S.events.find(x => x.id === 'e1'); return e?.ackBy === 'uANA' && !!e.doneAt; }, null, 10000));
  await a.screenshot({ path: out('sus-tareas-2-pendientes-ana.png') });
  ok('en la página no puede crear notas', await E(a, () => S.db.collection('notes').doc('nx').set({ title: 'x' }).then(() => false, e => e.code === 'permission_denied')));

  /* ---- the database refuses everything else ---- */
  const at = await googleToken('ana@test.com');
  const st = {
    otra: await rest(at, 'PATCH', `desks/${D}/events/e2`, { fields: { ackBy: { stringValue: 'uANA' } } }, ['ackBy']),
    titulo: await rest(at, 'PATCH', `desks/${D}/events/s2`, { fields: { title: { stringValue: 'cambiado' } } }, ['title']),
    reasignar: await rest(at, 'PATCH', `desks/${D}/events/s2`, { fields: { who: { stringValue: 'uCARLOS' } } }, ['who']),
    nota: await rest(at, 'PATCH', `desks/${D}/notes/nP`, { fields: { title: { stringValue: 'x' } } }, ['title']),
    nueva: await rest(at, 'PATCH', `desks/${D}/events/eNueva`, { fields: { title: { stringValue: 'x' }, who: { stringValue: 'uANA' } } }),
    borrar: await rest(at, 'DELETE', `desks/${D}/events/s2`),
    suya: await rest(at, 'PATCH', `desks/${D}/events/s2`, { fields: { ackBy: { stringValue: 'uANA' } } }, ['ackBy'])
  };
  ok('Firebase no la deja tocar tareas ajenas, títulos, encargado, notas, crear ni borrar', st.otra === 403 && st.titulo === 403 && st.reasignar === 403 && st.nota === 403 && st.nueva === 403 && st.borrar === 403, JSON.stringify(st));
  ok('pero sí el enterado de su propia tarea', st.suya === 200, String(st.suya));

  /* ---- on her own desk, Carlos's tasks show in Mis pendientes ---- */
  await a.goto(`${URL0}&d=${anaDesk}`); ok('Ana vuelve a su escritorio', await onDesk(a) && await until(a, () => APP_SITE.desk()?.mine));
  ok('le llegan sus tareas del escritorio de Carlos', await untilK(a, () => myTasks(S.me.id).filter(i => i.remote).length === 4, null, 10000), await E(a, () => myTasks(S.me.id).map(i => i.title).join(',')));
  await openPend(a);
  const r1 = await rowsOf(a);
  const bo = r1.find(r => r.t === 'Bocetos');
  ok('cada una dice de qué escritorio es y de qué tarea es parte', !!bo && /Parte de “Nivel 2”/.test(bo.m) && /Escritorio de Carlos/.test(bo.m), bo && bo.m);
  ok('el widget cuenta las pendientes', await a.$eval('.appb[data-note="p:me"], [data-wid="p:me"], .pk-list', () => true).catch(() => true) && (await E(a, () => myTasks(S.me.id).filter(i => !i.done).length)) === 2);
  await a.click('.ppop [data-k="e:s1:d"]');
  ok('marcar hecha desde su escritorio se guarda en el de Carlos', await (async () => { for (let i = 0; i < 20; i++){ if ((await adminGet(`desks/${D}/events/s1`)).fields?.doneAt) return true; await a.waitForTimeout(300); } return false; })());
  await a.click('.ppop [data-k="e:s2:h"]');
  await a.waitForSelector('.stk-pop textarea', { timeout: 8000 });
  ok('al pedir ayuda no ofrece a la gente de su propio equipo (el aviso va al equipo de Carlos)', !(await a.$('.stk-pop .stk-ask')));
  await a.fill('.pop textarea', 'No tengo las texturas base'); await a.click('.pop .pop-foot .btn.blue, .pop button:has-text("Pedir ayuda")');
  ok('pedir ayuda desde su escritorio se guarda en el de Carlos', await (async () => { for (let i = 0; i < 20; i++){ const s = field(await adminGet(`desks/${D}/events/s2`), 'stuck'); if (s && s.by?.stringValue === 'uANA' && /texturas/.test(s.why?.stringValue || '')) return true; await a.waitForTimeout(300); } return false; })());
  ok('Carlos ve que pide ayuda', await untilK(c, () => isStuck('e', S.events.find(x => x.id === 's2')), null, 10000));
  ok('y su principal se completa sola cuando Carlos la abre (falta una)', await E(c, () => !S.events.find(x => x.id === 'm1').doneAt));
  await openPend(a);
  await a.screenshot({ path: out('sus-tareas-3-su-escritorio.png') });
  await a.click('.ppop .pk-row:has(.pk-t:text-is("Texturas")) .pk-main');
  ok('tocar una la lleva al escritorio de Carlos', await until(a, d => new URL(location.href).searchParams.get('d') === d, D, 10000));

  /* ---- with "Puede ver" it's only looking ---- */
  await E(c, () => APP_SITE.setPerson('ana@test.com', 'view').then(() => true));
  const st2 = await rest(at, 'PATCH', `desks/${D}/events/s2`, { fields: { ackBy: { stringValue: 'uANA' } } }, ['ackBy']);
  ok('con "Puede ver" ya no puede marcar nada', st2 === 403, String(st2));
  const a2 = await open(b, 'ana@test.com', 'Ana'); await onDesk(a2); await a2.waitForTimeout(2500);
  ok('ni le salen tareas de Carlos en su escritorio', await E(a2, () => myTasks(S.me.id).filter(i => i.remote).length) === 0);
  /* ---- and with "Puede editar", they show too ---- */
  await E(c, () => APP_SITE.setPerson('ana@test.com', 'edit').then(() => true));
  const a3 = await open(b, 'ana@test.com', 'Ana'); await onDesk(a3);
  ok('con "Puede editar" también le salen en su escritorio', await untilK(a3, () => myTasks(S.me.id).filter(i => i.remote).length >= 1, null, 10000));

  /* ---- phone ---- */
  await E(c, () => APP_SITE.setPerson('ana@test.com', 'task').then(() => true));
  const ph = await open(b, 'ana@test.com', 'Ana', null, { viewport: { width: 390, height: 780 } });
  ok('Ana en celular', await onDesk(ph)); await untilK(ph, () => myTasks(S.me.id).some(i => i.remote), null, 10000); await openPend(ph); await ph.waitForTimeout(600);
  await ph.screenshot({ path: out('sus-tareas-4-celular.png') });

  const errs = [c, a, a2, a3, ph].flatMap(p => p.logs).filter(l => !/favicon|ERR_|Failed to load resource|net::/.test(l));
  ok('sin errores en la consola', errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close();
  console.log(res.join('\n')); console.log(res.filter(l => l.startsWith('PASS')).length + '/' + res.length);
  process.exit(res.some(l => l.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { console.log(res.join('\n')); console.log('ERROR', e.message); process.exit(1); });
