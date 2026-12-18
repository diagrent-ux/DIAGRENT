(() => {
  if (location.pathname.startsWith('/admin')) return;
  let initialized = false;
  let active = false;
  let sessionId = null;
  let db = null;
  let pagePath = "";
  let referrerHost = null;
  const init = () => {
    if (initialized || !active || !window.supabase || !window.DIAGRENT_SUPABASE_URL || !window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY) return;
    initialized = true;
    try {
      sessionId = sessionStorage.getItem('diagrent_analytics_session');
      if (!sessionId) {
        sessionId = crypto.randomUUID();
        sessionStorage.setItem('diagrent_analytics_session', sessionId);
      }
    } catch (_) { return; }
    db = window.supabase.createClient(window.DIAGRENT_SUPABASE_URL, window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY);
    pagePath = location.pathname + location.search.slice(0, 100);
    referrerHost = (() => { try { const host = document.referrer ? new URL(document.referrer).hostname : null; return host && host !== location.hostname && host !== 'www.' + location.hostname ? host : null; } catch (_) { return null; } })();
    window.DIAGRENT_TRACK = async (eventType, product = null) => {
      if (!active || !db) return;
      const allowed = ['page_view','product_view','rent_click','rental_form_start','rental_submit_success'];
      if (!allowed.includes(eventType)) return;
      try {
        await db.from('site_events').insert({ event_type:eventType, page_path:pagePath, product_id:product?.id||null, product_name:product?.name||null, session_id:sessionId, referrer_host:referrerHost });
      } catch (error) { console.debug('DIAGRENT analytics unavailable', error); }
    };
    window.DIAGRENT_TRACK('page_view');
    document.addEventListener('click', event => {
      const button = event.target.closest('[data-select-product]');
      if (!button) return;
      const card = button.closest('[data-product-id]');
      window.DIAGRENT_TRACK('rent_click', { id:button.dataset.selectProduct, name:card?.querySelector('h2')?.textContent?.trim()||null });
    });
    let formStarted = false;
    document.getElementById('rental-inquiry-form')?.addEventListener('focusin', () => {
      if (formStarted) return;
      formStarted = true;
      window.DIAGRENT_TRACK('rental_form_start');
    });
    document.addEventListener('diagrent:rental-success', () => window.DIAGRENT_TRACK('rental_submit_success'));
    const cards = Array.from(document.querySelectorAll('#public-products [data-product-id]'));
    const seen = new Set();
    const trackCard = card => {
      const id = card.dataset.productId;
      if (!id || seen.has(id)) return;
      seen.add(id);
      window.DIAGRENT_TRACK('product_view', { id, name:card.querySelector('h2')?.textContent?.trim()||null });
    };
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(entries => entries.forEach(entry => {
        if (entry.isIntersecting) { trackCard(entry.target); observer.unobserve(entry.target); }
      }), { threshold:0.35 });
      cards.forEach(card => observer.observe(card));
    } else cards.forEach(trackCard);
  };
  const update = event => {
    active = event.detail?.analytics === true;
    if (active) init();
    else {
      window.DIAGRENT_TRACK = undefined;
      try { sessionStorage.removeItem('diagrent_analytics_session'); } catch (_) {}
    }
  };
  window.addEventListener('diagrent:consent-change', update);
  if (window.DIAGRENT_CONSENT?.analytics === true) { active = true; init(); }
})();