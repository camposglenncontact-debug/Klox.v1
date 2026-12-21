/* Runs the page outside claude.ai: the same window.claude.use(...) the page already calls, but backed by
   Google sign-in + Firestore (data), Supabase Storage (pictures and videos) and the Google Sheets API.
   Every person on the team has their own desk ("escritorio"); the page only ever sees one desk, the one in
   the link (?d=<desk id>), and this file maps its paths into desks/<id>/... and applies who may see or edit it.
   Classic script, loaded before the page so `window.claude` exists when the page starts. */
(function(){
  'use strict';
  const CFG = window.APP_CONFIG || {};
  const EMU = /[?&]emu=1\b/.test(location.search);
  const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
  const base = new URL('.', document.baseURI);
  let FB = null, AUTH = null, FS = null;
  /* ME = {uid, anon, email, member, teamOwner, id, name, photo}; D = the open desk {id, owner, name, link, people, role, ...} */
  let ME = null, D = null;

  /* ---------- small helpers ---------- */
  const err = (code, message, extra) => Object.assign(new Error(message || code), { code }, extra || {});
  function mapErr(e){
    const c = String(e && e.code || '');
    if (c.includes('permission-denied')) return err('permission_denied', 'No tienes permiso para esto.');
    if (c.includes('resource-exhausted')) return err('quota_exceeded', 'Se llegó al límite gratis de hoy.');
    if (c.includes('invalid-argument')) return err('invalid_argument', e.message);
    if (c.includes('unauthenticated')) return err('unauthenticated', 'Tu sesión terminó. Vuelve a entrar.');
    return err('unavailable', (e && e.message) || 'Sin conexión.', { retryable: true });
  }
  const isPlain = v => v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
  /* the page writes null to say "take this away" when it merges; Firestore needs deleteField() for that */
  function forMerge(v){
    if (v === null) return FB.deleteField();
    if (!isPlain(v)) return v;
    const o = {}; for (const k in v) if (v[k] !== undefined) o[k] = forMerge(v[k]); return o;
  }
  const hex32 = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  const AZ = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const newDeskId = () => [...crypto.getRandomValues(new Uint8Array(20))].map(b => AZ[b % AZ.length]).join('');
  const newMemberId = () => 'u_' + [...crypto.getRandomValues(new Uint8Array(22))].map(b => AZ[b % AZ.length]).join('');
  const colorOf = s => { let h = 0; for (const ch of String(s || '')) h = (h * 31 + ch.codePointAt(0)) >>> 0; return `hsl(${h % 360} 55% 48%)`; };
  function initialAvatar(name, color){
    const ch = ([...String(name || '?').trim()][0] || '?').toUpperCase().replace(/[<&>"']/g, '');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="32" fill="${color}"/><text x="32" y="41" font-family="system-ui,sans-serif" font-size="28" font-weight="600" fill="#fff" text-anchor="middle">${ch}</text></svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  const ls = {
    get(k, d){ try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  };
  const firstName = s => String(s || '').trim().split(/\s+/)[0] || '';

  /* ---------- which desk: ?d=<id> in the link, or your own one ---------- */
  const DESK_RE = /^[A-Za-z0-9_-]{6,40}$/;
  const deskUrl = id => { const u = new URL(location.href); u.searchParams.set('d', id); u.hash = ''; return u.href; };
  const shareUrl = id => { const u = new URL('.', location.href); u.search = ''; u.searchParams.set('d', id); if (EMU) u.searchParams.set('emu', '1'); return u.href; };
  let DESK = new URLSearchParams(location.search).get('d');
  if (DESK && !DESK_RE.test(DESK)) DESK = null;
  const LINKED = !!DESK;                            // opened with a desk link (may look without an account)
  if (!DESK){ const mine = ls.get('klox:myDesk', null); if (mine && DESK_RE.test(mine)) DESK = mine; }

  /* desk paths: the page asks for "notes", "data/users/<id>/stk"…; they live under desks/<desk>/ */
  const SPACE = new Set(['desk', 'stk']);           // arrangement of the desk: bubbles and desk post-its (shared)
  const privCol = uid => 'priv_' + uid;             // each person's private corner in this desk
  function mapDoc(path){
    const p = String(path).split('/').filter(Boolean);
    if (p[0] === 'data' && p[1] === 'users' && p.length === 4) return SPACE.has(p[3]) ? `desks/${DESK}/space/${p[3]}` : `desks/${DESK}/${privCol(p[2])}/${p[3]}`;
    if (p[0] === 'data' && p[1] === 'users' && p.length > 4) return `desks/${DESK}/${privCol(p[2])}/${p.slice(3).join('/')}`;
    return `desks/${DESK}/${p.join('/')}`;
  }
  function mapCol(path){
    const p = String(path).split('/').filter(Boolean);
    if (p[0] === 'data' && p[1] === 'users' && p.length >= 3) return `desks/${DESK}/${privCol(p[2])}` + (p.length > 3 ? '/' + p.slice(3).join('/') : '');
    return `desks/${DESK}/${p.join('/')}`;
  }
  const userCorner = path => { const p = String(path).split('/').filter(Boolean); return p[0] === 'data' && p[1] === 'users' && p.length === 3 ? p[2] : null; };

  /* ---------- sign-in screen ---------- */
  let gate = null, gateWant = null;
  function showGate(kind, detail){
    if (!document.body){ // before the page is parsed: show only the latest state once it is
      if (!gateWant) document.addEventListener('DOMContentLoaded', () => { const w = gateWant; gateWant = null; if (w) showGate(...w); }, { once: true });
      gateWant = [kind, detail]; return;
    }
    gateWant = null;
    if (!gate){
      gate = document.createElement('div'); gate.id = 'appGate';
      const st = document.createElement('style');
      st.textContent = `#appGate{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:16px;background:rgba(12,14,18,.38);-webkit-backdrop-filter:blur(18px) saturate(140%);backdrop-filter:blur(18px) saturate(140%);font:15px/1.45 Ubuntu,system-ui,sans-serif;color:#1d2126}
#appGate .gc{width:min(380px,100%);border-radius:24px;padding:26px 24px 22px;background:rgba(250,251,250,.86);border:1px solid rgba(255,255,255,.7);box-shadow:0 30px 70px rgba(0,0,0,.35);text-align:center}
#appGate h1{margin:0 0 6px;font-size:21px;font-weight:600}
#appGate p{margin:0 0 18px;color:#4b5259}
#appGate button{display:inline-flex;align-items:center;justify-content:center;gap:10px;width:100%;height:46px;border-radius:14px;border:1px solid rgba(0,0,0,.12);background:#fff;color:#1d2126;font:600 15px Ubuntu,system-ui,sans-serif;cursor:pointer}
#appGate button+button{margin-top:8px}
#appGate button:hover{background:#f3f5f4}
#appGate button:focus-visible{outline:2px solid #3b82f6;outline-offset:2px}
#appGate .alt{background:transparent;border-color:transparent;color:#4b5259;font-weight:500;height:36px}
#appGate .who{font-size:13px;color:#6b7177;margin:-8px 0 16px;word-break:break-all}
#appGate .who:last-child{margin:14px 0 0}
@media (prefers-color-scheme:dark){#appGate .gc{background:rgba(30,33,37,.9);border-color:rgba(255,255,255,.12);color:#eef0f1}#appGate p,#appGate .alt,#appGate .who{color:#b5bcc2}#appGate button{background:#2a2e33;color:#eef0f1;border-color:rgba(255,255,255,.14)}#appGate button:hover{background:#33383e}#appGate .alt{background:transparent;border-color:transparent}}`;
      gate.append(st, Object.assign(document.createElement('div'), { className: 'gc' }));
      document.body.append(gate);
    }
    const card = gate.querySelector('.gc'); card.replaceChildren();
    const el = (tag, props) => Object.assign(document.createElement(tag), props || {});
    const h1 = el('h1', { textContent: CFG.appName || 'Reporte de Incidencias' });
    const p = el('p');
    const g = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
    const googleBtn = (label) => { const b = el('button', { type: 'button' }); b.innerHTML = g; b.append(document.createTextNode(label || 'Entrar con Google')); b.onclick = () => signIn().catch(e => showGate('signin-error', e)); return b; };
    const who = text => el('div', { className: 'who', textContent: text || '' });
    const btn = (label, run, alt) => el('button', { type: 'button', textContent: label, onclick: run, className: alt ? 'alt' : '' });
    const myDeskBtn = () => (ME && ME.member && ME.myDesk && ME.myDesk !== DESK) ? btn('Ir a mi escritorio', () => location.assign(deskUrl(ME.myDesk)), true) : null;
    if (kind === 'signin'){
      p.textContent = 'Entra con tu cuenta de Google para ver y editar tu escritorio.';
      card.append(h1, p, googleBtn());
      if (detail) card.append(who(detail));
    } else if (kind === 'signin-error'){
      const c = String(detail && detail.code || '');
      showGate(DESK ? 'private' : 'signin', c.includes('popup-closed') || c.includes('cancelled-popup') ? '' : c.includes('popup-blocked') ? 'El navegador bloqueó la ventana de Google. Permite ventanas emergentes para este sitio e inténtalo otra vez.' : 'No se pudo entrar: ' + (detail && detail.message || c));
      return;
    } else if (kind === 'loading'){
      p.textContent = 'Cargando…'; card.append(h1, p);
    } else if (kind === 'private'){
      h1.textContent = 'Escritorio privado';
      p.textContent = 'Este escritorio no está abierto a cualquiera con el link. Si te invitaron, entra con la cuenta de Google que te agregaron.';
      card.append(h1, p, googleBtn());
      if (detail) card.append(who(detail));
    } else if (kind === 'no-desk-access'){
      h1.textContent = 'Sin acceso';
      p.textContent = 'Tu cuenta no tiene acceso a este escritorio. Pídele a su dueño que te agregue con este correo:';
      card.append(h1, p, who(detail), btn('Entrar con otra cuenta', () => switchAccount()));
      const mine = myDeskBtn(); if (mine) card.append(mine);
    } else if (kind === 'no-desk'){
      p.textContent = 'Tu cuenta todavía no tiene escritorio propio. Abre el link de un escritorio que te hayan compartido.';
      card.append(h1, p, who(detail), btn('Entrar con otra cuenta', () => switchAccount()));
    } else if (kind === 'offline'){
      p.textContent = 'No se pudo conectar. Revisa tu internet y vuelve a intentarlo.';
      card.append(h1, p, btn('Reintentar', () => location.reload()));
      if (detail) card.append(who(String(detail)));
    }
    gate.hidden = false;
    setTimeout(() => card.querySelector('button')?.focus(), 30);
  }
  const hideGate = () => { gateWant = null; if (gate) gate.hidden = true; };

  /* ---------- Firebase ---------- */
  let fbP = null;
  function loadFirebase(){
    return fbP || (fbP = import(new URL('web/fb.js', base).href).then(fb => {
      FB = fb;
      const app = fb.initializeApp(CFG.firebase);
      AUTH = fb.getAuth(app);
      let cache;
      try { cache = fb.persistentLocalCache({ tabManager: fb.persistentMultipleTabManager() }); } catch { cache = fb.memoryLocalCache(); }
      FS = fb.initializeFirestore(app, { localCache: cache, ignoreUndefinedProperties: true });
      if (EMU){ fb.connectAuthEmulator(AUTH, 'http://127.0.0.1:9099', { disableWarnings: true }); fb.connectFirestoreEmulator(FS, '127.0.0.1', 8080); }
      return fb;
    }));
  }
  function googleProvider(withSheets){
    const p = new FB.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    if (withSheets) p.addScope(SHEETS_SCOPE);
    return p;
  }
  async function signIn(){
    if (!FB) await loadFirebase(); // no extra wait when ready, so the browser lets the Google window open
    await FB.signInWithPopup(AUTH, googleProvider(false));
  }
  async function switchAccount(){ try { sessionStorage.removeItem('gsheets'); } catch {} await FB.signOut(AUTH); location.reload(); }
  const ref = path => FB.doc(FS, path);

  /* ---------- who is signed in, and which desk they are on ---------- */
  let sessionResolve, sessionP = new Promise(r => sessionResolve = r);
  async function startSession(user){
    showGate('loading');
    const anon = !!user.isAnonymous, email = anon ? '' : String(user.email || '').toLowerCase();
    let entry = null;
    if (!anon){
      try { const s = await FB.getDoc(ref('members/' + email)); entry = s.exists() ? s.data() : null; }
      catch (e){ if (!String(e.code || '').includes('permission-denied')){ showGate('offline', e.message); return; } }
    }
    const member = !!(entry && typeof entry.id === 'string' && entry.id);
    ME = { uid: user.uid, anon, email, member, teamOwner: member && entry.owner === true,
      id: member ? entry.id : (anon ? 'a_' : 'g_') + user.uid,
      name: anon ? 'Visitante' : (user.displayName || email.split('@')[0]), photo: anon ? '' : (user.photoURL || ''), myDesk: null };
    if (!anon) FB.setDoc(ref('profiles/' + ME.id), { name: ME.name, avatarUrl: ME.photo, at: Date.now() }, { merge: true }).catch(() => {});
    try {
      if (member){
        ME.myDesk = await myDesk();
        ls.set('klox:myDesk', ME.myDesk);
        if (!DESK){ location.replace(deskUrl(ME.myDesk) + location.hash); return; } // the page keeps its local copies per desk
        if (!LINKED) history.replaceState(null, '', deskUrl(DESK) + location.hash);
      }
    } catch (e){ showGate('offline', e.message); return; }
    if (!DESK){ showGate(anon ? 'signin' : 'no-desk', email); return; }
    /* the desk itself: who owns it and who may see or change it */
    let snap = null;
    try { snap = await FB.getDoc(ref('desks/' + DESK)); }
    catch (e){ if (!String(e.code || '').includes('permission-denied')){ showGate('offline', e.message); return; } }
    if (!snap || !snap.exists()){ showGate(anon ? 'private' : 'no-desk-access', email); return; }
    setDesk(snap.data());
    rememberDesk();
    FB.onSnapshot(ref('desks/' + DESK), s => {
      if (!s.exists()) return;
      const was = D.role; setDesk(s.data());
      if (D.role !== was){ location.reload(); return; }   // someone changed what you may do here
      rememberDesk();
      deskListeners.forEach(f => { try { f(siteDesk()); } catch {} });
    }, () => location.reload());
    if (D.legacy && member) moveMyLegacyCorner().catch(() => {});
    watchProfiles();
    await Promise.all([blobWorker(), layoutFirst(), watchHidden()]);
    if (/^#importar\b/.test(location.hash)){ importer(); return; } // the board waits until the import is done
    hideGate();
    sessionResolve(ME);
    watchRemoteTasks();
  }
  function roleIn(k){
    if (!k) return 'none';
    if (ME.member && k.owner === ME.id) return 'owner';
    const p = (!ME.anon && k.people && k.people[ME.email]) || 'none';
    if (!ME.anon && (p === 'edit' || k.link === 'edit')) return 'edit';
    if (!ME.anon && p === 'task') return 'task';   // sees everything, only moves along what is assigned to them
    if (k.link === 'view' || k.link === 'edit' || p === 'view') return 'view';
    return 'none';
  }
  function setDesk(k){
    D = { id: DESK, owner: k.owner, ownerName: k.ownerName || '', name: k.name || 'Escritorio', link: ['none', 'view', 'edit'].includes(k.link) ? k.link : 'none',
      people: isPlain(k.people) ? { ...k.people } : {}, legacy: k.legacy === true, role: roleIn(k) };
  }
  const canEdit = () => !!D && (D.role === 'owner' || D.role === 'edit');
  function rememberDesk(){
    const r = ls.get('klox:recent', []).filter(x => x && x.id !== DESK && DESK_RE.test(x.id));
    r.unshift({ id: DESK, name: D.name, at: Date.now() }); ls.set('klox:recent', r.slice(0, 12));
  }

  /* your own desk: made the first time; the team owner's first desk takes the board from before the desks */
  async function myDesk(){
    const home = await FB.getDoc(ref('homes/' + ME.id));
    if (home.exists() && DESK_RE.test(home.data().desk || '')) return home.data().desk;
    const id = newDeskId(), people = {};
    let legacy = false;
    if (ME.teamOwner){
      try { legacy = !(await FB.getDocs(FB.collection(FS, 'notes'))).empty; } catch {}
      if (legacy){ try { (await FB.getDocs(FB.collection(FS, 'members'))).docs.forEach(m => { if (m.id !== ME.email) people[m.id] = 'edit'; }); } catch {} }
    }
    const name = 'Escritorio de ' + (firstName(ME.name) || 'tu equipo');
    await FB.setDoc(ref('desks/' + id), { owner: ME.id, ownerName: firstName(ME.name), name, link: 'view', people, legacy, at: Date.now() });
    for (const e in people) await shareNote(id, e, people[e], name, firstName(ME.name));
    if (legacy) await moveLegacyBoard(id);
    await FB.setDoc(ref('homes/' + ME.id), { desk: id, at: Date.now() });
    return id;
  }
  const LOCAL_GLOBAL = /^(prefs3|prefs4|hintSeen2)$/;   // the page's local keys that are the same on every desk
  const SHARED = ['tickets','comments','links','events','meta','requests','messages','sheets','canvas','venns','ties','groups','notes','blocks','team'];
  const DESK_COLS = [...SHARED, 'styles', 'flows'];   // what a desk holds today (the board from before the desks had no style guides or flowcharts)
  async function commitAll(writes){ for (let i = 0; i < writes.length; i += 400){ const b = FB.writeBatch(FS); writes.slice(i, i + 400).forEach(([p, d]) => b.set(ref(p), d)); await b.commit(); } }
  async function moveLegacyBoard(id){
    const w = [];
    for (const c of SHARED){ const s = await FB.getDocs(FB.collection(FS, c)); s.docs.forEach(d => w.push([`desks/${id}/${c}/${d.id}`, d.data()])); }
    const mine = await FB.getDocs(FB.collection(FS, 'data/users/' + ME.id));
    mine.docs.forEach(d => w.push([SPACE.has(d.id) ? `desks/${id}/space/${d.id}` : `desks/${id}/${privCol(ME.id)}/${d.id}`, d.data()]));
    const pos = ls.get('rdi:pos', null);                     // this browser's arrangement becomes the desk's
    if (isPlain(pos)) w.push([`desks/${id}/space/layout`, { pos, at: Date.now(), by: ME.id }]);
    for (const k of Object.keys(localStorage)){                // this browser's view settings come along too
      const rest = k.startsWith('rdi:') ? k.slice(4) : '';
      if (!rest || LOCAL_GLOBAL.test(rest) || /^([A-Za-z0-9]{20}|_):/.test(rest)) continue;
      if (localStorage.getItem('rdi:' + id + ':' + rest) == null) localStorage.setItem('rdi:' + id + ':' + rest, localStorage.getItem(k));
    }
    await commitAll(w);
  }
  /* on the desk that holds the old board, each person's private reminders come along the first time */
  async function moveMyLegacyCorner(){
    const flag = 'klox:legacyCorner:' + DESK + ':' + ME.id; if (ls.get(flag, false)) return;
    if (D.owner !== ME.id){
      const mine = await FB.getDocs(FB.collection(FS, 'data/users/' + ME.id));
      const w = mine.docs.filter(d => !SPACE.has(d.id)).map(d => [`desks/${DESK}/${privCol(ME.id)}/${d.id}`, d.data()]);
      /* your desk post-its from before go to your own desk, if it has none yet */
      const stk = mine.docs.find(d => d.id === 'stk');
      if (stk && ME.myDesk && !(await FB.getDoc(ref(`desks/${ME.myDesk}/space/stk`))).exists()) w.push([`desks/${ME.myDesk}/space/stk`, stk.data()]);
      if (w.length) await commitAll(w);
    }
    ls.set(flag, true);
  }

  /* ---------- profiles (names and photos) ---------- */
  const PROFILES = new Map(); let profUnsub = null, profReady = null; const profAsk = new Map();
  function watchProfiles(){
    if (profUnsub || !ME.member) return;   // the team reads them all; people from outside ask one by one
    let first; profReady = Promise.race([new Promise(r => first = r), new Promise(r => setTimeout(r, 4000))]);
    profUnsub = FB.onSnapshot(FB.collection(FS, 'profiles'), s => { s.docs.forEach(d => PROFILES.set(d.id, d.data())); first(); }, () => first());
  }
  function askProfile(id){
    if (PROFILES.has(id) || /^a_/.test(id)) return null;
    if (!profAsk.has(id)) profAsk.set(id, FB.getDoc(ref('profiles/' + id)).then(s => { if (s.exists()) PROFILES.set(id, s.data()); }, () => {}));
    return profAsk.get(id);
  }

  /* ---------- the desk's arrangement (where each window sits), shared by everyone on it ---------- */
  const LAYOUT = { api: null, got: false, known: {}, cur: null, dirty: new Set(), timer: 0, wait: null };
  const WIDE = () => innerWidth >= 720;              // phones keep their own arrangement (the desk's is made for big screens)
  const spot = v => v && Number.isFinite(v.x) && Number.isFinite(v.y) ? { x: Math.round(v.x * 1e4) / 1e4, y: Math.round(v.y * 1e4) / 1e4 } : null;
  const sameSpot = (a, b) => !!a && !!b && a.x === b.x && a.y === b.y;
  function layoutFirst(){
    return new Promise(res => {
      let done = false; const ok = () => { if (!done){ done = true; res(); } };
      setTimeout(ok, 4000);
      FB.onSnapshot(ref(`desks/${DESK}/space/layout`), s => {
        const pos = s.exists() && isPlain(s.data().pos) ? s.data().pos : {};
        const first = !LAYOUT.got; LAYOUT.got = true; LAYOUT.known = { ...pos };
        const take = {}; let n = 0;
        for (const k in pos) if (!LAYOUT.dirty.has(k) && spot(pos[k])){ take[k] = pos[k]; n++; }
        if (n) layoutApply(take);
        if (first && LAYOUT.cur) layoutSave(LAYOUT.cur);
        ok();
      }, () => { LAYOUT.got = true; ok(); });
    });
  }
  function layoutApply(pos){
    if (!WIDE()) return;
    if (!LAYOUT.api){ LAYOUT.wait = { ...(LAYOUT.wait || {}), ...pos }; return; }
    if (document.querySelector('.dragging')){ clearTimeout(LAYOUT.retry); LAYOUT.retry = setTimeout(() => layoutApply(pos), 800); return; }
    LAYOUT.api.apply(pos);
  }
  function layoutSave(pos){
    if (!isPlain(pos)) return;
    LAYOUT.cur = pos;
    if (!canEdit() || !LAYOUT.got || !WIDE()) return;
    for (const k in pos){ const v = spot(pos[k]); if (v && !sameSpot(v, LAYOUT.known[k])) LAYOUT.dirty.add(k); }
    if (!LAYOUT.dirty.size) return;
    clearTimeout(LAYOUT.timer);
    LAYOUT.timer = setTimeout(() => {
      const out = {};
      for (const k of LAYOUT.dirty){ const v = spot(LAYOUT.cur[k]); if (v){ out[k] = v; LAYOUT.known[k] = v; } }
      LAYOUT.dirty.clear();
      if (Object.keys(out).length) FB.setDoc(ref(`desks/${DESK}/space/layout`), { pos: out, at: Date.now(), by: ME.id }, { merge: true }).catch(() => {});
    }, 700);
  }

  /* ---------- pictures and videos: a service worker serves "_blob/<id>" from the private Supabase bucket ---------- */
  let swReg = null;
  async function blobWorker(){
    if (!('serviceWorker' in navigator)) return;
    try {
      swReg = await navigator.serviceWorker.register(new URL('sw.js', base).href);
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller)
        await Promise.race([new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })), new Promise(r => setTimeout(r, 4000))]);
      await sendToken();
    } catch (e){ console.warn('Sin service worker; las imágenes no van a cargar.', e); }
  }
  async function sendToken(){
    const sw = navigator.serviceWorker && (navigator.serviceWorker.controller || swReg?.active);
    if (!sw || !AUTH.currentUser) return;
    const token = await AUTH.currentUser.getIdToken();
    sw.postMessage({ type: 'token', token, url: CFG.supabase.url, key: CFG.supabase.key, bucket: CFG.supabase.bucket });
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.type === 'need-token') sendToken(); });

  /* ---------- hidden notes (the eye): only the desk's owner sees them ----------
     A hidden note and everything in it (tabs, cards, comments, links, events, sheets, canvas, Venn diagrams,
     style guides and its threads) lives in h_<collection> instead of <collection>. The rules let only the
     desk's owner read or write h_*, so nobody else's browser even receives it; the owner's page sees both, merged. */
  const HIDEABLE = ['notes', 'blocks', 'tickets', 'comments', 'links', 'events', 'ties', 'sheets', 'canvas', 'venns', 'styles', 'flows'];
  const BY_BLOCK = new Set(['sheets', 'canvas', 'venns', 'styles', 'flows']);   // one doc per tab, named by the tab's id
  const LEGACY_NOTE = 'incidencias', LEGACY_BLOCK = 'k-incidencias';     // cards from before tabs carry no blockId
  const HID = { on: false, docs: {}, pend: {}, subs: new Set(), max: { t: 0, e: 0 }, ready: null, maxSubs: new Set() };
  HIDEABLE.forEach(c => { HID.docs[c] = new Map(); HID.pend[c] = new Map(); });
  const ownerHere = () => !!D && D.role === 'owner' && !!ME && !ME.anon && ME.member;
  function isHid(col, id){ const p = HID.pend[col] && HID.pend[col].get(id); return p ? p.hidden : !!HID.docs[col] && HID.docs[col].has(id); }
  /* where the owner's write goes: with the note it belongs to */
  function goesHidden(col, id, data, full){
    if (isHid(col, id)) return true;
    if (BY_BLOCK.has(col)) return isHid('blocks', id);
    const d = isPlain(data) ? data : {};
    const has = k => typeof d[k] === 'string' && !!d[k];
    switch (col){
      case 'blocks': return has('noteId') && isHid('notes', d.noteId);
      case 'tickets': return (has('blockId') || full) && isHid('blocks', d.blockId || LEGACY_BLOCK);
      case 'events': return has('blockId') && isHid('blocks', d.blockId);
      case 'comments': return has('ticketId') && isHid('tickets', d.ticketId);
      case 'links': return (has('a') && isHid('tickets', d.a)) || (has('b') && isHid('tickets', d.b));
      case 'ties': return (has('a') && isHid('notes', d.a)) || (has('b') && isHid('notes', d.b));
    }
    return false;
  }
  /* the newest card and task numbers among hidden things, so nobody else repeats a BUG-### or TAREA-### */
  const numMax = list => list.reduce((m, d) => Math.max(m, Number(d && d.num) || 0), 0);   // list of doc data
  function watchHidden(){
    FB.onSnapshot(ref(`desks/${DESK}/meta/hidmax`), s => {
      const v = s.exists() ? s.data() : {}; HID.max = { t: Number(v.t) || 0, e: Number(v.e) || 0 };
      HID.maxSubs.forEach(f => { try { f(); } catch {} });
    }, () => {});
    if (!ownerHere()) return Promise.resolve();
    HID.on = true;
    let left = HIDEABLE.length, first;
    const p = new Promise(r => first = r);
    HIDEABLE.forEach(c => {
      let got = false; const once = () => { if (!got){ got = true; if (--left === 0) first(); } };
      FB.onSnapshot(FB.collection(FS, `desks/${DESK}/h_${c}`), s => {
        const m = new Map(); s.docs.forEach(d => m.set(d.id, snapOf(d))); HID.docs[c] = m; once();
        if (c === 'tickets' || c === 'events') bumpMax();
        HID.subs.forEach(f => { try { f(c); } catch {} });
      }, () => once());
    });
    return Promise.race([p, new Promise(r => setTimeout(r, 5000))]);
  }
  function bumpMax(){
    const t = numMax([...HID.docs.tickets.values()].map(d => d.data())), e = numMax([...HID.docs.events.values()].map(d => d.data()));
    if (t > HID.max.t || e > HID.max.e){
      HID.max = { t: Math.max(t, HID.max.t), e: Math.max(e, HID.max.e) };
      FB.setDoc(ref(`desks/${DESK}/meta/hidmax`), { ...HID.max, at: Date.now() }, { merge: true }).catch(() => {});
    }
  }
  function mergedList(col, vis){
    const out = new Map();
    for (const d of vis) out.set(d.id, d);
    for (const [id, d] of HID.docs[col]) out.set(id, d);        // for a moment it can be in both places: same doc
    for (const [id, p] of HID.pend[col]) out.set(id, p.snap);   // on its way from one place to the other
    return listOf([...out.values()]);
  }
  /* a doc of the owner's that may live in either place */
  function routedDoc(col, id){
    const at = (data, full) => docApi(`desks/${DESK}/${goesHidden(col, id, data, full) ? 'h_' : ''}${col}/${id}`);
    const known = (data, d) => { if (d.path.includes('/h_') && !HID.docs[col].has(id)) HID.docs[col].set(id, { id, exists: true, data: () => data }); };
    return {
      id, path: `desks/${DESK}/${col}/${id}`,
      get: () => at().get(),
      set: data => { const d = at(data, true); known(data, d); return d.set(data); },
      update: data => at(data).update(data),
      delete: () => at().delete(),
      onSnapshot: (next, fail) => at().onSnapshot(next, fail)
    };
  }
  /* hide or show a note with everything in it, in one go when it fits in one batch */
  async function setNoteHidden(noteId, hide){
    if (!ownerHere()) throw err('permission_denied', 'Solo el dueño del escritorio puede ocultar notas.');
    const src = c => `desks/${DESK}/${hide ? '' : 'h_'}${c}`;
    const all = async c => { const s = await FB.getDocs(FB.collection(FS, src(c))); return s.docs.map(d => ({ id: d.id, data: d.data() })); };
    const moves = [];   // [col, id, data]
    try {
      const note = (await all('notes')).find(d => d.id === noteId);
      if (!note) throw err('not_found', hide ? 'Esa nota ya está oculta.' : 'Esa nota ya se ve.', { mine: true });
      if (hide) delete note.data.groupId;                   // a hidden note leaves its group
      moves.push(['notes', noteId, note.data]);
      const blocks = (await all('blocks')).filter(d => d.data.noteId === noteId);
      const bids = new Set(blocks.map(d => d.id)); if (noteId === LEGACY_NOTE) bids.add(LEGACY_BLOCK);
      blocks.forEach(d => moves.push(['blocks', d.id, d.data]));
      const tickets = (await all('tickets')).filter(d => bids.has(d.data.blockId || LEGACY_BLOCK));
      const tids = new Set(tickets.map(d => d.id));
      tickets.forEach(d => moves.push(['tickets', d.id, d.data]));
      (await all('comments')).filter(d => tids.has(d.data.ticketId)).forEach(d => moves.push(['comments', d.id, d.data]));
      (await all('events')).filter(d => bids.has(d.data.blockId)).forEach(d => moves.push(['events', d.id, d.data]));
      /* a link or thread stays hidden while either end is hidden */
      const stillHid = (c, x) => !!x && isHid(c, x) && !(c === 'tickets' ? tids.has(x) : x === noteId);
      (await all('links')).filter(d => tids.has(d.data.a) || tids.has(d.data.b))
        .filter(d => hide || !(stillHid('tickets', d.data.a) || stillHid('tickets', d.data.b))).forEach(d => moves.push(['links', d.id, d.data]));
      (await all('ties')).filter(d => d.data.a === noteId || d.data.b === noteId)
        .filter(d => hide || !(stillHid('notes', d.data.a) || stillHid('notes', d.data.b))).forEach(d => moves.push(['ties', d.id, d.data]));
      for (const c of BY_BLOCK) for (const b of bids){ const s = await FB.getDoc(ref(`${src(c)}/${b}`)); if (s.exists()) moves.push([c, b, s.data()]); }
    } catch (e){ throw e.mine ? e : hidErr(e); }
    /* show it right away on this screen; the database catches up */
    moves.forEach(([c, id, data]) => HID.pend[c].set(id, { hidden: hide, snap: { id, exists: true, data: () => data } }));
    const touched = new Set(moves.map(m => m[0]));
    const tell = () => touched.forEach(c => HID.subs.forEach(f => { try { f(c); } catch {} }));
    tell();
    let ok = false;
    try {
      const extra = [];
      if (hide){
        extra.push([`desks/${DESK}/meta/seed`, { v: 1, at: Date.now() }]);   // or everyone else gets a fresh copy of the first note
        const t = numMax(moves.filter(m => m[0] === 'tickets').map(m => m[2])), e = numMax(moves.filter(m => m[0] === 'events').map(m => m[2]));
        if (t > HID.max.t || e > HID.max.e) extra.push([`desks/${DESK}/meta/hidmax`, { t: Math.max(t, HID.max.t), e: Math.max(e, HID.max.e), at: Date.now() }]);
      }
      for (let i = 0; i < moves.length; i += 200){
        const b = FB.writeBatch(FS);
        if (i === 0) extra.forEach(([p, d]) => b.set(ref(p), d, { merge: true }));
        moves.slice(i, i + 200).forEach(([c, id, data]) => {
          b.set(ref(`desks/${DESK}/${hide ? 'h_' : ''}${c}/${id}`), data);
          b.delete(ref(`desks/${DESK}/${hide ? '' : 'h_'}${c}/${id}`));
        });
        await b.commit();
      }
      ok = true;
    } catch (e){ throw hidErr(e); }
    finally {
      moves.forEach(([c, id, data]) => {
        HID.pend[c].delete(id);
        if (ok && hide) HID.docs[c].set(id, { id, exists: true, data: () => data }); else if (ok) HID.docs[c].delete(id);
      });
      tell();
    }
    return { moved: moves.length };
  }
  function hidErr(e){
    const m = mapErr(e);
    return m.code === 'permission_denied' ? err('permission_denied', 'Para ocultar notas falta pegar las reglas nuevas en Firebase (Firestore → Reglas).') : m;
  }

  /* ---------- the namespaces the page asks for ---------- */
  function snapOf(d, id){ const data = d.exists() ? d.data() : undefined; return { id: id || d.id, exists: d.exists(), data: () => data }; }
  const deny = () => Promise.reject(err('permission_denied', 'Solo puedes ver este escritorio.'));
  const TASK_DOC = /^desks\/[^/]+\/(events|tickets)\/[^/]+$/;
  const mayWrite = path => canEdit() || (!ME.anon && path.startsWith(`desks/${DESK}/${privCol(ME.id)}/`))
    || (!!D && D.role === 'task' && !ME.anon && path.startsWith(`desks/${DESK}/`) && (TASK_DOC.test(path) || path === `desks/${DESK}/team/${ME.id}`));
  function docApi(path){
    const r = ref(path);
    return {
      id: r.id, path,
      get: () => FB.getDoc(r).then(s => snapOf(s), e => { throw mapErr(e); }),
      set: data => mayWrite(path) ? (grantOnWrite(path, data), FB.setDoc(r, JSON.parse(JSON.stringify(data))).catch(e => { throw mapErr(e); })) : deny(),
      update: data => mayWrite(path) ? (grantOnWrite(path, data), FB.setDoc(r, forMerge(data), { merge: true }).catch(e => { throw mapErr(e); })) : deny(),
      delete: () => mayWrite(path) ? FB.deleteDoc(r).catch(e => { throw mapErr(e); }) : deny(),
      onSnapshot: (next, fail) => FB.onSnapshot(r, s => next(snapOf(s)), e => fail && fail(mapErr(e)))
    };
  }
  const listOf = docs => ({ docs, size: docs.length, empty: !docs.length });

  /* ---------- messages between two people on the team live in dms/<id>: only the two read them, from any desk ---------- */
  const DM = { ids: new Set(), members: null, ok: true };
  const dmReady = () => !!ME && ME.member && !ME.anon;
  /* team ids → email (asked again when an id is not there: someone was just added) */
  async function memberIds(want){
    if (DM.members && (!want || DM.members.has(want))) return DM.members;
    try { const s = await FB.getDocs(FB.collection(FS, 'members')); DM.members = new Map(s.docs.map(d => [String(d.data().id || ''), d.id]).filter(x => x[0])); }
    catch { DM.members = DM.members || new Map(); }
    return DM.members;
  }
  /* on your desk, putting someone of the team in charge (or making them leader) gives them "Ver y sus tareas" if they had less */
  const GRANT = { subs: new Set(), busy: new Set() };
  async function ensureAccess(uid){
    if (!uid || !D || D.role !== 'owner' || !ME || uid === ME.id || GRANT.busy.has(uid)) return null;
    const email = (await memberIds(uid)).get(uid); if (!email) return null;
    if (['task', 'edit'].includes(D.people[email])) return null;
    GRANT.busy.add(uid);
    try {
      await setPeople({ ...D.people, [email]: 'task' }); await shareNote(DESK, email, 'task', D.name, D.ownerName);
      GRANT.subs.forEach(f => { try { f({ uid, email }); } catch {} }); return email;
    } catch (e){ GRANT.subs.forEach(f => { try { f({ uid, email, error: e.message || 'No se pudo dar el permiso.' }); } catch {} }); return null; }
    finally { GRANT.busy.delete(uid); }
  }
  const TASK_WHO = /^desks\/[^/]+\/(events|tickets)\/[^/]+$/;
  function grantOnWrite(path, data){
    if (!D || D.role !== 'owner' || !TASK_WHO.test(path) || !data) return;
    const w = typeof data.who === 'string' ? data.who : typeof data.assignee === 'string' ? data.assignee : null;
    if (w) ensureAccess(w);
  }
  function dmDoc(id){
    const r = ref('dms/' + id);
    return { id, path: 'dms/' + id,
      get: () => FB.getDoc(r).then(s => snapOf(s), e => { throw mapErr(e); }),
      set: data => FB.setDoc(r, JSON.parse(JSON.stringify(data))).catch(e => { throw mapErr(e); }),
      update: data => FB.setDoc(r, forMerge(data), { merge: true }).catch(e => { throw mapErr(e); }),
      delete: () => FB.deleteDoc(r).catch(e => { throw mapErr(e); }),
      onSnapshot: (next, fail) => FB.onSnapshot(r, s => next(snapOf(s)), e => fail && fail(mapErr(e))) };
  }
  function withDms(api, cref){
    const deskDoc = api.doc;
    api.doc = id => {
      const did = id || FB.doc(cref).id;
      if (DM.ids.has(did)) return dmDoc(did);
      const d = deskDoc(did);
      return { ...d, set: async data => {
        if (!(data && data.kind === 'dm' && (await memberIds()).has(data.to))) return d.set(data);
        DM.ids.add(did);
        try { return await dmDoc(did).set(data); }
        catch (e){   // the rules from this update are not pasted yet: it stays on the desk, as before
          DM.ids.delete(did);
          if (e.code === 'permission_denied' && mayWrite(d.path)){ DM.ok = false; return d.set(data); }
          throw e.code === 'permission_denied' ? err('permission_denied', 'Para escribirle a quien no está en tu escritorio falta pegar las reglas nuevas en Firebase (Firestore → Reglas).') : e;
        } } };
    };
    api.onSnapshot = (next, fail) => {
      const parts = { desk: null, to: [], from: [] };
      const emit = () => { if (parts.desk === null) return; const seen = new Set(), docs = [];
        for (const d of [...parts.to, ...parts.from, ...parts.desk]) if (!seen.has(d.id)){ seen.add(d.id); docs.push(d); }
        next(listOf(docs)); };
      const dms = k => FB.onSnapshot(FB.query(FB.collection(FS, 'dms'), FB.where(k, '==', ME.id)),
        s => { parts[k] = s.docs.map(d => { DM.ids.add(d.id); return snapOf(d); }); emit(); }, () => { DM.ok = false; parts[k] = []; emit(); });
      const subs = [FB.onSnapshot(cref, s => { parts.desk = s.docs.map(d => snapOf(d)); emit(); }, e => { if (parts.desk === null){ parts.desk = []; emit(); } fail && fail(mapErr(e)); }),
        dms('to'), dms('from')];
      return () => subs.forEach(u => u());
    };
    return api;
  }
  function colApi(path){
    const corner = userCorner(path);
    const fsPath = mapCol(path), cref = FB.collection(FS, fsPath);
    const col = String(path).split('/').filter(Boolean).join('/');
    if (!corner && HID.on && HIDEABLE.includes(col)) return ownerCol(col, cref);
    if (!corner && col === 'messages' && dmReady()) return withDms(colApiPlain(path, fsPath, cref, corner), cref);
    return colApiPlain(path, fsPath, cref, corner);
  }
  function colApiPlain(path, fsPath, cref, corner){
    const api = {
      id: cref.id, path,
      doc: id => { const did = id || FB.doc(cref).id; return docApi(corner ? mapDoc(`data/users/${corner}/${did}`) : `${fsPath}/${did}`); },
      add: async data => { const d = api.doc(); await d.set(data); return d; },
      get: async () => {
        try {
          const s = await FB.getDocs(cref); const docs = s.docs.map(d => snapOf(d));
          if (corner) for (const k of SPACE){ const x = await FB.getDoc(ref(`desks/${DESK}/space/${k}`)); if (x.exists()) docs.push(snapOf(x, k)); }
          return listOf(docs);
        } catch (e){ throw mapErr(e); }
      },
      onSnapshot: (next, fail) => {
        const onErr = e => fail && fail(mapErr(e));
        if (!corner) return FB.onSnapshot(cref, s => next(listOf(s.docs.map(d => snapOf(d)))), onErr);
        /* a person's corner = their private docs here + the desk's bubbles and post-its */
        const parts = { priv: null, desk: null, stk: null }; let ready = 0;
        const emit = () => { if (ready < 3) return; const docs = [...parts.priv]; for (const k of SPACE) if (parts[k]) docs.push(parts[k]); next(listOf(docs)); };
        const subs = [
          FB.onSnapshot(cref, s => { if (parts.priv === null) ready++; parts.priv = s.docs.map(d => snapOf(d)); emit(); }, e => { if (parts.priv === null){ ready++; parts.priv = []; emit(); } onErr(e); }),
          ...[...SPACE].map(k => FB.onSnapshot(ref(`desks/${DESK}/space/${k}`), s => { if (parts[k] === null) ready++; parts[k] = s.exists() ? snapOf(s, k) : false; emit(); }, e => { if (parts[k] === null){ ready++; parts[k] = false; emit(); } onErr(e); }))
        ];
        return () => subs.forEach(u => u());
      }
    };
    return api;
  }
  function ownerCol(col, cref){
    const api = {
      id: cref.id, path: col,
      doc: id => routedDoc(col, id || FB.doc(cref).id),
      add: async data => { const d = api.doc(); await d.set(data); return d; },
      get: async () => { try { const s = await FB.getDocs(cref); return mergedList(col, s.docs.map(d => snapOf(d))); } catch (e){ throw mapErr(e); } },
      onSnapshot: (next, fail) => {
        let vis = null;
        const emit = () => { if (vis) next(mergedList(col, vis)); };
        const mine = c => { if (c === col) emit(); };
        HID.subs.add(mine);
        const un = FB.onSnapshot(cref, s => { vis = s.docs.map(d => snapOf(d)); emit(); }, e => fail && fail(mapErr(e)));
        return () => { un(); HID.subs.delete(mine); };
      }
    };
    return api;
  }
  const db = {
    collection: colApi,
    doc: path => { const p = String(path).split('/').filter(Boolean); return HID.on && p.length === 2 && HIDEABLE.includes(p[0]) ? routedDoc(p[0], p[1]) : docApi(mapDoc(path)); }
  };

  const user = {
    me: async () => ({ id: ME.id, name: ME.name, avatarUrl: ME.photo || initialAvatar(ME.name, colorOf(ME.id)), color: colorOf(ME.id), email: ME.email || null, isOwner: D.role === 'owner', canEdit: canEdit() }),
    id: async () => ME.id,
    isOwner: async () => D.role === 'owner',
    canEdit: async () => D.role === 'owner',
    can: async cap => cap === 'data.write' ? canEdit() : null,
    profiles: async ids => {
      if (profReady) await profReady;
      await Promise.all((ids || []).map(askProfile).filter(Boolean));
      const out = {};
      for (const id of ids || []){
        const p = PROFILES.get(id) || (id === ME.id ? { name: ME.name, avatarUrl: ME.photo } : null);
        const color = colorOf(id), name = (p && p.name) || '';
        out[id] = { id, name, avatarUrl: (p && p.avatarUrl) || initialAvatar(name || '?', color), color, email: null, isMe: id === ME.id, guest: !/^u_/.test(id) };
      }
      return out;
    },
    search: async () => []
  };

  const SB = () => CFG.supabase || {};
  async function sbFetch(path, init){
    const token = await AUTH.currentUser.getIdToken();
    const r = await fetch(SB().url + '/storage/v1/' + path, { ...init, headers: { ...(init && init.headers || {}), Authorization: 'Bearer ' + token, apikey: SB().key } });
    if (!r.ok){
      let m = '', sc = ''; try { const j = await r.json(); m = j.message || j.error || ''; sc = String(j.statusCode || ''); } catch {}
      const code = r.status === 409 || sc === '409' || /already exists|Duplicate/i.test(m) ? 'already_exists'
        : r.status === 413 || sc === '413' ? 'too_large' : r.status === 403 || r.status === 401 || sc === '403' ? 'permission_denied' : 'upstream_error';
      throw err(code, m || ('Supabase ' + r.status));
    }
    return r;
  }
  async function putBlob(id, blob, type){
    await sbFetch(`object/${SB().bucket}/${id}`, { method: 'POST', body: blob, headers: { 'Content-Type': type, 'cache-control': '31536000', 'x-upsert': 'false' } });
  }
  const assets = {
    upload: async (blob, opts) => {
      if (!canEdit() || ME.anon) throw err('permission_denied', 'Solo puedes ver este escritorio.');
      const id = hex32(), type = blob.type || 'application/octet-stream';
      await putBlob(id, blob, type);
      return { id, url: '_blob/' + id, sizeBytes: blob.size, contentType: type };
    },
    delete: async id => { await sbFetch(`object/${SB().bucket}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: [id] }) }); },
    list: async () => ({ assets: [], usage: {} })
  };

  /* Google Sheets with the person's own Google account (asked only when they turn on live sync) */
  const GT = { token: '', exp: 0 };
  try { const s = JSON.parse(sessionStorage.getItem('gsheets') || 'null'); if (s && s.exp > Date.now() + 60000) Object.assign(GT, s); } catch {}
  async function connectSheets(){
    if (!FB) await loadFirebase();
    const res = await FB.reauthenticateWithPopup(AUTH.currentUser, googleProvider(true));
    const cred = FB.GoogleAuthProvider.credentialFromResult(res);
    if (!cred || !cred.accessToken) throw err('consent_required', 'Google no dio permiso para tus hojas.');
    GT.token = cred.accessToken; GT.exp = Date.now() + 55 * 60000;
    try { sessionStorage.setItem('gsheets', JSON.stringify(GT)); } catch {}
    return true;
  }
  async function sheets(path, init){
    if (!GT.token || GT.exp < Date.now()) throw err('needs_reauth', 'Conecta tu cuenta de Google para sincronizar.');
    const r = await fetch('https://sheets.googleapis.com/v4/spreadsheets/' + path, { ...init, headers: { ...(init && init.headers || {}), Authorization: 'Bearer ' + GT.token, 'Content-Type': 'application/json' } });
    if (r.status === 401){ GT.token = ''; throw err('needs_reauth', 'Tu conexión con Google venció.'); }
    if (!r.ok){ let m = ''; try { m = JSON.stringify((await r.json()).error || {}); } catch {} throw err(r.status >= 500 ? 'server_unavailable' : 'tool_error', `${r.status} ${m}`, { retryable: r.status >= 500 }); }
    return r.json();
  }
  const enc = s => encodeURIComponent(s);
  const TOOLS = {
    get_spreadsheet: i => sheets(`${enc(i.spreadsheetId)}?fields=${enc('sheets.properties(sheetId,title,index)')}`),
    get_values: i => sheets(`${enc(i.spreadsheetId)}/values/${enc(i.range)}?valueRenderOption=FORMATTED_VALUE`),
    update_values: i => sheets(`${enc(i.spreadsheetId)}/values/${enc(i.range)}?valueInputOption=RAW`, { method: 'PUT', body: JSON.stringify({ range: i.range, majorDimension: 'ROWS', values: i.values }) }),
    update_formulas: i => sheets(`${enc(i.spreadsheetId)}/values/${enc(i.range)}?valueInputOption=USER_ENTERED`, { method: 'PUT', body: JSON.stringify({ range: i.range, majorDimension: 'ROWS', values: i.formulas }) })
  };
  async function callTool(server, tool, input){
    const f = TOOLS[tool]; if (!f) throw err('tool_not_found', tool);
    return { payload: await f(input || {}) };
  }
  function watchTool(server, tool, input, handler, opts){
    let stop = false, t = 0;
    const every = Math.max(10000, (opts && opts.refetchInterval) || 30000);
    const tick = async () => {
      if (stop) return;
      try { const result = await callTool(server, tool, input); if (!stop) handler({ type: 'data', result }); }
      catch (e){ if (!stop) handler({ type: 'error', error: e }); }
      if (!stop) t = setTimeout(tick, every);
    };
    tick();
    return () => { stop = true; clearTimeout(t); };
  }
  const mcp = { callTool, watchTool, server: async () => ({}) };

  /* ---------- sharing: the page's Compartir button talks to these ---------- */
  const deskListeners = new Set();
  const siteDesk = () => D && { id: D.id, name: D.name, ownerName: D.ownerName, link: D.link, people: { ...D.people }, role: D.role,
    url: shareUrl(D.id), anon: !!ME?.anon, member: !!ME?.member, myDesk: ME?.myDesk || null, mine: D.role === 'owner' };
  const ownerOnly = () => (!D || D.role !== 'owner') ? err('permission_denied', 'Solo el dueño cambia quién entra.') : null;
  async function updateDesk(patch){
    const no = ownerOnly(); if (no) throw no;
    await FB.setDoc(ref('desks/' + DESK), { ...patch, at: Date.now() }, { merge: true }).catch(e => { throw mapErr(e); });
  }
  async function setPeople(people){
    const no = ownerOnly(); if (no) throw no;
    await FB.setDoc(ref('desks/' + DESK), { people, at: Date.now() }, { mergeFields: ['people', 'at'] }).catch(e => {
      const m = mapErr(e);   // "Ver y sus tareas" needs the rules from that update
      throw m.code === 'permission_denied' && Object.values(people).includes('task') ? err('permission_denied', 'Para "Ver y sus tareas" falta pegar las reglas nuevas en Firebase (Firestore → Reglas).') : m;
    });
  }
  /* shares/<email>/desks/<desk>: lets the invited person find the desk in their menu */
  function shareNote(deskId, email, role, name, ownerName){
    const r = ref(`shares/${email}/desks/${deskId}`);
    return (role ? FB.setDoc(r, { name: name || '', ownerName: ownerName || '', role, at: Date.now() }) : FB.deleteDoc(r)).catch(() => {});
  }
  async function sharedWithMe(){
    if (!ME || ME.anon || !ME.email) return [];
    try { const s = await FB.getDocs(FB.collection(FS, `shares/${ME.email}/desks`)); return s.docs.map(d => ({ id: d.id, ...d.data() })).filter(x => DESK_RE.test(x.id)); }
    catch { return []; }
  }
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  /* ---------- tasks assigned to you on other people's desks: they show in Mis pendientes on your own desk ---------- */
  const REMOTE = { on: false, sets: new Map(), subs: new Set() };
  function watchRemoteTasks(){
    if (REMOTE.on || !ME || ME.anon || !ME.member || !D || D.owner !== ME.id) return;
    REMOTE.on = true;
    const tell = () => REMOTE.subs.forEach(f => { try { f(); } catch {} });
    sharedWithMe().then(list => {
      for (const x of list){
        if (x.id === DESK || !['task', 'edit'].includes(x.role)) continue;
        const desk = { id: x.id, name: x.name || '', ownerName: x.ownerName || '', role: x.role };
        for (const [col, field] of [['events', 'who'], ['tickets', 'assignee']]){
          const q = FB.query(FB.collection(FS, `desks/${x.id}/${col}`), FB.where(field, '==', ME.id));
          FB.onSnapshot(q, s => { REMOTE.sets.set(x.id + '/' + col, { desk, col, docs: s.docs.map(d => ({ id: d.id, ...d.data() })) }); tell(); },
            () => { REMOTE.sets.delete(x.id + '/' + col); tell(); });
        }
      }
    });
  }
  function deskDb(id){
    if (!DESK_RE.test(String(id || ''))) throw err('invalid_argument', id);
    return { collection: c => ({ doc: i => ({
      update: data => FB.setDoc(ref(`desks/${id}/${c}/${i}`), forMerge(data), { merge: true }).catch(e => { throw mapErr(e); })
    }) }) };
  }

  /* ---------- import: one-time move of a board from claude.ai into your desk (open the site with #importar) ---------- */
  const MB = n => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';
  async function importer(){
    if (!document.body) await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
    showGate('loading'); const card = gate.querySelector('.gc'); card.replaceChildren();
    const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props || {}); e.append(...kids.filter(Boolean)); return e; };
    const title = el('h1', { textContent: 'Pasar notas de claude.ai' });
    const say = el('p'), list = el('div', { className: 'who' }), bar = el('progress', { max: 1, value: 0, hidden: true });
    bar.style.cssText = 'width:100%;height:8px;margin:4px 0 14px;accent-color:#3b82f6';
    const done = () => { history.replaceState(null, '', location.pathname + location.search); location.reload(); };
    const back = el('button', { type: 'button', className: 'alt', textContent: 'Ir al escritorio', onclick: done });
    card.append(title, say, bar, list);
    if (!ME.member || D.role !== 'owner'){ say.textContent = 'Solo puedes pasar notas a tu propio escritorio.'; card.append(back); return; }
    const file = el('input', { type: 'file', accept: '.klox', hidden: true });
    const pick = el('button', { type: 'button', textContent: 'Elegir archivo .klox', onclick: () => file.click() });
    say.textContent = 'Elige el archivo de migración (.klox). Trae notas, ventanas, tareas, hojas, canvas, post-its, imágenes y videos a tu escritorio.';
    card.append(file, pick, back);
    file.onchange = async () => {
      const f = file.files[0]; if (!f) return;
      let head, base;
      try {
        const top = await f.slice(0, 17).text();
        if (!top.startsWith('KLOX1\n')) throw new Error('no es un archivo .klox');
        const n = parseInt(top.slice(6, 16), 10); head = JSON.parse(await f.slice(17, 17 + n).text()); base = 17 + n;
      } catch (e){ say.textContent = 'No pude leer ese archivo: ' + e.message; return; }
      if (head.owner !== ME.id){ say.textContent = 'Este archivo es de otra cuenta: sus datos personales son de ' + head.owner + ' y tu acceso usa ' + ME.id + '. Revisa el id en members/' + ME.email + '.'; return; }
      const NAMES = { notes: 'notas', blocks: 'pestañas', tickets: 'reportes', comments: 'comentarios', links: 'enlaces', events: 'tareas', meta: 'ajustes', requests: 'permisos', messages: 'mensajes', sheets: 'hojas', canvas: 'canvas', venns: 'diagramas de Venn', styles: 'guías de estilo', flows: 'diagramas de flujo', ties: 'hilos', groups: 'grupos', team: 'equipo' };
      const per = {}; head.docs.forEach(d => { const c = d.path.startsWith('data/users/') ? 'tus cosas del escritorio' : NAMES[d.path.split('/')[0]] || d.path.split('/')[0]; per[c] = (per[c] || 0) + 1; });
      const bytes = head.assets.reduce((a, x) => a + x.size, 0);
      let existing = 0;
      try { existing = (await FB.getDocs(FB.collection(FS, `desks/${DESK}/notes`))).size; } catch {}
      say.textContent = `${head.docs.length} documentos y ${head.assets.length} archivos (${MB(bytes)}).` + (existing ? ` Tu escritorio ya tiene ${existing} nota${existing === 1 ? '' : 's'}: se quitan antes de pasar las de claude.ai.` : '');
      list.textContent = Object.entries(per).map(([k, v]) => `${k}: ${v}`).join(' · ');
      const go = el('button', { type: 'button', textContent: existing ? 'Reemplazar y pasar todo' : 'Pasar todo' });
      pick.replaceWith(go); back.hidden = true;
      go.onclick = async () => {
        go.disabled = true; bar.hidden = false; const steps = head.docs.length + bytes / 65536 + (existing ? 20 : 0) + head.members.length; let at = 0;
        const tick = (n, text) => { at += n; bar.value = Math.min(1, at / steps); if (text) say.textContent = text; };
        try {
          if (existing){
            tick(0, 'Quitando lo que había en tu escritorio…');
            for (const c of [...DESK_COLS.map(x => `desks/${DESK}/${x}`), ...HIDEABLE.map(x => `desks/${DESK}/h_${x}`), `desks/${DESK}/${privCol(ME.id)}`, `desks/${DESK}/space`]){
              const s = await FB.getDocs(FB.collection(FS, c));
              for (let i = 0; i < s.docs.length; i += 400){ const b = FB.writeBatch(FS); s.docs.slice(i, i + 400).forEach(d => b.delete(d.ref)); await b.commit(); }
              tick(20 / 30);
            }
          }
          for (const m of head.members){
            const r = ref('members/' + String(m.email).toLowerCase());
            if (!(await FB.getDoc(r)).exists() && ME.teamOwner) await FB.setDoc(r, { id: m.id, owner: m.owner === true });
            if (m.email && m.email !== ME.email) D.people[String(m.email).toLowerCase()] = D.people[String(m.email).toLowerCase()] || 'edit';
            tick(1, 'Dando acceso al equipo…');
          }
          if (head.members.length){ await setPeople(D.people); for (const e in D.people) await shareNote(DESK, e, D.people[e], D.name, D.ownerName); }
          for (let i = 0; i < head.docs.length; i += 400){
            const b = FB.writeBatch(FS), part = head.docs.slice(i, i + 400);
            part.forEach(d => b.set(ref(mapDoc(d.path)), d.data)); await b.commit();
            tick(part.length, `Notas y datos: ${Math.min(i + 400, head.docs.length)} de ${head.docs.length}`);
          }
          let k = 0;
          for (const a of head.assets){
            k++; tick(0, `Imágenes y videos: ${k} de ${head.assets.length} (${MB(a.size)})`);
            const blob = f.slice(base + a.offset, base + a.offset + a.size, a.type);
            for (let t = 0; ; t++){
              try { await putBlob(a.id, blob, a.type); break; }
              catch (e){ if (e.code === 'already_exists') break; if (t >= 2 || e.code === 'permission_denied' || e.code === 'too_large') throw Object.assign(e, { file: a.id }); await new Promise(r => setTimeout(r, 1500 * (t + 1))); }
            }
            tick(a.size / 65536);
          }
          bar.value = 1; say.textContent = `Listo: pasaron ${head.docs.length} documentos y ${head.assets.length} archivos.`; list.textContent = '';
          go.replaceWith(el('button', { type: 'button', textContent: 'Abrir el escritorio', onclick: done }));
        } catch (e){
          go.disabled = false; go.textContent = 'Reintentar';
          say.textContent = (e.file ? 'Se detuvo en el archivo ' + e.file + ': ' : 'Se detuvo: ') + (e.code === 'permission_denied' ? 'no hay permiso (revisa las reglas de ' + (e.file ? 'Supabase' : 'Firebase') + ').' : e.message || e.code);
        }
      };
    };
  }

  /* tests only: with ?emu=1 the page talks to local emulators, where a made-up Google account can sign in */
  if (EMU) window.__emuSignIn = async (email, name) => { await loadFirebase(); return FB.signInWithCredential(AUTH, FB.GoogleAuthProvider.credential(JSON.stringify({ sub: 'g-' + email, email, email_verified: true, name: name || email.split('@')[0] }))); };

  /* ---------- window.claude ---------- */
  const NSP = { db: () => db, user: () => user, assets: () => (SB().key && !ME.anon ? assets : null), mcp: () => (ME.anon ? null : mcp) };
  window.claude = Object.freeze({
    use(name){ const f = NSP[name]; return f ? sessionP.then(f) : Promise.resolve(null); }
  });
  /* for the page's own buttons (desk name, Compartir, sign out, connect Google Sheets) */
  window.APP_SITE = Object.freeze({
    standalone: true,
    ns: DESK || '_',                              // the page keeps its local copies per desk ('_' = before knowing which)
    signOut: async () => { await loadFirebase(); try { sessionStorage.removeItem('gsheets'); } catch {} await FB.signOut(AUTH); location.replace(new URL('.', location.href).href + (EMU ? '?emu=1' : '')); },
    signInGoogle: () => signIn().catch(e => { if (!/popup-closed|cancelled-popup/.test(String(e && e.code))) alertLike('No se pudo entrar: ' + (e.message || e.code)); }),
    connectSheets,
    sheetsReady: () => !!GT.token && GT.exp > Date.now(),
    email: () => ME && ME.email,
    anon: () => !!(ME && ME.anon),
    desk: () => siteDesk(),
    onDesk: f => { deskListeners.add(f); return () => deskListeners.delete(f); },
    setLink: mode => ['none', 'view', 'edit'].includes(mode) ? updateDesk({ link: mode }) : Promise.reject(err('invalid_argument', mode)),
    setPerson: async (email, role) => {
      const e = String(email || '').trim().toLowerCase();
      if (!EMAIL_RE.test(e)) throw err('invalid_argument', 'Ese correo no se ve bien.');
      if (e === ME.email) throw err('invalid_argument', 'Ese es tu propio correo.');
      const r = ['view', 'task', 'edit'].includes(role) ? role : null;
      const people = { ...D.people }; if (r) people[e] = r; else delete people[e];
      await setPeople(people);
      await shareNote(DESK, e, r, D.name, D.ownerName);
    },
    rename: async name => {
      const n = String(name || '').trim().slice(0, 60); if (!n || n === D.name) return;
      await updateDesk({ name: n });
      for (const e in D.people) await shareNote(DESK, e, D.people[e], n, D.ownerName);
      rememberDesk();
    },
    recent: () => ls.get('klox:recent', []).filter(x => x && DESK_RE.test(x.id || '')),
    shared: sharedWithMe,
    go: id => location.assign(deskUrl(id)),
    /* the team: who has a desk of their own here; only the team's owner adds or removes people */
    teamOwner: () => !!(ME && ME.teamOwner),
    taskRole: () => !!D && D.role === 'task',
    dmReady,
    ensureAccess: uid => ensureAccess(String(uid || '')),
    onGranted: f => { GRANT.subs.add(f); return () => GRANT.subs.delete(f); },
    /* [{desk:{id,name,ownerName,role}, col:'events'|'tickets', docs:[...]}] from the other desks */
    remoteTasks: () => [...REMOTE.sets.values()],
    onRemoteTasks: f => { REMOTE.subs.add(f); return () => REMOTE.subs.delete(f); },
    deskDb,
    /* everyone on the team, with the name and photo of who already came in (profiles/<id>, written on their first sign-in) */
    members: async () => {
      if (!ME || !ME.member) return [];
      const s = await FB.getDocs(FB.collection(FS, 'members')).catch(e => { throw mapErr(e); });
      const list = s.docs.map(d => ({ email: d.id, owner: d.data().owner === true, id: String(d.data().id || '') }));
      if (profReady) await profReady;
      await Promise.all(list.map(m => m.id && askProfile(m.id)).filter(Boolean));
      return list.map(m => { const p = m.id === ME.id ? { name: ME.name, avatarUrl: ME.photo } : PROFILES.get(m.id);
        return { ...m, joined: !!p, name: (p && p.name) || '', photo: p ? (p.avatarUrl || initialAvatar(p.name || m.email, colorOf(m.id))) : '' }; })
        .sort((a, b) => (b.owner - a.owner) || a.email.localeCompare(b.email));
    },
    /* role: what they get on the open desk if it is yours ('view' | 'task' | 'edit'; true = 'edit') */
    addMember: async (email, role) => {
      if (!ME || !ME.teamOwner) throw err('permission_denied', 'Solo el dueño del equipo agrega personas.');
      const e = String(email || '').trim().toLowerCase();
      if (!EMAIL_RE.test(e)) throw err('invalid_argument', 'Ese correo no se ve bien.');
      const r = ref('members/' + e);
      if ((await FB.getDoc(r).catch(x => { throw mapErr(x); })).exists()) throw err('already_exists', 'Esa persona ya está en el equipo.');
      await FB.setDoc(r, { id: newMemberId(), owner: false }).catch(x => { throw mapErr(x); });
      const rl = role === true ? 'edit' : ['view', 'task', 'edit'].includes(role) ? role : null;
      if (rl && D && D.role === 'owner' && D.people[e] !== rl){ await setPeople({ ...D.people, [e]: rl }); await shareNote(DESK, e, rl, D.name, D.ownerName); }
    },
    removeMember: async email => {
      if (!ME || !ME.teamOwner) throw err('permission_denied', 'Solo el dueño del equipo quita personas.');
      const e = String(email || '').trim().toLowerCase();
      if (e === ME.email) throw err('invalid_argument', 'No puedes quitarte a ti.');
      const r = ref('members/' + e), s = await FB.getDoc(r).catch(x => { throw mapErr(x); });
      if (s.exists() && s.data().owner === true) throw err('invalid_argument', 'No se puede quitar a quien es dueño del equipo.');
      await FB.deleteDoc(r).catch(x => { throw mapErr(x); });
      /* off your desk's people too, so they no longer show up to assign (their past tasks keep their name) */
      const mid = s.exists() ? String(s.data().id || '') : '';
      if (D && D.role === 'owner' && mid && mid !== ME.id) await FB.deleteDoc(ref(`desks/${DESK}/team/${mid}`)).catch(() => {});
      if (D && D.role === 'owner' && D.people[e]){ const p = { ...D.people }; delete p[e]; await setPeople(p); await shareNote(DESK, e, null); }
    },
    /* the eye: notes only the desk's owner sees */
    canHide: () => ownerHere(),
    isHidden: id => HID.on && isHid('notes', id),
    setNoteHidden: (id, hide) => setNoteHidden(String(id || ''), !!hide),
    hidMax: k => (HID.max && HID.max[k]) || 0,
    onHidMax: f => { HID.maxSubs.add(f); return () => HID.maxSubs.delete(f); },
    layout: Object.freeze({
      attach: api => { LAYOUT.api = api; if (LAYOUT.wait){ const p = LAYOUT.wait; LAYOUT.wait = null; api.apply(p); } },
      save: pos => { if (ME && D) layoutSave(pos); }
    })
  });
  function alertLike(msg){ console.warn(msg); }

  /* ---------- start ---------- */
  addEventListener('hashchange', () => { if (/^#importar\b/.test(location.hash) && ME) location.reload(); });
  showGate('loading');
  loadFirebase().then(fb => {
    fb.onAuthStateChanged(AUTH, u => {
      if (u){ if (!ME) startSession(u); else if (u.uid !== ME.uid) location.reload(); return; }
      if (ME){ location.reload(); return; }
      /* nobody signed in: a desk link opens to look without an account; your own desk needs Google */
      if (LINKED) fb.signInAnonymously(AUTH).catch(e => showGate('private', /operation-not-allowed|admin-restricted/.test(String(e.code)) ? 'Para ver sin cuenta, el dueño de este sitio tiene que prender el acceso anónimo en Firebase.' : ''));
      else showGate('signin');
    });
    fb.onIdTokenChanged(AUTH, () => { if (ME) sendToken(); });
  }, e => showGate('offline', e && e.message));
})();
