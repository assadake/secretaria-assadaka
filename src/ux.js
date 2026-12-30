/* ============================================================
   Refonte : navigation par sections et allègement des écrans.
   Ne contient aucune logique métier : les éléments sont déplacés
   ou repliés, leurs gestionnaires d'événements restent attachés.
   ============================================================ */
(()=>{
  const SECTIONS = {
    archive:  [['archive','الأرشيف'],['new','خطاب جديد']],
    supplierTracking: [['supplierTracking','المتابعة والتسليم'],['supplierDocs','الملفات والوثائق'],['articles','الأصناف']],
    trackers: [['trackers','جداول المتابعة'],['group','وثائق الشركات']],
    settings: [['settings','الإعدادات'],['companies','الشركات'],['employees','الموظفون']],
  };
  const view = document.getElementById('view');
  const subnav = document.getElementById('subnav');
  const opened = new Set();

  const el = (tag, className, html='') => {
    const node = document.createElement(tag);
    node.className = className; node.innerHTML = html;
    return node;
  };

  function navigation(){
    const section = Object.keys(SECTIONS).find(k=>SECTIONS[k].some(([r])=>r===currentRoute)) || currentRoute;
    document.querySelectorAll('.nav a').forEach(a=>{
      const on = a.dataset.route===section;
      a.classList.toggle('active', on);
      on ? a.setAttribute('aria-current','page') : a.removeAttribute('aria-current');
    });
    subnav.innerHTML = (SECTIONS[section]||[]).map(([r,label])=>
      `<button type="button" data-go="${r}" ${r===currentRoute?'aria-current="page"':''}>${label}</button>`).join('');
  }

  function composer(){
    const form = view.querySelector('#letterForm');
    const panel = form?.closest('.panel');
    if(!panel || panel.querySelector('.compose-bar')) return;

    /* 1. Options rarement utilisées */
    const extras = ['[name="_recipientHonorific"]','[name="_archiveSupplier"]','.letter-auth-option']
      .map(s=>form.querySelector(s)?.closest('.field')).filter(Boolean);
    if(extras.length){
      const adv = el('details','adv field span2','<summary>خيارات إضافية</summary>');
      adv.open = opened.has('adv');
      adv.ontoggle = ()=> adv.open ? opened.add('adv') : opened.delete('adv');
      adv.append(...extras);
      form.append(adv);
    }

    /* 2. Deux actions visibles, le reste dans « المزيد » */
    const bar = el('div','compose-bar');
    const more = el('details','menu','<summary class="btn">المزيد ▾</summary><div class="menu-pop"></div>');
    const pop = more.querySelector('.menu-pop');
    const main = ['archive','pdf'].map(a=>panel.querySelector(`.actions [data-act="${a}"]`)).filter(Boolean);
    const rest = [...panel.querySelectorAll('.actions button, .template-content-launch')].filter(b=>!main.includes(b));
    rest.forEach(b=>{ b.className = 'menu-item' + (b.dataset.act==='cancel-edit'?' danger':''); pop.append(b); });
    const fileInput = panel.querySelector('#letterDocumentInput');
    if(fileInput) panel.append(fileInput);
    bar.append(...main, more);
    panel.querySelectorAll('.actions').forEach(a=>a.remove());
    panel.querySelector('#refHint')?.before(bar);
  }

  function settings(){
    const cards = [...view.querySelectorAll('.card')].filter(c=>!c.parentElement.closest('.card'));
    cards.forEach(card=>{
      const head = card.firstElementChild;
      if(!head || card.classList.contains('fold')) return;
      const key = head.textContent.trim();
      card.classList.add('fold');
      card.classList.toggle('open', opened.has(key));
      head.tabIndex = 0;
      head.setAttribute('role','button');
      const toggle = e=>{
        if(e.target!==head && e.target.closest('button,a,input,select')) return;
        card.classList.toggle('open') ? opened.add(key) : opened.delete(key);
      };
      head.addEventListener('click', toggle);
      head.addEventListener('keydown', e=>{ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); toggle(e); } });
      card.parentElement.classList.add('fold-stack');
    });
  }

  function articles(){
    const table = view.querySelector('table.tbl');
    if(!table || table.classList.contains('tbl-articles')) return;
    table.classList.add('tbl-articles');
    const button = el('button','btn btn-sm cols-toggle');
    const apply = ()=>{
      const all = opened.has('cols');
      table.classList.toggle('all-cols', all);
      button.textContent = all ? 'عرض مبسّط' : 'عرض كل الأعمدة';
    };
    button.type = 'button';
    button.onclick = ()=>{ opened.has('cols') ? opened.delete('cols') : opened.add('cols'); apply(); };
    (table.closest('.table-wrap')||table).before(button);
    apply();
  }

  /* Regroupe des boutons secondaires dans un menu ; leurs événements les suivent. */
  function collapse(selector, label){
    const buttons = [...view.querySelectorAll(selector)].filter(b=>!b.closest('.menu'));
    if(!buttons.length) return;
    const menu = el('details','menu toolbar-more',`<summary class="btn">${label} ▾</summary><div class="menu-pop"></div>`);
    buttons[0].before(menu);
    buttons.forEach(b=>{ b.className='menu-item'; menu.lastElementChild.append(b); });
  }

  function enhance(){
    view.className = 'content route-' + currentRoute;
    navigation();
    if(currentRoute==='trackers') collapse('[data-trk-print],[data-trk-xls],[data-trk-csv],[data-trk-config]','طباعة وتصدير');
    if(currentRoute==='group') collapse('.exemplar-sheet [data-new]','إنشاء محضر أو تعميم');
    if(currentRoute==='new') composer();
    if(currentRoute==='settings') settings();
    if(currentRoute==='articles') articles();
  }
  new MutationObserver(enhance).observe(view, {childList:true});

  /* Un seul menu ouvert à la fois ; il se referme au clic extérieur, après une action ou avec Échap. */
  const closeMenus = except => document.querySelectorAll('details.menu[open]').forEach(d=>{ if(d!==except) d.open=false; });
  document.addEventListener('click', e=>{
    const menu = e.target.closest('details.menu');
    closeMenus(menu && !e.target.closest('.menu-item') ? menu : null);
  }, true);
  document.addEventListener('keydown', e=>{
    if(e.key==='Escape') closeMenus();
    if(e.key==='Enter' && e.target.matches('.nav a')) e.target.click();
  });
})();
