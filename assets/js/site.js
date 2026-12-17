document.addEventListener('DOMContentLoaded',()=>{
 const menu=document.querySelector('.menu'),nav=document.querySelector('nav');
 if(menu&&nav){
  menu.addEventListener('click',()=>{
   const open=nav.classList.toggle('open');
   menu.setAttribute('aria-expanded',String(open));
   menu.textContent=open?'✕':'☰';
  });
  nav.querySelectorAll('a').forEach(a=>a.addEventListener('click',()=>{
   nav.classList.remove('open');
   menu.setAttribute('aria-expanded','false');
   menu.textContent='☰';
  }));
 }
 document.querySelectorAll('[data-year]').forEach(e=>e.textContent=new Date().getFullYear());
});
