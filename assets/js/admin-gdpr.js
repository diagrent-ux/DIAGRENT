(()=>{'use strict';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let lastMatches=null,requestCache=[];
const status=(message,error=false)=>{const el=$('gdpr-status');if(el){el.textContent=message;el.style.color=error?'#a33b2c':'';}};
async function invoke(action,extra={}){const {data,error}=await window.diagrentSupabase.functions.invoke('gdpr-erasure',{body:{action,...extra}});if(error)throw error;if(data?.error)throw new Error(data.error);return data;}
function identity(){return {name:$('gdpr-name').value.trim(),email:$('gdpr-email').value.trim(),phone:$('gdpr-phone').value.trim()};}
function renderMatches(data){
 const root=$('gdpr-preview');root.classList.remove('hidden');
 const rentals=data.matches?.rentals||[],services=data.matches?.services||[];
 root.innerHTML='<b>Wyniki wyszukiwania</b><p>Wynajmy: <b>'+rentals.length+'</b> · Zapytania o usługi: <b>'+services.length+'</b></p>'+
 (rentals.length?'<h4>Wynajmy</h4>'+rentals.map(r=>'<div style="padding:9px 0;border-top:1px solid #eadfd2"><b>'+esc(r.order_number||r.id)+'</b> · '+esc(r.customer)+'<br><small>Status: '+esc(r.status)+' · '+esc(new Date(r.created_at).toLocaleDateString('pl-PL'))+'</small><br>'+(r.protected?'<span style="color:#9a5a16;font-weight:700">Wymaga zachowania dokumentacji</span><ul>'+r.reasons.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':'<span style="color:#27633b;font-weight:700">Możliwe usunięcie rekordu i plików po weryfikacji tożsamości</span>')+'</div>').join(''):'<p>Nie znaleziono wynajmów.</p>')+
 (services.length?'<h4>Zapytania o usługi</h4>'+services.map(s=>'<div style="padding:8px 0;border-top:1px solid #eadfd2">'+esc([s.first_name,s.last_name].filter(Boolean).join(' '))+' · '+esc(s.status)+' · załączniki: '+((s.attachment_paths||[]).length)+'</div>').join(''):'<p>Nie znaleziono zapytań o usługi.</p>')+
 '<p class="muted">Podgląd nie usuwa ani nie zmienia danych. Aktywne wynajmy, umowy, protokoły i dokumenty księgowe są chronione.</p>';
}
async function search(){
 const who=identity();if(!who.email&&!who.phone){status('Wpisz adres e-mail lub numer telefonu.',true);return;}
 const button=$('gdpr-search');button.disabled=true;status('Wyszukiwanie powiązanych danych…');
 try{lastMatches=await invoke('search',who);renderMatches(lastMatches);$('gdpr-create').disabled=false;status('Wyszukiwanie zakończone. Sprawdź podgląd przed rejestracją wniosku.');}
 catch(e){lastMatches=null;$('gdpr-create').disabled=true;status('Nie udało się wyszukać danych: '+(e.message||e),true);}
 finally{button.disabled=false;}
}
async function create(){
 if(!lastMatches)return;
 const who=identity();if(!who.email&&!who.phone)return;
 const button=$('gdpr-create');button.disabled=true;status('Rejestrowanie wniosku…');
 try{const result=await invoke('create',who);status('Zarejestrowano wniosek. Termin odpowiedzi: '+new Date(result.request.due_at).toLocaleDateString('pl-PL')+'.');lastMatches=null;$('gdpr-create').disabled=true;await loadRequests();}
 catch(e){status('Nie udało się zarejestrować wniosku: '+(e.message||e),true);button.disabled=false;}
}
const statusLabel=s=>({received:'Otrzymany',verified:'Zweryfikowana tożsamość',completed:'Zrealizowany',partially_completed:'Częściowo zrealizowany',refused:'Odmowa'})[s]||s;
function renderRequests(){
 const body=$('gdpr-requests');if(!body)return;body.replaceChildren();
 if(!requestCache.length){body.innerHTML='<tr><td colspan="6">Brak wniosków.</td></tr>';return;}
 for(const r of requestCache){
  const summary=r.actions_summary||{};
  const range=summary.deleted_rentals||summary.anonymized_rentals||summary.deleted_service_inquiries
   ?'Usunięte: '+(summary.deleted_rentals||0)+' wynajmy, anonimizacja: '+(summary.anonymized_rentals||0)+', usługi: '+(summary.deleted_service_inquiries||0)
   :'Oczekuje na obsługę';
  const tr=document.createElement('tr');
  tr.innerHTML='<td>'+esc(new Date(r.received_at).toLocaleDateString('pl-PL'))+'</td><td>'+esc(r.subject_name||'Dane kontaktowe chronione')+'<br><small>'+esc(r.subject_email||'')+' '+esc(r.subject_phone||'')+'</small></td><td>'+esc(new Date(r.due_at).toLocaleDateString('pl-PL'))+'</td><td><span class="pill">'+esc(statusLabel(r.status))+'</span></td><td>'+esc(range)+'</td><td><div class="actions">'+(r.status==='received'?'<button class="btn small secondary" data-gdpr-verify="'+esc(r.id)+'">Potwierdź tożsamość</button>':'')+(r.status==='verified'?'<button class="btn small" data-gdpr-select="'+esc(r.id)+'">Wybierz do realizacji</button>':'')+'</div></td>';
  body.appendChild(tr);
 }
 body.querySelectorAll('[data-gdpr-verify]').forEach(b=>b.onclick=()=>verify(b.dataset.gdprVerify,b));
 body.querySelectorAll('[data-gdpr-select]').forEach(b=>b.onclick=()=>{$('gdpr-execute-id').value=b.dataset.gdprSelect;$('gdpr-execute').disabled=false;$('gdpr-confirmation').value='';$('gdpr-execute-status').textContent='Wpisz potwierdzenie „USUWAM DANE”, aby wykonać operację.';});
}
async function verify(id,button){
 if(!confirm('Czy zweryfikowałeś tożsamość klienta niezależnym kanałem, np. odpowiadając na wiadomość z adresu użytego w zamówieniu?'))return;
 button.disabled=true;
 try{await invoke('verify',{request_id:id});await loadRequests();$('gdpr-execute-status').textContent='Tożsamość potwierdzona. Wybierz wniosek do realizacji.';}
 catch(e){alert('Nie udało się zweryfikować wniosku: '+(e.message||e));button.disabled=false;}
}
async function loadRequests(){
 const body=$('gdpr-requests');if(body)body.innerHTML='<tr><td colspan="6">Wczytywanie…</td></tr>';
 try{const result=await invoke('list');requestCache=result.requests||[];renderRequests();}
 catch(e){if(body)body.innerHTML='<tr><td colspan="6">Błąd: '+esc(e.message||e)+'</td></tr>';}
}
async function execute(){
 const id=$('gdpr-execute-id').value,confirmation=$('gdpr-confirmation').value.trim();
 if(!id){$('gdpr-execute-status').textContent='Wybierz zweryfikowany wniosek.';return;}
 if(confirmation!=='USUWAM DANE'){ $('gdpr-execute-status').textContent='Wpisz dokładnie USUWAM DANE.';return;}
 if(!confirm('To działanie jest nieodwracalne. Rekordy kwalifikujące się zostaną usunięte, a dane w rekordach chronionych zanonimizowane. Faktury, rachunki i dokumenty archiwalne pozostaną. Kontynuować?'))return;
 const button=$('gdpr-execute');button.disabled=true;$('gdpr-execute-status').textContent='Realizowanie wniosku… Nie zamykaj panelu.';
 try{const result=await invoke('execute',{request_id:id,confirmation,admin_notes:$('gdpr-admin-notes').value.trim()});const s=result.summary||{};$('gdpr-execute-status').textContent='Zakończono: usunięte wynajmy '+(s.deleted_rentals||0)+', zanonimizowane wynajmy '+(s.anonymized_rentals||0)+', usunięte zapytania usługowe '+(s.deleted_service_inquiries||0),+'; pliki '+(s.deleted_storage_files||0)+'.';$('gdpr-execute-id').value='';$('gdpr-confirmation').value='';$('gdpr-admin-notes').value='';await loadRequests();}
 catch(e){$('gdpr-execute-status').textContent='Nie udało się zrealizować wniosku: '+(e.message||e);button.disabled=false;}
}
function clear(){['gdpr-name','gdpr-email','gdpr-phone'].forEach(id=>$(id).value='');$('gdpr-preview').classList.add('hidden');$('gdpr-create').disabled=true;lastMatches=null;status('Wyczyszczono formularz.');}
document.addEventListener('DOMContentLoaded',()=>{
 if(!$('gdpr-search'))return;
 $('gdpr-search').addEventListener('click',search);$('gdpr-create').addEventListener('click',create);$('gdpr-clear').addEventListener('click',clear);$('gdpr-refresh').addEventListener('click',loadRequests);$('gdpr-execute').addEventListener('click',execute);
 loadRequests();
});
})();