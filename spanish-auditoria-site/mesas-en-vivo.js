function spanPOSLive(root, load, onVoid) {
  let last=null,pending=false,timer=null,generation=0,tab='open';
  const clock=new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Buenos_Aires',dateStyle:'short',timeStyle:'medium'});
  const qty=new Intl.NumberFormat('es-AR',{maximumFractionDigits:4});
  const labels={DELETE_ITEM:'Ítem quitado',VOID_ITEM:'Ítem anulado',ANULAR_MESA:'Mesa anulada',VOID_ORDER:'Mesa anulada',ADMIN_HISTORY_VOID:'Anulada después del cobro',POST_CLOSE_VOID_ORDER:'Anulada después del cobro',ADMIN_DELETE_TABLE:'Mesa quitada del plano',ADMIN_TOGGLE_TABLE:'Mesa ocultada',CHANGE_TABLE:'Cambio de mesa'};
  const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n;};
  const fmt=at=>Number.isFinite(at)&&at>0&&at<8640000000000?clock.format(new Date(at*1000)):'';
  const ageText=n=>Math.floor(n/60)+' min '+(n%60)+' s';
  const isItem=r=>r.kind==='DELETE_ITEM'||r.kind==='VOID_ITEM';
  const group=r=>r.kind==='CHANGE_TABLE'?4:!isItem(r)?3:!Number.isInteger(r.age)||r.age<0?2:r.age>600?0:1;
  const money=c=>Number.isSafeInteger(c)?new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS',maximumFractionDigits:0,minimumFractionDigits:0}).format(c/100):'—';
  let selected=null;
  const state=(row,d)=>!row?last?.live&&d&&!d.open_truncated?['Libre','free']:['Sin dato actual','unknown']:row.state==='READY'?['Listo','ready']:row.state==='PENDING'?['Pendiente','pending']:row.state==='IN_KITCHEN'?['En cocina','prep']:['Ocupada','open'];
  const abbreviated=name=>name.replace(/^Mesa\s+(\d+)$/i,'M $1').replace(/^(\d+) - Vidriera$/i,'V $1').replace(/^(\d+) - Fuera$/i,'F $1').replace(/^(\d+) - Barra$/i,'Bar $1');
  function tile(label,row,d,compact=false){
    const [caption,style]=state(row,d),node=el('button',null,'pos-live-tile pos-live-'+style);
    node.type='button';node.setAttribute('aria-pressed',String(selected===label));node.setAttribute('aria-label',label+' · '+caption+(row?.total_cents!=null?' · '+money(row.total_cents):''));
    node.append(el('strong',label,compact?'pos-live-full-name':null));
    if(compact)node.append(el('strong',abbreviated(label),'pos-live-compact-name'));
    node.append(el('small',row?.total_cents!=null?money(row.total_cents):caption));
    node.onclick=()=>{selected=selected===label?null:label;render();if(selected)root.querySelector('.pos-live-detail')?.scrollIntoView({block:'nearest',behavior:'auto'});};return node;
  }
  function detail(label,row,d){
    const box=el('div',null,'pos-live-detail');box.append(el('h3',label+' · '+state(row,d)[0]));
    if(row?.total_cents!=null){box.append(el('strong','Total '+money(row.total_cents)),el('small',' · Pedido #'+row.id));
      if(Array.isArray(row.items)){for(const item of row.items){const line=el('div',null,'pos-live-detail-line'),desc=el('div',qty.format(item.qty)+' × '+item.name);if(item.garnish)desc.append(el('small',item.garnish));line.append(desc,el('strong',money(item.total_cents)));box.append(line);}}
      if(row.items_truncated)box.append(el('small','Detalle parcial. El total se conserva.'));
      if(last?.live&&row.annul_allowed===true&&!row.items_truncated&&typeof onVoid==='function'&&/^[a-f0-9]{64}$/.test(row.revision||'')){
        const cancel=el('button','Anular mesa');cancel.type='button';cancel.style.background='#b91c1c';cancel.style.color='white';cancel.style.marginTop='10px';cancel.onclick=()=>onVoid(row,last?.void_without_pin===true);box.append(cancel);
      }
    }else if(row)box.append(el('p','Esperando el detalle del pedido.'));
    else box.append(el('p',last?.live?'Sin consumo cargado.':'Sin dato actualizado de consumo.'));
    return box;
  }
  function summary(d){
    const wrap=el('div',null,'pos-live-summary'),s=d?.stats;
    const card=(label,value,subtitle,accent=false)=>{const k=el('div',null,'pos-live-kpi'+(accent?' pos-live-kpi-highlight':''));k.append(el('small',label),el('strong',value));if(subtitle)k.append(el('em',subtitle));wrap.append(k);};
    card('Ocupación salón',s&&s.salon_total>0?Math.round(100*s.salon_occupied/s.salon_total)+'%':'—',s?s.salon_occupied+' de '+s.salon_total+' mesas':'Esperando datos');
    card('Cocina pendiente',s?s.kitchen_pending_orders+' / '+s.kitchen_food_orders:'—',s?'Pedidos con comida · '+s.kitchen_unsent+' sin enviar · '+s.kitchen_in_prep+' en preparación':'Esperando datos');
    card('Venta total',s?money(s.paid_cents+s.pending_cents):'—',s?'Cobrado + por cobrar':'Esperando datos',true);
    card('Por cobrar',s?money(s.pending_cents):'—',s?s.pending_orders+' pedidos abiertos':'Esperando datos');
    if(s){const p=el('div','Cobrado: '+money(s.paid_cents)+' · '+s.paid_orders+' pedidos');p.style.gridColumn='1 / -1';p.style.fontSize='12px';p.style.textAlign='center';wrap.append(p);}
    return wrap;
  }
  function floor(d){
    const wrap=el('div'), rows=Array.isArray(d?.open)?d.open:[], byName=new Map();
    for(const row of rows)if(!byName.has(row.table))byName.set(row.table,row);
    const raw=Array.isArray(d?.layout)?d.layout:Array.isArray(last?.floor_layout)?last.floor_layout:[];
    const layout=raw.slice(0,100).filter(x=>Array.isArray(x)&&typeof x[0]==='string');
    const isChannel=x=>x[5]===1||x[5]===true;
    const placed=layout.filter(x=>!isChannel(x)&&x.slice(1,5).length===4&&x.slice(1,5).every(v=>Number.isFinite(v)&&Math.abs(v)<=10000)&&x[3]>0&&x[4]>0);
    const done=new Set();
    const fromLayout=(x,compact)=>{done.add(x[0]);return tile(x[0],byName.get(x[0]),d,compact);};
    if(placed.length){
      wrap.append(el('h3','Salón · tocá una mesa'));
      const scroller=el('div',null,'pos-live-map-scroll');scroller.setAttribute('aria-label','Plano del salón');
      const map=el('div',null,'pos-live-map');
      const left=Math.min(...placed.map(x=>x[1]))-5,top=Math.min(...placed.map(x=>x[2]))-5;
      const width=Math.max(...placed.map(x=>x[1]+x[3]))-left+5,height=Math.max(...placed.map(x=>x[2]+x[4]))-top+5;
      map.style.aspectRatio=width+' / '+height;
      for(const x of placed){const n=fromLayout(x,true);n.style.left=(100*(x[1]-left)/width)+'%';n.style.top=(100*(x[2]-top)/height)+'%';n.style.width=(100*x[3]/width)+'%';n.style.height=(100*x[4]/height)+'%';map.append(n);}
      scroller.append(map);wrap.append(scroller);
      const legend=el('div',null,'pos-live-legend');for(const [label,style] of [['Libre','free'],['Pendiente','pending'],['En cocina','prep'],['Ocupada / Lista','open'],['Sin dato','unknown']])legend.append(el('span',label,'pos-live-'+style));wrap.append(legend);
    }
    const channels=layout.filter(x=>isChannel(x)&&((x[3]>0&&x[4]>0)||x[0]==='MEFA / Rafa'||byName.has(x[0])));
    if(channels.length){wrap.append(el('h3','Canales'));const area=el('div',null,'pos-live-channel');for(const x of channels)area.append(fromLayout(x,false));wrap.append(area);}
    const other=rows.filter(r=>!done.has(r.table));
    if(other.length){wrap.append(el('h3',placed.length?'Otras mesas abiertas':'Mesas abiertas'));const area=el('div',null,'pos-live-channel');for(const r of other)area.append(tile(r.table||'Mesa sin identificar',r,d));wrap.append(area);}
    if(!placed.length&&!other.length)wrap.append(el('p',d?'No hay mesas abiertas en el último registro.':'Sin registro de mesas disponible.'));
    if(selected)wrap.append(detail(selected,byName.get(selected),d));
    if(d?.open_truncated)wrap.append(el('p','Vista parcial: hasta 80 mesas abiertas.'));
    return wrap;
  }
  const exactMoney=c=>Number.isSafeInteger(c)&&c%100!==0?new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS',minimumFractionDigits:2,maximumFractionDigits:2}).format(c/100):money(c);
  function following(c, separate=false) {
    const b=el('div',null,'pos-live-follow');
    b.append(el('strong',separate?'Siguiente ocupación (otro pedido)':'Seguimiento del mismo pedido'));
    b.append(el('small','Pedido #'+c.order_id+' · '+(c.table||'Mesa sin identificar')+' · '+({PAID:'Cerrado',OPEN:'Abierto',VOID:'Anulado',OTHER:'Estado sin confirmar'}[c.status]||'Estado sin confirmar')));
    if(separate&&c.opened_at)b.append(el('small','Apertura: '+fmt(c.opened_at)));
    const actions=[];
    for(const m of (c.moves||[]))actions.push({at:m.at,text:fmt(m.at)+' · Traslado: '+m.from+' → '+m.to});
    for(const p of (c.payments||[]))actions.push({at:p.at,text:fmt(p.at)+' · '+p.method+' · '+exactMoney(p.amount_cents)});
    actions.sort((a,b)=>a.at-b.at);
    for(const a of actions)b.append(el('div',a.text,'pos-live-follow-line'));
    if(c.moves_truncated||c.payments_truncated)b.append(el('small','Algunos movimientos no se muestran; el total se conserva.'));
    if(c.paid_cents>0)b.append(el('strong','Cobrado después: '+exactMoney(c.paid_cents),'pos-live-follow-total'));
    else b.append(el('small','Sin cobros posteriores registrados.'));
    if(c.status==='VOID')b.append(el('small','Pedido anulado: los cobros históricos no representan una venta vigente.','pos-live-alert'));
    if((c.items||[]).length){
      b.append(el('small',c.basis==='FINAL_ORDER'?'Ítems de la cuenta final (importes sin asignación al cobro)':c.basis==='PARTLY_ALLOCATED'?'Ítems con cobro identificado (parcial)':'Ítems cobrados después'));
      for(const i of c.items){
        const line=el('div',null,'pos-live-detail-line'), desc=el('div',qty.format(i.qty)+' × '+i.name);
        if(i.garnish)desc.append(el('small',i.garnish));
        line.append(desc,el('strong',exactMoney(i.total_cents)));b.append(line);
      }
    }
    if(c.items_truncated)b.append(el('small','Detalle parcial. Importes totales conservados.'));
    if(c.paid_cents>0&&c.basis==='NONE'&&!c.items_truncated)b.append(el('small','El registro no vincula ítems individuales a estos cobros.'));
    if(!separate&&c.next_occupation)b.append(following(c.next_occupation,true));
    return b;
  }
  function eventCard(row,index){
    const n=el('article',null,'pos-live-card');
    n.append(el('strong',row.table||'Mesa sin identificar'),el('div',labels[row.kind]||'Movimiento de auditoría'));
    if(isItem(row)){
      n.append(el('div',(row.item||'Producto no registrado')+' · Cantidad: '+(Number.isFinite(row.qty)?qty.format(row.qty):'no registrada')));
      const mode={DEC_QTY:'Redujo la cantidad',VOID_LINE:'Quitó la línea completa'}[row.mode]||'Forma de quita no registrada';
      n.append(el('small',mode+(row.source==='MOBILE_DRAFT'?' · Mozo móvil, antes de guardar':'')));
    }
    const time=fmt(row.at),loaded=fmt(row.loaded_at);
    n.append(el('small',(time?time+' · ':'')+'Usuario: '+(row.user||'no registrado')));
    if(loaded)n.append(el('small','Cargado: '+loaded));
    if(index<=1)n.append(el('small','Tiempo desde la carga: '+ageText(row.age),index===0?'pos-live-alert':null));
    const flags=Array.isArray(row.flags)?row.flags:[];
    const markers=[flags.includes('SENT')?'Ya enviado':'',flags.includes('PAID_VOID')?'Después del cobro':''].filter(Boolean);
    if(row.kind!=='CHANGE_TABLE'){
      const printStatus=prefix=>flags.includes(prefix+'_PRINTED')?'impresión registrada':flags.includes(prefix+'_NO_PRINT')?'sin impresión registrada':'sin dato verificable';
      n.append(el('small','Comanda de trabajo: '+printStatus('WORK'),flags.includes('WORK_PRINTED')?'pos-live-alert':null));
      n.append(el('small','Comanda de cocina: '+printStatus('KITCHEN'),flags.includes('KITCHEN_PRINTED')?'pos-live-alert':null));
    }
    if(markers.length)n.append(el('small',markers.join(' · '),'pos-live-alert'));
    if(Number.isSafeInteger(row.removed_cents))n.append(el('small','Importe retirado: '+exactMoney(row.removed_cents),'pos-live-alert'));
    if(row.kind!=='CHANGE_TABLE')n.append(el('small','Motivo: '+(row.reason||'no registrado')+(Number.isSafeInteger(row.id)?' · Registro POS #'+row.id:'')));
    else if(Number.isSafeInteger(row.id))n.append(el('small','Registro POS #'+row.id));
    if(row.followup)n.append(following(row.followup));
    else n.append(el('small','Seguimiento del pedido aún no disponible.'));
    return n;
  }
  function events(d){
    const wrap=el('div'),rows=Array.isArray(d?.events)?d.events:[],groups=[[],[],[],[]];
    for(const r of rows)if(r.kind!=='CHANGE_TABLE')groups[group(r)].push(r);
    const titles=['Bajas después de 10 minutos','Bajas hasta 10 minutos','Bajas sin tiempo registrado','Otras anulaciones'];
    for(const [i,list] of groups.entries()){
      const section=el('section',null,'pos-live-event-group');
      section.append(el('h3',titles[i]+' ('+list.length+')'));
      const cards=el('div',null,'pos-live-cards');
      if(!list.length)cards.append(el('small',d?'Sin movimientos en este grupo.':'Sin datos disponibles.'));
      for(const row of list)cards.append(eventCard(row,i));
      section.append(cards);wrap.append(section);
    }
    if(d?.events_truncated)wrap.append(el('p','Vista parcial: últimos 35 movimientos del día.'));
    return wrap;
  }
  function render(message){
    const d=last?.snapshot;
    const tools=el('div',null,'pos-live-actions');
    for(const [key,label] of [['open','Mesas'],['events','Anulaciones']]){
      const b=el('button',label);b.type='button';b.setAttribute('aria-pressed',String(key===tab));b.onclick=()=>{tab=key;render(message);};tools.append(b);
    }
    const status=el('p',message||(d?(last.live?'En vivo · '+fmt(d.captured):'Sin sincronización reciente · Último dato: '+fmt(d.captured)):'Esperando datos del bar.'),'pos-live-status');status.setAttribute('role','status');
    root.replaceChildren(status,summary(d),tools,tab==='open'?floor(d):events(d));
  }
  async function refresh(){
    if(pending||root.closest('section')?.classList.contains('hide')||document.hidden)return;
    pending=true;const request=++generation;
    try{const next=await load();if(request!==generation)return;last=next;render();}
    catch(e){
      if(request!==generation)return;
      if(e?.status===401){last=null;render('Vista disponible solo para el titular.');}
      else{const recent=last?.snapshot;if(last)last={...last,live:false};render(recent?'Sin conexión · Último dato: '+fmt(recent.captured):'No hay conexión con la vista del POS.');}
    }finally{if(request===generation)pending=false;}
  }
  return {start(){if(timer===null){refresh();timer=setInterval(refresh,20000);}},stop(){if(timer!==null)clearInterval(timer);timer=null;generation++;pending=false;last=null;root.replaceChildren();},refresh};
}

(()=>{'use strict';
const U='https://pgtrdfukjkigvmsrcxlr.supabase.co/functions/v1/',API=U+'spanish-auditoria-pc-status/owner-device',LOGIN=U+'spanish-auditoria-login-public',VOID=U+'spanish-auditoria-pc-status/owner-void';
const man=new URLSearchParams(location.search).get('administrar')==='1';
const $=id=>document.getElementById(id),enc=new TextEncoder(),MAX=30*86400000;
const form=$('linkForm'),linkPanel=$('linkPanel'),loading=$('loading'),app=$('app'),root=$('ownerRoot'),managePanel=$('managePanel');
let grant=null,panel=null,admin=null,adminTimer=null,busy=false,lastTs=0;
function say(text){$('message').textContent=text||''}
function err(status,message){return Object.assign(new Error(message||'Error'),{status})}
function errorText(e){
 if(e?.message==='device_limit')return 'Ya hay cinco dispositivos vinculados. Entrá a Dispositivos y revocá uno que no uses.';
 if(e?.message==='clock')return 'La fecha u hora de este dispositivo no coincide. Activá el ajuste automático de fecha y hora.';
 if(e?.status===401)return 'Acceso vencido o revocado. Vinculá nuevamente este dispositivo.';
 if(e?.name==='AbortError')return 'La conexión tardó demasiado. Reintentá.';
 if(e?.message==='storage')return 'Este navegador no pudo guardar una clave privada. Abrí el acceso como app desde Safari.';
 return 'No se pudo conectar. Revisá Internet y reintentá.';
}
async function post(url,body,token){
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
 try{const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...(token?{'X-Audit-Session':token}:{})},body:JSON.stringify(body),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});
  let d={};try{d=await r.json()}catch{}
  if(!r.ok)throw err(r.status,d.error||'request_failed');return d;
 }finally{clearTimeout(timeout)}
}
async function pinLogin(pin){
 const r=await post(LOGIN,{pin});
 if(r.role!=='ADMIN'||typeof r.token!=='string'||!(/^[A-Za-z0-9_-]{43}$/).test(r.token))throw err(401,'unauthorized');
 return r.token
}
async function adminEnd(token){if(token)try{await post(API,{action:'admin-end'},token)}catch{}}
function dbOpen(){
 return new Promise((resolve,reject)=>{
  if(!window.indexedDB||!window.crypto?.subtle)return reject(err(0,'storage'));
  let req;try{req=indexedDB.open('spanish-owner-device-v1',1)}catch{return reject(err(0,'storage'))}
  req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('keys'))req.result.createObjectStore('keys')};
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(err(0,'storage'));req.onblocked=()=>reject(err(0,'storage'));
 })
}
async function database(mode,task){
 const db=await dbOpen();
 return new Promise((resolve,reject)=>{
  let tx,request,value;try{tx=db.transaction('keys',mode);request=task(tx.objectStore('keys'))}catch{db.close();reject(err(0,'storage'));return}
  request.onsuccess=()=>{value=request.result};request.onerror=()=>reject(err(0,'storage'));
  tx.oncomplete=()=>{db.close();resolve(value)};tx.onerror=()=>{db.close();reject(err(0,'storage'))};tx.onabort=()=>{db.close();reject(err(0,'storage'))};
 })
}
const getGrant=()=>database('readonly',s=>s.get('grant'));
const saveGrant=value=>database('readwrite',s=>s.put(value,'grant'));
const eraseGrant=()=>database('readwrite',s=>s.delete('grant'));
const to64=x=>btoa(String.fromCharCode(...new Uint8Array(x))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
function validGrant(g){return g&&typeof g.id==='string'&&g.privateKey?.type==='private'&&g.privateKey.extractable===false&&Date.parse(g.expires_at)>Date.now()}
async function signed(action,retry=false){
 if(!validGrant(grant))throw err(401,'unauthorized');
 const ts=Math.max(Date.now(),lastTs+1);lastTs=ts;
 const bytes=enc.encode('SPANISH-OWNER-DEVICE-V1\n'+action+'\n'+grant.id+'\n'+ts);
 const signature=to64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},grant.privateKey,bytes));
 try{return await post(API,{action,id:grant.id,ts,signature})}catch(e){
  if(e.status===409&&!retry){lastTs+=1000;return signed(action,true)}throw e
 }
}
function showLink(message=''){
 panel?.stop();panel=null;app.hidden=true;managePanel.hidden=true;loading.hidden=true;linkPanel.hidden=false;say(message);
}
async function loseGrant(message){
 grant=null;try{await eraseGrant()}catch{}showLink(message);
}
async function signVoid(action,id,row,reason,token){
 if(!validGrant(grant))throw err(401,'unauthorized');
 const ts=Date.now(),msg=['SPANISH-OWNER-VOID-V1',action,grant.id,id,ts,...(action==='enqueue'?[row.id,row.revision,row.total_cents,reason]:[])];
 const signature=to64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},grant.privateKey,enc.encode(JSON.stringify(msg))));
 return post(VOID,{action,id,grant_id:grant.id,ts,signature,...(action==='enqueue'?{order_id:row.id,revision:row.revision,total_cents:row.total_cents,reason}:{})},token)
}
let voidDialog=null;
function openVoid(row,noPin=false){
 if(voidDialog?.open)return;
 const d=document.createElement('dialog');voidDialog=d;d.style.cssText='width:min(92vw,430px);max-width:92vw;border:1px solid #cbd5e1;border-radius:12px;padding:16px;background:#fff;color:#172a60;box-shadow:0 16px 50px #0005';
 const e=(tag,txt)=>{const n=document.createElement(tag);n.textContent=txt||'';return n};
 const title=e('h2','Anular '+row.table);title.style.marginTop='0';
 const total=e('strong',new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS'}).format(row.total_cents/100)+' · Pedido #'+row.id);
 const details=e('p','Esta anulación libera la mesa y conserva el registro. No se puede anular si tiene un cobro o si cambió el pedido.');
 const reason=e('input');reason.placeholder='Motivo obligatorio';reason.maxLength=120;reason.autocomplete='off';
 const pin=e('input');pin.type='password';pin.inputMode='numeric';pin.maxLength=4;pin.autocomplete='off';
 const status=e('p','');status.setAttribute('role','status');status.style.cssText='font-size:14px;font-weight:650;min-height:20px';
 const cancel=e('button','Volver'),ok=e('button','Confirmar anulación');cancel.type=ok.type='button';ok.style.cssText='background:#b91c1c;color:white;border-color:#b91c1c;margin-left:8px';
 const actions=e('div');actions.style.cssText='display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap';actions.append(cancel,ok);
 d.append(title,total,details,e('label','Motivo'),reason);if(!noPin)d.append(e('label','Tu PIN de Auditoría (no el PIN de Caja)'),pin);else d.append(e('p','Autorización: tu iPhone vinculado como administrador.'));d.append(status,actions);
 document.body.append(d);d.showModal();
 let submitting=false;const close=()=>{d.close();d.remove();voidDialog=null};
 cancel.onclick=()=>{if(!submitting)close()};d.addEventListener('cancel',ev=>{if(submitting)ev.preventDefault();else{d.remove();voidDialog=null}});
 const label={APPLIED:'Mesa anulada. Quedó registrada en Auditoría.',ALREADY_APPLIED:'Mesa anulada. Quedó registrada en Auditoría.',ORDER_CHANGED:'La mesa cambió. Actualizá y verificá la cuenta.',PAYMENTS_PRESENT:'La mesa ya tiene cobros. No se anuló.',NO_ADMIN:'El POS no pudo identificar al administrador.',EXPIRED:'La autorización venció. No se anuló.',ORDER_NOT_OPEN:'El pedido ya no está abierto.',INVALID:'La operación no pudo validarse.'};
 ok.onclick=async()=>{
  if(submitting)return;const why=reason.value.trim(),p=pin.value;pin.value='';
  if(!why||(!noPin&&!(/^\d{4}$/).test(p))){status.textContent=noPin?'Ingresá el motivo.':'Ingresá el motivo y tu PIN de Auditoría.';return}
  submitting=true;ok.disabled=cancel.disabled=reason.disabled=pin.disabled=true;status.textContent='Verificando autorización…';let token=null, id=null, accepted=false, terminal=false;
  try{
   if(!noPin)token=await pinLogin(p);id=crypto.randomUUID();
   try{const r=await signVoid('enqueue',id,row,why,token);accepted=!!r.command;}
   catch(err){if(err.status===401||err.status===409||err.status===400){status.textContent=err.status===401?'No autorizado. Actualizá tu acceso privado.':(err.message==='pc_offline'?'La PC no responde; no se envió la anulación.':'El pedido cambió o ya hay una solicitud; actualizá la mesa.');terminal=true;return;} }
   finally{await adminEnd(token);token=null;}
   status.textContent=accepted?'Autorizada. Esperando confirmación del POS…':'Comprobando si se recibió la solicitud…';
   const until=Date.now()+105000;
   while(Date.now()<until){
    try{
     const r=await signVoid('status',id);
     if(r.command&&['DONE','REJECTED','EXPIRED'].includes(r.command.status)){
      status.textContent=label[r.command.result]||'El POS rechazó la operación.';terminal=true;panel?.refresh();return;
     }
    }catch(err){if(err.status===404&&!accepted){terminal=true;status.textContent='No se recibió la solicitud. Actualizá la cuenta antes de reintentar.';return}}
    await new Promise(r=>setTimeout(r,2300));
   }
   status.textContent='No se pudo confirmar la respuesta del POS. Actualizá el mapa y verificá Auditoría antes de volver a anular.';
  }catch(err){status.textContent=err.status===401?'PIN de Auditoría incorrecto.':'No se pudo autorizar. Revisá la conexión.';terminal=true;}
  finally{if(token)await adminEnd(token);submitting=false;cancel.disabled=false;cancel.textContent='Cerrar';ok.disabled=true;panel?.refresh();}
 };
}

function begin(g){
 grant=g;loading.hidden=true;linkPanel.hidden=true;managePanel.hidden=true;app.hidden=document.hidden;
 $('grantInfo').textContent='Dispositivo vinculado hasta '+new Intl.DateTimeFormat('es-AR',{dateStyle:'medium'}).format(new Date(g.expires_at));
 panel?.stop();panel=spanPOSLive(root,async()=>{
  try{return await signed('snapshot')}catch(e){if(e.status===401)await loseGrant('La vinculación venció o fue revocada. Usá tu PIN para volver a vincularlo.');else if(e.message==='clock')$('grantInfo').textContent=errorText(e);throw e}
 },openVoid);panel.start()
}
async function finishManage(){
 const token=admin;admin=null;if(adminTimer)clearTimeout(adminTimer);adminTimer=null;$('deviceList').replaceChildren();managePanel.hidden=true;await adminEnd(token);showLink('Gestión cerrada.');
}
function renderDevices(devices){
 const box=$('deviceList');box.replaceChildren();
 if(!Array.isArray(devices)||!devices.length){box.textContent='No hay dispositivos vinculados.';return}
 for(const d of devices){
  const row=document.createElement('div');row.className='device-row';const text=document.createElement('div'),name=document.createElement('strong'),meta=document.createElement('small');name.textContent=d.label||'Dispositivo';
  const dead=!!d.revoked_at||Date.parse(d.expires_at)<=Date.now();meta.textContent=dead?(d.revoked_at?'Revocado':'Vencido'):'Vence '+new Intl.DateTimeFormat('es-AR',{dateStyle:'medium'}).format(new Date(d.expires_at));
  text.append(name,meta);if(d.last_seen_at){const last=document.createElement('small');last.textContent='Último acceso: '+new Intl.DateTimeFormat('es-AR',{dateStyle:'short',timeStyle:'short'}).format(new Date(d.last_seen_at));text.append(last)}row.append(text);
  if(!dead){const b=document.createElement('button');b.textContent='Revocar';b.type='button';b.onclick=async()=>{if(!admin||!confirm('¿Revocar '+(d.label||'este dispositivo')+'?'))return;b.disabled=true;try{await post(API,{action:'admin-revoke',id:d.id},admin);const res=await post(API,{action:'admin-list'},admin);renderDevices(res.devices);$('manageMessage').textContent='Dispositivo revocado.'}catch(e){$('manageMessage').textContent=errorText(e);b.disabled=false}};row.append(b)}
  box.append(row);
 }
}
form.addEventListener('submit',async e=>{
 e.preventDefault();if(busy)return;const pin=$('pin').value;$('pin').value='';
 if(!/^\d{4}$/.test(pin)){say('Ingresá los cuatro números del PIN actual.');return}
 const label=$('deviceLabel').value.trim();if(!man&&!label){say('Escribí el nombre del dispositivo.');return}
 busy=true;const b=$('linkButton');b.disabled=true;b.textContent='Verificando…';say('');
 let token=null,linkedId=null;
 try{
  if(man){
    token=await pinLogin(pin);const x=await post(API,{action:'admin-list'},token);admin=token;token=null;linkPanel.hidden=true;managePanel.hidden=false;renderDevices(x.devices);
    adminTimer=setTimeout(()=>finishManage(),8*60000);return;
  }
  // The private key is generated on this browser, cannot be exported, and is never sent.
  if(!crypto?.subtle)throw err(0,'storage');
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
  const publicJwk=await crypto.subtle.exportKey('jwk',pair.publicKey);
  // Verify IndexedDB can store and recover this private CryptoKey before registering.
  await saveGrant({privateKey:pair.privateKey});const recovery=await getGrant();
  if(!recovery?.privateKey||recovery.privateKey.extractable!==false||recovery.privateKey.type!=='private')throw err(0,'storage');
  token=await pinLogin(pin);
  const linked=await post(API,{action:'link',label,public_jwk:publicJwk},token);linkedId=linked.id;
  const record={id:linked.id,expires_at:linked.expires_at,privateKey:recovery.privateKey};
  if(!validGrant(record))throw err(0,'storage');await saveGrant(record);
  const stored=await getGrant();if(!validGrant(stored))throw err(0,'storage');
  begin(stored);
 }catch(e){
  if(linkedId&&token)try{await post(API,{action:'admin-revoke',id:linkedId},token)}catch{}
  if(!man)try{await eraseGrant()}catch{}
  say(e?.status===401?'PIN incorrecto o sesión vencida. Reintentá.':errorText(e));
 }finally{
  if(token)await adminEnd(token);busy=false;b.disabled=false;b.textContent=man?'Administrar dispositivos':'Vincular este dispositivo';
 }
});
$('refresh').onclick=()=>panel?.refresh();
$('unlink').onclick=async()=>{
 if(!confirm('¿Desvincular este dispositivo? Para volver a ingresar necesitás el PIN de Auditoría.'))return;
 try{await signed('unlink');await loseGrant('Dispositivo desvinculado.')}catch(e){if(e.status===401)await loseGrant('Este dispositivo ya no está autorizado.');else $('grantInfo').textContent='No se pudo confirmar la desvinculación. '+errorText(e)}
};
$('manageDone').onclick=()=>finishManage();
document.addEventListener('visibilitychange',()=>{if(man)return;if(grant){app.hidden=document.hidden;if(!document.hidden){if(!validGrant(grant))loseGrant('Vinculación vencida.');else panel?.refresh()}}});
window.addEventListener('pageshow',()=>{if(grant&&!document.hidden)panel?.refresh()});
(async()=>{
 $('deviceLabel').value=/iPhone/i.test(navigator.userAgent)?'Mi iPhone':/iPad/i.test(navigator.userAgent)?'Mi iPad':'Mi dispositivo';
 if(man){$('formTitle').textContent='Administrar dispositivos';$('formDesc').textContent='Ingresá tu PIN de Auditoría para consultar y revocar accesos. El PIN no se guarda.';$('labelField').hidden=true;$('linkButton').textContent='Administrar dispositivos';$('manageLink').textContent='Mesas';$('manageLink').href='/mesas-en-vivo.html';showLink();return}
 try{const g=await getGrant();if(validGrant(g)){begin(g);return}if(g)await eraseGrant();showLink(g?'Vinculación vencida o incompleta.':'')}catch(e){showLink(errorText(e))}
})();
})();