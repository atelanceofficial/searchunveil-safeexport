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

1. **Dosya yükle** ile UTF-8 kodlu CSV, TSV veya TXT dosyası seçin. Dosyayı sayfaya bırakabilir veya **Veri yapıştır** ile bir tablodan kopyaladığınız hücreleri ekleyebilirsiniz.
2. Tabloda her değerin doğru sütunda olduğunu kontrol edin. Ayırıcı yanlış algılandıysa **Veri yapıştır** penceresindeki kaynak ayırıcıyı elle seçin. Dışa aktarma ayarlarındaki ayırıcı yalnızca çıktıyı değiştirir.
3. Düzenlenecek hücreye dokunun. Son 30 düzenlemeyi geri alabilirsiniz. Büyüteçle arama yapabilir, satır sayacından başka bir sayfaya geçebilir ve geniş görünümde 50 satırı birlikte inceleyebilirsiniz.
4. **Sütunları yönet** simgesinden başlık seçimini kontrol edin. Başlıksız dosyalarda ilk satırı başlık olarak gösterme seçeneğini kapatın. Paylaşmak istemediğiniz sütunları kaldırın veya maskeleyin. Maske, dolu veri hücrelerini `[GİZLİ]` ile değiştirir. **Başlıkları maskelemez.** İsterseniz seçim ve maskeleme sonrasında aynı olan satırların yalnızca ilkini tutabilirsiniz.
5. **Formül koruması aktif** bölümünden etkilenen hücreleri inceleyin. Rapordaki kalem simgesi özgün değeri düzenlemenizi sağlar. Çıktıda korunan metinlerin başına kesme işareti eklenir. **Korunan satırları göster** seçeneği tabloyu filtreler.
6. **CSV önizleme** ile son içeriği kontrol edin. Arama, sayfalama ve korunan satır filtresi yalnızca ekrandaki görünümü değiştirir. **CSV indir** veya kopyala düğmesi seçili sütunlardaki tüm çıktı satırlarını içerir.

## Telefonda kullanım

[Telefon görünümünde](mobile.png) tabloyu yatay kaydırabilir veya sol üstteki oka dokunabilirsiniz. Son sütuna ulaştığınızda ok sizi ilk sütuna döndürür. Tabloyu büyütmek için dosya adının sağındaki çapraz okları kullanın.

Alt çubuktaki **Ayarlar** düğmesi dosya adını, ayırıcıyı, UTF-8 BOM seçeneğini ve CSV önizlemeyi açar. Başlığından aşağı sürükleyerek paneli kapatabilirsiniz. Seçimleriniz korunur. **CSV indir** ve kopyala düğmeleri panel kapalıyken de kullanılabilir.

## Sınırlar

- Girdi en fazla 5 MiB, 50.001 satır (başlık dahil), 256 sütun ve toplam 250.000 hücre olabilir. Satır genişlikleri aynı olmalıdır. Tırnak içindeki satır sonları desteklenir.
- Dosya içeriği bellekte işlenir. Kaynak dosya değiştirilmez. Sayfayı kapatmadan önce indirin. Panoya veya diske kaydettiğiniz verileri işletim sisteminiz ve diğer uygulamalar yönetir.
- Korumalı metinler bazı uygulamalarda başında görünür bir kesme işaretiyle açılabilir. Formül önlemleri tüm riskleri gidermez. Güvenmediğiniz verileri metin olarak içe aktarın. Excel tarihleri, kimlik numaralarını ve baştaki sıfırları otomatik dönüştürebilir.
- Kalkanın yanındaki düğme hareketi duraklatır. İşletim sisteminin azaltılmış hareket tercihi desteklenir.
