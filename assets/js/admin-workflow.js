(()=>{'use strict';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>Number(n||0).toLocaleString('pl-PL',{style:'currency',currency:'PLN'});
const dt=s=>{if(!s)return '—';const d=new Date(s);return Number.isNaN(d.getTime())?'—':d.toLocaleString('pl-PL');};
let selectedId=null,filter='all',expandedPaymentId=null;
function init(){
 const nav=document.querySelector('.nav'),dashboard=$('dashboard');if(!nav||!dashboard)return;
 const b=document.createElement('button');b.dataset.tab='workflow';b.textContent='Centrum obsługi';b.classList.add('active');nav.prepend(b);
 const pane=document.createElement('section');pane.id='pane-workflow';pane.className='pane card active';
 pane.innerHTML='<div class="wf-head"><div><div class="wf-eyebrow">DIAGRENT / WORKSPACE</div><h2>Centrum obsługi wynajmu</h2></div><button class="btn secondary" id="wf-refresh">Odśwież dane</button></div><div class="wf-stats" id="wf-stats"></div><div class="wf-toolbar"><div class="wf-filters" id="wf-filters"><button data-filter="all" class="selected">Aktywne</button><button data-filter="pending">Do decyzji</button><button data-filter="confirmed">W realizacji</button><button data-filter="completed">Zakończone</button></div><input id="wf-search" type="search" placeholder="Szukaj klienta, sprzętu, telefonu…"></div><div class="wf-layout"><div class="wf-list" id="wf-list"></div><aside class="wf-detail" id="wf-detail"><div class="wf-empty"><div class="wf-empty-icon">↗</div><h3>Wybierz wynajem</h3><p>Po lewej stronie zobaczysz zgłoszenia wymagające obsługi.</p></div></aside></div>';
 nav.after(pane);
 const style=document.createElement('style');style.textContent=`
 #dashboard .nav button[data-tab="workflow"]{background:#292929!important;color:#fff!important;border-color:#292929!important}
 #dashboard .nav button[data-tab="workflow"].active{background:#e8792d!important;border-color:#e8792d!important}
 #pane-workflow{padding:26px!important}.wf-head,.wf-toolbar,.wf-layout{display:flex;gap:18px}.wf-head{justify-content:space-between;align-items:flex-start}.wf-eyebrow{font-size:11px;letter-spacing:1.6px;font-weight:900;color:#e8792d}.wf-head h2{margin:2px 0;font-size:27px}.wf-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:22px 0}.wf-stat{padding:14px 16px;border:1px solid #e8e1d8;border-radius:12px;background:#fff}.wf-stat span{display:block;color:#716b64;font-size:12px}.wf-stat b{display:block;font:800 25px Manrope,Arial;color:#292929;margin-top:3px}.wf-toolbar{align-items:center;justify-content:space-between;margin:16px 0;flex-wrap:wrap}.wf-filters{display:flex;gap:6px;flex-wrap:wrap}.wf-filters button{border:1px solid #e5ddd3;background:#fff;border-radius:8px;padding:8px 11px;font-weight:700;cursor:pointer;color:#4a433d}.wf-filters button.selected{background:#292929;color:white;border-color:#292929}.wf-step.done .wf-step-actions .btn{background:#eaf6ed!important;border:1px solid #b9ddc1!important;color:#24683a!important}.wf-toolbar input{padding:10px 12px;border:1px solid #ded7cf;border-radius:8px;min-width:240px;font:inherit}.wf-layout{align-items:flex-start}.wf-list{width:39%;min-width:300px;display:grid;gap:9px}.wf-rental{background:#fff;border:1px solid #e8e1d8;border-radius:12px;padding:14px;cursor:pointer;transition:.15s}.wf-rental:hover,.wf-rental.selected{border-color:#e8792d;box-shadow:0 4px 15px #e8792d18}.wf-rental-top{display:flex;justify-content:space-between;gap:8px}.wf-rental strong{font-size:15px}.wf-rental p{margin:5px 0;color:#6d6a66;font-size:12px}.wf-status{font-size:11px;font-weight:800;border-radius:20px;padding:4px 8px;background:#f2eee8;white-space:nowrap}.wf-status.pending{background:#fff3d6;color:#805b00}.wf-status.confirmed{background:#e8f2ff;color:#24528b}.wf-status.completed{background:#e9f6ec;color:#27633b}.wf-status.rejected{background:#fcebea;color:#9a3932}.wf-detail{flex:1;min-width:0;background:#fff;border:1px solid #e8e1d8;border-radius:14px;padding:20px;position:sticky;top:14px}.wf-empty{text-align:center;padding:44px 15px;color:#777}.wf-empty-icon{font-size:30px;color:#e8792d}.wf-summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:15px 0}.wf-info{background:#f8f5f0;padding:11px;border-radius:9px;min-width:0}.wf-info small{display:block;color:#716b64;font-size:11px}.wf-info b{display:block;overflow-wrap:anywhere;font-size:14px}.wf-steps{display:grid;gap:9px;margin:18px 0}.wf-payment{background:#fbf8f3;border:1px solid #e8e1d8;border-radius:12px;padding:14px;margin:14px 0}.wf-payment .field{margin:0}.wf-payment select,.wf-payment input{display:block;width:100%;box-sizing:border-box;padding:9px;border:1px solid #ddd;border-radius:7px;background:#fff}.wf-payment small{display:block;color:#716b64;margin-top:6px}.wf-step{display:flex;gap:12px;padding:16px;border:1px solid #e9e3db;border-radius:12px;align-items:flex-start;background:#fff}.wf-step:not(.done){border-left:4px solid #e8792d}.wf-step.done{border-left:4px solid #4d9b63}.wf-step-actions .btn{min-height:38px}.wf-step.done{background:#f1f8f1;border-color:#d6e8d8}.wf-step .num{width:25px;height:25px;flex:0 0 25px;border-radius:50%;display:grid;place-items:center;background:#f1eee9;font-weight:900}.wf-step.done .num{background:#d7ead9;color:#27633b}.wf-step b{display:block;font-size:13px}.wf-step small{display:block;color:#716b64;margin-top:2px}.wf-step .btn{margin-top:8px}.wf-availability{display:grid;gap:4px;margin-top:10px;padding:10px 12px;border-radius:9px;background:#f8f5f0;font-size:13px}.wf-avail-good{color:#27633b}.wf-avail-bad{color:#a32222}.wf-avail-warn{color:#805b00}.wf-step-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:8px}.wf-done-label{display:inline-block;color:#27633b;font-size:12px;font-weight:800;margin-top:10px}.wf-muted{display:inline-block;color:#777;font-size:12px;margin-top:10px}.wf-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:15px}.wf-warning{padding:11px;background:#fff6e9;border:1px solid #f1d8b8;border-radius:9px;font-size:12px;margin:12px 0}.wf-empty-list{padding:25px;text-align:center;color:#777;background:#fff;border:1px dashed #ddd;border-radius:10px}
 @media(max-width:850px){#pane-workflow{padding:16px!important}.wf-layout{display:block}.wf-list{width:100%;min-width:0;grid-template-columns:1fr;margin-bottom:14px}.wf-detail{position:static}.wf-stats{grid-template-columns:repeat(2,1fr)}.wf-head{align-items:center}.wf-head h2{font-size:22px}}
 @media(max-width:520px){.wf-toolbar{display:block}.wf-filters{margin-bottom:10px}.wf-toolbar input{width:100%;box-sizing:border-box;min-width:0}.wf-summary{grid-template-columns:1fr 1fr}.wf-head{align-items:flex-start;flex-direction:column}.wf-head .btn{width:100%}}
 /* Mobile: keep navigation and support workspace immediately in view. */
 @media(max-width:680px){
  #dashboard .nav{order:1!important;position:static!important;margin:4px 0 8px!important;padding:8px!important;gap:5px!important}
  #dashboard #pane-workflow{order:2!important;margin:0!important;padding:12px!important}
  #dashboard .stats{order:0!important;margin:0 0 8px!important}
  #dashboard .pane:not(#pane-workflow){order:3!important}
  #pane-workflow .wf-stats{gap:6px;margin:10px 0}
  #pane-workflow .wf-stat{padding:8px 10px}
  #pane-workflow .wf-stat span{font-size:11px}
  #pane-workflow .wf-stat b{font-size:20px}
  #pane-workflow .wf-toolbar{margin:10px 0;display:block}
  #pane-workflow .wf-filters{display:flex;flex-wrap:nowrap;overflow-x:auto;padding-bottom:5px;margin-bottom:8px;scrollbar-width:thin}
  #pane-workflow .wf-filters button{flex:0 0 auto;padding:7px 9px;font-size:12px}
  #pane-workflow .wf-list{max-height:230px;overflow-y:auto;overscroll-behavior:contain;gap:6px;margin-bottom:9px}
  #pane-workflow .wf-rental{padding:10px}
  #pane-workflow .wf-rental strong{font-size:13px}
  #pane-workflow .wf-rental p{margin:3px 0;font-size:11px}
  #pane-workflow .wf-detail{padding:12px}
  #pane-workflow .wf-summary{gap:6px;margin:9px 0}
  #pane-workflow .wf-info{padding:8px}
  #pane-workflow .wf-info b{font-size:12px}
  #pane-workflow .wf-step{padding:10px;gap:8px}
  #pane-workflow .wf-step small{font-size:11px;line-height:1.4}
  #pane-workflow .wf-step-actions{gap:5px}
  #pane-workflow .wf-step-actions .btn{font-size:12px;padding:8px 10px}
  #pane-workflow .wf-payment{padding:10px;margin:9px 0}
 }

 `;document.head.append(style);
 nav.querySelectorAll('button').forEach(btn=>btn.addEventListener('click',()=>{if(btn.dataset.tab==='workflow')show();}));
 b.addEventListener('click',show);
 $('wf-refresh').addEventListener('click',async()=>{const btn=$('wf-refresh');btn.disabled=true;btn.textContent='Odświeżanie…';try{await $('refresh-rentals')?.click();}finally{setTimeout(()=>{render();btn.disabled=false;btn.textContent='Odśwież dane';},500);}});
 $('wf-filters').addEventListener('click',e=>{const x=e.target.closest('[data-filter]');if(!x)return;filter=x.dataset.filter;$('wf-filters').querySelectorAll('button').forEach(z=>z.classList.toggle('selected',z===x));render();});
 $('wf-search').addEventListener('input',render);
 $('wf-list').addEventListener('click',e=>{const card=e.target.closest('[data-id]');if(card){selectedId=card.dataset.id;render();}});
 $('wf-detail').addEventListener('click',action);
 window.addEventListener('diagrent:rentals-updated',()=>{render();});
 window.addEventListener('diagrent:payment-recorded',e=>{const d=e.detail||{},item=rows().find(r=>String(r.id)===String(d.id));if(item){Object.assign(item,{payment_method:d.payment_method,payment_amount:d.payment_amount,payment_date:d.payment_date,customer_type:d.customer_type,payment_recorded_at:item.payment_recorded_at||new Date().toISOString()});}render();});
 window.addEventListener('diagrent:rental-status-updated',e=>{if(e.detail?.status==='completed'){filter='completed';selectedId=String(e.detail.id);$('wf-filters').querySelectorAll('button').forEach(z=>z.classList.toggle('selected',z.dataset.filter==='completed'));render();}});
 document.querySelectorAll('.nav button').forEach(btn=>btn.addEventListener('click',()=>{if(btn!==b){b.classList.remove('active');pane.classList.remove('active');}}));
 setTimeout(()=>{show();render();let attempts=0;const waitForRentals=setInterval(()=>{attempts++;if(Array.isArray(window.__diagrentRentalCache)){render();if(window.__diagrentRentalCache.length||attempts>30)clearInterval(waitForRentals);}if(attempts>60)clearInterval(waitForRentals);},250);});
}
function show(){document.querySelectorAll('.nav button').forEach(x=>x.classList.toggle('active',x.dataset.tab==='workflow'));document.querySelectorAll('.pane').forEach(x=>x.classList.toggle('active',x.id==='pane-workflow'));render();}
function rows(){return window.__diagrentRentalCache||[];}
function statusLabel(s){return ({pending:'Do decyzji',confirmed:'W realizacji',completed:'Zakończone',rejected:'Odrzucone'})[s]||s;}
function render(){
 const all=rows(),count=s=>all.filter(x=>x.status===s).length;
 if(!Array.isArray(window.__diagrentRentalCache)){$('wf-list').innerHTML='<div class="wf-empty-list">Pobieranie zgłoszeń wynajmu…</div>';return;}
 $('wf-stats').innerHTML=[['Do decyzji',count('pending')],['W realizacji',count('confirmed')],['Oczekuje na zwrot',all.filter(x=>x.status==='confirmed').length],['Zakończone',count('completed')]].map(x=>'<div class="wf-stat"><span>'+x[0]+'</span><b>'+x[1]+'</b></div>').join('');
 const q=($('wf-search')?.value||'').toLowerCase();
 const filtered=all.filter(x=>(filter==='all'?['pending','confirmed'].includes(x.status):x.status===filter)&&[x.first_name,x.last_name,x.email,x.phone,x.product_name].join(' ').toLowerCase().includes(q)).sort((a,b)=>new Date(b.created_at||0)-new Date(a.created_at||0));
 if(!filtered.some(x=>String(x.id)===selectedId))selectedId=filtered[0]?.id||null;
 $('wf-list').innerHTML=filtered.length?filtered.map(x=>'<article class="wf-rental '+(String(x.id)===String(selectedId)?'selected':'')+'" data-id="'+esc(x.id)+'"><div class="wf-rental-top"><strong>'+esc([x.first_name,x.last_name].filter(Boolean).join(' '))+'</strong><span class="wf-status '+esc(x.status)+'">'+esc(statusLabel(x.status))+'</span></div><p>'+esc(x.product_name||'Sprzęt')+' · '+esc(dt(x.start_at))+'</p><p>'+esc(x.phone||'')+' · '+esc(money(x.total_price))+'</p></article>').join(''):'<div class="wf-empty-list">Brak wynajmów w tej kategorii.</div>';
 const x=all.find(r=>String(r.id)===String(selectedId));if(x)detail(x);else $('wf-detail').innerHTML='<div class="wf-empty"><h3>Brak zgłoszeń</h3><p>Nowe zapytania pojawią się tutaj automatycznie.</p></div>';
}

function dateKey(value){const d=new Date(value);return Number.isNaN(d.getTime())?'':d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function availabilityData(x){
 const s=dateKey(x.start_at),e=dateKey(x.end_at),active=window.__diagrentActiveRentals||[],blocks=window.__diagrentAvailabilityBlocks||[];
 const overlaps=(a,b)=>dateKey(a)<=e&&dateKey(b)>=s;
 const booked=active.filter(r=>r.id!==x.id&&r.product_id===x.product_id&&r.status==='confirmed'&&overlaps(r.start_at,r.end_at));
 const pendingOther=active.filter(r=>r.id!==x.id&&r.product_id===x.product_id&&r.status==='pending'&&overlaps(r.start_at,r.end_at));
 const blocked=blocks.filter(b=>(!b.product_id||b.product_id===x.product_id)&&overlaps(b.starts_at,b.ends_at));
 const next=active.filter(r=>r.id!==x.id&&r.product_id===x.product_id&&['pending','confirmed'].includes(r.status)&&dateKey(r.start_at)>e).sort((a,b)=>new Date(a.start_at)-new Date(b.start_at))[0];
 const nextBlock=blocks.filter(b=>(!b.product_id||b.product_id===x.product_id)&&dateKey(b.starts_at)>e).sort((a,b)=>new Date(a.starts_at)-new Date(b.starts_at))[0];
 const nextDate=next&&nextBlock?(new Date(next.start_at)<new Date(nextBlock.starts_at)?next.start_at:nextBlock.starts_at):(next?.start_at||nextBlock?.starts_at);
 return {booked,pendingOther,blocked,next,nextDate,conflict:booked.length>0||blocked.length>0};
}
function availabilityBlocked(x){return availabilityData(x).conflict;}
function availabilityHtml(x){
 const d=availabilityData(x),fmt=v=>{const z=new Date(v);return Number.isNaN(z.getTime())?'—':z.toLocaleDateString('pl-PL');},rows=[];
 rows.push(d.conflict?'<b class="wf-avail-bad">Zajęty w wybranym terminie</b>':'<b class="wf-avail-good">Wolny w wybranym terminie</b>');
 if(d.booked.length)rows.push('<span>Potwierdzony wynajem: '+d.booked.map(r=>fmt(r.start_at)+' – '+fmt(r.end_at)).join(', ')+'</span>');
 if(d.blocked.length)rows.push('<span>Blokada kalendarza'+(d.blocked[0].reason?': '+esc(d.blocked[0].reason):'')+'</span>');
 if(d.pendingOther.length)rows.push('<span class="wf-avail-warn">Inne oczekujące zgłoszenie w tym terminie — wymaga weryfikacji.</span>');
 if(d.nextDate)rows.push('<span>Najbliższy kolejny termin: <b>'+fmt(d.nextDate)+'</b>'+(d.next?.status==='pending'?' (oczekujące zgłoszenie)':'')+'</span>');
 else rows.push('<span>Brak kolejnego zaplanowanego wynajmu.</span>');
 return rows.join('<br>');
}

function detail(x){
 const confirmed=x.status==='confirmed',completed=x.status==='completed',pending=x.status==='pending';
 const contract=!!x.has_contract_pdf,protocol=!!x.has_protocol_pdf,payment=!!x.payment_recorded_at||(!!x.payment_method&&!!x.payment_date&&x.payment_amount!==null&&x.payment_amount!==undefined);
 const steps=[
 {done:!pending&&x.status!=='rejected',title:'1. Weryfikacja zgłoszenia i dostępności',desc:'Sprawdź termin, sprzęt, konflikt w kalendarzu oraz dane kontaktowe.'},
 {done:!pending&&x.status!=='rejected',title:'2. Potwierdzenie wynajmu',desc:'Po potwierdzeniu klient otrzyma wiadomość e-mail.'},
 {done:!!contract,title:'3. Umowa najmu',desc:'Wygeneruj dokument z danymi klienta i warunkami wynajmu.'},
 {done:completed,title:'4. Wydanie sprzętu',desc:'Przy wydaniu uzupełnij protokół, stan faktyczny i podpisy.'},
 {done:payment,title:'5. Rozliczenie płatności',desc:'Zapisz otrzymaną kwotę i formę płatności.'},
 {done:completed,title:'6. Przyjęcie zwrotu',desc:'Sprawdź sprzęt, wyposażenie, stan i rozlicz kaucję. Dopiero potem oznacz wynajem jako zakończony.'}
 ];
 $('wf-detail').innerHTML='<div class="wf-rental-top"><div><div class="wf-eyebrow">KARTA WYNAJMU</div><h3 style="margin:3px 0">'+esc([x.first_name,x.last_name].filter(Boolean).join(' '))+'</h3><span class="muted" style="font-size:12px">'+esc(x.email||'')+' · '+esc(x.phone||'')+'</span></div><span class="wf-status '+esc(x.status)+'">'+esc(statusLabel(x.status))+'</span></div><div class="wf-summary"><div class="wf-info"><small>Wynajmowany sprzęt</small><b>'+esc(x.product_name)+'</b></div><div class="wf-info"><small>Termin</small><b>'+esc(dt(x.start_at))+' – '+esc(dt(x.end_at))+'</b></div><div class="wf-info"><small>Czynsz</small><b>'+money(x.total_price)+'</b></div><div class="wf-info"><small>Kaucja</small><b>'+money(x.deposit)+'</b></div></div>'+(x.notes?'<div class="wf-warning"><b>Uwagi klienta:</b> '+esc(x.notes)+'</div>':'')+'<div class="wf-process-head"><h3>Przebieg wynajmu</h3></div><div class="wf-steps">'+
'<div class="wf-step '+(!pending?'done':'')+'"><div class="num">'+(!pending?'✓':'1')+'</div><div><b>1. Weryfikacja zgłoszenia i dostępności</b><small>Sprawdź, czy sprzęt jest wolny w całym wskazanym okresie oraz kiedy przypada najbliższy kolejny wynajem.</small><div class="wf-availability">'+availabilityHtml(x)+'</div><div class="wf-step-actions">'+(pending?'<button class="btn" data-action="confirm" data-id="'+esc(x.id)+'" '+(availabilityBlocked(x)?'disabled title="Nie można zatwierdzić terminu z konfliktem"':'')+'>Zatwierdź wynajem</button><button class="btn secondary" data-action="reject" data-id="'+esc(x.id)+'">Odrzuć zgłoszenie</button>':'<span class="wf-done-label">Zgłoszenie zatwierdzone</span>')+(confirmed?'<button class="btn secondary" data-action="change-date" data-id="'+esc(x.id)+'">Zmień termin</button>':'')+'</div></div></div>'+
'<div class="wf-step '+(contract?'done':'')+'"><div class="num">'+(contract?'✓':'2')+'</div><div><b>2. Umowa najmu</b><small>'+(contract?'✓ Załącznik PDF: zapisany w archiwum DIAGRENT. Kolejne otwarcia korzystają z tego pliku.':'Załącznik PDF: jeszcze nie zapisano. Zostanie wygenerowany i dodany do archiwum przy pierwszym otwarciu.')+'</small><div class="wf-step-actions">'+(confirmed||completed?'<button class="btn" data-action="contract" data-id="'+esc(x.id)+'">'+(contract?'Wydrukuj / otwórz umowę PDF':'Wygeneruj / otwórz umowę PDF')+'</button>':'<span class="wf-muted">Dostępne po potwierdzeniu wynajmu</span>')+'</div></div></div>'+
'<div class="wf-step '+(protocol?'done':'')+'"><div class="num">'+(protocol?'✓':'3')+'</div><div><b>3. Wydanie sprzętu</b><small>'+(protocol?'✓ Załącznik PDF: zapisany w archiwum DIAGRENT. Kolejne otwarcia korzystają z tego pliku.':'Załącznik PDF: jeszcze nie zapisano. Zostanie wygenerowany i dodany do archiwum przy pierwszym otwarciu.')+'</small><div class="wf-step-actions">'+(confirmed||completed?'<button class="btn secondary" data-action="protocol" data-id="'+esc(x.id)+'">'+(protocol?'Wydrukuj / otwórz protokół PDF':'Wygeneruj / otwórz protokół PDF')+'</button>':'<span class="wf-muted">Dostępne po potwierdzeniu wynajmu</span>')+'</div></div></div>'+
'<div class="wf-step '+(payment?'done':'')+'"><div class="num">'+(payment?'✓':'4')+'</div><div><b>4. Rozliczenie płatności</b><small>Zapisz kwotę, formę i datę otrzymania płatności.</small><div class="wf-step-actions">'+(confirmed||completed?'<button class="btn secondary" data-action="focus-payment" data-id="'+esc(x.id)+'">'+(expandedPaymentId===String(x.id)?'Ukryj rozliczenie':'Przejdź do rozliczenia')+'</button>':'<span class="wf-muted">Dostępne po potwierdzeniu wynajmu</span>')+'</div></div></div>'+
'<div class="wf-step '+(completed?'done':'')+'"><div class="num">'+(completed?'✓':'5')+'</div><div><b>5. Przyjęcie i rozliczenie zwrotu</b><small>Uzupełnij część dotyczącą zwrotu w protokole wydrukowanym przy wydaniu, sprawdź stan i kompletność sprzętu oraz rozlicz kaucję.</small><div class="wf-step-actions">'+(confirmed?'<button class="btn" data-action="complete" data-id="'+esc(x.id)+'">Potwierdź przyjęcie i zakończ</button>':completed?'<span class="wf-done-label">Zwrot oznaczony jako zakończony</span>':'<span class="wf-muted">Dostępne po potwierdzeniu wynajmu</span>')+'</div></div></div>'+
'</div>'+((confirmed||completed)&&expandedPaymentId===String(x.id)?'<div class="wf-payment"><h3>Rozliczenie płatności</h3><div class="wf-summary"><label class="field"><small>Typ klienta</small><select id="wf-pay-customer"><option value="consumer" '+(x.customer_type!=='business'?'selected':'')+'>Osoba prywatna</option><option value="business" '+(x.customer_type==='business'?'selected':'')+'>Firma</option></select></label><label class="field"><small>Forma płatności</small><select id="wf-pay-method"><option '+(!x.payment_method||x.payment_method==='Gotówka'?'selected':'')+'>Gotówka</option><option '+(x.payment_method==='BLIK na rachunek'?'selected':'')+'>BLIK na rachunek</option><option '+(x.payment_method==='Przelew bankowy'?'selected':'')+'>Przelew bankowy</option><option '+(x.payment_method==='Karta / operator'?'selected':'')+'>Karta / operator</option><option '+(x.payment_method==='Inna'?'selected':'')+'>Inna</option></select></label><label class="field"><small>Otrzymano (zł)</small><input id="wf-pay-amount" type="number" min="0" step="0.01" value="'+Number(x.payment_recorded_at?(x.payment_amount??0):(x.total_price??0))+'"></label><label class="field"><small>Data płatności</small><input id="wf-pay-date" type="date" value="'+esc(x.payment_date||new Date().toISOString().slice(0,10))+'"></label></div><button class="btn" data-action="save-payment" data-id="'+esc(x.id)+'">'+(payment?'Zaktualizuj rozliczenie':'Zapisz rozliczenie')+'</button></div>':'');
}
function findButton(selector,id){return [...document.querySelectorAll(selector)].find(b=>b.dataset.rental===id||b.dataset.contract===id||b.dataset.protocol===id||b.dataset.archive===id||b.dataset.customerDetails===id||b.dataset.savePayment===id);}
async function action(e){
 const b=e.target.closest('[data-action]');if(!b)return;const id=b.dataset.id,x=rows().find(r=>String(r.id)===id);if(!x)return;
 const run=(selector)=>{const target=findButton(selector,id);if(!target){alert('Nie znaleziono akcji w panelu. Odśwież dane i spróbuj ponownie.');return false;}target.click();return true;};
 switch(b.dataset.action){
 case 'change-date':{const start=prompt('Nowa data i godzina odbioru (RRRR-MM-DDTHH:mm):',String(x.start_at||'').slice(0,16));if(!start)break;const end=prompt('Nowa data i godzina zwrotu (RRRR-MM-DDTHH:mm):',String(x.end_at||'').slice(0,16));if(!end)break;const startAt=new Date(start),endAt=new Date(end);if(!Number.isFinite(startAt.getTime())||!Number.isFinite(endAt.getTime())||endAt<=startAt){alert('Podaj prawidłowy zakres dat.');break;}const button=b;b.disabled=true;b.textContent='Zapisywanie…';try{const {data:{session}}=await window.diagrentSupabase.auth.getSession();const {data,error}=await window.diagrentSupabase.functions.invoke('change-rental-date',{body:{inquiry_id:id,start_at:startAt.toISOString(),end_at:endAt.toISOString()},headers:{Authorization:'Bearer '+session.access_token}});if(error)throw error;if(data?.error)throw new Error(data.error);const cached=rows().find(item=>String(item.id)===String(id));if(cached){cached.start_at=startAt.toISOString();cached.end_at=endAt.toISOString();}render();alert(data?.email_sent?'Termin zmieniony. Wysłano e-mail do klienta.':'Termin zmieniony, ale e-mail nie został wysłany.');}catch(err){alert('Nie udało się zmienić terminu: '+(err.message||err));b.disabled=false;b.textContent='Zmień termin';}break;}
 case 'confirm':if(availabilityBlocked(x)){alert('Nie można zatwierdzić wynajmu: sprzęt jest zajęty lub zablokowany w tym terminie.');break;}if(confirm('Zatwierdzić wynajem i wysłać klientowi wiadomość e-mail?'))run('[data-rental][data-status="confirmed"]');break;
 case 'reject':if(confirm('Odrzucić to zgłoszenie?'))run('[data-rental][data-status="rejected"]');break;
 case 'contract':run('[data-contract]');break;
 case 'protocol':run('[data-protocol]');break;
 case 'archive':run('[data-archive]');break;
 case 'customer':run('[data-customer-details]');break;
 case 'calendar':{const nav=document.querySelector('[data-tab="calendar"]');nav?.click();break;}
 case 'focus-payment':{expandedPaymentId=expandedPaymentId===String(id)?null:String(id);render();if(expandedPaymentId){setTimeout(()=>{const p=$('wf-pay-amount');p?.scrollIntoView({behavior:'smooth',block:'center'});p?.focus();},30);}break;}
 case 'complete':if(confirm('Potwierdzasz, że sprzęt został fizycznie przyjęty z powrotem i sprawdzono jego stan?'))run('[data-rental][data-status="completed"]');break;
 case 'save-payment':{expandedPaymentId=null;const cell=document.querySelector('[data-save-payment="'+id+'"]')?.closest('td');if(!cell){alert('Nie znaleziono formularza rozliczenia. Odśwież dane.');break;}cell.querySelector('[data-pay-customer="'+id+'"]').value=$('wf-pay-customer').value;cell.querySelector('[data-pay-method="'+id+'"]').value=$('wf-pay-method').value;cell.querySelector('[data-pay-amount="'+id+'"]').value=$('wf-pay-amount').value;cell.querySelector('[data-pay-date="'+id+'"]').value=$('wf-pay-date').value;cell.querySelector('[data-save-payment="'+id+'"]').click();setTimeout(render,900);break;}
 }
 setTimeout(render,800);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();