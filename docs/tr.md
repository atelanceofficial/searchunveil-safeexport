<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="logo/nihandar-light.svg">
    <img src="logo/nihandar.svg" alt="Nihandar" width="320">
  </picture>
</h1>

**Tablonuzun paylaşılacak kopyasını hazırlar. Aslı sizde kalır.**

[English](../README.md) · Eski adı SafeExport · By Atelance

Biri sizden müşteri listesini istedi ama içindeki telefonları görmesini istemiyorsunuz. Dosyayı Nihandar’da açın. Telefonları, e-postaları, kimlik numaralarını ve öbür kişisel verileri işaretler, bir dokunuşla gizler ve size yeni, temiz bir dosya verir.

Nihandar tek bir web sayfasıdır. Tarayıcınızda çalışır, internet istemez, verinizi hiçbir yere göndermez.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="nihandar-light.webp">
  <img src="nihandar-dark.webp" alt="Nihandar’da açık bir trafik raporu. Kişisel veri içeren iki hücre işaretli, tablonun yanındaki resim bunların yerini gösteriyor.">
</picture>

## Üç adımda

1. **Açın.** Dosyanızı sayfaya bırakın ya da hücreleri kopyalayıp yapıştırın. Excel, CSV, JSON, XML ve Word belgeleri tablo olarak açılır, PDF satır satır okunur.
2. **Hazırlayın.** Turuncu işaretler, bulunan ve henüz açık duran kişisel verilerdir. **Tümünü maskele** hepsini gizler. İsterseniz satırları ve sütunları seçin, tekrarları çıkarın.
3. **İndirin.** **İndir**’e basın. Excel, CSV ve JSON dosyaları kendi biçiminde, PDF ve Word belgeleri Excel, XML dosyaları CSV olarak hazırlanır. Başka bir biçim de seçebilirsiniz. Dosyanızın aslına dokunulmaz.

## Ne istediğinizi yazın

Üstteki **Ne yapılsın?** alanı Türkçe anlar. Ne olacağını uygulamadan önce gösterir.

| Yazın | Olur |
| --- | --- |
| `paylaşıma hazırla` | Kişisel verileri maskeler, boş satırları çıkarır, hücrelerin başındaki ve sonundaki boşlukları siler |
| `e-postaları maskele` | Yalnızca e-postaları gizler |
| `tutarı 5000’den büyük olanlar` | Öbür satırları çıkarır |
| `şehre göre toplam tutar` | Özet tabloyu gösterir |
| `tarihe göre sırala` | Satırları tarihe göre dizer |

Geri almak için **Ctrl+Z**, Mac’te **⌘Z**. Dosyanın ilk açıldığı hâline her zaman dönebilirsiniz.

## Kullanın

Uygulamanın tamamı tek bir dosyadır: `Nihandar.html`. Tarayıcınızda açın, istediğiniz yere kopyalayın, internetsiz kullanın.

Bu dosyayı hazırlamak için bir kez [Node.js](https://nodejs.org) 22 ya da üstü gerekir:

```sh
npm ci
npm run build
```

Dosya `dist` klasöründe oluşur.

## Bilmeniz iyi olur

- Hiçbir program her şeyi bulamaz. Nihandar da bir şeyi kaçırabilir ya da fazlasını işaretleyebilir. Paylaşmadan önce tabloya göz atın.
- En zor bulunan, cümle içinde geçen adlardır. Nihandar hangi sütunları bir de sizin okumanız gerektiğini söyler.
- Fotoğrafların ve taranmış sayfaların içindeki yazıyı okumaz.
- CSV dosyalarında, hesap tablosunun formül sanabileceği metinlerin başına kesme işareti koyar. Bu, riski azaltır ama tümüyle gidermez.
- Excel dosyasındaki gizli satır ve sütunları da açar. Kaç tane olduğunu söyler ve hepsini tek adımda çıkarabilir.
- Bağımsız bir kuruluşça denetlenmedi.

Kısa anlatım uygulamanın içindeki **Kılavuz**’dadır.

## Adı

*Nihan* “gizli”, *-dar* “koruyan” demektir. Nihandar, gizli olanı koruyandır. Logo da bunu söyler: İ’nin noktası harfin üstünde değil, D’nin içindedir. Uygulamada açık kişisel veri varsa nokta yerine çıkar ve yanar.

## Lisans

[Apache 2.0](../LICENSE). Lisans kodu kapsar; Nihandar, SearchUnveil ve Atelance adlarını ve logolarını kapsamaz.
