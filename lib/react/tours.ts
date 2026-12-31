import { tourTargets } from "@handijitcom/app-kit/react";
import type { GuidedTour } from "@handijitcom/app-kit/react";

import type { Route } from "./routes";

const { action, button, listRow, menu, tab } = tourTargets;

/** The general tour first (the first start offers it), then one for each main task. */
const toursOf = (
  term: (key: string) => string
): readonly GuidedTour<Route>[] => [
  {
    id: "general",
    title: "Programı tanıyın",
    summary: "Bölümler ve günlük işin sırası.",
    steps: [
      {
        id: "today",
        target: menu("Bugün"),
        title: "Bugün",
        content:
          "Bugün tahsil edeceğiniz, ödeyeceğiniz ve geciken paralar burada. Bir kutuya tıklayınca listesi açılır.",
        route: { view: "today" },
      },
      {
        id: "accounts",
        target: menu(term("account.plural")),
        title: "Cariler",
        content:
          "Müşterileriniz, tedarikçileriniz ve personeliniz. Her birinin borcu, hesap dökümü ve belgeleri kendi sayfasındadır.",
        route: { view: "accounts" },
      },
      {
        id: "documents",
        target: menu(term("document.plural")),
        title: "Faturalar",
        content:
          "Satış ve alış faturaları ile irsaliyeler. Sekmeler taslağı, ödenmemişi ve ödenmişi ayırır.",
        route: { view: "documents" },
      },
      {
        id: "treasury",
        target: menu(term("moneyAccount.plural")),
        title: "Kasa ve banka",
        content:
          "Paranız nerede, ne kadar: kasalar, bankalar ve kartlar. Gider, virman, gün sonu ve banka ekstresi de buradadır.",
        route: { view: "treasury" },
      },
      {
        id: "dues",
        target: menu(term("due.plural")),
        title: "Vadeler",
        content:
          "Alınacak ve ödenecek her şey gününe göre sıralanır. Kira gibi tekrarlayan ödemeleri burada bir kez yazarsınız.",
        route: { view: "dues" },
      },
      {
        id: "cheques",
        target: menu(term("cheque.plural")),
        title: "Çek ve senet",
        content:
          "Aldığınız ve verdiğiniz çekler ile senetler. Satırdaki düğme evrakın sıradaki adımını yapar.",
        route: { view: "cheques" },
      },
      {
        id: "products",
        target: menu(term("product.plural")),
        title: "Ürünler",
        content:
          "Ürün ve hizmet kartları, fiyatlar ve stok. Kesilen fatura stoğu kendiliğinden düşer.",
        route: { view: "products" },
      },
      {
        id: "reports",
        target: menu("Raporlar"),
        title: "Raporlar",
        content:
          "Borçlular, KDV özeti, gelir ve gider. Ay bitince mali müşavirinizin dosyası Dönem kapanışı’nda hazırlanır.",
        route: { view: "reports" },
      },
      {
        id: "settings",
        target: menu("Ayarlar"),
        title: "Ayarlar",
        content:
          "Firma bilgileriniz ve logonuz, belge seçenekleri, dosyadan aktarma, yedekleme ve lisans buradadır.",
        route: { view: "settings" },
      },
      {
        id: "help",
        target: menu("Yardım"),
        title: "Yardım",
        content:
          "Takıldığınızda buraya ya da F1’e basın: açık sayfanın konusu önce gelir, bu turlar da oradadır.",
        route: { view: "today" },
      },
    ],
  },
  {
    id: "invoice",
    title: "Fatura kesin",
    summary: "Cariyi ve ürünleri seçin, kesin, yazdırın.",
    steps: [
      {
        id: "open",
        target: action("Fatura kes"),
        title: "Fatura kes",
        content:
          "Cariyi seçin ya da yenisini ekleyin, sonra Satır ekle’ye ürünün adını yazın veya barkodunu okutun.",
        route: { view: "documents", tab: "unpaid" },
      },
      {
        id: "unpaid",
        target: tab("Ödenmemiş"),
        title: "Kesilen fatura",
        content:
          "Kesilen fatura carinin borcuna yazılır, ürünler stoktan düşer. Ödenene kadar bu sekmede durur.",
        route: { view: "documents", tab: "unpaid" },
      },
    ],
  },
  {
    id: "collect",
    title: "Tahsilat yazın",
    summary: "Borçluyu bulun, tutarı yazın, makbuzunu basın.",
    steps: [
      {
        id: "debtors",
        target: tab("Borçlular"),
        title: "Kim borçlu?",
        content: "En çok geciken en üsttedir.",
        route: { view: "accounts", tab: "debtors" },
      },
      {
        id: "row",
        target: listRow,
        title: "Cariyi açın",
        content:
          "Carinin sayfasında Tahsil et’e basın. Para en eski borçtan başlayarak sayılır; bildirimdeki Makbuz yazdır ile makbuzunu basarsınız.",
        route: { view: "accounts", tab: "debtors" },
      },
    ],
  },
  {
    id: "movement",
    title: "Veresiye defteri gibi yazın",
    summary: "Hazır açıklamayla bir borç ya da alacak.",
    steps: [
      {
        id: "texts",
        target: tab("Hazır açıklamalar"),
        title: "Hazır açıklamalar",
        content:
          "Sık yazdıklarınızı bir kez ekleyin ve kısayol verin. Kısayolu yazınca açıklama, yön ve tutar kendiliğinden gelir.",
        route: { view: "treasury", tab: "quick-texts" },
      },
      {
        id: "row",
        target: listRow,
        title: "Hareketi yazın",
        content:
          "Cariyi açın, Diğer işlemler’den Hızlı hareket’i seçin: tutar ve kısayol yeter.",
        route: { view: "accounts", tab: "customers" },
      },
    ],
  },
  {
    id: "statement",
    title: "Hesap dökümünü verin",
    summary: "Kâğıt, PDF ya da Excel.",
    steps: [
      {
        id: "row",
        target: listRow,
        title: "Cariyi açın",
        content:
          "Sayfanın üstündeki Hesap dökümünü yazdır’a basın. Tarih aralığını Hesap dökümü sekmesinde seçersiniz.",
        route: { view: "accounts", tab: "customers" },
      },
    ],
  },
  {
    id: "late",
    title: "Gecikenlere mektup yazdırın",
    summary: "Birkaç cariyi işaretleyin, hepsi tek seferde basılsın.",
    steps: [
      {
        id: "late",
        target: tab("Geciken"),
        title: "Gecikenler",
        content:
          "Günü geçen alacaklar burada. Yeni bir gün için anlaştıysanız satırdaki Ertele’ye basın.",
        route: { view: "dues", tab: "overdue" },
      },
      {
        id: "row",
        target: listRow,
        title: "İşaretleyip yazdırın",
        content:
          "Satırların başındaki kutuyu işaretleyin, çıkan şeritten Gecikme mektubu yazdır’a basın.",
        route: { view: "dues", tab: "overdue" },
      },
    ],
  },
  {
    id: "cheque",
    title: "Aldığınız çeki tahsile verin",
    summary: "Evrakı girin, bankaya verin, tahsil edin.",
    steps: [
      {
        id: "receive",
        target: action("Çek ya da senet al"),
        title: "Çeki girin",
        content:
          "Kimden aldığınızı, vadesini ve tutarını yazın. Carinin borcu hemen düşer.",
        route: { view: "cheques", tab: "portfolio" },
      },
      {
        id: "row",
        target: listRow,
        title: "Sıradaki adım satırda",
        content:
          "Tahsile ver’e basıp bankayı seçin. Karşılıksız çıkarsa borç kendiliğinden geri yazılır.",
        route: { view: "cheques", tab: "portfolio" },
      },
    ],
  },
  {
    id: "bank-statement",
    title: "Banka ekstresini eşleştirin",
    summary: "Dosyayı yükleyin, önerileri onaylayın.",
    steps: [
      {
        id: "bank",
        target: tab("Kasa ve bankalar"),
        title: "Bankanızı açın",
        content:
          "Bankanın sayfasında Ekstre eşleştirme sekmesine geçip bankanızdan indirdiğiniz Excel ya da CSV dosyasını yükleyin.",
        route: { view: "treasury", tab: "accounts" },
      },
      {
        id: "rules",
        target: tab("Eşleştirme kuralları"),
        title: "Program öğrenir",
        content:
          "Sık gelen masraf için sözcük ekleyin; sonraki ekstrede öneri kendiliğinden gelir.",
        route: { view: "treasury", tab: "match-rules" },
      },
    ],
  },
  {
    id: "period",
    title: "Ayı kapatıp mali müşavire verin",
    summary: "Kontrol edin, kilitleyin, Excel dosyasını kaydedin.",
    steps: [
      {
        id: "codes",
        target: tab("Hesap kodları"),
        title: "Hesap kodları",
        content:
          "Boş kodlara öneri gelir; mali müşavirinizin kodlarını bir kez yazmanız yeter.",
        route: { view: "period", tab: "codes" },
      },
      {
        id: "close",
        target: button("Dönemi kapat ve aktar"),
        title: "Dönemi kapat ve aktar",
        content:
          "Biten ayı seçin, eksikleri tamamlayın. Dosya hazırlanır ve ay kilitlenir.",
        route: { view: "period", tab: "runs" },
      },
    ],
  },
  {
    id: "e-invoice",
    title: "e-Fatura dosyasını kaydedin",
    summary: "Kesilmiş faturadan XML dosyası.",
    steps: [
      {
        id: "company",
        target: button("Firma"),
        title: "Firma bilgileri tam olsun",
        content:
          "Vergi dairesi, vergi no, adres, ilçe ve il dosyaya yazılır. Eksik olan varsa program söyler.",
        route: { view: "settings", section: "company" },
      },
      {
        id: "row",
        target: listRow,
        title: "Faturayı açın",
        content:
          "Diğer işlemler’den e-Fatura XML olarak kaydet’i seçin. Dosyayı kendi entegratörünüze siz yüklersiniz.",
        route: { view: "documents", tab: "unpaid" },
      },
    ],
  },
];

export { toursOf };
