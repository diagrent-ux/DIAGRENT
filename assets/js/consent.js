(() => {
  const KEY = "diagrent_consent_v1";
  const read = () => {
    try {
      const value = JSON.parse(localStorage.getItem(KEY) || "null");
      if (value && value.version === 1) return { necessary: true, analytics: value.analytics === true, marketing: false, updatedAt: value.updatedAt || null };
    } catch (_) {}
    return null;
  };
  let consent = read();
  const style = document.createElement("style");
  style.textContent = `
    #diagrent-consent{position:fixed;z-index:10000;left:16px;right:16px;bottom:16px;max-width:760px;margin:auto;background:#fff;color:#252525;border:1px solid #ded8cf;border-radius:16px;box-shadow:0 12px 50px #0003;padding:22px;font:14px/1.5 Arial,sans-serif}
    #diagrent-consent h2{font-size:20px;margin:0 0 8px;color:#17233a}
    #diagrent-consent p{margin:0 0 14px;color:#555}
    #diagrent-consent .dc-actions{display:flex;flex-wrap:wrap;gap:9px}
    #diagrent-consent button{border:1px solid #d5d5d5;border-radius:9px;padding:11px 15px;font-weight:700;cursor:pointer;background:#fff;color:#252525}
    #diagrent-consent button.primary{background:#f2a900;border-color:#f2a900;color:#171717}
    #diagrent-consent .dc-settings{border-top:1px solid #eee;margin-top:14px;padding-top:14px}
    #diagrent-consent label{display:flex;align-items:center;gap:9px;margin:10px 0;font-weight:600}
    #diagrent-consent input{width:18px;height:18px}
    #diagrent-privacy-open{position:fixed;z-index:9998;left:12px;bottom:12px;border:1px solid #d5d5d5;border-radius:22px;background:#fff;color:#252525;padding:8px 12px;font:12px Arial,sans-serif;box-shadow:0 2px 10px #0002;cursor:pointer}
    @media(max-width:520px){#diagrent-consent{left:8px;right:8px;bottom:8px;padding:17px}#diagrent-consent .dc-actions button{flex:1 1 100%}}
  `;
  document.head.appendChild(style);
  const root = document.createElement("section");
  root.id = "diagrent-consent";
  root.hidden = true;
  root.setAttribute("role","dialog");
  root.setAttribute("aria-modal","true");
  root.setAttribute("aria-labelledby","dc-title");
  root.innerHTML = `
    <h2 id="dc-title">Ustawienia prywatności</h2>
    <p>Używamy niezbędnych technologii do działania strony. Za Twoją zgodą możemy również prowadzić anonimowe statystyki odwiedzin i korzystania z katalogu. Wybór możesz zmienić w dowolnym momencie.</p>
    <div class="dc-actions">
      <button type="button" class="primary" data-dc="all">Akceptuję wszystkie</button>
      <button type="button" data-dc="reject">Odrzucam opcjonalne</button>
      <button type="button" data-dc="settings">Ustawienia</button>
    </div>
    <div class="dc-settings" hidden>
      <label><input type="checkbox" checked disabled> Niezbędne – zawsze aktywne</label>
      <label><input type="checkbox" data-dc-analytics> Statystyczne – anonimowa analityka DIAGRENT</label>
      <p>Technologie marketingowe nie są obecnie używane przez DIAGRENT.</p>
      <div class="dc-actions"><button type="button" class="primary" data-dc="save">Zapisz wybór</button><button type="button" data-dc="back">Wróć</button></div>
    </div>`;
  document.body.appendChild(root);
  const manage = document.createElement("button");
  manage.id = "diagrent-privacy-open";
  manage.type = "button";
  manage.textContent = "Ustawienia prywatności";
  manage.setAttribute("aria-label","Otwórz ustawienia prywatności");
  document.body.appendChild(manage);
  const settings = root.querySelector(".dc-settings");
  const analyticsBox = root.querySelector("[data-dc-analytics]");
  const publish = next => {
    consent = { necessary: true, analytics: next.analytics === true, marketing: false, updatedAt: new Date().toISOString() };
    try { localStorage.setItem(KEY, JSON.stringify({ version: 1, analytics: consent.analytics, updatedAt: consent.updatedAt })); } catch (_) {}
    window.DIAGRENT_CONSENT = consent;
    window.dispatchEvent(new CustomEvent("diagrent:consent-change", { detail: consent }));
    root.hidden = true;
    settings.hidden = true;
    manage.hidden = false;
  };
  const open = () => {
    analyticsBox.checked = consent?.analytics === true;
    root.hidden = false;
    settings.hidden = true;
    manage.hidden = true;
  };
  root.addEventListener("click", event => {
    const action = event.target.closest("[data-dc]")?.dataset.dc;
    if (action === "all") publish({ analytics: true });
    if (action === "reject") publish({ analytics: false });
    if (action === "settings") settings.hidden = false;
    if (action === "back") settings.hidden = true;
    if (action === "save") publish({ analytics: analyticsBox.checked });
  });
  manage.addEventListener("click", open);
  document.querySelectorAll("[data-privacy-settings]").forEach(link => link.addEventListener("click", event => { event.preventDefault(); open(); }));
  window.DIAGRENT_CONSENT = consent || { necessary: true, analytics: false, marketing: false, updatedAt: null };
  if (!consent) open();
  else manage.hidden = false;
})();