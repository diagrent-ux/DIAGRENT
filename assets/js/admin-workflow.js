(()=>{'use strict';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>Number(n||0).toLocaleString('pl-PL',{style:'currency',currency:'PLN'});
const dt=s=>{if(!s)return '—';const d=new Date(s);return Number.isNaN(d.getTime())?'—':d.toLocaleString('pl-PL');};
let selectedId=null,filter='all',expandedPaymentId=null,mobileView='list',invoiceRentalId=null,changeDateRental=null,paymentFeedback={id:null,text:'',kind:'success'};
function init(){
 const nav=document.querySelector('.nav'),dashboard=$('dashboard');if(!nav||!dashboard)return;
 const b=document.createElement('button');b.dataset.tab='workflow';b.textContent='Centrum obsługi';b.classList.add('active');nav.prepend(b);
 const pane=document.createElement('section');pane.id='pane-workflow';pane.className='pane card active';
 pane.innerHTML='<div class="wf-head"><div><div class="wf-eyebrow">DIAGRENT / WORKSPACE</div><h2>Centrum obsługi wynajmu</h2></div><div class="wf-head-actions"><button class="btn" id="wf-add-manual">+ Dodaj zamówienie ręcznie</button><button class="btn secondary" id="wf-refresh">Odśwież dane</button></div></div><div class="wf-stats" id="wf-stats"></div><div class="wf-toolbar"><div class="wf-filters" id="wf-filters"><button data-filter="all" class="selected">Aktywne</button><button data-filter="pending">Do decyzji</button><button data-filter="confirmed">W realizacji</button><button data-filter="completed">Zakończone</button><button data-filter="cancelled">Anulowane</button><button data-filter="test">Testowe</button></div><input id="wf-search" type="search" placeholder="Szukaj klienta, sprzętu, telefonu…"></div><div class="wf-mobile-switch" id="wf-mobile-switch" role="tablist" aria-label="Widok zamówienia"><button type="button" role="tab" aria-selected="true" class="selected" data-mobile-view="list">Lista zamówień <span id="wf-mobile-count">0</span></button><button type="button" role="tab" aria-selected="false" data-mobile-view="detail">Karta najmu</button></div><div class="wf-layout" id="wf-layout" data-mobile-view="list"><div class="wf-list" id="wf-list"></div><aside class="wf-detail" id="wf-detail"><div class="wf-empty"><div class="wf-empty-icon">↗</div><h3>Wybierz wynajem</h3><p>Po lewej stronie zobaczysz zgłoszenia wymagające obsługi.</p></div></aside></div>';
 nav.after(pane);
  pane.insertAdjacentHTML('beforeend','<div class="wf-modal hidden" id="wf-invoice-modal" role="dialog" aria-modal="true" aria-labelledby="wf-invoice-title"><div class="wf-modal-backdrop" data-invoice-close></div><div class="wf-modal-card"><div class="wf-modal-head"><div><div class="wf-eyebrow">DIAGRENT / DOKUMENT SPRZEDAŻY</div><h3 id="wf-invoice-title">Wystaw fakturę</h3></div><button type="button" class="btn secondary" id="wf-invoice-close">Zamknij</button></div><p class="wf-warning">Faktura zostanie wystawiona tylko po kliknięciu przycisku. Nie zostanie wysłana e-mailem.</p><form id="wf-invoice-form"><div class="wf-manual-grid"><label class="field"><small>Nabywca — imię i nazwisko / firma *</small><input id="wf-invoice-buyer-name" maxlength="250" required></label><label class="field"><small>Adres nabywcy *</small><input id="wf-invoice-buyer-address" maxlength="500" required></label><label class="field"><small>NIP nabywcy</small><input id="wf-invoice-buyer-nip" maxlength="20" inputmode="numeric" placeholder="Opcjonalnie dla osoby prywatnej"></label></div><div id="wf-invoice-b2b" class="wf-warning" style="display:none"><label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="wf-invoice-b2b-confirm" style="width:auto;margin-top:3px"><span>Potwierdzam, że wystawienie faktury poza KSeF jest dopuszczalne w mojej sytuacji i spełniam warunki ustawowego wyjątku.</span></label></div><p class="muted" id="wf-invoice-status" role="status">Uzupełnij dane nabywcy.</p><div class="wf-modal-actions"><button type="button" class="btn secondary" id="wf-invoice-cancel">Anuluj</button><button type="submit" class="btn" id="wf-invoice-submit">Wystaw i otwórz fakturę</button></div></form></div></div>');

 pane.insertAdjacentHTML('beforeend','<div class="wf-modal hidden" id="wf-manual-modal" role="dialog" aria-modal="true" aria-labelledby="wf-manual-title"><div class="wf-modal-backdrop" data-modal-close></div><div class="wf-modal-card"><div class="wf-modal-head"><div><div class="wf-eyebrow">DIAGRENT / NOWE ZAMÓWIENIE</div><h3 id="wf-manual-title">Dodaj zamówienie ręcznie</h3></div><button type="button" class="btn secondary" id="wf-manual-close">Zamknij</button></div><p class="wf-warning">Zamówienie zostanie zapisane jako oczekujące. Nie wyślemy automatycznego e-maila — dalszą obsługę wykonasz ręcznie w tym samym procesie co pozostałe wynajmy.</p><form id="wf-manual-form"><div class="wf-manual-grid"><label class="field"><small>Produkt *</small><select id="wf-manual-product" name="product_id" required><option value="">Wczytywanie produktów…</option></select></label><label class="field"><small>Miejsce odbioru</small><select id="wf-manual-pickup" name="pickup_location_id"><option value="">Domyślna lokalizacja</option></select></label><label class="field"><small>Imię *</small><input name="first_name" maxlength="100" required></label><label class="field"><small>Nazwisko *</small><input name="last_name" maxlength="100" required></label><label class="field"><small>Telefon *</small><input name="phone" type="tel" maxlength="40" required></label><label class="field"><small>E-mail *</small><input name="email" type="email" maxlength="254" required></label><label class="field"><small>Ulica *</small><input name="street" maxlength="160" required></label><label class="field"><small>Numer domu *</small><input name="house_number" maxlength="20" required></label><label class="field"><small>Numer lokalu</small><input name="apartment_number" maxlength="20"></label><label class="field"><small>Miejscowość *</small><input name="city" maxlength="100" required></label><div class="field"><label for="wf-manual-start"><small>Odbiór *</small></label><input name="start_at" id="wf-manual-start" type="datetime-local" required></div><div class="field"><label for="wf-manual-end"><small>Zwrot *</small></label><input name="end_at" id="wf-manual-end" type="datetime-local" required></div><label class="field"><small>Cena wynajmu — pozostaw puste, aby obliczyć z cennika</small><input name="total_price" id="wf-manual-price" type="number" min="0" max="1000000" step="0.01" placeholder="Automatycznie z cennika"></label><label class="field"><small>Kaucja — pozostaw puste, aby użyć wartości produktu</small><input name="deposit" id="wf-manual-deposit" type="number" min="0" max="1000000" step="0.01" placeholder="Domyślna kaucja produktu"></label><label class="field"><small>Kod rabatowy (opcjonalnie)</small><input name="coupon_code" id="wf-manual-coupon" maxlength="80"></label><label class="field"><small>Inne miejsce odbioru (opcjonalnie)</small><input name="pickup_place" id="wf-manual-pickup-place" maxlength="500" placeholder="Pozostaw puste, aby użyć lokalizacji"></label></div><section class="wf-manual-addons" id="wf-manual-addons" hidden><div class="wf-manual-addons-heading"><div><b>Dodatki do wynajmu</b><small>Wybierz dodatkowe produkty i określ ich ilość.</small></div></div><div class="wf-manual-addons-list" id="wf-manual-addons-list"></div></section><label class="field"><small>Dodatkowe informacje</small><textarea name="notes" maxlength="2000" rows="3"></textarea></label><div class="wf-manual-preview" id="wf-manual-price-preview">Wybierz produkt i termin, aby zobaczyć cenę z cennika.</div><div class="wf-modal-actions"><button type="button" class="btn secondary" data-modal-close>Anuluj</button><button type="submit" class="btn" id="wf-manual-submit">Dodaj zamówienie</button></div><p class="muted" id="wf-manual-status" role="status"></p></form></div></div>');
 pane.insertAdjacentHTML('beforeend','<div class="wf-modal hidden" id="wf-change-date-modal" role="dialog" aria-modal="true" aria-labelledby="wf-change-date-title"><div class="wf-modal-backdrop" data-change-date-close></div><div class="wf-modal-card"><div class="wf-modal-head"><div><div class="wf-eyebrow">DIAGRENT / ZMIANA TERMINU</div><h3 id="wf-change-date-title">Zmień termin wynajmu</h3></div><button type="button" class="btn secondary" id="wf-change-date-close">Zamknij</button></div><p class="wf-warning">Wybierz nową datę i godzinę odbioru oraz zwrotu. Kalendarz pokazuje godziny zgodne z harmonogramem i dostępnością wybranego sprzętu.</p><form id="wf-change-date-form"><div class="wf-manual-grid"><div class="field"><label for="wf-change-date-start"><small>Nowy odbiór *</small></label><input id="wf-change-date-start" type="datetime-local" required></div><div class="field"><label for="wf-change-date-end"><small>Nowy zwrot *</small></label><input id="wf-change-date-end" type="datetime-local" required></div></div><div class="wf-modal-actions"><button type="button" class="btn secondary" data-change-date-close>Anuluj</button><button type="submit" class="btn" id="wf-change-date-submit">Zapisz nowy termin</button></div><p class="muted" id="wf-change-date-status" role="status"></p></form></div></div>');
 if(typeof window.DiagRENTInitWorkflowCalendars==='function'){
  window.__wfManualDatePickers=window.DiagRENTInitWorkflowCalendars({startInputId:'wf-manual-start',endInputId:'wf-manual-end',getProductId:()=> $('wf-manual-product')?.value||'',getExcludeInquiryId:()=>null,onChange:updateManualPricePreview});
  window.__wfChangeDatePickers=window.DiagRENTInitWorkflowCalendars({startInputId:'wf-change-date-start',endInputId:'wf-change-date-end',getProductId:()=>changeDateRental?.product_id||'',getExcludeInquiryId:()=>changeDateRental?.id||null});
 }

 const style=document.createElement('style');style.textContent=`
 #dashboard .nav button[data-tab="workflow"]{background:#292929!important;color:#fff!important;border-color:#292929!important}
 #dashboard .nav button[data-tab="workflow"].active{background:#e8792d!important;border-color:#e8792d!important}
 #pane-workflow{padding:26px!important}.wf-head,.wf-toolbar,.wf-layout{display:flex;gap:18px}.wf-head{justify-content:space-between;align-items:flex-start}.wf-head-actions{display:flex;gap:8px;flex-wrap:wrap}.wf-pickup{display:grid;grid-template-columns:1fr 1.2fr auto;gap:8px;align-items:end;padding:13px;border:1px solid #e8e1d8;border-radius:11px;margin:12px 0;background:#fff}.wf-pickup label{display:block;color:#716b64;font-size:12px}.wf-pickup select,.wf-pickup input{width:100%;box-sizing:border-box;padding:9px;border:1px solid #ded7cf;border-radius:7px;background:#fff;font:inherit}.wf-pickup button{white-space:nowrap}.wf-pickup-confirm{grid-template-columns:repeat(2,minmax(0,1fr))}.wf-pickup-note{grid-column:1/-1;color:#716b64;font-size:12px}.wf-modal{position:fixed;inset:0;z-index:30000;display:flex;align-items:center;justify-content:center;padding:16px}.wf-modal.hidden{display:none!important}.wf-modal-backdrop{position:absolute;inset:0;background:#17171799}.wf-modal-card{position:relative;width:min(820px,100%);max-height:92vh;overflow:auto;background:#fff;border-radius:16px;padding:22px;box-shadow:0 20px 70px #0004}.rental-calendar-overlay{z-index:31000!important}.wf-modal .rental-calendar-trigger{margin-top:0;font:600 14px/1.35 "DM Sans",sans-serif}.wf-modal .rental-calendar-source{display:none!important}.wf-modal-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}.wf-modal-head h3{margin:4px 0}.wf-manual-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.wf-manual-grid .field{margin:5px 0}.wf-manual-grid .field small{display:block;font-weight:700;margin-bottom:6px;color:#514a43}.wf-manual-preview{padding:10px 12px;border-radius:9px;background:#f8f5f0;color:#514a43;font-size:13px;margin:10px 0}.wf-manual-addons{margin:12px 0;padding:14px;border:1px solid #e8e1d8;border-radius:12px;background:#fff}.wf-manual-addons[hidden]{display:none!important}.wf-manual-addons-heading{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:10px}.wf-manual-addons-heading b{display:block;color:#292929;font-size:15px}.wf-manual-addons-heading small{display:block;margin-top:3px;color:#716b64;font-size:12px}.wf-manual-addon-row{display:grid;grid-template-columns:minmax(0,1fr) 92px;gap:12px;align-items:center;padding:11px 0;border-top:1px solid #eee8e0}.wf-manual-addon-copy{min-width:0}.wf-manual-addon-copy b{display:block;font-size:14px;color:#292929}.wf-manual-addon-copy span{display:block;margin-top:3px;color:#716b64;font-size:12px;line-height:1.4}.wf-manual-addon-copy em{display:block;margin-top:5px;color:#292929;font-size:13px;font-style:normal;font-weight:700}.wf-manual-addon-qty label{display:block;color:#716b64;font-size:11px;font-weight:700;text-align:center}.wf-manual-addon-qty input{display:block;width:100%;margin-top:5px;padding:9px 5px;border:1px solid #ded7cf;border-radius:8px;box-sizing:border-box;font:600 16px inherit;text-align:center;background:#fff}@media(max-width:600px){.wf-manual-addons{padding:11px}.wf-manual-addon-row{grid-template-columns:minmax(0,1fr) 76px;gap:9px}.wf-manual-addon-qty input{padding:8px 3px}}.wf-modal-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}.wf-eyebrow{font-size:11px;letter-spacing:1.6px;font-weight:900;color:#e8792d}.wf-head h2{margin:2px 0;font-size:27px}.wf-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:22px 0}.wf-stat{padding:14px 16px;border:1px solid #e8e1d8;border-radius:12px;background:#fff}.wf-stat span{display:block;color:#716b64;font-size:12px}.wf-stat b{display:block;font:800 25px Manrope,Arial;color:#292929;margin-top:3px}.wf-toolbar{align-items:center;justify-content:space-between;margin:16px 0;flex-wrap:wrap}.wf-filters{display:flex;gap:6px;flex-wrap:wrap}.wf-filters button{border:1px solid #e5ddd3;background:#fff;border-radius:8px;padding:8px 11px;font-weight:700;cursor:pointer;color:#4a433d}.wf-filters button.selected{background:#292929;color:white;border-color:#292929}.wf-step.done .wf-step-actions .btn{background:#eaf6ed!important;border:1px solid #b9ddc1!important;color:#24683a!important}.wf-toolbar input{padding:10px 12px;border:1px solid #ded7cf;border-radius:8px;min-width:240px;font:inherit}.wf-layout{align-items:flex-start}.wf-mobile-switch{display:none}.wf-list-heading{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:3px;padding:2px 2px 6px}.wf-list-heading h3{margin:2px 0;font:700 16px Manrope,Arial,sans-serif}.wf-count{flex:0 0 auto;padding:4px 9px;border-radius:20px;background:#f6f1ea;color:#716b64;font-size:12px;font-weight:800}.wf-back-list{display:none}.wf-list{width:39%;min-width:300px;display:grid;gap:9px}.wf-rental{background:#fff;border:1px solid #e8e1d8;border-radius:12px;padding:14px;cursor:pointer;transition:.15s}.wf-rental:hover,.wf-rental.selected{border-color:#e8792d;box-shadow:0 4px 15px #e8792d18}.wf-rental-top{display:flex;justify-content:space-between;gap:8px}.wf-rental strong{font-size:15px}.wf-rental p{margin:5px 0;color:#6d6a66;font-size:12px}.wf-order-code{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin:9px 0 7px!important;color:#76512e!important}.wf-order-code span{font-size:9px;font-weight:900;letter-spacing:1px;color:#8a6544}.wf-order-code b{display:inline-block;padding:4px 8px;border:1px solid #f0d2b5;border-radius:6px;background:#fff7ef;color:#8d4b18;font-size:12px;letter-spacing:.25px}.wf-order-number-detail{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:13px 0 2px;padding:12px 14px;border:1px solid #edc49f;border-left:4px solid #e8792d;border-radius:10px;background:#fff8f1}.wf-order-number-detail small{display:block;color:#8b674b;font-size:10px;font-weight:900;letter-spacing:1.2px}.wf-order-number-detail strong{display:block;margin-top:3px;color:#7e4218;font-size:17px;letter-spacing:.3px;overflow-wrap:anywhere}.wf-status{font-size:11px;font-weight:800;border-radius:20px;padding:4px 8px;background:#f2eee8;white-space:nowrap}.wf-status.pending{background:#fff3d6;color:#805b00}.wf-status.confirmed{background:#e8f2ff;color:#24528b}.wf-status.completed{background:#e9f6ec;color:#27633b}.wf-status.rejected{background:#fcebea;color:#9a3932}.wf-status.cancelled{background:#fcebea;color:#9a3932}.wf-detail{flex:1;min-width:0;background:#fff;border:1px solid #e8e1d8;border-radius:14px;padding:20px;position:sticky;top:14px}.wf-empty{text-align:center;padding:44px 15px;color:#777}.wf-empty-icon{font-size:30px;color:#e8792d}.wf-summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:15px 0}.wf-info{background:#f8f5f0;padding:11px;border-radius:9px;min-width:0}.wf-info small{display:block;color:#716b64;font-size:11px}.wf-info b{display:block;overflow-wrap:anywhere;font-size:14px}.wf-steps{display:grid;gap:9px;margin:18px 0}.wf-payment-feedback{margin:9px 0 0;padding:9px 11px;border-radius:8px;font-size:12px;line-height:1.45}.wf-payment-feedback.success{background:#edf7ef;color:#24683a;border:1px solid #cce5d2}.wf-payment-feedback.warning{background:#fff6e8;color:#82551a;border:1px solid #f0d7b4}.wf-invoice-on-demand{display:grid;gap:5px;margin-top:12px;padding:12px;border:1px dashed #d8c8b7;border-radius:9px;background:#fff}.wf-invoice-on-demand small{color:#716b64}.wf-payment{background:#fbf8f3;border:1px solid #e8e1d8;border-radius:12px;padding:14px;margin:14px 0}.wf-payment .field{margin:0}.wf-payment select,.wf-payment input{display:block;width:100%;box-sizing:border-box;padding:9px;border:1px solid #ddd;border-radius:7px;background:#fff}.wf-payment small{display:block;color:#716b64;margin-top:6px}.wf-step{display:flex;gap:12px;padding:16px;border:1px solid #e9e3db;border-radius:12px;align-items:flex-start;background:#fff}.wf-step:not(.done){border-left:4px solid #e8792d}.wf-step.done{border-left:4px solid #4d9b63}.wf-step-actions .btn{min-height:38px}.wf-step.done{background:#f1f8f1;border-color:#d6e8d8}.wf-step .num{width:25px;height:25px;flex:0 0 25px;border-radius:50%;display:grid;place-items:center;background:#f1eee9;font-weight:900}.wf-step.done .num{background:#d7ead9;color:#27633b}.wf-step b{display:block;font-size:13px}.wf-step small{display:block;color:#716b64;margin-top:2px}.wf-step .btn{margin-top:8px}.wf-availability{display:grid;gap:4px;margin-top:10px;padding:10px 12px;border-radius:9px;background:#f8f5f0;font-size:13px}.wf-avail-good{color:#27633b}.wf-avail-bad{color:#a32222}.wf-avail-warn{color:#805b00}
.wf-mini-calendar{margin-top:11px;padding-top:10px;border-top:1px solid #e8e1d8;max-width:330px}
.wf-mini-calendar-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}
.wf-mini-calendar-title{font-size:11px!important;font-weight:800;color:#514a43}
.wf-mini-calendar-controls{display:flex;align-items:center;gap:5px;flex:0 0 auto}
.wf-mini-calendar-controls strong{min-width:105px;text-align:center;text-transform:capitalize;font-size:12px}
.wf-mini-calendar-controls button{display:grid;place-items:center;width:25px;height:25px;padding:0;border:1px solid #e5ddd3;border-radius:7px;background:#fff;color:#514a43;font-size:17px;line-height:1;cursor:pointer}
.wf-mini-calendar-controls button:hover{border-color:#e8792d;color:#e8792d}
.wf-mini-calendar-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:3px}
.wf-mini-calendar-weekday{padding:2px 0;text-align:center;color:#8a8177;font-size:9px;font-weight:800}
.wf-mini-calendar-blank{height:29px}
.wf-mini-calendar-day{height:29px;display:grid;place-items:center;border:1px solid transparent;border-radius:7px;background:#fff;color:#514a43;font-size:11px;font-weight:700;box-sizing:border-box}
.wf-mini-calendar-day.is-confirmed{background:#fcebea;color:#9a3932}
.wf-mini-calendar-day.is-pending{background:#fff3d6;color:#805b00}
.wf-mini-calendar-day.is-blocked{background:#f1e9df;color:#6b5540}
.wf-mini-calendar-day.is-requested{box-shadow:inset 0 0 0 2px #e8792d}
.wf-mini-calendar-day.is-today{border-color:#292929}
.wf-mini-calendar-day.is-past{background:#e8e8e8;color:#a6a6a6}
.wf-mini-calendar-legend{display:flex;flex-wrap:wrap;gap:6px 11px;margin-top:8px;color:#716b64;font-size:10px;line-height:1.25}
.wf-mini-calendar-legend span{display:inline-flex;align-items:center;gap:5px}
.wf-mini-calendar-legend i{display:inline-block;width:8px;height:8px;border-radius:3px;flex:0 0 8px}
.wf-mini-calendar-legend .legend-confirmed{background:#f0b8b2}
.wf-mini-calendar-legend .legend-pending{background:#f0d48a}
.wf-mini-calendar-legend .legend-blocked{background:#c9b8a4}
.wf-mini-calendar-legend .legend-requested{width:9px;height:9px;background:#fff;border:2px solid #e8792d;box-sizing:border-box}
.wf-mini-calendar-note{margin-top:5px;color:#8a8177;font-size:10px;line-height:1.35}
.wf-step-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:8px}.wf-done-label{display:inline-block;color:#27633b;font-size:12px;font-weight:800;margin-top:10px}.wf-muted{display:inline-block;color:#777;font-size:12px;margin-top:10px}.wf-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:15px}.wf-warning{padding:11px;background:#fff6e9;border:1px solid #f1d8b8;border-radius:9px;font-size:12px;margin:12px 0}.wf-empty-list{padding:25px;text-align:center;color:#777;background:#fff;border:1px dashed #ddd;border-radius:10px}
 @media(max-width:850px){#pane-workflow{padding:16px!important}.wf-layout{display:block}.wf-mobile-switch{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:12px 0 10px;padding:5px;border:1px solid #e8e1d8;border-radius:12px;background:#f7f3ed}.wf-mobile-switch button{min-width:0;padding:10px 8px;border:1px solid transparent;border-radius:8px;background:transparent;color:#625b53;font:700 13px 'DM Sans',Arial,sans-serif}.wf-mobile-switch button.selected{background:#292929;border-color:#292929;color:#fff;box-shadow:0 2px 7px #29231c18}.wf-layout[data-mobile-view="list"] .wf-detail{display:none!important}.wf-layout[data-mobile-view="detail"] .wf-list{display:none!important}.wf-list{width:100%;min-width:0;grid-template-columns:1fr;margin-bottom:0}.wf-detail{position:static}.wf-back-list{display:inline-flex;align-items:center;gap:6px;margin:0 0 12px;padding:8px 11px;border:1px solid #e8e1d8;border-radius:8px;background:#f8f5f0;color:#514a43;font:700 12px 'DM Sans',Arial,sans-serif}.wf-stats{grid-template-columns:repeat(2,1fr)}.wf-head{align-items:center}.wf-head h2{font-size:22px}.wf-pickup{grid-template-columns:1fr}.wf-head-actions{width:100%}.wf-head-actions .btn{flex:1}}
 @media(max-width:520px){.wf-toolbar{display:block}.wf-filters{margin-bottom:10px}.wf-toolbar input{width:100%;box-sizing:border-box;min-width:0}.wf-summary{grid-template-columns:1fr 1fr}.wf-head{align-items:flex-start;flex-direction:column}.wf-head-actions{width:100%;display:grid;grid-template-columns:1fr 1fr}.wf-head-actions .btn{width:100%;padding:9px 7px;font-size:12px}.wf-manual-grid{grid-template-columns:1fr}.wf-modal{padding:7px}.wf-modal-card{padding:15px;max-height:96vh}.wf-modal-head{align-items:center}.wf-modal-head h3{font-size:18px}}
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
  #pane-workflow .wf-list{max-height:none;overflow:visible;overscroll-behavior:auto;gap:8px;margin-bottom:0}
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

 `;style.textContent += '\n .wf-test-badge{display:inline-flex;align-items:center;padding:4px 8px;border:1px solid #e8ad58;border-radius:20px;background:#fff2d6;color:#81500c;font-size:10px;font-weight:900;letter-spacing:.7px;white-space:nowrap}\n .wf-test-meta{color:#8a5a16!important;font-size:11px!important;font-weight:700}\n .wf-test-banner{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;margin:12px 0;padding:14px 15px;border:1px solid #e7b45d;border-left:5px solid #e49a25;border-radius:11px;background:#fff7e7;color:#71480d}\n .wf-test-banner strong{display:block;font-size:13px;letter-spacing:.7px}\n .wf-test-banner p{margin:5px 0 0;color:#815a22;font-size:12px;line-height:1.5}\n .wf-test-actions{display:flex;justify-content:flex-end;margin:10px 0}\n .wf-test-actions .btn{font-size:12px}\n';\n document.head.append(style);
 nav.querySelectorAll('button').forEach(btn=>btn.addEventListener('click',()=>{if(btn.dataset.tab==='workflow')show();}));
 b.addEventListener('click',show);
 $('wf-refresh').addEventListener('click',async()=>{const btn=$('wf-refresh');btn.disabled=true;btn.textContent='Odświeżanie…';try{await $('refresh-rentals')?.click();}finally{setTimeout(()=>{render();btn.disabled=false;btn.textContent='Odśwież dane';},500);}});
 $('wf-add-manual').addEventListener('click',openManualOrder);
 $('wf-manual-close').addEventListener('click',closeManualOrder);
 $('wf-manual-modal').addEventListener('click',e=>{if(e.target.closest('[data-modal-close]'))closeManualOrder();});
 const closeInvoiceModal=()=>{$('wf-invoice-modal').classList.add('hidden');invoiceRentalId=null;};
 $('wf-invoice-close').addEventListener('click',closeInvoiceModal);
 $('wf-invoice-cancel').addEventListener('click',closeInvoiceModal);
 $('wf-invoice-modal').addEventListener('click',e=>{if(e.target.closest('[data-invoice-close]'))closeInvoiceModal();});
 $('wf-invoice-form').addEventListener('submit',submitInvoiceForm);
 $('wf-manual-form').addEventListener('submit',submitManualOrder);
 $('wf-change-date-form').addEventListener('submit',submitChangeDate);
 $('wf-change-date-close').addEventListener('click',closeChangeDateModal);
 $('wf-change-date-modal').addEventListener('click',e=>{if(e.target.closest('[data-change-date-close]'))closeChangeDateModal();});
 $('wf-manual-product').addEventListener('change',()=>{renderManualAddonOptions();window.__wfManualDatePickers?.refresh();});
 ['wf-manual-start','wf-manual-end','wf-manual-price'].forEach(id=>$(id).addEventListener('input',updateManualPricePreview));
 $('wf-detail').addEventListener('change',e=>{if(e.target.id==='wf-pickup-select'){const loc=(window.__diagrentPickupLocations||[]).find(x=>x.id===e.target.value);if(loc&&$('wf-pickup-place'))$('wf-pickup-place').value=loc.address;}});
 loadWorkflowPickupLocations().then(render);
 $('wf-filters').addEventListener('click',e=>{const x=e.target.closest('[data-filter]');if(!x)return;filter=x.dataset.filter;$('wf-filters').querySelectorAll('button').forEach(z=>z.classList.toggle('selected',z===x));render();});
 $('wf-search').addEventListener('input',render);
 $('wf-mobile-switch').addEventListener('click',e=>{const button=e.target.closest('[data-mobile-view]');if(!button)return;setMobileView(button.dataset.mobileView);if(button.dataset.mobileView==='detail'&&window.matchMedia('(max-width:850px)').matches)$('wf-detail').scrollIntoView({behavior:'smooth',block:'start'});});
 $('wf-list').addEventListener('click',e=>{const card=e.target.closest('[data-id]');if(card){selectedId=card.dataset.id;setMobileView('detail');render();if(window.matchMedia('(max-width:850px)').matches)$('wf-detail').scrollIntoView({behavior:'smooth',block:'start'});}});
 $('wf-detail').addEventListener('click',e=>{if(e.target.closest('[data-mobile-back]')){setMobileView('list');if(window.matchMedia('(max-width:850px)').matches)$('wf-list').scrollIntoView({behavior:'smooth',block:'start'});return;}action(e);});
 window.addEventListener('diagrent:rentals-updated',()=>{render();});
 window.addEventListener('diagrent:payment-recorded',e=>{const d=e.detail||{},item=rows().find(r=>String(r.id)===String(d.id));if(item){Object.assign(item,{payment_method:d.payment_method,payment_amount:d.payment_amount,payment_date:d.payment_date,customer_type:d.customer_type,payment_recorded_at:item.payment_recorded_at||new Date().toISOString()});}render();});
 window.addEventListener('diagrent:rental-status-updated',e=>{if(e.detail?.status==='completed'){filter='all';selectedId=null;$('wf-filters').querySelectorAll('button').forEach(z=>z.classList.toggle('selected',z.dataset.filter==='all'));render();}});
 document.querySelectorAll('.nav button').forEach(btn=>btn.addEventListener('click',()=>{if(btn!==b){b.classList.remove('active');pane.classList.remove('active');}}));
 setTimeout(()=>{show();render();let attempts=0;const waitForRentals=setInterval(()=>{attempts++;if(Array.isArray(window.__diagrentRentalCache)){render();if(window.__diagrentRentalCache.length||attempts>30)clearInterval(waitForRentals);}if(attempts>60)clearInterval(waitForRentals);},250);});
}
function show(){document.querySelectorAll('.nav button').forEach(x=>x.classList.toggle('active',x.dataset.tab==='workflow'));document.querySelectorAll('.pane').forEach(x=>x.classList.toggle('active',x.id==='pane-workflow'));render();}
function rows(){return window.__diagrentRentalCache||[];}
function setMobileView(view){mobileView=view;const layout=$('wf-layout');if(layout)layout.dataset.mobileView=view;$('wf-mobile-switch')?.querySelectorAll('[data-mobile-view]').forEach(button=>{const active=button.dataset.mobileView===view;button.classList.toggle('selected',active);button.setAttribute('aria-selected',String(active));});}
function statusLabel(s){return ({pending:'Do decyzji',confirmed:'W realizacji',completed:'Zakończone',rejected:'Odrzucone',cancelled:'Anulowane'})[s]||s;}
function render(){
 const all=rows(),businessRows=all.filter(x=>x.is_test!==true),count=s=>businessRows.filter(x=>x.status===s).length;
 if(!Array.isArray(window.__diagrentRentalCache)){$('wf-list').innerHTML='<div class="wf-empty-list">Pobieranie zgłoszeń wynajmu…</div>';return;}
 $('wf-stats').innerHTML=[['Do decyzji',count('pending')],['W realizacji',count('confirmed')],['Oczekuje na zwrot',businessRows.filter(x=>x.status==='confirmed').length],['Zakończone',count('completed')]].map(x=>'<div class="wf-stat"><span>'+x[0]+'</span><b>'+x[1]+'</b></div>').join('');
 const q=($('wf-search')?.value||'').toLowerCase();
 const filtered=all.filter(x=>{
  const isTest=x.is_test===true;
  const category=filter==='test'?isTest:!isTest&&(filter==='all'?['pending','confirmed'].includes(x.status):x.status===filter);
  return category&&[x.first_name,x.last_name,x.email,x.phone,x.product_name,x.order_number].join(' ').toLowerCase().includes(q);
 }).sort((a,b)=>new Date(b.created_at||0)-new Date(a.created_at||0));
 if(!filtered.some(x=>String(x.id)===selectedId))selectedId=filtered[0]?.id||null;
 $('wf-mobile-count').textContent=String(filtered.length);
 $('wf-list').innerHTML='<div class="wf-list-heading"><div><div class="wf-eyebrow">ZAMÓWIENIA</div><h3>Lista zamówień</h3></div><span class="wf-count">Pozycji: '+filtered.length+'</span></div>'+(filtered.length?filtered.map(x=>'<article class="wf-rental '+(String(x.id)===String(selectedId)?'selected':'')+'" data-id="'+esc(x.id)+'"><div class="wf-rental-top"><strong>'+esc([x.first_name,x.last_name].filter(Boolean).join(' '))+'</strong><span class="wf-status '+esc(x.status)+'">'+esc(statusLabel(x.status))+'</span>'+(x.is_test?'<span class="wf-test-badge">TEST</span>':'')+'</div><p class="wf-order-code"><span>NR ZAMÓWIENIA</span><b>'+esc(x.order_number||'Brak numeru')+'</b></p><p>'+esc(x.product_name||'Sprzęt')+' · '+esc(dt(x.start_at))+'</p>'+(x.is_test?'<p class="wf-test-meta">Usunięcie automatyczne: '+esc(dt(x.test_expires_at))+'</p>':'')+(x.source==='manual'?'<p><b>Zamówienie dodane ręcznie</b></p>':'')+'<p>'+esc(x.phone||'')+' · '+esc(money(x.total_price))+'</p></article>').join(''):'<div class="wf-empty-list">Brak wynajmów w tej kategorii.</div>');
 const x=all.find(r=>String(r.id)===String(selectedId));if(x){detail(x);renderWorkflowMiniCalendar(x);}else $('wf-detail').innerHTML='<div class="wf-empty"><h3>Brak zgłoszeń</h3><p>Nowe zapytania pojawią się tutaj automatycznie.</p></div>';
 const invoiceButton=$('wf-detail').querySelector('[data-action="invoice"]');
 if(invoiceButton&&x)invoiceButton.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();openInvoiceModal(x);});
 setMobileView(mobileView);
}

function dateKey(value){
 const d=new Date(value);if(Number.isNaN(d.getTime()))return '';
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);
 const part=type=>parts.find(item=>item.type===type)?.value||'';
 return part('year')+'-'+part('month')+'-'+part('day');
}
function availabilityData(x){
 const s=dateKey(x.start_at),e=dateKey(x.end_at),active=window.__diagrentActiveRentals||[],blocks=window.__diagrentAvailabilityBlocks||[];
 // Rental dates keep their existing inclusive calendar-day conflict rule.
 const rentalOverlaps=(a,b)=>{const from=dateKey(a),until=dateKey(b);return !!from&&!!until&&from<=e&&until>=s;};
 // Availability blocks use a half-open interval: ends_at is the first available instant.
 // Subtract 1 ms to identify the final calendar day actually covered by the block.
 const blockEndDateKey=value=>{const d=new Date(value);if(Number.isNaN(d.getTime()))return '';d.setMilliseconds(d.getMilliseconds()-1);return dateKey(d);};
 const blockOverlaps=(a,b)=>{const from=dateKey(a),until=blockEndDateKey(b);return !!from&&!!until&&from<=e&&until>=s;};
 const booked=active.filter(r=>r.id!==x.id&&r.product_id===x.product_id&&r.status==='confirmed'&&rentalOverlaps(r.start_at,r.end_at));
 const pendingOther=active.filter(r=>r.id!==x.id&&r.product_id===x.product_id&&r.status==='pending'&&rentalOverlaps(r.start_at,r.end_at));
 const blocked=blocks.filter(b=>(!b.product_id||b.product_id===x.product_id)&&blockOverlaps(b.starts_at,b.ends_at));
 const next=active.filter(r=>r.id!==x.id&&r.product_id===x.product_id&&['pending','confirmed'].includes(r.status)&&dateKey(r.start_at)>e).sort((a,b)=>new Date(a.start_at)-new Date(b.start_at))[0];
 const nextBlock=blocks.filter(b=>(!b.product_id||b.product_id===x.product_id)&&dateKey(b.starts_at)>e).sort((a,b)=>new Date(a.starts_at)-new Date(b.starts_at))[0];
 const nextDate=next&&nextBlock?(new Date(next.start_at)<new Date(nextBlock.starts_at)?next.start_at:nextBlock.starts_at):(next?.start_at||nextBlock?.starts_at);
 return {booked,pendingOther,blocked,next,nextDate,conflict:booked.length>0||blocked.length>0};
}
function availabilityBlocked(x){return availabilityData(x).conflict;}
function canOverrideGlobalVacation(x){
 const d=availabilityData(x);
 return !d.booked.length&&d.blocked.length>0&&d.blocked.every(block=>!block.product_id&&/urlop/i.test(String(block.reason||'')));
}
function availabilityHtml(x){
 const d=availabilityData(x),fmt=v=>{const z=new Date(v);return Number.isNaN(z.getTime())?'—':z.toLocaleDateString('pl-PL');},rows=[];
 rows.push(d.conflict?(canOverrideGlobalVacation(x)?'<b class="wf-avail-warn">Blokada: urlop DIAGRENT — możliwa indywidualna akceptacja</b>':'<b class="wf-avail-bad">Zajęty w wybranym terminie</b>'):'<b class="wf-avail-good">Wolny w wybranym terminie</b>');
 if(d.booked.length)rows.push('<span>Potwierdzony wynajem: '+d.booked.map(r=>fmt(r.start_at)+' – '+fmt(r.end_at)).join(', ')+'</span>');
 if(d.blocked.length)rows.push('<span>Blokada kalendarza'+(d.blocked[0].reason?': '+esc(d.blocked[0].reason):'')+'</span>');
 if(d.pendingOther.length)rows.push('<span class="wf-avail-warn">Inne oczekujące zgłoszenie w tym terminie — wymaga weryfikacji.</span>');
 if(d.nextDate)rows.push('<span>Najbliższy termin niedostępności: <b>'+fmt(d.nextDate)+'</b>'+(d.next?.status==='pending'?' (oczekujące zgłoszenie)':'')+'</span>');
 else rows.push('<span>Brak kolejnego zaplanowanego wynajmu.</span>');
 return rows.join('<br>')+'<div class="wf-mini-calendar-mount" data-wf-mini-calendar></div>';
}

const workflowMiniCalendarMonths = new Map();
function renderWorkflowMiniCalendar(x){
 const mount=$('wf-detail')?.querySelector('[data-wf-mini-calendar]');
 if(!mount)return;
 if(!x?.product_id){
  mount.innerHTML='<div class="wf-mini-calendar-note">Nie można ustalić produktu dla tego zgłoszenia.</div>';
  return;
 }
 const active=window.__diagrentActiveRentals;
 const blocks=window.__diagrentAvailabilityBlocks;
 if(!Array.isArray(active)||!Array.isArray(blocks)){
  mount.innerHTML='<div class="wf-mini-calendar-note">Wczytywanie danych dostępności…</div>';
  return;
 }

 const inquiryId=String(x.id||'');
 let state=workflowMiniCalendarMonths.get(inquiryId);
 if(!state){
  const start=dateKey(x.start_at)||dateKey(new Date());
  state={year:Number(start.slice(0,4)),month:Number(start.slice(5,7))-1};
  if(!Number.isInteger(state.year)||!Number.isInteger(state.month)||state.month<0||state.month>11){
   const now=new Date();state={year:now.getFullYear(),month:now.getMonth()};
  }
  workflowMiniCalendarMonths.set(inquiryId,state);
 }

 const productId=String(x.product_id);
 const requestedStart=dateKey(x.start_at);
 const requestedEnd=dateKey(x.end_at);
 const today=dateKey(new Date());
 const monthDate=new Date(Date.UTC(state.year,state.month,1,12));
 const monthTitle=new Intl.DateTimeFormat('pl-PL',{month:'long',year:'numeric',timeZone:'UTC'}).format(monthDate);
 const offset=(monthDate.getUTCDay()+6)%7;
 const dayCount=new Date(Date.UTC(state.year,state.month+1,0)).getUTCDate();
 const weekdays=['Pn','Wt','Śr','Cz','Pt','So','Nd'];

 const blockEndDateKey=value=>{
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))return '';
  date.setMilliseconds(date.getMilliseconds()-1);
  return dateKey(date);
 };
 const cells=[];
 for(let i=0;i<weekdays.length;i++)cells.push('<span class="wf-mini-calendar-weekday">'+weekdays[i]+'</span>');
 for(let i=0;i<offset;i++)cells.push('<span class="wf-mini-calendar-blank" aria-hidden="true"></span>');

 for(let day=1;day<=dayCount;day++){
  const key=String(state.year).padStart(4,'0')+'-'+String(state.month+1).padStart(2,'0')+'-'+String(day).padStart(2,'0');
  const dayRentals=active.filter(r=>
   String(r.id)!==inquiryId &&
   String(r.product_id)===productId &&
   ['pending','confirmed'].includes(r.status) &&
   dateKey(r.start_at)<=key &&
   dateKey(r.end_at)>=key
  );
  const dayBlocks=blocks.filter(b=>
   (!b.product_id||String(b.product_id)===productId) &&
   dateKey(b.starts_at)<=key &&
   blockEndDateKey(b.ends_at)>=key
  );
  const isConfirmed=dayRentals.some(r=>r.status==='confirmed');
  const isPending=dayRentals.some(r=>r.status==='pending');
  const isBlocked=dayBlocks.length>0;
  const isRequested=Boolean(requestedStart&&requestedEnd&&key>=requestedStart&&key<=requestedEnd);
  const classes=['wf-mini-calendar-day'];
  if(isBlocked)classes.push('is-blocked');
  else if(isConfirmed)classes.push('is-confirmed');
  else if(isPending)classes.push('is-pending');
  if(key<today)classes.push('is-past');
  if(isRequested)classes.push('is-requested');
  if(key===today)classes.push('is-today');

  const status=[];
  if(isBlocked)status.push('blokada kalendarza');
  if(isConfirmed)status.push('potwierdzony wynajem');
  else if(isPending)status.push('oczekujące zgłoszenie');
  if(isRequested)status.push('termin bieżącego zgłoszenia');
  if(!status.length)status.push('brak zapisanej niedostępności');
  const dateLabel=new Intl.DateTimeFormat('pl-PL',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})
   .format(new Date(Date.UTC(state.year,state.month,day,12)));
  const label=dateLabel+': '+status.join(', ');
  cells.push('<span class="'+classes.join(' ')+'" title="'+esc(label)+'" aria-label="'+esc(label)+'">'+day+'</span>');
 }
 const remainder=(offset+dayCount)%7;
 if(remainder)for(let i=remainder;i<7;i++)cells.push('<span class="wf-mini-calendar-blank" aria-hidden="true"></span>');

 mount.innerHTML=
  '<div class="wf-mini-calendar-head"><span class="wf-mini-calendar-title">Podgląd niedostępności</span><div class="wf-mini-calendar-controls">'+
  '<button type="button" data-mini-calendar-prev aria-label="Poprzedni miesiąc">‹</button><strong>'+esc(monthTitle)+'</strong>'+
  '<button type="button" data-mini-calendar-next aria-label="Następny miesiąc">›</button></div></div>'+
  '<div class="wf-mini-calendar-grid">'+cells.join('')+'</div>'+
  '<div class="wf-mini-calendar-legend">'+
  '<span><i class="legend-confirmed"></i>Zajęty</span>'+
  '<span><i class="legend-pending"></i>Oczekujące</span>'+
  '<span><i class="legend-blocked"></i>Blokada</span>'+
  '<span><i class="legend-requested"></i>Termin zgłoszenia</span>'+
  '</div>'+
  '<div class="wf-mini-calendar-note">Kalendarz pokazuje dni niedostępne dla tego sprzętu. Godziny nie są wyświetlane.</div>';

 const changeMonth=delta=>{
  const next=new Date(Date.UTC(state.year,state.month+delta,1,12));
  state.year=next.getUTCFullYear();
  state.month=next.getUTCMonth();
  workflowMiniCalendarMonths.set(inquiryId,state);
  renderWorkflowMiniCalendar(x);
 };
 mount.querySelector('[data-mini-calendar-prev]')?.addEventListener('click',()=>changeMonth(-1));
 mount.querySelector('[data-mini-calendar-next]')?.addEventListener('click',()=>changeMonth(1));
}

function detail(x){
 const confirmed=x.status==='confirmed',completed=x.status==='completed',pending=x.status==='pending';
 const pickupEditor=(pending||confirmed||completed)?pickupEditorHtml(x,{allowSave:confirmed||completed}):'';
 const contract=!!x.has_contract_pdf,protocol=!!x.has_protocol_pdf,payment=!!x.payment_recorded_at||(!!x.payment_method&&!!x.payment_date&&x.payment_amount!==null&&x.payment_amount!==undefined);
 const steps=[
 {done:!pending&&x.status!=='rejected',title:'1. Weryfikacja zgłoszenia i dostępności',desc:'Sprawdź termin, sprzęt, konflikt w kalendarzu oraz dane kontaktowe.'},
 {done:!pending&&x.status!=='rejected',title:'2. Potwierdzenie wynajmu',desc:'Po potwierdzeniu klient otrzyma wiadomość e-mail.'},
 {done:!!contract,title:'3. Umowa najmu',desc:'Wygeneruj dokument z danymi klienta i warunkami wynajmu.'},
 {done:completed,title:'4. Wydanie sprzętu',desc:'Przy wydaniu uzupełnij protokół, stan faktyczny i podpisy.'},
 {done:payment,title:'5. Rozliczenie płatności',desc:'Zapisz otrzymaną kwotę i formę płatności.'},
 {done:completed,title:'6. Przyjęcie zwrotu',desc:'Sprawdź sprzęt, wyposażenie, stan i rozlicz kaucję. Dopiero potem oznacz wynajem jako zakończony.'}
 ];
 $('wf-detail').innerHTML='<button type="button" class="wf-back-list" data-mobile-back>← Lista zamówień</button><div class="wf-rental-top"><div><div class="wf-eyebrow">KARTA WYNAJMU</div><h3 style="margin:3px 0">'+esc([x.first_name,x.last_name].filter(Boolean).join(' '))+'</h3><span class="muted" style="font-size:12px">'+esc(x.email||'')+' · '+esc(x.phone||'')+'</span></div><span class="wf-status '+esc(x.status)+'">'+esc(statusLabel(x.status))+'</span></div><div class="wf-order-number-detail"><div><small>NUMER ZAMÓWIENIA</small><strong>'+esc(x.order_number||'Brak numeru')+'</strong></div></div>'+(x.is_test?'<div class="wf-test-banner"><div><strong>⚠ ZAPYTANIE TESTOWE</strong><p>To zgłoszenie wraz z dokumentami i archiwum zostanie automatycznie usunięte po 24 godzinach od oznaczenia: <b>'+esc(dt(x.test_expires_at))+'</b>.</p></div><button type="button" class="btn secondary" data-action="unmark-test" data-id="'+esc(x.id)+'">Cofnij oznaczenie</button></div>':'<div class="wf-test-actions"><button type="button" class="btn secondary" data-action="mark-test" data-id="'+esc(x.id)+'">Oznacz jako testowe · 24 h</button></div>')+'<div class="wf-summary"><div class="wf-info"><small>Wynajmowany sprzęt</small><b>'+esc(x.product_name)+'</b></div><div class="wf-info"><small>Termin</small><b>'+esc(dt(x.start_at))+' – '+esc(dt(x.end_at))+'</b></div><div class="wf-info"><small>Czynsz</small><b>'+money(x.total_price)+'</b></div><div class="wf-info"><small>Kaucja</small><b>'+money(x.deposit)+'</b></div></div>' +(x.source==='manual'?'<div class="wf-warning">Zamówienie dodane ręcznie. Automatyczna wiadomość o otrzymaniu zapytania nie została wysłana.</div>':'')+(Array.isArray(x.selected_addons)&&x.selected_addons.length?'<div class="wf-warning"><b>Zakupione dodatki:</b><ul>'+x.selected_addons.map(addon=>'<li>'+esc(addon.name)+' — '+Number(addon.quantity||0)+' × '+money(addon.unit_price)+' = '+money(addon.total_price)+'</li>').join('')+'</ul></div>':'')+(x.notes?'<div class="wf-warning"><b>Uwagi klienta:</b> '+esc(x.notes)+'</div>':'')+(x.availability_override_at?'<div class="wf-warning"><b>Wyjątek od blokady:</b> '+esc(x.availability_override_reason||'Urlop DIAGRENT')+'</div>':'')+'<div class="wf-process-head"><h3>Przebieg wynajmu</h3></div><div class="wf-steps">'+
'<div class="wf-step '+(!pending?'done':'')+'"><div class="num">'+(!pending?'✓':'1')+'</div><div><b>1. Weryfikacja zgłoszenia i dostępności</b><small>Sprawdź termin i dostępność sprzętu, a następnie wybierz miejsce odbioru przed zatwierdzeniem.</small>'+pickupEditor+'<div class="wf-availability">'+availabilityHtml(x)+'</div><div class="wf-step-actions">'+(pending?(canOverrideGlobalVacation(x)?'<button class="btn" data-action="confirm-vacation-override" data-id="'+esc(x.id)+'">Zatwierdź mimo urlopu DIAGRENT</button>':'<button class="btn" data-action="confirm" data-id="'+esc(x.id)+'" '+(availabilityBlocked(x)?'disabled title="Nie można zatwierdzić terminu z konfliktem"':'')+'>Zatwierdź wynajem</button>')+'<button class="btn secondary" data-action="reject" data-id="'+esc(x.id)+'">Odrzuć zgłoszenie</button>':'<span class="wf-done-label">Zgłoszenie zatwierdzone</span>')+(confirmed?'<button class="btn secondary" data-action="change-date" data-id="'+esc(x.id)+'">Zmień termin</button>':'')+'</div></div></div>'+
'<div class="wf-step '+(contract?'done':'')+'"><div class="num">'+(contract?'✓':'2')+'</div><div><b>2. Umowa najmu</b><small>'+(contract?'✓ PDF zapisany w archiwum. Ten starszy plik może zawierać wewnętrzny numer dokumentu — zaktualizuj go przyciskiem poniżej, aby klient widział tylko numer zamówienia.':'Załącznik PDF: jeszcze nie zapisano. Zostanie wygenerowany i dodany do archiwum przy pierwszym otwarciu.')+'</small><div class="wf-step-actions">'+(confirmed||completed?'<button class="btn" data-action="contract" data-id="'+esc(x.id)+'">'+(contract?'Wydrukuj / otwórz umowę PDF':'Wygeneruj / otwórz umowę PDF')+'</button>'+(contract?'<button class="btn small secondary" data-action="regenerate-contract" data-id="'+esc(x.id)+'">Zaktualizuj PDF</button>':''):'<span class="wf-muted">Dostępne po potwierdzeniu wynajmu</span>')+'</div></div></div>'+
'<div class="wf-step '+(protocol?'done':'')+'"><div class="num">'+(protocol?'✓':'3')+'</div><div><b>3. Wydanie sprzętu</b><small>'+(protocol?'✓ PDF zapisany w archiwum. Ten starszy plik może zawierać wewnętrzny numer dokumentu — zaktualizuj go przyciskiem poniżej, aby klient widział tylko numer zamówienia.':'Załącznik PDF: jeszcze nie zapisano. Zostanie wygenerowany i dodany do archiwum przy pierwszym otwarciu.')+'</small><div class="wf-step-actions">'+(confirmed||completed?'<button class="btn secondary" data-action="protocol" data-id="'+esc(x.id)+'">'+(protocol?'Wydrukuj / otwórz protokół PDF':'Wygeneruj / otwórz protokół PDF')+'</button>'+(protocol?'<button class="btn small secondary" data-action="regenerate-protocol" data-id="'+esc(x.id)+'">Zaktualizuj protokół</button>':''):'<span class="wf-muted">Dostępne po potwierdzeniu wynajmu</span>')+'</div></div></div>'+
'<div class="wf-step '+(payment?'done':'')+'"><div class="num">'+(payment?'✓':'4')+'</div><div><b>4. Rozliczenie płatności</b><small>Zapisz kwotę, formę i datę otrzymania płatności.</small><div class="wf-step-actions">'+(confirmed||completed?'<button class="btn secondary" data-action="focus-payment" data-id="'+esc(x.id)+'">'+(expandedPaymentId===String(x.id)?'Ukryj rozliczenie':'Przejdź do rozliczenia')+'</button>':'<span class="wf-muted">Dostępne po potwierdzeniu wynajmu</span>')+'</div></div></div>'+
'<div class="wf-step '+(completed?'done':'')+'"><div class="num">'+(completed?'✓':'5')+'</div><div><b>5. Przyjęcie i rozliczenie zwrotu</b><small>Uzupełnij część dotyczącą zwrotu w protokole wydrukowanym przy wydaniu, sprawdź stan i kompletność sprzętu oraz rozlicz kaucję.</small><div class="wf-step-actions">'+(confirmed?'<button class="btn" data-action="complete" data-id="'+esc(x.id)+'">Potwierdź przyjęcie i zakończ</button><button class="btn danger" data-action="cancel" data-id="'+esc(x.id)+'">Anuluj zlecenie</button>':completed?'<span class="wf-done-label">Zwrot oznaczony jako zakończony</span>':'<span class="wf-muted">Dostępne po potwierdzeniu wynajmu</span>')+'</div></div></div>'+
'</div>'+((confirmed||completed)&&expandedPaymentId===String(x.id)?'<div class="wf-payment"><h3>Rozliczenie płatności</h3><div class="wf-summary"><label class="field"><small>Typ klienta</small><select id="wf-pay-customer"><option value="consumer" '+(x.customer_type!=='business'?'selected':'')+'>Osoba prywatna</option><option value="business" '+(x.customer_type==='business'?'selected':'')+'>Firma</option></select></label><label class="field"><small>Forma płatności</small><select id="wf-pay-method"><option '+(!x.payment_method||x.payment_method==='Gotówka'?'selected':'')+'>Gotówka</option><option '+(x.payment_method==='BLIK na rachunek'?'selected':'')+'>BLIK na rachunek</option><option '+(x.payment_method==='Przelew bankowy'?'selected':'')+'>Przelew bankowy</option><option '+(x.payment_method==='Karta / operator'?'selected':'')+'>Karta / operator</option><option '+(x.payment_method==='Inna'?'selected':'')+'>Inna</option></select></label><label class="field"><small>Otrzymano (zł)</small><input id="wf-pay-amount" type="number" min="0" step="0.01" value="'+Number(x.payment_recorded_at?(x.payment_amount??0):(x.total_price??0))+'"></label><label class="field"><small>Data płatności</small><input id="wf-pay-date" type="date" value="'+esc(x.payment_date||new Date().toISOString().slice(0,10))+'"></label></div><button class="btn" data-action="save-payment" data-id="'+esc(x.id)+'">'+(payment?'Zaktualizuj rozliczenie':'Zapisz rozliczenie')+'</button>'+(paymentFeedback.id===String(x.id)?'<p class="wf-payment-feedback '+esc(paymentFeedback.kind)+'" role="status">'+esc(paymentFeedback.text)+'</p>':'')+(payment?'<div class="wf-invoice-on-demand"><b>Faktura — tylko na żądanie klienta</b><small>Dokument nie powstanie sam i nie zostanie wysłany e-mailem.</small><button class="btn secondary" data-action="invoice" data-id="'+esc(x.id)+'">Wystaw / otwórz fakturę</button></div>':'<small class="wf-muted">Fakturę można przygotować po zapisaniu płatności.</small>')+'</div>':'');
}

async function loadWorkflowPickupLocations(){
 try{
  const {data,error}=await window.diagrentSupabase.from('pickup_locations').select('id,name,address,is_default,active').eq('active',true).order('name',{ascending:true});
  if(error)throw error;
  window.__diagrentPickupLocations=data||[];
  return window.__diagrentPickupLocations;
 }catch(error){console.warn('DIAGRENT pickup locations unavailable:',error);window.__diagrentPickupLocations=[];return [];}
}
function pickupEditorHtml(x,{allowSave=false}={}){
 const locations=window.__diagrentPickupLocations||[];
 const selectedLocation=locations.find(l=>String(l.id)===String(x.pickup_location_id||''));
 const currentPlace=selectedLocation?.address||x.pickup_place||'';
 const options=locations.map(l=>'<option value="'+esc(l.id)+'" data-address="'+esc(l.address)+'" '+(String(l.id)===String(x.pickup_location_id||'')?'selected':'')+'>'+esc(l.name)+(l.is_default?' (domyślna)':'')+'</option>').join('');
 const saveButton=allowSave?'<button class="btn secondary" data-action="save-pickup-location" data-id="'+esc(x.id)+'">Zapisz miejsce odbioru</button>':'<small class="wf-pickup-note">Wybrane miejsce i adres zostaną zapisane razem z potwierdzeniem wynajmu.</small>';
 return '<div class="wf-pickup '+(allowSave?'wf-pickup-edit':'wf-pickup-confirm')+'"><label>Miejsce odbioru<select id="wf-pickup-select"><option value="">Własne / ustalane indywidualnie</option>'+options+'</select></label><label>Adres odbioru<input id="wf-pickup-place" maxlength="500" value="'+esc(currentPlace)+'" placeholder="Wybierz lokalizację lub wpisz własne miejsce"></label>'+saveButton+'</div>';
}
let manualProductsCache=[];
let manualBillingGraceHours=2;
function manualBillableDays(start,end){return Math.max(1,Math.ceil(((end.getTime()-start.getTime())-manualBillingGraceHours*3600000)/86400000));}
function localDateTimeValue(value){
 const d=new Date(value);if(!Number.isFinite(d.getTime()))return '';
 return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
async function loadManualOrderOptions(){
 const status=$('wf-manual-status');
 try{
  const [productsResult,locations,settingsResult]=await Promise.all([
   window.diagrentSupabase.from('products').select('id,name,daily_price,deposit,active,day2_discount_percent,day3_discount_percent,day4plus_discount_percent,weekday_prices,rental_addons').eq('active',true).order('name',{ascending:true}),
   loadWorkflowPickupLocations(),
   window.diagrentSupabase.from('lessor_settings').select('billing_grace_hours').eq('id',1).maybeSingle()
  ]);
  if(productsResult.error)throw productsResult.error;
  if(settingsResult.error)throw settingsResult.error;
  manualBillingGraceHours=Number(settingsResult.data?.billing_grace_hours??2);
  if(!Number.isFinite(manualBillingGraceHours)||manualBillingGraceHours<0||manualBillingGraceHours>12||Math.round(manualBillingGraceHours*2)!==manualBillingGraceHours*2)throw new Error('Nieprawidłowa konfiguracja tolerancji rozliczania doby.');
  manualProductsCache=productsResult.data||[];
  $('wf-manual-product').innerHTML='<option value="">— wybierz produkt —</option>'+manualProductsCache.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('');
  const def=locations.find(x=>x.is_default);
  $('wf-manual-pickup').innerHTML='<option value="">Domyślna lokalizacja'+(def?' — '+esc(def.name):' / ustalana indywidualnie')+'</option>'+locations.map(x=>'<option value="'+esc(x.id)+'" data-address="'+esc(x.address)+'">'+esc(x.name)+(x.is_default?' (domyślna)':'')+'</option>').join('');
  if(def)$('wf-manual-pickup').value=def.id;
  renderManualAddonOptions();
  $('wf-manual-start').value='';$('wf-manual-end').value='';
  window.__wfManualDatePickers?.refresh();
  updateManualPricePreview();
  if(status)status.textContent='Uzupełnij dane klienta i zapisz zamówienie.';
 }catch(error){if(status)status.textContent='Nie udało się wczytać formularza: '+(error.message||error);}
}
function getManualAddonSelections(){
 const product=manualProductsCache.find(p=>p.id===$('wf-manual-product')?.value);
 const configured=Array.isArray(product?.rental_addons)?product.rental_addons:[];
 return [...document.querySelectorAll('#wf-manual-addons-list [data-manual-addon-quantity]')]
  .map(input=>{
   const id=String(input.dataset.manualAddonQuantity||'');
   const quantity=Math.floor(Number(input.value||0));
   const addon=configured.find(item=>String(item?.id||'')===id);
   if(!addon||!Number.isInteger(quantity)||quantity<1||quantity>99)return null;
   const unitPrice=Number(addon.unit_price);
   if(!Number.isFinite(unitPrice)||unitPrice<0)return null;
   return {id,quantity,unitPrice,totalPrice:Number((unitPrice*quantity).toFixed(2))};
  }).filter(Boolean);
}
function getManualAddonsTotal(){
 return Number(getManualAddonSelections().reduce((sum,addon)=>sum+addon.totalPrice,0).toFixed(2));
}
function renderManualAddonOptions(){
 const section=$('wf-manual-addons'),list=$('wf-manual-addons-list');
 if(!section||!list)return;
 const product=manualProductsCache.find(p=>p.id===$('wf-manual-product')?.value);
 const addons=(Array.isArray(product?.rental_addons)?product.rental_addons:[])
  .filter(addon=>addon&&addon.active!==false&&String(addon.id||'').trim()&&String(addon.name||'').trim())
  .slice(0,20);
 if(!addons.length){section.hidden=true;list.replaceChildren();updateManualPricePreview();return;}
 list.innerHTML=addons.map(addon=>{
  const id=String(addon.id);
  const description=String(addon.description||'').trim();
  const price=Number(addon.unit_price)||0;
  return '<div class="wf-manual-addon-row"><div class="wf-manual-addon-copy"><b>'+esc(addon.name)+'</b>'+
   (description?'<span>'+esc(description)+'</span>':'')+
   '<em>'+money(price)+' / szt.</em></div><div class="wf-manual-addon-qty"><label for="wf-manual-addon-'+esc(id)+'">Ilość</label>'+
   '<input id="wf-manual-addon-'+esc(id)+'" type="number" min="0" max="99" step="1" value="0" inputmode="numeric" data-manual-addon-quantity="'+esc(id)+'" aria-label="Ilość dodatku '+esc(addon.name)+'"></div></div>';
 }).join('');
 section.hidden=false;
 list.querySelectorAll('[data-manual-addon-quantity]').forEach(input=>input.addEventListener('input',updateManualPricePreview));
 updateManualPricePreview();
}
function updateManualPricePreview(){
 const preview=$('wf-manual-price-preview');
 const product=manualProductsCache.find(p=>p.id===$('wf-manual-product')?.value);
 const addonsTotal=getManualAddonsTotal();
 if(!product){preview.textContent='Wybierz produkt i termin, aby zobaczyć cenę z cennika.';return;}
 const start=new Date($('wf-manual-start')?.value||''),end=new Date($('wf-manual-end')?.value||'');
 if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start){
  preview.textContent='Wybierz datę i godzinę odbioru oraz zwrotu w kalendarzu.'+(addonsTotal>0?' Wybrane dodatki: '+money(addonsTotal)+'.':'');
  if(!$('wf-manual-deposit').value)$('wf-manual-deposit').placeholder='Domyślnie: '+Number(product.deposit||0).toFixed(2)+' zł';
  return;
 }
 const days=manualBillableDays(start,end);
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(start);
 const part=type=>parts.find(x=>x.type===type)?.value||'';
 const [year,month,dayOfMonth]=(part('year')+'-'+part('month')+'-'+part('day')).split('-').map(Number);
 let catalogTotal=0;
 for(let index=0;index<days;index++){
  const date=new Date(Date.UTC(year,month-1,dayOfMonth+index));
  const weekday=date.getUTCDay()||7;
  const rate=Number(product.weekday_prices?.[String(weekday)]??product.daily_price);
  const day=index+1;
  const discount=day===1?0:day===2?Number(product.day2_discount_percent??10):day===3?Number(product.day3_discount_percent??20):Number(product.day4plus_discount_percent??30);
  catalogTotal+=rate*(1-discount/100);
 }
 const customRent=$('wf-manual-price')?.value;
 const rentalTotal=customRent!==''&&customRent!=null?Number(customRent):catalogTotal;
 const combinedTotal=Number((rentalTotal+addonsTotal).toFixed(2));
 preview.textContent='Wynajem ('+days+' '+(days===1?'doba':'doby')+'): '+money(rentalTotal)+' · dodatki: '+money(addonsTotal)+' · razem: '+money(combinedTotal)+'. Kod rabatowy obniża wyłącznie cenę wynajmu.';
 if(!$('wf-manual-deposit').value)$('wf-manual-deposit').placeholder='Domyślnie: '+Number(product.deposit||0).toFixed(2)+' zł';
}
function openManualOrder(){
 $('wf-manual-modal').classList.remove('hidden');
 window.DiagRENTRefreshWorkflowCalendarAvailability?.();
 loadManualOrderOptions();
 window.__wfManualDatePickers?.refresh();
}
function openChangeDateModal(rental){
 changeDateRental=rental;
 window.DiagRENTRefreshWorkflowCalendarAvailability?.();
 $('wf-change-date-start').value=localDateTimeValue(rental.start_at);
 $('wf-change-date-end').value=localDateTimeValue(rental.end_at);
 $('wf-change-date-status').textContent='Wybierz nowy termin. Dostępność zostanie sprawdzona ponownie przy zapisie.';
 $('wf-change-date-modal').classList.remove('hidden');
 window.__wfChangeDatePickers?.refresh();
}
function closeChangeDateModal(){
 $('wf-change-date-modal').classList.add('hidden');
 $('wf-change-date-form').reset();
 $('wf-change-date-status').textContent='';
 changeDateRental=null;
 window.__wfChangeDatePickers?.refresh();
}
async function submitChangeDate(event){
 event.preventDefault();
 const rental=changeDateRental;if(!rental)return;
 const startAt=new Date($('wf-change-date-start').value),endAt=new Date($('wf-change-date-end').value);
 const status=$('wf-change-date-status'),button=$('wf-change-date-submit');
 if(!Number.isFinite(startAt.getTime())||!Number.isFinite(endAt.getTime())||endAt<=startAt){status.textContent='Wybierz prawidłowy okres wynajmu.';return;}
 button.disabled=true;button.textContent='Zapisywanie…';status.textContent='Weryfikowanie nowego terminu…';
 try{
  const {data:{session}}=await window.diagrentSupabase.auth.getSession();
  if(!session?.access_token)throw new Error('Sesja administratora wygasła. Zaloguj się ponownie.');
  const {data,error}=await window.diagrentSupabase.functions.invoke('change-rental-date',{body:{inquiry_id:rental.id,start_at:startAt.toISOString(),end_at:endAt.toISOString()},headers:{Authorization:'Bearer '+session.access_token}});
  if(error)throw error;if(data?.error)throw new Error(data.error);
  window.DiagRENTRefreshWorkflowCalendarAvailability?.();
  const cached=rows().find(item=>String(item.id)===String(rental.id));
  if(cached){cached.start_at=startAt.toISOString();cached.end_at=endAt.toISOString();}
  closeChangeDateModal();render();
  alert(data?.email_sent?'Termin zmieniony. Wysłano e-mail do klienta.':'Termin zmieniony, ale e-mail nie został wysłany.');
 }catch(error){status.textContent='Nie udało się zmienić terminu: '+(error.message||error);}
 finally{button.disabled=false;button.textContent='Zapisz nowy termin';}
}
function closeManualOrder(){
 $('wf-manual-modal').classList.add('hidden');
 $('wf-manual-form').reset();
 window.__wfManualDatePickers?.refresh();
 $('wf-manual-status').textContent='';
}
async function getManualOrderErrorMessage(error){
 const response=error?.context;
 let payload=null;
 if(response&&typeof response.clone==='function'){
  try{
   payload=await response.clone().json();
  }catch{
   try{
    const responseText=await response.clone().text();
    payload=JSON.parse(responseText);
   }catch{}
  }
 }
 const code=String(payload?.code||payload?.error_code||'');
 const messages={
  PRODUCT_UNAVAILABLE:'Ten produkt jest obecnie nieaktywny lub niedostępny w ofercie. Wybierz inny produkt albo aktywuj go w katalogu.',
  RENTAL_ALREADY_RESERVED:'Ten produkt jest już zarezerwowany w wybranym terminie. Nie dodano drugiego zamówienia. Wybierz inny termin albo sprawdź istniejące zgłoszenie w Centrum obsługi.',
  PRODUCT_BLOCKED:'Ten produkt ma blokadę w wybranym okresie. Zmień termin albo sprawdź blokady w zakładce „Zarządzanie zasobami”.',
  GLOBAL_CLOSURE:'Odbiór lub zwrot przypada na dzień, w którym DIAGRENT jest nieczynny. Wybierz inny termin lub zmień blokadę urlopową.',
  CALENDAR_BLOCKED:'Wybrany termin koliduje z blokadą kalendarza lub dniem zamknięcia DIAGRENT. Sprawdź blokady i wybierz inny termin.',
  RENTAL_UNAVAILABLE:'Wybrany termin jest niedostępny. Sprawdź kalendarz wynajmów i blokady produktu.',
  DUPLICATE_SUBMISSION:'To zamówienie zostało już zapisane. Odśwież Centrum obsługi i sprawdź listę zgłoszeń, aby uniknąć dodania go ponownie.',
  PICKUP_LOCATION_UNAVAILABLE:'Wybrana lokalizacja odbioru jest nieaktywna lub została usunięta. Wybierz inną lokalizację.',
  INTERNAL_ERROR:'Wystąpił błąd podczas zapisywania zamówienia. Spróbuj ponownie. Jeśli problem się powtórzy, sprawdź logi Edge Function.'
 };
 if(messages[code])return messages[code];
 if(typeof payload?.error==='string'&&payload.error.trim())return payload.error.trim();
 const status=Number(response?.status||error?.status||0);
 if(status===409)return 'Nie można dodać zamówienia, ponieważ produkt jest już zarezerwowany lub zablokowany w wybranym terminie. Sprawdź kalendarz i wybierz inny termin.';
 if(status===401||status===403)return 'Sesja administratora wygasła lub konto nie ma uprawnień do tej operacji. Zaloguj się ponownie.';
 const raw=String(error?.message||error||'');
 if(/edge function returned a non-2xx status code/i.test(raw))return 'Serwer odrzucił zamówienie, ale nie zwrócił szczegółów. Sprawdź dostępność produktu i spróbuj ponownie.';
 return raw||'Nie udało się dodać zamówienia. Sprawdź dane i spróbuj ponownie.';
}

async function submitManualOrder(event){
 event.preventDefault();
 const form=$('wf-manual-form'),btn=$('wf-manual-submit'),status=$('wf-manual-status');
 const data=new FormData(form);
 const startAt=new Date(data.get('start_at')),endAt=new Date(data.get('end_at'));
 if(!Number.isFinite(startAt.getTime())||!Number.isFinite(endAt.getTime())||endAt<=startAt){status.textContent='Podaj prawidłowy okres wynajmu.';return;}
 const payload={
  product_id:String(data.get('product_id')||''),
  first_name:String(data.get('first_name')||'').trim(),
  last_name:String(data.get('last_name')||'').trim(),
  phone:String(data.get('phone')||'').trim(),
  email:String(data.get('email')||'').trim(),
  street:String(data.get('street')||'').trim(),
  house_number:String(data.get('house_number')||'').trim(),
  apartment_number:String(data.get('apartment_number')||'').trim(),
  city:String(data.get('city')||'').trim(),
  start_at:startAt.toISOString(),
  end_at:endAt.toISOString(),
  notes:String(data.get('notes')||'').trim(),
  coupon_code:String(data.get('coupon_code')||'').trim(),
  pickup_location_id:String(data.get('pickup_location_id')||''),
  pickup_place:String(data.get('pickup_place')||'').trim(),
  total_price:String(data.get('total_price')||''),
  deposit:String(data.get('deposit')||''),
  selected_addons:getManualAddonSelections().map(addon=>({id:addon.id,quantity:addon.quantity}))
 };
 btn.disabled=true;btn.textContent='Zapisywanie…';status.textContent='Weryfikowanie danych i dostępności…';
 try{
  const {data:result,error}=await window.diagrentSupabase.functions.invoke('admin-create-manual-rental',{body:payload});
  if(error)throw error;
  if(!result?.success)throw new Error(result?.error||'Nie udało się dodać zamówienia.');
  window.DiagRENTRefreshWorkflowCalendarAvailability?.();
  closeManualOrder();
  filter='all';$('wf-filters').querySelectorAll('button').forEach(z=>z.classList.toggle('selected',z.dataset.filter==='all'));
  $('refresh-rentals')?.click();
  setTimeout(()=>{render();},1000);
  alert('Dodano zamówienie ręcznie. Możesz kontynuować jego obsługę w Centrum obsługi.');
 }catch(error){status.textContent=await getManualOrderErrorMessage(error);}
 finally{btn.disabled=false;btn.textContent='Dodaj zamówienie';}
}

function findButton(selector,id){return [...document.querySelectorAll(selector)].find(b=>b.dataset.rental===id||b.dataset.contract===id||b.dataset.protocol===id||b.dataset.archive===id||b.dataset.customerDetails===id||b.dataset.savePayment===id);}
async function openInvoiceModal(x){
 if(!x)return;
 invoiceRentalId=String(x.id);
 const modal=$('wf-invoice-modal'),status=$('wf-invoice-status'),submit=$('wf-invoice-submit');
 $('wf-invoice-form').reset();
 $('wf-invoice-buyer-name').value=[x.first_name,x.last_name].filter(Boolean).join(' ');
 const street=[x.street,[x.house_number,x.apartment_number].filter(Boolean).join('/')].filter(Boolean).join(' ');
 $('wf-invoice-buyer-address').value=street+(x.city?', '+x.city:'');
 $('wf-invoice-buyer-nip').value='';
 $('wf-invoice-b2b').style.display=x.customer_type==='business'?'block':'none';
 $('wf-invoice-b2b-confirm').checked=false;
 $('wf-invoice-buyer-nip').required=x.customer_type==='business';
 for(const id of ['wf-invoice-buyer-name','wf-invoice-buyer-address','wf-invoice-buyer-nip'])$(id).readOnly=false;
 submit.textContent='Wystaw i otwórz fakturę';
 status.textContent='Wczytuję dane nabywcy…';
 modal.classList.remove('hidden');
 try{
  const db=window.diagrentSupabase;
  const saved=await db.from('rental_invoices').select('invoice_number,buyer_name,buyer_address,buyer_nip').eq('inquiry_id',x.id).maybeSingle();
  if(saved.error)throw saved.error;
  if(saved.data){
   $('wf-invoice-buyer-name').value=saved.data.buyer_name||'';
   $('wf-invoice-buyer-address').value=saved.data.buyer_address||'';
   $('wf-invoice-buyer-nip').value=saved.data.buyer_nip||'';
   for(const id of ['wf-invoice-buyer-name','wf-invoice-buyer-address','wf-invoice-buyer-nip'])$(id).readOnly=true;
   status.textContent='Faktura '+saved.data.invoice_number+' jest już wystawiona. Kliknij, aby otworzyć ten sam dokument ponownie.';
   submit.textContent='Otwórz fakturę ponownie';
   return;
  }
  const emailKey=x.email?.trim()?('email:'+x.email.trim().toLowerCase()):'';
  const phoneKey=x.phone?('phone:'+String(x.phone).replace(/\\D/g,'')):'';
  let details=null;
  if(emailKey){const r=await db.from('rental_customer_details').select('full_name,postal_address,tax_id').eq('customer_key',emailKey).maybeSingle();if(r.error)throw r.error;details=r.data;}
  if(!details&&phoneKey){const r=await db.from('rental_customer_details').select('full_name,postal_address,tax_id').eq('customer_key',phoneKey).maybeSingle();if(r.error)throw r.error;details=r.data;}
  if(details?.full_name)$('wf-invoice-buyer-name').value=details.full_name;
  if(details?.postal_address&&!$('wf-invoice-buyer-address').value)$('wf-invoice-buyer-address').value=details.postal_address;
  $('wf-invoice-buyer-nip').value=details?.tax_id||'';
  status.textContent=x.customer_type==='business'?'Uzupełnij dane firmy. Dla B2B wymagany jest NIP nabywcy; od 2027 r. standardowo wystawiaj fakturę w KSeF.':'Sprawdź dane nabywcy. Faktura dla osoby prywatnej nie wymaga NIP-u.';
 }catch(error){status.textContent='Nie udało się wczytać danych: '+String(error?.message||error);}
}
async function submitInvoiceForm(event){
 event.preventDefault();
 const x=rows().find(item=>String(item.id)===String(invoiceRentalId));
 if(!x){$('wf-invoice-status').textContent='Nie znaleziono wybranego wynajmu. Wybierz go ponownie.';return;}
 const buyer={name:$('wf-invoice-buyer-name').value.trim(),address:$('wf-invoice-buyer-address').value.trim(),nip:$('wf-invoice-buyer-nip').value.trim(),b2bConfirmed:$('wf-invoice-b2b-confirm').checked};
 if(!buyer.name||!buyer.address){$('wf-invoice-status').textContent='Uzupełnij nazwę nabywcy i adres.';return;}
 if(x.customer_type==='business'&&!buyer.nip){$('wf-invoice-status').textContent='Dla nabywcy firmowego wymagany jest NIP.';return;}
 if(x.customer_type==='business'&&!buyer.b2bConfirmed){$('wf-invoice-status').textContent='Potwierdź warunek wystawienia poza KSeF albo anuluj.';return;}
 const win=window.open('','_blank');
 if(!win){$('wf-invoice-status').textContent='Przeglądarka zablokowała nowe okno. Zezwól na wyskakujące okna dla panelu DIAGRENT.';return;}
 win.document.write('<!doctype html><meta charset="utf-8"><title>Przygotowywanie faktury</title><p style="font:16px Arial;padding:24px">Przygotowywanie faktury…</p>');
 const button=$('wf-invoice-submit'),status=$('wf-invoice-status');
 button.disabled=true;button.textContent='Wystawianie faktury…';status.textContent='Zapisuję dokument i przygotowuję podgląd…';
 try{
  await issueOrPrintRentalInvoice(x,buyer,win);
  $('wf-invoice-modal').classList.add('hidden');invoiceRentalId=null;
 }catch(error){
  try{win.close();}catch(_){}
  status.textContent='Nie udało się wystawić faktury: '+String(error?.message||error)+'. Dokument nie został wysłany e-mailem.';
 }finally{
  button.disabled=false;
  if(!$('wf-invoice-modal').classList.contains('hidden'))button.textContent='Wystaw i otwórz fakturę';
 }
}
async function issueOrPrintRentalInvoice(x,buyer,win){
 const db=window.diagrentSupabase;
 const saved=await db.from('rental_invoices').select('*').eq('inquiry_id',x.id).maybeSingle();
 if(saved.error)throw saved.error;
 let invoice=saved.data;
 if(!invoice){
  const paymentCheck=await db.from('rental_inquiries').select('payment_method,payment_amount,payment_date,payment_recorded_at,customer_type').eq('id',x.id).maybeSingle();
  if(paymentCheck.error)throw paymentCheck.error;
  const payment=paymentCheck.data;
  if(!payment?.payment_recorded_at||!payment?.payment_date||!payment?.payment_method)throw new Error('Rozliczenie nie jest zapisane w rekordzie wynajmu. Zamknij ten formularz, zapisz rozliczenie przyciskiem „Zapisz rozliczenie” i spróbuj ponownie.');
  if(Number(payment.payment_amount||0)<=0)throw new Error('Kwota otrzymana musi być większa od 0 zł, aby wystawić fakturę.');
  const result=await db.rpc('issue_rental_invoice',{p_inquiry_id:x.id,p_buyer_name:buyer.name,p_buyer_address:buyer.address,p_buyer_nip:buyer.nip||null,p_b2b_offline_confirmed:buyer.b2bConfirmed});
  if(result.error)throw result.error;
  if(result.data?.error)throw new Error(result.data.error);
  invoice=result.data?.invoice||result.data;
 }
 if(!invoice?.invoice_number)throw new Error('Nie udało się odczytać danych wystawionej faktury.');
 const e=s=>String(s??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const m=n=>Number(n||0).toLocaleString('pl-PL',{style:'currency',currency:'PLN'});
 const d=s=>s?new Date(s+'T12:00:00').toLocaleDateString('pl-PL'):'—';
 const {data:rentalSnapshot,error:rentalSnapshotError}=await db.from('rental_inquiries').select('selected_addons').eq('id',x.id).maybeSingle();
 if(rentalSnapshotError)throw rentalSnapshotError;
 const selectedAddons=(Array.isArray(rentalSnapshot?.selected_addons)?rentalSnapshot.selected_addons:[])
  .map(addon=>{
   const quantity=Math.floor(Number(addon?.quantity||0));
   const unitPrice=Number(addon?.unit_price||0);
   const savedTotal=Number(addon?.total_price);
   const totalPrice=Number.isFinite(savedTotal)?savedTotal:unitPrice*quantity;
   if(!addon||!String(addon.name||'').trim()||!Number.isSafeInteger(quantity)||quantity<1||!Number.isFinite(unitPrice)||unitPrice<0||!Number.isFinite(totalPrice)||totalPrice<0)return null;
   return {name:String(addon.name),description:String(addon.description||''),quantity,unitPrice,totalPrice};
  }).filter(Boolean);
 const addonsGross=selectedAddons.reduce((sum,addon)=>sum+addon.totalPrice,0);
 const rentalGross=Math.max(0,Math.round((Number(invoice.gross_amount||0)-addonsGross)*100)/100);
 const invoiceRows=[
  '<tr><td>1</td><td><b>Wynajem: '+e(invoice.product_name)+'</b>'+(invoice.product_serial_number?'<br><span class="sub">Nr seryjny: '+e(invoice.product_serial_number)+'</span>':'')+'</td><td>'+e(d(invoice.service_from))+' – '+e(d(invoice.service_to))+'</td><td>'+e(invoice.service_days)+' dni</td><td>'+e(m(rentalGross))+'</td></tr>',
  ...selectedAddons.map((addon,index)=>'<tr><td>'+(index+2)+'</td><td><b>'+e(addon.name)+'</b>'+'<br><span class="sub">Cena za sztukę: '+e(m(addon.unitPrice))+'</span></td><td>Jednorazowo do wynajmu</td><td>'+e(addon.quantity)+' szt.</td><td>'+e(m(addon.totalPrice))+'</td></tr>')
 ].join('');
 const page='<!doctype html><html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Faktura '+e(invoice.invoice_number)+'</title><style>@page{size:A4;margin:16mm}*{box-sizing:border-box}body{margin:0;color:#20242a;font:11px/1.5 Arial,sans-serif}.sheet{width:180mm;margin:0 auto}.top{display:flex;justify-content:space-between;border-bottom:4px solid #e98a36;padding-bottom:16px}.brand{font-size:25px;font-weight:900;letter-spacing:1.4px}.sub{color:#68717c;font-size:10px}.number{text-align:right}.number strong{font-size:20px;display:block}.number span{color:#68717c}.order-ref{display:inline-block;margin-top:8px;padding:5px 8px;border:1px solid #f0d2b5;border-radius:5px;background:#fff7ef;color:#8d4b18!important;font-weight:700}.parties{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:22px 0}.party{padding:13px;border:1px solid #e0e4e8;border-radius:8px;min-height:100px}.party small{display:block;color:#727b85;text-transform:uppercase;letter-spacing:1px;font-size:9px;font-weight:bold;margin-bottom:7px}.party b{display:block;font-size:13px;margin-bottom:4px}.party p{margin:2px 0;color:#454d56}.section-title{font-size:12px;font-weight:bold;margin:22px 0 8px}table{width:100%;border-collapse:collapse}th{background:#f3f5f7;color:#4b5560;font-size:9px;text-transform:uppercase;text-align:left}td,th{padding:10px 9px;border-bottom:1px solid #e2e6ea;vertical-align:top}td:last-child,th:last-child{text-align:right}.summary{width:310px;margin:18px 0 0 auto}.summary td{border:0;padding:5px 8px}.summary tr.total td{border-top:2px solid #252b32;font-size:16px;font-weight:bold;padding-top:10px}.vat{margin-top:16px;padding:10px 12px;border:1px solid #dfe4e8;border-radius:7px;background:#fafbfc;color:#424b55}.foot{margin-top:35px;padding-top:10px;border-top:1px solid #e1e4e8;color:#737b84;font-size:9px;display:flex;justify-content:space-between}.print-actions{margin:0 auto 15px;display:flex;justify-content:center}.print-actions button{border:0;border-radius:6px;padding:10px 16px;background:#e98a36;color:white;font-weight:bold}@media print{.print-actions{display:none}}</style></head><body><div class="print-actions"><button onclick="window.print()">Drukuj / Zapisz jako PDF</button></div><main class="sheet"><header class="top"><div><div class="brand">DIAGRENT</div><div class="sub">Wynajem sprzętu</div></div><div class="number"><strong>FAKTURA</strong><span>Nr '+e(invoice.invoice_number)+'</span><br><span>Data wystawienia: '+e(d(invoice.issued_on))+'</span><div class="order-ref">Numer zamówienia: '+e(x.order_number||'—')+'</div></div></header><section class="parties"><div class="party"><small>Sprzedawca</small><b>'+e(invoice.seller_name)+'</b><p>'+e(invoice.seller_address)+'</p>'+(invoice.seller_tax_id?'<p>NIP: '+e(invoice.seller_tax_id)+'</p>':'')+'<p>'+e(invoice.seller_email||'')+'</p><p>'+e(invoice.seller_phone||'')+'</p></div><div class="party"><small>Nabywca</small><b>'+e(invoice.buyer_name)+'</b><p>'+e(invoice.buyer_address)+'</p>'+(invoice.buyer_nip?'<p>NIP: '+e(invoice.buyer_nip)+'</p>':'')+'</div></section><div class="section-title">Przedmiot faktury</div><table><thead><tr><th>Lp.</th><th>Nazwa usługi</th><th>Okres wykonania</th><th>Ilość</th><th>Wartość</th></tr></thead><tbody>'+invoiceRows+'</tbody></table><table class="summary"><tr><td>Wartość netto</td><td>'+e(m(invoice.net_amount))+'</td></tr><tr><td>VAT</td><td>zw.</td></tr><tr class="total"><td>Do zapłaty</td><td>'+e(m(invoice.gross_amount))+'</td></tr><tr><td>Zapłacono</td><td>'+e(m(invoice.amount_paid))+'</td></tr><tr><td>Pozostało</td><td>'+e(m(Math.max(0,Number(invoice.gross_amount)-Number(invoice.amount_paid))))+'</td></tr></table><div class="vat"><b>Zwolnienie z VAT</b><br>'+e(invoice.vat_exemption_basis)+'</div><div class="vat"><b>Informacja dodatkowa</b><br>Kaucja zwrotna: '+e(m(invoice.deposit_amount))+' — nie jest częścią wartości sprzedaży na tej fakturze.<br>Forma płatności: '+e(invoice.payment_method||'—')+' · Data płatności: '+e(d(invoice.payment_date))+'</div><footer class="foot"><span>Dokument wystawiony przez DIAGRENT</span><span>Strona 1 z 1</span></footer></main></body></html>';
 win.document.open();win.document.write(page);win.document.close();
}

async function saveWorkflowPayment(x,button){
 if(!x)return;
 const method=$('wf-pay-method')?.value||'';
 const customerType=$('wf-pay-customer')?.value||'consumer';
 const amount=Number($('wf-pay-amount')?.value||0);
 const paymentDate=$('wf-pay-date')?.value||null;
 if(!method){paymentFeedback={id:String(x.id),text:'Wybierz formę płatności.',kind:'warning'};render();return;}
 if(!Number.isFinite(amount)||amount<0){paymentFeedback={id:String(x.id),text:'Kwota otrzymana musi być prawidłową liczbą nieujemną.',kind:'warning'};render();return;}
 if(amount>0&&!paymentDate){paymentFeedback={id:String(x.id),text:'Wpisz datę otrzymania płatności.',kind:'warning'};render();return;}
 const oldLabel=button?.textContent||'Zapisz rozliczenie';
 if(button){button.disabled=true;button.textContent='Zapisywanie…';}
 paymentFeedback={id:String(x.id),text:'Zapisywanie rozliczenia w bazie…',kind:'warning'};
 try{
  const {data:saved,error}=await window.diagrentSupabase.rpc('save_rental_payment',{
   p_inquiry_id:x.id,
   p_payment_method:method,
   p_payment_amount:amount,
   p_payment_date:paymentDate,
   p_customer_type:customerType
  });
  if(error)throw error;
  if(!saved?.payment_recorded_at||String(saved.id)!==String(x.id))throw new Error('Baza nie potwierdziła zapisu rozliczenia. Odśwież dane i spróbuj ponownie.');
  Object.assign(x,saved);
  const cached=rows().find(item=>String(item.id)===String(x.id));
  if(cached)Object.assign(cached,saved);

  if(saved.ledger_saved!==true)throw new Error('Baza nie potwierdziła atomowego zapisu ewidencji sprzedaży.');
  paymentFeedback={
   id:String(x.id),
   text:'✓ Rozliczenie i wpis w ewidencji zostały zapisane w bazie DIAGRENT.',
   kind:'success'
  };
  expandedPaymentId=String(x.id);
  window.dispatchEvent(new CustomEvent('diagrent:payment-recorded',{
   detail:{id:x.id,payment_method:method,payment_amount:amount,payment_date:paymentDate,customer_type:customerType,payment_recorded_at:saved.payment_recorded_at}
  }));
  window.dispatchEvent(new CustomEvent('diagrent:rentals-updated'));
  render();
 }catch(error){
  paymentFeedback={id:String(x.id),text:'Nie udało się zapisać rozliczenia: '+String(error?.message||error),kind:'warning'};
  expandedPaymentId=String(x.id);
  render();
 }finally{
  if(button?.isConnected){button.disabled=false;button.textContent=oldLabel;}
 }
}

async function action(e){
 const b=e.target.closest('[data-action]');if(!b)return;const id=b.dataset.id,x=rows().find(r=>String(r.id)===id);if(!x)return;
 const run=(selector)=>{const target=findButton(selector,id);if(!target){alert('Nie znaleziono akcji w panelu. Odśwież dane i spróbuj ponownie.');return false;}target.click();return true;};
 switch(b.dataset.action){
 case 'save-pickup-location':{
  const locationId=$('wf-pickup-select')?.value||null;
  const selectedLocation=(window.__diagrentPickupLocations||[]).find(l=>String(l.id)===String(locationId||''));
  const place=selectedLocation?.address||$('wf-pickup-place')?.value.trim()||'';
  if(locationId&&!selectedLocation){alert('Nie udało się odnaleźć wybranej lokalizacji. Odśwież Centrum obsługi i spróbuj ponownie.');break;}
  if(!place){alert('Wybierz lokalizację albo wpisz własne miejsce odbioru.');break;}
  b.disabled=true;b.textContent='Zapisywanie…';
  try{
   const {data:{session},error:sessionError}=await window.diagrentSupabase.auth.getSession();
   if(sessionError)throw sessionError;
   if(!session?.access_token)throw new Error('Sesja administratora wygasła. Zaloguj się ponownie.');
   const {data,error}=await window.diagrentSupabase.functions.invoke('confirm-rental',{
    body:{inquiry_id:id,action:'save_pickup_location',pickup_location_id:locationId,pickup_place:place},
    headers:{Authorization:'Bearer '+session.access_token}
   });
   if(error)throw error;
   if(data?.error||!data?.success)throw new Error(data?.error||'Nie udało się zapisać miejsca odbioru.');
   x.pickup_location_id=data.pickup_location_id??null;
   x.pickup_place=data.pickup_place||place;
   alert('Zapisano miejsce odbioru. Dokumenty będą korzystały z tego adresu.');
   render();
  }catch(err){alert('Nie udało się zmienić lokalizacji: '+(err.message||err));b.disabled=false;b.textContent='Zapisz miejsce odbioru';}
  break;
 }
 case 'change-date':{openChangeDateModal(x);break;}
 case 'confirm-vacation-override':{
  if(!canOverrideGlobalVacation(x)){alert('Nie można zastosować wyjątku. Termin musi kolidować wyłącznie z globalnym urlopem DIAGRENT i nie może nachodzić na inny potwierdzony wynajem.');break;}
  const d=availabilityData(x);
  const vacationReasons=[...new Set(d.blocked.map(block=>String(block.reason||'Urlop DIAGRENT')))].join(', ');
  const locationId=$('wf-pickup-select')?.value||null;
  const selectedLocation=(window.__diagrentPickupLocations||[]).find(location=>String(location.id)===String(locationId||''));
  const place=selectedLocation?.address||$('wf-pickup-place')?.value.trim()||'';
  if(locationId&&!selectedLocation){alert('Nie udało się odnaleźć wybranej lokalizacji. Odśwież Centrum obsługi i spróbuj ponownie.');break;}
  if(!place){alert('Wybierz lokalizację albo wpisz adres miejsca odbioru przed potwierdzeniem wynajmu.');break;}
  if(!confirm('To zgłoszenie koliduje z globalną blokadą: '+vacationReasons+'. Czy chcesz zatwierdzić ten jeden wynajem jako wyjątek? Blokada urlopowa pozostanie aktywna dla pozostałych klientów.'))break;
  if(typeof window.DiagrentChangeRentalStatus!=='function'){alert('Nie udało się uruchomić potwierdzania wynajmu. Odśwież panel i spróbuj ponownie.');break;}
  await window.DiagrentChangeRentalStatus(id,'confirmed',b,{pickup_location_id:locationId,pickup_place:place,allow_global_vacation_override:true});
  break;
 }
 case 'confirm':{
  if(availabilityBlocked(x)){alert('Nie można zatwierdzić wynajmu: sprzęt jest zajęty lub zablokowany w tym terminie.');break;}
  const locationId=$('wf-pickup-select')?.value||null;
  const selectedLocation=(window.__diagrentPickupLocations||[]).find(location=>String(location.id)===String(locationId||''));
  const place=selectedLocation?.address||$('wf-pickup-place')?.value.trim()||'';
  if(locationId&&!selectedLocation){alert('Nie udało się odnaleźć wybranej lokalizacji. Odśwież Centrum obsługi i spróbuj ponownie.');break;}
  if(!place){alert('Wybierz lokalizację albo wpisz adres miejsca odbioru przed potwierdzeniem wynajmu.');break;}
  if(!confirm('Zapisać wybrane miejsce odbioru, zatwierdzić wynajem i wysłać klientowi wiadomość e-mail?'))break;
  if(typeof window.DiagrentChangeRentalStatus!=='function'){alert('Nie udało się uruchomić potwierdzania wynajmu. Odśwież panel i spróbuj ponownie.');break;}
  await window.DiagrentChangeRentalStatus(id,'confirmed',b,{pickup_location_id:locationId,pickup_place:place});
  break;
 }
 case 'reject':if(confirm('Odrzucić to zgłoszenie?'))run('[data-rental][data-status="rejected"]');break;
 case 'contract':if(typeof window.DiagrentOpenRentalDocument==='function')window.DiagrentOpenRentalDocument(id,'contract');else alert('Nie udało się otworzyć archiwum PDF. Odśwież panel i spróbuj ponownie.');break;
 case 'protocol':if(typeof window.DiagrentOpenRentalDocument==='function')window.DiagrentOpenRentalDocument(id,'protocol');else alert('Nie udało się otworzyć archiwum PDF. Odśwież panel i spróbuj ponownie.');break;
 case 'regenerate-contract':if(typeof window.DiagrentRegenerateRentalDocument==='function')await window.DiagrentRegenerateRentalDocument(id,'contract',b);else alert('Nie udało się uruchomić aktualizacji umowy. Odśwież panel i spróbuj ponownie.');break;
 case 'regenerate-protocol':if(typeof window.DiagrentRegenerateRentalDocument==='function')await window.DiagrentRegenerateRentalDocument(id,'protocol',b);else alert('Nie udało się uruchomić aktualizacji protokołu. Odśwież panel i spróbuj ponownie.');break;
 case 'archive':run('[data-archive]');break;
 case 'customer':run('[data-customer-details]');break;
 case 'calendar':{const nav=document.querySelector('[data-tab="calendar"]');nav?.click();break;}
 case 'focus-payment':{expandedPaymentId=expandedPaymentId===String(id)?null:String(id);render();if(expandedPaymentId){setTimeout(()=>{const p=$('wf-pay-amount');p?.scrollIntoView({behavior:'smooth',block:'center'});p?.focus();},30);}break;}
 case 'complete':if(confirm('Potwierdzasz, że sprzęt został fizycznie przyjęty z powrotem i sprawdzono jego stan?'))run('[data-rental][data-status="completed"]');break;
 case 'cancel':if(x.status!=='confirmed')break;if(confirm('Anulować to zlecenie? Jego status zostanie zmieniony na „Anulowane”.')){if(typeof window.DiagrentChangeRentalStatus!=='function'){alert('Nie udało się uruchomić zmiany statusu. Odśwież panel i spróbuj ponownie.');break;}await window.DiagrentChangeRentalStatus(id,'cancelled',b);}break;
 case 'save-payment':{await saveWorkflowPayment(x,b);break;}
 case 'mark-test':{
  if(x.is_test===true)break;
  if(!confirm('Oznaczyć zgłoszenie jako TESTOWE? Po 24 godzinach system automatycznie usunie zgłoszenie, niewspółdzielone dane klienta, dokumenty, archiwum i powiązane wpisy. Test nie będzie blokował dostępności sprzętu ani statystyk.'))break;
  const oldLabel=b.textContent;b.disabled=true;b.textContent='Oznaczanie…';
  try{
   const {data,error}=await window.diagrentSupabase.rpc('admin_set_rental_test',{p_inquiry_id:id,p_is_test:true});
   if(error)throw error;
   if(!data?.success)throw new Error(data?.error||'Nie udało się oznaczyć zgłoszenia.');
   Object.assign(x,{is_test:true,test_marked_at:data.test_marked_at,test_expires_at:data.test_expires_at,test_marked_by:data.test_marked_by});
   filter='test';$('wf-filters').querySelectorAll('button').forEach(button=>button.classList.toggle('selected',button.dataset.filter==='test'));
   selectedId=id;render();
  }catch(error){alert('Nie udało się oznaczyć zgłoszenia: '+(error?.message||error));b.disabled=false;b.textContent=oldLabel;}
  break;
 }
 case 'unmark-test':{
  if(x.is_test!==true)break;
  if(!confirm('Cofnąć oznaczenie TEST? Automatyczne usunięcie po 24 godzinach nie będzie już dotyczyć tego zgłoszenia.'))break;
  const oldLabel=b.textContent;b.disabled=true;b.textContent='Zapisywanie…';
  try{
   const {data,error}=await window.diagrentSupabase.rpc('admin_set_rental_test',{p_inquiry_id:id,p_is_test:false});
   if(error)throw error;
   if(!data?.success)throw new Error(data?.error||'Nie udało się cofnąć oznaczenia.');
   Object.assign(x,{is_test:false,test_marked_at:null,test_expires_at:null,test_marked_by:null});
   filter=['pending','confirmed'].includes(x.status)?'all':x.status;
   $('wf-filters').querySelectorAll('button').forEach(button=>button.classList.toggle('selected',button.dataset.filter===filter));
   selectedId=id;render();
  }catch(error){alert('Nie udało się cofnąć oznaczenia: '+(error?.message||error));b.disabled=false;b.textContent=oldLabel;}
  break;
 }
 }
 setTimeout(render,800);
}
document.addEventListener('change',event=>{
 if(event.target?.id==='wf-pickup-select'){
  const option=event.target.selectedOptions?.[0];
  const input=$('wf-pickup-place');
  if(input)input.value=option?.dataset.address||'';
 }
 if(event.target?.id==='wf-manual-pickup'){
  const option=event.target.selectedOptions?.[0];
  const input=$('wf-manual-pickup-place');
  if(input&&event.target.value)input.value=option?.dataset.address||'';
  else if(input)input.value='';
 }
});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();