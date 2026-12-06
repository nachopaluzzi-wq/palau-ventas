/* Spanish Auditoría: cobros por empleado, con fichajes de archivo bajo demanda. */
(()=>{
 'use strict';
 if(new URLSearchParams(location.search).get('fichaje')==='1')return;
 const date=v=>window.saPayrollWeek?.date(v)||String(v||'');
 const shortYear=v=>String(v||'').slice(0,4);
 const dayRange=w=>date(w.period_start)+' al '+date(w.period_end)+(shortYear(w.period_end)?' · '+shortYear(w.period_end):'');
 const localDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'});
 let serial=0, state=null;
 const pageSize=12;
 const roster=()=>typeof emps==='undefined'?[]:[...emps].sort((a,b)=>Number(!a.active)-Number(!b.active)||a.name.localeCompare(b.name,'es'));
 const fmtExtras=n=>Number(n)>0?minsText(n):'0 h';
 function paidRow(w,a){
  const base=Number(w.overtime_minutes)||0;
  const apart=a?'<div class="sa-emp-pay-apart"><b>'+fmtExtras(a.paid_overtime_minutes)+' extra pagadas aparte</b><span>'+(a.paid_amount==null?'Importe no informado':money(a.paid_amount))+'</span></div>':'';
  return '<details class="sa-emp-pay-week" data-week="'+esc(w.id)+'"><summary><span><b>'+esc(dayRange(w))+'</b><small>'+fmtExtras(base)+' extra en el cierre'+(a?' · '+fmtExtras(a.paid_overtime_minutes)+' aparte':'')+'</small></span><strong>'+money(w.net_total)+'</strong></summary>'+
   apart+'<div class="sa-emp-pay-day-results"></div></details>';
 }
 function timeInfo(t){
  function isAuto(t){return t.auto_closed||String(t.close_source||'').toUpperCase()==='AUTO'||String(t.anomaly_code||'').startsWith('ASSUMED');}
  if(isAuto(t))return ['red','Automático'];
  if(!t.clock_out_at||!t.clock_in_at||t.review_status==='REVIEW')return ['yellow','Defectuoso'];
  return t.close_source==='ADMIN'?['blue','Corregido']:['green','Correcto'];
 }
 function daily(w,records,overrides){
  const groups=new Map();
  for(const t of records){
   if(t.is_test||t.anomaly_code==='DUPLICATE_PUNCH_VOID'||t.review_status==='REJECTED')continue;
   const l=groups.get(t.work_date)||[];l.push(t);groups.set(t.work_date,l);
  }
  for(const o of overrides)if(o.status==='ABSENT'&&!groups.has(o.work_date))groups.set(o.work_date,[]);
  const start=new Date(w.period_start+'T12:00Z'),end=new Date(w.period_end+'T12:00Z'), rows=[];
  for(let offset=0;offset<14;offset++){
   const at=new Date(+start+offset*86400000);if(!Number.isFinite(+at)||at>end)break;
   const d=at.toISOString().slice(0,10);
   const ts=groups.get(d);
   if(!ts){rows.push('<div class="sa-emp-pay-day"><time>'+esc(date(d))+'</time><span>Sin fichaje registrado</span></div>');continue;}
   if(!ts.length){rows.push('<div class="sa-emp-pay-day"><time>'+esc(date(d))+'</time><span class="sa-week-blue">Ausencia confirmada</span></div>');continue;}
   for(const t of ts){
    const [tone,label]=timeInfo(t);
    const next=t.clock_out_at&&Number.isFinite(Date.parse(t.clock_out_at))&&localDate.format(new Date(t.clock_out_at))!==d;
    const worked=t.clock_in_at&&t.clock_out_at&&Number(t.worked_minutes)>0?'<b>'+fmtExtras(t.worked_minutes)+'</b>':'';
    rows.push('<div class="sa-emp-pay-day"><time>'+esc(date(d))+'</time><span>'+esc(localTime(t.clock_in_at))+'–'+esc(localTime(t.clock_out_at))+(next?' +1':'')+'<small class="sa-week-'+tone+'">'+label+'</small></span>'+worked+'</div>');
   }
  }
  return '<div class="sa-emp-pay-values"><span>Valor hora <b>'+money(w.hourly_rate)+'</b></span><span>Extras en cierre <b>'+money(w.overtime_amount)+'</b></span></div>'+
   (groups.size?rows.join(''):'<p class="small muted">No hay fichajes guardados para esta semana.</p>');
 }
 function host(){return document.getElementById('sa-emp-pay-history')}
 async function loadMore(){
  const x=state,main=host();if(!x||!x.eid||!main||x.loading)return;
  x.loading=true;
  const box=main.querySelector('[data-sa-pay-msg]'),more=main.querySelector('[data-sa-pay-more]');
  more.disabled=true;box.textContent='Cargando…';
  const page=x.offset;
  try{
   const data=await Promise.all([
    sb.from('audit_weekly_payrolls').select('id,employee_id,period_start,period_end,pay_date,paid_date,net_total,regular_hours,hourly_rate,overtime_minutes,overtime_amount')
      .eq('employee_id',x.eid).eq('status','PAID').order('pay_date',{ascending:false}).order('id',{ascending:false}).range(page,page+pageSize-1),
    page===0?sb.rpc('audit_get_employee_paid_extra_addenda',{p_employee_id:x.eid}):Promise.resolve({data:[...x.addenda.values()]})
   ]);
   if(state!==x||host()!==main)return;
   if(data[0].error||data[1].error)throw Error('No se pudo cargar el historial. Probá de nuevo.');
   for(const a of (data[1].data||[]))x.addenda.set(a.payroll_id,a);
   for(const w of (data[0].data||[])){
    if(x.rows.has(w.id))continue;
    x.rows.set(w.id,w);
    main.querySelector('[data-sa-pay-list]').insertAdjacentHTML('beforeend',paidRow(w,x.addenda.get(w.id)));
   }
   const n=(data[0].data||[]).length;
   x.offset+=n;box.textContent=x.rows.size?'':'Sin pagos de liquidación registrados.';
   more.hidden=n<pageSize;more.disabled=false;more.textContent='Ver semanas anteriores';
  }catch(e){
   if(state!==x||host()!==main)return;
   box.textContent='No se pudo cargar el historial.';
   more.hidden=false;more.disabled=false;more.textContent='Reintentar';
  }finally{x.loading=false}
 }
 async function loadDay(details){
  const x=state,w=x?.rows.get(details.dataset.week);
  if(!w||details.dataset.loaded==='yes'||details.dataset.loading==='yes')return;
  details.dataset.loading='yes';
  const box=details.querySelector('.sa-emp-pay-day-results');box.textContent='Cargando días…';
  try{
   const [a,b]=await Promise.all([
    sb.from('audit_time_entries').select('work_date,clock_in_at,clock_out_at,worked_minutes,close_source,auto_closed,anomaly_code,review_status,is_test')
     .eq('employee_id',w.employee_id).gte('work_date',w.period_start).lte('work_date',w.period_end).order('work_date').order('clock_in_at'),
    sb.from('audit_attendance_overrides').select('work_date,status').eq('employee_id',w.employee_id).gte('work_date',w.period_start).lte('work_date',w.period_end)
   ]);
   if(state!==x||!details.isConnected)return;
   if(a.error||b.error)throw Error('Detalle no disponible');
   box.innerHTML=daily(w,a.data||[],b.data||[]);details.dataset.loaded='yes';
  }catch(e){if(state===x&&details.isConnected)box.textContent='No se pudo cargar. Cerrá y volvé a abrir esta semana.'}
  finally{details.dataset.loading='no'}
 }
 function open(eid){
  const people=roster();if(!people.length)return A('No encontré empleados.');
  const selected=people.some(p=>p.id===eid)?eid:people.find(p=>p.active)?.id||people[0].id;
  state={token:++serial,eid:selected,offset:0,rows:new Map(),addenda:new Map(),loading:false};
  M('<section id="sa-emp-pay-history" aria-label="Cobros por empleado"><h3>Cobros por empleado</h3>'+
    '<select data-sa-pay-person aria-label="Empleado">'+people.map(p=>'<option value="'+esc(p.id)+'"'+(p.id===selected?' selected':'')+'>'+esc(p.name)+(p.active?'':' · Inactivo')+'</option>').join('')+'</select>'+
    '<div class="sa-emp-pay-labels"><span>Semana</span><span>Cobrado en el cierre</span></div><div data-sa-pay-list></div><p data-sa-pay-msg role="status"></p><button type="button" data-sa-pay-more hidden>Ver semanas anteriores</button></section>');
  const n=host();if(!n)return;
  n.querySelector('select').addEventListener('change',e=>open(e.target.value));
  n.querySelector('[data-sa-pay-more]').addEventListener('click',loadMore);
  n.addEventListener('toggle',e=>{if(e.target.matches?.('details[data-week]')&&e.target.open)loadDay(e.target)},true);
  loadMore();
 }
 function addLink(){
  const buttons=document.querySelector('#payTable .v5-head .v5-actions');
  if(!buttons||buttons.querySelector('#sa-pay-by-employee'))return;
  const b=document.createElement('button');b.type='button';b.id='sa-pay-by-employee';b.className='v5-btn';b.textContent='Por empleado';b.onclick=()=>open();buttons.appendChild(b);
 }
 const table=document.getElementById('payTable');
 if(table)new MutationObserver(addLink).observe(table,{childList:true,subtree:true});
 addLink();
 const style=document.createElement('style');style.textContent=`
 #sa-emp-pay-history{min-width:0;overflow-wrap:anywhere}#sa-emp-pay-history h3{margin:0 40px 10px 0}
 #sa-emp-pay-history select{width:100%;height:44px;margin-bottom:8px}
 #sa-emp-pay-history [hidden]{display:none!important}
 #sa-emp-pay-history .sa-emp-pay-labels{display:flex;justify-content:space-between;gap:8px;color:#465768;font-size:12px;padding:4px 8px}
 .sa-emp-pay-week{border:1px solid #dbe2e9;border-radius:12px;margin:5px 0;background:#fff;color:#152638}
 .sa-emp-pay-week summary{cursor:pointer;list-style:none;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;padding:9px 12px;min-height:52px;align-items:center}
 .sa-emp-pay-week summary::-webkit-details-marker{display:none}
 .sa-emp-pay-week summary:after{content:'⌄';grid-column:2;text-align:right;line-height:7px;color:#546b7a}
 .sa-emp-pay-week[open] summary:after{content:'⌃'}
 .sa-emp-pay-week summary small,.sa-emp-pay-day small{display:block;color:#455969;font-size:12px}
 .sa-emp-pay-week summary b,.sa-emp-pay-week summary strong{font-size:14px}
 .sa-emp-pay-apart{display:flex;gap:5px 10px;flex-wrap:wrap;justify-content:space-between;margin:0 10px 7px;padding:8px;background:#eef5f0;border-radius:7px;font-size:12px;color:#225043}
 .sa-emp-pay-day-results{margin:0 10px;font-size:13px}
 .sa-emp-pay-values{display:flex;flex-wrap:wrap;gap:6px 12px;color:#465768;padding:4px 0 8px}
 .sa-emp-pay-day{display:grid;grid-template-columns:70px minmax(0,1fr) auto;gap:6px;padding:7px 0;border-top:1px solid #e5eaf0}
 .sa-emp-pay-day b{white-space:nowrap}#sa-emp-pay-history [data-sa-pay-more]{width:100%;min-height:44px}
 `;document.head.appendChild(style);
 window.saEmployeePayHistory={open};
})();
