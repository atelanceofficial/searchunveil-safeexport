# Atelance SafeExport

SafeExport, CSV dosyalarını tarayıcınızda düzenlemenize ve paylaşmadan önce kontrol etmenize yardımcı olur. Örnek rapordaki satırlar kurgusaldır.

## Başlarken

Elinizde `SafeExport.html` varsa dosyayı güncel bir tarayıcıda açın. İnternet bağlantısı gerekmez. Kaynak koddan oluşturmak için Node.js 22 veya üzerini kurun ve proje klasöründe şu komutları çalıştırın.

```sh
npm ci
npm run offline
```

Çıktı `dist/SafeExport.html` dosyasıdır. Yerel dosya açmayı kısıtlayan bir tarayıcı kullanıyorsanız `npm start` komutunu çalıştırıp [yerel uygulamayı](http://127.0.0.1:3000) açın.

## İlk dışa aktarım

1. **Dosya yükle** ile UTF-8 kodlu CSV, TSV veya TXT dosyası seçin. Dosyayı sayfaya bırakabilir veya **Veri yapıştır** ile kopyaladığınız hücreleri ekleyebilirsiniz. Bir metin alanının dışındayken **Ctrl+V** ya da **⌘V** ile de yapıştırabilirsiniz. **Tabloyu aç** düğmesine bastığınızda yeni veri önceki tablonun yerini alır.
2. Tabloda her değerin doğru sütunda olduğunu kontrol edin. Ayırıcı yanlış algılandıysa **Veri yapıştır** penceresindeki kaynak ayırıcıyı elle seçin. Dışa aktarma ayarlarındaki ayırıcı yalnızca çıktıyı değiştirir.
3. **Tablo** görünümünde düzenlenecek hücreye dokunun. Son 30 düzenlemeyi geri alabilirsiniz. Büyüteçle veya **/** tuşuyla arama yapın. Sayfa aralığına dokunarak istediğiniz sayfaya geçebilirsiniz.
4. **Sütunları yönet** simgesinden başlık seçimini kontrol edin. Başlıksız dosyalarda ilk satırı başlık olarak gösterme seçeneğini kapatın. Paylaşmak istemediğiniz sütunları kaldırın veya maskeleyin. Maske, dolu veri hücrelerini `[GİZLİ]` ile değiştirir. **Başlıkları maskelemez.** İsterseniz seçim ve maskeleme sonrasında aynı olan satırların yalnızca ilkini tutabilirsiniz.
5. **Formül koruması** bölümünden etkilenen hücreleri inceleyin. Masaüstündeki turuncu işaretler, çıktının hangi bölümlerinde korunan hücre bulunduğunu gösterir. Rapordaki kalem simgesi hücreyi düzenlemenizi sağlar. Çıktıda korunan metinlerin başına kesme işareti eklenir. **Korunan satırları göster** seçeneği tabloyu filtreler.
6. Virgül, noktalı virgül veya sekme seçin. **CSV** görünümü seçiminizle birlikte güncellenir. Uzun satırları ekrana sığdıran düğme dosyaya satır sonu eklemez. Arama, sayfalama ve korunan satır filtresi yalnızca tablo görünümünü değiştirir. **CSV indir** ve kopyala düğmeleri seçili sütunlardaki tüm çıktı satırlarını içerir.

## Telefonda kullanım

[Telefon görünümünde](mobile.png) tabloyu yatay kaydırabilir veya sol üstteki oka dokunabilirsiniz. Son sütuna ulaştığınızda ok sizi ilk sütuna döndürür. Tabloyu büyütmek için dosya adının sağındaki çapraz okları kullanın.

Dosya adının altında **Tablo** ve **CSV** arasında geçiş yapabilirsiniz. Alt çubuktaki **Ayarlar** düğmesi dosya adını, ayırıcıyı, UTF-8 BOM seçeneğini ve CSV önizlemeyi açar. Başlığından aşağı sürükleyerek paneli kapatabilirsiniz. Seçimleriniz korunur. **CSV indir** ve kopyala düğmeleri panel kapalıyken de kullanılabilir.

## Büyük dosyalar

SafeExport dosya boyutuna, satır, sütun veya hücre sayısına sabit bir üst sınır koymaz. Büyük tabloları **Dosya yükle** ile açın. Tarayıcı dosyayı parçalar halinde okur. Dosyayı çalışırken taşımayın veya değiştirmeyin. İşlemi **İptal** ile durdurursanız ya da dosyada hata olursa önceki tablo korunur.

- Geniş tablolarda sütun aralığına dokunarak istediğiniz sütuna gidin. **CSV** görünümünde bölüm numarasına dokunarak bölümler arasında geçiş yapın.
- **Bölümü seç** yalnızca ekrandaki bölümü seçer. **CSV indir** ve kopyala düğmeleri tüm çıktıyı kapsar.
- Tarayıcınız destekliyorsa **Diske kaydet…** ile büyük çıktıyı doğrudan dosyaya yazabilirsiniz. Telefonda bu seçenek **Ayarlar** panelindedir. Kaynağı korumak için yeni bir dosya adı seçin.
- Yazma izni veya depolama kotası nedeniyle kayıt başarısız olursa hata penceresinden **CSV indir** seçeneğini kullanabilirsiniz. Açık tablo ve yaptığınız düzenlemeler korunur.
- En uzun kayıt, dosya dizini ve düzenlemeler için yeterli bellek gerekir. Tekrarları ayıklamak ek tarama gerektirebilir. Pano ve normal indirme işlemlerinin kapasitesi tarayıcıya, belleğe ve boş alana bağlıdır.

## Dikkat edilecekler

- Her satır aynı sayıda sütun içermelidir. Tırnak içindeki satır sonları desteklenir.
- Düzenlemeler yalnızca bu oturumda tutulur. Sayfayı kapatmadan önce dosyayı kaydedin. Panoya veya diske kaydettiğiniz verileri işletim sisteminiz ve diğer uygulamalar yönetir.
- Korumalı metinler bazı uygulamalarda başında görünür bir kesme işaretiyle açılabilir. Formül önlemleri tüm riskleri gidermez. Güvenmediğiniz verileri metin olarak içe aktarın. Excel tarihleri, kimlik numaralarını ve baştaki sıfırları otomatik dönüştürebilir.
- İşletim sisteminizde hareketi azaltma seçeneğini açtığınızda arayüz animasyonları devre dışı kalır.
