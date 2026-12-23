(function(){
 const db=window.diagrentSupabase;
 const input=document.getElementById('vacation-notice-days');
 const button=document.getElementById('vacation-notice-save');
 const status=document.getElementById('vacation-notice-status');
 if(!db||!input||!button||!status)return;
 async function load(){
  status.textContent='Wczytywanie ustawienia…';
  try{
   const {data,error}=await db.from('lessor_settings').select('vacation_notice_days').eq('id',1).maybeSingle();
   if(error)throw error;
   input.value=String(data?.vacation_notice_days??7);
   status.textContent='Aktualne ustawienie zostało wczytane.';
  }catch(error){
   status.textContent='Nie udało się wczytać ustawienia: '+(error?.message||String(error));
  }
 }
 async function save(){
  const value=Number(input.value);
  if(!Number.isInteger(value)||value<0||value>90){
   status.textContent='Wpisz liczbę całkowitą od 0 do 90.';
   return;
  }
  button.disabled=true;
  status.textContent='Zapisywanie…';
  try{
   const {data:existing,error:readError}=await db.from('lessor_settings').select('id').eq('id',1).maybeSingle();
   if(readError)throw readError;
   if(!existing)throw new Error('Nie znaleziono rekordu ustawień wynajmującego.');
   const {error}=await db.from('lessor_settings').update({vacation_notice_days:value,updated_at:new Date().toISOString()}).eq('id',1);
   if(error)throw error;
   const {data:verified,error:verifyError}=await db.from('lessor_settings').select('vacation_notice_days').eq('id',1).maybeSingle();
   if(verifyError)throw verifyError;
   if(Number(verified?.vacation_notice_days)!==value)throw new Error('Baza nie potwierdziła zapisanej wartości.');
   status.textContent='Zapisano. Pasek będzie widoczny '+(value===0?'od pierwszego dnia urlopu.':value+' dni przed urlopem.')+' Po zakończeniu urlopu zniknie.';
  }catch(error){
   status.textContent='Nie udało się zapisać ustawienia: '+(error?.message||String(error));
  }finally{button.disabled=false;}
 }
 button.addEventListener('click',save);
 load();
})();