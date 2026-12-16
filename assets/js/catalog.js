(() => {
  const target = document.getElementById("public-products");
  if (!target || !window.supabase || !window.DIAGRENT_SUPABASE_URL || !window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY) return;
  const db = window.supabase.createClient(window.DIAGRENT_SUPABASE_URL, window.DIAGRENT_SUPABASE_PUBLISHABLE_KEY);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch]));
  const money = value => Number(value || 0).toLocaleString("pl-PL") + " zł";
  async function render() {
    const { data, error } = await db.from("products")
      .select("id,name,category,description,specifications,daily_price,deposit,image_path,availability_note")
      .eq("active", true).order("created_at", { ascending: true });
    if (error) {
      target.innerHTML = '<p class="notice">Nie udało się teraz pobrać oferty. Spróbuj ponownie później lub skontaktuj się telefonicznie.</p>';
      return;
    }
    if (!data?.length) {
      target.innerHTML = '<p class="notice">Obecnie nie ma aktywnych produktów w katalogu. Skontaktuj się z nami, aby zapytać o ofertę.</p>';
      return;
    }
    target.innerHTML = data.map(product => {
      const specs = product.specifications && typeof product.specifications === "object"
        ? Object.entries(product.specifications).map(([key, value]) => '<li><b>' + esc(key) + ':</b> ' + esc(value) + '</li>').join("")
        : "";
      const imageUrl = product.image_path
        ? db.storage.from("product-images").getPublicUrl(product.image_path).data.publicUrl
        : "";
      const image = imageUrl
        ? '<img src="' + esc(imageUrl) + '" alt="' + esc(product.name) + '" loading="lazy" style="width:100%;height:220px;object-fit:contain;background:#f5f7fa;border-radius:12px">'
        : '<div class="product-placeholder" style="height:220px">🔧</div>';
      return '<article class="card">' + image +
        '<span class="tag">' + esc(product.category || "Sprzęt") + '</span>' +
        '<h2 style="font-size:25px;margin:12px 0">' + esc(product.name) + '</h2>' +
        '<p class="muted">' + esc(product.description) + '</p>' +
        (specs ? '<ul class="list">' + specs + '</ul>' : '') +
        '<div style="display:flex;gap:22px;flex-wrap:wrap;margin:18px 0">' +
        '<div><div class="eyebrow">Cena wynajmu</div><strong style="font-size:25px;color:var(--navy)">' + money(product.daily_price) + ' <small style="font-size:13px">/ doba</small></strong></div>' +
        '<div><div class="eyebrow">Kaucja zwrotna</div><strong style="font-size:25px;color:var(--navy)">' + money(product.deposit) + '</strong></div></div>' +
        (product.availability_note ? '<p class="notice">' + esc(product.availability_note) + '</p>' : '') +
        '<button class="btn" type="button" data-select-product="' + esc(product.id) + '">Zapytaj o ten produkt →</button></article>';
    }).join("");
    target.querySelectorAll("[data-select-product]").forEach(button => button.addEventListener("click", () => {
      const select = document.getElementById("rental-product");
      if (select) {
        select.value = button.dataset.selectProduct;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }
      document.getElementById("zapytanie")?.scrollIntoView({ behavior: "smooth" });
    }));
  }
  render();
})();