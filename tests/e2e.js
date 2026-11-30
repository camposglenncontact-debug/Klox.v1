/* End-to-end test of the site against the Firebase emulators and the fake Supabase (tests/serve.js).
   Each person gets their own desk; a desk is shared by link (none / view / edit) and by email. */
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const SITE = 'http://127.0.0.1:5173/', URL0 = SITE + '?emu=1', FS = 'http://127.0.0.1:8080/v1/projects/demo-klox/databases/(default)/documents';
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts';
const res = []; const ok = (name, cond, extra) => { res.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); };
const adminGet = async path => (await fetch(`${FS}/${path}`, { headers: { Authorization: 'Bearer owner' } })).json();
const deskLink = id => `${URL0}&d=${id}`;
const out = n => __dirname + '/out/' + n;
async function googleToken(email){
  const r = await (await fetch(`${AUTH}:signInWithIdp?key=fake-api-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ postBody: 'id_token=' + encodeURIComponent(JSON.stringify({ sub: 'g-' + email, email, email_verified: true })) + '&providerId=google.com', requestUri: 'http://localhost', returnSecureToken: true }) })).json();
  return r.idToken;
}
async function anonToken(){ return (await (await fetch(`${AUTH}:signUp?key=fake-api-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"returnSecureToken":true}' })).json()).idToken; }
const rest = (token, method, path, body) => fetch(`${FS}/${path}`, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then(r => r.status);
async function open(b, email, name, url, opts = {}){
  const ctx = await b.newContext({ viewport: opts.viewport || { width: 1280, height: 800 }, colorScheme: opts.dark ? 'dark' : 'light' });
  const p = await ctx.newPage(); p.logs = []; (global.__pages = global.__pages || []).push(p);
  p.on('console', m => { if (m.type() === 'error') p.logs.push(m.text().slice(0, 200)); });
  p.on('pageerror', e => p.logs.push('PAGEERR ' + e.message));
  await p.goto(url || URL0);
  if (email){
    await p.waitForSelector('#appGate button', { timeout: 15000 });
    if (opts.shot) await p.screenshot({ path: out(opts.shot) });
    await p.evaluate(([e, n]) => window.__emuSignIn(e, n), [email, name]);
  }
  return p;
}
const onDesk = (p, t = 15000) => p.waitForFunction(() => document.querySelector('#appGate')?.hidden && window.APP_SITE?.desk(), null, { timeout: t }).then(() => true, () => false);
const gateSays = (p, re, t = 15000) => p.waitForFunction(r => new RegExp(r).test(document.querySelector('#appGate')?.textContent || '') && !document.querySelector('#appGate').hidden, re.source, { timeout: t }).then(() => true, () => false);
const tryWrite = p => p.evaluate(async () => { const db = await claude.use('db'); try { await db.collection('tickets').add({ title: 'intento', at: Date.now() }); return 'ok'; } catch (e) { return e.code; } });
const imgWidth = (p, id) => p.evaluate(async id => { const im = new Image(); im.src = '_blob/' + id; await im.decode().catch(() => {}); return im.naturalWidth; }, id);

(async () => {
  execSync('sh ' + __dirname + '/seed.sh');
  const b = await chromium.launch();

  /* ---- Carlos: his first visit makes his own desk ---- */
  const c = await open(b, 'carlos@test.com', 'Carlos', URL0, { shot: 'gate-light.png' });
  ok('Carlos entra', await onDesk(c)); await c.waitForTimeout(3500);
  const cDesk = new URL(c.url()).searchParams.get('d');
  const wins = await c.$$eval('.appb', a => a.length);
  ok('Carlos queda en su escritorio (link con ?d=)', !!cDesk && wins > 0, cDesk + ', ' + wins + ' ventanas');
  const desk = await adminGet('desks/' + cDesk), home = await adminGet('homes/uCARLOS');
  ok('el escritorio es de Carlos y el link solo deja ver', desk.fields?.owner?.stringValue === 'uCARLOS' && desk.fields?.link?.stringValue === 'view', JSON.stringify(desk.fields || desk.error).slice(0, 120));
  ok('homes/uCARLOS apunta a su escritorio', home.fields?.desk?.stringValue === cDesk);
  const notes = await adminGet(`desks/${cDesk}/notes`), team = await adminGet(`desks/${cDesk}/team/uCARLOS`), board = await adminGet(`desks/${cDesk}/meta/board`);
  ok('notas de inicio dentro de su escritorio', (notes.documents || []).length > 0, (notes.documents || []).length + ' notas');
  ok('Carlos en el equipo y como dueño del tablero', !!team.fields && board.fields?.owner?.stringValue === 'uCARLOS');
  ok('barra: nombre del escritorio y Compartir', await c.evaluate(() => /Escritorio de Carlos/.test(document.querySelector('#deskBtn')?.textContent || '') && !document.querySelector('#shareBtn').hidden));
  await c.screenshot({ path: out('desk-carlos.png') });
  const priv = await c.evaluate(async () => { const db = await claude.use('db'); const o = {};
    try { await db.collection('data/users/uCARLOS').doc('r1').set({ text: 'mío', at: 1 }); o.own = 'ok'; } catch (e) { o.own = e.code; }
    try { await db.collection('data/users/uANA').doc('r1').get(); o.other = 'read'; } catch (e) { o.other = e.code; }
    try { await db.collection('tickets').doc('t1').update({ title: 'Prueba', deep: { a: 1, b: 2 } }); await db.collection('tickets').doc('t1').update({ deep: { a: null } }); const d = (await db.collection('tickets').doc('t1').get()).data(); o.merge = JSON.stringify({ title: d.title, deep: d.deep }); } catch (e) { o.merge = e.code; }
    return o; });
  ok('escribe en su rincón privado', priv.own === 'ok', priv.own);
  ok('no lee el rincón privado de otra persona', priv.other === 'permission_denied', priv.other);
  ok('update con null quita el campo', priv.merge === '{"title":"Prueba","deep":{"b":2}}', priv.merge);
  ok('el rincón privado vive en desks/<id>/priv_uCARLOS', !!(await adminGet(`desks/${cDesk}/priv_uCARLOS/r1`)).fields);
  const pic = await c.evaluate(async () => { const a = await claude.use('assets');
    const cv = Object.assign(document.createElement('canvas'), { width: 40, height: 30 }); const g = cv.getContext('2d'); g.fillStyle = '#e33'; g.fillRect(0, 0, 40, 30);
    const up = await a.upload(await new Promise(r => cv.toBlob(r, 'image/png')));
    const im = new Image(); im.src = up.url; await im.decode().catch(() => {});
    const r = await fetch(up.url, { headers: { Range: 'bytes=0-3' } });
    return { id: up.id, w: im.naturalWidth, range: r.status, len: (await r.arrayBuffer()).byteLength }; });
  ok('sube imagen y se ve por el service worker', pic.w === 40, JSON.stringify(pic));
  ok('pedazos de video (Range) funcionan', pic.range === 206 && pic.len === 4);

  /* ---- Ana: her own, separate desk ---- */
  const a = await open(b, 'ana@test.com', 'Ana', URL0, { dark: true, shot: 'gate-dark.png' });
  ok('Ana entra', await onDesk(a)); await a.waitForTimeout(2500);
  const aDesk = new URL(a.url()).searchParams.get('d');
  const aTickets = await a.evaluate(async () => (await (await claude.use('db')).collection('tickets').get()).size);
  ok('Ana tiene su propio escritorio, sin lo de Carlos', aDesk && aDesk !== cDesk && aTickets === 0, aDesk + ', ' + aTickets + ' reportes');
  await a.screenshot({ path: out('desk-ana-dark.png') });

  /* ---- Ana opens Carlos's link: the link only lets her look ---- */
  await a.goto(deskLink(cDesk)); ok('Ana abre el link de Carlos', await onDesk(a)); await a.waitForTimeout(2500);
  const aView = await a.evaluate(() => ({ role: APP_SITE.desk().role, notice: document.querySelector('#notice')?.textContent || '', badge: document.querySelector('#deskRole')?.textContent }));
  ok('con el link solo ve', aView.role === 'view' && /Solo puedes ver/.test(aView.notice) && aView.badge === 'Solo ver', JSON.stringify(aView));
  ok('y no puede cambiar nada', (await tryWrite(a)) === 'permission_denied');
  const anaTok = await googleToken('ana@test.com');
  ok('ni por la API directa', (await rest(anaTok, 'PATCH', `desks/${cDesk}/notes/hack`, { fields: { t: { stringValue: 'x' } } })) === 403);
  ok('Ana ve la imagen de Carlos', (await imgWidth(a, pic.id)) === 40);
  ok('Ana no puede cambiar quién entra', (await a.evaluate(() => APP_SITE.setLink('edit').then(() => 'ok', e => e.code))) === 'permission_denied'
    && (await rest(anaTok, 'PATCH', `desks/${cDesk}?updateMask.fieldPaths=link`, { fields: { link: { stringValue: 'edit' } } })) === 403);

  /* ---- someone without an account, with the link ---- */
  const v = await open(b, null, null, deskLink(cDesk));
  ok('visitante sin cuenta entra con el link', await onDesk(v)); await v.waitForTimeout(3000);
  const vs = await v.evaluate(async () => ({ anon: APP_SITE.anon(), wins: document.querySelectorAll('.appb').length, enter: !document.querySelector('#enterBtn').hidden,
    notice: document.querySelector('#notice')?.textContent || '', assets: await claude.use('assets') }));
  ok('ve el mismo escritorio', vs.anon && vs.wins === wins, JSON.stringify({ ...vs, assets: !!vs.assets }));
  ok('le aparece "Entrar" y el aviso de que solo ve', vs.enter && /sin iniciar sesión/.test(vs.notice) && vs.assets === null);
  ok('el visitante no puede cambiar nada', (await tryWrite(v)) === 'permission_denied');
  ok('el visitante ve las imágenes', (await imgWidth(v, pic.id)) === 40);
  const anon = await anonToken();
  ok('sin cuenta no escribe por la API', (await rest(anon, 'PATCH', `desks/${cDesk}/notes/hack`, { fields: { t: { stringValue: 'x' } } })) === 403);
  ok('sin cuenta no crea escritorios', (await rest(anon, 'PATCH', `desks/hackhackhack`, { fields: { owner: { stringValue: 'x' }, name: { stringValue: 'x' }, link: { stringValue: 'edit' }, people: { mapValue: {} } } })) === 403);
  ok('sin cuenta no sube imágenes', (await fetch('http://127.0.0.1:9199/storage/v1/object/archivos/' + 'a'.repeat(32), { method: 'POST', headers: { Authorization: 'Bearer ' + anon, apikey: 'sb_publishable_TEST', 'Content-Type': 'image/png' }, body: 'x' })).status === 403);
  await v.screenshot({ path: out('visitante.png') });
  await v.click('#shareBtn'); await v.waitForSelector('.spop'); await v.screenshot({ path: out('visitante-compartir.png') }); await v.keyboard.press('Escape');

  /* ---- Carlos shares with Ana, who can now edit ---- */
  await c.click('#shareBtn'); await c.waitForSelector('.spop #sh_em'); await c.screenshot({ path: out('compartir.png') });
  await c.fill('#sh_em', 'ana@test.com'); await c.selectOption('#sh_role', 'edit'); await c.click('#sh_add');
  ok('Ana pasa a poder editar sola (sin recargar a mano)', await a.waitForFunction(() => window.APP_SITE?.desk()?.role === 'edit' && document.querySelector('#appGate')?.hidden, null, { timeout: 15000 }).then(() => true, () => false));
  await c.waitForTimeout(600); await c.screenshot({ path: out('compartir-gente.png') });
  ok('aparece en la lista de Compartir', /ana@test\.com/.test(await c.textContent('.spop .sh-list')) && /Puede editar/.test(await c.textContent('.spop .sh-list')));
  await c.keyboard.press('Escape');
  await c.evaluate(async () => { const db = await claude.use('db'); window.__live = 'waiting'; db.collection('tickets').onSnapshot(s => { if (s.docs.some(d => d.data().title === 'Desde Ana')) window.__live = 'ok'; }); });
  await a.waitForTimeout(1500);
  await a.evaluate(async () => { const db = await claude.use('db'); await db.collection('tickets').add({ title: 'Desde Ana', at: Date.now() }); });
  ok('Carlos recibe en vivo lo que escribe Ana', await c.waitForFunction(() => window.__live === 'ok', null, { timeout: 8000 }).then(() => true, () => false));
  const shared = await a.evaluate(() => APP_SITE.shared());
  ok('a Ana le sale en su menú el escritorio de Carlos', shared.some(x => x.id === cDesk && x.role === 'edit'), JSON.stringify(shared));

  /* ---- where windows sit is shared ---- */
  await a.waitForTimeout(1000);
  const key = await c.$eval('.appb[data-note]', e => e.dataset.note);
  const box = await (await c.$(`.appb[data-note="${key}"]`)).boundingBox();
  await c.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await c.mouse.down();
  for (let i = 1; i <= 10; i++) await c.mouse.move(box.x + box.width / 2 + i * 15, box.y + box.height / 2 + i * 6);
  await c.mouse.up(); await c.waitForTimeout(2500);
  const cl = await c.$eval(`.appb[data-note="${key}"]`, e => e.style.left), al = await a.$eval(`.appb[data-note="${key}"]`, e => e.style.left).catch(() => 'no está');
  ok('Ana ve en vivo dónde Carlos movió una ventana', cl === al && cl !== '', cl + ' / ' + al);
  const lsKeys = await c.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('rdi:')));
  ok('lo guardado en el navegador va por escritorio', !lsKeys.includes('rdi:pos') && lsKeys.some(k => k.startsWith(`rdi:${cDesk}:`)), lsKeys.join(' '));

  /* ---- link "Nadie": the visitor is out, Ana (on the list) stays ---- */
  await c.evaluate(() => APP_SITE.setLink('none'));
  ok('con "Nadie entra", el visitante queda fuera', await gateSays(v, /Escritorio privado/));
  await v.screenshot({ path: out('visitante-fuera.png') });
  await a.waitForTimeout(1500);
  ok('Ana sigue pudiendo editar', await a.evaluate(() => APP_SITE.desk()?.role) === 'edit');

  /* ---- someone outside the team, with Google ---- */
  const m = await open(b, 'mallory@test.com', 'Mallory', URL0);
  ok('alguien de fuera no tiene escritorio propio', await gateSays(m, /todavía no tiene escritorio propio/));
  await m.goto(deskLink(cDesk));
  ok('y sin permiso no entra al de Carlos', await gateSays(m, /Sin acceso/));
  await m.screenshot({ path: out('gate-noaccess.png') });
  await c.evaluate(() => APP_SITE.setLink('view')); await m.reload();
  ok('con el link en "ver", entra a ver', await onDesk(m) && (await m.evaluate(() => APP_SITE.desk().role)) === 'view');
  await c.evaluate(() => APP_SITE.setPerson('mallory@test.com', 'edit'));
  ok('Carlos la agrega con "editar" y ya puede', await m.waitForFunction(() => window.APP_SITE?.desk()?.role === 'edit' && document.querySelector('#appGate')?.hidden, null, { timeout: 15000 }).then(() => true, () => false));
  await m.waitForTimeout(1500);
  const mw = await m.evaluate(async () => { const db = await claude.use('db'), me = await (await claude.use('user')).id(); const o = { me };
    try { await db.collection('tickets').add({ title: 'Desde fuera', at: Date.now() }); o.t = 'ok'; } catch (e) { o.t = e.code; }
    try { await db.collection('data/users/' + me).doc('r').set({ x: 1 }); o.p = 'ok'; } catch (e) { o.p = e.code; }
    try { const a = await claude.use('assets'); const up = await a.upload(new Blob(['hola'], { type: 'text/plain' })); o.up = up.id ? 'ok' : 'no'; } catch (e) { o.up = e.code; }
    return o; });
  ok('escribe, tiene su rincón privado y sube archivos', mw.t === 'ok' && mw.p === 'ok' && mw.up === 'ok' && /^g_/.test(mw.me), JSON.stringify(mw));
  const malTok = await googleToken('mallory@test.com');
  ok('pero no puede cambiar quién entra', (await rest(malTok, 'PATCH', `desks/${cDesk}?updateMask.fieldPaths=link`, { fields: { link: { stringValue: 'edit' } } })) === 403);
  ok('ni crearse un escritorio', (await rest(malTok, 'PATCH', `desks/malmalmalmal`, { fields: { owner: { stringValue: 'g_x' }, name: { stringValue: 'x' }, link: { stringValue: 'view' }, people: { mapValue: {} } } })) === 403);
  await c.evaluate(() => APP_SITE.setPerson('mallory@test.com', null));
  ok('Carlos la quita de la lista: vuelve a solo ver (el link dice "ver")', await m.waitForFunction(() => window.APP_SITE?.desk()?.role === 'view' && document.querySelector('#appGate')?.hidden, null, { timeout: 15000 }).then(() => true, () => false));
  await c.evaluate(() => APP_SITE.setLink('none'));
  ok('y con "Nadie entra" queda fuera', await gateSays(m, /Sin acceso/));

  /* ---- phone width ---- */
  await c.evaluate(() => APP_SITE.setLink('view'));
  const ph = await open(b, null, null, deskLink(cDesk), { viewport: { width: 390, height: 780 } });
  if (await onDesk(ph)){ await ph.waitForTimeout(2500); const over = await ph.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok('en el celular la barra cabe', over <= 0, 'sobra ' + over + 'px'); await ph.screenshot({ path: out('celular.png') }); }
  else ok('en el celular la barra cabe', false, 'no cargó');

  /* ---- sign out from Personalizar ---- */
  await c.evaluate(() => document.querySelector('#rCustom').click()); await c.waitForTimeout(500);
  const hasOut = await c.$('text=Cerrar sesión'); ok('Personalizar muestra Cerrar sesión', !!hasOut);
  if (hasOut){ await hasOut.click(); ok('cerrar sesión regresa a la pantalla de entrar (no entra como visitante)', await gateSays(c, /Entrar con Google/) && !(await c.evaluate(() => /[?&]d=/.test(location.search)))); }
  /* and signing in again goes straight back to his desk */
  await c.evaluate(() => window.__emuSignIn('carlos@test.com', 'Carlos'));
  ok('al volver a entrar llega a su escritorio', await onDesk(c) && new URL(c.url()).searchParams.get('d') === cDesk, c.url());

  for (const [n, p] of [['carlos', c], ['ana', a], ['visitante', v], ['mallory', m]]){
    const l = p.logs.filter(x => !/fondo-bosque|ERR_TUNNEL|fonts\.g|permission|Missing or insufficient|ERR_CONNECTION|Failed to load resource/.test(x));
    if (l.length) res.push(`  logs ${n}: ` + l.slice(0, 6).join(' | '));
  }
  console.log(res.join('\n')); console.log(res.filter(x => x.startsWith('PASS')).length + '/' + res.filter(x => /^(PASS|FAIL)/.test(x)).length);
  await b.close();
})().catch(e => { console.log(res.join("\n")); console.error(e); for (const p of (global.__pages || [])) console.log("logs:", p.logs.slice(0, 8).join(" | ")); process.exit(1); });
