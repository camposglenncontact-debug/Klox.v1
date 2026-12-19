/* Equipo: everyone on the team with name and photo (who comes into your desk is in Compartir); the team's owner adds or
   removes people from there, and messages reach anyone on the team from any desk (Firebase emulators + tests/serve.js). */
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
const rest = (token, method, path, body) => fetch(`${FS}/${path}`, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10000) }).then(r => r.status);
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
const until = (p, fn, arg, t = 8000) => p.waitForFunction(fn, arg, { timeout: t }).then(() => true, () => false);
const E = async (p, fn, arg) => { await p.waitForFunction(() => typeof window.__k === 'function', null, { timeout: 15000 }); return Promise.race([p.evaluate(([src, a]) => window.__k(`(${src})(${a})`), [fn.toString(), JSON.stringify(arg ?? null)]),
  new Promise((_, no) => setTimeout(() => no(new Error('la página no responde: ' + fn.toString().slice(0, 90))), 20000))]); };
const untilK = async (p, fn, arg, t = 8000) => { const end = Date.now() + t; while (Date.now() < end){ try { if (await E(p, fn, arg)) return true; } catch {} await p.waitForTimeout(250); } return false; };
const toasts = p => p.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | '));
const sawToast = (p, re) => until(p, r => new RegExp(r).test([...document.querySelectorAll('.toast')].map(t => t.textContent).join(' ')), re.source);
const openTeam = async p => { await p.click('#teamBtn'); await p.waitForSelector('.tpop', { timeout: 8000 }); };
const closeTeam = async p => { await p.keyboard.press('Escape'); await p.waitForSelector('.tpop', { state: 'detached', timeout: 4000 }).catch(() => {}); };
/* the top list (the team) and the bottom one (your desk) */
const top = p => p.$$eval('.tpop .pop-body > .team-list > .tm', rs => rs.map(r => ({ e: r.dataset.email || '', t: r.querySelector('.tm-t')?.textContent || '', img: !!r.querySelector('img.av'), btns: [...r.querySelectorAll('button')].map(b => b.textContent || b.getAttribute('aria-label')) })));
const docGone = async (p, path) => { for (let i = 0; i < 20; i++){ if (!(await adminGet(path)).fields) return true; await p.waitForTimeout(250); } return false; };
const docThere = async (p, path, test = d => !!d.fields) => { for (let i = 0; i < 20; i++){ if (test(await adminGet(path))) return true; await p.waitForTimeout(250); } return false; };

(async () => {
  setTimeout(() => { console.log(res.join('\n')); console.log('WATCHDOG: la prueba se trabó'); process.exit(2); }, 230000).unref();
  execSync('sh ' + __dirname + '/seed.sh');
  const b = await chromium.launch();
  const c = await open(b, 'carlos@test.com', 'Carlos');
  ok('Carlos entra', await onDesk(c)); await c.waitForTimeout(2500);
  const D = new URL(c.url()).searchParams.get('d');
  const row = (p, em) => p.$eval(`.tpop .team-list > .tm[data-email="${em}"]`, r => ({ t: r.querySelector('.tm-t')?.textContent || '', btns: [...r.querySelectorAll('button')].map(b => b.textContent || b.getAttribute('aria-label')) })).catch(() => null);
  const role = async em => (await adminGet('desks/' + D)).fields?.people?.mapValue?.fields?.[em]?.stringValue;

  /* ---- the whole team, with name and photo ---- */
  await openTeam(c);
  ok('sale todo el equipo: Carlos y Ana', await until(c, () => document.querySelectorAll('.tpop .pop-body > .team-list > .tm').length === 2));
  const rc = await row(c, 'carlos@test.com'), ra = await row(c, 'ana@test.com');
  ok('Carlos con "Mis pendientes" y sin opción de quitarse', !!rc && /Carlos/.test(rc.t) && rc.btns.includes('Mis pendientes'), JSON.stringify(rc));
  ok('Ana, que no ha entrado, sale con su correo, "todavía no entra a Klox", Pendientes y Escribir', !!ra && /ana@test\.com.*todavía no entra a Klox/.test(ra.t) && ra.btns.includes('Pendientes') && ra.btns.includes('Escribir'), JSON.stringify(ra));
  ok('ya no repite quién entra a tu escritorio (eso está en Compartir)', !/Quién entra a tu escritorio/.test(await c.$eval('.tpop', e => e.textContent)));
  ok('a Ana ya la puedes poner de encargada aunque nunca haya entrado', await untilK(c, () => S.team.some(t => t.id === 'uANA') && person('uANA').name === 'ana@test.com'));
  ok('el permiso para tu escritorio viene en "Puede editar"', (await c.$eval('#st_role', e => e.value)) === 'edit');
  await c.screenshot({ path: out('equipo-1-lista.png') });

  /* ---- add someone new ---- */
  await c.fill('#st_em', '  Nuevo@Test.com ');
  await c.click('#st_add');
  ok('aviso de listo', await sawToast(c, /nuevo@test\.com ya está en el equipo/), await toasts(c));
  const m = await adminGet('members/nuevo@test.com');
  ok('se crea members/nuevo@test.com en minúsculas, con id u_… y owner false', /^u_[A-Za-z0-9]{22}$/.test(m.fields?.id?.stringValue || '') && m.fields?.owner?.booleanValue === false, JSON.stringify(m.fields || {}));
  ok('puede editar el escritorio de Carlos y le sale en su menú', await docThere(c, 'desks/' + D, d => d.fields?.people?.mapValue?.fields?.['nuevo@test.com']?.stringValue === 'edit') && await docThere(c, `shares/nuevo@test.com/desks/${D}`, d => d.fields?.role?.stringValue === 'edit'));
  ok('sale en el equipo', await until(c, () => !!document.querySelector('.tpop .team-list > .tm[data-email="nuevo@test.com"]')));
  ok('el campo queda vacío', (await c.inputValue('#st_em')) === '');

  /* ---- the same person again, a bad address, only their own desk, and "Ver y sus tareas" ---- */
  await c.fill('#st_em', 'nuevo@test.com'); await c.press('#st_em', 'Enter');
  ok('si ya está, lo dice (con Enter)', await sawToast(c, /Esa persona ya está en el equipo\./), await toasts(c));
  await c.fill('#st_em', 'sin-arroba'); await c.click('#st_add');
  ok('un correo mal escrito no se agrega', await sawToast(c, /no se ve bien/), await toasts(c));
  await c.fill('#st_em', 'lector@test.com'); await c.selectOption('#st_role', ''); await c.click('#st_add');
  ok('con "Nada, solo el suyo" entra al equipo pero no a tu escritorio', await docThere(c, 'members/lector@test.com') && await until(c, () => !!document.querySelector('.tpop .team-list > .tm[data-email="lector@test.com"]'))
    && !(await role('lector@test.com')) && !(await adminGet(`shares/lector@test.com/desks/${D}`)).fields);
  await c.fill('#st_em', 'tareas@test.com'); await c.selectOption('#st_role', 'task'); await c.click('#st_add');
  ok('con "Ver y sus tareas" queda así en Compartir', await docThere(c, 'desks/' + D, d => d.fields?.people?.mapValue?.fields?.['tareas@test.com']?.stringValue === 'task'));
  await c.screenshot({ path: out('equipo-2-agregados.png') });

  /* ---- putting someone without permission in charge gives them "Ver y sus tareas" ---- */
  const lid = (await adminGet('members/lector@test.com')).fields.id.stringValue;
  ok('al elegirlo de encargado avisa que le vas a dar permiso', await E(c, id => { const s = h('select', { id: 'e_who' }, h('option', { value: '' }), h('option', { value: id })); document.body.append(s); s.value = id;
    s.dispatchEvent(new Event('change', { bubbles: true })); const t = s.parentNode.querySelector('.st-grant')?.textContent || ''; s.remove(); document.querySelectorAll('body > .st-grant').forEach(x => x.remove()); return /Al guardar le doy "Ver y sus tareas"/.test(t); }, lid));
  await E(c, async id => { const t = Date.now(); await S.db.collection('events').doc('eL').set({ title: 'Revisar textos', num: 9, start: null, end: null, who: id, createdBy: S.me.id, createdAt: t }); return true; }, lid);
  ok('al guardar la tarea ya tiene "Ver y sus tareas" y le sale en su menú', await docThere(c, 'desks/' + D, d => d.fields?.people?.mapValue?.fields?.['lector@test.com']?.stringValue === 'task') && await docThere(c, `shares/lector@test.com/desks/${D}`, d => d.fields?.role?.stringValue === 'task'));
  ok('y te lo dice', await sawToast(c, /ya tiene "Ver y sus tareas" en tu escritorio/), await toasts(c));
  ok('a quien ya puede editar no le baja el permiso', await (async () => { await E(c, async () => { await S.db.collection('events').doc('eN').update({ who: 'x' }).catch(() => {}); return true; }); return (await role('nuevo@test.com')) === 'edit'; })());

  /* ---- leader: anyone on the team ---- */
  await closeTeam(c); await openTeam(c);
  await c.click('.tpop .team-list > .tm[data-email="ana@test.com"] .ibtn');
  ok('en su ⋯ está "Hacer líder"', await until(c, () => /Hacer líder/.test(document.querySelector('.menu')?.textContent || '')));
  await c.click('.menu button:has-text("Hacer líder")');
  ok('queda como líder y con permiso para ver tu escritorio', await docThere(c, `desks/${D}/meta/roles`, d => (d.fields?.leaders?.arrayValue?.values || []).some(v => v.stringValue === 'uANA')) && await docThere(c, 'desks/' + D, d => d.fields?.people?.mapValue?.fields?.['ana@test.com']?.stringValue === 'task'));

  /* ---- the new person signs in: their own desk, and Carlos's in the menu ---- */
  const n = await open(b, 'nuevo@test.com', 'Nuevo');
  ok('la persona nueva entra', await onDesk(n));
  const nd = await n.evaluate(() => APP_SITE.desk());
  ok('se le crea su propio escritorio', !!nd?.mine && nd.id !== D);
  const shared = await n.evaluate(() => APP_SITE.shared());
  ok('el escritorio de Carlos le sale compartido', shared.some(x => x.id === D && x.role === 'edit'), JSON.stringify(shared));
  await openTeam(n);
  await until(n, () => document.querySelectorAll('.tpop .pop-body > .team-list > .tm').length === 5);
  const tn = await top(n);
  ok('ella también ve a todo el equipo', tn.length === 5 && tn.some(r => /Carlos.*sin permiso aquí todavía/.test(r.t)), JSON.stringify(tn.map(r => r.t)));
  ok('pero no puede agregar ni quitar a nadie', !(await n.$('#st_em')) && await n.evaluate(() => APP_SITE.addMember('otro@test.com').then(() => false, e => /Solo el dueño/.test(e.message))));
  const tok = await googleToken('nuevo@test.com');
  ok('las reglas no la dejan escribir members directo', (await rest(tok, 'PATCH', 'members/otro@test.com', { fields: { id: { stringValue: 'u_x' }, owner: { booleanValue: true } } })) === 403);
  await closeTeam(c); await openTeam(c);
  ok('en el panel de Carlos ya sale con su nombre', await until(c, () => /^Nuevo.*todavía no abre este escritorio/.test(document.querySelector('.tpop .team-list > .tm[data-email="nuevo@test.com"] .tm-t')?.textContent || ''), null, 10000),
    await c.evaluate(() => document.querySelector('.tpop .team-list > .tm[data-email="nuevo@test.com"] .tm-t')?.textContent));
  await n.goto(`${URL0}&d=${D}`); await onDesk(n); await n.waitForTimeout(2000);
  ok('cuando abre el escritorio de Carlos dice desde cuándo', await until(c, () => /^Nuevo.*desde/.test(document.querySelector('.tpop .team-list > .tm[data-email="nuevo@test.com"] .tm-t')?.textContent || ''), null, 10000));

  /* ---- messages reach whoever is on the team, even if they never opened your desk ---- */
  const a = await open(b, 'ana@test.com', 'Ana');
  ok('Ana entra a su escritorio', await onDesk(a)); await a.waitForTimeout(1500);
  await closeTeam(c); await openTeam(c);
  await c.click('.tpop .team-list > .tm[data-email="ana@test.com"] button:has-text("Escribir")');
  await c.waitForSelector('.ib-send', { timeout: 8000 }); await c.waitForTimeout(300);
  await c.fill('textarea[aria-label="Mensaje"]', '¿Puedes revisar el nivel 2?'); await c.press('textarea[aria-label="Mensaje"]', 'Enter');
  const dmId = await (async () => { for (let i = 0; i < 24; i++){ const l = await adminGet('dms'); const d = (l.documents || []).find(x => x.fields?.text?.stringValue === '¿Puedes revisar el nivel 2?'); if (d) return d.name.split('/').pop(); await c.waitForTimeout(250); } return null; })();
  ok('el mensaje se guarda aparte del escritorio, solo para los dos', !!dmId && !((await adminGet(`desks/${D}/messages`)).documents || []).length, String(dmId));
  ok('a Ana le llega en su propio escritorio', await until(a, () => /1/.test(document.querySelector('#inboxBtn .badge')?.textContent || ''), null, 10000));
  await a.click('#inboxBtn'); await a.waitForTimeout(600);
  const pr = await a.$('.pop button:has-text("Carlos")'); if (pr) await pr.click();
  ok('lo ve con el nombre de Carlos', await until(a, () => /Carlos/.test(document.querySelector('.pop')?.textContent || '') && /revisar el nivel 2/.test(document.querySelector('.pop')?.textContent || ''), null, 8000));
  ok('al abrirlo queda como visto', await docThere(a, 'dms/' + dmId, d => !!d.fields?.readAt));
  const ntok = await googleToken('tareas@test.com');
  ok('nadie más lo puede leer', (await rest(ntok, 'GET', 'dms/' + dmId)) === 403);
  await a.keyboard.press('Escape');

  /* ---- remove: from the ⋯, with a second confirmation ---- */
  await c.keyboard.press('Escape'); await c.waitForTimeout(400); await openTeam(c);
  await until(c, () => !!document.querySelector('.tpop .team-list > .tm[data-email="lector@test.com"] .ibtn'), null, 8000);
  await c.click('.tpop .team-list > .tm[data-email="lector@test.com"] .ibtn');
  await c.click('.menu button:has-text("Quitar del equipo")');
  ok('pide confirmar', await until(c, () => /Sí, quitar a lector@test\.com del equipo/.test(document.querySelector('.menu')?.textContent || '')) && !!(await adminGet('members/lector@test.com')).fields);
  await c.click('.menu button:has-text("Sí, quitar")');
  ok('al confirmar sale del equipo y de tu escritorio', await docGone(c, 'members/lector@test.com') && await until(c, () => !document.querySelector('.tpop .team-list > .tm[data-email="lector@test.com"]'), null, 8000)
    && await docThere(c, 'desks/' + D, d => !d.fields?.people?.mapValue?.fields?.['lector@test.com']) && await docGone(c, `shares/lector@test.com/desks/${D}`));
  await c.click('.tpop .team-list > .tm[data-email="nuevo@test.com"] .ibtn');
  await c.click('.menu button:has-text("Quitar del equipo")'); await c.click('.menu button:has-text("Sí, quitar")');
  ok('a quien ya abrió tu escritorio también: sale del equipo, de Compartir y de su menú', await docGone(c, 'members/nuevo@test.com') && await docThere(c, 'desks/' + D, d => !d.fields?.people?.mapValue?.fields?.['nuevo@test.com']) && await docGone(c, `shares/nuevo@test.com/desks/${D}`));
  ok('y ya no sale para asignarle tareas', await until(c, () => !document.querySelector('.tpop .team-list > .tm[data-email="nuevo@test.com"]'), null, 8000) && await docGone(c, `desks/${D}/team/${m.fields?.id?.stringValue}`));
  ok('su escritorio no se borra', !!(await adminGet('desks/' + nd.id)).fields);
  ok('no se puede quitar a sí mismo', await c.evaluate(() => APP_SITE.removeMember('carlos@test.com').then(() => false, e => /quitarte/.test(e.message))));

  /* ---- phone ---- */
  const ph = await open(b, 'carlos@test.com', 'Carlos', URL0, { viewport: { width: 390, height: 780 } });
  ok('Carlos en celular', await onDesk(ph)); await ph.waitForTimeout(1500); await openTeam(ph);
  ok('en celular también sale', await until(ph, () => document.querySelectorAll('.tpop .team-list > .tm').length >= 2 && !!document.querySelector('.tpop #st_em')));
  const fits = await ph.evaluate(() => { const r = document.querySelector('.tpop').getBoundingClientRect(); return [...document.querySelectorAll('.st-team input,.st-team button,.st-team select,.st-chk span')].every(e => { const q = e.getBoundingClientRect(); return q.left >= r.left - 1 && q.right <= r.right + 1; }); });
  ok('nada se sale del panel en celular', fits);
  await ph.waitForTimeout(1200); ok('el panel sigue abierto en celular', !!(await ph.$('.tpop')));
  await ph.screenshot({ path: out('equipo-3-celular.png') });

  const errs = [c, n, a, ph].flatMap(p => p.logs).filter(l => !/favicon|ERR_|Failed to load resource|net::/.test(l));
  ok('sin errores en la consola', errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close();
  console.log(res.join('\n')); console.log(res.filter(l => l.startsWith('PASS')).length + '/' + res.length);
  process.exit(res.some(l => l.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { console.log(res.join('\n')); console.log('ERROR', e.message); process.exit(1); });
