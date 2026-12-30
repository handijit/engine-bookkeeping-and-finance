import type { HelpArticle } from "@handijitcom/app-kit/react";

import type { Route } from "./routes";

/** The help panel's articles (TASARIM section 11): one per main task, the open screen's first. */
const HELP: readonly HelpArticle<Route>[] = [
  {
    id: "invoice",
    title: "Fatura kesmek",
    summary: "Faturalar > Fatura kes: cari, satırlar, Faturayı kes.",
    body: (
      <p>
        Cariyi seçin ya da oradan yeni cari ekleyin. Satır ekle&apos;ye ürünün
        adını yazın ya da barkodunu okutun; miktarı ve fiyatı satırın üstünde
        değiştirin. Belgenin bütününe indirim yapacaksanız Diğer
        bilgiler&apos;deki İskonto&apos;ya tutarını ya da yüzdesini yazın. Yarım
        kalan faturayı Taslağı kaydet ile bırakabilirsiniz. Faturayı kes&apos;e
        basınca numara verilir, tutar carinin borcuna yazılır, ürünler stoktan
        düşer. Kesilen fatura değişmez: yanlışsa Diğer işlemler &gt; İptal et ve
        düzelt&apos;e basın; aynı satırlarla yeni bir taslak açılır, yanlışı
        düzeltip kesin. Parası alınmışsa program geri verip vermediğinizi sorar.
        Mal geri geldiyse iadesini kesin.
      </p>
    ),
    keywords: ["fatura", "satış", "taslak", "kesmek", "iptal", "iade"],
    screens: ["today", "documents", "document-edit"],
    route: { view: "documents" },
  },
  {
    id: "collect",
    title: "Tahsilat ya da ödeme yazmak",
    summary: "Faturanın ya da carinin sayfasında Tahsil et.",
    body: (
      <p>
        Faturadan açarsanız para önce o faturayı kapatır; carinin sayfasından
        açarsanız en eski borçtan başlar. Tutarın bir kısmını da yazabilirsiniz.
        Kaydettikten sonra bildirimdeki Makbuz yazdır ile makbuzu basın. Yanlış
        yazdığınız tahsilatı Kasa ve banka&apos;daki hareketinden geri alın.
      </p>
    ),
    keywords: ["tahsilat", "ödeme", "makbuz", "kısmi", "kapatmak"],
    screens: ["documents", "document", "account"],
    route: { view: "documents", tab: "unpaid" },
  },
  {
    id: "dispatch",
    title: "İrsaliyeleri faturalamak",
    summary: "Faturalar > İrsaliyeler: işaretleyin, Faturala.",
    body: (
      <p>
        Aynı carinin irsaliyelerini işaretleyip tek faturada
        birleştirebilirsiniz. İrsaliyenin faturası yedi gün içinde kesilir; süre
        dolmadan iki gün önce Bugün ekranında hatırlatılır. Bekleyenlerin tamamı
        Raporlar&apos;daki Faturalanmamış irsaliyeler&apos;dedir. Programın
        bastığı sevk fişi, e-İrsaliyenin ya da matbu irsaliyenin yerine geçmez;
        malın birlikte gittiği irsaliyenin numarasını İrsaliye numarası ile
        yazın.
      </p>
    ),
    keywords: ["irsaliye", "sevk", "faturalamak", "yedi gün"],
    screens: ["documents", "document"],
    route: { view: "documents", tab: "dispatches" },
  },
  {
    id: "e-invoice",
    title: "e-Fatura ve e-Arşiv",
    summary:
      "Kesilmiş faturanın sayfasında dosyayı kaydedin, numarasını yazın.",
    body: (
      <p>
        Faturanın sayfasındaki Diğer işlemler&apos;den dosyayı kaydedip
        GİB&apos;in sayfasına yükleyin; orada verilen numarayı yine bu sayfadan
        faturaya yazın. Numarası yazılmamış faturaları Faturalar&apos;da Süz ile
        bulursunuz. Alış iadesinin dosyası hazırlanmaz.
      </p>
    ),
    keywords: ["e-fatura", "e-arşiv", "gib", "xml", "portal"],
    screens: ["document"],
    route: { view: "documents" },
  },
  {
    id: "movement",
    title: "Borç ya da alacak yazmak",
    summary: "Carinin sayfasında Borç yaz ya da Cariler > Hızlı hareket.",
    body: (
      <p>
        Faturası olmayan bir borcu carinin sayfasında Diğer işlemler &gt; Borç
        yaz ile girin; düzeltmek ya da silmek için dökümdeki satırına basın.
        Alacak yazmak için Cariler&apos;de Diğer işlemler &gt; Hızlı
        hareket&apos;e basın, cariyi seçin, borç mu alacak mı olduğunu belirtin
        ve tutarı yazın. Sık yazdığınız açıklamaları Kasa ve banka &gt; Hazır
        açıklamalar&apos;a ekleyin; kısayolunu yazınca açıklama, yön ve tutar
        kendiliğinden gelir. Yanlış yazdığınız hareketi çıkan bildirimdeki Geri
        al ile ya da carinin hesap dökümünden silebilirsiniz.
      </p>
    ),
    keywords: ["borç", "alacak", "veresiye", "hareket", "kısayol"],
    screens: ["accounts"],
    route: { view: "accounts" },
  },
  {
    id: "statement",
    title: "Hesap dökümü almak",
    summary: "Carinin sayfasında Hesap dökümü sekmesi: tarih seçin, yazdırın.",
    body: (
      <p>
        Cariyi açın, Hesap dökümü sekmesinde tarih aralığını seçin. Ekranda en
        yeni hareket üsttedir; kâğıtta, PDF dosyasında ve Excel&apos;de sıra en
        eskiden başlar.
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
        borçlular raporunu açın; sütunların gün sayısı Cariler &gt;
        Kurallar&apos;da değişir.
      </p>
    ),
    keywords: ["geciken", "vade", "yaşlandırma", "borçlu"],
    screens: ["accounts", "reports"],
    route: { view: "accounts", tab: "debtors" },
  },
  {
    id: "dues",
    title: "Vadeleri izlemek ve ertelemek",
    summary: "Vadeler: bu hafta, geciken, yaklaşan.",
    body: (
      <p>
        Vadeler sayfasında alınacak ve ödenecek ne varsa gününe göre listelenir;
        satırdan ya da yukarıdaki Tahsil et ile kapatın, borcunuzu Öde ile. Yeni
        bir gün için anlaştıysanız Ertele&apos;ye basıp nedenini yazın. Geciken
        sekmesinde carileri işaretleyip Gecikme mektubu yazdır ile hepsinin
        mektubunu birlikte basın.
      </p>
    ),
    keywords: ["vade", "ertelemek", "geciken", "takvim", "mektup"],
    screens: ["dues", "due-calendar", "today"],
    route: { view: "dues" },
  },
  {
    id: "cheques",
    title: "Çek ve senet almak, tahsile vermek",
    summary: "Çek ve senet: evrakın yeri, vadesi ve sıradaki adımı.",
    body: (
      <p>
        Çek ve senet&apos;te Çek ya da senet al ile evrakı girin; carinin borcu
        hemen düşer. Satırdaki düğme sıradaki adımı yapar: tahsile verin, tahsil
        edilince Tahsil et&apos;e, karşılıksız çıkarsa Karşılıksız&apos;a basın;
        borç kendiliğinden geri yazılır. Birden çok evrakı listede işaretleyip
        Bankaya tahsile ver&apos;e basın; hepsi bir bordroya yazılır. Yanlış
        adımı evrakın sayfasından Son adımı geri al ile düzeltin.
      </p>
    ),
    keywords: ["çek", "senet", "bordro", "ciro", "karşılıksız", "tahsil"],
    screens: ["cheques", "cheque"],
    route: { view: "cheques" },
  },
  {
    id: "recurring",
    title: "Kira gibi tekrarlayan kayıtlar",
    summary:
      "Vadeler > Tekrarlayanlar: bir kez yazın, günü gelince hazırlansın.",
    body: (
      <p>
        Planlı ödeme günü gelince Vadeler sayfasında bekler, ödeyince gider
        yazılır. Gider seçerseniz para kasadan ya da bankadan kendiliğinden
        düşer. Fatura taslağı carinin faturasını hazırlar; siz kontrol edip
        kesersiniz. Program kapalıyken geçen günler açılışta tamamlanır.
      </p>
    ),
    keywords: ["kira", "abonelik", "aylık", "tekrar", "planlı ödeme"],
    screens: ["dues"],
    route: { view: "dues", tab: "recurring" },
  },
  {
    id: "early-late",
    title: "Erken ödeme iskontosu ve vade farkı",
    summary: "Cariler > Kurallar: oranları yazın.",
    body: (
      <p>
        Erken ödeyene verilecek iskonto, Tahsil et penceresinde işaretlenince
        düşülür. Geciken borcun faizi için carinin sayfasında Diğer işlemler
        &gt; Vade farkı faturası&apos;nı açın; hesabı görür, taslağını
        hazırlarsınız. Faturayı siz kesmeden cariye borç yazılmaz.
      </p>
    ),
    keywords: ["iskonto", "gecikme faizi", "vade farkı", "erken ödeme"],
    screens: ["accounts", "account"],
    route: { view: "accounts", tab: "rules" },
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
        Bütün hareketler, notlar ve belgeler kalan cariye geçer. Yanlış kaydı
        birleştirdiyseniz kalan carinin sayfasında Diğer işlemler ›
        Birleştirmeyi geri al&apos;ı seçin: kapanan cari kendi işlemleriyle
        yeniden açılır. Kalan cariye birleştirmeden sonra yeni bir işlem
        yazıldıysa geri alınmaz.
      </p>
    ),
    keywords: ["mükerrer", "çift kayıt", "birleştir", "birleştirmeyi geri al"],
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
        Türleri aynı sayfadaki Gelir ve gider türleri sekmesinde düzenlersiniz.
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
    id: "bank-statement",
    title: "Banka ekstresini eşleştirmek",
    summary: "Kasa ve banka > bankanız > Ekstre eşleştirme.",
    body: (
      <p>
        Bankanızdan indirdiğiniz Excel ya da CSV ekstresini yükleyin. Program
        her satırın hangi cariye, faturaya ya da gidere ait olduğunu önerir;
        kesin olanları tek düğmeyle onaylarsınız. Programda zaten yazılı olan
        para ikinci kez yazılmaz. Sık gelen masraflar için Eşleştirme
        kuralları&apos;na sözcük ekleyebilirsiniz.
      </p>
    ),
    keywords: ["ekstre", "banka", "eşleştirme", "mutabakat", "havale", "eft"],
    screens: ["treasury"],
    route: { view: "treasury" },
  },
  {
    id: "day-end",
    title: "Gün sonu yapmak",
    summary: "Kasa ve banka > Gün sonu: kasayı sayın, farkı yazın, kapatın.",
    body: (
      <p>
        Kasadaki parayı sayıp tutarını yazın; isterseniz Adetler&apos;i açıp
        banknot ve bozuklukları tek tek girin. Program olması gerekenle
        karşılaştırır; fark varsa nedenini sorar. İsterseniz parayı bankaya ya
        da başka kasaya devredin. Kapattığınız günün tutanağı Geçmiş gün
        sonları&apos;nda kalır. Yanlış kapattıysanız aynı sayfadaki Gün sonunu
        geri al ile son kapanışı açıp yeniden sayın.
      </p>
    ),
    keywords: ["gün sonu", "kasa sayımı", "kapanış", "fark", "devir"],
    screens: ["treasury"],
    route: { view: "day-end" },
  },
  {
    id: "period",
    title: "Dönemi kapatmak",
    summary:
      "Raporlar > Dönem kapanışı: ayı kilitleyin, muhasebeciye dosyasını verin.",
    body: (
      <p>
        &ldquo;Dönemi kapat ve aktar&rdquo; biten ayın bütün fişlerini muhasebe
        kodlarıyla Excel dosyasına yazar, dosya kaydedilince ayı kilitler: o
        güne kadarki kayıtlar eklenemez, değişmez ve silinemez. Ayı seçince fiş
        sayısı, toplam, taslak belgeler ve eksik hesap kodları aynı sayfada
        görünür; kodların hepsini Hesap kodları sekmesinde değiştirebilirsiniz.
        Gerekirse kilidi aynı sayfadan açar, düzeltir ve ayı yeniden
        aktarırsınız.
      </p>
    ),
    keywords: [
      "dönem",
      "kilit",
      "ay sonu",
      "muhasebeci",
      "mali müşavir",
      "hesap kodu",
    ],
    screens: ["reports"],
    route: { view: "period" },
  },
  {
    id: "document-choices",
    title: "Belgede ne görüneceğini seçmek",
    summary: "Ayarlar > Belge seçenekleri: logo, telefon, imza ve not.",
    body: (
      <p>
        Logonuzu, telefonunuzu ve alt notu bütün belgeler için açıp
        kapatabilirsiniz. İmza alanı sevk fişinde ve teklifte kapanır. KDV
        satırlarda değil, belgenin altında yazar ve kapatılmaz. Kesilmiş belge,
        kesildiği gibi kalır.
      </p>
    ),
    keywords: ["logo", "imza", "kaşe", "not", "belge", "telefon"],
    screens: ["settings", "documents"],
    route: { view: "settings", section: "documents" },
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
