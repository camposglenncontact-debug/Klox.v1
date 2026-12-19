/* Equipo: whoever owns the team adds or removes people from the Equipo panel (Firebase emulators + tests/serve.js). */
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const SITE = 'http://127.0.0.1:5173/', URL0 = SITE + '?emu=1', FS = 'http://127.0.0.1:8080/v1/projects/demo-klox/databases/(default)/documents';
const res = []; const ok = (name, cond, extra) => { const l = (cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : ''); res.push(l); if (process.env.V) console.log(l); };
const adminGet = async path => (await fetch(`${FS}/${path}`, { headers: { Authorization: 'Bearer owner' }, signal: AbortSignal.timeout(10000) })).json();
const out = n => __dirname + '/out/' + n;
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts';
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
const lastToast = p => p.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent).pop() || '');
const openTeam = async p => { await p.click('#teamBtn'); await p.waitForSelector('.tpop', { timeout: 8000 }); };
const listed = p => p.$$eval('.st-list .tm b', els => els.map(e => e.textContent));

(async () => {
  setTimeout(() => { console.log(res.join('\n')); console.log('WATCHDOG: la prueba se trabó'); process.exit(2); }, 150000).unref();
  execSync('sh ' + __dirname + '/seed.sh');
  const b = await chromium.launch();
  const c = await open(b, 'carlos@test.com', 'Carlos');
  ok('Carlos entra', await onDesk(c)); await c.waitForTimeout(2500);
  const D = new URL(c.url()).searchParams.get('d');

  /* ---- the team's owner sees who is in Klox ---- */
  await openTeam(c);
  ok('Carlos ve "Quién puede entrar a Klox"', await until(c, () => !!document.querySelector('.tpop .st-team')));
  ok('la lista trae a Carlos y a Ana', await until(c, () => document.querySelectorAll('.st-list .tm').length === 2));
  const l0 = await listed(c);
  ok('Carlos va primero, como dueño del equipo', l0[0] === 'carlos@test.com' && l0[1] === 'ana@test.com', l0.join(','));
  ok('Carlos no tiene botón de quitar', !(await c.$('.st-list .tm:first-child .st-rm')) && !!(await c.$('.st-list .tm:nth-child(2) .st-rm')));
  ok('la casilla de editar sale porque el escritorio es suyo', await c.$eval('#st_ed', e => e.checked));
  await c.screenshot({ path: out('equipo-1-lista.png') });

  /* ---- add someone new ---- */
  await c.fill('#st_em', '  Nuevo@Test.com ');
  await c.click('#st_add');
  ok('aviso de listo', await until(c, () => /ya está en el equipo/.test([...document.querySelectorAll('.toast')].map(t => t.textContent).join(' '))), await lastToast(c));
  const m = await adminGet('members/nuevo@test.com');
  ok('se crea members/nuevo@test.com en minúsculas', !!m.fields);
  ok('con id u_… al azar y owner false', /^u_[A-Za-z0-9]{22}$/.test(m.fields?.id?.stringValue || '') && m.fields?.owner?.booleanValue === false, JSON.stringify(m.fields || {}));
  const desk = await adminGet('desks/' + D);
  ok('puede editar el escritorio de Carlos', desk.fields?.people?.mapValue?.fields?.['nuevo@test.com']?.stringValue === 'edit');
  const sh = await adminGet(`shares/nuevo@test.com/desks/${D}`);
  ok('le sale en su menú de escritorios', sh.fields?.role?.stringValue === 'edit');
  ok('la lista se actualiza con 3 personas', await until(c, () => document.querySelectorAll('.st-list .tm').length === 3));
  ok('el campo queda vacío', (await c.inputValue('#st_em')) === '');

  /* ---- the same person again, and a bad address ---- */
  await c.fill('#st_em', 'nuevo@test.com'); await c.press('#st_em', 'Enter');
  ok('si ya está, lo dice (con Enter)', await until(c, () => /ya está en el equipo\./.test([...document.querySelectorAll('.toast')].map(t => t.textContent).join(' '))), await lastToast(c));
  await c.fill('#st_em', 'sin-arroba'); await c.click('#st_add');
  ok('un correo mal escrito no se agrega', await until(c, () => /no se ve bien/.test([...document.querySelectorAll('.toast')].map(t => t.textContent).join(' '))), await lastToast(c));
  ok('sigue habiendo 3', (await c.$$('.st-list .tm')).length === 3);

  /* ---- add without edit ---- */
  await c.fill('#st_em', 'lector@test.com'); await c.uncheck('#st_ed'); await c.click('#st_add');
  ok('se agrega sin editar', await until(c, () => document.querySelectorAll('.st-list .tm').length === 4));
  const desk2 = await adminGet('desks/' + D);
  ok('sin la casilla, no queda en la lista de Compartir', !desk2.fields?.people?.mapValue?.fields?.['lector@test.com'] && !(await adminGet(`shares/lector@test.com/desks/${D}`)).fields);
  await c.screenshot({ path: out('equipo-2-agregados.png') });

  /* ---- the new person signs in: their own desk, and Carlos's in the menu ---- */
  const n = await open(b, 'nuevo@test.com', 'Nuevo');
  ok('la persona nueva entra', await onDesk(n));
  const nd = await n.evaluate(() => APP_SITE.desk());
  ok('se le crea su propio escritorio', !!nd?.mine && nd.id !== D);
  const shared = await n.evaluate(() => APP_SITE.shared());
  ok('el escritorio de Carlos le sale compartido', shared.some(x => x.id === D && x.role === 'edit'), JSON.stringify(shared));
  ok('no es dueña del equipo', !(await n.evaluate(() => APP_SITE.teamOwner())));
  await openTeam(n);
  ok('quien no es dueño no ve la parte de agregar', await until(n, () => !!document.querySelector('.tpop')) && !(await n.$('.st-team')));
  ok('y no puede agregar por su cuenta', await n.evaluate(() => APP_SITE.addMember('otro@test.com').then(() => false, e => /Solo el dueño/.test(e.message))));
  const tok = await googleToken('nuevo@test.com');
  ok('las reglas no la dejan escribir members directo', (await rest(tok, 'PATCH', 'members/otro@test.com', { fields: { id: { stringValue: 'u_x' }, owner: { booleanValue: true } } })) === 403);

  /* ---- Ana (already in the team) doesn't see it either ---- */
  const a = await open(b, 'ana@test.com', 'Ana');
  ok('Ana entra', await onDesk(a)); await openTeam(a);
  ok('Ana no ve la parte de agregar', !(await a.$('.st-team')));

  /* ---- remove takes two taps ---- */
  const rm = await c.$('.st-list .tm:has(b:text-is("lector@test.com")) .st-rm');
  await rm.click();
  ok('el primer toque pregunta', (await rm.textContent()) === '¿Quitar? Toca otra vez' && !!(await adminGet('members/lector@test.com')).fields);
  await rm.click();
  ok('el segundo toque lo quita', await until(c, () => document.querySelectorAll('.st-list .tm').length === 3) && !(await adminGet('members/lector@test.com')).fields);
  const rm2 = await c.$('.st-list .tm:has(b:text-is("nuevo@test.com")) .st-rm');
  await rm2.click(); await rm2.click();
  ok('quitar a quien editaba', await until(c, () => document.querySelectorAll('.st-list .tm').length === 2));
  const desk3 = await adminGet('desks/' + D);
  ok('también sale de Compartir y de su menú', !desk3.fields?.people?.mapValue?.fields?.['nuevo@test.com'] && !(await adminGet(`shares/nuevo@test.com/desks/${D}`)).fields);
  ok('su escritorio no se borra', !!(await adminGet('desks/' + nd.id)).fields);
  ok('no se puede quitar a sí mismo', await c.evaluate(() => APP_SITE.removeMember('carlos@test.com').then(() => false, e => /quitarte/.test(e.message))));

  /* ---- phone ---- */
  const ph = await open(b, 'carlos@test.com', 'Carlos', URL0, { viewport: { width: 390, height: 780 } });
  ok('Carlos en celular', await onDesk(ph)); await ph.waitForTimeout(1500); await openTeam(ph);
  ok('en celular también sale', await until(ph, () => document.querySelectorAll('.st-list .tm').length === 2));
  const fits = await ph.evaluate(() => { const r = document.querySelector('.tpop').getBoundingClientRect(); return [...document.querySelectorAll('.st-team input,.st-team button,.st-chk span')].every(e => { const q = e.getBoundingClientRect(); return q.left >= r.left - 1 && q.right <= r.right + 1; }); });
  ok('nada se sale del panel en celular', fits);
  await ph.screenshot({ path: out('equipo-3-celular.png') });

  const errs = [c, n, a, ph].flatMap(p => p.logs).filter(l => !/favicon|ERR_|Failed to load resource|net::/.test(l));
  ok('sin errores en la consola', errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close();
  console.log(res.join('\n')); console.log(res.filter(l => l.startsWith('PASS')).length + '/' + res.length);
  process.exit(res.some(l => l.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { console.log(res.join('\n')); console.log('ERROR', e.message); process.exit(1); });
