/* Spanish Auditoría: jerarquía visual, sin cambios en datos ni en handlers. */
(() => {
  'use strict';
  if (new URLSearchParams(location.search).get('fichaje') === '1') return;
  const app = document.querySelector('#app');
  if (!app) return;
  const find = (root, s) => root?.querySelector(s);
  const all = (root, s) => Array.from(root?.querySelectorAll(s) || []);
  const make = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  };
  const label = (node,text) => { if (node && node.textContent !== text) node.textContent = text; };
  const usable = (node) => node && !node.hidden && !node.classList.contains('hide') && node.style.display !== 'none';
  function transfer(container, nodes) {
    nodes.filter(Boolean).forEach(node => { if (node.parentNode !== container) container.append(node); });
  }
  function disclosure(host, key, title, nodes, placement = 'before', pivot = null) {
    let dt = host.querySelector(':scope > details[data-direct="' + key + '"]');
    const fresh = nodes.filter(usable);
    if (!dt && !fresh.length) return null;
    if (!dt) {
      dt = make('details', 'sd-disclosure');
      dt.dataset.direct = key;
      const sum = make('summary', '', title);
      if (/^info/.test(key)) sum.className = 'sd-info-label';
      dt.append(sum, make('div', 'sd-disclosure-content'));
      if (pivot && placement === 'after') pivot.after(dt);
      else if (pivot) pivot.before(dt);
      else host.append(dt);
    }
    transfer(dt.lastElementChild, fresh);
    return dt;
  }
  function top(page, name) {
    const title = find(page, ':scope > .section-title');
    if (title) label(find(title, 'h2'), name);
    return title;
  }
  function call(page, title, caption, handler) {
    if (!title || find(title, '.sd-main-action')) return;
    const b = make('button', 'sd-main-action', caption);
    b.type = 'button';
    b.onclick = handler;
    title.append(b);
  }
  function home() {
    const p = find(app, '#p-home');
    const t = top(p, 'Inicio');
    if (!p || !t) return;
    find(t,'.ed-today')?.classList.add('sd-date');
    const latest = find(p,':scope > .ed-latest');
    const hub = find(p, '#spanishControl');
    const buttons = find(hub, ':scope > .control-buttons');
    if (!buttons) return;
    const first = find(buttons, '[data-control="invoice"]');
    if (first) {
      label(first, 'Cargar boleta');
      first.classList.add('sd-main-action');
    }
    const bank = find(p, '.quick-actions button[onclick="closeForm()"]') || find(buttons,'.sd-close');
    if (bank) {
      bank.classList.add('sd-close');
      label(bank,'Cierre de caja');
      transfer(buttons,[bank]);
    }
    label(find(buttons,'[data-control="payment"]'),'Pagar proveedor');
    label(find(buttons,'[data-control="fichajes"]'),'Resolver fichajes');
    const extra = find(hub,'.control-tools');
    if (extra) {
      extra.classList.add('sd-disclosure');
      label(find(extra,':scope > summary'),'Más operaciones');
      transfer(find(extra,'.control-buttons') || extra,[find(buttons,'[data-control="credit"]')]);
    }
    const itemEntry=find(p,'#itemTrackerEntry');
    const itemShortcut=find(p,'#itemTrackerOpenBtn');
    if (itemShortcut) {
      itemShortcut.classList.remove('primary');
      itemShortcut.classList.add('sd-items-shortcut');
      label(itemShortcut,'Ítems vendidos');
      transfer(buttons,[itemShortcut]);
      itemEntry?.classList.add('sd-launch-moved');
    }
    // Escoger por identificadores conocidos; mover los nodos conserva controles y sus eventos.
    const primaryInfo = all(p, ':scope > #spanishFinance,:scope > #recent,:scope > #salesMonths,:scope > #spanishMiDia,:scope > #spanishIntegrity,:scope > #spanishOpsMonitor,:scope > #costosEntry').filter(n => (n.id!=='recent'||n.textContent.trim())&&(n.id!=='salesMonths'||n.childElementCount));
    const more = all(p,':scope > #spanishRemitosControlEntry,:scope > #spanishWindowsManagerEntry,:scope > #spanishImportsEntry,:scope > #shiftAuditEntry,:scope > #comprasEntry,:scope > #invLaunch');
    if (extra && more.length) {
      let group = find(extra,':scope > .sd-tools');
      if (!group) {group=make('div','sd-tools');extra.append(group);}
      transfer(group, more.filter(usable));
    }
    for (const [entry,selector,text] of [
      [find(p,'#costosEntry'),'#costosOpenBtn','Consumo y precios'],
      [find(p,'#comprasEntry'),'#comprasOpenBtn','Pedidos a proveedores'],
      [find(p,'#invLaunch'),'#invOpenBtn','Inventario']
    ]) {
      if (usable(entry)) {const b = find(entry,selector) || find(entry,'button'); if (b) compactEntry(entry,b,text);}
    }
    const info = disclosure(p,'info-home','Información',primaryInfo);
    if (info && latest && latest.previousElementSibling !== hub) hub.after(latest);
    if (info && latest && info.previousElementSibling !== latest) latest.after(info);
  }
  function compactEntry(entry, btn, text) {
    if (entry.classList.contains('sd-tool-entry')) return;
    entry.classList.add('sd-tool-entry');
    label(btn,text);
    btn.classList.remove('primary');
    btn.classList.add('sd-tools-link');
    const siblings=Array.from(entry.children).flatMap(n=>n.contains(btn)?Array.from(n.children).filter(c=>c!==btn&&!c.contains(btn)):n===btn?[]:[n]);
    const old=btn.parentElement;
    entry.prepend(btn);
    disclosure(entry,'info-toolentry','Información',siblings);
    if (old!==entry && old.childElementCount===0) old.classList.add('sd-empty-wrapper');
  }
  function caja() {
    const p = find(app,'#p-caja');
    const t = top(p,'Caja');
    if (!p || !t) return;
    call(p,t,'Registrar cierre', () => { if (typeof closeForm === 'function') closeForm(); });
    const tools = [
      ['spanishImportsEntry','Importaciones'],['shiftAuditEntry','Cierres por turno'],
      ['spanishRemitosControlEntry','Conciliar remitos'],['spanishWindowsManagerEntry','Estado de las PC']
    ];
    const entries = tools.map(([id,text]) => {
      const entry = find(p, ':scope > #' + id);
      if (!usable(entry)) return null;
      const btn = find(entry,'button');
      if (btn) compactEntry(entry,btn,text);
      return entry;
    });
    if (entries.some(Boolean)) disclosure(p,'tools-caja','Más operaciones',entries);
    const dates = find(p, '#from')?.closest('.row');
    if (dates) {
      dates.classList.add('sd-filters');
      if (!find(dates, '#sdApplyCloseFilter')) {
        const apply=make('button','sd-apply-filter','Ver');apply.id='sdApplyCloseFilter';apply.type='button';
        apply.setAttribute('aria-label','Ver cierres del período');apply.onclick=()=>{if(typeof loadCloses==='function')loadCloses();};
        dates.append(apply);
        const status=make('p','sd-close-filter-status');status.id='sdCloseFilterStatus';status.setAttribute('role','status');status.hidden=true;
        dates.after(status);
      }
    }
    const box = find(p,'#closes');
    if (!box) return;
    const summary = find(box,':scope > div:has(> .card)');
    if (summary) {
      summary.classList.add('sd-kpis');
      all(summary, ':scope > .card').forEach((c,i) => {
        label(c.firstElementChild,['Total del período','A facturar','Diferencia'][i] || c.firstElementChild?.textContent);
        if (c.lastElementChild !== c.firstElementChild && c.lastElementChild?.matches('.small.muted')) {
          disclosure(c,'info-caja-kpi','Información',[c.lastElementChild]);
        }
      });
    }
    const last = all(box,':scope > .card').find(n => /^Último cierre/.test(find(n,'b')?.textContent?.trim() || ''));
    const table = find(box,':scope > table,:scope > .table');
    disclosure(box,'info-caja','Información del último cierre',[last],'before',table);
    for (const b of all(p,'button[onclick^="reconcile("]')) {
      const row = b.closest('tr');
      if (!row) continue;
      row.classList.add('sd-close-row');
      const net = row.cells[1], tip = find(net, ':scope > .small.muted');
      if (tip) disclosure(net,'info-cierre','Información',[tip]);
    }
  }
  function proveedores() {
    const p = find(app,'#p-proveedores');
    const t = top(p,'Proveedores');
    if (!p || !t) return;
    call(p,t,'Registrar pago', () => { if (typeof paymentForm === 'function') paymentForm(); });
    const root = find(p, '#suppliers');
    all(root,'.supplier-compact-item').forEach(row => {
      const id = find(row,'.supplier-compact-name > span');
      const old = find(row,'button[onclick^="supplierDetail("]');
      const name = find(row,'.supplier-compact-name > b');
      const balance = find(row,'.supplier-compact-bottom > strong');
      if (!old || !name || !balance || row.classList.contains('sd-supplier')) return;
      row.classList.add('sd-supplier');
      old.classList.add('sd-account');
      old.replaceChildren(name,balance,make('span','sd-chevron','›'));
      old.lastElementChild.setAttribute('aria-hidden','true');
      row.prepend(old);
      if (id) disclosure(row,'info-supplier','Información',[id]);
    });
  }
  function iva() {
    const p = find(app,'#p-iva');
    const t = top(p,'IVA');
    if (!p || !t) return;
    call(p,t,'Cargar factura', () => { if (typeof billingForm === 'function') billingForm(); });
    const months = find(p,'#billMonths');
    const about = all(months,':scope > p.small.muted,:scope > div.small.muted,:scope > button[onclick="billingLegacyForm()"]');
    about.forEach(n => {
      const text=n.textContent.trim();
      if (text.startsWith('Comprobantes individuales.')) label(n,'Caja descuenta el total facturado. La deuda toma solo el IVA discriminado.');
      if (text.startsWith('Los resúmenes mensuales anteriores')) label(n,'El histórico no vuelve a descontarse ni genera deuda.');
    });
    disclosure(months || p,'info-iva','Información',about,'before',find(months,':scope > table,:scope > .table'));
    find(p,'#billKpis')?.classList.add('sd-kpis');
  }
  function personal() {
    const p = find(app,'#p-sueldos');
    const t = top(p,'Liquidaciones');
    const root = find(p,'#payTable');
    if (!root || !t) return;
    const bar = all(root, ':scope > div').find(n => n.querySelector('button[onclick="personnelOpen(\'staff\')"]'));
    if (bar) {
      bar.classList.add('sd-personal');
      const tabs = [['salary','Sueldos'],['advances','Adelantos'],['sac','Aguinaldo'],['staff','Equipo']];
      for (const [key,title] of tabs) {
        const btn = find(bar,'button[onclick="personnelOpen(\'' + key + '\')"]');
        label(btn,title);
      }
    }
    const payroll = find(root, '.audit-payroll-v5');
    const actions = find(payroll,'.v5-head .v5-actions');
    if (actions) {
      const more = disclosure(actions,'info-payroll','Información',all(actions,':scope > #v5History,:scope > .sa-v5-attendance'));
      if (more?.classList.contains('sd-disclosure')) more.classList.add('sd-payroll-info');
    }
    for (const r of all(payroll,'.v5-row')) {
      r.classList.add('sd-payrow');
      const extras = find(r,'.sa-v5-row-metric:nth-child(3)');
      if (extras?.querySelector('b')?.textContent && find(r,'.sa-v5-overtime')) r.classList.add('sd-has-extras');
    }
  }
  function itemInformation() {
    const daily=find(app,'#itemTrackerRoot');
    const monthly=find(app,'#monthlyItemsContent');
    for (const [host,list,monthlyMode] of [[daily,'#itemTrackerLines',false],[monthly,'#monthlyItemsRows',true]]) {
      if (!host || !find(host,list)) continue;
      const metadata=monthlyMode?[
        ...all(host,':scope > .calc > .small.muted').filter(n=>/pedidos cobrados|días definitivos/.test(n.textContent)),
        ...all(host,':scope > p.itemtrack-muted').filter(n=>/^Los combos/.test(n.textContent))
      ]:[
        ...all(host,':scope > .itemtrack-muted').filter(n=>/^(Jornada operativa|Última recepción:|Archivo definitivo:|Los combos)|renglones de producto distintos/.test(n.textContent)),
        ...all(host,':scope > div:has(> .itemtrack-stamp) > .itemtrack-muted').filter(n=>/Cierre final del POS|Acumulado de pedidos cobrados/.test(n.textContent))
      ];
      const info=disclosure(host,'info-items','Información',metadata,'before',find(host,list));
      if (!info) continue;
      const rows=find(host,list);
      rows.classList.add('sd-item-list');
      if (monthlyMode) for (const n of all(rows,'.itemtrack-row small')) {
        const provisional=(n.textContent.match(/ · ([0-9.,]+) provisional\(es\)$/)||[])[1];
        const dest=n.parentElement; if (provisional&&!find(dest,'.sd-provisional')) dest.append(make('span','sd-provisional',provisional+' prov.'));
      }
      const show=()=>rows.classList.toggle('sd-item-meta',info.open);
      if (!info.dataset.directBound) {info.dataset.directBound='1';info.addEventListener('toggle',show);}
      show();
    }
  }
  function other() {
    itemInformation();
    for (const p of all(app,'main > :is(#p-compras,#p-item-tracker,#p-costos,#p-inventario)')) {
      const head = find(p,'.compras-head,.itemtrack-top,.costos-head,.inv-area > .row,.section-title');
      if (p.id==='p-item-tracker') label(find(head,'h2'),'Ítems vendidos');
      const texts = all(p,'.compras-head .compras-note,.itemtrack-page > .itemtrack-muted,.costos-page > .costos-note');
      disclosure(head?.parentElement || p,'info-tools','Información',texts,'after',head);
    }
    const sheet = document.querySelector('#modal .sheet');
    const intro = find(sheet,'.manual-bill-head > .small.muted,.manual-bill-head > .muted');
    if (intro) disclosure(intro.parentElement,'info-bill','Información',[intro]);
    const queue = document.querySelector('#sa-quick-attendance');
    if (queue) {
      const reason = find(queue,'#sa-quick-reason');
      const note = find(queue,'label[for="sa-quick-reason"]');
      if (reason && note) disclosure(reason.parentElement,'note','Agregar nota',[note,reason]);
    }
  }
  let scheduled = false;
  function refresh() {
    scheduled = false;
    home(); caja(); proveedores(); iva(); personal(); other();
  }
  function later(){ if (!scheduled) {scheduled=true;requestAnimationFrame(refresh);} }
  const observer = new MutationObserver(later);
  observer.observe(app,{childList:true,subtree:true});
  const modal = document.querySelector('#modal');
  if (modal) observer.observe(modal,{childList:true,subtree:true});
  new MutationObserver(records=>{if(records.some(r=>[...r.addedNodes].some(n=>n.id==='sa-quick-attendance'))) {
    observer.observe(document.querySelector('#sa-quick-attendance'),{childList:true,subtree:true});later();
  }}).observe(document.body,{childList:true});
  document.documentElement.classList.add('vista-directa');
  refresh();
})();
