#!/usr/bin/env python3
"""Turns the claude.ai page (incidencias.html) into site/index.html for the team's own website.
usage: python3 standalone.py <incidencias.html> <site dir>"""
import sys, pathlib

src, site = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
s = src.read_text(encoding='utf-8')

def sub(old, new, count=1):
    global s
    n = s.count(old)
    assert n == count, f'expected {count}x, found {n}: {old[:90]!r}'
    s = s.replace(old, new)

# pictures and videos: relative, so the service worker of this folder serves them
sub("const blobUrl=id=>/^[0-9a-f]{32}$/.test(id||'')?'/_blob/'+id:'';",
    "const blobUrl=id=>/^[0-9a-f]{32}$/.test(id||'')?'_blob/'+id:'';")

sub("showNotice('Inicia sesión en claude.ai para ver y editar las notas del equipo.')",
    "showNotice('Entra con tu cuenta de Google para ver y editar las notas del equipo.')")

# Google Sheets: each person connects their own Google account from here
sub("const GS_PERM=['not_in_manifest','approval_required','consent_required'];",
    "const GS_PERM=['not_in_manifest','approval_required','consent_required','needs_reauth'];\n"
    "function gsConnErr(e){ const c=String(e?.code||''); if(/popup-closed|cancelled-popup/.test(c)) return 'No se conectó Google Sheets.'; if(/popup-blocked/.test(c)) return 'El navegador bloqueó la ventana de Google. Permite ventanas emergentes para este sitio.'; if(/user-mismatch/.test(c)) return 'Usa la misma cuenta de Google con la que entraste.'; return 'No se pudo conectar con Google: '+(e?.message||c); }")
sub("if(c==='needs_reauth') return 'Tu conexión con Google Sheets venció. Vuelve a conectarla en claude.ai, en Ajustes → Conectores.';",
    "if(c==='needs_reauth') return 'Falta conectar tu cuenta de Google para escribir en tus hojas. La conexión dura una hora; luego se vuelve a pedir con un click.';")
sub("  if(c==='tool_error') return 'Google Sheets no aceptó '",
    "  if(c==='tool_error'&&/SERVICE_DISABLED|has not been used|accessNotConfigured/.test(GS.err.msg)) return 'Falta activar la API de Google Sheets en el proyecto de Google Cloud de esta web.';\n  if(c==='tool_error') return 'Google Sheets no aceptó '")
sub("if(c==='selection_required') return 'Tienes más de una conexión de Google Sheets. Elige una en el aviso de claude.ai.';",
    "if(c==='selection_required') return 'Elige con qué cuenta de Google sincronizar.';")
sub("if(c==='not_granted'||c==='capability_disabled'||c==='capability_removed') return 'Desde aquí no se puede sincronizar con Google Sheets. Abre la página en claude.ai.';",
    "if(c==='not_granted'||c==='capability_disabled'||c==='capability_removed') return 'Desde aquí no se puede sincronizar con Google Sheets.';")
sub("chip('wait','En vivo (sin tu conexión)','Tus cambios llegan a Google Sheets cuando alguien con Google Sheets conectado abre esta hoja. Para mandarlos tú al momento, conecta Google Sheets en claude.ai, en Ajustes → Conectores.')",
    "chip('wait','En vivo (sin tu conexión)','Tus cambios llegan a Google Sheets cuando alguien con Google Sheets conectado abre esta hoja.')")
sub("    toast(GS.mcp?'Listo. Si claude.ai te pide permiso para usar Google Sheets, acéptalo.':'Listo. Para que tus cambios lleguen al momento, conecta Google Sheets en claude.ai, en Ajustes → Conectores.'); }},'Sincronizar');",
    "    if(window.APP_SITE?.standalone&&!APP_SITE.sheetsReady()) APP_SITE.connectSheets().then(()=>{ if(GS.bid===b.id) gsRetry(b); },e=>toast(gsConnErr(e)));\n"
    "    toast('Listo. Si Google te pide permiso para tus hojas, acéptalo.'); }},'Sincronizar');")
sub("function gsRetry(b){\n",
    "function gsRetry(b){\n"
    "  if(window.APP_SITE?.standalone&&!APP_SITE.sheetsReady()){ APP_SITE.connectSheets().then(()=>gsRetry(b),e=>toast(gsConnErr(e))); return; }\n")

# Personalizar: who is signed in, and sign out
sub("      h('div',{class:'field'},h('label',{class:'lbl',for:'c_alias',text:'Tu apodo en el equipo'}),alias));",
    "      h('div',{class:'field'},h('label',{class:'lbl',for:'c_alias',text:'Tu apodo en el equipo'}),alias),\n"
    "      window.APP_SITE?.standalone?h('div',{class:'block-sec'},h('span',{class:'lbl',text:'Tu cuenta'}),\n"
    "        APP_SITE.anon()?[h('p',{class:'hint',text:'Estás viendo sin iniciar sesión.'}),h('button',{class:'btn',type:'button',style:'align-self:flex-start',onclick:()=>APP_SITE.signInGoogle(),text:'Entrar con Google'})]\n"
    "        :[h('p',{class:'hint',text:'Entraste como '+(APP_SITE.email()||'')}),h('button',{class:'btn',type:'button',style:'align-self:flex-start',onclick:()=>APP_SITE.signOut(),text:'Cerrar sesión'})]):null);")


# ---------- desks: each person has their own; the link (?d=<id>) says which one ----------
# local copies are kept per desk (the look of the page, prefs3/prefs4, stays the same on all of them);
# where windows sit is shared by everyone on the desk
sub("""const store = {
  get(k,d){try{const v=localStorage.getItem('rdi:'+k);return v==null?d:JSON.parse(v)}catch{return d}},
  set(k,v){try{localStorage.setItem('rdi:'+k,JSON.stringify(v));return true}catch{return false}}
};""",
"""const SKEY=k=>'rdi:'+(window.APP_SITE?.ns&&!/^(prefs3|prefs4|hintSeen2)$/.test(k)?APP_SITE.ns+':':'')+k;
const SITE_RO=()=>!!window.APP_SITE?.standalone&&S.canWrite===false;
const roNote=()=>!window.APP_SITE?.standalone?"Tienes acceso de solo lectura a este tablero.":APP_SITE.anon()?'Estás viendo este escritorio sin iniciar sesión.':'Solo puedes ver este escritorio.';
const store = {
  get(k,d){try{const v=localStorage.getItem(SKEY(k));return v==null?d:JSON.parse(v)}catch{return d}},
  set(k,v){if(k==='pos') window.APP_SITE?.layout?.save(v); try{localStorage.setItem(SKEY(k),JSON.stringify(v));return true}catch{return false}}
};""")
sub("const WIDG=new Map(); let ZTOP=1;",
    "const WIDG=new Map(); let ZTOP=1;\n"
    # attach once the whole page has loaded: a layout that already arrived is applied right away, and it needs the hilos code below
    "setTimeout(()=>window.APP_SITE?.layout?.attach({apply:p=>{ Object.assign(POS,p); try{ localStorage.setItem(SKEY('pos'),JSON.stringify(POS)); }catch{}\n"
    "  for(const [k,el] of WIDG){ const q=POS[k]; if(q){ el.style.left=(q.x*100)+'%'; el.style.top=(q.y*100)+'%'; } } kickTies(); }}),0);")
sub("'Tienes acceso de solo lectura a este tablero.'", "roNote()", 2)
# who can only look doesn't change the desk's bubbles or post-its
sub("  store.set('bub',BUB.list); if(!S.me?.id||!S.db) return;", "  store.set('bub',BUB.list); if(!S.me?.id||!S.db||SITE_RO()) return;")
sub("  store.set('stk',STK.list); if(!S.me?.id||!S.db) return;", "  store.set('stk',STK.list); if(!S.me?.id||!S.db||SITE_RO()) return;")
sub("function stkPut(id,patch){ ", "function stkPut(id,patch){ if(SITE_RO()) return; ")
sub("function stkAdd(t,extra={}){", "function stkAdd(t,extra={}){ if(SITE_RO()) return null;")
sub("async function stkAddImages(files,cx,cy){", "async function stkAddImages(files,cx,cy){ if(SITE_RO()) return;")
sub("function stkDock(){", "function stkDock(){ if(SITE_RO()) return null;")
sub("const id=el.dataset.id, s=STK.list[id]; if(!s) return; e.preventDefault();", "const id=el.dataset.id, s=STK.list[id]; if(!s||SITE_RO()) return; e.preventDefault();")
sub("if(STK.list[id]?.t!=='note') return; STK.sel=id; STK.edit=id; stkRender(); });", "if(STK.list[id]?.t!=='note'||SITE_RO()) return; STK.sel=id; STK.edit=id; stkRender(); });")

# top bar: the desk's name (menu to go to other desks) and the Compartir button
sub("$('#teamBtn').onclick=e=>openTeam(e.currentTarget);",
    "$('#teamBtn').onclick=e=>openTeam(e.currentTarget);\n" + pathlib.Path(__file__).with_name('desks.js').read_text() + "if(window.APP_SITE?.standalone) siteBar();\n"
    # tests only: with ?emu=1 on this computer, the tests can reach the page's inner functions
    + "if(/[?&]emu=1\\b/.test(location.search)&&/^(127\\.0\\.0\\.1|localhost)$/.test(location.hostname)) window.__k=c=>eval(c);\n")
sub("</style>", pathlib.Path(__file__).with_name('desks.css').read_text() + "</style>")

# the eye: the desk's owner hides notes from everyone else (button by the lock, mark on the window, menu item)
sub("if(window.APP_SITE?.standalone) siteBar();\n",
    "if(window.APP_SITE?.standalone){ siteBar(); $('#lockBtn').after(h('button',{class:'ibtn lockb eyeb',id:'eyeBtn',type:'button',hidden:true})); }\n")
sub("function renderLockBar(n){\n", "function renderLockBar(n){\n  siteEye(n);\n")
sub("el.querySelector('.w-title').textContent=n.title||'Nota sin título'; if(lockOf(n)) el.querySelector('.w-title').append(svgEl(ICON_LOCK.replace('<svg ','<svg class=\"lk\" ')));",
    "el.querySelector('.w-title').textContent=n.title||'Nota sin título'; if(lockOf(n)) el.querySelector('.w-title').append(svgEl(ICON_LOCK.replace('<svg ','<svg class=\"lk\" '))); siteHidMark(el.querySelector('.w-title'),n);")
sub("    canTie()&&deskItems().some(it=>it.key!==deskKeyOf(n.id))?{label:'Unir con un hilo…'",
    "    siteEyeItem(n),\n    canTie()&&deskItems().some(it=>it.key!==deskKeyOf(n.id))?{label:'Unir con un hilo…'")
sub("function groupNotes(target,dragged){\n  if(!canGroup()||!target||!dragged||target.id===dragged.id) return;\n",
    "function groupNotes(target,dragged){\n  if(!canGroup()||!target||!dragged||target.id===dragged.id) return;\n  if(siteNoGroup(target,dragged)) return;\n")
sub("async function addToGroup(n,gid){\n  if(!canGroup()||!n||gidOf(n)===gid) return;\n",
    "async function addToGroup(n,gid){\n  if(!canGroup()||!n||gidOf(n)===gid) return;\n  if(siteNoGroup(n)) return;\n")
# card and task numbers count the hidden ones too, so nobody repeats a BUG-### or TAREA-###
sub("else { const num=S.allTickets.reduce((m,x)=>Math.max(m,x.num||0),0)+1;",
    "else { const num=Math.max(S.allTickets.reduce((m,x)=>Math.max(m,x.num||0),0),APP_SITE.hidMax('t'))+1;")
sub("const evMaxNum=()=>S.events.reduce((m,x)=>Math.max(m,x.num||0),0);",
    "const evMaxNum=()=>Math.max(S.events.reduce((m,x)=>Math.max(m,x.num||0),0),window.APP_SITE?.hidMax?.('e')||0);")
# a hidden note says so where it says whose it is
sub("    h('span',{class:'ot'},'de ',h('strong',{text:o.name}),mine?' (tú)':'',others.length?",
    "    h('span',{class:'ot'},'de ',h('strong',{text:o.name}),mine?' (tú)':'',siteHid(n.id)?' · solo tú la ves':others.length?")

# Equipo: everyone on the team (name and photo); who comes into your desk is in Compartir
sub("{label:'Hacer líder',icon:ICON_CROWN,run:()=>setLeader(m.id,true)}])},svgEl(ICON_DOTS)):null); })),\n      teamStuckEl(),",
    "{label:'Hacer líder',icon:ICON_CROWN,run:()=>setLeader(m.id,true)},siteRemoveItem(m.id,e.currentTarget)])},svgEl(ICON_DOTS)):null); }),siteTeamExtra()),\n      siteTeamAdd(), teamStuckEl(),")

# "Ver y sus tareas": seen, done and asking for help on what is assigned to you, even on a desk you only see
sub("async function setAck(kind,x,on){\n  if(S.baseWrite===false||!S.me?.id) return;",
    "async function setAck(kind,x,on){\n  if(!canDo(kind,x)||!S.me?.id) return;")
sub("  Object.assign(x,patch); render();\n  try{ await S.db.collection(kind==='t'?'tickets':'events').doc(x.id).update(patch); }catch(e){ handleWriteError(e); }",
    "  Object.assign(x,patch); render();\n  try{ await siteCol(x,kind==='t'?'tickets':'events').doc(x.id).update(patch); }catch(e){ handleWriteError(e); }")
sub("async function toggleDone(it){\n  if(S.baseWrite===false||!S.me?.id) return;",
    "async function toggleDone(it){\n  if(!canDo(it.kind,it.x)||!S.me?.id) return;")
sub("  try{ await S.db.collection(col).doc(x.id).update(patch); }catch(e){ handleWriteError(e); }",
    "  try{ await siteCol(x,col).doc(x.id).update(patch); }catch(e){ handleWriteError(e); }")
sub("async function setStuck(kind,x,val){\n  const me=S.me?.id; if(S.baseWrite===false||!me) return;",
    "async function setStuck(kind,x,val){\n  const me=S.me?.id; if(!canDo(kind,x)||!me) return;")
sub("  Object.assign(x,patch,{stuck:{...(x.stuck||{}),...patch.stuck}}); render();\n  try{ await S.db.collection(kind==='t'?'tickets':'events').doc(x.id).update(patch); }",
    "  Object.assign(x,patch,{stuck:{...(x.stuck||{}),...patch.stuck}}); render();\n  try{ await siteCol(x,kind==='t'?'tickets':'events').doc(x.id).update(patch); }")
sub("function stuckDialog(kind,x,origin,back){\n  if(!S.me?.id||S.baseWrite===false) return;",
    "function stuckDialog(kind,x,origin,back){\n  if(!S.me?.id||!canDo(kind,x)) return;")
sub("const me=S.me?.id, mine=me===w, can=S.baseWrite!==false&&!!me&&!!S.db;",
    "const me=S.me?.id, mine=me===w, can=canDo(kind,x)&&!!me&&!!S.db;")
sub("const st=isStuck(it.kind,it.x), k=it.kind+':'+it.id+':h', base=S.baseWrite!==false&&!!S.me?.id;",
    "const st=isStuck(it.kind,it.x), k=it.kind+':'+it.id+':h', base=canDo(it.kind,it.x)&&!!S.me?.id;")
sub("const k=it.kind+':'+it.id, ro=S.baseWrite===false||!!other,",
    "const k=it.kind+':'+it.id, ro=!canDo(it.kind,it.x)||!!other,")
sub("mine&&!seen&&!done&&S.baseWrite!==false?h('button',{type:'button',class:'btn ack-btn'",
    "mine&&!seen&&!done&&canDo(kind,x)?h('button',{type:'button',class:'btn ack-btn'")
sub("function tkSyncMain(m,o={}){\n  if(!m||m.parent||S.baseWrite===false||!S.db) return;",
    "function tkSyncMain(m,o={}){\n  if(!m||m.parent||(S.baseWrite===false&&!siteMine('e',m))||!S.db) return;")
sub("  if(S.me?.id && S.canWrite!==false){\n    try{ const ref=db.collection('team').doc(S.me.id);",
    "  if(S.me?.id && (S.canWrite!==false||window.APP_SITE?.taskRole?.())){\n    try{ const ref=db.collection('team').doc(S.me.id);")

# tasks assigned to you on other desks show in Mis pendientes on your own desk; tapping one opens that desk
sub("  return out;\n}\nconst BUCKETS=", "  return out.concat(siteRemoteTasks(uid));\n}\nconst BUCKETS=")
sub("const pm=it.kind==='e'&&tkParentOf(it.x); if(pm)", "const pm=it.kind==='e'&&(it.x.__ptitle?{title:it.x.__ptitle}:tkParentOf(it.x)); if(pm)")
sub("function goToTask(it,origin){\n", "function goToTask(it,origin){\n  if(it.remote){ PP.el=null; closeOverlay(); APP_SITE.go(it.remote); return; }\n")
sub("  const others=S.team.filter(m=>m.id!==me).sort((a,b)=>(a.joinedAt||0)-(b.joinedAt||0));",
    "  const others=x.__desk?[]:S.team.filter(m=>m.id!==me).sort((a,b)=>(a.joinedAt||0)-(b.joinedAt||0));")

# the Equipo panel follows who comes into the desk, live
sub("maybeSeed(); await refreshProfiles(); renderWhoFilter(); renderSoon(); },onErr);",
    "maybeSeed(); await refreshProfiles(); renderWhoFilter(); renderSoon(); if(TEAM?.isConnected) fillTeam(); },onErr);")

# messages between team members reach them wherever they are: the inbox lists the whole team and loads their names
sub("function convPeople(){\n  const me=myId(); const ids=S.team.map(m=>m.id).filter(id=>id&&id!==me);",
    "function convPeople(){\n  const me=myId(); const ids=[...new Set([...S.team.map(m=>m.id),...siteDmIds()])].filter(id=>id&&id!==me);")
sub("S.comments.forEach(c=>{c.author&&ids.add(c.author)}); if(S.me?.id) ids.add(S.me.id); return [...ids]; }",
    "S.comments.forEach(c=>{c.author&&ids.add(c.author)}); if(S.me?.id) ids.add(S.me.id); siteDmIds().forEach(i=>ids.add(i)); S.msgs.forEach(m=>{ if(m.kind==='dm'){ m.from&&ids.add(m.from); m.to&&ids.add(m.to); } }); return [...ids]; }")

# whoever you give "Ver y sus tareas" or Editar can be put in charge right away, before they open the desk
sub("S.team=snap.docs.map(d=>({id:d.id,...d.data()})); got.m=true;", "S.team=siteTeamPlus(snap.docs.map(d=>({id:d.id,...d.data()}))); got.m=true;")
sub("const name=(t&&t.alias)||p.name||(id&&S.me&&id===S.me.id?(S.me.name||'Tú'):'Alguien');",
    "const name=(t&&t.alias)||p.name||(id&&S.me&&id===S.me.id?(S.me.name||'Tú'):siteNameOf(id)||'Alguien');")

sub("m.joinedAt>1e12?` · desde ${shortDate(new Date(m.joinedAt))}`:'')",
    "m.invited?(siteMemberOf(m.id)?.joined===false?' · todavía no entra a Klox':siteNeedsGrant(m.id)?' · sin permiso aquí todavía':' · todavía no abre este escritorio'):m.joinedAt>1e12?` · desde ${shortDate(new Date(m.joinedAt))}`:'')")
# making someone leader from the team list gives them access on your desk too
sub("{label:'Hacer líder',icon:ICON_CROWN,run:()=>setLeader(m.id,true)},siteRemoveItem(m.id,e.currentTarget)])",
    "{label:'Hacer líder',icon:ICON_CROWN,run:()=>{ setLeader(m.id,true); APP_SITE.ensureAccess?.(m.id); }},siteRemoveItem(m.id,e.currentTarget)])")

sub("return h('div',{class:'tm'},h('img',{class:'av',src:p.avatar,alt:''}),",
    "return h('div',{class:'tm','data-email':siteMemberOf(m.id)?.email||null},h('img',{class:'av',src:p.avatar,alt:''}),")

assert '/_blob/' not in s
head = ('<!doctype html><html lang="es"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
        '<meta name="theme-color" content="#2b3a4a">'
        '<link rel="icon" href="web/icon.svg" type="image/svg+xml">'
        '<link rel="apple-touch-icon" href="web/icon-192.png">'
        '<link rel="manifest" href="manifest.webmanifest">'
        '<style>html,body{margin:0;padding:0}</style>'
        '<script src="web/config.js"></script><script src="web/shim.js"></script>'
        '</head><body>')
out = head + s + '</body></html>\n'
(site / 'index.html').write_text(out, encoding='utf-8')
print('index.html', len(out.encode()), 'bytes')
