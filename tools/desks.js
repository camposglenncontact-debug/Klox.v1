/* ---------- web propia: cada quien tiene su escritorio y lo comparte con un link ---------- */
const ICON_SHARE='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3"/><path d="m7.5 7.5 4.5-4.5 4.5 4.5"/><path d="M5 11v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8"/></svg>';
const ICON_CARET='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
const ICON_HOME='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 11 9-7 9 7"/><path d="M5 9.5V20h5v-6h4v6h5V9.5"/></svg>';
const ICON_DESK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>';
const ICON_EYE='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const SITE_ROLE={edit:'Puedes editar',view:'Solo ver'};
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
  const paint=()=>{ const d=APP_SITE.desk(); if(!d) return;
    desk.hidden=false; share.hidden=false; enter.hidden=!d.anon;
    desk.replaceChildren(h('span',{class:'t',text:d.name||'Escritorio'}),svgEl(ICON_CARET));
    desk.setAttribute('aria-label',`${d.name||'Escritorio'}. Cambiar de escritorio`);
    role.hidden=d.mine; role.textContent=SITE_ROLE[d.role]||'';
    share.setAttribute('aria-label',d.mine?'Compartir tu escritorio':'Compartir este escritorio');
    if(SHARE?.isConnected) fillShare(); };
  APP_SITE.onDesk(paint); claude.use('user').then(paint);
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
    const sel=h('select',{id:'sh_role','aria-label':'Qué puede hacer',onchange:e=>{ dr.role=e.target.value; }},h('option',{value:'view',text:'Puede ver'}),h('option',{value:'edit',text:'Puede editar'}));
    sel.value=dr.role;
    const add=async()=>{ const v=em.value.trim().toLowerCase(), r=sel.value; if(!v){ em.focus(); return; }
      try{ await APP_SITE.setPerson(v,r); dr.email=''; const cur=document.getElementById('sh_em'); if(cur) cur.value='';
        toast(`Listo: ${v} ${r==='edit'?'puede editar':'puede ver'} tu escritorio. Mándale el link.`); }
      catch(e){ toast(e.message||'No se pudo agregar.'); } };
    em.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); add(); } });
    const ppl=Object.entries(d.people).sort((a,b)=>a[0].localeCompare(b[0]));
    const set=(e,r)=>()=>APP_SITE.setPerson(e,r).catch(x=>toast(x.message||'No se pudo cambiar.'));
    body.push(h('div',{class:'field'},h('label',{class:'lbl',for:'sh_em',text:'Agregar a alguien con su correo de Google'}),
        h('div',{class:'sh-row sh-inv'},em,sel,h('button',{class:'btn sh-add',type:'button',id:'sh_add',onclick:add,text:'Agregar'}))),
      ppl.length?h('div',{class:'team-list sh-list'},ppl.map(([e,r])=>h('div',{class:'tm'},
        h('span',{class:'sh-av','aria-hidden':'true',text:(e[0]||'?').toUpperCase()}),
        h('span',{class:'tm-t'},h('b',{text:e}),h('small',{},svgEl(r==='edit'?ICON_PEN:ICON_EYE),r==='edit'?'Puede editar':'Puede ver')),
        h('button',{class:'ibtn',type:'button','aria-label':'Cambiar el acceso de '+e,onclick:ev=>openMenu(ev.currentTarget,[
          r==='edit'?{label:'Que solo pueda ver',icon:ICON_EYE,run:set(e,'view')}:{label:'Que pueda editar',icon:ICON_PEN,run:set(e,'edit')},
          {label:'Quitar acceso',icon:ICON_X,danger:true,run:set(e,null)}])},svgEl(ICON_DOTS)))))
      :h('p',{class:'hint',text:'Todavía no agregas a nadie. Quien agregues entra con su cuenta de Google, aunque el link diga "Nadie entra".'}),
      h('p',{class:'gp-hint',text:'Para cambiar algo siempre hay que entrar con Google. Los recordatorios y mensajes privados de cada persona no se comparten.'}));
  } else {
    const who=d.ownerName?'de '+d.ownerName:'de otra persona';
    body.push(h('p',{class:'hint',text:d.anon
      ?`Estás viendo el escritorio ${who} sin iniciar sesión. Si te dieron permiso de editar, entra con la cuenta de Google que te agregaron.`
      :`${d.role==='edit'?'Puedes editar':'Puedes ver'} el escritorio ${who}. Solo su dueño decide quién más entra.`}));
    if(d.anon) body.push(h('button',{class:'btn blue',type:'button',style:'align-self:flex-start',onclick:()=>APP_SITE.signInGoogle(),text:'Entrar con Google'}));
  }
  SHARE.replaceChildren(h('div',{class:'pop-head'},h('h2',{id:'sh_t',text:d.mine?'Compartir tu escritorio':'Compartir'}),closeBtn()),h('div',{class:'pop-body'},body));
  if(had) document.getElementById(had)?.focus();
}
