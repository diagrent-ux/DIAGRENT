document.addEventListener('DOMContentLoaded',()=>{const menu=document.querySelector('.menu'),nav=document.querySelector('nav');if(menu&&nav){menu.addEventListener('click',()=>{const open=nav.classList.toggle('open');menu.setAttribute('aria-expanded',String(open));menu.textContent=open?'✕':'☰'});nav.querySelectorAll('a').forEach(a=>a.addEventListener('click',()=>{nav.classList.remove('open');menu.setAttribute('aria-expanded','false');menu.textContent='☰'}))}const y=document.querySelectorAll('[data-year]');y.forEach(e=>e.textContent=new Date().getFullYear());
const rentalForm=document.querySelector('#rental-inquiry-form');
if(rentalForm){
 const start=document.querySelector('#rental-start'),end=document.querySelector('#rental-end'),daysOut=document.querySelector('#rental-days'),totalOut=document.querySelector('#rental-total'),message=document.querySelector('#rental-form-message');
 const pricePerDay=180;
 const updateRentalQuote=()=>{
  if(!start.value||!end.value){daysOut.textContent='—';totalOut.textContent='—';end.setCustomValidity('');return}
  const from=new Date(start.value),to=new Date(end.value),diff=to-from;
  if(!Number.isFinite(diff)||diff<=0){daysOut.textContent='—';totalOut.textContent='—';end.setCustomValidity('Data zwrotu musi być późniejsza niż data odbioru.');return}
  end.setCustomValidity('');
  const days=Math.ceil(diff/(24*60*60*1000));
  daysOut.textContent=days+' '+(days===1?'doba':(days%10>=2&&days%10<=4&&(days%100<12||days%100>14)?'doby':'dób'));
  totalOut.textContent=(days*pricePerDay).toLocaleString('pl-PL')+' zł';
 };
 start.addEventListener('change',()=>{end.min=start.value;updateRentalQuote()});
 end.addEventListener('change',updateRentalQuote);
 rentalForm.addEventListener('submit',event=>{event.preventDefault();message.textContent='Formularz jest przygotowany, ale nie jest jeszcze połączony z wysyłką. Zapytania nie zostało wysłane. Integrację uruchomimy w kolejnym etapie.'});
 updateRentalQuote();
}});