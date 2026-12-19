(()=>{'use strict';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>Number(n||0).toLocaleString('pl-PL',{style:'currency',currency:'PLN'});
const dt=s=>{if(!s)return '—';const d=new Date(s);return Number.isNaN(d.getTime())?'—':d.toLocaleString('pl-PL');};
let selectedId=null,filter='all';
function init(){
 const nav=document.querySelector('.nav'),dashboard=$('dashboard');if(!nav||!dashboard)return;
 const b=document.createElement('button');b.dataset.tab='workflow';b.textContent='Centrum obsługi';b.classList.add('active');nav.prepend(b);
 const pane=document.createElement('section');pane.id='pane-workflow';pane.className='pane card active';
 pane.innerHTML='<div class="wf-head"><div><div class="wf-eyebrow">DIAGRENT / WORKSPACE</div><h2>Centrum obsługi wynajmu</h2><p class="muted">Jedno miejsce do obsługi klienta — od zgłoszenia do przyjęcia sprzętu.</p></div><button class="btn secondary" id="wf-refresh">Odśwież dane</button></div><div class="wf-stats" id="wf-stats"></div><div class="wf-toolbar"><div class="wf-filters" id="wf-filters"><button data-filter="all" class="selected">Wszystkie</button><button data-filter="pending">Do decyzji</button><button data-filter="confirmed">W realizacji</button><button data-filter="completed">Zwrócone</button><button data-filter="rejected">Odrzucone</button></div><input id="wf-search" type="search" placeholder="Szukaj klienta, sprzętu, telefonu…"></div><div class="wf-layout"><div class="wf-list" id="wf-list"></div><aside class="wf-detail" id="wf-detail"><div class="wf-empty"><div class="wf-empty-icon">↗</div><h3>Wybierz wynajem</h3><p>Po lewej stronie zobaczysz zgłoszenia wymagające obsługi.</p></div></aside></div>';
 nav.after(pane);
 const style=document.createElement('style');style.textContent=`
 #dashboard .nav button[data-tab="workflow"]{background:#292929!important;color:#fff!important;border-color:#292929!important}
 #dashboard .nav button[data-tab="workflow"].active{background:#e8792d!important;border-color:#e8792d!important}
 #pane-workflow{padding:26px!important}.wf-head,.wf-toolbar,.wf-layout{display:flex;gap:18px}.wf-head{justify-content:space-between;align-items:flex-start}.wf-eyebrow{font-size:11px;letter-spacing:1.6px;font-weight:900;color:#e8792d}.wf-head h2{margin:2px 0;font-size:27px}.wf-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:22px 0}.wf-stat{padding:14px 16px;border:1px solid #e8e1d8;border-radius:12px;background:#fff}.wf-stat span{display:block;color:#716b64;font-size:12px}.wf-stat b{display:block;font:800 25px Manrope,Arial;color:#292929;margin-top:3px}.wf-toolbar{align-items:center;justify-content:space-between;margin:16px 0;flex-wrap:wrap}.wf-filters{display:flex;gap:6px;flex-wrap:wrap}.wf-filters button{border:1px solid #e5ddd3;background:#fff;border-radius:8px;padding:8px 11px;font-weight:700;cursor:pointer;color:#4a433d}.wf-filters button.selected{background:#292929;color:white;border-color:#292929}.wf-toolbar input{padding:10px 12px;border:1px solid #ded7cf;border-radius:8px;min-width:240px;font:inherit}.wf-layout{align-items:flex-start}.wf-list{width:39%;min-width:300px;display:grid;gap:9px}.wf-rental{background:#fff;border:1px solid #e8e1d8;border-radius:12px;padding:14px;cursor:pointer;transition:.15s}.wf-rental:hover,.wf-rental.selected{border-color:#e8792d;box-shadow:0 4px 15px #e8792d18}.wf-rental-top{display:flex;justify-content:space-between;gap:8px}.wf-rental strong{font-size:15px}.wf-rental p{margin:5px 0;color:#6d6a66;font-size:12px}.wf-status{font-size:11px;font-weight:800;border-radius:20px;padding:4px 8px;background:#f2eee8;white-space:nowrap}.wf-status.pending{background:#fff3d6;color:#805b00}.wf-status.confirmed{background:#e8f2ff;color:#24528b}.wf-status.completed{background:#e9f6ec;color:#27633b}.wf-status.rejected{background:#fcebea;color:#9a3932}.wf-detail{flex:1;min-width:0;background:#fff;border:1px solid #e8e1d8;border-radius:14px;padding:20px;position:sticky;top:14px}.wf-empty{text-align:center;padding:44px 15px;color:#777}.wf-empty-icon{font-size:30px;color:#e8792d}.wf-summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:15px 0}.wf-info{background:#f8f5f0;padding:11px;border-radius:9px;min-width:0}.wf-info small{display:block;color:#716b64;font-size:11px}.wf-info b{display:block;overflow-wrap:anywhere;font-size:14px}.wf-steps{display:grid;gap:9px;margin:18px 0}.wf-step{display:flex;gap:12px;padding:12px;border:1px solid #e9e3db;border-radius:10px;align-items:flex-start}.wf-step.done{background:#f1f8f1;border-color:#d6e8d8}.wf-step .num{width:25px;height:25px;flex:0 0 25px;border-radius:50%;display:grid;place-items:center;background:#f1eee9;font-weight:900}.wf-step.done .num{background:#d7ead9;color:#27633b}.wf-step b{display:block;font-size:13px}.wf-step small{display:block;color:#716b64;margin-top:2px}.wf-step .btn{margin-top:8px}.wf-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:15px}.wf-warning{padding:11px;background:#fff6e9;border:1px solid #f1d8b8;border-radius:9px;font-size:12px;margin:12px 0}.wf-empty-list{padding:25px;text-align:center;color:#777;background:#fff;border:1px dashed #ddd;border-radius:10px}
 @media(max-width:850px){#pane-workflow{padding:16px!important}.wf-layout{display:block}.wf-list{width:100%;min-width:0;grid-template-columns:1fr;margin-bottom:14px}.wf-detail{position:static}.wf-stats{grid-template-columns:repeat(2,1fr)}.wf-head{align-items:center}.wf-head h2{font-size:22px}}
 @media(max-width:520px){.wf-toolbar{display:block}.wf-filters{margin-bottom:10px}.wf-toolbar input{width:100%;box-sizing:border-box;min-width:0}.wf-summary{grid-template-columns:1fr 1fr}.wf-head{align-items:flex-start;flex-direction:column}.wf-head .btn{width:100%}}
 `;document.head.append(style);
 nav.querySelectorAll('button').forEach(btn=>btn.addEventListener('click',()=>{if(btn.dataset.tab==='workflow')show();}));
 b.addEventListener('click',show);
 $('wf-refresh').addEventListener('click',()=>{$('refresh-rentals')?.click();setTimeout(render,250);});
 $('wf-filters').addEventListener('click',e=>{const x=e.target.closest('[data-filter]');if(!x)return;filter=x.dataset.filter;$('wf-filters').querySelectorAll('button').forEach(z=>z.classList.toggle('selected',z===x));render();});
 $('wf-search').addEventListener('input',render);
 $('wf-list').addEventListener('click',e=>{const card=e.target.closest('[data-id]');if(card){selectedId=card.dataset.id;render();}});
 $('wf-detail').addEventListener('click',action);
 document.addEventListener('diagrent:rentals-updated',render);
 document.querySelectorAll('.nav button').forEach(btn=>btn.addEventListener('click',()=>{if(btn!==b){b.classList.remove('active');pane.classList.remove('active');}}));
 setTimeout(()=>{show();render();},0);
}
function show(){document.querySelectorAll('.nav button').forEach(x=>x.classList.toggle('active',x.dataset.tab==='workflow'));document.querySelectorAll('.pane').forEach(x=>x.classList.toggle('active',x.id==='pane-workflow'));render();}
function rows(){return window.__diagrentRentalCache||[];}
function statusLabel(s){return ({pending:'Do decyzji',confirmed:'W realizacji',completed:'Zwrócone',rejected:'Odrzucone'})[s]||s;}
function render(){
 const all=rows(),count=s=>all.filter(x=>x.status===s).length;
 $('wf-stats').innerHTML=[['Do decyzji',count('pending')],['W realizacji',count('confirmed')],['Oczekuje na zwrot',all.filter(x=>x.status==='confirmed').length],['Zakończone',count('completed')]].map(x=>'<div class="wf-stat"><span>'+x[0]+'</span><b>'+x[1]+'</b></div>').join('');
 const q=($('wf-search')?.value||'').toLowerCase();
 const filtered=all.filter(x=>(filter==='all'||x.status===filter)&&[x.first_name,x.last_name,x.email,x.phone,x.product_name].join(' ').toLowerCase().includes(q)).sort((a,b)=>new Date(b.created_at||0)-new Date(a.created_at||0));
 if(!filtered.some(x=>String(x.id)===selectedId))selectedId=filtered[0]?.id||null;
 $('wf-list').innerHTML=filtered.length?filtered.map(x=>'<article class="wf-rental '+(String(x.id)===String(selectedId)?'selected':'')+'" data-id="'+esc(x.id)+'"><div class="wf-rental-top"><strong>'+esc([x.first_name,x.last_name].filter(Boolean).join(' '))+'</strong><span class="wf-status '+esc(x.status)+'">'+esc(statusLabel(x.status))+'</span></div><p>'+esc(x.product_name||'Sprzęt')+' · '+esc(dt(x.start_at))+'</p><p>'+esc(x.phone||'')+' · '+esc(money(x.total_price))+'</p></article>').join(''):'<div class="wf-empty-list">Brak wynajmów w tej kategorii.</div>';
 const x=all.find(r=>String(r.id)===String(selectedId));if(x)detail(x);else $('wf-detail').innerHTML='<div class="wf-empty"><h3>Brak zgłoszeń</h3><p>Nowe zapytania pojawią się tutaj automatycznie.</p></div>';
}
function detail(x){
 const confirmed=x.status==='confirmed',completed=x.status==='completed',pending=x.status==='pending';
 const contract=x.contract_number||null,payment=!!x.payment_recorded_at;
 const steps=[
 {done:!pending&&x.status!=='rejected',title:'1. Weryfikacja zgłoszenia i dostępności',desc:'Sprawdź termin, sprzęt, konflikt w kalendarzu oraz dane kontaktowe.'},
 {done:!pending&&x.status!=='rejected',title:'2. Potwierdzenie wynajmu',desc:'Po potwierdzeniu klient otrzyma wiadomość e-mail.'},
 {done:!!contract,title:'3. Umowa najmu',desc:'Wygeneruj dokument z danymi klienta i warunkami wynajmu.'},
 {done:completed,title:'4. Wydanie sprzętu',desc:'Przy wydaniu uzupełnij protokół, stan faktyczny i podpisy.'},
 {done:payment,title:'5. Rozliczenie płatności',desc:'Zapisz otrzymaną kwotę i formę płatności — aktualizuje ewidencję sprzedaży.'},
 {done:completed,title:'6. Przyjęcie zwrotu',desc:'Sprawdź sprzęt, wyposażenie, stan i rozlicz kaucję. Dopiero potem oznacz wynajem jako zakończony.'}
 ];
 $('wf-detail').innerHTML='<div class="wf-rental-top"><div><div class="wf-eyebrow">KARTA WYNAJMU</div><h3 style="margin:3px 0">'+esc([x.first_name,x.last_name].filter(Boolean).join(' '))+'</h3><span class="muted" style="font-size:12px">'+esc(x.email||'')+' · '+esc(x.phone||'')+'</span></div><span class="wf-status '+esc(x.status)+'">'+esc(statusLabel(x.status))+'</span></div><div class="wf-summary"><div class="wf-info"><small>Wynajmowany sprzęt</small><b>'+esc(x.product_name)+'</b></div><div class="wf-info"><small>Termin</small><b>'+esc(dt(x.start_at))+' – '+esc(dt(x.end_at))+'</b></div><div class="wf-info"><small>Czynsz</small><b>'+money(x.total_price)+'</b></div><div class="wf-info"><small>Kaucja</small><b>'+money(x.deposit)+'</b></div></div>'+(x.notes?'<div class="wf-warning"><b>Uwagi klienta:</b> '+esc(x.notes)+'</div>':'')+'<h3>Przeprowadź obsługę krok po kroku</h3><div class="wf-steps">'+steps.map(s=>'<div class="wf-step '+(s.done?'done':'')+'"><div class="num">'+(s.done?'✓':'•')+'</div><div><b>'+s.title+'</b><small>'+s.desc+'</small></div></div>').join('')+'</div><div class="wf-actions">'+(pending?'<button class="btn" data-action="confirm" data-id="'+esc(x.id)+'">Potwierdź wynajem</button><button class="btn danger" data-action="reject" data-id="'+esc(x.id)+'">Odrzuć</button>':'')+(confirmed?'<button class="btn" data-action="contract" data-id="'+esc(x.id)+'">Umowa PDF</button><button class="btn secondary" data-action="protocol" data-id="'+esc(x.id)+'">Protokół wydania / zwrotu</button><button class="btn secondary" data-action="customer" data-id="'+esc(x.id)+'">Dane klienta</button><button class="btn secondary" data-action="payment" data-id="'+esc(x.id)+'">Rozliczenie płatności</button><button class="btn" data-action="complete" data-id="'+esc(x.id)+'">Oznacz jako zwrócony</button>':'')+(completed?'<button class="btn secondary" data-action="contract" data-id="'+esc(x.id)+'">Otwórz umowę</button><button class="btn secondary" data-action="protocol" data-id="'+esc(x.id)+'">Protokół zwrotu</button><button class="btn secondary" data-action="archive" data-id="'+esc(x.id)+'">Archiwum dokumentów</button><button class="btn secondary" data-action="customer" data-id="'+esc(x.id)+'">Dane klienta</button>':'')+'</div>'+(confirmed?'<div class="wf-warning">Nie oznaczaj wynajmu jako zwróconego przed fizycznym przyjęciem sprzętu i sprawdzeniem jego stanu. Samo wygenerowanie protokołu nie potwierdza odbioru.</div>':'');
}
function findButton(selector,id){return [...document.querySelectorAll(selector)].find(b=>b.dataset.rental===id||b.dataset.contract===id||b.dataset.protocol===id||b.dataset.archive===id||b.dataset.customerDetails===id||b.dataset.savePayment===id);}
function action(e){
 const b=e.target.closest('[data-action]');if(!b)return;const id=b.dataset.id,x=rows().find(r=>String(r.id)===id);if(!x)return;
 const run=(selector)=>{const target=findButton(selector,id);if(!target){alert('Nie znaleziono akcji w panelu. Odśwież dane i spróbuj ponownie.');return false;}target.click();return true;};
 switch(b.dataset.action){
 case 'confirm':if(confirm('Potwierdzić wynajem i wysłać klientowi e-mail?'))run('[data-rental][data-status="confirmed"]');break;
 case 'reject':if(confirm('Odrzucić to zgłoszenie?'))run('[data-rental][data-status="rejected"]');break;
 case 'contract':run('[data-contract]');break;
 case 'protocol':run('[data-protocol]');break;
 case 'archive':run('[data-archive]');break;
 case 'customer':run('[data-customer-details]');break;
 case 'complete':if(confirm('Potwierdzasz, że sprzęt został fizycznie przyjęty z powrotem i sprawdzono jego stan?'))run('[data-rental][data-status="completed"]');break;
 case 'payment':{const cell=document.querySelector('[data-save-payment="'+id+'"]')?.closest('td');if(cell){cell.scrollIntoView({behavior:'smooth',block:'center'});cell.style.outline='3px solid #e8792d';setTimeout(()=>cell.style.outline='',2500);}else alert('Rozliczenie jest dostępne po odświeżeniu listy wynajmów.');break;}
 }
 setTimeout(render,800);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();