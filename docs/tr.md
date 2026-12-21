# Atelance SafeExport

SafeExport, dosyalarınızı tarayıcıda açıp paylaşacağınız verileri seçmenize, hassas bilgileri maskelemenize ve sonucu CSV olarak kaydetmenize yardımcı olur. Örnek rapordaki satırlar kurgusaldır.

## Başlarken

Elinizde `SafeExport.html` varsa dosyayı güncel bir tarayıcıda açın. İnternet bağlantısı gerekmez. Web sürümünde **Kılavuz → Çevrimdışı sürümü indir** seçeneğiyle bu dosyayı kaydedebilirsiniz. Web sürümü ilk açılışta arayüzü tek istekte getirir. Excel, PDF, JSON ve belge okuyucularını kullanıldıklarında aynı sunucudan alır. Dosyanız ve verileriniz cihazınızda kalır.

Kaynak koddan oluşturmak için Node.js 22 veya üzerini kurun ve proje klasöründe şu komutları çalıştırın.

```sh
npm ci
npm run offline
```

Çıktı `dist/SafeExport.html` dosyasıdır. Yerel dosya açmayı kısıtlayan bir tarayıcı kullanıyorsanız `npm start` komutunu çalıştırıp [yerel uygulamayı](http://127.0.0.1:3000) açın.

## İlk dışa aktarım

1. **Dosya yükle** ile herhangi bir dosya seçin. Uzantısız dosyaları da açabilirsiniz. Dosyayı sayfaya bırakabilir veya **Veri yapıştır** ile kopyaladığınız hücreleri ekleyebilirsiniz. Bir metin alanının dışındayken **Ctrl+V** ya da **⌘V** ile de yapıştırabilirsiniz. **Tabloyu aç** düğmesine bastığınızda yeni veri önceki tablonun yerini alır.
2. Tabloda her değerin doğru sütunda olduğunu kontrol edin. Ayrım yanlışsa dosya adının yanındaki **Kaynak dosyayı incele** simgesine dokunun. **Ayrılmış değerler** seçeneğinde kaynak ayırıcıyı ve kodlamayı değiştirebilirsiniz. Yapıştırırken ayırıcıyı onay penceresinden seçin. Dışa aktarma ayarlarındaki ayırıcı yalnızca çıktıyı değiştirir.
3. **Tablo** görünümünde düzenlenecek hücreye dokunun. Geri al okunu ya da bir metin alanının dışındayken **Ctrl+Z** veya **⌘Z** kısayolunu kullanabilirsiniz. Son 30 hücre veya kural değişikliği geri alınabilir. Yeni bir tablo açıldığında geçmiş sıfırlanır.
4. **Sütunlar** bölümünden başlık seçimini kontrol edin. Başlıksız dosyalarda ilk satırı başlık olarak gösterme seçeneğini kapatın. Paylaşmak istemediğiniz sütunları çıkarın veya maskeleyin. Sütun maskesi dolu veri hücrelerini `[GİZLİ]` ile değiştirir. **Başlıklar maskelenmez.** Tek tek eşleşmeleri görmek ve temizleme kurallarını seçmek için **Veri kontrolü** bölümünü açın.
5. **Formül koruması** bölümünden etkilenen hücreleri inceleyin. Masaüstündeki turuncu işaretler, çıktının hangi bölümlerinde korunan hücre bulunduğunu gösterir. Rapordaki kalem simgesi hücreyi düzenlemenizi sağlar. Çıktıda korunan metinlerin başına kesme işareti eklenir. **Korunan satırları göster** seçeneği tabloyu filtreler.
6. Virgül, noktalı virgül veya sekme seçin. **CSV** görünümü seçiminizle birlikte güncellenir. Uzun satırları ekrana sığdıran düğme dosyaya satır sonu eklemez. **CSV indir** ve kopyala düğmeleri seçili sütunlardaki tüm çıktı satırlarını içerir. Yalnızca eşleşmeleri kaydetmek için **Sonuçları aktar** düğmesini kullanın.

## İki örnek dosyayla deneyin

1. **Dosyaları birleştir → İki örnek dosyayla dene** seçeneğini açın. Kasım dosyası virgülle ayrılmış bir CSV, aralık dosyası ise farklı sütun sırasına sahip bir TSV dosyasıdır. Dosya adlarını ekleme kutusunu boş bırakıp **Birleştir** düğmesine basın.
2. **Veri kontrolü → Tabloda gör** ile 7 olası hassas hücreyi inceleyin. Tekrar **Veri kontrolü** bölümüne girin ve **Tümünü seç** düğmesiyle maskeleri işaretleyin.
3. Üç temizleme seçeneğini de açıp **Uygula** düğmesine basın. Bir boş satır çıkar. İletişim alanları maskelenince ve şehir adının iki ucundaki boşluklar silinince iki A03 kaydı aynı hale gelir. Yalnızca ilki kalır. Sonuçta 8 veri satırı görürsünüz.
4. **Veri kontrolü → Raporu indir** ile uygulanan kuralları ve sonuç sayılarını ayrı bir CSV’ye kaydedin. Ardından büyüteçle `izmir` arayın. Arama ayarlarında **Şehir** sütununu ve **Yalnızca tam hücre eşleşmeleri** seçeneğini işaretleyin. **Sonuçları aktar** ile A01, A03 ve B02 kayıtlarını kaydedin.

## Dosya içeriğini seçin

| Dosya | SafeExport’ta nasıl açılır? |
| --- | --- |
| CSV, TSV, PSV | Virgül, noktalı virgül, sekme veya dikey çizgiyle ayrılan sütunlar gösterilir. |
| Metin ve günlük dosyaları | **Metin satırları** her satırı tırnaklarıyla birlikte tek hücreye alır. İlk satır da veriye dahildir. |
| Excel ve ODS | Birden çok çalışma sayfası varsa açacağınız sayfayı seçin. XLS, XLSX, XLSB, XLSM ve ODS dosyalarındaki hücre değerleri alınır. Makrolar çalıştırılmaz. Formüller yeniden hesaplanmaz. Kayıtlı sonuç yoksa formül metni görünebilir. |
| JSON ve JSON Lines | Kayıt grubunu seçin. Farklı kayıtlardaki alanlar sütunlara dönüşür. İç içe nesneler ve diziler tek hücrede kalır. JSONL ve NDJSON da desteklenir. |
| XML | Kök öğenin doğrudan altındaki her öğe bir kayda dönüşür. Öznitelikler @ ile gösterilir. DTD içeren belgeler işlenmez. |
| PDF, DOCX, PPTX, ODT ve ODP | Sayfa, paragraf veya slayt sırasıyla okunabilen metin alınır. Taranmış sayfalardaki yazılar için ayrıca metin tanıma gerekir. |
| ZIP ve GZIP | ZIP içinde listeyi veya şifresiz bir metin dosyasını seçin. GZIP için sıkıştırılmış veriyi açmayı onaylayın. Örneğin bir CSV.gz dosyasını doğrudan okuyabilirsiniz. Seçilen içerik geçici olarak açılır. |
| Görsel, ses ve video | Dosya imzası tanınırsa ve tarayıcınız biçimi destekliyorsa yerel önizleme açılır. |
| Diğer tüm dosyalar | **Dosya bilgileri** ile ad, uzantı, tür, bayt cinsinden boyut ve UTC olarak değiştirilme zamanı tabloya aktarılır. Boş bir dosya için de bu seçeneği kullanabilirsiniz. |

**Türkçe karakterler bozuksa** kaynak menüsünde **Karakter kodlaması** alanına bakın. UTF-8 ve başında kodlama işareti bulunan UTF-16 dosyaları otomatik algılanır. Eski Türkçe dosyalarda **Türkçe · Windows-1254** seçeneğini deneyin. Batı Avrupa, UTF-16 LE ve UTF-16 BE seçenekleri de vardır.

**Baytlar · HEX** ile boş olmayan bir dosyanın tüm baytlarını inceleyebilirsiniz. İlk sütunda başlangıç konumu, ikinci sütunda onaltılık biçimde en fazla 128 bayt bulunur. Tablodaki baytlar ve özgün dosya, maskelenmiş verilerinizi açığa çıkarabilir. Kaynak kartındaki indirme simgesi dosyanın ilk hâlini kaydeder. **Değişiklikleri ve maskeleri içeren çıktı için CSV indir’i kullanın.**

## Kendi dosyalarınızı birleştirin

**Dosya yükle** ile birden fazla dosya seçin veya dosyaları sayfaya sürükleyin. **Dosyaları birleştir** penceresi açıkken de listeye dosya bırakabilirsiniz. Her dosyanın ayırıcısını, sayfasını veya kayıt grubunu seçebilir, sıralamayı oklarla değiştirebilir ve dosyaları listeden çıkarabilirsiniz. Yeni tablo yalnızca listedeki dosyalardan oluşturulur.

**Dosya listesi** sekmesinde her dosya bir satır olur. Örneğin bir görseli, bir Excel dosyasını ve bir videoyu birlikte seçtiğinizde bu görünüm otomatik açılır. Dosyaların adları da kişisel bilgi içerebilir. Paylaşmadan önce tabloyu inceleyin.

Başlıklı tek bir dosyayı açtıysanız **Açık dosyayı ekle** ile onu yeniden seçmeden listeye alabilirsiniz. Bu seçenek tablo düzenlendiğinde veya maskelendiğinde gizlenir. Değişikliklerinizi birleştirmeye dahil etmek istiyorsanız önce düzenlenmiş CSV’yi kaydedin ve listeye bu yeni dosyayı ekleyin.

Her dosyanın ilk satırında aynı başlıklar bulunmalıdır. Karşılaştırmada baştaki ve sondaki boşluklar yok sayılır, Unicode yazımı NFC biçimine getirilir. Büyük ve küçük harfler farklı kabul edilir. Boş, yinelenmiş veya eksik başlıklar düzeltilmelidir. Çıktının tek başlık satırı ve sütun sırası ilk dosyadan gelir. Her dosyanın veri satırları sırayla eklenir. Bir dosyada hata çıkarsa önceki açık tablo korunur.

Kaynak adları kişisel bilgi içerebilir. **Dosya adlarını ayrı bir sütuna ekle** seçeneği başlangıçta kapalıdır. Açtığınızda bu sütun da temizleme ve tekrar karşılaştırmasına katılır. Sadece kaynak adı farklı olan iki satırın aynı sayılması için önce bu sütunu çıktıdan çıkarın.

## Hassas verileri inceleyin ve temizleyin

[Veri kontrolü ekranını örnek dosyalarla görüntüleyin.](inspection.png)

**Veri kontrolü** yanındaki sayı, geçerli çıktıda henüz maskelenmemiş olası eşleşmeleri gösterir. Tarama e-posta, Türkiye telefon numarası, TR ile başlayan IBAN ve sıfırla başlamayan 11 basamaklı numara kalıplarını arar. Hesap veya kimlik doğrulaması yapmaz. Eşleşmeler hatalı veya eksik olabilir.

- Başlıklar, çıkarılan veya tümüyle maskelenen sütunlar taranmaz. **Tabloda gör** eşleşen satırları filtreleyip hücreleri işaretler. Tür seçip **Uygula** düğmesine bastığınızda metin içinde tek bir eşleşme bile varsa hücrenin tamamı maskelenir. Kaynak dosya değişmez.
- **Kenar boşluklarını kırp** hücrelerin iki ucundaki boşluk, sekme ve satır sonlarını temizler. İç kısımdaki boşluklar korunur. **Boş satırları çıkar** seçili alanların tamamı maskelemeden önce boşsa veya yalnızca boşluk karakterleri içeriyorsa satırı çıkarır.
- **Tekrarları kaldır** seçili sütunları maskeleme ve kırpma sonrasında karşılaştırır. Birebir aynı satırlardan ilkini tutar. Kurallar filtreli görünümde de tüm tabloya uygulanır.
- **Raporu indir** geçerli kuralları ve sayıları içerir. Dosya adları, başlıklar, arama terimleri ve hücre değerleri rapora yazılmaz. Tarama sayıları tekrarları ayıklamadan önce hesaplanır. Aynı hücre birkaç kalıpla eşleşebilir. Toplamda her hücre bir kez sayılır. Raporun çıktı bölümü, son tabloda kalan eşleşmeleri gösterir.

## Yalnızca arama sonuçlarını kaydedin

Büyüteç veya **/** ile arama yapın. Arama ayarlarından tek bir sütun veya tam hücre eşleşmesi seçebilirsiniz. Karşılaştırma Türkçe büyük ve küçük harf kurallarını kullanır. Maskelenmiş hücrelerde yalnızca maskeli metin aranır.

**Sonuçları aktar** düğmesi tüm sayfalardaki eşleşmeleri ayrı bir dosyaya yazar. Telefonda bu düğme **Aktar** olarak görünebilir. Başlık açıksa bir kez eklenir. Dosya adı, ayırıcı ve BOM seçiminizi gözden geçirin. Filtre etkin olduğunda ana düğmede **Tümünü indir** yazar. Bu düğme, **CSV** görünümü ve kopyalama işlemi tüm çıktıyı kapsar.

## Telefonda kullanım

[Telefon görünümünde](mobile.png) tabloyu yatay kaydırabilir veya sol üstteki oka dokunabilirsiniz. Son sütuna ulaştığınızda ok sizi ilk sütuna döndürür. Tabloyu büyütmek için dosya adının sağındaki çapraz okları kullanın.

Dosya adının altında **Tablo** ve **CSV** arasında geçiş yapabilirsiniz. Alt çubuktaki **Ayarlar** düğmesi dosya adını, ayırıcıyı, UTF-8 BOM seçeneğini ve CSV önizlemeyi açar. Başlığından aşağı sürükleyerek paneli kapatabilirsiniz. Seçimleriniz korunur. **CSV indir** ve kopyala düğmeleri panel kapalıyken de kullanılabilir.

## Büyük dosyalar

SafeExport dosya boyutuna, satır, sütun veya hücre sayısına sabit bir üst sınır koymaz. Büyük tabloları **Dosya yükle** ile açın. Tarayıcı ayrılmış metinleri parçalar halinde okur. Büyük dosyalarda ilk parça hazır olduğunda en fazla dört satır ve üç sütun gösterilir. Algılanan hassas değerler ve uzun hücreler bu örnekte gizlenir. Tam tabloya geçmeden önce okuma ve doğrulama tamamlanır. Dosyayı çalışırken taşımayın veya değiştirmeyin. İşlemi **İptal** ile durdurursanız ya da dosyada hata olursa önceki tablo korunur.

- Geniş tablolarda sütun aralığına dokunarak istediğiniz sütuna gidin. **CSV** görünümünde bölüm numarasına dokunarak bölümler arasında geçiş yapın.
- **Bölümü seç** yalnızca ekrandaki bölümü seçer. **CSV indir** ve kopyala düğmeleri tüm çıktıyı kapsar.
- Tarayıcınız destekliyorsa **Diske kaydet…** ile büyük çıktıyı doğrudan dosyaya yazabilirsiniz. Telefonda bu seçenek **Ayarlar** panelindedir. Kaynağı korumak için yeni bir dosya adı seçin.
- Yazma izni veya depolama kotası nedeniyle kayıt başarısız olursa hata penceresinden **CSV indir** seçeneğini kullanabilirsiniz. Açık tablo ve yaptığınız düzenlemeler korunur.
- Excel, PDF ve tek parça JSON için dosyanın tamamına yetecek bellek gerekebilir. Arşivleri açarken ve kodlama dönüştürürken ek boş alan gerekir. Çok büyük veri kümelerinde CSV, TSV veya JSONL kullanabilirsiniz.
- En uzun kayıt, dosya dizini ve düzenlemeler için yeterli bellek gerekir. Tekrarları ayıklamak ek tarama gerektirebilir. Pano ve normal indirme işlemlerinin kapasitesi tarayıcıya, belleğe ve boş alana bağlıdır.

## Dikkat edilecekler

- Her satır aynı sayıda sütun içermelidir. Tırnak içindeki satır sonları desteklenir.
- Düzenlemeler yalnızca bu oturumda tutulur. Sayfayı kapatmadan önce dosyayı kaydedin. Panoya veya diske kaydettiğiniz verileri işletim sisteminiz ve diğer uygulamalar yönetir.
- Korumalı metinler bazı uygulamalarda başında görünür bir kesme işaretiyle açılabilir. Formül önlemleri tüm riskleri gidermez. Güvenmediğiniz verileri metin olarak içe aktarın. Excel tarihleri, kimlik numaralarını ve baştaki sıfırları otomatik dönüştürebilir.
- İşletim sisteminizde hareketi azaltma seçeneğini açtığınızda arayüz animasyonları devre dışı kalır.
