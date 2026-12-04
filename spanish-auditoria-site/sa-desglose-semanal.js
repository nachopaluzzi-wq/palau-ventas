/* Spanish Auditoría · desglose de jornadas, sin cambios al cálculo ni a los pagos. */
(() => {
  'use strict';
  if (new URLSearchParams(location.search).get('fichaje')==='1') return;
  const zone='America/Argentina/Buenos_Aires';
  const dates=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
  const clocks=new Intl.DateTimeFormat('es-AR',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const dows=['Dom','Lu','Ma','Mié','Jue','Vie','Sáb'];
  const validDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(String(d||''));
  const pivot=d=>new Date(d+'T12:00Z');
  const move=(d,n)=>new Date(+pivot(d)+n*864e5).toISOString().slice(0,10);
  const date=d=>validDate(d)?dows[pivot(d).getUTCDay()]+' '+d.slice(8,10)+'/'+d.slice(5,7):'';
  const range=(a,b)=>date(a)+' al '+date(b);
  const time=v=>v&&Number.isFinite(Date.parse(v))?clocks.format(new Date(v)):'';
  const mins=v=>Math.max(0,Math.round(Number(v)||0));
  const hrs=v=>{const n=mins(v),h=Math.floor(n/60),m=n%60;return h?(h+' h'+(m?' '+String(m).padStart(2,'0'):'') ):m?m+' min':'0 h';};
  const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const ws=()=>typeof weeklyPayrolls==='undefined'?[]:weeklyPayrolls||[];
  const es=()=>typeof emps==='undefined'?[]:emps||[];
  const ts=()=>typeof timeEntries==='undefined'?[]:timeEntries||[];
  const ss=()=>typeof schedules==='undefined'?[]:schedules||[];
  const os=()=>typeof attendanceOverrides==='undefined'?[]:attendanceOverrides||[];
  const auto=t=>t?.auto_closed===true||String(t?.close_source).toUpperCase()==='AUTO'||/^ASSUMED/.test(t?.anomaly_code||'');
  const absent=o=>o?.status==='ABSENT';
  const corrected=t=>String(t?.close_source).toUpperCase()==='ADMIN'&&!auto(t);
  const complete=t=>!!t?.clock_in_at&&!!t?.clock_out_at&&Date.parse(t.clock_out_at)>Date.parse(t.clock_in_at);
  const planned=(d,s)=>s?.active&&s.work_end&&s.work_start?s.work_start.slice(0,5)+'–'+s.work_end.slice(0,5):'';
  const weekday=d=>pivot(d).getUTCDay()||7;
  function status(d,marks,ov,shift,{today,now,advance=false,prior=false}={}){
    if(advance)return ['neutral','Adelantado'];
    if(absent(ov))return ['blue','Ausencia confirmada'];
    if(marks.some(auto))return ['red','Automático'];
    if(marks.length){
      const live=marks.length===1&&d===today&&!marks[0].clock_out_at&&!!marks[0].clock_in_at;
      if(live){
        const st=String(shift?.work_start||'').slice(0,5),et=String(shift?.work_end||'').slice(0,5);
        const endAt=et?Date.parse((et<st?move(d,1):d)+'T'+et+':00-03:00'):0;
        if(now<endAt)return ['neutral','En curso'];
      }
      if(marks.some(t=>!complete(t)||t.review_status==='REVIEW'&&!corrected(t)
          ||(!corrected(t)&&['MISSING_CLOCK_OUT','POSSIBLE_DOUBLE_TAP'].includes(t.anomaly_code))))return ['yellow','Defectuoso'];
      if(marks.some(corrected))return ['blue','Corregido'];
      return ['green','Correcto'];
    }
    if(shift?.active){
      if(d>today)return ['neutral','Programado'];
      if(d===today){
        const start=String(shift.work_start||'').slice(0,5);
        if(start&&now<Date.parse(d+'T'+start+':00-03:00'))return ['neutral','Programado'];
      }
      return ['red','Sin fichaje'];
    }
    return ['neutral',shift?'Franco':'Sin agenda'];
  }
  function models(w,ctx={}){
    const now=ctx.now??Date.now(),today=dates.format(new Date(now));
    const roster=(ctx.shifts||ss()).filter(s=>s.employee_id===w.employee_id);
    const entries=(ctx.entries||ts()).filter(t=>t.employee_id===w.employee_id&&!t.is_test);
    const overrides=(ctx.overrides||os()).filter(o=>o.employee_id===w.employee_id);
    const friday=w.calculation_version==='v4-friday-sunday-advance';
    const advance=friday||w.calculation_version==='v3-sunday-advance';
    const historic=w.status==='PAID'&&(w.source_mode==='LEGACY_CONFIRM'||w.period_end<move(today,-45))&&!entries.some(t=>t.work_date>=w.period_start&&t.work_date<=w.period_end);
    if(!validDate(w.period_start)||!validDate(w.period_end)||historic)return [];
    const days=[];
    for(let d=w.period_start;d<=w.period_end&&days.length<14;d=move(d,1))days.push({d,prior:false,advance:advance&&d===w.period_end});
    if(advance)days.push({d:move(w.period_start,-1),prior:true,advance:false});
    return days.map(r=>{
      const shift=roster.find(s=>Number(s.iso_weekday)===weekday(r.d));
      const marks=entries.filter(t=>t.work_date===r.d).sort((a,b)=>String(a.clock_in_at||'').localeCompare(String(b.clock_in_at||'')));
      const ov=overrides.find(o=>o.work_date===r.d);
      const good=t=>complete(t)&&!auto(t)&&['EMPLOYEE','ADMIN'].includes(t.close_source)&&
        ['AUTO_OK','AUTO_NO_EXTRA','APPROVED','NO_SCHEDULE'].includes(t.review_status)&&
        !['MISSING_CLOCK_OUT','ASSUMED_MISSING_PUNCH'].includes(t.anomaly_code);
      const fridayAdvance=friday&&r.d===(w.pay_date||move(w.period_end,-2))&&!!planned(r.d,shift)&&!absent(ov)&&(!marks.length||!marks.every(good));
      const [tone,label]=status(r.d,marks,ov,shift,{today,now,advance:r.advance||(fridayAdvance&&!marks.length),prior:r.prior});
      const actual=marks.filter(t=>!auto(t));
      const safe=actual.filter(complete);
      const accepted=(tone==='green'||tone==='blue')&&!absent(ov);
      const hours=accepted&&!r.prior&&safe.length?hrs(safe.reduce((sum,t)=>sum+mins(t.worked_minutes??((Date.parse(t.clock_out_at)-Date.parse(t.clock_in_at))/60000)),0)):'';
      let when=r.advance||fridayAdvance?planned(r.d,shift):absent(ov)?'':actual.map(t=>{
        const a=time(t.clock_in_at),b=time(t.clock_out_at);
        return a||b?(a||'—')+'–'+(b||'—')+(b&&dates.format(new Date(t.clock_out_at))!==r.d?' +1':''):'';
      }).filter(Boolean).join(' · ');
      let paidExtra='';
      if(r.prior&&accepted&&safe.length===1&&safe[0].review_status!=='REJECTED'){
        const t=safe[0], a=shift?.work_start?.slice(0,5), b=shift?.work_end?.slice(0,5);
        const plan=t.scheduled_end_at||(a&&b?(b<a?move(r.d,1):r.d)+'T'+b+':00-03:00':null);
        if(plan){
          const raw=Math.max(0,Math.floor((Date.parse(t.clock_out_at)-Date.parse(plan))/60000));
          paidExtra=hrs(raw<15?0:Math.floor((raw+15)/30)*30);
        }
      }
      if(!when)when='';
      return {...r,tone,label,when,hours,paidExtra,fridayAdvance};
    });
  }
  function content(w){
    const rows=models(w);
    const totals=[['Habituales',hrs(Number(w.regular_hours||0)*60)],['Trabajadas',hrs(w.worked_minutes)],['Extras',hrs(w.overtime_minutes??w.extra_minutes)],['Ausencia',hrs(w.absence_minutes)]];
    return '<section class="sa-week-content" aria-label="Desglose semanal"><div class="sa-week-totals">'+
      totals.map(([label,value])=>'<div><span>'+label+'</span><strong>'+value+'</strong></div>').join('')+'</div>'+
      (rows.length?'<div class="sa-week-days">'+rows.map(r=>'<div class="sa-week-row sa-week-'+r.tone+(r.prior?' sa-week-prior':'')+'"><time datetime="'+r.d+'">'+date(r.d)+'</time><div class="sa-week-when">'+escape(r.when)+(r.prior?'<small>Solo extra</small>':r.fridayAdvance&&r.tone!=='neutral'?'<small>Habitual adelantado</small>':'')+'</div><div class="sa-week-status"><span>'+r.label+'</span>'+(r.hours||r.paidExtra?'<b>'+escape(r.hours||(r.paidExtra+' extra'))+'</b>':'')+'</div></div>').join('')+'</div>':'<p class="sa-week-empty">Sin detalle diario disponible para este período.</p>')+'</section>';
  }
  let dialog;
  function open(id){
    const w=ws().find(p=>p.id===id);if(!w)return;
    if(!dialog){dialog=document.createElement('dialog');dialog.id='sa-week-dialog';dialog.setAttribute('aria-labelledby','sa-week-title');document.body.append(dialog);
      dialog.addEventListener('click',e=>{if(e.target.closest('[data-sa-week-close]'))dialog.close();});
    }
    if(dialog.open)return;
    const name=es().find(e=>e.id===w.employee_id)?.name||'Empleado';
    dialog.innerHTML='<header><div><h2 id="sa-week-title">'+escape(name)+'</h2><p>'+range(w.period_start,w.period_end)+'</p></div><button type="button" data-sa-week-close aria-label="Cerrar">×</button></header>'+content(w);
    dialog.showModal();
  }
  function refresh(){
    document.querySelectorAll('#payTable [data-v5-open]').forEach(b=>{
      const w=ws().find(x=>x.id===b.dataset.v5Open);if(!w)return;
      const row=b.closest('.v5-row,.v5-web-row');if(!row)return;
      const period=row.querySelector('.v5-period')||row.children[1];
      const label=range(w.period_start,w.period_end);
      if(period&&period.textContent!==label)period.textContent=label;
      const holder=b.parentElement;
      if(!holder.querySelector('[data-sa-week-open]')){
        const button=document.createElement('button');button.type='button';button.className='v5-btn sa-week-open';
        button.textContent='Ver horas';button.dataset.saWeekOpen=w.id;button.setAttribute('aria-label','Ver horas de '+(es().find(e=>e.id===w.employee_id)?.name||'la semana'));holder.insertBefore(button,b);
        if(holder.classList.contains('v5-web-action'))holder.classList.add('sa-week-actions');
      }
    });
  }
  let ticket=false;
  const table=document.getElementById('payTable');
  if(table)new MutationObserver(()=>{if(!ticket){ticket=true;requestAnimationFrame(()=>{ticket=false;refresh();});}}).observe(table,{childList:true,subtree:true});
  refresh();
  document.addEventListener('click',e=>{
    const b=e.target.closest?.('[data-sa-week-open]');if(!b)return;
    e.preventDefault();open(b.dataset.saWeekOpen);
  });
  if(typeof payrollDetail==='function'){
    const orig=payrollDetail;
    payrollDetail=function(id){
      const result=orig.apply(this,arguments);
      const w=ws().find(p=>p.id===id),sheet=document.querySelector('#modal .sheet');
      if(!w||!sheet||sheet.querySelector('.sa-week-content'))return result;
      const heading=sheet.querySelector('h3'),period=heading?.nextElementSibling;
      if(period?.textContent.startsWith('Semana ')){period.textContent=range(w.period_start,w.period_end);period.insertAdjacentHTML('afterend',content(w));}
      const title=sheet.querySelector('h3');
      if(title)title.textContent=(es().find(e=>e.id===w.employee_id)?.name||'Empleado')+' · '+date(w.pay_date);
      const duplicate=[...sheet.querySelectorAll('summary')].find(n=>n.textContent==='Ver desglose, observaciones y fichajes');
      if(duplicate){
        duplicate.textContent='Importes y observaciones';
        const old=[...duplicate.parentElement.children].find(n=>n.firstElementChild?.tagName==='B'&&n.firstElementChild.textContent==='Fichajes');
        old?.remove();
      }
      return result;
    };
  }
  window.saPayrollWeek={date,range,content,models,status};
})();
