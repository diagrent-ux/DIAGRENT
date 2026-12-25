import { buildResendEmailPayload, type EmailAttachment } from "./http.ts";

const samplePdf: EmailAttachment = {
  name: "Umowa-wynajmu.pdf",
  mimeType: "application/pdf",
  base64: "JVBERi0xLjQ=",
};

Deno.test("Resend payload preserves the recipient, sender, subject and HTML", () => {
  const payload = buildResendEmailPayload(
    "klient@example.com",
    "Potwierdzenie wynajmu",
    "<p>Wynajem potwierdzony.</p>",
    "DIAGRENT <powiadomienia@mail.diagrent.pl>",
  );

  if (payload.from !== "DIAGRENT <powiadomienia@mail.diagrent.pl>") throw new Error("Sender was not preserved.");
  if (JSON.stringify(payload.to) !== JSON.stringify(["klient@example.com"])) throw new Error("Recipient was not normalized.");
  if (payload.subject !== "Potwierdzenie wynajmu") throw new Error("Subject was not preserved.");
  if (payload.html !== "<p>Wynajem potwierdzony.</p>") throw new Error("HTML was not preserved.");
  if ("attachments" in payload) throw new Error("Empty attachments should be omitted.");
});

Deno.test("Resend payload includes a hidden owner copy and removes duplicate recipients", () => {
  const payload = buildResendEmailPayload(
    "klient@example.com",
    "Potwierdzenie wynajmu",
    "<p>Wynajem potwierdzony.</p>",
    "DIAGRENT <powiadomienia@mail.diagrent.pl>",
    "",
    [],
    ["diagrent@example.com", "DIAGRENT@example.com", "klient@example.com"],
  );

  if (JSON.stringify(payload.bcc) !== JSON.stringify(["diagrent@example.com"])) {
    throw new Error("BCC should contain the owner address once and exclude the main recipient.");
  }
});

Deno.test("Resend payload preserves reply-to and Base64 document attachments", () => {
  const payload = buildResendEmailPayload(
    "klient@example.com",
    "Dokumenty dotyczące wynajmu",
    "<p>W załączeniu dokumenty.</p>",
    "DIAGRENT <powiadomienia@mail.diagrent.pl>",
    "diagrent@gmail.com",
    [samplePdf],
  );

  if (payload.reply_to !== "diagrent@gmail.com") throw new Error("Reply-to address was not preserved.");
  const attachments = payload.attachments as Array<Record<string, unknown>>;
  if (!Array.isArray(attachments) || attachments.length !== 1) throw new Error("The PDF attachment was not included.");
  if (attachments[0].filename !== "Umowa-wynajmu.pdf") throw new Error("Attachment filename was not preserved.");
  if (attachments[0].content !== samplePdf.base64) throw new Error("Attachment Base64 content was changed.");
  if (attachments[0].content_type !== "application/pdf") throw new Error("Attachment MIME type was not preserved.");
});

Deno.test("Resend payload supports multiple mixed-format backup attachments", () => {
  const payload = buildResendEmailPayload(
    "diagrent@gmail.com",
    "Kopia DIAGRENT",
    "<p>Kopia danych.</p>",
    "DIAGRENT <powiadomienia@mail.diagrent.pl>",
    "",
    [
      { name: "diagrent-storage-01.zip", mimeType: "application/zip", base64: "UEsDBA==" },
      { name: "diagrent-backup.json", mimeType: "application/json", base64: "e30=" },
    ],
  );

  const attachments = payload.attachments as Array<Record<string, unknown>>;
  if (attachments.length !== 2) throw new Error("All backup attachments should be included.");
  if (attachments[0].content_type !== "application/zip" || attachments[1].content_type !== "application/json") {
    throw new Error("Backup attachment MIME types should be retained.");
  }
});

Deno.test("Resend payload rejects attachment data without a filename or content", () => {
  let missingNameRejected = false;
  try {
    buildResendEmailPayload("klient@example.com", "Test", "<p>Test</p>", "sender@example.com", "", [
      { name: "", mimeType: "application/pdf", base64: "JVBERi0xLjQ=" },
    ]);
  } catch {
    missingNameRejected = true;
  }
  if (!missingNameRejected) throw new Error("Attachment without a filename should be rejected.");

  let missingContentRejected = false;
  try {
    buildResendEmailPayload("klient@example.com", "Test", "<p>Test</p>", "sender@example.com", "", [
      { name: "Umowa.pdf", mimeType: "application/pdf", base64: "" },
    ]);
  } catch {
    missingContentRejected = true;
  }
  if (!missingContentRejected) throw new Error("Attachment without Base64 data should be rejected.");
});
