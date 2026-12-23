(() => {
  const hasValue = value => value !== null && value !== undefined && String(value).trim() !== "";

  const setText = (key, value) => {
    // Zachowaj treść wpisaną bezpośrednio w HTML, gdy publiczne API nie udostępnia pola.
    // Przykład: pickup_place nie jest już częścią public_lessor_details.
    if (!hasValue(value)) return;
    document.querySelectorAll('[data-lessor-field="' + key + '"], [data-site-field="' + key + '"]').forEach(node => {
      node.textContent = String(value).trim();
    });
  };

  const setEmail = value => {
    const email = hasValue(value) ? String(value).trim() : "";
    document.querySelectorAll('[data-lessor-email-link], [data-site-email-link]').forEach(node => {
      if (email) {
        node.href = "mailto:" + email;
        if (!node.hasAttribute("data-site-email-button")) node.textContent = email;
      } else {
        node.removeAttribute("href");
        if (node.hasAttribute("data-site-email-button")) {
          node.hidden = true;
        } else if (node.hasAttribute("data-site-email-text")) {
          const line = node.closest(".contactline");
          if (line) line.hidden = true;
        }
      }
    });
  };

  const setPhone = value => {
    const phone = hasValue(value) ? String(value).trim() : "";
    document.querySelectorAll("[data-site-phone-link], [data-site-whatsapp-link]").forEach(node => {
      if (phone) {
        node.href = node.hasAttribute("data-site-whatsapp-link")
          ? "https://wa.me/" + phone.replace(/\D/g, "")
          : "tel:" + phone.replace(/[^\d+]/g, "");
        if (!node.hasAttribute("data-site-whatsapp-link")) node.textContent = phone;
      } else {
        node.removeAttribute("href");
        if (node.hasAttribute("data-site-whatsapp-link")) {
          node.hidden = true;
        } else {
          const line = node.closest(".contactline");
          if (line) line.hidden = true;
        }
      }
    });
  };

  async function loadFacebookLink(db) {
    const links = document.querySelectorAll("[data-site-facebook-link]");
    if (!links.length) return;
    links.forEach(node => { node.hidden = true; node.removeAttribute("href"); });
    try {
      const { data, error } = await db.rpc("public_contact_links");
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      const value = String(row?.facebook_url || "").trim();
      if (!value) return;
      const url = new URL(value);
      if (url.protocol !== "https:" || !/(^|\.)facebook\.com$/i.test(url.hostname)) return;
      links.forEach(node => { node.href = url.href; node.hidden = false; });
    } catch (error) {
      console.warn("DIAGRENT public Facebook link unavailable", error);
    }
  }

  async function load() {
    try {
      if (!window.supabase || !window.DIAGRENT_SUPABASE_URL || !window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY) throw new Error("Brak konfiguracji połączenia.");
      const db = window.supabase.createClient(window.DIAGRENT_SUPABASE_URL, window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY);
      const { data, error } = await db.rpc("public_lessor_details");
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) throw new Error("Dane DIAGRENT nie zostały jeszcze uzupełnione w panelu.");
      ["full_name", "email", "phone", "pickup_place"].forEach(key => setText(key, row[key]));
      setEmail(row.email);
      setPhone(row.phone);
      void loadFacebookLink(db);
      document.querySelectorAll("[data-lessor-loading]").forEach(node => { node.hidden = true; });
      document.querySelectorAll("[data-lessor-error]").forEach(node => { node.hidden = true; });
    } catch (error) {
      document.querySelectorAll("[data-lessor-loading]").forEach(node => { node.hidden = true; });
      document.querySelectorAll("[data-lessor-error]").forEach(node => {
        node.hidden = false;
        node.textContent = "Nie udało się pobrać danych DIAGRENT. " + (error?.message || "");
      });
      console.error("DIAGRENT public settings unavailable", error);
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", load, { once: true });
  else load();
})();
