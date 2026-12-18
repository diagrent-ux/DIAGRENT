(() => {
  const setText = (key, value) => {
    document.querySelectorAll('[data-lessor-field="' + key + '"], [data-site-field="' + key + '"]').forEach(node => {
      node.textContent = value || "Nie uzupełniono";
    });
  };
  const setEmail = value => {
    document.querySelectorAll('[data-lessor-email-link], [data-site-email-link]').forEach(node => {
      if (value) {
        node.href = "mailto:" + value;
        if (node.hasAttribute("data-site-email-link")) node.textContent = value;
      } else {
        node.removeAttribute("href");
        node.textContent = "Nie uzupełniono";
      }
    });
  };
  const setPhone = value => {
    document.querySelectorAll("[data-site-phone-link], [data-site-whatsapp-link]").forEach(node => {
      if (value) {
        node.href = node.hasAttribute("data-site-whatsapp-link") ? "https://wa.me/" + String(value).replace(/\D/g, "") : "tel:" + String(value).replace(/[^+\d]/g, "");
        node.textContent = value;
      } else {
        node.removeAttribute("href");
        node.textContent = "Nie uzupełniono";
      }
    });
  };
  async function load() {
    try {
      if (!window.supabase || !window.DIAGRENT_SUPABASE_URL || !window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY) throw new Error("Brak konfiguracji połączenia.");
      const db = window.supabase.createClient(window.DIAGRENT_SUPABASE_URL, window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY);
      const { data, error } = await db.rpc("public_lessor_details");
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) throw new Error("Dane DIAGRENT nie zostały jeszcze uzupełnione w panelu.");
      ["full_name", "postal_address", "email", "phone"].forEach(key => setText(key, row[key]));
      const pickupPlace = row.pickup_place || "Grodzisk Wielkopolski";
      const pickupPlaceLocative = pickupPlace.trim() === "Grodzisk Wielkopolski" ? "Grodzisku Wielkopolskim" : pickupPlace;
      setText("pickup_place", pickupPlaceLocative);
      setEmail(row.email);
      setPhone(row.phone);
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