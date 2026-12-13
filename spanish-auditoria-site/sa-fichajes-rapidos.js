(function () {
  'use strict';
  if (new URLSearchParams(location.search).get('fichaje')==='1') return;
  const ZONE='America/Argentina/Buenos_Aires';
  const clock=new Intl.DateTimeFormat('es-AR',{timeZone:ZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const esc=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
  const fmtDate=s=>window.saPayrollWeek?.date(s)||['Dom','Lu','Ma','Mié','Jue','Vie','Sáb'][new Date(s+'T12:00Z').getUTCDay()]+' '+s.slice(8,10)+'/'+s.slice(5,7);
  const fmtTime=s=>s?clock.format(new Date(s)):'Sin marca';
  const localDay=(s=new Date())=>new Intl.DateTimeFormat('sv-SE',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(s));
  const ms=s=>Date.parse(s);
  const nextDay=(s,n=1)=>new Date(Date.parse(s+'T12:00Z')+n*86400000).toISOString().slice(0,10);
  const eq=(a,b)=>a===b||!!a&&!!b&&ms(a)===ms(b);
  const code=t=>String(t?.anomaly_code||'');
  const usable=t=>!t.is_test&&code(t)!=='DUPLICATE_PUNCH_VOID';
  const shiftTimes=(day,s,t)=>{
    if(t?.scheduled_start_at&&t?.scheduled_end_at&&ms(t.scheduled_end_at)>ms(t.scheduled_start_at))
      return {in:t.scheduled_start_at,out:t.scheduled_end_at};
    const a=String(s?.work_start||'').slice(0,5),b=String(s?.work_end||'').slice(0,5);
    if(!s?.active||!/^([01]\d|2[0-3]):[0-5]\d$/.test(a)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(b)||a===b)return null;
    return {in:day+'T'+a+':00-03:00',out:(b<a?nextDay(day):day)+'T'+b+':00-03:00'};
  };
  function proposal(day,s,marks){
    if(marks.length>1)return {kind:'manual',label:'Más de un fichaje',in:null,out:null};
    const t=marks[0], slot=shiftTimes(day,s,t), entry=t?.clock_in_at||null, exit=t?.clock_out_at||null;
    if(t&&String(t.review_status)==='APPROVED')return null;
    const autoExit=t?.auto_closed&&code(t)==='MISSING_CLOCK_OUT';
    if(t&&entry&&exit&&!autoExit&&String(t.review_status)!=='REVIEW')return null;
    const out=(label,i,o)=>i&&o&&ms(o)>ms(i)?{kind:t?'correct':'add',label,in:i,out:o}:{kind:'manual',label,in:null,out:null};
    if(autoExit)return out('Salida automática',entry,slot?.out||exit);
    if(!t)return slot?out('Sin fichaje',slot.in,slot.out):null;
    if(!slot)return {kind:'manual',label:'Sin turno previsto',in:null,out:null};
    if(code(t)==='ASSUMED_MISSING_PUNCH'&&t.close_source==='AUTO')return out('Horario asumido',slot.in,slot.out);
    if(!entry||!exit)return out(!entry&&!exit?'Faltan ambas marcas':!entry?'Falta entrada':'Falta salida',entry||slot.in,exit||slot.out);
    if(code(t)==='POSSIBLE_DOUBLE_TAP'&&ms(exit)>=ms(entry)&&ms(exit)-ms(entry)<=5*60000&&Math.abs(ms(entry)-ms(slot.in))<=60*60000)
      return out('Posible doble toque',entry,slot.out);
    return {kind:'manual',label:'Horario distinto del turno',in:null,out:null};
  }
  const calendarWeekend=w=>w?.calculation_version==='v6-saturday-calendar';
  const priorCarry=(w,d)=>calendarWeekend(w)&&d>=nextDay(w.period_start,-2)&&d<w.period_start;
  const advancesFriday=w=>w?.calculation_version==='v4-friday-sunday-advance';
  const advancesSunday=w=>advancesFriday(w)||w?.calculation_version==='v3-sunday-advance';
  const isPriorReal=t=>!!(t?.clock_in_at&&t?.clock_out_at)&&!t.auto_closed&&['EMPLOYEE','ADMIN'].includes(t.close_source)&&
    ['AUTO_OK','AUTO_NO_EXTRA','APPROVED','NO_SCHEDULE','REJECTED'].includes(t.review_status)&&
    !['MISSING_CLOCK_OUT','ASSUMED_MISSING_PUNCH'].includes(code(t));
  let dialog=null, rows=[], selected=new Set(), op=null, busy=false, filterPayroll=null;
  function payrolls(){return typeof weeklyPayrolls==='undefined'?[]:weeklyPayrolls||[]}
  function getRows(now=new Date()){
    const today=localDay(now),earliest=nextDay(today,-10), result=new Map();
    const schedulesBy=new Map((typeof schedules==='undefined'?[]:schedules||[]).map(s=>[s.employee_id+'|'+s.iso_weekday,s]));
    const people=new Map((typeof emps==='undefined'?[]:emps||[]).filter(e=>e.active).map(e=>[e.id,e]));
    const times=typeof timeEntries==='undefined'?[]:timeEntries||[];
    const overrides=typeof attendanceOverrides==='undefined'?[]:attendanceOverrides||[];
    const periods=payrolls();
    for(const w of periods){
      if((filterPayroll&&w.id!==filterPayroll)||w.status==='PAID'||w.source_mode==='LEGACY_CONFIRM'||!w.period_start||!w.period_end||w.period_end<earliest||w.period_start>today)continue;
      if(typeof payrollMatchesPendingScope==='function'&&!payrollMatchesPendingScope(w,today))continue;
      const sundayAdvance=advancesSunday(w),calendar=calendarWeekend(w),from=calendar?nextDay(w.period_start,-2):sundayAdvance?nextDay(w.period_start,-1):w.period_start;
      const thru=calendar?nextDay(w.period_end,-2):sundayAdvance?nextDay(w.period_end,-1):w.period_end;
      if(typeof employeeHasPin!=='function'||!employeeHasPin(w.employee_id))continue;
      const e=people.get(w.employee_id);if(!e)continue;
      for(let day=from>earliest?from:earliest;day<=thru&&day<=today;day=nextDay(day)){
        const carry=priorCarry(w,day),prior=carry||sundayAdvance&&day===from;
        const key=e.id+'|'+day;
        if(result.has(key)||(!prior&&periods.some(p=>p.status==='PAID'&&p.employee_id===e.id&&p.period_start<=day&&p.period_end>=day)))continue;
        const override=overrides.find(o=>o.employee_id===e.id&&o.work_date===day);
        if(override?.status==='ABSENT')continue;
        const weekday=new Date(day+'T12:00Z').getUTCDay()||7;
        const plan=schedulesBy.get(e.id+'|'+weekday),s=plan?.active?plan:null;
        if(advancesFriday(w)&&day===w.pay_date&&s)continue;
        const marks=times.filter(t=>t.employee_id===e.id&&t.work_date===day&&usable(t));
        const slot=shiftTimes(day,s,marks.length===1?marks[0]:null);
        if(marks.some(t=>!t.clock_out_at&&ms(t.auto_close_deadline_at||slot?.out)>now.getTime()))continue;
        if(day===today&&!marks.length&&(!slot||ms(slot.out)>now.getTime()))continue;
        let p=proposal(day,s,marks);
        if(prior&&!carry){
          if(!s||marks.length===1&&isPriorReal(marks[0]))continue;
          if(!p)p=slot&&marks.length<=1?{kind:marks.length?'correct':'add',label:'Falta salida real',in:!marks[0]?.auto_closed&&marks[0]?.clock_in_at||slot.in,out:slot.out}:{kind:'manual',label:'Revisar fichaje',in:null,out:null};
        }
        const off=(!prior||carry)&&!p&&w.pay_schedule==='SATURDAY'&&w.pay_date>='2026-12-12'&&plan?.active===false&&
          !['EXTRA_DAY','REPLACEMENT'].includes(override?.status)&&marks.length===1&&
          isPriorReal(marks[0])&&marks[0].review_status!=='REJECTED'&&ms(marks[0].clock_out_at)>ms(marks[0].clock_in_at);
        if(off)p={kind:'manual',label:'Fichó en franco',in:null,out:null};
        if(!p)continue;
        const t=marks.length===1?marks[0]:null;
        result.set(key,{key,day,e,t,p,canAbsent:!!s||!!(t?.scheduled_start_at&&t?.scheduled_end_at),pay:w.pay_date||'',schedule:s,overrideStatus:override?.status||null,prior,carry,off,payrollId:w.id});
      }
    }
    return [...result.values()].sort((a,b)=>a.pay.localeCompare(b.pay)||a.e.name.localeCompare(b.e.name,'es')||a.day.localeCompare(b.day));
  }
  function reviewText(row){
    if(row.p.kind==='manual')return row.t?.clock_in_at&&row.t?.clock_out_at?'Registrado: '+fmtTime(row.t.clock_in_at)+'–'+fmtTime(row.t.clock_out_at):'Abrí el fichaje para ver el detalle.';
    const i=fmtTime(row.p.in),o=fmtTime(row.p.out);
    const extra=localDay(row.p.out)!==row.day?' (día siguiente)':'';
    return (row.p.label==='Salida automática'?'Confirmar salida habitual: ':'Turno propuesto: ')+i+'–'+o+extra;
  }
  function card(row,showBulk){
    const key=encodeURIComponent(row.key), can=row.p.kind!=='manual';
    const tone=!row.t&&!['Más de un fichaje'].includes(row.p.label)||row.t?.auto_closed||row.t?.close_source==='AUTO'||/^ASSUMED/.test(code(row.t))?'red':'yellow';
    return '<article class="sa-quick-card sa-week-'+tone+'"><div class="sa-quick-cardtop"><div><strong>'+esc(row.e.name)+'</strong><span>'+fmtDate(row.day)+' · '+(row.prior?'Solo extra · ':'')+esc(row.p.label)+'</span></div>'+
      (can&&showBulk?'<label class="sa-quick-check"><input type="checkbox" data-sa-check="'+key+'" aria-label="Seleccionar '+esc(row.e.name)+' '+fmtDate(row.day)+'" '+(selected.has(row.key)?'checked':'')+'><span>Seleccionar</span></label>':'')+'</div>'+
      '<p>'+esc(reviewText(row))+'</p><div class="sa-quick-row">'+(can?'<button type="button" class="sa-quick-primary" data-sa-action="turno" data-sa-key="'+key+'">Habitual</button>':'')+
      (row.off?'<button type="button" class="sa-quick-primary" data-sa-action="extra_day" data-sa-key="'+key+'">Aprobar jornada</button>':'')+
      (row.canAbsent&&!row.off?'<button type="button" data-sa-action="ausencia" data-sa-key="'+key+'">Ausencia</button>':'')+
      '<button type="button" data-sa-action="detalle" data-sa-key="'+key+'">'+'Editar día'+'</button></div></article>';
  }
  function render(message=''){
    const n=selected.size;
    const w=filterPayroll?payrolls().find(p=>p.id===filterPayroll):null;
    const advance=w&&advancesSunday(w)&&!window.saPayrollWeek?'<p class="sa-quick-notice">'+esc(fmtDate(w.period_end))+' · habitual adelantado</p>':'';
    const week=w&&window.saPayrollWeek?window.saPayrollWeek.content(w):'';
    const showBulk=rows.filter(r=>r.p.kind!=='manual').length>1;
    const today=localDay(),times=typeof timeEntries==='undefined'?[]:timeEntries||[],os=typeof attendanceOverrides==='undefined'?[]:attendanceOverrides||[];
    const waiting=w&&advancesSunday(w)&&!advancesFriday(w)&&w.pay_date===today&&!rows.some(r=>r.day===today)&&
      !times.some(t=>t.employee_id===w.employee_id&&t.work_date===today&&usable(t)&&t.clock_out_at)&&
      !os.some(o=>o.employee_id===w.employee_id&&o.work_date===today&&o.status==='ABSENT');
    const pending=waiting?'<p class="sa-quick-notice">Hoy · falta cerrar el turno</p>':'';
    dialog.innerHTML='<header class="sa-quick-head"><div><h2 id="sa-quick-title">Incidencias de fichaje</h2><p>'+rows.length+' '+(rows.length===1?'día para revisar':'días para revisar')+'</p></div><button type="button" class="sa-quick-close" data-sa-action="cerrar" aria-label="Cerrar">×</button></header>'+
      advance+pending+(message?'<p class="sa-quick-notice" role="status">'+esc(message)+'</p>':'')+
      '<div class="sa-quick-content">'+(rows.length?rows.map(r=>card(r,showBulk)).join(''):'<p class="sa-quick-empty">No hay días cerrados para corregir.</p>')+week+'</div>'+
      (showBulk?'<footer class="sa-quick-footer"><button type="button" class="sa-quick-primary" data-sa-action="lote" '+(n?'':'disabled')+'>Confirmar selección'+(n?' ('+n+')':'')+'</button></footer>':'');
  }
  function ask(arr,mode){
    if(!arr.length)return;
    op={arr,mode};
    const absent=mode==='ausencia',clear=mode==='quitar_ausencia',extra=mode==='extra_day';
    dialog.innerHTML='<header class="sa-quick-head"><div><h2 id="sa-quick-title">'+(clear?'Quitar ausencia':absent?'Confirmar ausencia':extra?'Aprobar jornada en franco':'Confirmar horario trabajado')+'</h2><p>'+(clear?'El día vuelve a quedar disponible para corregir.':absent?'No se cargarán horas trabajadas.':extra?'Se propondrán las horas registradas como extra.':'Confirmá solo si ese horario se trabajó. No se aprueban extras.')+'</p></div></header>'+
      '<div class="sa-quick-content">'+arr.map(r=>'<div class="sa-quick-confirmation"><b>'+esc(r.e.name)+' · '+fmtDate(r.day)+'</b><span>'+esc(absent?'Registrar ausencia':reviewText(r))+'</span></div>').join('')+
      '<label class="sa-quick-reason" for="sa-quick-reason">Motivo opcional</label><input id="sa-quick-reason" type="text" maxlength="180" placeholder="Agregar nota"></div>'+
      '<footer class="sa-quick-footer sa-quick-row"><button type="button" data-sa-action="volver">Volver</button><button type="button" class="sa-quick-primary" data-sa-action="guardar">'+(clear?'Quitar ausencia':absent?'Confirmar ausencia':extra?'Aprobar jornada':'Guardar '+(arr.length===1?'fichaje':arr.length+' fichajes'))+'</button></footer>';
  }
  function edit(row){
    if(row.p.kind==='manual'&&!row.t&&!row.manualEntry){dialog.close();if(typeof showAttendanceWeekForDay==='function')showAttendanceWeekForDay(row.e.id,row.day);else if(typeof timeReviewScreen==='function')timeReviewScreen(row.e.id);return;}
    const h=(v,f)=>v?fmtTime(v):f?fmtTime(f):'';
    const instant=Date.now(),today=localDay();
    const dayOut=row.t?.clock_out_at||(!row.t&&row.p.out&&ms(row.p.out)<=instant?row.p.out:null);
    const entry=row.t?.clock_in_at||(row.p.in&&ms(row.p.in)<=instant?row.p.in:null);
    const mayHabitual=row.canAbsent&&!row.off&&row.p.kind!=='manual'&&row.p.out&&ms(row.p.out)<=instant;
    op={arr:[row],mode:'editar'};
    dialog.innerHTML='<header class="sa-quick-head"><div><h2 id="sa-quick-title">Editar día</h2><p>'+esc(row.e.name)+' · '+fmtDate(row.day)+(row.prior?' · Solo extra':'')+'</p></div></header>'+
      '<div class="sa-quick-content"><div class="sa-quick-edit"><label>Entrada<input id="sa-quick-in" type="time" value="'+esc(h(entry))+'"></label>'+
      '<label>Salida<input id="sa-quick-out" type="time" value="'+esc(h(dayOut))+'"></label></div>'+
      '<label class="sa-quick-reason" for="sa-quick-tomorrow"><input type="checkbox" id="sa-quick-tomorrow" '+(dayOut&&localDay(dayOut)!==row.day?'checked':'')+'> Sale al día siguiente</label>'+
      '<label class="sa-quick-reason" for="sa-edit-reason">Motivo opcional</label><input id="sa-edit-reason" type="text" maxlength="180" placeholder="Agregar nota">'+
      (row.day===today&&!row.t?.clock_out_at?'<p class="sa-quick-notice">Si el turno sigue abierto, dejá la salida en blanco.</p>':'')+
      '<p id="sa-quick-error" role="status"></p>'+
      '<div class="sa-quick-row">'+(mayHabitual?'<button type="button" data-sa-action="alternativa" data-sa-mode="turno">Habitual</button>':'')+
      (row.canAbsent?'<button type="button" data-sa-action="alternativa" data-sa-mode="ausencia">Ausencia</button>':'')+'</div></div>'+
      '<footer class="sa-quick-footer sa-quick-row"><button type="button" data-sa-action="volver">Volver</button><button type="button" class="sa-quick-primary" data-sa-action="guardar">Guardar</button></footer>';
  }
  async function read(q){
    const r=await q;if(r.error)throw Error(r.error.message||'No se pudo verificar la información actual.');return r.data||[];
  }
  async function verify(row,mode){
    const [ps, ms,over,ss]=await Promise.all([
      read(sb.from('audit_weekly_payrolls').select('id,status,period_start,period_end,calculation_version').eq('employee_id',row.e.id) .lte('period_start',row.carry?nextDay(row.day,2):row.prior?nextDay(row.day):row.day).gte('period_end',row.day)),
      read(sb.from('audit_time_entries').select('id,clock_in_at,clock_out_at,updated_at,review_status,close_source,auto_closed,anomaly_code,scheduled_start_at,scheduled_end_at,is_test').eq('employee_id',row.e.id).eq('work_date',row.day)),
      read(sb.from('audit_attendance_overrides').select('status').eq('employee_id',row.e.id).eq('work_date',row.day)),
      read(sb.from('audit_employee_schedules').select('active,work_start,work_end').eq('employee_id',row.e.id).eq('iso_weekday',new Date(row.day+'T12:00Z').getUTCDay()||7))
    ]);
    const validPayroll=row.prior?ps.some(p=>p.id===row.payrollId&&p.status!=='PAID'&&(row.carry?priorCarry(p,row.day):advancesSunday(p)&&nextDay(p.period_start,-1)===row.day)):
      ps.some(p=>p.status!=='PAID')&&!ps.some(p=>p.status==='PAID');
    if(!validPayroll)throw Error('Cambió el estado de la liquidación.');
    const current=ms.filter(usable);
    const expected=row.t?[row.t]:[];
    if(current.length!==expected.length||(row.t&&(current[0]?.id!==row.t.id||!eq(current[0].updated_at,row.t.updated_at))))throw Error('El fichaje cambió. Volvé a revisar.');
    if((over[0]?.status||null)!==row.overrideStatus)throw Error('Cambió el estado de asistencia.');
    if(mode==='ausencia'||mode==='editar'||mode==='quitar_ausencia')return;
    if(mode==='extra_day'){if(!row.off||ss.length!==1||ss[0].active!==false||!isPriorReal(current[0]))throw Error('Cambió el turno. Volvé a revisar.');return;}
    const s=ss.length===1?ss[0]:null;
    let p=proposal(row.day,s,current);
    if(row.prior&&!row.carry&&!p&&!isPriorReal(current[0])){
      const slot=shiftTimes(row.day,s,current[0]);if(slot)p={in:!current[0]?.auto_closed&&current[0]?.clock_in_at||slot.in,out:slot.out};
    }
    if(!p||!eq(p.in,row.p.in)||!eq(p.out,row.p.out))throw Error('Cambió el turno previsto.');
  }
  async function applyRow(row,mode,note,manual){
    await verify(row,mode);
    const reason=(mode==='ausencia'?'Ausencia confirmada por Administración':mode==='editar'?'Horario corregido por Administración':'Horario trabajado confirmado por Administración')+(note?': '+note:'');
    const times=mode==='editar'?manual:row.p;
    let r;
    if(mode==='quitar_ausencia')r=await sb.rpc('audit_set_attendance_override',{p_employee_id:row.e.id,p_work_date:row.day,p_status:'CLEAR',p_reason:'Ausencia quitada por Administración'});
    else if(mode==='extra_day')r=await sb.rpc('audit_set_attendance_override',{p_employee_id:row.e.id,p_work_date:row.day,p_status:'EXTRA_DAY',p_reason:'Jornada en franco aprobada por Administración'+(note?': '+note:'')});
    else if(mode==='ausencia')r=await sb.rpc('audit_set_attendance_override',{p_employee_id:row.e.id,p_work_date:row.day,p_status:'ABSENT',p_reason:reason});
    else if(mode==='editar'&&!times.out)r=await sb.rpc('audit_admin_record_open_entry',{p_employee_id:row.e.id,p_work_date:row.day,p_clock_in_at:times.in,p_expected_entry_id:row.t?.id||null,p_expected_updated_at:row.t?.updated_at||null,p_reason:reason});
    else if(row.t)r=await sb.rpc('audit_review_time_entry',{p_entry_id:row.t.id,p_action:'CORRECT',p_approved_minutes:mode==='editar'?null:0,p_clock_in_at:times.in,p_clock_out_at:times.out,p_reason:reason});
    else r=await sb.rpc('audit_admin_add_time_entry',{p_employee_id:row.e.id,p_work_date:row.day,p_clock_in_at:times.in,p_clock_out_at:times.out,p_reason:reason});
    if(r.error)throw Error(r.error.message||'El sistema no confirmó el guardado.');
    if(r.data?.ok!==true)throw Error('No hubo confirmación. Revisá el registro antes de repetir.');
  }
  async function save(){
    if(busy||!op)return;
    const {arr,mode}=op,note=(dialog.querySelector(mode==='editar'?'#sa-edit-reason':'#sa-quick-reason')?.value||'').trim();
    let manual;
    if(mode==='editar'){
      const a=dialog.querySelector('#sa-quick-in').value,b=dialog.querySelector('#sa-quick-out').value,
        next=dialog.querySelector('#sa-quick-tomorrow').checked,d=arr[0].day;
      const t=arr[0].t, inAt=t?.clock_in_at&&fmtTime(t.clock_in_at)===a?t.clock_in_at:d+'T'+a+':00-03:00';
      const outAt=b?(next?nextDay(d):d)+'T'+b+':00-03:00':null;
      const error=dialog.querySelector('#sa-quick-error');
      if(!a||!Number.isFinite(ms(inAt))||ms(inAt)>Date.now()){error.textContent='Ingresá una hora de entrada real, no futura.';return;}
      if(!outAt&&(d!==localDay()||t?.clock_out_at)){error.textContent='Ingresá la salida real. Solo un turno abierto de hoy puede quedar sin salida.';return;}
      if(outAt&&(!(ms(outAt)>ms(inAt))||ms(outAt)-ms(inAt)>24*60*60000||ms(outAt)>Date.now())){
        error.textContent='La salida debe ser real, posterior a la entrada y no futura.';return;
      }
      manual={in:inAt,out:outAt};
    }
    busy=true;
    dialog.querySelectorAll('button').forEach(b=>b.disabled=true);
    const b=dialog.querySelector('[data-sa-action="guardar"]');if(b)b.textContent='Guardando…';
    const ok=new Set(),fail=[];
    for(const row of arr){try{await applyRow(row,mode,note,manual);ok.add(row.key);}catch(e){fail.push(row.e.name+' ('+fmtDate(row.day)+'): '+String(e?.message||e));}}
    if(mode==='editar'&&fail.length){
      busy=false;
      dialog.querySelectorAll('button').forEach(b=>b.disabled=false);
      dialog.querySelector('[data-sa-action="guardar"]').textContent='Guardar';
      dialog.querySelector('#sa-quick-error').textContent=fail[0];return;
    }
    let refreshOK=false;
    if(ok.size)try{if(typeof loadPeople==='function'){await loadPeople();refreshOK=true;}}catch(_e){}
    rows=refreshOK?getRows():rows.filter(r=>!ok.has(r.key));
    selected=new Set();op=null;busy=false;
    render((ok.size?(manual&&!manual.out?'Entrada guardada. El turno sigue abierto. ':ok.size+' guardado(s). '):'')+(fail.length?'Sin confirmar: '+fail.join(' · '):'')+(ok.size&&!refreshOK?'Recargá para actualizar los importes.':''));
  }
  let loadTicket=0;
  function fillRows(){
    const myTicket=++loadTicket;
    const started=Date.now();
    function renderWhenReady(){
      if(!dialog?.open||myTicket!==loadTicket)return;
      if(payrolls().length){
        rows=getRows();render();return;
      }
      if(Date.now()-started<8500){setTimeout(renderWhenReady,150);return;}
      dialog.innerHTML='<header class="sa-quick-head"><h2 id="sa-quick-title">Incidencias de fichaje</h2><button type="button" class="sa-quick-close" data-sa-action="cerrar" aria-label="Cerrar">×</button></header><div class="sa-quick-content"><p role="status">Todavía no se cargaron las liquidaciones.</p><button type="button" data-sa-action="reintentar">Reintentar</button></div>';
    }
    if(!payrolls().length)dialog.innerHTML='<header class="sa-quick-head"><h2 id="sa-quick-title">Incidencias de fichaje</h2><button type="button" class="sa-quick-close" data-sa-action="cerrar" aria-label="Cerrar">×</button></header><div class="sa-quick-content"><p role="status">Cargando fichajes…</p></div>';
    renderWhenReady();
  }
  function open(id=null){
    if(dialog?.open)return;
    filterPayroll=typeof id==='string'?id:null;
    if(!dialog){
      dialog=document.createElement('dialog');dialog.id='sa-quick-attendance';dialog.setAttribute('aria-labelledby','sa-quick-title');document.body.appendChild(dialog);
      dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
      dialog.addEventListener('change',e=>{
        const k=e.target.dataset.saCheck;if(!k)return;
        const key=decodeURIComponent(k);if(e.target.checked)selected.add(key);else selected.delete(key);
        const btn=dialog.querySelector('[data-sa-action="lote"]');if(btn){btn.disabled=!selected.size;btn.textContent='Confirmar selección'+(selected.size?' ('+selected.size+')':'');}
      });
      dialog.addEventListener('click',e=>{
        if(busy)return;
        const b=e.target.closest('[data-sa-action]'), a=b?.dataset.saAction;if(!a)return;
        const row=b?.dataset.saKey?rows.find(r=>r.key===decodeURIComponent(b.dataset.saKey)):null;
        if(a==='cerrar')dialog.close();
        if(a==='reintentar')fillRows();
        if(a==='volver'){op=null;render();}
        if(a==='turno'&&row&&row.p.kind!=='manual')ask([row],'turno');
        if(a==='ausencia'&&row&&row.canAbsent)ask([row],'ausencia');
        if(a==='lote')ask(rows.filter(r=>selected.has(r.key)&&r.p.kind!=='manual'),'turno');
        if(a==='extra_day'&&row?.off)ask([row],'extra_day');
        if(a==='guardar')save();
        if(a==='detalle'&&row){const current=payrolls().find(w=>w.id===row.payrollId);if(current)editDay(current.id,row.day);}
        if(a==='alternativa'&&op?.arr.length===1)ask(op.arr,b.dataset.saMode);
      });
    }
    selected=new Set();op=null;rows=[];render();dialog.showModal();fillRows();
  }
  function editDay(id,day){
    const w=payrolls().find(x=>x.id===id), e=(typeof emps==='undefined'?[]:emps).find(x=>x.id===w?.employee_id);
    if(!w||!e||!e.active||w.status==='PAID'||w.source_mode==='LEGACY_CONFIRM'||!/^20\d{2}-\d{2}-\d{2}$/.test(day)||day>localDay())return false;
    const carry=priorCarry(w,day),prior=carry||advancesSunday(w)&&nextDay(w.period_start,-1)===day;
    if(!prior&&(day<w.period_start||day>w.period_end||payrolls().some(x=>x.status==='PAID'&&x.employee_id===e.id&&x.period_start<=day&&x.period_end>=day)))return false;
    const marks=(typeof timeEntries==='undefined'?[]:timeEntries).filter(t=>t.employee_id===e.id&&t.work_date===day&&usable(t));
    if(marks.length>1){if(dialog?.open)dialog.close();if(typeof showAttendanceWeekForDay==='function')showAttendanceWeekForDay(e.id,day);else timeReviewScreen(e.id);return true;}
    const shift=(typeof schedules==='undefined'?[]:schedules).find(s=>s.employee_id===e.id&&Number(s.iso_weekday)===(new Date(day+'T12:00Z').getUTCDay()||7));
    const o=(typeof attendanceOverrides==='undefined'?[]:attendanceOverrides).find(a=>a.employee_id===e.id&&a.work_date===day);
    const t=marks[0]||null, slot=shiftTimes(day,shift,t);
    if(!dialog?.open)open(id);else filterPayroll=id;
    const row={key:e.id+'|'+day,day,e,t,p:proposal(day,shift,marks)||{kind:'manual',label:'Editar horario',in:slot?.in,out:slot?.out},canAbsent:!!slot,pay:w.pay_date,schedule:shift,overrideStatus:o?.status||null,prior,carry,payrollId:id,manualEntry:true};
    if(o?.status==='ABSENT'){ask([row],'quitar_ausencia');return true;}
    edit(row);
    return true;
  }
  function editEmployeeDay(eid,day){
    const active=payrolls().filter(w=>w.employee_id===eid&&w.status!=='PAID'&&w.source_mode!=='LEGACY_CONFIRM');
    const same=active.find(w=>w.period_start<=day&&w.period_end>=day);
    const carry=active.find(w=>priorCarry(w,day)||advancesSunday(w)&&nextDay(w.period_start,-1)===day);
    return !!((same&&editDay(same.id,day))||(carry&&carry!==same&&editDay(carry.id,day)));
  }
  window.saEditAttendanceEmployeeDay=editEmployeeDay;
  window.saEditAttendanceDay=editDay;
  window.saQuickAttendance=open;
  if(typeof timeReviewScreen==='function'){
    const original=timeReviewScreen;
    timeReviewScreen=function(eid){return eid?original.apply(this,arguments):open();};
  }
  function labelShortcut(){
    const b=document.getElementById('v5Review');
    if(b&&!b.dataset.saRapid){b.dataset.saRapid='1';b.textContent='Resolver fichajes';}
  }
  const payrollView=document.getElementById('payTable');
  if(payrollView)new MutationObserver(labelShortcut).observe(payrollView,{subtree:true,childList:true});
  labelShortcut();
  document.addEventListener('click',e=>{
    const el=e.target instanceof Element?e.target.closest('#v5Review,#sa-open-quick,[data-v5-open]'):null;
    if(!el)return;
    const id=el.dataset.v5Open;
    if(id){
      const w=payrolls().find(p=>p.id===id);
      if(!w||w.status==='PAID'||!(Number(w.unresolved_count)>0))return;
      if(typeof payrollMatchesPendingScope==='function'&&!payrollMatchesPendingScope(w,localDay()))return;
      if(!advancesSunday(w)&&!getRows().some(r=>r.payrollId===id))return;
    }
    e.preventDefault();e.stopImmediatePropagation();open(id||null);
  },true);
})();
