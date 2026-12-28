// What the page opens with, so that everything can be tried before a real file is chosen.
export const SAMPLE = [
  ['Kaynak', 'Sayfa', 'Ziyaretçi', 'Dönüşüm', 'Notlar'],
  ['Google', '/anasayfa', '12.480', '%4,8', 'Organik arama'],
  ['Instagram', '/koleksiyon', '8.320', '%3,2', '=TOPLA(C2:C5)'],
  ['LinkedIn', '/hakkimizda', '5.640', '%2,9', 'Kurumsal'],
  ['YouTube', '/blog', '4.210', '%2,4', 'Video içeriği'],
  ['Facebook', '/kampanya', '3.870', '%3,6', '@kampanya'],
  ['X', '/iletisim', '2.150', '%1,8', 'basin@atelance.test'],
  ['Google', '/blog/seo', '1.980', '%2,5', 'Arama'],
  ['Instagram', '/yeni', '1.800', '%2,7', 'Hikâye'],
  ['YouTube', '/urun', '1.730', '%1,2', 'Tanıtım'],
  ['LinkedIn', '/kariyer', '1.525', '%3,1', 'İş ilanı'],
  ['Google', '/magaza', '1.403', '%3,2', 'Haritalar'],
  ['X', '/blog/veri', '1.254', '%2,1', 'Makale'],
  ['Facebook', '/firsatlar', '1.140', '%1,9', 'Reklam'],
  ['Instagram', '/aksesuar', '956', '%2,4', 'Gönderi'],
  ['Google', '/sss', '933', '%1,1', '0 (500) 000 00 00'],
  ['YouTube', '/egitim', '876', '%1,2', 'Oynatma listesi'],
  ['LinkedIn', '/ekip', '770', '%1,6', 'Tanıtım'],
  ['X', '/blog/analiz', '710', '%1,3', 'Paylaşım'],
  ['Google', '/rehber', '503', '%1,3', 'Organik arama'],
  ['Instagram', '/profil', '420', '%2,2', 'Profil'],
  ['Facebook', '/topluluk', '305', '%1,1', 'Grup'],
];

/** Two files with the same headers in a different order, for trying the merge. */
export const samplePair = () => {
  const lines = (...rows) => [rows.join('\r\n')];
  return [
    new File(
      lines(
        'Kod,Şehir,Etiket,İletişim,Not',
        'A01,İzmir,Web,ekip@example.test,Teklif',
        'A02,Ankara,Mağaza,0 (500) 000 00 00,İlk görüşme',
        'A03," İzmir ",Bayi,teklif@example.test,İade',
        ',,,,',
        'A04,Eskişehir,Web,,Kargo',
      ),
      '01-ornek-kasim.csv',
      { type: 'text/csv' },
    ),
    new File(
      lines(
        'Şehir\tNot\tKod\tİletişim\tEtiket',
        'İzmir\tİade\tA03\tikinci@example.test\tBayi',
        'Bursa\tÖdeme\tB01\tTR00 0000 0000 0000 0000 0000 00\tWeb',
        'İzmir\tGörüşme\tB02\t12345678901\tMağaza',
        'Muğla\tSipariş\tB03\t\tBayi',
        'Antalya\t"Fiyat, teslimat"\tB04\törnek@example.test\tWeb',
      ),
      '02-ornek-aralik.tsv',
      { type: 'text/tab-separated-values' },
    ),
  ];
};
