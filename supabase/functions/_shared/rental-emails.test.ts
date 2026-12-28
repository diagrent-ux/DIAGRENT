import {
  appendManualInformationToDocumentsParagraph,
  buildVideoInstructionBlock,
  buildRentalEmailSupplement,
  buildRentalOrderNumberBlock,
  describeEmailProviderRejection,
  inspectRentalEmailAttachment,
  type RentalEmailAttachment,
  prepareRentalEmailBody,
  resolveRentalPickupPlace,
} from "./rental-emails.ts";

function attachment(name: string): RentalEmailAttachment {
  return { name, mimeType: "application/pdf", base64: "JVBERi0xLjQ=" };
}

Deno.test("documents email video instruction block appears only for a valid HTTPS URL", () => {
  const block = buildVideoInstructionBlock("https://youtu.be/abc123");
  if (!block.includes("Dodatkowa instrukcja wideo") ||
      !block.includes("Pod tym linkiem znajdziesz materiał wideo dotyczący obsługi wynajmowanego sprzętu.") ||
      !block.includes('href="https://youtu.be/abc123"') ||
      !block.includes("Otwórz instrukcję wideo") ||
      block.includes("Przygotowaliśmy")) {
    throw new Error("A valid video instruction link should render a clear clickable invitation.");
  }
  if (buildVideoInstructionBlock(null) !== "" ||
      buildVideoInstructionBlock("not-a-url") !== "" ||
      buildVideoInstructionBlock("http://example.com/video") !== "" ||
      buildVideoInstructionBlock("https://user:pass@example.com/video") !== "") {
    throw new Error("Missing or unsafe video URLs must not render an email block.");
  }
});

Deno.test("rental emails render the persistent order number prominently and safely", () => {
  const block = buildRentalOrderNumberBlock("DIAGRENT/ZAM/2026/0067");
  if (!block.includes("NUMER ZAMÓWIENIA") || !block.includes("DIAGRENT/ZAM/2026/0067")) {
    throw new Error("The email must prominently display the rental order number.");
  }
  const escaped = buildRentalOrderNumberBlock("<script>alert(1)</script>");
  if (escaped.includes("<script>") || !escaped.includes("&lt;script&gt;")) {
    throw new Error("The order number must be HTML-escaped.");
  }
  if (buildRentalOrderNumberBlock("") !== "") {
    throw new Error("An empty number must not render an empty order-number block.");
  }
});

Deno.test("documents email lists all six attachments, including the product manual", () => {
  const template = '<p>W załączeniu przesyłamy pięć dokumentów dotyczących wynajmu sprzętu <b>Odkurzacz Karcher NT 30/1 Tact L</b>: regulamin wynajmu, zasady bezpiecznego użytkowania, pouczenie i formularz odstąpienia od umowy, formularz reklamacyjny oraz formularz zgłoszenia awarii lub uszkodzenia.</p>';
  const html = appendManualInformationToDocumentsParagraph(template, [
    attachment("Regulamin-wynajmu.pdf"),
    attachment("Zasady-bezpiecznego-uzytkowania.pdf"),
    attachment("Pouczenie-o-odstapieniu.pdf"),
    attachment("Formularz-reklamacyjny.pdf"),
    attachment("Zgloszenie-awarii-lub-uszkodzenia.pdf"),
    attachment("Odkurzacz-Karcher-NT-30-1-Tact-L-instrukcja.pdf"),
  ]);

  if (!html.includes("W załączeniu przesyłamy 6 dokumentów")) {
    throw new Error("The email should show the exact number of attached documents.");
  }
  for (const label of [
    "Regulamin wynajmu",
    "Zasady bezpiecznego użytkowania",
    "Pouczenie i formularz odstąpienia od umowy",
    "Formularz reklamacyjny",
    "Formularz zgłoszenia awarii lub uszkodzenia",
    "Instrukcja obsługi producenta: Odkurzacz-Karcher-NT-30-1-Tact-L-instrukcja.pdf",
  ]) {
    if (!html.includes(label)) throw new Error("Missing attachment in email document list: " + label);
  }
  if (html.includes("Załączniki:") || html.includes("Instrukcja obsługi:</b>")) {
    throw new Error("The separate attachments and manual card must not be generated.");
  }
});

Deno.test("documents email lists five mandatory documents when no manual is attached", () => {
  const template = '<p>W załączeniu przesyłamy pięć dokumentów dotyczących wynajmu sprzętu: regulamin wynajmu, zasady bezpiecznego użytkowania, pouczenie i formularz odstąpienia od umowy, formularz reklamacyjny oraz formularz zgłoszenia awarii lub uszkodzenia.</p>';
  const html = appendManualInformationToDocumentsParagraph(template, [
    attachment("Regulamin-wynajmu.pdf"),
    attachment("Zasady-bezpiecznego-uzytkowania.pdf"),
    attachment("Pouczenie-o-odstapieniu.pdf"),
    attachment("Formularz-reklamacyjny.pdf"),
    attachment("Zgloszenie-awarii-lub-uszkodzenia.pdf"),
  ]);

  if (!html.includes("W załączeniu przesyłamy 5 dokumentów")) {
    throw new Error("The email should show five mandatory documents when no manual is attached.");
  }
  if (html.includes("Instrukcja obsługi producenta")) {
    throw new Error("The email must not claim that a product manual was attached.");
  }
});

Deno.test("selected pickup location address overrides a stale saved snapshot", () => {
  const resolved = resolveRentalPickupPlace(
    { pickup_location_id: "selected-location-id", pickup_place: "OLD ADDRESS" },
    { name: "Słocin", address: "Słocin 105, 62-065 Grodzisk Wielkopolski" },
  );
  if (resolved !== "Słocin 105, 62-065 Grodzisk Wielkopolski") {
    throw new Error("The selected pickup location address must be authoritative.");
  }
});

Deno.test("selected pickup location without an address is rejected instead of using stale data", () => {
  let thrown = false;
  try {
    resolveRentalPickupPlace(
      { pickup_location_id: "selected-location-id", pickup_place: "OLD ADDRESS" },
      null,
    );
  } catch (error) {
    thrown = error instanceof Error && error.message.includes("Wybrana lokalizacja odbioru");
  }
  if (!thrown) throw new Error("Missing selected-location data must fail closed.");
});

Deno.test("custom pickup place is preserved when no location is selected", () => {
  const resolved = resolveRentalPickupPlace(
    { pickup_location_id: null, pickup_place: "Adres ustalony indywidualnie" },
    null,
  );
  if (resolved !== "Adres ustalony indywidualnie") {
    throw new Error("A custom pickup place must remain supported.");
  }
});

Deno.test("completion email removes pickup address blocks from legacy templates", () => {
  const html = prepareRentalEmailBody(
    "completion",
    '<p>Dziękujemy za skorzystanie z DIAGRENT.</p>' +
      '<p><b>Adres odbioru:</b><br>{{pickup_place}}</p>' +
      '<p>Zapraszamy ponownie.</p>',
  );

  if (html.includes("Adres odbioru") || html.includes("pickup_place")) {
    throw new Error("Completion email must not contain the pickup address.");
  }
  if (!html.includes("Dziękujemy za skorzystanie z DIAGRENT.") || !html.includes("Zapraszamy ponownie.")) {
    throw new Error("Removing the pickup address must not remove other email content.");
  }
});

Deno.test("documents email removes the legacy manufacturer-instruction paragraph", () => {
  const html = prepareRentalEmailBody(
    "documents",
    '<p>W załączeniu przesyłamy dokumenty.</p>' +
      '<p style="margin:18px 0 0"><b>Instrukcja obsługi:</b> jeżeli do produktu przypisano instrukcję producenta, została dołączona jako osobny plik PDF. W przeciwnym razie instrukcja i informacje dotyczące konkretnego egzemplarza zostaną przekazane najpóźniej przy wydaniu sprzętu.</p>' +
      '<p>Umowa zostanie przygotowana do podpisu przy wydaniu sprzętu.</p>',
  );

  if (html.includes("Instrukcja obsługi:") || html.includes("jeżeli do produktu przypisano instrukcję producenta")) {
    throw new Error("Legacy instruction paragraph should be removed from documents email.");
  }
  if (!html.includes("Umowa zostanie przygotowana do podpisu")) {
    throw new Error("Removing the instruction paragraph must preserve other content.");
  }
});

Deno.test("cancellation email preserves product and rental dates without customer address fields", () => {
  const html = prepareRentalEmailBody(
    "cancellation",
    '<p>Dzień dobry {{customer_name}},</p>' +
      '<p>Zlecenie wynajmu sprzętu <b>{{product_name}}</b> zostało anulowane.</p>' +
      '<p>Planowany termin: {{start_date}} – {{end_date}}</p>',
  );

  for (const token of ["{{customer_name}}", "{{product_name}}", "{{start_date}}", "{{end_date}}"]) {
    if (!html.includes(token)) throw new Error("Cancellation email must preserve " + token + ".");
  }
  if (/adres klienta|pickup_place|customer_address/i.test(html)) {
    throw new Error("Cancellation email must not contain the customer's address.");
  }
});

Deno.test("completion email CTA uses the saved Facebook URL", () => {
  const url = "https://www.facebook.com/diagrent/reviews/?ref=share&source=admin";
  const html = buildRentalEmailSupplement("completion", url, "DIAG10-ABCDE12345");

  if (!html.includes('href="https://www.facebook.com/diagrent/reviews/?ref=share&amp;source=admin"')) {
    throw new Error("The saved Facebook URL must be used as the CTA target.");
  }
  if (!html.includes("Wystaw opinię na Facebooku")) {
    throw new Error("The completion email should show a Facebook review CTA.");
  }
});

Deno.test("completion email keeps a visible review request when no saved URL is available", () => {
  const html = buildRentalEmailSupplement("completion", "", "DIAG10-ABCDE12345");

  if (!html.includes("Wyszukaj profil DIAGRENT na Facebooku")) {
    throw new Error("The completion email should retain a visible review request.");
  }
  if (html.includes("<a ")) {
    throw new Error("The fallback must not render a broken empty link.");
  }
});

Deno.test("completion email rejects non-HTTPS review links", () => {
  let thrown = false;
  try {
    buildRentalEmailSupplement("completion", "http://www.facebook.com/diagrent", "DIAG10-ABCDE12345");
  } catch {
    thrown = true;
  }
  if (!thrown) throw new Error("A non-HTTPS review link should be rejected.");
});


Deno.test("email provider rejection preserves the provider error message and code", () => {
  const message = describeEmailProviderRejection({
    success: false,
    error: "Gmail quota exceeded",
    code: "QUOTA_EXCEEDED",
  });

  if (!message.includes("Gmail quota exceeded") || !message.includes("QUOTA_EXCEEDED")) {
    throw new Error("The original provider rejection must be visible to the admin.");
  }
});

Deno.test("email provider rejection supports nested provider errors", () => {
  const message = describeEmailProviderRejection({
    success: false,
    error: { message: "Invalid recipient address" },
  });

  if (!message.includes("Invalid recipient address")) {
    throw new Error("Nested provider error messages should be preserved.");
  }
});

Deno.test("email provider rejection does not serialize arbitrary response data", () => {
  const message = describeEmailProviderRejection({
    success: false,
    diagnostic_payload: "must-not-be-exposed",
  });

  if (!message.includes("Email provider rejected the message.") || message.includes("must-not-be-exposed")) {
    throw new Error("Only explicit provider error fields should be surfaced.");
  }
});


Deno.test("attachment inspection accepts canonical Base64 PDF metadata", async () => {
  const binary = "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n";
  const result = await inspectRentalEmailAttachment({
    name: "Regulamin-wynajmu.pdf",
    mimeType: "application/pdf",
    base64: btoa(binary),
  });

  if (!result.valid || !result.base64_valid || !result.pdf_header_valid) {
    throw new Error("A canonical PDF attachment should pass all structural checks.");
  }
  if (!result.decoded_bytes) {
    throw new Error("Attachment diagnostics should include the estimated decoded byte length.");
  }
});

Deno.test("attachment inspection rejects malformed Base64 and non-PDF content", async () => {
  const malformed = await inspectRentalEmailAttachment({
    name: "Manual.pdf",
    mimeType: "application/pdf",
    base64: "%%%not-base64%%%",
  });
  const nonPdf = await inspectRentalEmailAttachment({
    name: "Manual.pdf",
    mimeType: "application/pdf",
    base64: btoa("this is not a PDF"),
  });

  if (malformed.valid || malformed.base64_valid) {
    throw new Error("Malformed Base64 must be rejected.");
  }
  if (nonPdf.valid || nonPdf.pdf_header_valid) {
    throw new Error("Non-PDF content must be rejected.");
  }
});


Deno.test("completion email includes a single-use 10% coupon valid for any product", () => {
  const html = buildRentalEmailSupplement("completion", "", "DIAG10-ABCDE12345");

  for (const requiredText of [
    "10% RABATU",
    "DIAG10-ABCDE12345",
    "jeden raz",
    "dowolny produkt",
  ]) {
    if (!html.includes(requiredText)) {
      throw new Error("The completion email must include coupon detail: " + requiredText);
    }
  }
});

Deno.test("completion email rejects malformed coupon codes", () => {
  let thrown = false;
  try {
    buildRentalEmailSupplement("completion", "", "<script>alert(1)</script>");
  } catch {
    thrown = true;
  }
  if (!thrown) throw new Error("A malformed coupon code must be rejected.");
});
