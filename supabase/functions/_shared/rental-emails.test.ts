import {
  buildRentalEmailSupplement,
  type RentalEmailAttachment,
} from "./rental-emails.ts";

function attachment(name: string): RentalEmailAttachment {
  return { name, mimeType: "application/pdf", base64: "JVBERi0xLjQ=" };
}

Deno.test("documents email reports the instruction when it is included in the actual attachment array", () => {
  const html = buildRentalEmailSupplement("documents", "", [
    attachment("Regulamin-wynajmu.pdf"),
    attachment("Zasady-bezpiecznego-uzytkowania.pdf"),
    attachment("Pouczenie-o-odstapieniu.pdf"),
    attachment("Formularz-reklamacyjny.pdf"),
    attachment("Zgloszenie-awarii-lub-uszkodzenia.pdf"),
    attachment("Odkurzacz-instrukcja.pdf"),
  ]);

  if (!html.includes("do wiadomości dołączono 6 plików PDF.")) {
    throw new Error("The email should state the actual PDF attachment count.");
  }
  if (!html.includes("Dołączono instrukcję producenta")) {
    throw new Error("The email should explicitly confirm that the manual is attached.");
  }
  if (!html.includes("Odkurzacz-instrukcja.pdf")) {
    throw new Error("The manual filename should be visible in the email body.");
  }
});

Deno.test("documents email explicitly says when no instruction is included", () => {
  const html = buildRentalEmailSupplement("documents", "", [
    attachment("Regulamin-wynajmu.pdf"),
  ]);

  if (!html.includes("nie znaleziono przypisanej instrukcji obsługi")) {
    throw new Error("The email should not claim a missing manual was attached.");
  }
});

Deno.test("completion email CTA uses the saved Facebook URL", () => {
  const url = "https://www.facebook.com/diagrent/reviews/?ref=share&source=admin";
  const html = buildRentalEmailSupplement("completion", url);

  if (!html.includes('href="https://www.facebook.com/diagrent/reviews/?ref=share&amp;source=admin"')) {
    throw new Error("The saved Facebook URL must be used as the CTA target.");
  }
  if (!html.includes("Wystaw opinię na Facebooku")) {
    throw new Error("The completion email should show a Facebook review CTA.");
  }
});

Deno.test("completion email keeps a visible review request when no saved URL is available", () => {
  const html = buildRentalEmailSupplement("completion", "");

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
    buildRentalEmailSupplement("completion", "http://www.facebook.com/diagrent");
  } catch {
    thrown = true;
  }
  if (!thrown) throw new Error("A non-HTTPS review link should be rejected.");
});
