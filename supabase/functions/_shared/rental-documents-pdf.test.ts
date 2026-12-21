import { buildRentalDocumentEmailAttachments, formatRentalCustomerAddress } from "./rental-documents-pdf.ts";

Deno.test("generates five valid PDF attachments with Polish customer data", async () => {
  const rental = {
    id: "00000000-0000-4000-8000-000000000001",
    status: "confirmed",
    first_name: "Łukasz",
    last_name: "Żółć",
    email: "lukasz@example.com",
    phone: "500 600 700",
    start_at: "2026-12-21T09:00:00+01:00",
    end_at: "2026-12-22T09:00:00+01:00",
    created_at: "2026-12-20T09:00:00+01:00",
    total_price: 150,
    deposit: 300,
    products: { name: "Odkurzacz piorący" },
  };
  const lessor = {
    full_name: "Szymon Przykładowy",
    postal_address: "ul. Przykładowa 1, 62-065 Grodzisk Wielkopolski",
    email: "diagrent@example.com",
    phone: "536 277 162",
  };
  const attachments = await buildRentalDocumentEmailAttachments(
    rental as unknown as Parameters<typeof buildRentalDocumentEmailAttachments>[0],
    lessor as unknown as Parameters<typeof buildRentalDocumentEmailAttachments>[1],
    {
      customerAddress: "ul. Testowa 2, 62-065 Grodzisk Wielkopolski",
      nip: "1234567890",
      serial: "SN-PL-001",
      equipment: "Przewód, końcówki i akcesoria",
      notes: "Dodatkowe ustalenia z klientem.",
      place: "Grodzisk Wielkopolski",
    },
  );

  if (attachments.length !== 5) throw new Error("Generator nie zwrócił dokładnie pięciu dokumentów.");
  if (new Set(attachments.map((item) => item.name)).size !== 5) {
    throw new Error("Nazwy załączników nie są unikalne.");
  }
  const safetyAttachment = attachments.find((item) => item.name === "Zasady-bezpiecznego-uzytkowania.pdf");
  if (!safetyAttachment || !atob(safetyAttachment.base64).includes("Najemca musi otrzymać instrukcję producenta")) {
    throw new Error("Dokument bezpieczeństwa nie zawiera neutralnej informacji o przekazaniu instrukcji.");
  }

  for (const attachment of attachments) {
    if (attachment.mimeType !== "application/pdf") {
      throw new Error("Nieprawidłowy MIME type: " + attachment.name);
    }
    const binary = atob(attachment.base64);
    if (binary.length < 1000 || binary.slice(0, 5) !== "%PDF-") {
      throw new Error("Nieprawidłowy nagłówek lub pusty PDF: " + attachment.name);
    }
    if (!binary.slice(-1024).includes("%%EOF")) {
      throw new Error("PDF nie zawiera znacznika końca pliku: " + attachment.name);
    }
  }
});

Deno.test("rejects oversized manual document fields", async () => {
  const rental = {
    id: "00000000-0000-4000-8000-000000000001",
    status: "confirmed",
    first_name: "Jan",
    last_name: "Kowalski",
    email: "jan@example.com",
    start_at: "2026-12-21T09:00:00+01:00",
    end_at: "2026-12-22T09:00:00+01:00",
    total_price: 100,
    deposit: 200,
  };
  const lessor = {
    full_name: "DIAGRENT",
    postal_address: "Grodzisk Wielkopolski",
    email: "diagrent@example.com",
    phone: "536 277 162",
  };
  try {
    await buildRentalDocumentEmailAttachments(
      rental as unknown as Parameters<typeof buildRentalDocumentEmailAttachments>[0],
      lessor as unknown as Parameters<typeof buildRentalDocumentEmailAttachments>[1],
      { notes: "x".repeat(2501) },
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes("notes")) return;
    throw error;
  }
  throw new Error("Generator zaakceptował zbyt długie pole notes.");
});

Deno.test("formats customer address with an optional apartment number", () => {
  const withApartment = formatRentalCustomerAddress({ street: "ul. Testowa", house_number: "10", apartment_number: "12", city: "Grodzisk Wielkopolski" });
  if (withApartment !== "ul. Testowa, 10/12, Grodzisk Wielkopolski") throw new Error("Nieprawidłowy adres z numerem mieszkania: " + withApartment);
  const withoutApartment = formatRentalCustomerAddress({ street: "ul. Testowa", house_number: "10", apartment_number: null, city: "Grodzisk Wielkopolski" });
  if (withoutApartment !== "ul. Testowa, 10, Grodzisk Wielkopolski") throw new Error("Nieprawidłowy adres bez numeru mieszkania: " + withoutApartment);
});
