(() => {
  const cfg = window;
  if (!window.supabase || !cfg.DIAGRENT_SUPABASE_URL || !cfg.DIAGRENT_SUPABASE_PUBLISHABLE_KEY) return;
  if (location.pathname.startsWith('/admin')) return;
  let sessionId;
  try {
    sessionId = sessionStorage.getItem('diagrent_analytics_session');
    if (!sessionId) {
      sessionId = crypto.randomUUID();
      sessionStorage.setItem('diagrent_analytics_session', sessionId);
    }
  } catch (_) { return; }
  const db = window.supabase.createClient(cfg.DIAGRENT_SUPABASE_URL, cfg.DIAGRENT_SUPABASE_PUBLISHABLE_KEY);
  const pagePath = location.pathname + location.search.slice(0, 100);
  const referrerHost = (() => { try { return document.referrer ? new URL(document.referrer).hostname : null; } catch (_) { return null; } })();
  window.DIAGRENT_TRACK = async (eventType, product = null) => {
    const allowed = ['page_view','product_view','rent_click','rental_form_start','rental_submit_success'];
    if (!allowed.includes(eventType)) return;
    try {
      await db.from('site_events').insert({
        event_type: eventType,
        page_path: pagePath,
        product_id: product?.id || null,
        product_name: product?.name || null,
        session_id: sessionId,
        referrer_host: referrerHost
      });
    } catch (error) { console.debug('DIAGRENT analytics unavailable', error); }
  };
  window.DIAGRENT_TRACK('page_view');
  document.addEventListener('click', event => {
    const rentButton = event.target.closest('[data-select-product]');
    if (rentButton) {
      const card = rentButton.closest('[data-product-id]');
      window.DIAGRENT_TRACK('rent_click', {
        id: rentButton.dataset.selectProduct,
        name: card?.querySelector('h2')?.textContent?.trim() || null
      });
      return;
    }
    if (event.target.closest('#rental-inquiry-form button[type="submit"]')) {
      window.DIAGRENT_TRACK('rental_form_start');
    }
  });
  document.addEventListener('diagrent:rental-success', () => window.DIAGRENT_TRACK('rental_submit_success'));
})();