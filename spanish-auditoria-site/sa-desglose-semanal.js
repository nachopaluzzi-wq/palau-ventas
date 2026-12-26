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
  const sign=v=>(v>0?'+':v<0?'−':'')+hrs(Math.abs(v));
  const amount=v=>new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS',minimumFractionDigits:0,maximumFractionDigits:2}).format(v);
  const duration=s=>{const a=s?.work_start?.slice(0,5),b=s?.work_end?.slice(0,5),m=x=>Number(x.slice(0,2))*60+Number(x.slice(3,5));return s?.active&&a&&b?(m(b)-m(a)+1440)%1440:0;};
  const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const ws=()=>typeof weeklyPayrolls==='undefined'?[]:weeklyPayrolls||[];
  const es=()=>typeof emps==='undefined'?[]:emps||[];
  const ts=()=>typeof timeEntries==='undefined'?[]:timeEntries||[];
  const ss=()=>typeof schedules==='undefined'?[]:schedules||[];
  const os=()=>typeof attendanceOverrides==='undefined'?[]:attendanceOverrides||[];
  const auto=t=>t?.auto_closed===true||String(t?.close_source).toUpperCase()==='AUTO'||/^ASSUMED/.test(t?.anomaly_code||'');
  const absent=o=>o?.status==='ABSENT';
  const confirmedOff=o=>o?.status==='REPLACEMENT'&&/^Franco confirmado:/i.test(o.reason||'');
  const corrected=t=>String(t?.close_source).toUpperCase()==='ADMIN'&&!auto(t);
  const complete=t=>!!t?.clock_in_at&&!!t?.clock_out_at&&Date.parse(t.clock_out_at)>Date.parse(t.clock_in_at);
  const planned=(d,s)=>s?.active&&s.work_end&&s.work_start?s.work_start.slice(0,5)+'–'+s.work_end.slice(0,5):'';
  const weekday=d=>pivot(d).getUTCDay()||7;
  const extraMin=v=>mins(v)+' min';
  const validClose=t=>complete(t)&&!auto(t)&&['EMPLOYEE','ADMIN'].includes(t.close_source)&&
    ['AUTO_OK','AUTO_NO_EXTRA','APPROVED','NO_SCHEDULE'].includes(t.review_status)&&!t.anomaly_code;
  function readyPreview(w,entries=ts()){
    const anchor=w.calculation_version==='v4-friday-sunday-advance'?move(w.period_end,-3):
      w.calculation_version==='v6-saturday-calendar'?move(w.period_start,4):null;
    if(!anchor)return false;
    const rows=entries.filter(t=>t.employee_id===w.employee_id&&t.work_date===anchor&&!t.is_test&&t.review_status!=='REJECTED'&&t.anomaly_code!=='DUPLICATE_PUNCH_VOID');
    return rows.length===1&&validClose(rows[0])&&Date.parse(rows[0].clock_out_at)<=Date.now();
  }
  function advanceDetail(w){
    if(typeof advancesForEmployee!=='function'||typeof ded==='undefined')return '';
    const a=advancesForEmployee(w.employee_id).filter(x=>(x.status==='OPEN'&&Number(x.balance)>0)||
      (x.last_payment_date>=w.period_start&&x.last_payment_date<=w.period_end));
    if(!a.length)return '';
    const total=a.reduce((n,x)=>n+Number(x.balance),0);
    return '<details class="sa-week-explain"><summary>Adelantos · '+amount(total)+'</summary>'+a.map(x=>{
      const rows=ded.filter(y=>y.advance_id===x.id&&y.movement_type==='PAYMENT'&&Number(y.amount)>0).sort((a,b)=>String(b.deduction_date).localeCompare(String(a.deduction_date)));
      const n=String(x.reason||'').match(/(\d+)\s+cuotas?\s+de\s*\$?\s*([\d.,]+)/i);
      const now=dates.format(new Date()),last=rows[0]?.deduction_date;
      let next=x.next_payment_date||x.next_installment_date;
      if(!next&&n&&Number(x.balance)>0&&rows.length<Number(n[1])){
        const wd=w.pay_schedule==='FRIDAY'?5:6;
        for(let i=0;i<3&&!next;i++){
          const base=pivot(now),end=new Date(Date.UTC(base.getUTCFullYear(),base.getUTCMonth()+i+1,0,12));
          const d=move(end.toISOString().slice(0,10),-((end.getUTCDay()-wd+7)%7));
          if(d>=now&&d>=x.advance_date&&(!last||d.slice(0,7)!==last.slice(0,7)))next=d;
        }
      }
      const prog=next?'<br>Próxima cuota prevista: '+date(next):'';
      return '<p><b>'+escape(x.reason||'Adelanto')+'</b> · '+amount(Number(x.balance))+' pendientes<br>Entregado: '+date(x.advance_date)+prog+'</p>'+
        (rows.length?'<ul>'+rows.map(y=>'<li>'+date(y.deduction_date)+' · '+amount(Number(y.amount))+'</li>').join('')+'</ul>':'<p>Sin descuentos registrados.</p>');
    }).join('')+'</details>';
  }
  function status(d,marks,ov,shift,{today,now,advance=false,prior=false}={}){
    if(advance)return ['neutral','Adelantado'];
    if(absent(ov))return ['blue','Ausencia confirmada'];
    if(confirmedOff(ov)&&!marks.length)return ['blue','Franco confirmado'];
    if(marks.some(auto))return ['red','Automático'];
    if(marks.length){
      if(marks.length>1)return ['yellow','Marcas repetidas'];
      const live=marks.length===1&&!marks[0].clock_out_at&&!!marks[0].clock_in_at;
      if(live){
        const st=String(shift?.work_start||'').slice(0,5),et=String(shift?.work_end||'').slice(0,5);
        const endAt=Date.parse(marks[0].scheduled_end_at)||(et?Date.parse((et<st?move(d,1):d)+'T'+et+':00-03:00'):0);
        if(now<endAt)return ['neutral','En curso'];
        return ['yellow','Falta salida'];
      }
      if(marks.some(t=>!complete(t)||t.review_status==='REVIEW'&&!corrected(t)
          ||(!corrected(t)&&['MISSING_CLOCK_OUT','POSSIBLE_DOUBLE_TAP'].includes(t.anomaly_code))))return ['yellow','Defectuoso'];
      if(shift?.active===false&&ov?.status==='EXTRA_DAY')return ['blue','Jornada extra aprobada'];
      if(shift?.active===false&&ov?.status!=='REPLACEMENT')return ['yellow','Fichó en franco'];
      if(marks.some(t=>t.shift_changed===true))
        return marks.length===1&&(marks[0].review_status==='APPROVED'||ov?.status==='REPLACEMENT')
          ?['blue','Cambio de turno']:['yellow','Revisar cambio de turno'];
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
  // Evidence from completed punches, not an assumed/automatic closure.
  // The payroll totals remain the authoritative stored amounts; the detail is read-only.
  function calendarExtraTrace(r,marks,shift,ov){
    if(absent(ov))return {raw:0,rounded:0,review:false};
    if(!marks.length)return {raw:0,rounded:0,review:false};
    const valid=marks.filter(t=>complete(t)&&!auto(t)&&['EMPLOYEE','ADMIN'].includes(t.close_source)&&
      ['AUTO_OK','AUTO_NO_EXTRA','APPROVED','NO_SCHEDULE'].includes(t.review_status)&&
      !/^(ASSUMED|DUPLICATE_PUNCH_VOID|MISSING_CLOCK_OUT)/.test(String(t.anomaly_code||'')));
    if(valid.length!==marks.length||!valid.length)return {raw:null,rounded:null,review:true};
    let intervals=valid.map(t=>[Date.parse(t.clock_in_at),Date.parse(t.clock_out_at)]).sort((a,b)=>a[0]-b[0]), merged=[];
    for(const part of intervals){const end=merged[merged.length-1];if(end&&part[0]<=end[1])end[1]=Math.max(end[1],part[1]);else merged.push(part.slice());}
    let raw=0, plan='';
    if(shift?.active){
      const changed=valid.filter(t=>t.shift_changed===true);
      if(changed.length&&(valid.length!==1||!(changed[0].review_status==='APPROVED'||ov?.status==='REPLACEMENT')))return {raw:null,rounded:null,review:true};
      const st=String(shift.work_start||'').slice(0,5),en=String(shift.work_end||'').slice(0,5);
      const a=changed.length?Date.parse(changed[0].scheduled_start_at):Date.parse(r.d+'T'+st+':00-03:00');
      const b=changed.length?Date.parse(changed[0].scheduled_end_at):Date.parse((en<st?move(r.d,1):r.d)+'T'+en+':00-03:00');
      if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a)return {raw:null,rounded:null,review:true};
      plan=time(new Date(a).toISOString())+'–'+time(new Date(b).toISOString());
      let ms=0;
      if(merged[0][0]<=a-3600000)for(const [i,o] of merged)ms+=Math.max(0,Math.min(o,a)-i);
      if(merged[merged.length-1][1]>b+900000)for(const [i,o] of merged)ms+=Math.max(0,o-Math.max(i,b));
      raw=Math.floor(ms/60000);
    }else if(ov?.status==='EXTRA_DAY')raw=Math.floor(merged.reduce((sum,[i,o])=>sum+o-i,0)/60000);
    else if(ov?.status==='REPLACEMENT')raw=0;
    else return {raw:null,rounded:null,review:true};
    return {raw,rounded:raw<15?0:Math.floor((raw+15)/30)*30,review:raw>480,plan};
  }
  function models(w,ctx={}){
    const now=ctx.now??Date.now(),today=dates.format(new Date(now));
    const roster=(ctx.shifts||ss()).filter(s=>s.employee_id===w.employee_id);
    const entries=(ctx.entries||ts()).filter(t=>t.employee_id===w.employee_id&&!t.is_test&&t.review_status!=='REJECTED'&&t.anomaly_code!=='DUPLICATE_PUNCH_VOID');
    const overrides=(ctx.overrides||os()).filter(o=>o.employee_id===w.employee_id);
    const friday=w.calculation_version==='v4-friday-sunday-advance';
    const advance=friday||w.calculation_version==='v3-sunday-advance',calendar=w.calculation_version==='v6-saturday-calendar';
    const historic=w.status==='PAID'&&(w.source_mode==='LEGACY_CONFIRM'||w.period_end<move(today,-45))&&!entries.some(t=>t.work_date>=w.period_start&&t.work_date<=w.period_end);
    if(!validDate(w.period_start)||!validDate(w.period_end)||historic)return [];
    const days=[];
    for(let d=w.period_start;d<=w.period_end&&days.length<14;d=move(d,1))days.push({d,prior:false,advance:advance&&d===w.period_end});
    if(advance)days.push({d:move(w.period_start,-1),prior:true,advance:false});
    if(friday&&move(w.period_start,-3)>='2026-12-18')days.push({d:move(w.period_start,-3),prior:true,weekendCarry:true,advance:false});
    if(calendar)for(const n of [-2,-1])days.push({d:move(w.period_start,n),prior:true,weekendCarry:true,advance:false});
    return days.map(r=>{
      const shift=roster.find(s=>Number(s.iso_weekday)===weekday(r.d));
      const marks=entries.filter(t=>t.work_date===r.d).sort((a,b)=>String(a.clock_in_at||'').localeCompare(String(b.clock_in_at||'')));
      const ov=overrides.find(o=>o.work_date===r.d);
      const good=t=>complete(t)&&!auto(t)&&['EMPLOYEE','ADMIN'].includes(t.close_source)&&
        ['AUTO_OK','AUTO_NO_EXTRA','APPROVED','NO_SCHEDULE'].includes(t.review_status)&&
        !['MISSING_CLOCK_OUT','ASSUMED_MISSING_PUNCH'].includes(t.anomaly_code);
      const due=confirmedOff(ov)?0:duration(shift);
      const activePeriod=w.period_start<=today&&today<=w.period_end;
      const live=w.status!=='PAID'&&w.source_mode!=='LEGACY_CONFIRM'&&activePeriod;
      const openOnly=marks.length===1&&!!marks[0].clock_in_at&&!marks[0].clock_out_at&&
        marks[0].review_status==='OPEN'&&!marks[0].anomaly_code&&(!marks[0].shift_changed||ov?.status==='REPLACEMENT');
      const normalOpen=openOnly&&status(r.d,marks,ov,shift,{today,now})[1]==='En curso';
      const plannedFriday=friday&&r.d===(w.pay_date||move(w.period_end,-2));
      const plannedWeekend=r.advance||calendar&&r.d>=move(w.period_start,5);
      const provisionalFriday=live&&calendar&&r.d===today&&r.d===move(w.period_start,4)&&normalOpen;
      const canProject=!r.prior&&due>0&&!absent(ov)&&marks.length<2&&(!openOnly||normalOpen||plannedFriday||plannedWeekend);
      const scheduledAdvance=(plannedFriday||plannedWeekend)&&canProject;
      const projection=canProject&&(provisionalFriday||scheduledAdvance&&
        (live||(!marks.length||!marks.every(good))));
      const simulated=projection&&(!marks.length||openOnly);
      const [tone,label]=simulated?['neutral','Simulado (habitual)']:
        projection&&marks.every(good)?['neutral','Base adelantada']:
        status(r.d,marks,ov,shift,{today,now,prior:r.prior});
      const actual=marks.filter(t=>!auto(t));
      const mark=actual.length===1&&validClose(actual[0])&&!absent(ov)?actual[0]:null;
      const rawExtra=mark&&!projection?mins(mark.overtime_minutes):0;
      const trace=calendar?calendarExtraTrace(r,marks,shift,ov):null;
      const dayExtra=trace?trace.rounded||0:r.d>='2026-12-05'?(rawExtra>15?Math.floor((rawExtra+15)/30)*30:0):rawExtra;
      const safe=actual.filter(complete);
      const accepted=(tone==='green'||tone==='blue')&&!absent(ov);
      const credited=!projection&&(accepted||label==='Fichó en franco')&&!r.prior?safe.filter(t=>t.review_status!=='REJECTED'&&(good(t)||corrected(t))).reduce((sum,t)=>sum+mins(t.worked_minutes??((Date.parse(t.clock_out_at)-Date.parse(t.clock_in_at))/60000)),0):0;
      const hours=credited?hrs(credited):'';
      const advanceDue=projection?due:0;
      let when=projection?planned(r.d,shift):absent(ov)?'':actual.map(t=>{
        const a=time(t.clock_in_at),b=time(t.clock_out_at);
        return a||b?(a||'—')+'–'+(b||'—')+(b&&dates.format(new Date(t.clock_out_at))!==r.d?' +1':''):'';
      }).filter(Boolean).join(' · ');
      let paidExtra='';
      if(r.prior&&!r.weekendCarry&&accepted&&safe.length===1&&safe[0].review_status!=='REJECTED'){
        const t=safe[0], a=shift?.work_start?.slice(0,5), b=shift?.work_end?.slice(0,5);
        const plan=t.scheduled_end_at||(a&&b?(b<a?move(r.d,1):r.d)+'T'+b+':00-03:00':null);
        if(plan){
          const raw=Math.max(0,Math.floor((Date.parse(t.clock_out_at)-Date.parse(plan))/60000));
          paidExtra=hrs((r.d>='2026-12-05'?Date.parse(t.clock_out_at)-Date.parse(plan)<=900000:raw<15)?0:Math.floor((raw+15)/30)*30);
        }
      }
      if(!when)when='';
      const actualWhen=marks.map(t=>{const a=time(t.clock_in_at),b=time(t.clock_out_at);return a||b?(a||'—')+'–'+(b||'—')+(b&&dates.format(new Date(t.clock_out_at))!==r.d?' +1':''):'';}).filter(Boolean).join(' · ');
      return {...r,tone,label,when,hours,dayExtra,paidExtra,trace,actualWhen,simulated,projection,provisionalFriday,credited,due,advanceDue,planned:planned(r.d,shift),editable:!(w.status==='PAID'||w.source_mode==='LEGACY_CONFIRM')&&r.d<=today};
    });
  }
  function summary(w,rows=models(w)){
    const regular=mins(Number(w.regular_hours||0)*60);
    const actual=rows.reduce((n,r)=>n+r.credited,0), calendar=w.calculation_version==='v6-saturday-calendar';
    const pending=rows.reduce((n,r)=>n+r.advanceDue,0);
    const provisional=rows.reduce((n,r)=>n+(r.provisionalFriday?r.advanceDue:0),0);
    const advanced=w.advanced_weekend_minutes!=null?mins(w.advanced_weekend_minutes)+provisional:pending;
    const pendingAdvance=rows.reduce((n,r)=>n+r.advanceDue,0);
    const rawMissing=regular-actual;
    const left=regular-actual-pendingAdvance;
    const awaiting=rows.some(r=>!r.prior&&r.due&&!r.advanceDue&&['En curso','Programado'].includes(r.label));
    const noPin=typeof employeeHasPin==='function'&&!employeeHasPin(w.employee_id)&&w.status!=='PAID'&&!actual&&!advanced&&!Number(w.unresolved_count)&&Number(w.worked_minutes)===regular&&regular>0;
    const label=typeof payrollWithoutHours==='function'&&payrollWithoutHours(w)?'Sin horas cargadas':w.status==='PAID'?'Pagado':noPin?'Habitual sin PIN':!rows.length?'Sin desglose':Number(w.unresolved_count)>0?'Revisar fichajes':left<=0?'Cubiertas':awaiting?'Semana en curso':'Faltan horas';
    const tone=label==='Cubiertas'?'green':label==='Faltan horas'||label==='Revisar fichajes'?'yellow':'neutral';
    return {regular,actual,advanced,rawMissing,left,tone,label,known:rows.length>0,noPin};
  }
  function calendarExtraSummary(w,rows){
    if(w.calculation_version!=='v6-saturday-calendar'||!rows.length||w.weekday_extra_minutes==null||w.weekend_extra_minutes==null)return '';
    const week=rows.filter(r=>!r.prior&&r.d<=move(w.period_start,4));
    const carry=rows.filter(r=>r.prior&&r.weekendCarry);
    const sw=mins(w.weekday_extra_minutes),sc=mins(w.weekend_extra_minutes),total=mins(w.extra_minutes);
    const bucket=(title,list,saved)=>{
      const raw=list.reduce((n,r)=>n+(r.trace?.raw||0),0),round=list.reduce((n,r)=>n+(r.trace?.rounded||0),0);
      const details=list.filter(r=>r.trace?.raw>0||r.trace?.review).map(r=>{
        const t=r.trace;
        return '<div class="sa-extra-distribution-day"><b>'+date(r.d)+'</b><span>'+escape(r.actualWhen||'Sin cierre válido')+(t.plan?'<small>Habitual '+escape(t.plan)+'</small>':'')+'</span><strong>'+(t.raw==null?'Revisar':hrs(t.raw)+(t.review?' · Revisar':'')+'<small>'+hrs(t.rounded)+' sugeridas</small>')+'</strong></div>';
      }).join('');
      const uncertain=round!==saved||list.some(r=>r.trace?.review);
      return '<div class="sa-extra-distribution-group"><div class="sa-extra-distribution-total"><b>'+title+'</b><strong>'+hrs(saved)+'</strong></div><small>'+hrs(raw)+' ('+raw+' min) detectadas en fichajes'+(uncertain?' · Revisar diferencias':'')+'</small>'+details+'</div>';
    };
    return '<section class="sa-extra-distribution" aria-label="Origen de horas extras"><h3>De dónde salen las horas extras</h3>'+
      bucket('Semana actual · lunes a viernes',week,sw)+bucket('Arrastre del fin de semana anterior',carry,sc)+
      '<div class="sa-extra-distribution-total sa-extra-distribution-grand"><b>Total sugerido por el sistema</b><strong>'+hrs(total)+'</strong></div>'+
      '<small>Minutos reales detectados: '+(week.concat(carry).reduce((n,r)=>n+(r.trace?.raw||0),0))+' min. Total sugerido con el cálculo vigente; el arrastre no confirma que esté impago. Las extras de este fin de semana pasan a la próxima liquidación.</small>'+
      (w.overtime_source==='MANUAL'||w.status==='PAID'?'<div class="sa-extra-distribution-total"><b>Extras '+(w.status==='PAID'?'liquidadas':'confirmadas manualmente')+'</b><strong>'+hrs(w.overtime_minutes)+'</strong></div>':'')+
      '</section>';
  }
  function quickSummary(w){
    const noted=typeof payrollPaymentReported==='function'&&payrollPaymentReported(w);
    const paid=w.status==='PAID', legacy=w.source_mode==='LEGACY_CONFIRM';
    const rate=Number(w.hourly_rate), regular=mins(Number(w.regular_hours)*60);
    const base=w.base_amount!=null&&rate>0?mins(Number(w.base_amount)*60/rate):null;
    const included=mins(w.overtime_minutes), suggested=mins(w.extra_minutes);
    const finalExtras=paid||w.overtime_source==='MANUAL';
    const extras=finalExtras?included:Math.max(included,suggested);
    const q=summary(w);
    const absentRows=os().filter(o=>o.employee_id===w.employee_id&&o.work_date>=w.period_start&&o.work_date<=w.period_end&&absent(o));
    const absence=mins(w.absence_minutes), review=Number(w.unresolved_count)>0;
    const missing=typeof payrollWithoutHours==='function'&&payrollWithoutHours(w);
    const haveBase=base!=null&&regular>0&&!missing;
    const out=[(regular?'<strong>'+hrs(regular)+' habituales</strong>':'<strong>Horas habituales sin cargar</strong>')+
      (rate>0?' · '+amount(rate)+'/h':'')];
    if(regular&&!legacy){
      if(absentRows.length||absence&&!review)out.push('Con ausencias registradas'+(absence?' · '+hrs(absence):''));
      else if(absence&&review)out.push('Horas faltantes por revisar · '+hrs(absence));
      else out.push('Sin ausencias registradas');
      if(absentRows.length||absence)out.push((q.noPin?'Base habitual a liquidar':'Total horas registradas')+' · '+hrs(q.noPin?base:mins(w.worked_minutes)));
    }
    if(haveBase&&!legacy){
      if(noted)out.push('Extras detectadas: '+hrs(suggested)+' · Pago confirmado, importe no informado');
      else {
        const label=paid?'Total liquidado':finalExtras?'Total con extras':'Total estimado con extras';
        const gross=amount(Number(w.base_amount)+Math.round(extras*rate/60*100)/100);
        out.push('Horas extras '+(finalExtras?'incluidas':'detectadas')+': <strong>'+hrs(extras)+'</strong>'+
          (!finalExtras&&suggested>included?' · Pendientes de confirmar':''));
        out.push(label+': <strong>'+hrs(base+extras)+'</strong> · '+gross+(Number(w.net_total)!==Number(w.base_amount)+Number(w.overtime_amount||0)?' · Bruto':''));
      }
    }else if(noted)out.push('Pago confirmado · Importe no informado');
    if(w.calculation_version==='v6-saturday-calendar'&&w.weekday_extra_minutes!=null&&w.weekend_extra_minutes!=null&&suggested>0)out.push('Origen de sugeridas: '+hrs(w.weekday_extra_minutes)+' semana actual + '+hrs(w.weekend_extra_minutes)+' finde anterior');
    if(q.advanced>0&&!paid&&!noted)out.push('Base: '+hrs(q.advanced)+' simuladas según horario habitual');
    return out.map(l=>'<span>'+l+'</span>').join('');
  }
  function compare(w,rows=models(w)){
    const q=summary(w,rows),rate=Number(w.hourly_rate);
    const pay=mins(w.overtime_minutes??0);
    const liquidated=Number.isFinite(rate)&&rate>0&&w.base_amount!=null?Math.round(Number(w.base_amount)*60/rate):null;
    const known=q.known&&!q.noPin;
    const suggested=w.status==='PAID'?0:Math.max(0,mins(w.extra_minutes)-pay);
    const net=w.net_total==null?null:Number(w.net_total);
    const showBase=liquidated!=null&&Number.isFinite(net)&&!(typeof payrollWithoutHours==='function'&&payrollWithoutHours(w));
    const payLabel=w.status==='PAID'?'Total pagado':readyPreview(w)&&!Number(w.unresolved_count)||w.status==='DUE'?'Total a liquidar':'Total estimado';
    const summaryTiles=[['Horas registradas',known?hrs(q.actual):'—',''],['Horas simuladas / adelantadas',hrs(q.advanced),'Horario habitual, no fichaje real'],['Extras confirmadas',extraMin(pay),suggested?extraMin(suggested)+' para revisar':'']];
    const payBanner=showBase?'<div class="sa-week-pay"><div><span>'+payLabel+'</span><strong>'+amount(net)+'</strong></div><div><span>Horas de base para el pago</span><strong>'+hrs(liquidated)+'</strong><small>'+(rate>0?amount(rate)+' por hora':'')+(q.regular!==liquidated?' · Habitual: '+hrs(q.regular):'')+'</small></div></div>':'';
    return payBanner+'<div class="sa-week-totals sa-week-compare">'+
      summaryTiles.map(([l,v,p])=>'<div><span>'+l+'</span><strong>'+v+'</strong>'+(p?'<small>'+escape(p)+'</small>':'')+'</div>').join('')+
      '</div><div class="sa-week-caption"><b class="sa-week-'+q.tone+'">'+q.label+'</b>'+
      (readyPreview(w)&&w.status!=='PAID'&&!Number(w.unresolved_count)?'<span>Base preparada para liquidar</span>':'')+
      (showBase&&net!==Number(w.base_amount)?'<span>Importe base: '+amount(Number(w.base_amount))+'</span>':'')+
      (w.status==='PAID'?'<span>Extras en este cierre: '+hrs(pay)+'</span>':
       (pay?'<span>Extras incluidas: '+hrs(pay)+'</span>':'')+
       (w.overtime_source!=='MANUAL'&&Number(w.extra_minutes)>0&&pay===0?'<span>Extras sugeridas: '+hrs(w.extra_minutes)+'</span>':''))+'</div>';
  }
  function content(w){
    const rows=models(w);
    return '<section class="sa-week-content" aria-label="Desglose semanal"><div class="sa-pay-summary">'+quickSummary(w)+'</div>'+calendarExtraSummary(w,rows)+((typeof payrollPaymentReported==='function'&&payrollPaymentReported(w))?'':compare(w,rows))+
      (rows.length?'<div class="sa-week-days">'+rows.map(r=>'<div class="sa-week-row sa-week-'+r.tone+(r.prior?' sa-week-prior':'')+'"><time datetime="'+r.d+'">'+date(r.d)+'</time><div class="sa-week-when">'+escape(r.prior?r.actualWhen:r.when)+(r.prior?'<small>Semana anterior · solo extras'+(r.planned?' · Habitual '+escape(r.planned):'')+'</small>':r.projection&&r.tone!=='neutral'?'<small>Base habitual simulada · revisar fichaje</small>':r.label==='Cambio de turno'?'<small>Reemplaza el horario habitual</small>':r.planned&&r.when!==r.planned?'<small>Habitual '+escape(r.planned)+'</small>':'')+'</div><div class="sa-week-status"><span>'+r.label+'</span>'+(r.trace?.raw>0?'<small>'+extraMin(r.trace.raw)+' extra real'+(r.prior?' · arrastre':r.d>=move(w.period_start,5)?' · próxima semana':'')+'</small>':!r.trace&&!r.prior&&r.dayExtra?'<small>'+extraMin(r.dayExtra)+' extra registrada</small>':'')+(r.hours||r.paidExtra||r.advanceDue?'<b>'+escape(r.hours||(r.paidExtra?r.paidExtra+' extra':hrs(r.advanceDue)))+'</b>':'')+'</div>'+
       (r.editable?'<button class="sa-week-edit" type="button" data-sa-week-edit="'+escape(w.id)+'" data-sa-week-day="'+r.d+'" aria-label="Editar '+date(r.d)+'">Editar</button>':'')+'</div>').join('')+'</div>':'<p class="sa-week-empty">Sin detalle diario disponible para este período.</p>')+
       advanceDetail(w)+'<details class="sa-week-explain"><summary>Información</summary>Registradas incluye fichajes completos y correcciones. Simulado usa el turno habitual, no cierra el fichaje ni anticipa extras. La diferencia de horas no es el total de extras. Un fichaje en franco no confirma por sí solo una jornada extra.'+(w.period_start>='2026-12-05'?' Entrada anticipada: mínimo 1 h antes. Salida: más de 15 min después. Se redondea por día.':'')+'</details></section>';
  }
  function overview(){
    const today=dates.format(new Date());
    const periods=ws(), active=es().filter(e=>e.active);
    const open=active.map(e=>{
      const pp=periods.filter(w=>w.employee_id===e.id&&w.source_mode!=='LEGACY_CONFIRM'&&!(typeof payrollPaymentReported==='function'&&payrollPaymentReported(w))&&w.period_start<=today&&w.period_end>=move(today,-8));
      const byEnd=(a,b)=>String(b.period_end).localeCompare(String(a.period_end));
      const current=pp.find(w=>w.period_start<=today&&w.period_end>=today);
      const due=pp.filter(w=>w.pay_date<=today&&w.status!=='PAID').sort((a,b)=>String(b.pay_date).localeCompare(String(a.pay_date)))[0];
      return [e,current||due||pp.filter(w=>w.status!=='PAID').sort(byEnd)[0]||pp.sort(byEnd)[0]];
    }).filter(x=>x[1]).map(([e,w])=>({e,w,q:summary(w)}));
    open.sort((a,b)=>Number(b.q.tone==='yellow')-Number(a.q.tone==='yellow')||a.e.name.localeCompare(b.e.name,'es'));
    return open.length?'<div class="sa-week-overview" aria-label="Fichajes por resolver"><h3>Fichajes por resolver</h3>'+open.map(({e,w})=>'<article class="sa-week-person"><div><b>'+escape(e.name)+'</b> <small>'+range(w.period_start,w.period_end)+'</small></div>'+compare(w)+'<button type="button" class="sa-week-open" data-sa-week-open="'+escape(w.id)+'">Ver días</button></article>').join('')+'</div>':'';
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
      const desktop=row.classList.contains('v5-web-row');
      const target=desktop?row.children[0]:row;
      let brief=target.querySelector('.sa-pay-summary');
      if(!brief){
        brief=document.createElement('div');brief.className='sa-pay-summary';
        if(desktop)target.append(brief);else row.insertBefore(brief,row.querySelector('.v5-row-bottom'));
      }
      const next=quickSummary(w);
      if(brief.lastPayrollMarkup!==next){brief.lastPayrollMarkup=next;brief.innerHTML=next;}
      row.classList.add('sa-pay-summary-row');
      if(desktop)row.closest('.v5-web-table')?.classList.add('sa-pay-summary-table');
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
      if(period?.textContent.startsWith('Semana ')){period.textContent=range(w.period_start,w.period_end);period.insertAdjacentHTML('afterend',content(w));sheet.parentElement?.classList.add('sa-week-payment-overlay');}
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
  document.addEventListener('click',e=>{
    const b=e.target.closest?.('[data-sa-week-edit]');
    if(!b||typeof window.saEditAttendanceDay!=='function')return;
    e.preventDefault();const id=b.dataset.saWeekEdit,day=b.dataset.saWeekDay;
    if(dialog?.open)dialog.close();
    window.saEditAttendanceDay(id,day);
  });
  window.saPayrollWeek={date,range,content,models,status,summary,overview,quickSummary,calendarExtraSummary,calendarExtraTrace};
})();
