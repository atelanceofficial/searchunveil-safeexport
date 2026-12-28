// The words people use, grouped by what they mean. `sil~` is a verb stem and `satir-` a noun stem that take
// endings; a bare word must match exactly. Everything is written in plain a-z, like the typed text.
import { INSTRUMENTAL, NOMINATIVE, ORDER, looseEnding, nounEnding, isVowel, stemsOf, verbEnding } from './turkish.js';

const PHRASES = {
  // Hiding values
  mask:
    'maskele~, maske uygula~, maske koy~, maske tak~, sansurle~, sansur uygula~, sansur koy~, karart~, ' +
    'yildizla~, yildizli olsun, yildizli yap~, yildizli, yildiz koy~, maskeli olsun, maskeli yap~, maskeli',
  anonymize:
    'anonimlestir~, anonim yap~, anonim hale getir~, anonim olsun, anonim, taninmaz yap~, taninmaz hale getir~, ' +
    'taninmaz, taninmasin, belli olmasin, kim oldugu belli olmasin, kimin kim oldugu belli olmasin, ' +
    'kim olduklari belli olmasin',
  maskNoun: 'maske-, sansur-',
  unmasked: 'maskesiz, maskesiz olsun, sansursuz',
  full: 'tam, tamamen, tam olarak, tumuyle, butunuyle, komple, tam gizle~, tam gizli',
  partial: 'kismen, kismi, kismi olarak, kismen goster~, yarim, yarisi-, bir kismi-, bir bolumu-, hane-, kismen gizle~',
  // "Baş harfleri kalsın" leaves the first letters, "baş harfleri büyük olsun" changes their case.
  initials: 'bas harf-, ilk harf-',
  edges:
    'basi gorunsun, sonu gorunsun, basi kalsin, sonu kalsin, bas tarafi gorunsun, son tarafi gorunsun, ' +
    'bas tarafi kalsin, son tarafi kalsin, bas kismi gorunsun, son kismi gorunsun, ortasi- gizle~, ' +
    'ortasi- kapat~, ortasi- yildizla~, ortasi- maskele~, ortasi gorunmesin, ortasi yildiz',
  alias:
    'takma ad-, takma isim-, takma adla, rumuz-, kod ad-, kod adi-, kodla~, kod ver~, takma ad ver~, takma, ' +
    'takma ada cevir~',
  newAliases:
    'takma ad- yenile~, takma ad- degistir~, yeni takma ad-, kodlari yenile~, takma ad- yeniden uret~, ' +
    'anahtar- yenile~',
  allow:
    'acik birak~, acik kal~, acik dursun, acik olsun, acikta birak~, acikta kal~, dokunma, dokunmayin, ' +
    'dokunulmasin, serbest birak~, izin ver~, oldugu gibi, oldugu gibi birak~, oldugu gibi kal~, aynen birak~, ' +
    'aynen kal~, gorunur birak~, gorunur kal~, sorun degil, sakincasi yok',
  sensitive:
    'hassas, kisisel, riskli-, mahrem, hassas veri-, kisisel veri-, hassas bilgi-, kisisel bilgi-, ozel bilgi-, ' +
    'gizli bilgi-, gizli veri-, tehlikeli veri-, tehlikeli bilgi-, hassas hucre-, riskli hucre-, riskli veri-, acik kalan-, acik veri-, ' +
    'acik hucre-, acik risk-, kvkk, hassas olan-, hassas sey-, maskesiz veri-, maskesiz hucre-, maskelenmemis veri-, ' +
    'maskelenmemis hucre-, maskelenmemis bilgi-, maskelenmeyen veri-, maskelenmeyen hucre-',

  // Leaving out, bringing back
  hide: 'gizle~, sakla~, kapat~, ustunu ort~, ustunu kapat~, gorunmez yap~, gizli yap~, gizli olsun',
  remove:
    'sil~, kaldir~, cikar~, cikart~, at~, ucur~, yok et~, ele~, ayikla~, disla~, disarida birak~, haric tut~, ' +
    'delete, remove',
  unwanted:
    'olmasin, olmasinlar, istemiyorum, istemiyoruz, istemem, gerek yok, lazim degil, gereksiz, gitsin, ' +
    'gitsinler, kalmasin, kalmasinlar, gozukmesin, gozukmesinler, gorunmesin, gorunmesinler, okunmasin, okunmasinlar, ' +
    'bulunmasin, yer almasin, gelmesin, ' +
    'gerekmiyor, gerekmez, gerekli degil, ihtiyacim yok, ihtiyacimiz yok, ihtiyac yok, luzum yok',
  clean: 'temizle~, arindir~, temizlik-',
  show:
    'goster~, getir~, listele~, gozuksun, gozuksunler, gorunsun, gorunsunler, gorunur yap~, gorunur olsun, ' +
    'goruntule~, gorelim, ' +
    'gorebilir, gormek, gelsin, cikar mi',
  open: 'ac~, acik, gorunur',
  add: 'ekle~, dahil et~, dahil olsun, dahil',
  restore: 'geri getir~, geri ekle~, geri yukle~, geri koy~, geri gelsin, geri ver~, geri al~, geri cagir~',
  stay: 'kalsin, kalsinlar, birak~, tut~, koru~, dursun, kalan-, kal~',
  only: 'sadece, yalniz, yalnizca, salt, bir tek, sirf, only',
  except: 'haric, harici, haricinde-, haricinde kal~, disinda-, disinda kal~, disi-, baska, baskasi-, baskalari-, istisna',
  ignore: 'bakma, bakmadan, dikkate alma, dikkate almadan, onemseme, gormezden gel~',
  others: 'diger-, digeri-, digerleri-, gerisi-, geri kalan-, geriye kalan-, kalanlar-, oburleri-, otekiler-',
  all: 'hepsi-, tumu-, tum, butun, butunu-, her sey-, hersey-, tamami-',
  none: 'hicbir, hicbiri-, hicbir sey-, hicbirsey-, hicbir veri-, hicbir bilgi-',
  hidden: 'gizli, gizlenen-, gizlenmis-, sakli, kapali',

  // Places in the table
  column: 'sutun-, kolon-',
  row: 'satir-, kayit-',
  cell: 'hucre-',
  order: 'sira-, sirasi-',
  table: 'tablo-, tablom-, dosya-, dosyam-, liste-',
  toStart:
    'basa, en basa, basina, en basina, one, en one, ilk siraya, ilk siraya koy~, en sola, ilk sutun, ' +
    'birinci siraya, ilk sirada, basta, en basta, en onde, onde',
  toEnd:
    'sona, en sona, sonuna, en sonuna, en saga, son siraya, son sutun, en arkaya, arkaya, sonda, en sonda, son sirada',
  after:
    'yanina, hemen yanina, sagina, hemen sagina, arkasina, ardina, hemen ardina, pesine, sonrasina, yaninda, ' +
    'saginda, arkasinda',
  before: 'onune, hemen onune, soluna, hemen soluna, oncesine, onunde, solunda',
  stepLeft: 'sola, bir sola',
  stepRight: 'saga, bir saga',
  beside: 'yan yana',
  swap: 'yer degistir~, yerlerini degistir~, yerini degistir~, yerlerini degis~, yer degis~, takas et~',
  move: 'tasi~, kaydir~, cek~, gotur~, gonder~, yerlestir~, al~, koy~, gec~',

  // Names and texts
  rename: 'yeniden adlandir~, adlandir~, yeniden isimlendir~, isimlendir~',
  title: 'adi-, ismi-, basligi-, etiketi-, adini degistir~, ismini degistir~, basligini degistir~',
  as: 'olarak, diye, seklinde',
  instead: 'yerine, yerlerine',
  change: 'degistir~, cevir~, cevr~, donustur~, degissin, degisin',
  make: 'yap~, olsun, olsunlar, yaz~, koy~, et~, ed~, kullan~',
  swapText: 'bul ve degistir~, bul degistir~',
  text:
    'kelime-, kelimesi-, sozcuk-, sozcugu-, ifade-, ifadesi-, yazi-, yazisi-, metin-, metni-, ibare-, ibaresi-, ' +
    'karakter-, karakteri-, isaret-, isareti-, harfi-, kismini, kisimlarini',

  // Order of rows
  sort: 'sirala~, diz~, siraya koy~, siraya sok~, siraya diz~, sirali olsun, sirali, sort',
  descending:
    'buyukten kucuge, coktan aza, yuksekten dusuge, azalan, azalarak, azalan sira-, azalan sirayla, inen, ' +
    'buyukten, coktan, yuksekten, pahalidan ucuza, desc, descending',
  ascending:
    'kucukten buyuge, azdan coga, dusukten yuksege, artan, artarak, artan sira-, artan sirayla, kucukten, azdan, ' +
    'dusukten, ucuzdan pahaliya, asc, ascending',
  aToZ: 'a-z, a- z-, alfabetik, alfabetik olarak, alfabetik sira-, alfabetik sirayla, alfabeye gore, alfabe-',
  zToA: 'z-a, z- a-, ters alfabetik, tersten alfabetik',
  newFirst: 'yeniden eskiye, yeniye gore, sondan basa, yeni olan ustte, yeniler ustte, en yeniler ustte',
  oldFirst: 'eskiden yeniye, eskiye gore, bastan sona, eski olan ustte, eskiler ustte, en eskiler ustte',
  reverse: 'ters cevir~, tersine cevir~, tersten, tersine, ters, ters sirala~, ters sira-, tersten sirala~',
  atTop:
    'ustte, en ustte, uste, en uste, basta, en basta, once, onde, ilk sirada, yukarida, en yukarida, tepede, ' +
    'ustten, basa, en basa, one',
  atBottom: 'altta, en altta, alta, en alta, sonda, en sonda, asagida, en asagida, sona, en sona',

  // Superlatives
  most: 'en cok, en fazla',
  fewest: 'en az',
  highest: 'en yuksek-, en buyuk-, maksimum-, maks, max, en ust, en iyi-, rekor, en uzun-, en pahali-',
  lowest: 'en dusuk-, en kucuk-, minimum-, min, en alt, en kotu-, en kisa-, en ucuz-',
  newest: 'en yeni-, en son, en guncel-, en gec, en sonuncu',
  oldest: 'en eski-, en erken-, en ilk, en yakin-',

  // Conditions
  greater:
    'buyuk-, pahali-, fazla-, cok, yuksek-, ustu-, uzeri-, as~, daha buyuk-, daha fazla-, daha yuksek-, daha cok, ' +
    'buyuktur, yukari-, yukarisi-, >',
  less: 'kucuk-, ucuz-, az, dusuk-, alti-, daha az, daha kucuk-, daha dusuk-, kucuktur, asagi-, asagisi-, <',
  orMore:
    'buyuk esit, buyuk veya esit, buyuk ya da esit, ve uzeri-, ve ustu-, veya uzeri-, ya da uzeri-, ' +
    'veya ustu-, ve fazlasi-, veya daha fazla-, ve daha fazla-, ' +
    'ya da daha fazla-, ve yukarisi-, ve sonrasi-, veya sonrasi-, >=, ≥',
  orLess:
    'kucuk esit, kucuk veya esit, kucuk ya da esit, ve alti-, veya alti-, ya da alti-, ve daha az, ' +
    'veya daha az, ve oncesi-, veya oncesi-, ve asagisi-, <=, =<, ≤',
  atLeast: 'en az, minimum, min, asgari',
  atMost: 'en fazla, en cok, maksimum, maks, max, azami',
  until: 'kadar, dek, degin',
  since: 'itibaren, beri, bu yana',
  between: 'arasi-, araliginda-, araligi-',
  earlier: 'once, oncesi-, onceki-, evvel',
  later: 'sonra, sonrasi-, sonraki-',
  equal: 'esit, esittir, =, ==',
  differs: '!=, <>, ≠, degil, degilse, esit degil',
  blank:
    'bos, bos olan-, eksik-, girilmemis-, doldurulmamis-, yazilmamis-, belirtilmemis-, bos birakilan-, ' +
    'bos gecilen-, bilinmeyen-',
  filled: 'dolu-, dolu olan-, girilmis-, doldurulmus-, belirtilmis-, bos olmayan-, bos degil',
  absent: 'yok, yoktur',
  present: 'var, vardir',
  be: 'ol~, sahip ol~, sahip, ise, iken',
  contains: 'icer~, gec~, barindir~, bulun~, yazan-, yer alan-',
  starts: 'basla~',
  ends: 'bit~, sonlan~',
  inside: 'icinde-, icerisinde-, iclerinde',
  filterNoun: 'filtre-, suzgec-, kosul-, suzme-',
  filter: 'filtrele~, suz~',

  // Questions
  howMany: 'kac, kac tane, kac adet, ne kadar, kactir',
  total: 'toplam-, genel toplam-, ara toplam-, topla~, toplam olarak, sum',
  average: 'ortalama-, ort, averaj-, avg',
  median: 'medyan-, ortanca-, median',
  tally: 'say~, sayisi-, adedi-, adet-, sayilari-',
  distinct: 'farkli, cesit-, degisik, benzersiz, tekil, ayri ayri, essiz, unique',
  frequent:
    'en sik, en sik gecen-, en cok gecen-, en cok tekrar eden-, en cok tekrarlanan-, en cok tekrar-, ' +
    'en cok kullanilan-, en yaygin-, en populer-, en cok bulunan-, en cok rastlanan-, en cok gorulen-',
  spread: 'dagilim-, dagilimi-, dokum-, dokumu-, kirilim-, kirilimi-, grupla~, gruplandir~, ozetle~, ozet-',
  per: 'gore, bazinda, basina, bazli, kiriliminda, duzeyinde, basi',
  each: 'her, herbir, her bir',
  which: 'hangi-, hangisi-, hangileri-, kim, kimler, nerede, nereden',
  query: 'nedir, ne, ne zaman, neymis, hesapla~, bul~, soyle~, ogren~, mi',
  daily: 'gunluk, hangi gun-, gun bazinda, gunlere gore, gune gore, gun gun',
  monthly: 'aylik, hangi ay-, ay bazinda, aylara gore, aya gore, ay ay',
  yearly: 'yillik, hangi yil-, yil bazinda, yillara gore, yila gore, senelik, yil yil',

  // Cleaning
  repeats:
    'tekrar-, tekrari-, tekrarlanan-, tekrarlayan-, tekrar eden-, tekrarli-, tekrarlama-, tekrar satir-, ' +
    'tekrar kayit-, mukerrer-, mukerrer kayit-, mukerrer satir-, yinelenen-, yinelenen satir-, yinelenen kayit-, ' +
    'yineleme-, kopya-, kopya satir-, kopya kayit-, cift kayit-, cift satir-, cift olan-, ayni satir-, ' +
    'ayni kayit-, ayni olan-, ayni olan satir-, ayni, dublike-, duplike-, duplicate-, dublicate-',
  unique:
    'benzersiz, tekil, essiz, teke indir~, teke dusur~, tekillestir~, bir tane kal~, tek tane kal~, tek kal~, ' +
    'birer tane kal~, bir satir kal~, tek satir kal~, birer satir kal~, bir kez gec~, birer tane, ' +
    'bir tane birak~, bir kez, bir kere, birer kez, birer kere, bir kez kal~, bir kere kal~, bir kere gec~, ' +
    'unique',
  spaces:
    'bosluk-, fazla bosluk-, gereksiz bosluk-, bastaki ve sondaki bosluk-, bas ve sondaki bosluk-, ' +
    'bas ve son bosluk-, basindaki ve sonundaki bosluk-, kenar bosluk-, kirp~, trim',
  innerSpaces:
    'cift bosluk-, ardisik bosluk-, aradaki bosluk-, aradaki fazla bosluk-, coklu bosluk-, birden fazla bosluk-, ' +
    'ic bosluk-, kelime arasi bosluk-',
  blankRows:
    'bos satir-, bos kayit-, bos olan satir-, bos olan kayit-, tamamen bos satir-, tamamen bos olan satir-, ' +
    'tumu bos satir-',
  blankColumns: 'bos sutun-, bos kolon-, bos olan sutun-, tamamen bos sutun-, tamamen bos olan sutun-',
  ready:
    'paylasima hazirla~, paylasmaya hazirla~, paylasima hazir, paylasima uygun, paylasima uygun hale getir~, ' +
    'paylasilabilir, paylasilabilir yap~, paylasilabilir hale getir~, paylasim icin hazirla~, paylasima ac~, ' +
    'gondermeye hazirla~, gonderilebilir yap~, guvenli hale getir~, guvenli yap~, guvene al~, temiz hale getir~, ' +
    'hazirla~, paylas~, hazir et~, uygun hale getir~, uyumlu hale getir~, uygun yap~, uyumlu yap~, ' +
    'kvkk icin hazirla~, kvkk- uygun, kvkk- uygun hale getir~, kvkk- uygun yap~, kvkk- uyumlu, kvkk- uyumlu yap~, ' +
    'kvkk- uyumlu hale getir~',

  // Shape of values
  upper: 'buyuk harf-, buyuk harfe cevir~, buyuk harf yap~, buyuk yaz~, uppercase',
  lower: 'kucuk harf-, kucuk harfe cevir~, kucuk harf yap~, kucuk yaz~, lowercase',
  titleCase:
    'bas harfleri buyuk, bas harfler buyuk, bas harfi buyuk, ilk harfleri buyuk, ' +
    'ilk harfler buyuk, ilk harfi buyuk, bas harf- buyut~, ilk harf- buyut~, bas harf- buyuk yap~, ' +
    'bas harf- buyuk yaz~, ilk harf- buyuk yap~, ilk harf- buyuk yaz~, kelime bas-',
  enlarge: 'buyut~, buyult~',
  // Sums on the cells themselves are not something this program does.
  compute:
    'artir~, azalt~, carp~, bol~, yuvarla~, zam yap~, zam uygula~, zam ekle~, indirim yap~, indirim uygula~, ' +
    'guncelle~',
  shrink: 'kucult~',
  digits: 'rakam-, sadece rakam-, yalniz rakam-, yalnizca rakam-, rakam disinda-, rakam disi-',
  numbers: 'sayi-, sayilar-, sayisal deger-, sayisal sutun-, sayi sutun-',
  thousands:
    'binlik ayirici-, binlik ayrac-, binlik nokta-, binlik noktalari, binlik ayrim-, binlik isaret-, binlikler-, ' +
    'binlik, sayilardaki nokta-, sayidaki nokta-',
  decimalPoint: 'ondalik nokta-, ondaliklari nokta-, ondaligi nokta, ondalik ayiricisi nokta, nokta ondalik',
  decimalComma: 'ondalik virgul-, ondaliklari virgul-, ondaligi virgul, ondalik ayiricisi virgul',
  plainWay: 'duz, sade, ham, ayiricisiz, noktasiz, ingilizce, duz sayi-, sade sayi-',
  turkishWay: 'turkce, turkiye, turk',
  yearFirst: 'iso, yil ay gun, yyyy aa gg, yyyy mm dd, yil basta, uluslararasi, uluslararasi tarih-',
  dayFirst: 'gun ay yil, gg aa yyyy, dd mm yyyy, gun basta, noktali',
  format: 'bicim-, bicimi-, format-, formati-, gibi, bicimli, formatli',
  dates: 'tarih-',
  header: 'baslik-, baslik satiri-, sutun baslik-, sutun adi-, sutun ad-, sutun ismi-, sutun isim-, tablo baslik-',

  // Things to do with the whole table
  export:
    'indir~, disa aktar~, disari aktar~, cikti al~, cikti ver~, cikti-, aktar~, kopyasini al~, kopya al~, ' +
    'kopyasini cikar~, kopya cikar~, kopyasini indir~, kopyasini ver~, suretini al~, suretini cikar~, ' +
    'suret al~, suret cikar~, export, download',
  print: 'yazdir~, yazici-, yaziciya gonder~, kagida dok~, print',
  save: 'kaydet~, kayded~, sakla~',
  give: 'ver~, al~, istiyorum, cevir~, donustur~, olarak, olustur~, uret~, lazim',
  semicolon: 'noktali virgul-, ;',
  comma: 'virgul-',
  tab: 'sekme-, tab-',
  password: 'parola-, sifre-, parolali, sifreli',
  lock: 'kilitle~, sifrele~, kilit-, kilitli',
  theme: 'tema-, gorunum-, mod-, renk-',
  dark: 'koyu, karanlik, gece, siyah, dark',
  light: 'acik, aydinlik, gunduz, beyaz, light',
  undo:
    'geri al~, undo, vazgec~, vazgectim, iptal et~, son islemi geri al~, son adimi geri al~, ' +
    'son degisikligi geri al~, bir adim geri, geri, yaptigimi geri al~, bunu geri al~',
  redo:
    'yinele~, ileri al~, redo, tekrar yap~, tekrar uygula~, geri almayi geri al~, bir adim ileri, ileri, ' +
    'ileri sar~',
  cancel: 'iptal et~, iptal, kapat~, durdur~, sifirla~, birak~',
  goTo: 'git~, gid~, atla~, gotur~',
  search: 'ara~, arat~, bul~, nerede, nerde, hangi satirda, search',
  openFile:
    'dosya- ac~, dosya- yukle~, yeni dosya-, baska dosya-, baska bir dosya-, yeni tablo-, yukle~, dosya- sec~, ' +
    'excel- ac~',
  merge: 'birlestir~, dosya- birlestir~, dosya- ekle~, baska dosya- ekle~, alt alta ekle~, tablo- birlestir~',
  paste: 'yapistir~, panodan al~, panodan, veri- yapistir~, tablo- yapistir~, panodan yapistir~',
  copy: 'kopyala~, panoya al~, panoya kopyala~, panoya, tablo- kopyala~',
  audit:
    'denetle~, denetim-, kontrol et~, kontrol, veri kontrolu-, tara~, risk-, formul-, incele~, neler acik, ' +
    'ne kadar guvenli, guvenli mi',
  layout: 'sutun listesi-, sutun ayar-, sutun- yonet~, sutun- duzenle~, sutun sec~, sutun- sec~, sutun paneli-',
  help:
    'yardim-, yardim et~, kilavuz-, nasil, nasil calis~, nasil kullan~, ne yapabilirim, neler yapabilirim, ' +
    'ne yapabilirsin, neler yapabilirsin, komutlar-, komut listesi-, ogret~, help, kisayol-, ornek ver~, ' +
    'ne yazabilirim, neler yazabilirim',
  recipe: 'tarif-, tarifi-, recete-',
  saveRecipe:
    'tarif olarak kaydet~, tarif- kaydet~, adim- kaydet~, islem- kaydet~, ayar- kaydet~, tarif olustur~, ' +
    'tarif yap~, tarif- sakla~, tarif olarak sakla~',
  reset:
    'sifirla~, basa don~, en basa don~, ilk hali-, ilk haline don~, ilk haline getir~, eski haline getir~, ' +
    'eski haline don~, bastan basla~, orijinal hali-, orijinaline don~, orijinale don~, her sey- geri al~, ' +
    'hepsini geri al~, tumunu geri al~, butun degisiklik- geri al~, tum degisiklik- geri al~, ' +
    'degisiklik- geri al~, degisiklik- sil~, basa sar~, her sey- sifirla~, tablo- sifirla~, degisiklik- sifirla~',
  wipe:
    'her sey- sil~, hepsi- sil~, veri- sil~, bellekten sil~, bellekten temizle~, bellek- temizle~, ' +
    'oturum- kapat~, oturum- sil~, oturum- temizle~, oturum- bitir~, iz- sil~, iz- temizle~, tablo- sil~, ' +
    'tablo- kapat~, dosya- kapat~, dosya- sil~, unut~, her sey- temizle~, her sey- unut~, veri- temizle~, ' +
    'her sey- yok et~',
  fingerprint:
    'parmak izi-, muhur-, muhur belgesi-, sha, sha256, hash-, ozet degeri-, dogrulama kodu-, ozet kodu-, belge-, ' +
    'butunluk belgesi-',
  history:
    'gecmis-, gecmisi-, islem gecmisi-, adimlar-, islemler-, yaptiklarim-, neler yaptim, ne yaptim, ' +
    'degisiklikler-, yapilanlar-',

  // Between commands
  and: 've, &, +, ayrica, hem, bir de',
  or: 'veya, ya da, yahut, veyahut',
  then:
    'sonra, daha sonra, ondan sonra, ardindan, sonrasinda, son olarak, en son olarak, akabinde, once, ilk once, ' +
    'oncelikle, ilk olarak',
};

/** What each category of sensitive data is called. */
const CATEGORY_NAMES = {
  email:
    'eposta-, email-, mail-, elektronik posta-, eposta adresi-, eposta adres-, mail adresi-, mail adres-, ' +
    'email adresi-, email adres-',
  phone:
    'telefon-, tel, tel-, gsm-, cep-, cep telefonu-, cep telefon-, cep numarasi-, cep numara-, ' +
    'telefon numarasi-, telefon numara-, telefon no-, tel no-, gsm no-, gsm numarasi-, cep no-, numara-, ' +
    'iletisim numarasi-',
  identity:
    'kimlik-, kimlik no-, kimlik numarasi-, kimlik numara-, kimlik bilgisi-, kimlik bilgi-, tc-, tckn-, tc no-, ' +
    'tc kimlik-, tc kimlik no-, tc kimlik numarasi-, tc kimlik numara-, tc numarasi-, tc numara-, vatandaslik no-, ' +
    'vatandaslik numarasi-, vergi no-, vergi numarasi-, vergi numara-, pasaport-, pasaport no-, ' +
    'pasaport numarasi-, vkn-',
  iban:
    'iban-, iban no-, iban numarasi-, iban numara-, hesap-, hesap no-, hesap numarasi-, hesap numara-, ' +
    'banka hesabi-, banka hesap-, banka hesap numarasi-, banka bilgisi-, banka bilgi-',
  card:
    'kart-, kart no-, kart numarasi-, kart numara-, kart bilgisi-, kart bilgi-, kredi karti-, kredi kart-, ' +
    'kredi karti numarasi-, kredi karti numara-, kredi karti bilgi-, banka karti-, banka kart-',
  name:
    'isim-, adlar-, kisi adi-, kisi ad-, kisi-, ad soyad-, adsoyad-, adi soyadi-, ad ve soyad-, soyad-, soyadi-, ' +
    'soyisim-, isim soyisim-, musteri adi-, musteri isim-, musteri ad-',
  address: 'adres-, acik adres-, ev adresi-, ev adres-, ikamet-, ikametgah-',
  birth: 'dogum tarihi-, dogum tarih-, dogum gunu-, dogum gun-, dogum yili-, dogum-',
  plate: 'plaka-, arac plakasi-, arac plaka-, plaka no-, plaka numarasi-',
  ip: 'ip-, ip adresi-, ip adres-, ip no-',
  secret:
    'gizli anahtar-, anahtar-, api anahtari-, api anahtar-, api key-, token-, sifre-, parola-, erisim anahtari-, ' +
    'erisim anahtar-',
};

/** One word for several categories. */
export const GROUPS = { contact: ['email', 'phone', 'address'] };
const GROUP_NAMES = { contact: 'iletisim bilgi-, iletisim bilgisi-, iletisim-, iletisim veri-, irtibat bilgi-, irtibat-' };

/** Names of file formats, to be found among the formats the table can really be saved in. */
const FORMAT_NAMES = {
  xlsx: 'excel-, xlsx-, xls-, excel dosyasi-, excel tablosu-, elektronik tablo-, calisma kitabi-',
  csv: 'csv-, csv dosyasi-',
  tsv: 'tsv-, tsv dosyasi-',
  json: 'json-, json dosyasi-',
  jsonl: 'jsonl-, ndjson-, json lines, json satirlari, json satir-',
  xml: 'xml-, xml dosyasi-',
  html: 'html-, web sayfasi-, html sayfasi-, html tablosu-',
  md: 'markdown-, md-, markdown tablosu-',
  sql: 'sql-, sql dosyasi-, sql komut-, insert',
  pdf: 'pdf-, pdf dosyasi-',
  txt: 'txt-, duz metin-, metin dosyasi-',
  ods: 'ods-, libreoffice, openoffice, opendocument',
  yaml: 'yaml-, yml-',
};

/** These phrases also have to be readable word by word: "Google olanların hepsini sil". */
const LOOSE = new Set([
  'sort',
  'wipe',
  'reset',
  'openFile',
  'merge',
  'paste',
  'copy',
  'saveRecipe',
  'layout',
  'newAliases',
  'ready',
  'header',
  'then',
  'undo',
]);

function compile(key, phrase) {
  const pieces = phrase.split(' ').map((piece) => {
    const kind =
      piece.length > 1 && piece.endsWith('~') ? 'verb' : piece.length > 1 && piece.endsWith('-') ? 'noun' : 'exact';
    const stem = kind === 'exact' ? piece : piece.slice(0, -1);
    return { kind, stem, stems: kind === 'noun' ? stemsOf(stem) : [{ text: stem, soft: false }] };
  });
  return { key, pieces, letters: pieces.reduce((n, { stem }) => n + stem.length, 0) };
}

const byLetter = new Map();
const stemsByLetter = new Map();
function learn(phrases, prefix = '') {
  for (const [key, list] of Object.entries(phrases))
    for (const phrase of list.split(', ')) {
      const entry = compile(prefix + key, phrase);
      const [first] = entry.pieces;
      const letter = first.stem[0];
      if (!byLetter.has(letter)) byLetter.set(letter, []);
      byLetter.get(letter).push(entry);
      if (entry.pieces.length > 1 || first.stem.length < 4) continue;
      if (!stemsByLetter.has(letter)) stemsByLetter.set(letter, []);
      stemsByLetter.get(letter).push(entry);
    }
}
learn(PHRASES);
learn(CATEGORY_NAMES, 'category:');
learn(GROUP_NAMES, 'group:');
learn(FORMAT_NAMES, 'format:');

/** Bits of the ending when `token` is a form of `piece`, else 0. */
function matchPiece(token, { kind, stem, stems }) {
  if (token.kind !== 'word' && token.kind !== 'sign') return 0;
  if (kind === 'exact') return token.word === stem && !token.tail ? NOMINATIVE : 0;
  if (kind === 'verb')
    return !token.tail && token.word.startsWith(stem) ? verbEnding(stem, token.word.slice(stem.length)) : 0;
  let bits = 0;
  for (const { text, soft } of stems) {
    if (!token.word.startsWith(text)) continue;
    const rest = token.word.slice(text.length);
    if (token.tail) {
      if (!rest) bits |= looseEnding(token.tail);
    } else if (!soft || isVowel(rest[0] ?? '')) bits |= nounEnding(text, rest);
  }
  return bits;
}

function matchPhrase(tokens, from, { key, pieces, letters }, open) {
  let bits = 0;
  let typed = 0;
  for (let i = 0; i < pieces.length; i++) {
    const token = tokens[from + i];
    const { stem } = pieces[i];
    // What is still being typed may stand for a longer word or phrase.
    const unfinished = (at) => ({
      key,
      from,
      to: at,
      bits: ORDER | NOMINATIVE,
      partial: true,
      quality: 0.5 + (0.45 * typed) / letters,
    });
    if (!token) return i && typed > 3 ? unfinished(from + i) : null;
    bits = matchPiece(token, pieces[i]);
    if (!bits) {
      const last = open && from + i === tokens.length - 1 && token.kind === 'word' && !token.tail;
      // "gizle ya": a filler at the end is not the start of a command.
      if (!i && from && !weightOf(token)) return null;
      if (!last || token.word.length >= stem.length || !stem.startsWith(token.word) || (!i && token.word.length < 2))
        return null;
      typed += token.word.length;
      return unfinished(from + i + 1);
    }
    typed += stem.length;
  }
  const stem = pieces.length === 1 && pieces[0].kind === 'verb' && tokens[from].word === pieces[0].stem;
  return { key, from, to: from + pieces.length, bits, partial: false, quality: 1, ...(stem ? { stem } : {}) };
}

const inside = (a, b) => a.from >= b.from && a.to <= b.to && a.to - a.from < b.to - b.from;

function keepSensible(marks) {
  const best = new Map();
  for (const mark of marks) {
    const id = `${mark.key}/${mark.from}`;
    const known = best.get(id);
    if (!known || mark.quality > known.quality || (mark.quality === known.quality && mark.to > known.to))
      best.set(id, mark);
    else if (mark.quality === known.quality && mark.to === known.to) known.bits |= mark.bits;
  }
  const kept = [...best.values()];
  const phrases = kept.filter((mark) => mark.to - mark.from > 1 && !mark.partial && !LOOSE.has(mark.key));
  const orders = new Set(
    kept.filter((mark) => mark.to - mark.from === 1 && !mark.partial && mark.bits & ORDER).map((mark) => mark.from),
  );
  return kept.filter(
    (mark) =>
      !phrases.some((phrase) => inside(mark, phrase)) &&
      // "hesapla" is a verb, not "with the account".
      !(mark.to - mark.from === 1 && orders.has(mark.from) && mark.bits === INSTRUMENTAL),
  );
}

/** Every known phrase in the text, as `{ key, from, to, bits, partial, quality }`. */
export function findMarks(tokens, open) {
  const marks = [];
  for (let from = 0; from < tokens.length; from++) {
    const { word, kind } = tokens[from];
    if (kind !== 'word' && kind !== 'sign') continue;
    for (const entry of byLetter.get(word[0]) ?? []) {
      const mark = matchPhrase(tokens, from, entry, open);
      if (mark) marks.push(mark);
    }
  }
  return keepSensible(marks).sort((a, b) => a.from - b.from || b.to - a.to);
}

/** Single stems that a misspelt word may have meant. */
export const stemsNear = (letter) => stemsByLetter.get(letter) ?? [];

const list = (text) => new Set(text.split(' '));
const NOISE = list(
  'lutfen bana bunu sunu bu su o hemen simdi artik acaba de da ki mi mu misin musun misiniz musunuz ' +
    'miyim miyiz olur olurmu hadi haydi tamam peki ya yani sey tane adet tablo tabloda tabloyu tablodaki ' +
    'tablonun veri verileri verilerin veriyi listede listeyi listedeki olarak seklinde sekilde istiyorum ' +
    'isterim istiyoruz lazim gerek gerekiyor rica ederim ben sen biz siz ve ile icin gibi biraz daha tl ' +
    'lira adli isimli olan olanlar olanlari olanlarin olup bir birde ayrica ise her hem icinde icindeki ' +
    'yer kendi sana ona bizim benim zahmet olmazsa olursa mumkunse ediniz edin gelen gelenler gelenleri ' +
    'cunku hala halen bi bakalim bakayim hele abi hocam please pls by the ama fakat ancak ayni zamanda diye eger , . : ! ? ( ) & " \' “ ” …',
);
const NEUTRAL_STEMS =
  'musteri kisi kullanici urun siparis islem firma sirket uye personel calis dus ogrenci hasta veri kayit ' +
  'kayd satir hucre deger sonuc bilgi alan sayi miktar oran al getir ver yap ed bulun yasa otur gorun ' +
  'yaz kullan kal gel cik gir gonder tablo dosya liste';
const NEUTRAL = new RegExp(`^(?:${NEUTRAL_STEMS.replaceAll(' ', '|')})`);

/** What follows a heading and belongs to it: "müşteri adı", "ödeme yöntemi", "tc numarası". */
export const TAILS =
  /^(?:ad|isim|ism|numara|no|yontem|sekl|sekil|tur|tip|bilgi|durum|kism|alan|deger|veri|miktar|sayi|aded|adet|gider|harcama|liste|kayd)/;

/** "lüt" on its way to "lütfen" */
export const startsFiller = (word) => [...NOISE].some((filler) => filler.length > 2 && filler.startsWith(word));

/** How much it matters when a token stays unexplained: 0 for fillers, 1 for words with a meaning of their own. */
export function weightOf(token) {
  if (NOISE.has(token.word)) return 0;
  if (token.kind === 'sign') return /[<>=≥≤≠→]/.test(token.word) ? 1 : 0;
  return token.kind === 'word' && NEUTRAL.test(token.word) ? 0.35 : 1;
}
