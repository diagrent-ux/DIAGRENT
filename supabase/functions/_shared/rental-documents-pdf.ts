import { PDFDocument, rgb } from "npm:pdf-lib@1.17.1";
import fontkit from "npm:@pdf-lib/fontkit@1.1.1";

type RentalRow = Record<string, unknown> & {
  id: string;
  status: string;
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  phone?: string | null;
  street?: string | null;
  house_number?: string | null;
  apartment_number?: string | null;
  city?: string | null;
  start_at?: string | null;
  end_at?: string | null;
  created_at?: string | null;
  total_price?: number | string | null;
  deposit?: number | string | null;
  products?: { name?: string | null; serial_number?: string | null; manual_path?: string | null } | Array<{ name?: string | null; serial_number?: string | null; manual_path?: string | null }> | null;
};

type LessorRow = {
  full_name: string;
  postal_address: string;
  email: string;
  phone: string;
};

export type RentalDocumentExtras = {
  customerAddress?: string;
  nip?: string;
  serial?: string;
  equipment?: string;
  notes?: string;
  place?: string;
};

type DocumentData = {
  lessor: string;
  address: string;
  email: string;
  phone: string;
  customer: string;
  customerAddress: string;
  customerEmail: string;
  customerPhone: string;
  nip: string;
  product: string;
  serial: string;
  start: string;
  end: string;
  price: number;
  deposit: number;
  place: string;
  number: string;
  equipment: string;
  notes: string;
  manualIncluded: boolean;
  date: string;
};

const FONT_URLS = [
  "https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSans/NotoSans-Regular.ttf",
  "https://pdf-lib.js.org/assets/ubuntu/Ubuntu-R.ttf",
];
let fontBytesPromise: Promise<Uint8Array> | null = null;

async function getUnicodeFontBytes(): Promise<Uint8Array> {
  if (!fontBytesPromise) {
    fontBytesPromise = (async () => {
      const errors: string[] = [];
      for (const url of FONT_URLS) {
        try {
          const response = await fetch(url);
          if (!response.ok) throw new Error("HTTP " + response.status);
          const bytes = new Uint8Array(await response.arrayBuffer());
          const isTrueType = bytes.length > 10 && bytes[0] === 0 && bytes[1] === 1;
          const isOpenType = bytes.length > 10 && String.fromCharCode(...bytes.slice(0, 4)) === "OTTO";
          if (!isTrueType && !isOpenType) throw new Error("Odpowiedź nie jest plikiem czcionki TTF/OTF.");
          if (bytes.length > 3_000_000) throw new Error("Plik czcionki przekracza dozwolony rozmiar.");
          return bytes;
        } catch (error) {
          errors.push(url + ": " + (error instanceof Error ? error.message : String(error)));
        }
      }
      throw new Error("Nie udało się pobrać czcionki obsługującej polskie znaki. " + errors.join("; "));
    })().catch((error) => {
      fontBytesPromise = null;
      throw error;
    });
  }
  return fontBytesPromise;
}

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 46;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const DARK = rgb(0.16, 0.16, 0.16);
const MUTED = rgb(0.40, 0.39, 0.37);
const ORANGE = rgb(0.95, 0.48, 0.18);
const LIGHT = rgb(0.97, 0.95, 0.92);
const LINE = rgb(0.86, 0.84, 0.81);

function text(value: unknown, fallback = "—"): string {
  const result = String(value ?? "").trim();
  return result || fallback;
}

function formatDate(value: string | null | undefined, dateOnly = false): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("pl-PL", {
    timeZone: "Europe/Warsaw",
    dateStyle: dateOnly ? "long" : "medium",
    ...(dateOnly ? {} : { timeStyle: "short" as const }),
  }).format(parsed);
}

function formatMoney(value: unknown): string {
  const amount = Number(value ?? 0);
  return new Intl.NumberFormat("pl-PL", { style: "currency", currency: "PLN" }).format(
    Number.isFinite(amount) ? amount : 0,
  );
}

export function formatRentalCustomerAddress(rental: Pick<RentalRow, 'street' | 'house_number' | 'apartment_number' | 'city'>): string {
  const street = String(rental.street ?? '').trim();
  const house = String(rental.house_number ?? '').trim();
  const apartment = String(rental.apartment_number ?? '').trim();
  const streetNumber = house ? house + (apartment ? '/' + apartment : '') : apartment;
  const city = String(rental.city ?? '').trim();
  return [street, streetNumber, city].filter(Boolean).join(', ');
}

function wrapLine(value: string, font: any, size: number, maxWidth: number): string[] {
  const output: string[] = [];
  for (const sourceLine of value.split(/\r?\n/)) {
    const words = sourceLine.split(/\s+/).filter(Boolean);
    if (!words.length) {
      output.push("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const candidate = line ? line + " " + word : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) {
        output.push(line);
        line = "";
      }
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        line = word;
      } else {
        let part = "";
        for (const character of word) {
          const next = part + character;
          if (part && font.widthOfTextAtSize(next, size) > maxWidth) {
            output.push(part);
            part = character;
          } else {
            part = next;
          }
        }
        line = part;
      }
    }
    if (line) output.push(line);
  }
  return output;
}

async function createDocumentPdf(title: string, number: string, date: string, build: (writer: PdfWriter) => void): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(await getUnicodeFontBytes(), { subset: true });
  const writer = new PdfWriter(pdf, font, title, number, date);
  build(writer);
  writer.finish();
  const bytes = await pdf.save({ useObjectStreams: true });
  if (bytes.length < 1000 || String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") {
    throw new Error("Wygenerowany dokument PDF jest pusty lub nieprawidłowy: " + title);
  }
  return bytes;
}

function addDocumentToPdf(
  pdf: any,
  font: any,
  title: string,
  number: string,
  date: string,
  build: (writer: PdfWriter) => void,
): number[] {
  const firstPageIndex = pdf.getPageCount();
  const writer = new PdfWriter(pdf, font, title, number, date);
  build(writer);
  writer.finish();
  const pageCount = pdf.getPageCount() - firstPageIndex;
  return Array.from({ length: pageCount }, (_, index) => firstPageIndex + index);
}

class PdfWriter {
  private page: any;
  private cursor = PAGE_HEIGHT - 92;
  private readonly pages: any[] = [];

  constructor(
    private readonly pdf: any,
    private readonly font: any,
    private readonly title: string,
    private readonly number: string,
    private readonly date: string,
  ) {
    this.addPage();
  }

  private addPage(): void {
    this.page = this.pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    this.pages.push(this.page);
    this.cursor = PAGE_HEIGHT - 92;
    this.page.drawText("DIAGRENT", {
      x: MARGIN, y: PAGE_HEIGHT - 42, size: 17, font: this.font, color: DARK,
    });
    this.page.drawText("Wynajem sprzętu", {
      x: MARGIN, y: PAGE_HEIGHT - 56, size: 8, font: this.font, color: MUTED,
    });
    const meta = "Nr: " + this.number + "   Data: " + this.date;
    const metaWidth = this.font.widthOfTextAtSize(meta, 7.5);
    this.page.drawText(meta, {
      x: PAGE_WIDTH - MARGIN - Math.min(metaWidth, CONTENT_WIDTH * 0.65),
      y: PAGE_HEIGHT - 47, size: 7.5, font: this.font, color: MUTED,
      maxWidth: CONTENT_WIDTH * 0.65,
    });
    this.page.drawLine({
      start: { x: MARGIN, y: PAGE_HEIGHT - 67 },
      end: { x: PAGE_WIDTH - MARGIN, y: PAGE_HEIGHT - 67 },
      thickness: 2.2, color: ORANGE,
    });
    this.page.drawText(this.title, {
      x: MARGIN, y: PAGE_HEIGHT - 84, size: 8, font: this.font, color: MUTED,
      maxWidth: CONTENT_WIDTH,
    });
  }

  private ensureSpace(height: number): void {
    if (this.cursor - height < 54) this.addPage();
  }

  heading(value: string): void {
    this.ensureSpace(28);
    this.cursor -= 4;
    this.page.drawText(value, {
      x: MARGIN, y: this.cursor - 12, size: 11.5, font: this.font, color: DARK,
      maxWidth: CONTENT_WIDTH,
    });
    this.cursor -= 18;
    this.page.drawLine({
      start: { x: MARGIN, y: this.cursor + 1 },
      end: { x: PAGE_WIDTH - MARGIN, y: this.cursor + 1 },
      thickness: 0.5, color: LINE,
    });
    this.cursor -= 7;
  }

  paragraph(value: string, size = 9.1, gap = 6): void {
    const lineHeight = size * 1.48;
    const lines = wrapLine(value, this.font, size, CONTENT_WIDTH);
    for (const line of lines) {
      this.ensureSpace(lineHeight + gap);
      this.page.drawText(line || " ", {
        x: MARGIN, y: this.cursor - size, size, font: this.font, color: DARK,
        maxWidth: CONTENT_WIDTH,
      });
      this.cursor -= lineHeight;
    }
    this.cursor -= gap;
  }

  field(value: string): void {
    this.paragraph(value, 8.8, 3);
  }

  writingLines(count = 3): void {
    for (let i = 0; i < count; i++) {
      this.ensureSpace(22);
      this.page.drawLine({
        start: { x: MARGIN, y: this.cursor - 12 },
        end: { x: PAGE_WIDTH - MARGIN, y: this.cursor - 12 },
        thickness: 0.45, color: LINE,
      });
      this.cursor -= 22;
    }
    this.cursor -= 4;
  }

  finish(): void {
    this.pages.forEach((page: any, index: number) => {
      page.drawLine({
        start: { x: MARGIN, y: 38 },
        end: { x: PAGE_WIDTH - MARGIN, y: 38 },
        thickness: 0.45, color: LINE,
      });
      const footer = "DIAGRENT - Wynajem sprzętu";
      page.drawText(footer, { x: MARGIN, y: 24, size: 7, font: this.font, color: MUTED });
      const pageText = "Strona " + (index + 1) + " / " + this.pages.length;
      const width = this.font.widthOfTextAtSize(pageText, 7);
      page.drawText(pageText, {
        x: PAGE_WIDTH - MARGIN - width, y: 24, size: 7, font: this.font, color: MUTED,
      });
    });
  }
}

function addRentalDetails(w: PdfWriter, d: DocumentData): void {
  w.heading("Przedmiot i warunki wynajmu");
  w.field("Sprzęt: " + d.product);
  w.field("Nr seryjny / ID: " + text(d.serial));
  w.field("Wydanie: " + formatDate(d.start));
  w.field("Zwrot: " + formatDate(d.end));
  w.field("Czynsz łącznie: " + formatMoney(d.price));
  w.field("Kaucja: " + formatMoney(d.deposit));
  w.field("Miejsce: " + text(d.place, "ustalane indywidualnie"));
  w.heading("Wyposażenie i stan sprzętu");
  w.paragraph(text(d.equipment, "Do uzupełnienia w protokole wydania."));
  if (d.notes) {
    w.heading("Dodatkowe ustalenia");
    w.paragraph(d.notes);
  }
}

function addParties(w: PdfWriter, d: DocumentData): void {
  w.heading("Strony i dane wynajmu");
  w.field("Wynajmujący: " + d.lessor);
  w.field("Adres wynajmującego: " + d.address);
  w.field("Kontakt wynajmującego: " + [d.email, d.phone].filter(Boolean).join(" / "));
  w.field("Klient: " + d.customer);
  w.field("Adres klienta: " + text(d.customerAddress));
  w.field("Kontakt klienta: " + [d.customerEmail, d.customerPhone].filter(Boolean).join(" / "));
  if (d.nip) w.field("NIP klienta: " + d.nip);
}

function rulesPdf(pdf: any, font: any, d: DocumentData): number[] {
  return addDocumentToPdf(pdf, font, "REGULAMIN WYNAJMU - KOPIA DLA KLIENTA", d.number, formatDate(d.date, true), (w) => {
    w.heading("Regulamin wynajmu sprzętu");
    w.paragraph("Wynajmujący: " + d.lessor + ", " + d.address + ", " + d.email + ", " + d.phone + ".");
    w.heading("1. Zapytanie i zawarcie umowy");
    w.paragraph("Wysłanie formularza jest zapytaniem, nie rezerwuje sprzętu ani nie blokuje terminu. Umowa zostaje zawarta po uzgodnieniu sprzętu, terminu, ceny, kaucji oraz miejsca wydania i zwrotu.");
    w.heading("2. Cena i rozliczenie dni");
    w.paragraph("Cena może zależeć od urządzenia, dnia tygodnia, długości najmu i dostępnego rabatu. Liczba dni jest ustalana na podstawie okresów 24 godzin od odbioru. Jeżeli granica wypada w dniu zamkniętym lub przed godziną otwarcia, próg przesuwa się do najbliższego dnia i godziny otwarcia. Po tym progu obowiązuje 30 minut tolerancji; kolejna doba jest naliczana po przekroczeniu go o więcej niż 30 minut. Ostateczna liczba dni i kwota są potwierdzane przed zawarciem umowy.");
    w.paragraph("Wybrane dodatki są opcjonalne i doliczane jednorazowo według ilości oraz ceny wskazanej przy produkcie. Nie obejmuje ich rabat za kolejne dni ani kupon, chyba że warunki promocji stanowią inaczej. Ważny kupon jest rozliczany zgodnie ze swoimi warunkami i może zastępować zwykły rabat za długość najmu.");
    w.heading("3. Płatność i kaucja");
    w.paragraph("Płatność odbywa się gotówką albo BLIK-iem, zgodnie z wcześniejszym uzgodnieniem. Kaucja jest zabezpieczeniem, nie karą ani dodatkową opłatą za wynajem. W ciągu 24 godzin od zwrotu sprzętu Wynajmujący zwraca kaucję albo przedstawia rozliczenie z podstawą i kwotą ewentualnego potrącenia. Potrącenia nie obejmują zwykłego zużycia.");
    w.heading("4. Wydanie, użytkowanie i zwrot");
    w.paragraph("Odbiór i zwrot odbywają się w Grodzisku Wielkopolskim. Dokładny adres i godziny przekazujemy klientowi indywidualnie. Stan, wyposażenie i uwagi zapisuje się w protokole. Wynajmujący przekazuje instrukcję producenta i informacje wymagane dla danego urządzenia. Klient używa sprzętu zgodnie z przeznaczeniem, instrukcją i przepisami, nie dokonuje samowolnych napraw i nie udostępnia sprzętu osobom trzecim bez zgody.");
    w.heading("5. Przedłużenie");
    w.paragraph("Jeżeli udostępniono link do elektronicznej prośby o przedłużenie, wniosek należy złożyć najpóźniej 2 godziny przed terminem zwrotu. Sama prośba nie zmienia terminu. Przedłużenie jest skuteczne dopiero po wyraźnym zatwierdzeniu przez DIAGRENT i potwierdzeniu nowego terminu oraz ceny na trwałym nośniku. Jeżeli umowa lub przepisy wymagają szczególnej formy zmiany, strony sporządzają odpowiedni aneks lub dokument w tej formie.");
    w.heading("6. Rezygnacja i odstąpienie");
    w.paragraph("Klient może bezpłatnie zrezygnować przed podpisaniem umowy i wydaniem sprzętu. Jeżeli umowa została zawarta na odległość lub poza lokalem przedsiębiorstwa, konsumentowi może przysługiwać ustawowe prawo odstąpienia — co do zasady 14 dni, a w określonych ustawą przypadkach 30 dni. Sam osobisty odbiór sprzętu nie przesądza o sposobie zawarcia umowy.");
    w.heading("7. Odpowiedzialność, zwrot i reklamacje");
    w.paragraph("Klient odpowiada za szkody w zakresie wynikającym z umowy i przepisów prawa. Nie odpowiada za normalne zużycie ani wady, za które odpowiada Wynajmujący. Zwrot potwierdza protokół. Reklamacje można składać na adres " + d.email + " lub pisemnie na adres Wynajmującego wskazany w umowie. Poza uzgodnioną ceną wynajmu, wybranymi dodatkami, kaucją i wcześniej uzgodnioną dostawą nie są pobierane nieujawnione opłaty ani automatyczne kary. Regulamin nie ogranicza praw konsumenta.");
  });
}

function safetyPdf(pdf: any, font: any, d: DocumentData): number[] {
  return addDocumentToPdf(pdf, font, "ZASADY BEZPIECZNEGO UŻYTKOWANIA", d.number, formatDate(d.date, true), (w) => {
    w.heading("Załącznik - zasady bezpiecznego użytkowania");
    addRentalDetails(w, d);
    w.heading("Oświadczenia Najemcy");
    w.paragraph("Najemca zobowiązuje się: używać urządzenia zgodnie z przeznaczeniem i instrukcją producenta; stosować wymagane środki ochrony; nie usuwać osłon i zabezpieczeń; nie dopuszczać do obsługi osób nieuprawnionych lub niezdolnych do bezpiecznej obsługi; przerwać pracę w razie awarii, uszkodzenia lub zagrożenia; nie naprawiać ani nie modyfikować sprzętu bez uzgodnienia.");
    w.paragraph("DIAGRENT nie świadczy szkolenia zawodowego ani usługi operatora. Jeżeli przepisy lub charakter urządzenia wymagają kwalifikacji, uprawnień, szkolenia lub dodatkowego instruktażu, sprzęt może być używany wyłącznie po spełnieniu tych wymagań. Podpis Najemcy nie zastępuje wymaganych kwalifikacji ani obowiązków Wynajmującego.");
    w.heading("Instrukcja producenta i informacje o konkretnym urządzeniu");
    w.paragraph("Wynajmowany sprzęt: " + d.product + (d.serial ? "; numer seryjny / ID: " + d.serial : "") + ".");
    w.paragraph("Najemca musi otrzymać instrukcję producenta właściwą dla tego urządzenia oraz zapoznać się z nią przed rozpoczęciem użytkowania. Jeżeli instrukcja nie została dołączona do tej wiadomości, zostanie przekazana najpóźniej przy wydaniu sprzętu.");
    w.paragraph("Przed wydaniem sprzętu Wynajmujący przekazuje również informacje o stanie, wyposażeniu, ograniczeniach i środkach ochrony właściwych dla konkretnego egzemplarza. Wszelkie dodatkowe ostrzeżenia i ustalenia należy wpisać do protokołu wydania.");
    w.heading("W razie awarii lub zagrożenia");
    w.paragraph("Natychmiast przerwij pracę. Nie uruchamiaj ponownie urządzenia, jeżeli może to stwarzać zagrożenie lub pogłębić uszkodzenie. W razie zagrożenia życia lub zdrowia wezwij odpowiednie służby. Niezwłocznie powiadom DIAGRENT.");
    w.paragraph("Potwierdzenie przekazania instrukcji i informacji dla konkretnego egzemplarza następuje w protokole wydania. Jeżeli instrukcja lub wymagane informacje nie zostały przekazane, sprzętu nie należy wydawać do użytkowania do czasu ich przekazania.");
    w.paragraph("Wynajmujący - podpis: __________________________________    Najemca - podpis: __________________________________");
  });
}

function withdrawalPdf(pdf: any, font: any, d: DocumentData): number[] {
  return addDocumentToPdf(pdf, font, "POUCZENIE I FORMULARZ ODSTĄPIENIA", d.number, formatDate(d.date, true), (w) => {
    w.heading("Pouczenie");
    w.paragraph("Jeżeli umowa najmu została zawarta na odległość albo poza lokalem przedsiębiorstwa, konsumentowi co do zasady przysługuje prawo odstąpienia od umowy bez podawania przyczyny w terminie 14 dni. W przypadkach wskazanych w ustawie, w szczególności gdy umowa została zawarta podczas nieumówionej wizyty przedsiębiorcy w miejscu zamieszkania lub zwykłego pobytu konsumenta albo podczas wycieczki, termin wynosi 30 dni. Termin liczy się zgodnie z ustawą, z uwzględnieniem rodzaju umowy i okoliczności jej zawarcia. Jeżeli umowę zawarto w lokalu przedsiębiorstwa, ustawowe prawo odstąpienia właściwe dla umów zawieranych na odległość lub poza lokalem nie przysługuje, ale DIAGRENT umożliwia bezpłatną rezygnację przed podpisaniem umowy i wydaniem sprzętu. Sam osobisty odbiór sprzętu nie przesądza o miejscu i sposobie zawarcia umowy.");
    w.paragraph("Adresat: " + d.lessor + ", " + d.address + ", e-mail: " + d.email);
    w.heading("Wzór oświadczenia");
    w.paragraph("Ja/My (*) niniejszym informuję/informujemy (*) o odstąpieniu od umowy najmu sprzętu:");
    w.field("Sprzęt: " + d.product);
    w.field("Data zawarcia umowy: __________________________________________________________");
    w.field("Imię i nazwisko konsumenta(-ów): ________________________________________________");
    w.field("Adres konsumenta(-ów): _________________________________________________________");
    w.field("Data: __________________________    Podpis (tylko wersja papierowa): __________________________");
    w.paragraph("(*) Niepotrzebne skreślić.");
    w.paragraph("Aby skorzystać z prawa odstąpienia, wyślij jednoznaczne oświadczenie przed upływem właściwego terminu na adres e-mail " + d.email + " albo na adres korespondencyjny Wynajmującego wskazany powyżej. Możesz skorzystać z poniższego wzoru, ale nie jest to obowiązkowe. Do zachowania terminu wystarczy wysłanie oświadczenia przed jego upływem.");
  });
}

function complaintPdf(pdf: any, font: any, d: DocumentData): number[] {
  return addDocumentToPdf(pdf, font, "FORMULARZ REKLAMACYJNY", d.number, formatDate(d.date, true), (w) => {
    w.heading("Formularz reklamacyjny");
    w.paragraph("Adresat: " + d.lessor + ", e-mail: " + d.email + ", adres: " + d.address);
    w.field("Imię i nazwisko / firma: " + d.customer);
    w.field("Adres / e-mail / telefon: " + [d.customerAddress, d.customerEmail, d.customerPhone].filter(Boolean).join(" / "));
    w.field("Nr umowy: " + d.number + "    Sprzęt: " + d.product);
    w.heading("Opis reklamacji");
    w.paragraph("Data i okoliczności zauważenia problemu:");
    w.writingLines(3);
    w.paragraph("Opis problemu i ewentualne żądanie:");
    w.writingLines(4);
    w.field("Załączniki (np. zdjęcia): ________________________________________________________");
    w.field("Data: __________________________    Podpis: _______________________________________");
    w.paragraph("Reklamację można złożyć również w inny sposób. Formularz nie ogranicza ustawowych praw klienta. Termin odpowiedzi stosuje się zgodnie z obowiązującymi przepisami.", 8.2);
  });
}

function incidentPdf(pdf: any, font: any, d: DocumentData): number[] {
  return addDocumentToPdf(pdf, font, "ZGŁOSZENIE AWARII / USZKODZENIA / UTRATY", d.number, formatDate(d.date, true), (w) => {
    w.heading("Zgłoszenie awarii / uszkodzenia / utraty");
    w.field("Najemca: " + d.customer + "    Nr umowy: " + d.number);
    if (d.customerAddress) w.field("Adres Najemcy: " + d.customerAddress);
    w.field("Sprzęt: " + d.product + "    Nr seryjny: " + text(d.serial));
    w.field("Data i godzina zdarzenia: __________________________    Miejsce: __________________________");
    w.paragraph("Rodzaj: [ ] awaria    [ ] uszkodzenie    [ ] utrata    [ ] kradzież    [ ] wypadek    [ ] inne");
    w.paragraph("Opis zdarzenia i okoliczności:");
    w.writingLines(4);
    w.field("Czy wystąpiło zagrożenie lub obrażenia? ____________________________________________");
    w.paragraph("Podjęte działania / wezwanie służb / numer zgłoszenia:");
    w.writingLines(3);
    w.field("Zdjęcia / świadkowie / załączniki: _________________________________________________");
    w.field("Data i podpis Najemcy: ____________________________________________________________");
    w.paragraph("W razie zagrożenia natychmiast przerwij pracę i wezwij odpowiednie służby. Nie uruchamiaj ponownie urządzenia, jeśli może to zwiększyć zagrożenie lub szkodę. Niezwłocznie poinformuj DIAGRENT.", 8.2);
  });
}


export async function buildRentalReceiptPdf(
  rental: RentalRow,
  lessor: LessorRow,
  receiptNumber: string,
  snapshot?: { amount_due?: number; amount_received?: number; payment_method?: string; payment_date?: string },
): Promise<Uint8Array> {
  const customer = [rental.first_name, rental.last_name].map((x) => String(x ?? "").trim()).filter(Boolean).join(" ");
  const amountDue = Number(snapshot?.amount_due ?? rental.total_price ?? 0);
  const amountReceived = Number(snapshot?.amount_received ?? rental.payment_amount ?? 0);
  const outstanding = Math.max(0, amountDue - amountReceived);
  const paymentDate = String(snapshot?.payment_date ?? rental.payment_date ?? rental.created_at ?? new Date().toISOString());
  const paymentMethod = text(snapshot?.payment_method ?? rental.payment_method, "Nie podano");
  return createDocumentPdf("RACHUNEK ZA WYNAJEM SPRZĘTU", receiptNumber, formatDate(paymentDate, true), (w) => {
    w.heading("Rachunek za wynajem sprzętu");
    w.field("Wystawca: " + text(lessor.full_name));
    w.field("Adres wystawcy: " + text(lessor.postal_address));
    w.field("Kontakt: " + [lessor.email, lessor.phone].filter(Boolean).join(" / "));
    w.field("Nabywca: " + text(customer));
    w.field("Adres / dane kontaktowe nabywcy: " + [formatRentalCustomerAddress(rental), rental.email, rental.phone].filter(Boolean).join(" / "));
    w.heading("Przedmiot rozliczenia");
    w.field("Usługa: Wynajem sprzętu — " + getProductName(rental));
    w.field("Okres wynajmu: " + formatDate(rental.start_at ?? null) + " – " + formatDate(rental.end_at ?? null));
    w.field("Data wystawienia i otrzymania płatności: " + formatDate(paymentDate, true));
    w.field("Forma płatności: " + paymentMethod);
    w.heading("Rozliczenie");
    w.field("Wartość usługi: " + formatMoney(amountDue));
    w.field("Otrzymano: " + formatMoney(amountReceived));
    w.field("Pozostało do zapłaty: " + formatMoney(outstanding));
    if (Number(rental.deposit ?? 0) > 0) {
      w.paragraph("Kaucja: " + formatMoney(rental.deposit) + " — nie jest wliczona w wartość usługi.", 8.5);
    }
    w.paragraph("Dokument stanowi potwierdzenie rozliczenia wynajmu. Nie jest paragonem fiskalnym.", 8.2);
  });
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

function getProductName(rental: RentalRow): string {
  const product = Array.isArray(rental.products) ? rental.products[0] : rental.products;
  return text(product && typeof product === "object" ? product.name : null, "Sprzęt DIAGRENT");
}

function makeDocumentData(rental: RentalRow, lessor: LessorRow, extras: RentalDocumentExtras, manualIncludedOverride?: boolean): DocumentData {
  const createdAt = rental.created_at ? new Date(rental.created_at) : new Date();
  const year = new Intl.DateTimeFormat("en", { timeZone: "Europe/Warsaw", year: "numeric" }).format(createdAt);
  const now = new Date();
  const customer = [rental.first_name, rental.last_name].map((x) => String(x ?? "").trim()).filter(Boolean).join(" ");
  return {
    lessor: text(lessor.full_name),
    address: text(lessor.postal_address),
    email: text(lessor.email),
    phone: text(lessor.phone),
    customer: text(customer),
    customerAddress: extras.customerAddress || formatRentalCustomerAddress(rental),
    customerEmail: text(rental.email, ""),
    customerPhone: text(rental.phone, ""),
    nip: extras.nip ?? "",
    product: getProductName(rental),
    serial: (Array.isArray(rental.products) ? rental.products[0]?.serial_number : rental.products?.serial_number) || extras.serial || "",
    start: text(rental.start_at, ""),
    end: text(rental.end_at, ""),
    price: Number(rental.total_price ?? 0),
    deposit: Number(rental.deposit ?? 0),
    place: extras.place || "Grodzisk Wielkopolski — dokładny adres przekazywany klientowi indywidualnie",
    number: "DR/" + year + "/" + String(rental.id).slice(0, 8).toUpperCase(),
    equipment: extras.equipment ?? "",
    notes: extras.notes ?? "",
    manualIncluded: manualIncludedOverride ?? Boolean((Array.isArray(rental.products) ? rental.products[0]?.manual_path : rental.products?.manual_path)),
    date: now.toISOString(),
  };
}

function validateExtra(value: unknown, key: keyof RentalDocumentExtras, maxLength: number): string {
  const result = value == null ? "" : String(value);
  if (result.length > maxLength) throw new Error("Pole " + key + " jest zbyt długie.");
  return result.trim();
}

export async function buildRentalDocumentEmailAttachments(
  rental: RentalRow,
  lessor: LessorRow,
  rawExtras: unknown,
  manualIncludedOverride?: boolean,
): Promise<Array<{ name: string; mimeType: string; base64: string }>> {
  const source = rawExtras && typeof rawExtras === "object" ? rawExtras as Record<string, unknown> : {};
  const extras: RentalDocumentExtras = {
    customerAddress: validateExtra(source.customerAddress, "customerAddress", 500),
    nip: validateExtra(source.nip, "nip", 30),
    serial: validateExtra(source.serial, "serial", 120),
    equipment: validateExtra(source.equipment, "equipment", 2500),
    notes: validateExtra(source.notes, "notes", 2500),
    place: validateExtra(source.place, "place", 300),
  };
  if (!rental.start_at || !rental.end_at || !rental.first_name || !rental.last_name || !rental.email) {
    throw new Error("Wynajem nie zawiera kompletnych danych klienta lub terminu.");
  }
  if (!Number.isFinite(Number(rental.total_price)) || !Number.isFinite(Number(rental.deposit))) {
    throw new Error("Wynajem zawiera nieprawidłową cenę lub kaucję.");
  }
  const d = makeDocumentData(rental, lessor, extras, manualIncludedOverride);
  // Embed and subset the Unicode font once for the complete document package.
  // Each customer document is then copied into its own PDF without repeating
  // the expensive fontkit parsing/subsetting work five times.
  const sourcePdf = await PDFDocument.create();
  sourcePdf.registerFontkit(fontkit);
  const font = await sourcePdf.embedFont(await getUnicodeFontBytes(), { subset: true });
  const documents = [
    { name: "Regulamin-wynajmu.pdf", build: rulesPdf },
    { name: "Zasady-bezpiecznego-uzytkowania.pdf", build: safetyPdf },
    { name: "Pouczenie-o-odstapieniu.pdf", build: withdrawalPdf },
    { name: "Formularz-reklamacyjny.pdf", build: complaintPdf },
    { name: "Zgloszenie-awarii-lub-uszkodzenia.pdf", build: incidentPdf },
  ];
  const generated = documents.map((document) => ({
    name: document.name,
    pageIndices: document.build(sourcePdf, font, d),
  }));
  if (generated.some((item) => item.pageIndices.length === 0)) {
    throw new Error("Co najmniej jeden dokument PDF nie zawiera stron.");
  }

  // copyPages() flushes embedded resources on its first call. All five
  // documents have registered their glyphs before that call, so the shared
  // font subset is complete without serializing an unused combined PDF.
  const output: Array<{ name: string; mimeType: string; base64: string }> = [];
  for (const document of generated) {
    const attachmentPdf = await PDFDocument.create();
    const pages = await attachmentPdf.copyPages(sourcePdf, document.pageIndices);
    for (const page of pages) attachmentPdf.addPage(page);
    const bytes = await attachmentPdf.save({ useObjectStreams: true });
    if (bytes.length < 1000 || String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") {
      throw new Error("Wygenerowany dokument PDF jest pusty lub nieprawidłowy: " + document.name);
    }
    output.push({ name: document.name, mimeType: "application/pdf", base64: bytesToBase64(bytes) });
  }
  const totalBytes = output.reduce((sum, item) => sum + Math.floor(item.base64.length * 3 / 4), 0);
  if (totalBytes > 18 * 1024 * 1024) throw new Error("Załączniki przekraczają limit 18 MB.");
  return output;
}
