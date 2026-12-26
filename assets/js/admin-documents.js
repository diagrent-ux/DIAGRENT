(() => {
'use strict';
const $=id=>document.getElementById(id);
const v=id=>$(id)?.value?.trim()||'';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>Number(n||0).toLocaleString('pl-PL',{style:'currency',currency:'PLN'});
const dt=s=>{if(!s)return '—';const d=new Date(s);return Number.isNaN(d.getTime())?'—':d.toLocaleString('pl-PL');};
const date=s=>{if(!s)return '—';const d=new Date(s);return Number.isNaN(d.getTime())?'—':d.toLocaleDateString('pl-PL');};
const val=id=>esc(v('doc-'+id)||'—');
const selected=()=>Array.from(document.querySelectorAll('.doc-pack-item:checked')).map(x=>x.value);
let currentRentalAddons=[];
function fillRentals(autoSelectLatest=false){
 const select=$('doc-rental-select');if(!select)return;
 const current=select.value;
 const rows=(window.__diagrentRentalCache||[]).filter(x=>['confirmed','completed'].includes(x.status)).sort((a,b)=>new Date(b.created_at||b.start_at)-new Date(a.created_at||a.start_at));
 select.innerHTML='<option value="">— wybierz wynajem —</option>'+rows.map(x=>'<option value="'+esc(x.id)+'">'+esc((x.first_name||'')+' '+(x.last_name||''))+' · '+esc(x.product_name||'Sprzęt')+' · '+esc(date(x.start_at))+' · '+esc(x.status==='completed'?'zakończony':'potwierdzony')+'</option>').join('');
 if(rows.some(x=>String(x.id)===current))select.value=current;
 else if(autoSelectLatest&&rows.length)select.value=String(rows[0].id);
 if(select.value)loadRental();
}
async function loadRental(){
 const id=v('doc-rental-select');
 const x=(window.__diagrentRentalCache||[]).find(r=>String(r.id)===id);
 if(!x)return;
 currentRentalAddons=Array.isArray(x.selected_addons)?x.selected_addons:[];
 const set=(key,value)=>{const el=$('doc-'+key);if(el)el.value=value??'';};
 const streetNumber=[x.house_number,x.apartment_number].filter(Boolean).join('/');
 const structuredAddress=[x.street,streetNumber].filter(Boolean).join(' ')+(x.city?', '+x.city:'');
 if(structuredAddress)set('customer-address',structuredAddress);
 set('customer-name',[x.first_name,x.last_name].filter(Boolean).join(' '));
 set('customer-email',x.email);set('customer-phone',x.phone);
 set('customer-type',x.customer_type==='business'?'business':'consumer');
 set('product',x.product_name||'');
 set('serial',x.product_serial_number||'');
 set('start',x.start_at?new Date(x.start_at).toISOString().slice(0,16):'');
 set('end',x.end_at?new Date(x.end_at).toISOString().slice(0,16):'');
 set('price',x.total_price);set('deposit',x.deposit);
 set('number','DR/'+new Date(x.created_at||Date.now()).getFullYear()+'/'+String(x.id).slice(0,8).toUpperCase());
 set('notes',x.notes||'');
 let pickupPlace=String(x.pickup_place||'').trim();
 if(x.pickup_location_id){
  try{
   const {data,error}=await window.diagrentSupabase.from('pickup_locations').select('address').eq('id',x.pickup_location_id).maybeSingle();
   if(error)throw error;
   const currentAddress=String(data?.address||'').trim();
   if(!currentAddress)throw new Error('Wybrana lokalizacja nie ma dostępnego adresu. Odśwież panel i spróbuj ponownie.');
   pickupPlace=currentAddress;
  }catch(error){
   console.warn('DIAGRENT — nie udało się potwierdzić adresu wybranej lokalizacji:',error);
   $('doc-status').textContent='Nie udało się potwierdzić adresu wybranej lokalizacji. Dokument nie został przygotowany, aby nie użyć nieaktualnego adresu.';
   return;
  }
 }
 if(v('doc-rental-select')!==id)return;
 set('place',pickupPlace||'Miejsce ustalane indywidualnie');
 $('doc-status').textContent='Wczytano dane wynajmu i przypisaną lokalizację odbioru. Uzupełnij brakujące dane klienta i stan wyposażenia.';
}
function readData(){
 return {
 lessor:v('doc-lessor-name'),address:v('doc-lessor-address'),email:v('doc-lessor-email'),phone:v('doc-lessor-phone'),
 customer:v('doc-customer-name'),customerAddress:v('doc-customer-address'),customerEmail:v('doc-customer-email'),customerPhone:v('doc-customer-phone'),nip:v('doc-customer-nip'),customerType:v('doc-customer-type'),
 product:v('doc-product'),serial:v('doc-serial'),start:v('doc-start'),end:v('doc-end'),price:v('doc-price'),deposit:v('doc-deposit'),place:v('doc-place'),number:v('doc-number'),equipment:v('doc-equipment'),notes:v('doc-notes'),date:v('doc-date'),addons:currentRentalAddons
 };
}
function header(d,title){return '<header class="doc-head"><div><div class="brand">DIAGRENT</div><div>Wynajem sprzętu</div></div><div class="doc-meta"><b>'+title+'</b><br>Nr: '+esc(d.number||'—')+'<br>Data: '+esc(date(d.date))+'</div></header>';}
function parties(d){return '<h2>Strony umowy</h2><table><tr><th>Wynajmujący</th><td>'+esc(d.lessor||'—')+'</td><th>Klient</th><td>'+esc(d.customer||'—')+'</td></tr><tr><th>Adres wynajmującego</th><td>'+esc(d.address||'—')+'</td><th>Adres klienta</th><td>'+esc(d.customerAddress||'—')+'</td></tr><tr><th>Kontakt</th><td>'+esc([d.email,d.phone].filter(Boolean).join(' · ')||'—')+'</td><th>Kontakt klienta</th><td>'+esc([d.customerEmail,d.customerPhone].filter(Boolean).join(' · ')||'—')+'</td></tr>'+(d.nip?'<tr><th>NIP klienta</th><td colspan="3">'+esc(d.nip)+'</td></tr>':'')+'</table>';}
function rentalDetails(d){return '<h2>Przedmiot i warunki wynajmu</h2><table><tr><th>Sprzęt</th><td>'+esc(d.product||'—')+'</td><th>Nr seryjny / ID</th><td>'+esc(d.serial||'—')+'</td></tr><tr><th>Wydanie</th><td>'+esc(dt(d.start))+'</td><th>Zwrot</th><td>'+esc(dt(d.end))+'</td></tr><tr><th>Czynsz łącznie</th><td>'+money(d.price)+'</td><th>Kaucja</th><td>'+money(d.deposit)+'</td></tr><tr><th>Miejsce</th><td colspan="3">'+esc(d.place||'ustalane indywidualnie')+'</td></tr></table>'+(Array.isArray(d.addons)&&d.addons.length?'<h3>Zakupione dodatki</h3><table><tr><th>Dodatek</th><th>Ilość</th><th>Cena / szt.</th><th>Wartość</th></tr>'+d.addons.map(addon=>'<tr><td>'+esc(addon.name||'—')+(addon.description?'<br><small>'+esc(addon.description)+'</small>':'')+'</td><td>'+Number(addon.quantity||0)+'</td><td>'+money(addon.unit_price)+'</td><td>'+money(addon.total_price)+'</td></tr>').join('')+'<tr><th colspan="3">Łącznie dodatki</th><td>'+money(d.addons.reduce((sum,addon)=>sum+Number(addon.total_price||0),0))+'</td></tr></table>':'')+'<h3>Wyposażenie i stan sprzętu</h3><p class="pre">'+esc(d.equipment||'Do uzupełnienia w protokole wydania.')+'</p>'+(d.notes?'<h3>Dodatkowe ustalenia</h3><p class="pre">'+esc(d.notes)+'</p>':'');}
function contract(d){return '<section class="document">'+header(d,'UMOWA NAJMU SPRZĘTU')+parties(d)+rentalDetails(d)+'<h2>§1. Przedmiot i czas najmu</h2><p>Wynajmujący oddaje Najemcy wskazany sprzęt do używania na okres określony w niniejszym dokumencie, a Najemca zobowiązuje się zapłacić uzgodniony czynsz i zwrócić sprzęt w ustalonym terminie.</p><h2>§2. Czynsz i kaucja</h2><p>Czynsz za cały okres wynosi <b>'+money(d.price)+'</b>. Kaucja wynosi <b>'+money(d.deposit)+'</b> i stanowi zabezpieczenie roszczeń wynikających z umowy. Kaucja nie przepada automatycznie. Po zwrocie sprzętu Wynajmujący sprawdzi jego stan i kompletność, a następnie w ciągu 24 godzin zwróci kaucję albo przedstawi rozliczenie z podaniem podstawy i kwoty ewentualnego potrącenia. Potrącenia nie obejmują zwykłego zużycia.</p><h2>§3. Obowiązki Najemcy</h2><p>Najemca zobowiązuje się używać sprzętu zgodnie z przeznaczeniem, instrukcją producenta i przepisami; nie usuwać osłon ani zabezpieczeń; nie dokonywać napraw lub przeróbek bez uzgodnienia; nie udostępniać sprzętu osobom trzecim bez zgody Wynajmującego; chronić sprzęt przed utratą i uszkodzeniem; niezwłocznie zgłaszać awarie, uszkodzenia lub kradzież oraz zwrócić sprzęt z wyposażeniem w ustalonym terminie.</p><h2>§4. Odpowiedzialność</h2><p>Najemca odpowiada za szkody w zakresie, w jakim wynikają z okoliczności, za które ponosi odpowiedzialność zgodnie z umową i prawem, w szczególności z niewłaściwego używania, niezabezpieczenia lub udostępnienia sprzętu osobie trzeciej. Odpowiedzialność nie obejmuje normalnego zużycia ani wad, za które odpowiada Wynajmujący. Wysokość roszczenia ustala się według rzeczywistej szkody, z uwzględnieniem wieku i stanu urządzenia. Żaden zapis nie wyłącza odpowiedzialności, której nie można wyłączyć, ani ustawowych praw konsumenta.</p><h2>§5. Awaria i zwrot</h2><p>W razie nieprawidłowej pracy lub zagrożenia Najemca przerywa używanie sprzętu i niezwłocznie kontaktuje się z Wynajmującym. Zwrot potwierdza protokół wydania i zwrotu. Stan sprzętu oraz ewentualne zastrzeżenia opisuje się w protokole.</p><h2>§6. Rezygnacja i odstąpienie</h2><p>Klient może bezpłatnie zrezygnować z wynajmu przed podpisaniem umowy i wydaniem sprzętu. Zasada ta nie zastępuje ani nie ogranicza ustawowego prawa konsumenta do odstąpienia od umowy zawartej na odległość lub poza lokalem przedsiębiorstwa. Jeżeli prawo to przysługuje, termin wynosi co do zasady 14 dni, a w szczególnych przypadkach 30 dni; właściwy termin i sposób jego liczenia zależą od okoliczności zawarcia umowy.</p><h2>§7. Dodatkowe opłaty</h2><p>Poza uzgodnionym czynszem, kaucją i ewentualnym, wcześniej uzgodnionym kosztem dostawy nie są pobierane dodatkowe opłaty ani kary umowne.</p><h2>§8. Oświadczenia i podpisy</h2><p>Najemca potwierdza otrzymanie regulaminu oraz dokumentów i informacji wskazanych w pakiecie, odpowiednio do rodzaju wynajmowanego sprzętu. Umowa nie zastępuje instrukcji producenta.</p><div class="signatures"><div>Wynajmujący — podpis</div><div>Najemca — podpis</div></div></section>';}
function rules(d){return '<section class="document">'+header(d,'REGULAMIN WYNAJMU — KOPIA DLA KLIENTA')+'<p><b>Wynajmujący:</b> '+esc(d.lessor||'—')+', '+esc(d.address||'—')+', '+esc(d.email||'')+', '+esc(d.phone||'')+'.</p><h2>1. Zapytanie i zawarcie umowy</h2><p>Wysłanie formularza jest zapytaniem, nie rezerwuje sprzętu ani nie blokuje terminu. Umowa zostaje zawarta po uzgodnieniu sprzętu, terminu, ceny, kaucji i miejsca wydania oraz zwrotu.</p><h2>2. Cena i rozliczenie dni</h2><p>Cena może zależeć od urządzenia, dnia tygodnia, liczby dni, rabatu i wybranych dodatków. Liczba dni jest ustalana na podstawie okresów 24 godzin od odbioru. Jeżeli granica wypada w dniu zamkniętym lub przed otwarciem, próg przesuwa się do najbliższego dnia i godziny otwarcia. Obowiązuje 30 minut tolerancji po tym progu; kolejna doba jest naliczana po przekroczeniu go o więcej niż 30 minut. Ostateczna liczba dni i kwota są potwierdzane przed zawarciem umowy.</p><p>Dodatki są opcjonalne, doliczane jednorazowo według ilości i ceny wskazanej przy produkcie; nie podlegają rabatowi za kolejne dni ani kuponowi, o ile promocja nie stanowi inaczej. Ważny kupon jest rozliczany zgodnie z jego warunkami i może zastępować zwykły rabat za długość najmu.</p><h2>3. Płatność i kaucja</h2><p>Płatność odbywa się gotówką lub BLIK-iem, zgodnie z wcześniejszym uzgodnieniem. Kaucja jest zabezpieczeniem, nie karą ani dodatkową opłatą za wynajem. Po zwrocie sprzętu DIAGRENT w ciągu 24 godzin zwróci ją albo przedstawi rozliczenie wraz z podstawą i kwotą ewentualnego potrącenia. Potrącenia nie obejmują zwykłego zużycia.</p><h2>4. Wydanie, użytkowanie i zwrot</h2><p>Odbiór i zwrot odbywają się w Grodzisku Wielkopolskim; dokładny adres i godziny są przekazywane indywidualnie. Stan, wyposażenie, instrukcję i uwagi potwierdza protokół. Klient używa sprzętu zgodnie z przeznaczeniem, instrukcją i zasadami bezpieczeństwa, nie dokonuje samowolnych napraw i nie udostępnia sprzętu osobom trzecim bez zgody.</p><h2>5. Przedłużenie</h2><p>Jeżeli udostępniono link do elektronicznej prośby, wniosek należy złożyć nie później niż 2 godziny przed terminem zwrotu. Sama prośba nie zmienia terminu. Przedłużenie jest skuteczne dopiero po wyraźnym zatwierdzeniu przez DIAGRENT i potwierdzeniu nowego terminu oraz ceny na trwałym nośniku. Jeżeli umowa lub prawo wymagają szczególnej formy, strony sporządzają odpowiedni aneks lub dokument w tej formie.</p><h2>6. Rezygnacja, odstąpienie i reklamacje</h2><p>Klient może bezpłatnie zrezygnować przed podpisaniem umowy i wydaniem sprzętu. Jeżeli umowa została zawarta na odległość lub poza lokalem przedsiębiorstwa, konsumentowi może przysługiwać ustawowe prawo odstąpienia — co do zasady 14 dni, a w określonych ustawą przypadkach 30 dni. Sam osobisty odbiór sprzętu nie przesądza o sposobie zawarcia umowy. Reklamacje można składać na '+esc(d.email||'adres e-mail Wynajmującego')+'.</p><h2>7. Odpowiedzialność i opłaty</h2><p>Klient odpowiada za szkody w zakresie wynikającym z umowy i przepisów prawa, z wyłączeniem normalnego zużycia i wad, za które odpowiada Wynajmujący. Poza uzgodnioną ceną wynajmu, wybranymi dodatkami, kaucją i wcześniej uzgodnioną dostawą nie są pobierane nieujawnione opłaty ani automatyczne kary. Regulamin nie ogranicza ustawowych praw konsumenta.</p></section>';}function protocol(d){return '<section class="document">'+header(d,'PROTOKÓŁ WYDANIA I ZWROTU')+parties(d)+rentalDetails(d)+'<h2>A. Wydanie sprzętu</h2><p>Data i godzina: '+esc(dt(d.start))+'　 Miejsce: '+esc(d.place||'—')+'</p><p>Stan wizualny: ☐ bez uwag　 ☐ zastrzeżenia opisane poniżej</p><p>Kompletność: ☐ komplet　 ☐ braki</p><p>Akcesoria / wyposażenie / uwagi:</p><div class="write-lines"></div><p>Instrukcja producenta i wymagane informacje przekazane: ☐ tak　 ☐ nie　 ☐ nie dotyczy</p><div class="signatures"><div>Wynajmujący — wydanie</div><div>Najemca — odbiór</div></div><h2>B. Zwrot sprzętu</h2><p>Data i godzina: ____________________　 Miejsce: '+esc(d.place||'—')+'</p><p>Stan wizualny: ☐ bez uwag　 ☐ zastrzeżenia opisane poniżej</p><p>Kompletność: ☐ komplet　 ☐ braki</p><p>Opis uszkodzeń / braków / uwag:</p><div class="write-lines"></div><p>Rozliczenie kaucji: ☐ zwrot całości　 ☐ częściowe rozliczenie　 ☐ do rozliczenia</p><p>Kwota i podstawa ewentualnego potrącenia: __________________________________________</p><div class="signatures"><div>Wynajmujący — odbiór</div><div>Najemca — zwrot</div></div><p class="small">Protokół dokumentuje stan w chwili wydania i zwrotu. Nie przesądza samodzielnie o odpowiedzialności za szkodę ani nie wyłącza praw z tytułu wad ukrytych.</p></section>';}
function safety(d){return '<section class="document">'+header(d,'ZAŁĄCZNIK — ZASADY BEZPIECZNEGO UŻYTKOWANIA')+rentalDetails(d)+'<h2>Oświadczenia Najemcy</h2><p>Najemca zobowiązuje się: używać urządzenia zgodnie z przeznaczeniem i instrukcją producenta; stosować wymagane środki ochrony; nie usuwać osłon i zabezpieczeń; nie dopuszczać do obsługi osób nieuprawnionych lub niezdolnych do bezpiecznej obsługi; przerwać pracę w razie awarii, uszkodzenia lub zagrożenia; nie naprawiać ani nie modyfikować sprzętu bez uzgodnienia.</p><p>DIAGRENT nie świadczy szkolenia zawodowego ani usługi operatora. Jeżeli przepisy lub charakter urządzenia wymagają kwalifikacji, uprawnień, szkolenia lub dodatkowego instruktażu, sprzęt może być używany wyłącznie po spełnieniu tych wymagań. Podpis Najemcy nie zastępuje wymaganych kwalifikacji ani obowiązków Wynajmującego.</p><h2>Instrukcja producenta i informacje o konkretnym urządzeniu</h2><p>Wynajmowany sprzęt: '+esc(d.product||'—')+'. Numer seryjny / ID: '+esc(d.serial||'—')+'.</p><p>Instrukcja producenta właściwa dla tego produktu oraz informacje o konkretnym egzemplarzu zostaną przekazane najpóźniej przy wydaniu sprzętu. Nie uruchamiaj urządzenia przed otrzymaniem i przeczytaniem instrukcji oraz wymaganych ostrzeżeń.</p><p>Przed wydaniem sprzętu Wynajmujący przekazuje informacje o stanie, wyposażeniu, ograniczeniach i środkach ochrony właściwych dla konkretnego egzemplarza. Dodatkowe ostrzeżenia i ustalenia należy wpisać do protokołu wydania.</p><h2>W razie awarii lub zagrożenia</h2><p>Natychmiast przerwij pracę. Nie uruchamiaj ponownie urządzenia, jeżeli może to stwarzać zagrożenie lub pogłębić uszkodzenie. W razie zagrożenia życia lub zdrowia wezwij odpowiednie służby. Niezwłocznie powiadom DIAGRENT.</p><p>Przekazanie instrukcji producenta i informacji dotyczących konkretnego egzemplarza jest potwierdzane w protokole wydania. Jeżeli wymagane informacje nie zostały przekazane, sprzętu nie należy uruchamiać do czasu ich otrzymania.</p><div class="signatures"><div>Wynajmujący</div><div>Najemca</div></div></section>';}
function withdrawal(d){return '<section class="document">'+header(d,'POUCZENIE I FORMULARZ ODSTĄPIENIA')+'<h2>Pouczenie</h2><p>Jeżeli umowa najmu została zawarta na odległość albo poza lokalem przedsiębiorstwa, konsumentowi co do zasady przysługuje prawo odstąpienia od umowy bez podawania przyczyny i bez ponoszenia kosztów w terminie 14 dni, z uwzględnieniem wyjątków ustawowych. W przypadkach wskazanych w ustawie, w szczególności nieumówionej wizyty przedsiębiorcy w miejscu zamieszkania lub zwykłego pobytu konsumenta albo wycieczki, termin wynosi 30 dni. Termin liczy się zgodnie z ustawą, od właściwego zdarzenia zależnego od rodzaju umowy. Jeżeli umowę zawarto w lokalu przedsiębiorstwa, ustawowe prawo odstąpienia właściwe dla umów zawieranych na odległość lub poza lokalem nie przysługuje, ale DIAGRENT umożliwia bezpłatną rezygnację przed podpisaniem umowy i wydaniem sprzętu. Sam osobisty odbiór sprzętu nie przesądza o miejscu i sposobie zawarcia umowy.</p><p><b>Adresat:</b> '+esc(d.lessor||'—')+', '+esc(d.address||'—')+', e-mail: '+esc(d.email||'—')+'</p><h2>Wzór oświadczenia</h2><p>Ja/My(*) niniejszym informuję/informujemy(*) o odstąpieniu od umowy najmu sprzętu:</p><p>Sprzęt: '+esc(d.product||'________________________________')+'</p><p>Data zawarcia umowy: __________________________</p><p>Imię i nazwisko konsumenta(-ów): ______________________________________________</p><p>Adres konsumenta(-ów): _______________________________________________________</p><p>Data: __________________　 Podpis (tylko wersja papierowa): __________________</p><p>(*) Niepotrzebne skreślić.</p><p class="small">Aby skorzystać z prawa odstąpienia, wyślij jednoznaczne oświadczenie przed upływem właściwego terminu na adres e-mail Wynajmującego wskazany powyżej albo na jego adres korespondencyjny. Możesz skorzystać z powyższego wzoru, ale nie jest to obowiązkowe. Do zachowania terminu wystarczy wysłanie oświadczenia przed jego upływem.</p></section>';}
function complaint(d){return '<section class="document">'+header(d,'FORMULARZ REKLAMACYJNY')+'<p><b>Adresat:</b> '+esc(d.lessor||'DIAGRENT')+', e-mail: '+esc(d.email||'—')+', adres: '+esc(d.address||'—')+'</p><p>Imię i nazwisko / firma: '+esc(d.customer||'')+'</p><p>Adres / e-mail / telefon: '+esc([d.customerAddress,d.customerEmail,d.customerPhone].filter(Boolean).join(' · '))+'</p><p>Nr umowy: '+esc(d.number||'—')+'　 Sprzęt: '+esc(d.product||'—')+'</p><h2>Opis reklamacji</h2><p>Data i okoliczności zauważenia problemu:</p><div class="write-lines"></div><p>Opis problemu i ewentualne żądanie:</p><div class="write-lines"></div><p>Załączniki (np. zdjęcia): ______________________________________________</p><p>Data: __________________　 Podpis: ______________________________</p><p class="small">Reklamację można złożyć również w inny sposób. Formularz nie ogranicza ustawowych praw klienta. Termin odpowiedzi stosuje się zgodnie z obowiązującymi przepisami.</p></section>';}
function incident(d){
  return '<section class="document">'+header(d,'ZGŁOSZENIE AWARII / USZKODZENIA / UTRATY')+
   '<p>Najemca: '+esc(d.customer||'—')+'　 Nr umowy: '+esc(d.number||'—')+'</p>'+
   (d.customerAddress?'<p>Adres Najemcy: '+esc(d.customerAddress)+'</p>':'')+
   '<p>Sprzęt: '+esc(d.product||'—')+'　 Nr seryjny: '+esc(d.serial||'—')+'</p>'+
   '<p>Data i godzina zdarzenia: __________________　 Miejsce: __________________</p>'+
   '<p>Rodzaj: ☐ awaria　 ☐ uszkodzenie　 ☐ utrata　 ☐ kradzież　 ☐ wypadek　 ☐ inne</p>'+
   '<p>Opis zdarzenia i okoliczności:</p><div class="write-lines"></div>'+
   '<p>Czy wystąpiło zagrożenie lub obrażenia? __________________________________________</p>'+
   '<p>Podjęte działania / wezwanie służb / numer zgłoszenia: </p><div class="write-lines"></div>'+
   '<p>Zdjęcia / świadkowie / załączniki: ______________________________________________</p>'+
   '<p>Data i podpis Najemcy: ______________________________</p>'+
   '<p class="small">W razie zagrożenia natychmiast przerwij pracę i wezwij odpowiednie służby. Nie uruchamiaj ponownie urządzenia, jeśli może to zwiększyć zagrożenie lub szkodę. Niezwłocznie poinformuj DIAGRENT.</p></section>';
}
const builders={contract,rules,protocol,safety,withdrawal,complaint,incident};
async function sendDocumentEmail(){
 const d=readData(),email=d.customerEmail;
 if(!email){$('doc-status').textContent='Uzupełnij adres e-mail klienta.';return;}
 if(!v('doc-rental-select')){$('doc-status').textContent='Wybierz konkretny wynajem z listy przed wysyłką.';return;}
 if(!d.customer||!d.product||!d.start||!d.end){$('doc-status').textContent='Wybierz wynajem i uzupełnij dane klienta, sprzętu oraz terminu.';return;}
 const btn=$('doc-email');btn.disabled=true;const old=btn.textContent;btn.textContent='Generowanie PDF na serwerze i wysyłka…';
 try{
  const {data:{session}}=await window.diagrentSupabase.auth.getSession();
  if(!session?.access_token)throw new Error('Sesja administratora wygasła. Zaloguj się ponownie.');
  const document_data={
   customerAddress:d.customerAddress,nip:d.nip,serial:d.serial,
   equipment:d.equipment,notes:d.notes,place:d.place
  };
  const send=async(allowResend)=>{const response=await fetch(window.DIAGRENT_SUPABASE_URL+'/functions/v1/send-rental-documents',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+session.access_token,'apikey':window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY},body:JSON.stringify({rental_id:v('doc-rental-select'),request_id:crypto.randomUUID(),document_data,allow_resend:allowResend})});return {response,result:await response.json().catch(()=>({}))};};
  let outcome=await send(false);
  if(outcome.result.already_sent){
   if(!confirm('Pakiet dokumentów był już wcześniej wysłany do klienta. Czy na pewno wysłać go ponownie?')){
    $('doc-status').textContent='Pakiet był już wcześniej wysłany. Nie wykonano ponownej wysyłki.';
    return;
   }
   outcome=await send(true);
  }
  if(!outcome.response.ok||outcome.result.success!==true)throw new Error(outcome.result.error||'Nie udało się wysłać wiadomości.');
  const count=Number(outcome.result.attachment_count||5);
  const manualInfo=outcome.result.manual_attachment_included
   ? 'Dołączono instrukcję obsługi: '+String(outcome.result.manual_attachment_name||'instrukcja PDF')+'.'
   : 'UWAGA: nie odnaleziono przypisanej instrukcji PDF — wiadomość zawiera wyłącznie pakiet dokumentów.';
  $('doc-status').textContent='Wysłano wiadomość do '+email+'. Przekazano do wysyłki '+count+' plików PDF. '+manualInfo+' Szczegóły wysyłki są dostępne w Ustawieniach.';
 }catch(e){$('doc-status').textContent='Wysyłka nie powiodła się: '+(e.message||e); }
 finally{btn.disabled=false;btn.textContent=old;}
}
function generate(){
 const d=readData();
 if(!d.customer){$('doc-status').textContent='Uzupełnij imię i nazwisko klienta lub wybierz wynajem z listy.';return;}
 if(!d.lessor||!d.address){$('doc-status').textContent='Uzupełnij dane wynajmującego i adres do korespondencji w zakładce Ustawienia.';return;}
 if(!d.product||!d.start||!d.end){$('doc-status').textContent='Uzupełnij sprzęt oraz termin wydania i zwrotu.';return;}
 const kinds=selected();if(!kinds.length){$('doc-status').textContent='Zaznacz przynajmniej jeden dokument.';return;}
 const names={contract:'Umowa najmu',rules:'Regulamin',protocol:'Protokół wydania i zwrotu',safety:'Zasady bezpiecznego użytkowania',withdrawal:'Pouczenie i formularz odstąpienia',complaint:'Formularz reklamacyjny',incident:'Zgłoszenie awarii / uszkodzenia'};
 const docs=kinds.map(k=>builders[k](d)).join('');
 const w=window.open('','_blank');if(!w){$('doc-status').textContent='Zezwól na wyskakujące okna dla panelu DIAGRENT.';return;}
 const css='@page{size:A4;margin:16mm}*{box-sizing:border-box}body{font:11pt/1.48 Arial,sans-serif;color:#252525;margin:0}.document{page-break-after:always;break-after:page;min-height:250mm}.document:last-child{page-break-after:auto;break-after:auto}.doc-head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #f28b35;padding-bottom:10px;margin-bottom:18px}.brand{font-size:21pt;font-weight:900;letter-spacing:1px}.doc-meta{text-align:right;font-size:9pt}h2{font-size:13pt;margin:17px 0 7px;border-bottom:1px solid #ddd;padding-bottom:4px}h3{font-size:11pt;margin:14px 0 5px}p{margin:6px 0}table{width:100%;border-collapse:collapse;font-size:9pt}td,th{border:1px solid #ddd;padding:6px;text-align:left;vertical-align:top}th{background:#f6f2ed;width:17%}.pre{white-space:pre-wrap}.signatures{display:grid;grid-template-columns:1fr 1fr;gap:35px;margin-top:35px}.signatures div{border-top:1px solid #444;text-align:center;padding-top:7px;margin-top:28px;font-size:9pt}.write-lines{height:65px;border-bottom:1px solid #aaa;margin:6px 0 14px;background:repeating-linear-gradient(to bottom,transparent 0,transparent 21px,#ddd 22px)}.small{font-size:8.5pt;color:#555;margin-top:14px}.print-actions{position:sticky;top:0;background:#292929;color:#fff;padding:12px;display:flex;gap:10px;justify-content:center}.print-actions button{border:0;border-radius:7px;padding:10px 15px;font-weight:bold;cursor:pointer;background:#f28b35;color:#fff}@media print{.print-actions{display:none}.document{min-height:0}}';
 w.document.write('<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>DIAGRENT — pakiet dokumentów</title><style>'+css+'</style></head><body><div class="print-actions"><button onclick="window.print()">Drukuj / Zapisz jako PDF</button><button onclick="window.close()">Zamknij</button></div>'+docs+'</body></html>');
 w.document.close();
 $('doc-status').textContent='Przygotowano '+kinds.length+' dokumentów: '+kinds.map(k=>names[k]).join(', ')+'. Sprawdź podgląd, a następnie wydrukuj lub zapisz całość jako jeden PDF.';
}
function emailDraft(){
 const email=v('doc-customer-email');if(!email){$('doc-status').textContent='Wpisz adres e-mail klienta.';return;}
 const d=readData(),subject='Dokumenty dotyczące wynajmu sprzętu DIAGRENT';
 const body='Dzień dobry,\n\nprzekazuję dokumenty informacyjne dotyczące wynajmu sprzętu DIAGRENT. W załączeniu należy umieścić zapisany pakiet PDF (regulamin, zasady bezpiecznego użytkowania, pouczenie i formularz odstąpienia, formularz reklamacyjny oraz zgłoszenie awarii lub uszkodzenia). Instrukcja producenta jest dołączana osobno, jeżeli została przypisana do produktu.\n\nSprzęt: '+(d.product||'—')+'\nTermin: '+dt(d.start)+' – '+dt(d.end)+'\nCzynsz: '+money(d.price)+'\nKaucja: '+money(d.deposit)+'\nMiejsce odbioru i zwrotu: '+(d.place||'Adres zostanie ustalony indywidualnie')+'.\n\nUmowa najmu i protokół wydania/zwrotu zostaną przygotowane do podpisu przy wydaniu sprzętu. Prosimy o zapoznanie się z załączonymi informacjami przed odbiorem.\n\nDIAGRENT\n'+(d.email||'')+'\n'+(d.phone||'')+'\n\nTa wiadomość robocza nie dodaje plików automatycznie — przed wysłaniem dołącz wskazany pakiet PDF.';
 location.href='mailto:'+encodeURIComponent(email)+'?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(body);
}
function openForRental(id){fillRentals(false);const select=$('doc-rental-select');if(!select)return;select.value=String(id);loadRental();document.querySelectorAll('.pane').forEach(p=>p.classList.toggle('active',p.id==='pane-documents'));document.querySelectorAll('.nav button').forEach(b=>b.classList.toggle('active',b.dataset.tab==='workflow'));$('doc-status').textContent='Dane wybranego wynajmu zostały wczytane. Uzupełnij brakujące informacje i przygotuj pakiet.';}
window.DiagrentOpenDocumentsForRental=openForRental;
function clearCustomer(){
 ['customer-name','customer-address','customer-email','customer-phone','customer-nip','product','serial','start','end','price','deposit','number','equipment','notes'].forEach(k=>{if($('doc-'+k))$('doc-'+k).value='';});
 if($('doc-rental-select'))$('doc-rental-select').value='';
 $('doc-status').textContent='Wyczyszczono dane klienta i wynajmu.';
}
document.addEventListener('DOMContentLoaded',()=>{
 if(!$('doc-generate'))return;
 $('doc-back-workflow')?.addEventListener('click',()=>document.querySelector('.nav button[data-tab="workflow"]')?.click());
 if($('doc-date'))$('doc-date').value=new Date().toISOString().slice(0,10);
 $('doc-generate').addEventListener('click',generate);
 $('doc-email').textContent='Wyślij e-mail z 5 dokumentami PDF';$('doc-email').addEventListener('click',sendDocumentEmail);
 $('doc-clear').addEventListener('click',clearCustomer);
 $('doc-rental-select')?.addEventListener('change',loadRental);
 document.querySelector('[data-tab="documents"]')?.addEventListener('click',()=>fillRentals(true));
 setTimeout(()=>fillRentals(true),0);
});
window.addEventListener('diagrent:rentals-updated',()=>fillRentals(true));
window.addEventListener('diagrent:rental-confirmed',event=>{
 const id=String(event.detail?.id||'');if(!id)return;
 fillRentals(false);const select=$('doc-rental-select');if(!select)return;
 select.value=id;loadRental();
 const tab=document.querySelector('[data-tab="documents"]');if(tab)tab.click();
 $('doc-status').textContent='Wynajem został potwierdzony. Dane dostępne w rezerwacji zostały automatycznie wczytane.';
});

})();