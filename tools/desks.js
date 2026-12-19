/* ---------- web propia: cada quien tiene su escritorio y lo comparte con un link ---------- */
const ICON_SHARE='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3"/><path d="m7.5 7.5 4.5-4.5 4.5 4.5"/><path d="M5 11v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8"/></svg>';
const ICON_CARET='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
const ICON_HOME='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 11 9-7 9 7"/><path d="M5 9.5V20h5v-6h4v6h5V9.5"/></svg>';
const ICON_DESK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>';
const ICON_EYE='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const SITE_ROLE={edit:'Puedes editar',task:'Ver y tus tareas',view:'Solo ver'};
/* lo que puede hacer cada persona que agregas con su correo */
const SITE_PERM={view:{t:'Puede ver',ico:()=>ICON_EYE,menu:'Que solo pueda ver'},
  task:{t:'Ve y hace sus tareas',ico:()=>ICON_TASKS,menu:'Que vea y haga sus tareas'},
  edit:{t:'Puede editar',ico:()=>ICON_PEN,menu:'Que pueda editar'}};
const LINK_HINT={
  none:'Nadie entra solo con el link. Entran únicamente las personas que agregues abajo.',
  view:'Cualquiera con el link lo puede ver, sin iniciar sesión. Nadie puede cambiar nada.',
  edit:'Cualquiera con el link que entre con Google puede cambiar cosas. Sin iniciar sesión, solo lo ve.'};
let SHARE=null, SHARED_ME=null;
function siteBar(){
  const tl=$('#hudTL'), rr=$('.deskbar .db-rr'); if(!tl||!rr) return;
  const desk=h('button',{type:'button',class:'db-desk',id:'deskBtn',hidden:true,'aria-haspopup':'menu',onclick:e=>openDeskMenu(e.currentTarget)});
  const role=h('span',{class:'db-role',id:'deskRole',hidden:true});
  const enter=h('button',{type:'button',class:'db-share alt',id:'enterBtn',hidden:true,onclick:()=>APP_SITE.signInGoogle()},'Entrar');
  const share=h('button',{type:'button',class:'db-share',id:'shareBtn',hidden:true,'aria-haspopup':'dialog',onclick:e=>openShare(e.currentTarget)},svgEl(ICON_SHARE),h('span',{class:'t',text:'Compartir'}));
  tl.replaceChildren(desk,role); rr.append(enter,share);
  let gotTeam=false;
  const paint=()=>{ const d=APP_SITE.desk(); if(!d) return;
    if(!gotTeam){ gotTeam=true; siteLoadMembers(true); }   // el equipo, para escribirle a cualquiera
    desk.hidden=false; share.hidden=false; enter.hidden=!d.anon;
    desk.replaceChildren(h('span',{class:'t',text:d.name||'Escritorio'}),svgEl(ICON_CARET));
    desk.setAttribute('aria-label',`${d.name||'Escritorio'}. Cambiar de escritorio`);
    role.hidden=d.mine; role.textContent=SITE_ROLE[d.role]||'';
    share.setAttribute('aria-label',d.mine?'Compartir tu escritorio':'Compartir este escritorio');
    siteTeamSync(); if(SHARE?.isConnected) fillShare(); if(TEAM?.isConnected) fillTeam(); };
  APP_SITE.onDesk(paint); claude.use('user').then(paint);
  APP_SITE.onRemoteTasks?.(()=>renderSoon());
  APP_SITE.onGranted?.(g=>toast(g.error?g.error:`${person(g.uid).name} ya tiene "Ver y sus tareas" en tu escritorio: lo ve sin cambiarlo y hace sus tareas.`));
}
async function copyDeskLink(input){
  const d=APP_SITE.desk(); if(!d) return;
  try{ await navigator.clipboard.writeText(d.url); toast(d.mine&&d.link==='none'?'Link copiado. Solo entran las personas que agregaste.':'Link copiado.'); }
  catch{ if(input){ input.focus(); input.select(); } toast('No se pudo copiar solo. Selecciona el link y cópialo.'); }
}
async function openDeskMenu(anchor){
  const d=APP_SITE.desk(); if(!d) return;
  if(!SHARED_ME) SHARED_ME=await APP_SITE.shared();
  const seen=new Set([d.id,d.myDesk]), pick=[];
  for(const x of [...SHARED_ME,...APP_SITE.recent()]) if(x&&!seen.has(x.id)){ seen.add(x.id); pick.push(x); }
  openMenu(anchor,[
    d.myDesk&&d.myDesk!==d.id?{label:'Mi escritorio',icon:ICON_HOME,run:()=>APP_SITE.go(d.myDesk)}:null,
    ...pick.slice(0,8).map(x=>({label:x.name||('Escritorio de '+(x.ownerName||'alguien')),icon:ICON_DESK,run:()=>APP_SITE.go(x.id)})),
    d.mine?{label:'Cambiar nombre',icon:ICON_PEN,run:()=>askText({title:'Nombre del escritorio',label:'Nombre',value:d.name,onOk:v=>APP_SITE.rename(v).catch(e=>toast(e.message||'No se pudo cambiar el nombre.'))},anchor)}:null,
    d.mine?{label:'Compartir…',icon:ICON_SHARE,run:()=>openShare(anchor)}:{label:'Copiar link',icon:ICON_LINK,run:()=>copyDeskLink()}
  ]);
}
function openShare(origin){
  closeMenu(); if(!APP_SITE.desk()) return;
  SHARE=h('div',{class:'pop glass small spop',role:'dialog','aria-modal':'true','aria-labelledby':'sh_t'});
  SHARE._draft={email:'',role:'view'};
  fillShare(); openOverlay(SHARE,origin);
}
function fillShare(){
  const d=APP_SITE.desk(); if(!SHARE||!d) return;
  const had=document.activeElement&&SHARE.contains(document.activeElement)?document.activeElement.id:null;
  const url=h('input',{id:'sh_url',value:d.url,readonly:true,'aria-label':'Link del escritorio',onfocus:e=>e.target.select()});
  const body=[h('div',{class:'field'},h('label',{class:'lbl',for:'sh_url',text:'Link del escritorio'}),
    h('div',{class:'sh-row'},url,h('button',{class:'btn blue',type:'button',id:'sh_copy',onclick:()=>copyDeskLink(url)},svgEl(ICON_LINK),'Copiar link')))];
  if(d.mine){
    const seg=h('div',{class:'seg sh-seg',role:'group','aria-label':'Qué pueden hacer con el link'},[['none','Nadie entra'],['view','Pueden ver'],['edit','Pueden editar']].map(([k,t])=>
      h('button',{type:'button',id:'sh_l_'+k,'aria-pressed':String(d.link===k),onclick:()=>{ if(d.link!==k) APP_SITE.setLink(k).catch(e=>toast(e.message||'No se pudo cambiar.')); }},t)));
    body.push(h('div',{class:'field'},h('span',{class:'lbl',text:'Quien tenga el link'}),seg,h('p',{class:'hint',text:LINK_HINT[d.link]})));
    const dr=SHARE._draft;
    const em=h('input',{id:'sh_em',type:'email',value:dr.email,placeholder:'correo@gmail.com',autocomplete:'off',spellcheck:'false',oninput:e=>{ dr.email=e.target.value; }});
    const sel=h('select',{id:'sh_role','aria-label':'Qué puede hacer',onchange:e=>{ dr.role=e.target.value; fillShare(); }},...Object.entries(SITE_PERM).map(([k,v])=>h('option',{value:k,text:k==='task'?'Ver y sus tareas':v.t})));
    sel.value=dr.role;
    const add=async()=>{ const v=em.value.trim().toLowerCase(), r=sel.value; if(!v){ em.focus(); return; }
      try{ await APP_SITE.setPerson(v,r); dr.email=''; const cur=document.getElementById('sh_em'); if(cur) cur.value='';
        toast(r==='task'?`Listo: ${v} puede ver tu escritorio y hacer las tareas que le asignes. Ya te sale para asignarle tareas cuando entre.`
          :`Listo: ${v} ${r==='edit'?'puede editar':'puede ver'} tu escritorio. Mándale el link.`); }
      catch(e){ toast(e.message||'No se pudo agregar.'); } };
    em.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); add(); } });
    const ppl=Object.entries(d.people).sort((a,b)=>a[0].localeCompare(b[0]));
    const set=(e,r)=>()=>APP_SITE.setPerson(e,r).catch(x=>toast(x.message||'No se pudo cambiar.'));
    body.push(h('div',{class:'field'},h('label',{class:'lbl',for:'sh_em',text:'Agregar a alguien con su correo de Google'}),
        h('div',{class:'sh-row sh-inv'},em,sel,h('button',{class:'btn sh-add',type:'button',id:'sh_add',onclick:add,text:'Agregar'}))),
      ppl.length?h('div',{class:'team-list sh-list'},ppl.map(([e,r])=>h('div',{class:'tm'},
        h('span',{class:'sh-av','aria-hidden':'true',text:(e[0]||'?').toUpperCase()}),
        h('span',{class:'tm-t'},h('b',{text:e}),h('small',{},svgEl((SITE_PERM[r]||SITE_PERM.view).ico()),(SITE_PERM[r]||SITE_PERM.view).t)),
        h('button',{class:'ibtn',type:'button','aria-label':'Cambiar el acceso de '+e,onclick:ev=>openMenu(ev.currentTarget,[
          ...Object.entries(SITE_PERM).filter(([k])=>k!==r).map(([k,v])=>({label:v.menu,icon:v.ico(),run:set(e,k)})),
          {label:'Quitar acceso',icon:ICON_X,danger:true,run:set(e,null)}])},svgEl(ICON_DOTS)))))
      :h('p',{class:'hint',text:'Todavía no agregas a nadie. Quien agregues entra con su cuenta de Google, aunque el link diga "Nadie entra".'}),
      ppl.some(([,r])=>r==='task')||dr.role==='task'?h('p',{class:'hint',text:'"Ver y sus tareas": ve todo tu escritorio sin poder cambiarlo, sale en Equipo para que le asignes tareas, y en esas tareas puede marcar enterado, hecho o pedir ayuda. También le salen en Mis pendientes de su propio escritorio.'}):null,
      siteHideList(),
      h('p',{class:'gp-hint',text:'Para cambiar algo siempre hay que entrar con Google. Los recordatorios y mensajes privados de cada persona no se comparten.'}));
  } else {
    const who=d.ownerName?'de '+d.ownerName:'de otra persona';
    body.push(h('p',{class:'hint',text:d.anon
      ?`Estás viendo el escritorio ${who} sin iniciar sesión. Si te dieron permiso de editar, entra con la cuenta de Google que te agregaron.`
      :d.role==='task'?`Puedes ver el escritorio ${who} y hacer las tareas que te asignen: marcarlas como enterado, hechas o pedir ayuda. También te salen en Mis pendientes de tu escritorio.`
      :`${d.role==='edit'?'Puedes editar':'Puedes ver'} el escritorio ${who}. Solo su dueño decide quién más entra.`}));
    if(d.anon) body.push(h('button',{class:'btn blue',type:'button',style:'align-self:flex-start',onclick:()=>APP_SITE.signInGoogle(),text:'Entrar con Google'}));
  }
  SHARE.replaceChildren(h('div',{class:'pop-head'},h('h2',{id:'sh_t',text:d.mine?'Compartir tu escritorio':'Compartir'}),closeBtn()),h('div',{class:'pop-body'},body));
  if(had) document.getElementById(had)?.focus();
}

/* ---------- el ojito: notas que solo ve el dueño del escritorio ---------- */
const ICON_EYE_OFF='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.6 3.6"/><path d="M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.6 9.6 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="m3 3 18 18"/></svg>';
const SITE_HIDING=new Set();
function siteHid(id){ return !!window.APP_SITE?.isHidden?.(id); }
function siteCanHide(){ return !!window.APP_SITE?.canHide?.()&&S.canWrite!==false&&!!S.db; }
async function siteSetHidden(n,hide){
  if(!n||!siteCanHide()||SITE_HIDING.has(n.id)) return;
  if(lockedForMe(n)) return blocked(lockedForMe(n));
  SITE_HIDING.add(n.id); renderSoon(); if(SHARE?.isConnected) fillShare();
  const name=trunc(n.title||'Nota sin título',40);
  try{
    flushNotepad();
    if(n.virtual||!S.seed.v){ // la primera nota puede ser todavía una copia en pantalla: se guarda antes de moverla
      await ensureNoteDoc(n);
      if(n.id===LEGACY_NOTE&&!S.blocks.some(b=>b.id===LEGACY_BLOCK)) await S.db.collection('blocks').doc(LEGACY_BLOCK).set({noteId:LEGACY_NOTE,type:'kanban',title:'Bugs',order:0,createdBy:S.me?.id||null,createdAt:Date.now()});
    }
    const gid=hide?gidOf(n):null;
    if(gid){ const gp=POS['g:'+gid]; LOCAL.noteGroup[n.id]=null; POS[n.id]=freeSpot(n.id,gp&&{x:gp.x>.6?gp.x-.22:gp.x+.22,y:gp.y}); store.set('pos',POS); }
    await APP_SITE.setNoteHidden(n.id,hide);
    if(gid) await dissolveIfSmall(gid).catch(()=>{});
    toast(hide?`Listo: solo tú ves “${name}”.${gid?' Salió de su grupo.':''} Quien entra con tu link ya no la ve.`
      :`“${name}” se ve otra vez para quien entra con tu link.`);
  }catch(e){ if(hide) delete LOCAL.noteGroup[n.id]; toast(e.message||'No se pudo cambiar.'); }
  finally{ SITE_HIDING.delete(n.id); renderSoon(); if(SHARE?.isConnected) fillShare(); }
}
/* botón en la barra de la nota, junto al candado */
function siteEye(n){
  const b=document.getElementById('eyeBtn'); if(!b) return;
  const can=!!n&&siteCanHide(); b.hidden=!can; if(!can) return;
  const hid=siteHid(n.id);
  b.classList.toggle('on',hid); b.disabled=SITE_HIDING.has(n.id);
  b.replaceChildren(svgEl(hid?ICON_EYE_OFF:ICON_EYE));
  const tip=hid?'Solo tú ves esta nota. Toca para que la vean quienes entran con tu link':'Ocultar esta nota a quienes entran con tu link';
  b.title=tip; b.setAttribute('aria-label',tip); b.setAttribute('aria-pressed',String(hid));
  b.onclick=()=>siteSetHidden(n,!hid);
}
function siteEyeItem(n){
  if(!n||!siteCanHide()) return null; const hid=siteHid(n.id);
  return {label:hid?'Que la vean los demás':'Ocultar a los demás',icon:hid?ICON_EYE:ICON_EYE_OFF,run:()=>siteSetHidden(n,!hid)};
}
/* marca en la ventanita del escritorio */
function siteHidMark(el,n){ if(siteHid(n.id)){ const s=svgEl(ICON_EYE_OFF.replace('<svg ','<svg class="lk hidm" ')); s.setAttribute('aria-label','Solo tú la ves'); s.setAttribute('role','img'); el.append(s); } }
/* una nota oculta no entra a grupos: el grupo lo ve todo el equipo */
function siteNoGroup(...ns){ if(ns.some(n=>n&&siteHid(n.id))){ toast('Una nota oculta no puede estar en un grupo. Primero muéstrala con el ojito.'); return true; } return false; }
/* en Compartir: qué notas ven los demás */
function siteHideList(){
  const ns=notesList(); if(!ns.length||!siteCanHide()) return null;
  const nh=ns.filter(n=>siteHid(n.id)).length;
  return h('div',{class:'field'},h('span',{class:'lbl',id:'sh_nl',text:'Qué notas ven los demás'}),
    h('div',{class:'sh-notes',role:'group','aria-labelledby':'sh_nl'},ns.map(n=>{ const hid=siteHid(n.id), busy=SITE_HIDING.has(n.id);
      return h('button',{type:'button',class:'sh-note'+(hid?' off':''),id:'sh_n_'+n.id,'aria-pressed':String(!hid),disabled:busy,
          title:hid?'Solo tú la ves. Toca para que la vean los demás':'La ven todos los que entran. Toca para ocultarla',onclick:()=>siteSetHidden(n,!hid)},
        svgEl(hid?ICON_EYE_OFF:ICON_EYE),h('span',{class:'t',text:n.title||'Nota sin título'}),h('small',{text:busy?'…':hid?'Solo tú':'Todos'})); })),
    h('p',{class:'hint',text:nh?`${nh===1?'1 nota oculta':nh+' notas ocultas'}: solo tú las ves, aunque alguien tenga permiso de editar. Al ocultar una nota sale de su grupo.`
      :'Toca una nota para ocultarla. Las notas ocultas solo las ves tú, aunque alguien tenga permiso de editar.'}));
}

/* ---------- equipo: todo el equipo con nombre y foto (quién entra a tu escritorio está en Compartir) ---------- */
let SITE_MEMBERS=null, SITE_MLOAD=0, SITE_MT=0; const SITE_ADD={email:'',role:'edit'};
/* la lista del equipo se pide de nuevo al abrir Equipo (como mucho cada 4 s; si se pidió hace poco, al terminar ese rato) */
function siteLoadMembers(force){
  if(!window.APP_SITE?.members) return;
  const wait=SITE_MLOAD+4000-Date.now();
  if(!force&&wait>0){ if(!SITE_MT) SITE_MT=setTimeout(()=>{ SITE_MT=0; siteLoadMembers(true); },wait); return; }
  SITE_MLOAD=Date.now();
  APP_SITE.members().then(async ms=>{ const was=JSON.stringify(SITE_MEMBERS); SITE_MEMBERS=ms; if(JSON.stringify(ms)===was) return;
    siteTeamSync(); await refreshProfiles(); renderSoon(); if(TEAM?.isConnected) fillTeam(); if(IB.el?.isConnected) fillInbox(); }).catch(()=>{});
}
const siteMemberOf=id=>(SITE_MEMBERS||[]).find(m=>m.id===id)||null;
/* a quién del equipo le puedes escribir aunque no haya abierto este escritorio */
const siteDmIds=()=>window.APP_SITE?.dmReady?.()?(SITE_MEMBERS||[]).filter(m=>m.joined&&m.id).map(m=>m.id):[];
const sitePic=m=>/^(https:\/\/|data:image\/svg\+xml;)/.test(m.photo||'')?m.photo:initialsAvatar(m.name||m.email);
/* a cualquiera del equipo lo puedes poner de encargado aunque no haya abierto el escritorio:
   en el tuyo, a todo el equipo (al guardar le das "Ver y sus tareas"); en otros, a quien ya tiene permiso */
let SITE_TEAMRAW=null;
const siteCanDo=(d,em)=>['task','edit'].includes(d?.people?.[em]);
function siteTeamPlus(raw){
  SITE_TEAMRAW=raw;
  const d=window.APP_SITE?.desk?.(); if(!d||!SITE_MEMBERS) return raw;
  const have=new Set(raw.map(x=>x.id)), out=raw.slice();
  for(const m of SITE_MEMBERS){ if(!m.id||have.has(m.id)||!(d.mine||siteCanDo(d,m.email))) continue;
    have.add(m.id); out.push({id:m.id,joinedAt:9e15,invited:true}); }
  return out;
}
/* ¿al ponerlo de encargado en tu escritorio le vas a dar permiso? */
function siteNeedsGrant(id){ const d=window.APP_SITE?.desk?.(), m=siteMemberOf(id); return !!d?.mine&&!!m&&m.email!==APP_SITE.email()&&!siteCanDo(d,m.email); }
function siteGrantHint(sel){
  if(!sel) return; let hint=sel.parentNode?.querySelector(':scope > .st-grant');
  const id=sel.value, need=!!id&&siteNeedsGrant(id);
  if(!need){ hint?.remove(); return; }
  if(!hint){ hint=h('p',{class:'hint st-grant'}); sel.after(hint); }
  hint.textContent=`${person(id).name} todavía no tiene permiso en tu escritorio. Al guardar le doy "Ver y sus tareas": lo podrá ver sin cambiarlo y hacer las tareas que le asignes.`;
}
document.addEventListener('change',e=>{ if(e.target?.id==='e_who'||e.target?.id==='t_who') siteGrantHint(e.target); },true);
function siteTeamSync(){
  if(!SITE_TEAMRAW) return; const next=siteTeamPlus(SITE_TEAMRAW);
  if(next.map(x=>x.id).join()===S.team.map(x=>x.id).join()) return;
  S.team=next; refreshProfiles().then(()=>{ renderWhoFilter(); renderSoon(); if(TEAM?.isConnected) fillTeam(); });
}
/* el nombre de alguien del equipo que todavía no entra a Klox: su correo */
const siteNameOf=id=>siteMemberOf(id)?.email||'';
/* quitar a alguien del equipo: solo el dueño del equipo, y nunca a otro dueño ni a sí mismo */
function siteCanRemove(m){ return !!m&&!!window.APP_SITE?.teamOwner?.()&&!m.owner&&m.email!==APP_SITE.email(); }
function siteConfirmRemove(m,anchor){
  const nm=m.name||m.email;
  openMenu(anchor,[{label:`Sí, quitar a ${trunc(nm,28)} del equipo`,icon:ICON_X,danger:true,run:async()=>{
    try{ await APP_SITE.removeMember(m.email); toast(`${nm} ya no está en el equipo. Sus notas y su escritorio no se borraron.`); siteLoadMembers(true); }
    catch(e){ toast(e.message||'No se pudo quitar.'); } }}]);
}
/* hacer líder a cualquiera del equipo; en tu escritorio, si no tenía permiso, le das "Ver y sus tareas" */
function siteLeadItem(id){ if(!amLeader()||S.baseWrite===false||!id) return null;
  return isLeader(id)?{label:'Quitar como líder',icon:ICON_CROWN,run:()=>setLeader(id,false)}:{label:'Hacer líder',icon:ICON_CROWN,run:()=>{ setLeader(id,true); APP_SITE.ensureAccess?.(id); }}; }
function siteRemoveItem(id,anchor){ const m=siteMemberOf(id); return siteCanRemove(m)?{label:'Quitar del equipo…',icon:ICON_X,danger:true,run:()=>siteConfirmRemove(m,anchor)}:null; }
/* quienes están en el equipo y todavía no abren este escritorio */
function siteTeamExtra(){
  siteLoadMembers();
  const here=new Set(S.team.map(t=>t.id));
  return (SITE_MEMBERS||[]).filter(m=>m.id&&!here.has(m.id)).sort((a,b)=>(b.joined-a.joined)||(a.name||a.email).localeCompare(b.name||b.email)).map(m=>
    h('div',{class:'tm st-out','data-email':m.email},h('img',{class:'av',src:sitePic(m),alt:'',referrerpolicy:'no-referrer'}),
      h('span',{class:'tm-t',title:m.email},h('b',{text:m.name||m.email}),
        h('small',{text:m.joined?`${m.owner?'Dueño del equipo':'Miembro'} · todavía no abre este escritorio`:'Todavía no entra a Klox'})),
      m.joined&&canMsg()&&window.APP_SITE?.dmReady?.()?h('button',{class:'btn',type:'button',onclick:()=>{ closeOverlay(); openInbox(null,{tab:'msg',peer:m.id}); }},'Escribir'):null,
      siteCanRemove(m)||siteLeadItem(m.id)?h('button',{class:'ibtn',type:'button','aria-label':'Opciones de '+(m.name||m.email),onclick:e=>{ const a=e.currentTarget;
        openMenu(a,[siteLeadItem(m.id),siteCanRemove(m)?{label:'Quitar del equipo…',icon:ICON_X,danger:true,run:()=>siteConfirmRemove(m,a)}:null]); }},svgEl(ICON_DOTS)):null));
}
/* agregar al equipo (solo el dueño del equipo) */
function siteTeamAdd(){
  if(!window.APP_SITE?.teamOwner?.()) return null;
  const mine=!!APP_SITE.desk()?.mine;
  /* el panel se vuelve a dibujar cuando alguien entra: lo escrito y el foco se quedan */
  const em=h('input',{id:'st_em',type:'email',placeholder:'correo@gmail.com',autocomplete:'off',spellcheck:'false',oninput:e=>{ SITE_ADD.email=e.target.value; }}); em.value=SITE_ADD.email;
  if(document.activeElement?.id==='st_em') queueMicrotask(()=>document.getElementById('st_em')?.focus());
  const btn=h('button',{class:'btn blue',type:'button',id:'st_add',text:'Agregar'});
  const sel=h('select',{id:'st_role','aria-label':'Qué puede hacer en tu escritorio'},h('option',{value:'',text:'Nada, solo el suyo'}),
    ...Object.entries(SITE_PERM).map(([k,v])=>h('option',{value:k,text:k==='task'?'Ver y sus tareas':v.t}))); sel.value=SITE_ADD.role;
  sel.onchange=()=>{ SITE_ADD.role=sel.value; };
  const add=async()=>{ const v=(document.getElementById('st_em')||em).value.trim().toLowerCase(); if(!v){ em.focus(); return; }
    btn.disabled=true;
    try{ await APP_SITE.addMember(v,mine?SITE_ADD.role||null:null); em.value=''; SITE_ADD.email=''; const cur=document.getElementById('st_em'); if(cur) cur.value='';
      toast(`Listo: ${v} ya está en el equipo. Su escritorio se crea la primera vez que entre con esa cuenta de Google.`); siteLoadMembers(true); }
    catch(e){ toast(e.message||'No se pudo agregar.'); }
    finally{ btn.disabled=false; } };
  em.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); add(); } }); btn.onclick=add;
  return h('div',{class:'field st-team'},
    h('label',{class:'lbl',for:'st_em',text:'Agregar al equipo con su correo de Google'}),
    h('div',{class:'sh-row sh-inv'},em,btn),
    mine?h('label',{class:'st-chk',for:'st_role'},h('span',{text:'En tu escritorio:'}),sel):null,
    h('p',{class:'hint',text:'Cada persona tiene su propio escritorio, que se crea la primera vez que entra con su cuenta de Google.'}));
}
/* ---------- "Ver y sus tareas": lo asignado a ti se mueve aunque el escritorio sea de solo ver ---------- */
function siteMine(kind,x){ return !!x&&!!window.APP_SITE?.taskRole?.()&&!!S.me?.id&&taskWho(kind,x)===S.me.id; }
const canDo=(kind,x)=>!!x&&(!!x.__desk||S.baseWrite!==false||siteMine(kind,x));
/* una tarea de otro escritorio (sale en Mis pendientes del tuyo) se guarda en su escritorio */
function siteCol(x,col){ return x&&x.__desk?APP_SITE.deskDb(x.__desk).collection(col):S.db.collection(col); }
/* tus tareas de otros escritorios, en Mis pendientes de tu escritorio */
function siteRemoteTasks(uid){
  const d=window.APP_SITE?.desk?.(); if(!d?.mine||!uid||uid!==S.me?.id||!APP_SITE.remoteTasks) return [];
  const out=[], old=Date.now()-7*864e5;
  for(const set of APP_SITE.remoteTasks()){
    const note={id:null,title:set.desk.name||('Escritorio de '+(set.desk.ownerName||'alguien'))}, from=set.desk.id;
    if(set.col==='tickets') for(const t of set.docs){ if(t.assignee!==uid) continue; t.__desk=from;
      const done=taskDone('t',t); if(done&&(t.updatedAt||0)<old) continue;
      out.push({kind:'t',id:t.id,x:t,title:t.title||'(sin título)',prio:t.priority??0,due:null,end:null,done,seen:taskSeen('t',t),auto:taskAuto('t',t),note,block:null,remote:from}); }
    else for(const e of set.docs){ if(e.who!==uid||set.docs.some(o=>o.parent===e.id)) continue; e.__desk=from;
      const p=e.parent&&set.docs.find(o=>o.id===e.parent); if(p) e.__ptitle=p.title||'Sin título';
      const done=taskDone('e',e); if(done&&(e.doneAt||0)<old) continue;
      out.push({kind:'e',id:e.id,x:e,title:e.title||'Sin título',prio:e.priority??null,due:e.start||null,end:e.start?evEnd(e):null,done,seen:taskSeen('e',e),auto:taskAuto('e',e),note,block:null,remote:from}); }
  }
  return out;
}
