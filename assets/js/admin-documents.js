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
function fillRentals(autoSelectLatest=false){
 const select=$('doc-rental-select');if(!select)return;
 const current=select.value;
 const rows=(window.__diagrentRentalCache||[]).filter(x=>['confirmed','completed'].includes(x.status)).sort((a,b)=>new Date(b.created_at||b.start_at)-new Date(a.created_at||a.start_at));
 select.innerHTML='<option value="">— wybierz wynajem —</option>'+rows.map(x=>'<option value="'+esc(x.id)+'">'+esc((x.first_name||'')+' '+(x.last_name||''))+' · '+esc(x.product_name||'Sprzęt')+' · '+esc(date(x.start_at))+' · '+esc(x.status==='completed'?'zakończony':'potwierdzony')+'</option>').join('');
 if(rows.some(x=>String(x.id)===current))select.value=current;
 else if(autoSelectLatest&&rows.length)select.value=String(rows[0].id);
 if(select.value)loadRental();
}
function loadRental(){
 const id=v('doc-rental-select');
 const x=(window.__diagrentRentalCache||[]).find(r=>String(r.id)===id);
 if(!x)return;
 const set=(key,value)=>{const el=$('doc-'+key);if(el)el.value=value??'';};
 set('customer-name',[x.first_name,x.last_name].filter(Boolean).join(' '));
 set('customer-email',x.email);set('customer-phone',x.phone);
 set('customer-type',x.customer_type==='business'?'business':'consumer');
 set('product',x.product_name||'');
 set('start',x.start_at?new Date(x.start_at).toISOString().slice(0,16):'');
 set('end',x.end_at?new Date(x.end_at).toISOString().slice(0,16):'');
 set('price',x.total_price);set('deposit',x.deposit);
 set('number','DR/'+new Date(x.created_at||Date.now()).getFullYear()+'/'+String(x.id).slice(0,8).toUpperCase());
 set('notes',x.notes||'');
 $('doc-status').textContent='Wczytano dane wynajmu. Uzupełnij brakujące dane klienta, numer seryjny i stan wyposażenia.';
}
function readData(){
 return {
 lessor:v('doc-lessor-name'),address:v('doc-lessor-address'),email:v('doc-lessor-email'),phone:v('doc-lessor-phone'),
 customer:v('doc-customer-name'),customerAddress:v('doc-customer-address'),customerEmail:v('doc-customer-email'),customerPhone:v('doc-customer-phone'),nip:v('doc-customer-nip'),customerType:v('doc-customer-type'),
 product:v('doc-product'),serial:v('doc-serial'),start:v('doc-start'),end:v('doc-end'),price:v('doc-price'),deposit:v('doc-deposit'),place:v('doc-place'),number:v('doc-number'),equipment:v('doc-equipment'),notes:v('doc-notes'),date:v('doc-date')
 };
}
function header(d,title){return '<header class="doc-head"><div><div class="brand">DIAGRENT</div><div>Wynajem sprzętu</div></div><div class="doc-meta"><b>'+title+'</b><br>Nr: '+esc(d.number||'—')+'<br>Data: '+esc(date(d.date))+'</div></header>';}
function parties(d){return '<h2>Strony umowy</h2><table><tr><th>Wynajmujący</th><td>'+esc(d.lessor||'—')+'</td><th>Klient</th><td>'+esc(d.customer||'—')+'</td></tr><tr><th>Adres wynajmującego</th><td>'+esc(d.address||'—')+'</td><th>Adres klienta</th><td>'+esc(d.customerAddress||'—')+'</td></tr><tr><th>Kontakt</th><td>'+esc([d.email,d.phone].filter(Boolean).join(' · ')||'—')+'</td><th>Kontakt klienta</th><td>'+esc([d.customerEmail,d.customerPhone].filter(Boolean).join(' · ')||'—')+'</td></tr>'+(d.nip?'<tr><th>NIP klienta</th><td colspan="3">'+esc(d.nip)+'</td></tr>':'')+'</table>';}
function rentalDetails(d){return '<h2>Przedmiot i warunki wynajmu</h2><table><tr><th>Sprzęt</th><td>'+esc(d.product||'—')+'</td><th>Nr seryjny / ID</th><td>'+esc(d.serial||'—')+'</td></tr><tr><th>Wydanie</th><td>'+esc(dt(d.start))+'</td><th>Zwrot</th><td>'+esc(dt(d.end))+'</td></tr><tr><th>Czynsz łącznie</th><td>'+money(d.price)+'</td><th>Kaucja</th><td>'+money(d.deposit)+'</td></tr><tr><th>Miejsce</th><td colspan="3">'+esc(d.place||'ustalane indywidualnie')+'</td></tr></table><h3>Wyposażenie i stan sprzętu</h3><p class="pre">'+esc(d.equipment||'Do uzupełnienia w protokole wydania.')+'</p>'+(d.notes?'<h3>Dodatkowe ustalenia</h3><p class="pre">'+esc(d.notes)+'</p>':'');}
function contract(d){return '<section class="document">'+header(d,'UMOWA NAJMU SPRZĘTU')+parties(d)+rentalDetails(d)+'<h2>§1. Przedmiot i czas najmu</h2><p>Wynajmujący oddaje Najemcy wskazany sprzęt do używania na okres określony w niniejszym dokumencie, a Najemca zobowiązuje się zapłacić uzgodniony czynsz i zwrócić sprzęt w ustalonym terminie.</p><h2>§2. Czynsz i kaucja</h2><p>Czynsz za cały okres wynosi <b>'+money(d.price)+'</b>. Kaucja wynosi <b>'+money(d.deposit)+'</b> i stanowi zabezpieczenie roszczeń wynikających z umowy. Kaucja nie przepada automatycznie. Po zwrocie sprzętu Wynajmujący rozliczy ją i zwróci niewykorzystaną część w terminie uzgodnionym przez strony. Każde potrącenie wymaga wskazania podstawy, kwoty i rozliczenia.</p><h2>§3. Obowiązki Najemcy</h2><p>Najemca zobowiązuje się używać sprzętu zgodnie z przeznaczeniem, instrukcją producenta i przepisami; nie usuwać osłon ani zabezpieczeń; nie dokonywać napraw lub przeróbek bez uzgodnienia; nie udostępniać sprzętu osobom trzecim bez zgody Wynajmującego; chronić sprzęt przed utratą i uszkodzeniem; niezwłocznie zgłaszać awarie, uszkodzenia lub kradzież oraz zwrócić sprzęt z wyposażeniem w ustalonym terminie.</p><h2>§4. Odpowiedzialność</h2><p>Najemca odpowiada za szkody w zakresie, w jakim wynikają z okoliczności, za które ponosi odpowiedzialność zgodnie z umową i prawem, w szczególności z niewłaściwego używania, niezabezpieczenia lub udostępnienia sprzętu osobie trzeciej. Odpowiedzialność nie obejmuje normalnego zużycia ani wad, za które odpowiada Wynajmujący. Wysokość roszczenia ustala się według rzeczywistej szkody, z uwzględnieniem wieku i stanu urządzenia. Żaden zapis nie wyłącza odpowiedzialności, której nie można wyłączyć, ani ustawowych praw konsumenta.</p><h2>§5. Awaria i zwrot</h2><p>W razie nieprawidłowej pracy lub zagrożenia Najemca przerywa używanie sprzętu i niezwłocznie kontaktuje się z Wynajmującym. Zwrot potwierdza protokół wydania i zwrotu. Stan sprzętu oraz ewentualne zastrzeżenia opisuje się w protokole.</p><h2>§6. Oświadczenia i podpisy</h2><p>Najemca potwierdza otrzymanie regulaminu oraz dokumentów i informacji wskazanych w pakiecie, odpowiednio do rodzaju wynajmowanego sprzętu. Umowa nie zastępuje instrukcji producenta.</p><div class="signatures"><div>Wynajmujący — podpis</div><div>Najemca — podpis</div></div></section>';}
function rules(d){return '<section class="document">'+header(d,'REGULAMIN WYNAJMU — KOPIA DLA KLIENTA')+'<p><b>Wynajmujący:</b> '+esc(d.lessor||'—')+', '+esc(d.address||'—')+', '+esc(d.email||'')+', '+esc(d.phone||'')+'.</p><h2>1. Zapytanie i zawarcie umowy</h2><p>Wysłanie formularza na stronie jest zapytaniem, nie rezerwuje sprzętu i nie blokuje terminu. Umowa zostaje zawarta po uzgodnieniu sprzętu, terminu, ceny, kaucji i sposobu wydania oraz zwrotu.</p><h2>2. Cena i płatności</h2><p>Czynsz, kaucja i ewentualne dodatkowe opłaty są przedstawiane przed zawarciem umowy. Kaucja zabezpiecza roszczenia, nie jest automatyczną opłatą ani karą. Rozliczenie kaucji następuje po zwrocie sprzętu; potrącenie wymaga wskazania podstawy i kwoty.</p><h2>3. Wydanie</h2><p>Klient ma możliwość obejrzenia sprzętu i sprawdzenia kompletności. Stan, wyposażenie i widoczne zastrzeżenia zapisuje się w protokole. Wynajmujący przekazuje instrukcję i informacje wymagane dla danego urządzenia.</p><h2>4. Użytkowanie i piecza</h2><p>Klient używa sprzętu zgodnie z przeznaczeniem, instrukcją i przepisami, nie obchodzi zabezpieczeń, nie dokonuje samowolnych napraw i nie udostępnia sprzętu osobom trzecim bez zgody. Chroni sprzęt i zwraca go w uzgodnionym terminie.</p><h2>5. Awaria, szkoda lub kradzież</h2><p>W razie awarii lub zagrożenia klient przerywa pracę i kontaktuje się z Wynajmującym. W przypadku kradzieży lub podejrzenia przestępstwa niezwłocznie zawiadamia Policję i informuje Wynajmującego.</p><h2>6. Odpowiedzialność</h2><p>Klient odpowiada za szkody w zakresie wynikającym z umowy i przepisów prawa. Nie odpowiada za normalne zużycie ani wady, za które odpowiada Wynajmujący. Postanowienia regulaminu nie ograniczają praw konsumenta ani odpowiedzialności, której nie można wyłączyć.</p><h2>7. Zwrot i reklamacje</h2><p>Zwrot potwierdza protokół. Reklamacje można składać na '+esc(d.email||'adres e-mail Wynajmującego')+'. Konsument zachowuje prawa wynikające z obowiązujących przepisów, w tym prawo odstąpienia, jeżeli przysługuje w danej sytuacji.</p><p class="small">Regulamin należy przekazać klientowi przed zawarciem umowy. W razie rozbieżności pierwszeństwo mają bezwzględnie obowiązujące przepisy prawa.</p></section>';}
function protocol(d){return '<section class="document">'+header(d,'PROTOKÓŁ WYDANIA I ZWROTU')+parties(d)+rentalDetails(d)+'<h2>A. Wydanie sprzętu</h2><p>Data i godzina: '+esc(dt(d.start))+'　 Miejsce: '+esc(d.place||'—')+'</p><p>Stan wizualny: ☐ bez uwag　 ☐ zastrzeżenia opisane poniżej</p><p>Kompletność: ☐ komplet　 ☐ braki</p><p>Akcesoria / wyposażenie / uwagi:</p><div class="write-lines"></div><p>Instrukcja producenta i wymagane informacje przekazane: ☐ tak　 ☐ nie　 ☐ nie dotyczy</p><div class="signatures"><div>Wynajmujący — wydanie</div><div>Najemca — odbiór</div></div><h2>B. Zwrot sprzętu</h2><p>Data i godzina: ____________________　 Miejsce: '+esc(d.place||'—')+'</p><p>Stan wizualny: ☐ bez uwag　 ☐ zastrzeżenia opisane poniżej</p><p>Kompletność: ☐ komplet　 ☐ braki</p><p>Opis uszkodzeń / braków / uwag:</p><div class="write-lines"></div><p>Rozliczenie kaucji: ☐ zwrot całości　 ☐ częściowe rozliczenie　 ☐ do rozliczenia</p><p>Kwota i podstawa ewentualnego potrącenia: __________________________________________</p><div class="signatures"><div>Wynajmujący — odbiór</div><div>Najemca — zwrot</div></div><p class="small">Protokół dokumentuje stan w chwili wydania i zwrotu. Nie przesądza samodzielnie o odpowiedzialności za szkodę ani nie wyłącza praw z tytułu wad ukrytych.</p></section>';}
function safety(d){return '<section class="document">'+header(d,'ZAŁĄCZNIK — ZASADY BEZPIECZNEGO UŻYTKOWANIA')+rentalDetails(d)+'<h2>Oświadczenia Najemcy</h2><p>Najemca zobowiązuje się: używać urządzenia zgodnie z przeznaczeniem i instrukcją producenta; stosować wymagane środki ochrony; nie usuwać osłon i zabezpieczeń; nie dopuszczać do obsługi osób nieuprawnionych lub niezdolnych do bezpiecznej obsługi; przerwać pracę w razie awarii, uszkodzenia lub zagrożenia; nie naprawiać ani nie modyfikować sprzętu bez uzgodnienia.</p><p>DIAGRENT nie świadczy szkolenia zawodowego ani usługi operatora. Jeżeli przepisy lub charakter urządzenia wymagają kwalifikacji, uprawnień, szkolenia lub dodatkowego instruktażu, sprzęt może być używany wyłącznie po spełnieniu tych wymagań. Podpis Najemcy nie zastępuje wymaganych kwalifikacji ani obowiązków Wynajmującego.</p><h2>Instrukcja i ostrzeżenia dotyczące konkretnego modelu</h2><p>Model / wersja: _________________________________________________________________</p><p>Instrukcja producenta (nazwa, wersja lub adres): _______________________________________</p><p>Najważniejsze ostrzeżenia i wymagane środki ochrony: </p><div class="write-lines"></div><h2>W razie awarii lub zagrożenia</h2><p>Natychmiast przerwij pracę. Nie uruchamiaj ponownie urządzenia, jeżeli może to stwarzać zagrożenie lub pogłębić uszkodzenie. W razie zagrożenia życia lub zdrowia wezwij odpowiednie służby. Niezwłocznie powiadom DIAGRENT.</p><p>Potwierdzam otrzymanie instrukcji/informacji wskazanej powyżej: ☐ tak　 ☐ nie — wyjaśnić przed wydaniem.</p><div class="signatures"><div>Wynajmujący</div><div>Najemca</div></div></section>';}
function withdrawal(d){return '<section class="document">'+header(d,'POUCZENIE I FORMULARZ ODSTĄPIENIA')+'<h2>Pouczenie</h2><p>Konsumentowi może przysługiwać ustawowe prawo odstąpienia od umowy zawartej na odległość lub poza lokalem przedsiębiorstwa. Co do zasady termin wynosi 14 dni, ale jego początek, długość i wyjątki zależą od okoliczności oraz rodzaju umowy. Sam odbiór osobisty sprzętu nie rozstrzyga o prawie odstąpienia — znaczenie ma sposób zawarcia umowy. Jeżeli prawo odstąpienia przysługuje, konsument może skorzystać z poniższego wzoru, ale nie ma takiego obowiązku.</p><p><b>Adresat:</b> '+esc(d.lessor||'—')+', '+esc(d.address||'—')+', e-mail: '+esc(d.email||'—')+'</p><h2>Wzór oświadczenia</h2><p>Ja/My(*) niniejszym informuję/informujemy(*) o odstąpieniu od umowy najmu sprzętu:</p><p>Sprzęt: '+esc(d.product||'________________________________')+'</p><p>Data zawarcia umowy: __________________________</p><p>Imię i nazwisko konsumenta(-ów): ______________________________________________</p><p>Adres konsumenta(-ów): _______________________________________________________</p><p>Data: __________________　 Podpis (tylko wersja papierowa): __________________</p><p>(*) Niepotrzebne skreślić.</p><p class="small">Nie stosować tego pouczenia jako twierdzenia, że prawo odstąpienia zawsze przysługuje albo nigdy nie przysługuje. W konkretnym przypadku należy przekazać właściwe pouczenie ustawowe.</p></section>';}
function complaint(d){return '<section class="document">'+header(d,'FORMULARZ REKLAMACYJNY')+'<p><b>Adresat:</b> '+esc(d.lessor||'DIAGRENT')+', e-mail: '+esc(d.email||'—')+', adres: '+esc(d.address||'—')+'</p><p>Imię i nazwisko / firma: '+esc(d.customer||'')+'</p><p>Adres / e-mail / telefon: '+esc([d.customerAddress,d.customerEmail,d.customerPhone].filter(Boolean).join(' · '))+'</p><p>Nr umowy: '+esc(d.number||'—')+'　 Sprzęt: '+esc(d.product||'—')+'</p><h2>Opis reklamacji</h2><p>Data i okoliczności zauważenia problemu:</p><div class="write-lines"></div><p>Opis problemu i ewentualne żądanie:</p><div class="write-lines"></div><p>Załączniki (np. zdjęcia): ______________________________________________</p><p>Data: __________________　 Podpis: ______________________________</p><p class="small">Reklamację można złożyć również w inny sposób. Formularz nie ogranicza ustawowych praw klienta. Termin odpowiedzi stosuje się zgodnie z obowiązującymi przepisami.</p></section>';}
function incident(d){return '<section class="document">'+header(d,'ZGŁOSZENIE AWARII / USZKODZENIA / UTRATY')+'<p>Najemca: '+esc(d.customer||'—')+'　 Nr umowy: '+esc(d.number||'—')+'</p><p>Sprzęt: '+esc(d.product||'—')+'　 Nr seryjny: '+esc(d.serial||'—')+'</p><p>Data i godzina zdarzenia: __________________　 Miejsce: __________________</p><p>Rodzaj: ☐ awaria　 ☐ uszkodzenie　 ☐ utrata　 ☐ kradzież　 ☐ wypadek　 ☐ inne</p><p>Opis zdarzenia i okoliczności:</p><div class="write-lines"></div><p>Czy wystąpiło zagrożenie lub obrażenia? __________________________________________</p><p>Podjęte działania / wezwanie służb / numer zgłoszenia: </p><div class="write-lines"></div><p>Zdjęcia / świadkowie / załączniki: ______________________________________________</p><p>Data i podpis Najemcy: ______________________________</p><p class="small">W razie zagrożenia natychmiast przerwij pracę i wezwij odpowiednie służby. Nie uruchamiaj ponownie urządzenia, jeśli może to zwiększyć zagrożenie lub szkodę. Niezwłocznie poinformuj DIAGRENT.</p></section>';}
const builders={contract,rules,protocol,safety,withdrawal,complaint,incident};
const emailPdfDiagnostics=[];
function emailPdfLog(stage,details={}){
 const entry={time:new Date().toISOString(),stage,...details};
 emailPdfDiagnostics.push(entry);
 console.info('[DIAGRENT PDF]',entry);
 const panel=$('doc-pdf-diagnostics');
 if(panel){panel.hidden=false;panel.textContent=emailPdfDiagnostics.map(x=>JSON.stringify(x)).join('\n');}
}
async function buildEmailPdfAttachments(d){
 const kinds=['rules','safety','withdrawal','complaint','incident'];
 const names={rules:'Regulamin-wynajmu.pdf',safety:'Zasady-bezpiecznego-uzytkowania.pdf',withdrawal:'Pouczenie-o-odstapieniu.pdf',complaint:'Formularz-reklamacyjny.pdf',incident:'Zgloszenie-awarii-lub-uszkodzenia.pdf'};
 emailPdfDiagnostics.length=0;
 emailPdfLog('START',{count:kinds.length,html2pdfType:typeof window.html2pdf,userAgent:navigator.userAgent});
 if(typeof window.html2pdf!=='function')throw new Error('Nie załadowano generatora PDF. Odśwież panel i spróbuj ponownie.');
 const css='@page{size:A4;margin:16mm}*{box-sizing:border-box}body{font:11pt/1.48 Arial,sans-serif;color:#252525;margin:0}.document{width:178mm;min-height:250mm;padding:0;background:#fff}.doc-head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #f28b35;padding-bottom:10px;margin-bottom:18px}.brand{font-size:21pt;font-weight:900;letter-spacing:1px}.doc-meta{text-align:right;font-size:9pt}h2{font-size:13pt;margin:17px 0 7px;border-bottom:1px solid #ddd;padding-bottom:4px}h3{font-size:11pt;margin:14px 0 5px}p{margin:6px 0}table{width:100%;border-collapse:collapse;font-size:9pt}td,th{border:1px solid #ddd;padding:6px;text-align:left;vertical-align:top}th{background:#f6f2ed;width:17%}.pre{white-space:pre-wrap}.write-lines{height:65px;border-bottom:1px solid #aaa;margin:6px 0 14px;background:repeating-linear-gradient(to bottom,transparent 0,transparent 21px,#ddd 22px)}.small{font-size:8.5pt;color:#555;margin-top:14px}';
 const out=[];
 for(const kind of kinds){
  const host=document.createElement('div');host.id='diagrent-email-pdf-'+kind;host.style.cssText='position:fixed;left:0;top:0;width:210mm;background:#fff;z-index:2147483647;pointer-events:none;opacity:0;';
  host.innerHTML='<style>'+css+'</style>'+builders[kind](d);document.body.appendChild(host);
  try{
   const source=host.querySelector('.document');
   const rect=source?.getBoundingClientRect();
   const sourceInfo={kind,name:names[kind],htmlLength:source?.innerHTML?.length||0,textLength:source?.innerText?.length||0,childCount:source?.children?.length||0,scrollWidth:source?.scrollWidth||0,scrollHeight:source?.scrollHeight||0,rect:rect?{width:Math.round(rect.width),height:Math.round(rect.height),x:Math.round(rect.x),y:Math.round(rect.y)}:null,display:source?getComputedStyle(source).display:null};
   emailPdfLog('SOURCE_DOM',sourceInfo);
   if(!source||sourceInfo.textLength<80)throw new Error('Dokument źródłowy jest pusty: '+names[kind]);
   const worker=window.html2pdf().set({margin:[16,16,16,16],filename:names[kind],image:{type:'jpeg',quality:.94},html2canvas:{scale:2,useCORS:true,backgroundColor:'#ffffff',windowWidth:794,windowHeight:1123,onclone:clonedDocument=>{const clonedHost=clonedDocument.getElementById(host.id);if(!clonedHost)throw new Error('Nie znaleziono dokumentu do renderowania: '+names[kind]);clonedHost.style.cssText='position:static;left:auto;top:auto;width:210mm;margin:0;background:#fff;z-index:auto;opacity:1;';const clonedSource=clonedHost.querySelector('.document');emailPdfLog('CLONED_DOM',{kind,found:!!clonedSource,textLength:clonedSource?.innerText?.length||0,htmlLength:clonedSource?.innerHTML?.length||0,rect:clonedSource?{width:Math.round(clonedSource.getBoundingClientRect().width),height:Math.round(clonedSource.getBoundingClientRect().height)}:null});}},jsPDF:{unit:'mm',format:'a4',orientation:'portrait'},pagebreak:{mode:['css','legacy']}}).from(source);
   const canvas=await worker.toCanvas().get('canvas');
   let min=255,max=0,sum=0,samples=0;
   const ctx=canvas.getContext('2d',{willReadFrequently:true});
   const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
   for(let y=0;y<canvas.height;y+=Math.max(1,Math.floor(canvas.height/80))){for(let x=0;x<canvas.width;x+=Math.max(1,Math.floor(canvas.width/80))){const k=(y*canvas.width+x)*4;const lum=(pixels[k]+pixels[k+1]+pixels[k+2])/3;min=Math.min(min,lum);max=Math.max(max,lum);sum+=lum;samples++;}}
   const canvasInfo={kind,width:canvas.width,height:canvas.height,bytes:canvas.width*canvas.height*4,sampledPixels:samples,minLuminance:Math.round(min),maxLuminance:Math.round(max),averageLuminance:Math.round(sum/samples)};
   emailPdfLog('CANVAS_RENDERED',canvasInfo);
   if(canvas.width<100||canvas.height<100||max-min<3)throw new Error('Renderowanie zwróciło pusty lub jednolity obraz: '+names[kind]);
   const data=await worker.toPdf().outputPdf('datauristring');
   const base64=String(data).split(',')[1];if(!base64)throw new Error('Nie udało się zakodować pliku '+names[kind]);
   const decoded=atob(base64);
   const pages=(decoded.match(/\/Type\s*\/Page\b/g)||[]).length;
   const pdfInfo={kind,name:names[kind],dataUriLength:String(data).length,base64Length:base64.length,decodedBytes:decoded.length,pdfHeader:decoded.slice(0,8),pageMarkers:pages,hasEof:decoded.includes('%%EOF')};
   emailPdfLog('PDF_CREATED',pdfInfo);
   if(decoded.length<1000||decoded.slice(0,5)!=='%PDF-'||!pdfInfo.hasEof)throw new Error('Wygenerowany plik '+names[kind]+' jest pusty lub nie jest prawidłowym PDF.');
   out.push({name:names[kind],mimeType:'application/pdf',base64});
  }catch(error){emailPdfLog('ERROR',{kind,name:names[kind],message:error?.message||String(error),stack:error?.stack||null});throw error;}
  finally{host.remove();}
 }
 emailPdfLog('ALL_PDFS_READY',{count:out.length,files:out.map(x=>({name:x.name,base64Length:x.base64.length}))});
 return out;
}
async function sendDocumentEmail(){
 const d=readData(),email=d.customerEmail;
 if(!email){$('doc-status').textContent='Uzupełnij adres e-mail klienta.';return;}
 if(!v('doc-rental-select')){$('doc-status').textContent='Wybierz konkretny wynajem z listy przed wysyłką.';return;}
 if(!d.customer||!d.product||!d.start||!d.end){$('doc-status').textContent='Wybierz wynajem i uzupełnij dane klienta, sprzętu oraz terminu.';return;}
 const btn=$('doc-email');btn.disabled=true;const old=btn.textContent;btn.textContent='Generowanie PDF i wysyłka…';
 try{
  const attachments=await buildEmailPdfAttachments(d);
  const {data:{session}}=await window.diagrentSupabase.auth.getSession();
  if(!session?.access_token)throw new Error('Sesja administratora wygasła. Zaloguj się ponownie.');
  const send=async(allowResend)=>{const response=await fetch(window.DIAGRENT_SUPABASE_URL+'/functions/v1/send-rental-documents',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+session.access_token,'apikey':window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY},body:JSON.stringify({rental_id:v('doc-rental-select'),request_id:crypto.randomUUID(),attachments,allow_resend:allowResend})});return {response,result:await response.json().catch(()=>({}))};};
  let outcome=await send(false);
  if(outcome.result.already_sent&&confirm('Pakiet dokumentów był już wysłany do klienta. Czy na pewno wysłać go ponownie?'))outcome=await send(true);
  if(!outcome.response.ok||outcome.result.success!==true)throw new Error(outcome.result.error||'Nie udało się wysłać wiadomości.');
  $('doc-status').textContent='Wysłano wiadomość do '+email+' z kompletem 5 dokumentów PDF. Historia wysyłek jest dostępna w Ustawieniach.';
 }catch(e){emailPdfLog('SEND_FAILED',{message:e?.message||String(e),stack:e?.stack||null});$('doc-status').textContent='Wysyłka nie powiodła się: '+(e.message||e)+' Szczegóły: rozwiń Diagnostyka PDF poniżej.'; }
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
 const body='Dzień dobry,\n\nprzekazuję dokumenty dotyczące wynajmu sprzętu DIAGRENT.\n\nSprzęt: '+(d.product||'—')+'\nTermin: '+dt(d.start)+' – '+dt(d.end)+'\nCzynsz: '+money(d.price)+'\nKaucja: '+money(d.deposit)+'\n\nProszę o zapoznanie się z dokumentami i podpisanie umowy oraz protokołu w odpowiednich miejscach.\n\nDIAGRENT\n'+(d.email||'')+'\n'+(d.phone||'')+'\n\nWiadomość nie zawiera załączników automatycznie — dołącz zapisany PDF pakietu.';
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
document.getElementById('doc-pdf-copy-logs')?.addEventListener('click',async()=>{const text=emailPdfDiagnostics.map(x=>JSON.stringify(x,null,2)).join('\n\n');try{await navigator.clipboard.writeText(text);$('doc-status').textContent='Logi diagnostyczne skopiowane.';}catch(e){$('doc-status').textContent='Nie udało się skopiować logów. Zaznacz i skopiuj tekst w sekcji Diagnostyka PDF.';}});
})();