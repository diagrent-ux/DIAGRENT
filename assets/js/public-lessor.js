(() => {
  const fields = ["full_name", "postal_address", "email", "phone"];
  const setText = (key, value) => {
    document.querySelectorAll('[data-lessor-field="' + key + '"]').forEach(node => {
      node.textContent = value || "Nie uzupełniono";
    });
  };
  const setEmail = value => {
    document.querySelectorAll('[data-lessor-email-link]').forEach(node => {
      if (value) { node.href = "mailto:" + value; node.textContent = value; }
      else { node.removeAttribute("href"); node.textContent = "Nie uzupełniono"; }
    });
  };
  async function load() {
    try {
      if (!window.supabase || !window.DIAGRENT_SUPABASE_URL || !window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY) throw new Error("Brak konfiguracji połączenia.");
      const db = window.supabase.createClient(window.DIAGRENT_SUPABASE_URL, window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY);
      const { data, error } = await db.rpc("public_lessor_details");
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) throw new Error("Dane usługodawcy nie zostały jeszcze uzupełnione w panelu.");
      fields.forEach(key => setText(key, row[key]));
      setEmail(row.email);
      document.querySelectorAll("[data-lessor-loading]").forEach(node => { node.hidden = true; });
      document.querySelectorAll("[data-lessor-error]").forEach(node => { node.hidden = true; });
    } catch (error) {
      document.querySelectorAll("[data-lessor-loading]").forEach(node => { node.hidden = true; });
      document.querySelectorAll("[data-lessor-error]").forEach(node => {
        node.hidden = false;
        node.textContent = "Nie udało się pobrać danych usługodawcy. " + (error?.message || "");
      });
      console.error("DIAGRENT public lessor details unavailable", error);
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", load, { once: true });
  else load();
})();
