(function () {
  'use strict';
  if (new URLSearchParams(location.search).get('fichaje')==='1') return;
  const zone='America/Argentina/Buenos_Aires';
  const dayFmt=new Intl.DateTimeFormat('es-AR',{timeZone:zone,weekday:'long',day:'numeric',month:'long'});
  const dateFmt=new Intl.DateTimeFormat('es-AR',{timeZone:zone,day:'numeric',month:'short'});
  const amtFmt=new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS',maximumFractionDigits:2});
  let queued=false;
  const headline=document.querySelector('body > header:first-child h1');
  if(headline){
    const wrap=document.createElement('span'),name=document.createElement('span'),caption=document.createElement('span');
    wrap.className='ed-wordmark';name.textContent='Spanish';
    caption.className='ed-wordmark-caption';caption.textContent='Auditoría';
    wrap.append(name,caption);headline.replaceChildren(wrap);headline.setAttribute('aria-label','Spanish Auditoría');
  }
  const home=document.getElementById('p-home');
  function set(el,value){if(el&&el.textContent!==value)el.textContent=value}
  function create(name,cl){const x=document.createElement(name);x.className=cl;return x}
  function draw(){
    queued=false;
    if(!home)return;
    const title=home.querySelector(':scope > .section-title');
    if(title&&!title.querySelector('.ed-today')){
      const x=create('span','ed-today');const d=dayFmt.format(new Date());x.textContent=d.charAt(0).toUpperCase()+d.slice(1);title.append(x);
    }
    const ctrl=home.querySelector('#spanishControl > .control-buttons');
    if(ctrl&&!ctrl.querySelector('[data-control="fichajes"]')){
      const b=create('button','ed-shortcut');b.type='button';b.textContent='Resolver fichajes';b.dataset.control='fichajes';
      b.addEventListener('click',()=>{
        const nav=document.querySelector("#nav button[onclick*=\"'sueldos'\"]");
        if(nav)nav.click();
        if(typeof window.saQuickAttendance==='function')window.saQuickAttendance();
      });
      ctrl.append(b);
    }
    const rows=(typeof cls==='undefined'?[]:cls||[]).filter(r=>r.operational_date&&r.total_sales!=null&&r.total_sales!==''&&Number.isFinite(Number(r.total_sales)));
    if(!rows.length){home.querySelector('.ed-latest')?.remove();return;}
    const last=rows.slice().sort((a,b)=>String(b.operational_date).localeCompare(String(a.operational_date))||String(b.created_at||'').localeCompare(String(a.created_at||'')))[0];
    const parsed=new Date(String(last.operational_date).slice(0,10)+'T12:00:00Z');
    const stamp=Number.isFinite(parsed.getTime())?dateFmt.format(parsed):String(last.operational_date);
    let card=home.querySelector('.ed-latest');
    if(!card){
      card=create('section','ed-latest');card.setAttribute('aria-label','Último cierre en Auditoría');
      for(const [tag,cl] of [['span','ed-latest-label'],['strong','ed-latest-total'],['span','ed-latest-meta']])card.append(create(tag,cl));
      const controls=home.querySelector('#spanishControl');
      if(controls)controls.before(card);else if(title)title.after(card);else home.prepend(card);
    }
    set(card.querySelector('.ed-latest-label'),'Último cierre registrado');
    set(card.querySelector('.ed-latest-total'),amtFmt.format(Number(last.total_sales)));
    set(card.querySelector('.ed-latest-meta'),stamp+' · Total general del cierre');
  }
  function requestDraw(){if(!queued){queued=true;requestAnimationFrame(draw);}}
  if(home)new MutationObserver(requestDraw).observe(home,{subtree:true,childList:true});
  requestDraw();
})();
