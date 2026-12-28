// Recognises the names of people: in a column whose heading does not say so, and inside running text. Those in headings
// are found in headnames.js with the same lists.
// Everything here is a list and a few rules on this device. A name that is an ordinary word as well only counts when
// something beside it agrees.
import { plain } from './text.js';

const list = (words) => new Set(words.trim().split(/\s+/));

/** Given names that hardly ever mean anything else. */
const GIVEN = list(`
abdulaziz abdulhamit abdulkadir abdulkerim abdullah abdurrahim abdurrahman abdulsamet abidin abuzer adem adile adnan agah
agit ahmet ahsen ahu akif alaaddin alaattin aleyna ali alican alihan aliye alparslan alper alperen alya amine anil arda arif
asaf asel asena asiye asuman atakan atilla attila ayberk aybuke ayca aycan aycin ayda ayfer ayhan aykut ayla aylin aynur
aysegul aysel aysen aysenur aysima aysin aysu aysun ayse aytac aytekin ayten aytul azad aziz azize azmi azra bahadir bahattin
bahri bahtiyar banu baran batikan batuhan bedia bedirhan bedri bedriye begum behcet behzat bekir belgin belkis belma bengisu
bengu beray beren berfin beril berivan berkan berkay berke berna berrin besim besime betul beyhan beyza beyzanur bilal binnaz
binnur birgul birol birsen buglem bugra bulent bunyamin burak burcin burcu burhan burhanettin buse busra cafer cagatay caglar
cahit canan canberk caner cansel cansu cebrail celal celalettin celil cem cemal cemalettin cemil cemile cemre cengiz cenk
cerem ceren cevat cevdet ceyda ceyhun cihat cumali cuneyt davut didem dilan dilara dilay dilber dilruba dilsad dogukan doruk
durali ebubekir ebru ece ecem ecrin eda ediz efekan efsun ekrem elanur elcin elif elifnur elvin emine emirhan emrah emre
emriye emrullah enes enis enver ercan ercument erdal erdinc erhan erkan erkin erkut erman erol ersin ertan ertugrul ertunc
eslem esma esmanur esra eymen eyyup fadime fahrettin fahriye faik faruk fatma fatmagul fatmanur fehmi feray ferda ferhat
feride feridun feriha ferit fevzi feyza feyzanur feyzi feyzullah figen fikret fikriye firdevs fuat furkan fusun gamze gokalp
gokay gokcan gokce gokhan gokmen goktug gokturk gozde gulay gulbahar gulben gulcan gulcin guldane gulden gulderen gulhan guliz
gulizar gulnaz gulnihal gulnur gulriz gulsah gulsen gulseren gulsum gulsun gultekin gulten gulumser gunay gungor gurkan gursel
guzide habib habibe hacer hadice hafize hakan hakki haldun halide halil halim halime halit haluk hamdi hamdiye hamide hamit
hamiyet hamza handan hande hanife hanifi harun hasan hasibe hasim hatice hatun havva haydar hayrettin hayri hayriye hayrunnisa
hazal helin hicran hidayet hidir hikmet hilmi hulusi hulya humeyra huri hurrem hursit husamettin huseyin husniye husnu ibrahim
idris ilayda ilhami ilhan ilkay ilker ilknur ilyas irem iremnur irfan ishak ismail ismet izzet izzettin jale kaan kadir kadri
kadriye kagan kamil kamile kamuran kazim kemal kemalettin kenan kerem kevser kezban koray korhan kubilay kubra kursat kutay
kutbettin lamia latife leman lerzan leyla lokman lutfi lutfiye lutfu macide mahfuz mahinur mahmut mahsun makbule mazhar mazlum
mediha mehdi mehmet mehmetcan mehpare melahat melda melih melike melis meral merthan mert merve mervenur meryem mesut metehan
mevlude mevlut mihriban mihrimah mikail miray miran mislina muammer muazzez mualla muge muhammed muhammet muharrem muhittin
muhlis muhsin mujgan mukremin mumin munevver munir munire murat mursel musa muserref muslum mustafa muyesser muzaffer muzeyyen
naci naciye nafiye nagihan nahit naile naim nalan namik nasuh nazan nazife nazim nazire nazli nazmi nazmiye nebahat nebi
necati necdet necibe necip necla necmettin necmi necmiye nedim nejat neriman nermin neslihan neslisah nesibe nesrin neval
nevin nevra nevzat nezahat nezihe nida nigar nihal nihan nihat nilay nilgun nilsu nisa nisanur niyazi nizamettin nuran nuray
nurcan nurdan nurettin nurgul nurhan nurhayat nuri nuriye nursel nurseli nursen nurten nurullah nusret oguz oguzcan oguzhan
okan oktay olcay omer omercan orcun orhan orkun osman ozay ozer ozge ozhan ozlen pakize pelin pelinsu perihan pervin rabia
rafet ragip rahime rahmi raif rasim rasime rasit rauf raziye recai recep refik refika remzi remziye resmiye resul ridvan rifat
rojda rojin rukiye rustem ruveyda saadettin saban sabahat sabahattin sabiha sabri sabriye sadettin sadri sadullah saffet safiye
sahika sahure sait sakine sakir salih saliha salim sami samet samim sanem sare sebahat sebahattin sebnem seda sedat sefa sefika
sehnaz sehriban selahattin selami selda selen selim selime selin selma selva selver semanur semih semiha semra sena senanur
senay senem sengul senol seray serdar serhan serhat serife serkan sermet sermin serpil serra sertac sertan sevcan sevde sevil
sevilay sevim sevket sevtap seyfettin seyfi seyit seyma sezai sezer sezgin sibel sidika silan simay sinan sinem sirri sitki
soner suat suayip sude sudenaz suheda suheyla sukran sukriye sukru suleyman sule sumeyra sumeyye suna suphi suzan tacettin taha
tahir tahsin talat talha tamer taner tanju tarik tayyar tayyip tenzile tevfik tezcan tijen timucin timur tolga tolgahan tuba
tugba tugce tugrul tulay tulin tunahan tuncay tuncer turan turgay turgut turhan turkan ugurcan ulviye ummugulsum ummuhan umran
umutcan unzile vahap vahide vahit vedat vehbi veysel veysi vildan volkan yakup yahya yaren yasin yekta yelda yeliz yesim
yigitcan yunus yusuf zahide zarife zehra zekai zekeriya zekiye zelal zeliha zerrin zeynep zeynepnur zihni ziya ziyaettin zozan
zubeyde zubeyir zuhal zulal zuleyha zulfikar zulfu zulkuf zumra`);

/** Given names that are ordinary words, places or brands as well. */
const DOUBTFUL = list(`
ada adil akasya alev alp altan aras arya arzu asli asya atif ayaz aydan aydin bahar baki baris basak bayram berat berk berrak
beste bilge billur bora buket cagri can candan cennet ceylan cicek cigdem cihan cinar coskun cuma dalya damla defne demet deniz
derya destan devrim dilek doga dogan dora dondu dudu durdu dursun duru durmus duygu edip efe ege ela elisa eliz elmas elvan emel
emin emir engin ender erdem erdogan eren ergin ergul ersoy esin eser evren evrim eylul eyup ezgi fahri fatih fazil ferah ferdi
fethiye fikri filiz firat fulya funda galip gaye gazi gizem goksel goksu gonca gonul gul guler gulistan gunes gurbet guven haci
hale halis hasret hayal hayati hazan hediye hicret hilal huzur ihsan ilgaz ilke imge inci ipek irmak isa isik isil itir kader
kamer karanfil kasim kerim kismet kiraz kiymet kudret kumru kutlu kuzey lale lina mahir medine mehtap melek melisa meltem
menekse mercan meric metin mila mina mine mirac muhterem mujde mukaddes mutlu nadir nail narin naz nazik nehir nergis nese
nezaket nil nilufer nimet nisan nuh nur okay onder onur oya oyku ozan ozcan ozgul ozgur ozkan ozlem papatya petek pinar polat
poyraz ramazan resat reyhan riza ruhi ruya ruzgar saadet sadik safa safak sahin said sanli sarp savas seckin sedef sefer seher
selcuk sema serap seref server servet sevda sevgi sevinc seval sevval seyhan simge sila sirin songul soylu su sultan tan tansel
tayfun tayfur tekin temel toprak tugay tuna tunc turker tutku ufuk ugur ulas ulku umay umit umut uras utku uygar uzay vefa veli
yagiz yagmur yalcin yaman yaprak yasar yasemin yavuz yener yigit yildirim yildiz yilmaz yonca yucel yuksel zafer zeki ziynet
zumrut`);

/** Frequent names from elsewhere. They only speak for a whole column. */
const ABROAD = list(`
aisha alessandro alex alexander alexandra alice amanda amy andrea andreas andrei andrew angela ann anna anne anthony antoine
antonio ashley barbara beatrice benjamin betty brandon brenda brian camille carlos carmen carol caroline catherine charles
charlotte chloe christian christina christine christopher claire cynthia daniel daniela david deborah denis dennis diana
dmitri dmitry donald donna dorothy edward elena elisabeth elizabeth emily emma eric ethan eva evelyn fatima felix francesca
francesco francis francois frank gabriel gary george gerald gianni giovanni giulia giuseppe gloria gregory hannah hans harold
harry heather heinz helen helena henry hugo igor ingrid irina isabella ivan jack jacob jacqueline james janet jason jean
jeffrey jennifer jeremy jessica joan johann john jonas jonathan jorge jose joseph joshua juan judith julia julian julie jurgen
justin karen katherine kathleen katie kelly kenneth kevin khaled kimberly klaus kristina larry laura lauren leon liam linda
lisa louis louise luca lucas lucia luis luisa lukas maksim marco margaret maria marie marina mario martha martin mary matteo
matthew maxim megan melissa michael michel michelle miguel mikhail mohamed mohammad mohammed monica monika muhammad nancy
natalia natalie nathan nicholas nicola nicole nikolai noah oleg olga oliver olivia omar pamela paolo patricia patrick paul
pavel pedro peter philip philipp pierre rachel ralph raymond rebecca richard robert roger ronald rosa russell ruth ryan
samantha samuel sandra sara sarah scott sergei sergey sharon simone sofia sophia sophie stefan stephanie stephen steven susan
svetlana sven tatiana teresa thomas timothy tyler ursula valentina vanessa veronica victor victoria viktor vincent vladimir
walter werner william wolfgang youssef yulia yuri yusef zachary`);

const SURNAMES = list(`
acar acikgoz adiguzel akar akbas akbulut akcay akdeniz akgul akgun akin akkaya akkus aksoy aksu aktas akyol akyuz albayrak
alkan alp altin altinok altintas altun altuntas apaydin arikan arslan asan aslan ata atalay atas atasoy ates atmaca avci ay
aydemir aydin aydogan aygun ayhan aykac aytac bal balci balta baran basaran baskan bas bayrak bayraktar bayram bektas bilgic
bilgin bilir bingol birinci bozdag bozkurt bozkus budak bulut cakir cakmak cakmakci calik caliskan can candan cankaya cayir
celebi celik cengiz cetin cetinkaya cevik ceylan cicek ciftci cinar coban colak coskun dag dagdelen dal delen demir demiral
demirbas demircan demirci demirel demirkan demirtas deniz dere derin dinc dincer dogan dogru dogruer donmez duman durak dural
durmaz durmus dursun duzgun ekici ekinci ekmekci elmas emir er eraslan erbas ercan erdem erdogan eren ergin ergul ergun erkan
erol ersoy ersoz erten ertas erturk esen eser evren filiz gedik genc gencer gok gokce gokmen goktas gorgulu guclu gul guler
gultekin gulec gulmez gumus gun gunay gundogan gundogdu gunduz gunes gungor guney gur guray gurbuz gurcan gurel gurler gursoy
guven guzel hazar isik inan ince ipek kabak kahraman kahveci kala kalkan kandemir kaplan kaptan kara karaaslan karabacak
karabulut karaca karacan karadag karadeniz karaduman karagoz karahan karakas karakaya karakoc karakurt karakus karaman karatas
karatay karayel kartal kaya kayaalp kaynak keles keser keskin kilic kilinc kirac kiraz kizilkaya koc kocabas kocak kocaman
konuk korkmaz kose koyuncu kucuk kula kurt kurtulus kurnaz kus kuscu mert metin mutlu oguz okur olgun oner onal ondere oral oz
ozak ozalp ozaslan ozbay ozbek ozcan ozcelik ozdemir ozden ozdogan ozel ozen ozer ozgen ozgur ozkan ozkaya ozmen ozsoy oztas
oztekin ozturk ozyurt pala parlak peker pekcan pinar polat sagir sagin sahan sahin sakar sakin sancak sanli sari saricam
sarikaya savas sayin secgin sen sener sengul senturk sert sevim sevinc sezen sezer sezgin simsek solak solmaz sonmez soylemez
soylu soysal sucu tan taner tanriverdi tas tasci tasdemir taskin tastan tekin tekeli temel temiz temur tepe terzi tetik toker
tokgoz topal topaloglu topcu toprak torun tosun tufan tuna tunc tuncer tunca turan turgut turk turkmen turkoglu tutar ucar
uckun ugur ulker ulusoy ulutas unal unlu unsal ural uslu ustun uygun uysal uyar uzun uzuner varol yalcin yaman yanik yaprak
yasar yavas yavuz yayla yazici yelken yener yesil yesilyurt yetkin yigit yildirim yildiz yilmaz yolcu yorulmaz yucel yuce yuksel
yurt yurtsever yuzer zengin zeybek zorlu`);

/** A street, a school, a company or a feast is called after somebody; it is not that person. */
const NAMESAKE =
  /^(?:mah|mahalle\w*|cad|cd|cadde\w*|sok|sokak|sokag\w*|sk|bulvar\w*|blv|meydan\w*|koyu|pasa|universite\w*|hastane\w*|okul\w*|ilkokul\w*|ortaokul\w*|lise\w*|kolej\w*|anaokul\w*|fakulte\w*|enstitu\w*|vakf\w*|dernek|dernegi|holding|ltd|limited|sti|as|ticaret|tic|sanayi|san|market\w*|eczane\w*|otel\w*|hotel|restoran\w*|restaurant|lokanta\w*|cafe|kafe|pastane\w*|firin\w*|kuafor\w*|giyim|tekstil|insaat|yapi|otomotiv|oto|emlak|sigorta|mobilya|kargo|lojistik|nakliyat|turizm|havaliman\w*|stad\w*|stat|kopru\w*|merkez\w*|cami\w*|turbe\w*|park\w*|sitesi|apartman\w*|apt|plaza|avm|han|kutuphane\w*|muze\w*|belediye\w*|mahkeme\w*|kooperatif\w*|grup|group|kulub\w*|gida|gunu|gecesi|cuma|bayrami|enerji|gazete\w*|ajans\w*|marka\w*|elbise\w*|bluz|tunik|gomlek|pantolon|etek|ceket|kazak|canta|ayakkabi|takim\w*|oetker)$/;
/** Before a name. "Av" without its dot is hunting, and "MS" is an office program. */
const TITLE = /^(?:(?:dr|prof|sn|say[ıi]n)\.?|(?:av|doç|uzm|op|dt|ecz)\.|M(?:r|rs|s)\.?)$/u;
export const NOBODY =
  /^(?:(?:musteri|yetkili|ilgili|veli|uye|misafir|hasta|abone|kullanici|bayi|ogrenci|hissedar|ortak|vatandas|meslektas|baskan|mudur|doktor|avukat|hoca|memur|hemsire|ogretmen|sekreter|sofor|kaptan|sirket|firma|kurum|kurulus|dernek|vakif|okul|belediye|banka|devlet|aile|degerli|sevgili)\w*|bir|bu|kendi|onun|oetker|martens|scholl)$/;
/** In a bank statement everything is in capitals: "HAVALE MEHMET DAĞTEKİN". */
const PAYMENT = /^(?:havale\w*|eft|fast|virman|kira|kirasi|odeme\w*|gonderen|alici|maas|maasi|avans|borc|borcu|tahsilat|aidat|burs|harclik)$/;
const MONTH = /^(?:ocak|subat|mart|nisan|mayis|haziran|temmuz|agustos|eylul|ekim|kasim|aralik)$/;
/** What follows a person: "Ayşe Hanım’a", "Ahmet beyin", "Rojbin adına". */
const POLITE = /^(?:adina|bey|beyi|beye|beyin|beyden|beyle|hanim|hanimi|hanima|hanimin|hanimdan|hanimla|beyefendi|hanimefendi)$/;

export const SURE = 1;
export const MAYBE = 2;
export const FAMILY = 4;
export const PLACE = 8;
export const AFTER = 16;
export const BEFORE = 32;
export const FOREIGN = 64;
const MONEY = 128;
const kinds = new Map();
/** What a word can be. The same words return all the time, so the answers are kept. */
export function kindOf(word) {
  if (!/^\p{L}[^@]*$/u.test(word)) return 0;
  let kind = kinds.get(word);
  if (kind === undefined) {
    const bare = plain(word.replace(/['’].*$/s, ''));
    kind =
      (GIVEN.has(bare) ? SURE : DOUBTFUL.has(bare) ? MAYBE : 0) |
      (SURNAMES.has(bare) || /^\p{L}{3,}(?:oglu|gil)$/u.test(bare) ? FAMILY : 0) |
      (NAMESAKE.test(bare) ? PLACE : 0) |
      (POLITE.test(bare) ? AFTER : 0) |
      (TITLE.test(word) || TITLE.test(word.toLocaleLowerCase('tr')) ? BEFORE : 0) |
      (ABROAD.has(bare) ? FOREIGN : 0) |
      (PAYMENT.test(bare) ? MONEY : 0);
    if (kinds.size > 20000) kinds.clear();
    kinds.set(word, kind);
  }
  return kind;
}

const BREAKS = /[\s,;:/()[\]"“”_]+/;
export const isCapital = (word) => /^\p{Lu}/u.test(word);

/** Whether the words from `at` on are the name of a place, a company or a feast. */
export function isNamesake(words, at) {
  const capital = isCapital(words[at]);
  for (let i = at + 1; i < words.length && i <= at + 4; i++) {
    if (capital && !isCapital(words[i])) return false;
    if (kindOf(words[i]) & PLACE) return true;
  }
  return false;
}

/** How much a name has to have beside it. */
export const FREELY = 0;
/** Products, companies, campaigns: a dress may be called Selin, and Dr. Oetker is a pudding. */
export const STRICTLY = 1;
/** Places: a street is called Fevzi Çakmak. Only a sentence speaks of people there. */
export const IN_SENTENCES = 2;

/** "ayse-yilmaz_mart.pdf" holds the same words as "Ayşe Yılmaz mart". */
const FILE_NAME = /\.(?:csv|tsv|txt|xls[xmb]?|ods|json|xml|html?|pdf|docx?|odt|rtf|pptx?|png|jpe?g|gif|webp|heic|svg|mp[34]|wav|mov|zip|rar|7z|eml|msg)$/i;
const LABELLED = /soyad\p{L}{0,3}\s?[:=]\s?(\p{L}{2,})/iu;
const NOBODY_NAMED = [];
/** The people named inside a text, as in "Ayşe Hanım aradı" or "Mehmet Yılmaz’a teslim edildi". With `first` one is enough. */
export function namesIn(text, how = FREELY, first = false) {
  if (text.includes('.') && FILE_NAME.test(text)) text = text.replace(/[-_.]+/g, ' ');
  if (!text.includes(' ') && !text.includes('_')) return NOBODY_NAMED;
  const words = text.split(BREAKS);
  let running;
  /** On its own, a given name only counts in running text or beside a payment: a dress may be called Selin as well. */
  const isRunning = () =>
    (running ??= words.length > 1 && words.some((own) => kindOf(own) & MONEY || (/^\p{Ll}{3}/u.test(own) && !(kindOf(own) & (SURE | MAYBE)))));
  let found = NOBODY_NAMED;
  let last = 0;
  for (let i = 0; i < words.length && !(first && found.length); i++) {
    const word = words[i];
    const kind = kindOf(word);
    const paid = last & MONEY;
    if (kind || /\p{L}/u.test(word)) last = kind;
    const next = words[i + 1] ?? '';
    const add = (...own) => (found === NOBODY_NAMED ? (found = [own.join(' ')]) : found.push(own.join(' ')));
    if (kind & BEFORE) {
      // "Sayın Gülbeyaz", "Dr. Aksoy"
      let at = i + 1;
      while (at < words.length && kindOf(words[at]) & BEFORE) at++;
      if (!how && /^\p{Lu}\p{L}{2}/u.test(words[at] ?? '') && !NOBODY.test(plain(words[at])) && !isNamesake(words, at)) add(words[at]);
      i = at - 1;
      continue;
    }
    const after = next && kindOf(next);
    if (how === IN_SENTENCES && !isRunning()) break;
    if (after & AFTER && (kind & (SURE | MAYBE) || (!how && /^\p{Lu}\p{L}{2}/u.test(word) && !NOBODY.test(plain(word)))) && !(how && isNamesake(words, i))) add(word);
    // "YILMAZ Mehmet"
    else if (kind & FAMILY && after & SURE && isCapital(word) && isCapital(next) && !isNamesake(words, i)) add(word, next);
    else if (kind & SURE && after & FAMILY && isCapital(word) === isCapital(next) && !isNamesake(words, i)) add(word, next);
    else if (!how && kind & SURE && isRunning() && !isNamesake(words, i)) add(word);
    else if (!how && kind & MAYBE && after & FAMILY && isCapital(word) && isCapital(next) && !isNamesake(words, i)) add(word, next);
    // "HAVALE MİRZA DEMİR", "EFT ONUR TAŞKIRAN": who pays is somebody.
    else if (!how && paid && (kind & MAYBE || after & FAMILY) && isCapital(word) && isCapital(next) && !MONTH.test(plain(word)) && !isNamesake(words, i)) add(word, next);
  }
  if (found === NOBODY_NAMED) {
    const [, name] = LABELLED.exec(text) ?? [];
    if (name) return [name];
  }
  return found;
}
export const namesSomebody = (text, how) => namesIn(text, how, true).length > 0;

/**
 * The label of a row with sums. Nobody is called that, whatever the heading of the column promises. A company may be
 * called "Total", so that word needs another one before it.
 */
const SUM_LABEL =
  /^(?:(?:genel|ara|alt|ust|tum|son|net|brut) )*(?:toplam(?:i|lar|lari)?|ortalama(?:si)?)(?: \d{1,6})?(?: (?:tl|try|usd|eur|gbp|adet|kisi|kayit|satir|musteri|personel|ogrenci|siparis|fatura|urun|kalem|islem))?$|^(?:grand|sub|genel) total$/;
export const isSumLabel = (text) => text.length < 40 && /topl|ortal|total/i.test(text) && SUM_LABEL.test(plain(text));
const SUM_WORDS = String.raw`\s+(?:(?:genel|ara|alt)\s+)?(?:toplam[ıi]?|ortalama(?:s[ıi])?)\s*$`;
const SUM_TAIL = new RegExp(`(?<=\\S)${SUM_WORDS}`, 'iu');
/** What is no name in "Ayşe Yılmaz Toplam". */
export const sumTail = (text) => (/topl|ortal/i.test(text) ? (SUM_TAIL.exec(text)?.[0] ?? '') : '');

const NAME_ONLY = /^\p{L}[\p{L}.'’-]*(?:,?\s+\p{L}[\p{L}.'’-]*){0,4}$/u;
/** "A.Yılmaz", "ayse.yilmaz" and "Ayşe-Yılmaz" are two words each. */
const JOINED = /(?<=\p{L})([.-])(?=\p{L})/gu;
/**
 * Whether the values of a column are the names of people. With `strict`, when the heading speaks of products or places,
 * most of them must have a known surname, too.
 */
export function areNames(values, strict = false) {
  let read = 0;
  let full = 0;
  let single = 0;
  let sure = 0;
  for (const value of new Set(values)) {
    let text = value.trim();
    if (!text) continue;
    read++;
    if (text.length > 60 || !NAME_ONLY.test(text)) continue;
    // "P.Çelik" is steel in a column of materials.
    if (!strict) text = text.replace(JOINED, '$1 ');
    const kindsOfAll = text.split(BREAKS).map(kindOf);
    while (kindsOfAll.length > 1 && kindsOfAll[0] & BEFORE) kindsOfAll.shift();
    if (kindsOfAll.some((kind) => kind & PLACE)) continue;
    const [first, last] = [kindsOfAll[0], kindsOfAll.at(-1)];
    const family = kindsOfAll.length > 1 && (first | last) & FAMILY;
    const initial = family && (/^\p{Lu}\.|\s\p{Lu}\.?$/u.test(text) || (!strict && /^\p{L}\. /u.test(text)));
    const certain = initial || (first | last) & (SURE | FOREIGN);
    if (!certain && !((first | last) & MAYBE)) continue;
    if (strict && !family) continue;
    if (kindsOfAll.length > 1) full++;
    else single++;
    if (certain) sure++;
  }
  if (!sure) return false;
  if (strict) return full / read >= 0.5;
  return full / read >= 0.4 || (sure > 1 && (full + single) / read >= 0.7);
}
