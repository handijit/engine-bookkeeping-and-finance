import type { HelpArticle } from "@handijitcom/app-kit/react";

import type { Route } from "./routes";

/** The help panel's articles (TASARIM section 11): one per main task, the open screen's first. */
const HELP: readonly HelpArticle<Route>[] = [
  {
    id: "movement",
    title: "Borç ya da alacak yazmak",
    summary: "Bugün > Hızlı hareket: cari, yön, tutar, Kaydet.",
    body: (
      <p>
        Hızlı hareket&apos;e basın, cariyi seçin, borç mu alacak mı olduğunu
        belirtin ve tutarı yazın. Sık yazdığınız açıklamaları Ayarlar &gt; Hazır
        açıklamalar&apos;a ekleyin; kısayolunu yazınca açıklama, yön ve tutar
        kendiliğinden gelir. Yanlış yazdığınız hareketi çıkan bildirimdeki Geri
        al ile ya da carinin hesap dökümünden silebilirsiniz.
      </p>
    ),
    keywords: ["borç", "alacak", "veresiye", "hareket", "kısayol"],
    screens: ["today", "accounts"],
    route: { view: "today" },
  },
  {
    id: "statement",
    title: "Hesap dökümü almak",
    summary: "Carinin sayfasında Hesap dökümü sekmesi: tarih seçin, yazdırın.",
    body: (
      <p>
        Cariyi açın, Hesap dökümü sekmesinde tarih aralığını seçin. Aynı döküm
        kâğıda, PDF dosyasına ya da Excel&apos;e aktarılır.
      </p>
    ),
    keywords: ["ekstre", "döküm", "yazdır", "pdf", "excel"],
    screens: ["accounts"],
    route: { view: "accounts" },
  },
  {
    id: "debtors",
    title: "Kimin borcu gecikti?",
    summary: "Cariler > Borçlular sekmesi ve Raporlar.",
    body: (
      <p>
        Borçlular sekmesi borcu olanları en çok gecikenden başlayarak gösterir.
        Borçların kaç gün geciktiğini sütun sütun görmek için Raporlar&apos;daki
        borçlular raporunu açın; sütunların gün sayısı Ayarlar &gt;
        Yaşlandırma&apos;da değişir.
      </p>
    ),
    keywords: ["geciken", "vade", "yaşlandırma", "borçlu"],
    screens: ["accounts", "reports"],
    route: { view: "accounts", tab: "debtors" },
  },
  {
    id: "promise",
    title: "Ödeme sözü ve görevler",
    summary: "Carinin sayfasında Notlar ve söz: söz günü gelince hatırlatılır.",
    body: (
      <p>
        Müşteri bir gün söz verdiyse carinin sayfasında Ödeme sözü ekle&apos;ye
        basın. O gün Bugün ekranında görev olarak çıkar; borç ödenince görev
        kendiliğinden kapanır.
      </p>
    ),
    keywords: ["söz", "hatırlatma", "görev", "tahsilat"],
    screens: ["today", "accounts"],
    route: { view: "tasks" },
  },
  {
    id: "letter",
    title: "Mutabakat mektubu",
    summary: "Carinin sayfasında Diğer işlemler > Mutabakat mektubu.",
    body: (
      <p>
        Mektup, seçtiğiniz günkü bakiyeyi yazar. Yazdırıp gönderin; yanıt
        gelince Mutabakat sekmesinde &quot;Mutabık&quot; ya da &quot;Mutabık
        değil&quot; olarak işaretleyin.
      </p>
    ),
    keywords: ["mutabakat", "bakiye", "mektup"],
    screens: ["accounts"],
    route: { view: "accounts" },
  },
  {
    id: "merge",
    title: "İki kez açılmış cariyi birleştirmek",
    summary: "Kalacak carinin sayfasında Diğer işlemler > birleştir.",
    body: (
      <p>
        Kalmasını istediğiniz cariyi açın, birleştir&apos;i seçip ötekini bulun.
        Bütün hareketler, notlar ve belgeler kalan cariye geçer. Birleştirme
        geri alınamaz.
      </p>
    ),
    keywords: ["mükerrer", "çift kayıt", "birleştir"],
    screens: ["accounts"],
    route: { view: "accounts" },
  },
  {
    id: "count",
    title: "Stok sayımı yapmak",
    summary: "Ürünler > Stok sayımı: saydığınızı yazın, farklar işlenir.",
    body: (
      <p>
        Listede barkodu okutun ya da ürünü arayın, saydığınız miktarı yazın.
        Yalnız miktarını yazdığınız ürünler sayılmış olur. Sayımı yaz&apos;a
        basınca stok, saydığınız miktara getirilir.
      </p>
    ),
    keywords: ["sayım", "envanter", "stok", "barkod"],
    screens: ["products"],
    route: { view: "count" },
  },
  {
    id: "expense",
    title: "Gider ya da gelir yazmak",
    summary: "Kasa ve banka > Gider yaz: tutar, tür, Kaydet.",
    body: (
      <p>
        Kira, elektrik, yakıt gibi ödemeleri Gider yaz ile girin; paranın
        çıktığı kasayı, bankayı ya da kartı seçin. Kaydettikten sonra
        bildirimdeki Fişini ekle ile fişin fotoğrafını yanına koyabilirsiniz.
        Yanlış yazdığınız gideri Gelir ve gider sekmesinden açıp geri alın.
        Türleri Ayarlar&apos;da düzenlersiniz.
      </p>
    ),
    keywords: ["gider", "masraf", "gelir", "fiş", "kira", "fatura"],
    screens: ["treasury"],
    route: { view: "treasury", tab: "movements" },
  },
  {
    id: "transfer",
    title: "Kasadan bankaya para yatırmak",
    summary: "Kasa ve banka > Diğer işlemler > Virman.",
    body: (
      <p>
        Kendi kasalarınız, bankalarınız ve kartlarınız arasındaki her para
        hareketi virmandır: bankaya yatırdığınız nakit, bankadan çektiğiniz
        para, ödediğiniz kart borcu. Virman gelir ya da gider sayılmaz.
      </p>
    ),
    keywords: ["virman", "yatırmak", "çekmek", "kart borcu"],
    screens: ["treasury"],
    route: { view: "treasury" },
  },
  {
    id: "day-end",
    title: "Gün sonu yapmak",
    summary: "Kasa ve banka > Gün sonu: kasayı sayın, farkı yazın, kapatın.",
    body: (
      <p>
        Kasadaki banknot ve bozuklukları sayıp adetlerini yazın. Program olması
        gerekenle karşılaştırır; fark varsa nedenini sorar. İsterseniz parayı
        bankaya ya da başka kasaya devredin. Kapattığınız günün tutanağı Geçmiş
        gün sonları&apos;nda kalır.
      </p>
    ),
    keywords: ["gün sonu", "kasa sayımı", "kapanış", "fark", "devir"],
    screens: ["treasury"],
    route: { view: "day-end" },
  },
  {
    id: "import",
    title: "Kayıtları Excel'den almak",
    summary: "Ayarlar > İçe ve dışa aktarma: önce denetlenir, sonra yazılır.",
    body: (
      <p>
        Cari, ürün ve cari hareketi listelerinizi Excel ya da CSV dosyasından
        alabilirsiniz. Program her satırı yazmadan önce denetler ve sorunlu
        satırları gösterir. Aktarımı bitince tek adımda geri alabilirsiniz.
      </p>
    ),
    keywords: ["excel", "csv", "aktar", "devir"],
    screens: ["settings", "accounts", "products"],
    route: { view: "import" },
  },
  {
    id: "backup",
    title: "Yedek almak ve geri yüklemek",
    summary: "Ayarlar > Yedekleme: otomatik yedek, şimdi yedek al, geri yükle.",
    body: (
      <p>
        Program her gün bir kez ve kapanırken yedek alır. Ayarlar &gt;
        Yedekleme&apos;den hemen yedek alabilir, bir USB belleği ikinci klasör
        seçebilir ve eski bir yedeği geri yükleyebilirsiniz.
      </p>
    ),
    keywords: ["yedek", "geri yükle", "usb"],
    screens: ["settings"],
    route: { view: "settings", section: "backup" },
  },
];

export { HELP };
