/* Spanish · Puesto fijo: credencial revocable guardada en este perfil de navegador. */
(()=>{
 'use strict';
 const route='https://spanish-auditoria-live.onrender.com/index.html?fichaje=1&pc=1';
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(v);
 const encode=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
 const storage=(op,key,value)=>new Promise((resolve,reject)=>{
  if(!window.indexedDB)return reject(new Error('Usá Chrome o Edge en una ventana normal.'));
  const req=indexedDB.open('spanish-pc-autorizada-v1',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('credencial');
  req.onerror=()=>reject(new Error('No se pudo abrir el almacenamiento local.'));
  req.onblocked=()=>reject(new Error('Cerrá las otras pestañas de fichaje y volvé a abrir.'));
  req.onsuccess=()=>{
   const db=req.result;
   try{
    const t=db.transaction('credencial',op==='get'?'readonly':'readwrite'),store=t.objectStore('credencial');
    const q=op==='get'?store.get(key):op==='delete'?store.delete(key):store.put(value,key);
    t.oncomplete=()=>{db.close();resolve(q.result)};
    t.onabort=t.onerror=()=>{db.close();reject(new Error('No se pudo guardar la autorización en este navegador.'))};
   }catch(e){db.close();reject(e);}
  };
 });
 let credential=null;
 function pane(title,message,form){
  const main=document.querySelector('.kwrap');if(!main)return;
  let el=document.getElementById('kPcPair');
  if(!el){el=document.createElement('section');el.id='kPcPair';el.className='kcard';main.appendChild(el)}
  kioskShow('kPcPair');el.classList.remove('hide');
  el.innerHTML='<h2>'+kioskEsc(title)+'</h2><p class="small muted">'+kioskEsc(message)+'</p>'+
   (form?'<form id="kPcEnroll" autocomplete="off" novalidate><label class="small" for="kPcCode">Código de Administración</label><input id="kPcCode" class="kpin" style="font-size:19px;letter-spacing:.16em" type="text" maxlength="14" autocomplete="off" autocapitalize="characters" spellcheck="false"><button id="kPcSave" type="submit" class="kprimary">Autorizar esta PC</button></form>':
   '<button id="kPcRetry" class="ksecondary" type="button">Reintentar</button>')+'<div id="kPcMsg" class="kmsg" role="status"></div>';
  if(form)el.querySelector('form').onsubmit=enroll;
  else el.querySelector('#kPcRetry').onclick=prepare;
 }
 async function prepare(){
  credential=null;
  try{
   if(!window.isSecureContext||!window.crypto?.subtle)throw new Error('Abrí el enlace HTTPS en Chrome o Edge.');
   const stored=await storage('get','pc');
   if(stored?.privateKey?.extractable===false&&uuid(stored.terminalId)){
    const status=await kioskApi('terminal_state',{terminal_id:stored.terminalId});
    if(status.active===true){credential=stored;document.getElementById('kPcPair')?.remove();kioskShow('kList');await kioskLoadEmployees();return true;}
    await storage('delete','pc');
   }
   pane('PC del bar','Autorizá este navegador una sola vez con el código de Administración.',true);
  }catch(e){pane('PC del bar',e.status?e.message:'No pude verificar esta PC. Usá Chrome o Edge en una ventana normal y revisá la conexión.',false);}
  return false;
 }
 async function enroll(event){
  event.preventDefault();
  const form=event.currentTarget,btn=form.querySelector('button'),field=form.querySelector('input');
  if(btn.disabled)return;
  const code=field.value.replace(/\s|-/g,'').toUpperCase();
  if(!/^[0-9A-F]{12}$/.test(code)){kioskMsg('kPcMsg','Ingresá los 12 caracteres del código.');return;}
  btn.disabled=true;kioskMsg('kPcMsg','Autorizando…',true);
  try{
   const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
   if(pair.privateKey.extractable!==false)throw new Error('El navegador no admite guardar una clave protegida.');
   await storage('put','probe',pair.privateKey);
   const canStore=await storage('get','probe');
   await storage('delete','probe');
   if(!canStore||canStore.extractable!==false)throw new Error('No se puede guardar la autorización en este perfil.');
   const publicKey=encode(await crypto.subtle.exportKey('raw',pair.publicKey));
   const next=await kioskApi('terminal_pair',{code,pub_key:publicKey});
   if(!uuid(next.terminal_id))throw new Error('La autorización no se confirmó. Solicitá un código nuevo.');
   field.value='';
   await storage('put','pc',{terminalId:next.terminal_id,privateKey:pair.privateKey});
   await prepare();
  }catch(e){kioskMsg('kPcMsg',e.status?e.message:(e.name==='AbortError'||e instanceof TypeError?'No se confirmó. Generá otro código y volvé a intentar.':e.message));}
  finally{btn.disabled=false;}
 }
 async function proof(token,expected){
  if(!credential?.privateKey||!uuid(credential.terminalId))throw new Error('Primero autorizá la PC del bar.');
  const t=await kioskApi('terminal_challenge',{token,terminal_id:credential.terminalId});
  if(!uuid(t.challenge))throw new Error('No se confirmó la autorización de la PC.');
  const payload=JSON.stringify(['SPANISH-PC-PUNCH-V1',credential.terminalId,t.challenge,token,expected.action,expected.id??'']);
  const signature=encode(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},credential.privateKey,new TextEncoder().encode(payload)));
  return {id:credential.terminalId,challenge:t.challenge,signature};
 }
 function renderAdmin(status,code=''){
  M('<h3>PC del bar</h3><p class="small">'+(status.active?'Hay un navegador autorizado.':'Todavía no hay una PC autorizada.')+'</p>'+
   '<div class="calc">En la PC abrí <a target="_blank" rel="noopener" href="'+route+'">Fichaje de la PC</a>. Ingresá el código una sola vez. Los empleados siguen usando su PIN.</div>'+
   (code?'<div class="calc"><b id="saPcVisibleCode" style="font-size:22px;letter-spacing:.13em;overflow-wrap:anywhere">'+esc(code)+'</b><div class="small">Vence en 10 minutos. No lo reenvíes.</div></div>':'')+
   '<button id="saPcNewCode" class="primary" style="width:100%;min-height:44px" type="button" onclick="window.saFichajePc.newCode()">Generar código</button>'+
   '<button style="width:100%;min-height:44px;margin-top:6px" type="button" onclick="window.saFichajePc.revoke()">Revocar accesos y códigos</button>');
 }
 async function admin(){
  const r=await sb.rpc('audit_pc_admin',{p_action:'STATUS'});
  if(r.error)return A(r.error.message);
  renderAdmin(r.data||{});
 }
 async function newCode(){
  const b=document.getElementById('saPcNewCode');if(!b||b.disabled)return;
  b.disabled=true;
  try{
   const result=await sb.rpc('audit_pc_admin',{p_action:'NEW_CODE'});
   if(result.error)return A(result.error.message);
   const current=await sb.rpc('audit_pc_admin',{p_action:'STATUS'});
   if(!b.isConnected)return;
   renderAdmin(current.data||{},result.data?.code||'');
  }finally{b.disabled=false;}
 }
 async function revoke(){
  if(!confirm('¿Quitar el acceso a la PC y cancelar los códigos pendientes?'))return;
  const r=await sb.rpc('audit_pc_admin',{p_action:'REVOKE'});
  if(r.error)return A(r.error.message);renderAdmin(r.data||{});
 }
 window.saFichajePc={prepare,proof,admin,newCode,revoke};
})();
