/* The board from before the desks (at the top of Firestore) becomes the team owner's desk the first time
   they come in; the rest of the team keeps editing it, and their private things come along. */
const { chromium } = require('playwright'); const { execSync } = require('child_process');
const URL0 = 'http://127.0.0.1:5173/?emu=1', FS = 'http://127.0.0.1:8080/v1/projects/demo-klox/databases/(default)/documents';
const res = []; const ok = (n, c, x) => res.push((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : ''));
const get = async path => (await fetch(`${FS}/${path}`, { headers: { Authorization: 'Bearer owner' } })).json();
const put = (path, fields) => fetch(`${FS}/${path}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
const S = v => ({ stringValue: v }), N = v => ({ doubleValue: v }), M = f => ({ mapValue: { fields: f } });
async function signIn(b, email, name, before){
  const p = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage(); p.logs = [];
  p.on('pageerror', e => p.logs.push('PAGEERR ' + e.message));
  await p.goto(URL0); await p.waitForSelector('#appGate button', { timeout: 15000 });
  if (before) await p.evaluate(before);
  await p.evaluate(([e, n]) => window.__emuSignIn(e, n), [email, name]);
  await p.waitForFunction(() => document.querySelector('#appGate')?.hidden && window.APP_SITE?.desk(), null, { timeout: 20000 });
  return p;
}
(async () => {
  execSync('sh ' + __dirname + '/seed.sh');
  const now = Date.now();
  await put('notes/n1', { title: S('Nota vieja'), createdBy: S('uCARLOS'), createdAt: N(now), updatedAt: N(now), order: N(1) });
  await put('tickets/t1', { title: S('Bug viejo'), at: N(now) });
  await put('data/users/uCARLOS/desk', { bubbles: M({}), at: N(now) });
  await put('data/users/uCARLOS/r1', { text: S('recordatorio de Carlos') });
  await put('data/users/uANA/r2', { text: S('recordatorio de Ana') });
  await put('data/users/uANA/stk', { items: M({ s1: M({ t: S('note'), text: S('post-it de Ana'), x: N(.3), y: N(.3), w: N(170), h: N(130), z: N(1) }) }), at: N(now) });
  const b = await chromium.launch();

  const c = await signIn(b, 'carlos@test.com', 'Carlos', () => localStorage.setItem('rdi:pos', JSON.stringify({ n1: { x: .31, y: .42 } })));
  await c.waitForTimeout(3500);
  const cd = new URL(c.url()).searchParams.get('d'), dk = await get('desks/' + cd);
  ok('el tablero de antes es ahora el escritorio de Carlos', dk.fields?.legacy?.booleanValue === true && dk.fields?.owner?.stringValue === 'uCARLOS', cd);
  ok('la otra persona puede editarlo', dk.fields?.people?.mapValue?.fields?.['ana@test.com']?.stringValue === 'edit');
  ok('y se le avisa en su menú', (await get(`shares/ana@test.com/desks/${cd}`)).fields?.role?.stringValue === 'edit');
  ok('notas y reportes pasaron', !!(await get(`desks/${cd}/notes/n1`)).fields && !!(await get(`desks/${cd}/tickets/t1`)).fields);
  ok('lo privado de Carlos pasó a su rincón', !!(await get(`desks/${cd}/priv_uCARLOS/r1`)).fields && !!(await get(`desks/${cd}/space/desk`)).fields);
  const lay = await get(`desks/${cd}/space/layout`);
  ok('el acomodo de su navegador pasó al escritorio', lay.fields?.pos?.mapValue?.fields?.n1?.mapValue?.fields?.x?.doubleValue === .31, JSON.stringify(lay.fields?.pos || lay.error).slice(0, 100));
  ok('se ve la nota vieja', await c.$('.appb[data-note="n1"]').then(Boolean));
  const tok = await (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=fake-api-key', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ postBody: 'id_token=' + encodeURIComponent(JSON.stringify({ sub: 'g-carlos@test.com', email: 'carlos@test.com', email_verified: true })) + '&providerId=google.com', requestUri: 'http://localhost', returnSecureToken: true }) })).json();
  ok('el tablero de antes ya no se cambia', (await fetch(`${FS}/notes/x`, { method: 'PATCH', headers: { Authorization: 'Bearer ' + tok.idToken, 'Content-Type': 'application/json' }, body: '{"fields":{}}' })).status === 403);

  const a = await signIn(b, 'ana@test.com', 'Ana'); await a.waitForTimeout(2000);
  const ad = new URL(a.url()).searchParams.get('d');
  ok('Ana llega a su propio escritorio', ad && ad !== cd);
  const sh = await a.evaluate(() => APP_SITE.shared());
  ok('y en su menú está el de Carlos', sh.some(x => x.id === cd && x.name === 'Escritorio de Carlos'), JSON.stringify(sh));
  await a.click('#deskBtn'); await a.waitForSelector('.menu'); await a.screenshot({ path: __dirname + '/out/menu-escritorios.png' });
  await a.click('.menu >> text=Escritorio de Carlos');
  await a.waitForFunction(id => new URL(location.href).searchParams.get('d') === id && document.querySelector('#appGate')?.hidden && window.APP_SITE?.desk(), cd, { timeout: 20000 });
  ok('Ana entra al de Carlos y puede editar', (await a.evaluate(() => APP_SITE.desk().role)) === 'edit');
  await a.waitForTimeout(2500);
  ok('sus recordatorios privados la siguen ahí', !!(await get(`desks/${cd}/priv_uANA/r2`)).fields);
  const st = await get(`desks/${ad}/space/stk`);
  ok('y sus post-its pasan a su propio escritorio', !!st.fields?.items?.mapValue?.fields?.s1, JSON.stringify(st.fields || st.error).slice(0, 80));
  await a.click('#deskBtn'); await a.waitForSelector('.menu');
  ok('el menú ofrece regresar a "Mi escritorio"', await a.$('.menu >> text=Mi escritorio').then(Boolean));
  for (const [n, p] of [['carlos', c], ['ana', a]]) if (p.logs.length) res.push(`  logs ${n}: ` + p.logs.slice(0, 6).join(' | '));
  console.log(res.join('\n')); console.log(res.filter(x => x.startsWith('PASS')).length + '/' + res.filter(x => /^(PASS|FAIL)/.test(x)).length);
  await b.close();
})().catch(e => { console.log(res.join('\n')); console.error(e); process.exit(1); });
