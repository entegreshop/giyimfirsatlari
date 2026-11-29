const fs = require('fs');
const path = require('path');

const DEMO_FASHION_VIDEOS = [
  'https://assets.mixkit.co/videos/34493/34493-720.mp4',
  'https://assets.mixkit.co/videos/41645/41645-720.mp4',
  'https://assets.mixkit.co/videos/42458/42458-720.mp4',
  'https://assets.mixkit.co/videos/39879/39879-720.mp4'
];

const DETAIL_SHOTS = [
  'https://images.unsplash.com/photo-1485230895905-ec40ba36b9bc?auto=format&fit=crop&w=720&q=80',
  'https://images.unsplash.com/photo-1509631179647-0177331693ae?auto=format&fit=crop&w=720&q=80',
  'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&w=720&q=80',
  'https://images.unsplash.com/photo-1539109136881-3be0616acf4b?auto=format&fit=crop&w=720&q=80'
];

function buildMediaForProduct(mainImg, altImg, idx) {
  const vidUrl = DEMO_FASHION_VIDEOS[idx % DEMO_FASHION_VIDEOS.length];
  const detImg = DETAIL_SHOTS[idx % DETAIL_SHOTS.length];
  const videoItem = { type: 'video', url: vidUrl, poster: mainImg, label: 'Ürün Stüdyo Videosu' };
  const img1 = { type: 'image', url: mainImg, label: 'Ön Görünüm' };
  const img2 = { type: 'image', url: altImg, label: 'Kalıp & Kombin' };
  const img3 = { type: 'image', url: detImg, label: 'Kumaş Dokusu' };

  if (idx % 3 === 0) return [videoItem, img1, img2, img3]; // 1. Sırada Video
  if (idx % 3 === 1) return [img1, videoItem, img2, img3]; // 2. Sırada Video
  return [img1, img2, videoItem, img3]; // 3. Sırada Video
}

const rawCampaigns = [
  {
    id: 'triko-4lu',
    active: true,
    badge: 'EN ÇOK SATAN PAKET',
    tabTitle: '4 ADET TRİKO KAZAK',
    tabSub: 'Adet Sadece 224,75 ₺',
    heroMain: 'İstediğin 4 Adet Triko Kazak Seç,',
    heroAccent: 'Tek Kutuda Sadece 899 ₺ Öde.',
    heroDesc: 'Aşağıdaki koleksiyondan dilediğiniz renk, doku ve bedenleri karıştırarak 4\'lü kutunuzu doldurun; tekil fiyatı 699 ₺ olan İtalyan dokulu trikolar adet başı 224,75 ₺\'ye gelsin.',
    packName: '4\'lü İtalyan Dokulu Triko Kutusu',
    requiredQty: 4,
    bundlePrice: 899,
    singleRegularPrice: 699,
    codFee: 69,
    soldLast24h: 418,
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
    products: [
      { id: 'tk-1', active: true, title: 'Ekru Saç Örgü Yumuşak Dokulu Triko', color: 'Ekru', tag: 'ÇOK SATAN', img: 'https://images.unsplash.com/photo-1576566588028-4147f3842f27?auto=format&fit=crop&w=720&q=80', desc: 'Yumuşak tuşeli, tüylenme yapmayan 1. sınıf İtalyan viskon karışımlı dört mevsim triko kazak.' },
      { id: 'tk-2', active: true, title: 'Bordo Bisiklet Yaka Premium Triko', color: 'Bordo', tag: 'YENİ SEZON', img: 'https://images.unsplash.com/photo-1620799140408-edc6dcb6d633?auto=format&fit=crop&w=720&q=80', desc: 'Zengin bordo tonu ve rahat kesimiyle hem klasik pantolon hem jean kombinlerinin kurtarıcı parçası.' },
      { id: 'tk-3', active: true, title: 'Zümrüt Haki Fitilli Rahat Kalıp Kazak', color: 'Haki', tag: 'TREND RENK', img: 'https://images.unsplash.com/photo-1434389677669-e08b4cac3105?auto=format&fit=crop&w=720&q=80', desc: 'Esnek fitil dokusu sayesinde vücuda zarifçe uyum sağlar, gün boyu nefes alır.' },
      { id: 'tk-4', active: true, title: 'Antrasit Gri Kaşmir Tuşeli Kazak', color: 'Antrasit Gri', tag: 'KLASİK', img: 'https://images.unsplash.com/photo-1556905055-8f358a7a47b2?auto=format&fit=crop&w=720&q=80', desc: 'Kaşmir yumuşaklığında dokusuyla ofis ve günlük şıklıkta zamansız görünüm.' },
      { id: 'tk-5', active: true, title: 'Gece Siyahı Minimalist Triko Kazak', color: 'Siyah', tag: 'HER DOLABA LAZIM', img: 'https://images.unsplash.com/photo-1583743814966-8936f5b7be1a?auto=format&fit=crop&w=720&q=80', desc: 'Solma yapmayan derin siyah iplik teknolojisi ile her kombine zahmetsiz uyum.' },
      { id: 'tk-6', active: true, title: 'Sıcak Karamel Balıkçı Yaka Triko', color: 'Karamel', tag: 'FAVORİ', img: 'https://images.unsplash.com/photo-1591047139829-d91aecb6caea?auto=format&fit=crop&w=720&q=80', desc: 'Boynu sıkmayan yumuşak yarım balıkçı yaka formu ve sıcak sonbahar/kış tonu.' },
      { id: 'tk-7', active: true, title: 'Bebe Mavisi Bulut Dokulu Kazak', color: 'Bebe Mavisi', tag: 'YUMUŞAK DOKU', img: 'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&w=720&q=80', desc: 'Cildi tahriş etmeyen ekstra yumuşak dokuma ile ferah ve enerjik stil.' },
      { id: 'tk-8', active: true, title: 'Kraliyet Laciverti V-Yaka Triko', color: 'Lacivert', tag: 'STİL İKONU', img: 'https://images.unsplash.com/photo-1544022613-e87ca75a784a?auto=format&fit=crop&w=720&q=80', desc: 'Gömlek üstüne veya tek başına kullanıma uygun zarif V-yaka kesim.' }
    ]
  },
  {
    id: 'hirka-3lu',
    active: true,
    badge: '3 AL AZ ÖDE',
    tabTitle: '3 ADET OVERSIZE HIRKA',
    tabSub: 'Adet Sadece 333,00 ₺',
    heroMain: 'İstediğin 3 Adet Premium Hırka Seç,',
    heroAccent: 'Tek Kutuda Sadece 999 ₺ Öde.',
    heroDesc: 'Ahşap düğmeli, kalın selanik örgü oversize hırkalardan dilediğiniz 3 rengi seçin; mağaza fiyatı 2.547 ₺ olan 3\'lü hırka setine sadece 999 ₺\'ye sahip olun.',
    packName: '3\'lü Selanik Örgü Hırka Kutusu',
    requiredQty: 3,
    bundlePrice: 999,
    singleRegularPrice: 849,
    codFee: 69,
    soldLast24h: 274,
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
    products: [
      { id: 'hr-1', active: true, title: 'Yulaf Beji Düğmeli Selanik Örgü Hırka', color: 'Yulaf Beji', tag: 'ÇOK SATAN', img: 'https://images.unsplash.com/photo-1591047139829-d91aecb6caea?auto=format&fit=crop&w=720&q=80', desc: 'Tok duruşlu selanik örgü ve doğal sedef/ahşap düğme detaylı mevsimlik & kışlık hırka.' },
      { id: 'hr-2', active: true, title: 'Acı Kahve Oversize Cepli Triko Hırka', color: 'Acı Kahve', tag: 'TREND', img: 'https://images.unsplash.com/photo-1544022613-e87ca75a784a?auto=format&fit=crop&w=720&q=80', desc: 'Çift ön cepli, kalçayı örten rahat kesim premium triko hırka.' },
      { id: 'hr-3', active: true, title: 'Krem Saç Örgülü Yumuşak Hırka', color: 'Krem', tag: 'YENİ', img: 'https://images.unsplash.com/photo-1434389677669-e08b4cac3105?auto=format&fit=crop&w=720&q=80', desc: 'Kabartmalı saç örgü dokusuyla sıcak tutan lüks kapsül hırka.' },
      { id: 'hr-4', active: true, title: 'Siyah Klasik Uzun Boy Triko Hırka', color: 'Siyah', tag: 'KURTARICI', img: 'https://images.unsplash.com/photo-1539109136881-3be0616acf4b?auto=format&fit=crop&w=720&q=80', desc: 'İnce ve uzun silüet sunan dökümlü siyah triko hırka.' },
      { id: 'hr-5', active: true, title: 'Çağla Yeşili Balon Kol Hırka', color: 'Çağla Yeşili', tag: 'ÖZEL TASARIM', img: 'https://images.unsplash.com/photo-1576566588028-4147f3842f27?auto=format&fit=crop&w=720&q=80', desc: 'Modern balon kol manşetleri ve yumuşak dokusuyla dikkat çekici tasarım.' },
      { id: 'hr-6', active: true, title: 'Gri Melanj Kolej Stili V-Yaka Hırka', color: 'Gri Melanj', tag: 'FAVORİ', img: 'https://images.unsplash.com/photo-1556905055-8f358a7a47b2?auto=format&fit=crop&w=720&q=80', desc: 'Tişört ve gömleklerle mükemmel katmanlanan kolej stili kesim.' }
    ]
  },
  {
    id: 'jean-3lu',
    active: true,
    badge: 'TOPARLAYICI KALIP',
    tabTitle: '3 ADET YÜKSEK BEL JEAN',
    tabSub: 'Adet Sadece 333,00 ₺',
    heroMain: 'İstediğin 3 Adet Toparlayıcı Jean Seç,',
    heroAccent: 'Tek Kutuda Sadece 999 ₺ Öde.',
    heroDesc: '1 beden ince gösteren yüksek bel likralı denim pantolonlardan istediğiniz 3 yıkama rengini ve bedeni (36–48) seçin, tek sepette 999 ₺ ödeyin.',
    packName: '3\'lü Yüksek Bel Denim Kutusu',
    requiredQty: 3,
    bundlePrice: 999,
    singleRegularPrice: 899,
    codFee: 69,
    soldLast24h: 312,
    sizes: ['36', '38', '40', '42', '44', '46', '48'],
    products: [
      { id: 'jn-1', active: true, title: 'Buz Mavisi Yüksek Bel Palazzo Jean', color: 'Buz Mavisi', tag: 'EN ÇOK SATAN', img: 'https://images.unsplash.com/photo-1541099649105-f69ad21f3246?auto=format&fit=crop&w=720&q=80', desc: 'Bacak boyunu uzun gösteren yüksek bel ve geniş paça palazzo denim.' },
      { id: 'jn-2', active: true, title: 'Koyu İndigo Toparlayıcı Straight Jean', color: 'Koyu İndigo', tag: '1 BEDEN İNCE', img: 'https://images.unsplash.com/photo-1582552938357-32b906df40cb?auto=format&fit=crop&w=720&q=80', desc: '%3 elastan katkılı toparlayıcı bel yapısı ile gün boyu konfor.' },
      { id: 'jn-3', active: true, title: 'Gece Siyahı Solmaz Likralı Mom Jean', color: 'Siyah', tag: 'KLASİK', img: 'https://images.unsplash.com/photo-1542272604-787c3835535d?auto=format&fit=crop&w=720&q=80', desc: 'Yıkamada rengi solmayan özel reaktif boyalı siyah mom fit jean.' },
      { id: 'jn-4', active: true, title: 'Vintaj Mavi Rahat Kesim Boyfriend Jean', color: 'Vintaj Mavi', tag: 'YENİ SEZON', img: 'https://images.unsplash.com/photo-1604176354204-9268737828e4?auto=format&fit=crop&w=720&q=80', desc: 'Doğal taş yıkama efektli pamuklu tok denim dokusu.' },
      { id: 'jn-5', active: true, title: 'Füme Gri Yüksek Bel Wide-Leg Jean', color: 'Füme Gri', tag: 'TREND', img: 'https://images.unsplash.com/photo-1475178626620-a4d074967452?auto=format&fit=crop&w=720&q=80', desc: 'Modern şehir stiline uyumlu füme gri geniş paça tasarım.' },
      { id: 'jn-6', active: true, title: 'Kırık Beyaz Dört Mevsim Denim Pantolon', color: 'Kırık Beyaz', tag: 'ŞIK SEÇİM', img: 'https://images.unsplash.com/photo-1584370848010-d7fe6bc767ec?auto=format&fit=crop&w=720&q=80', desc: 'İç göstermeyen yüksek gramajlı ekru/kırık beyaz gabardin-denim.' }
    ]
  },
  {
    id: 'takim-2li',
    active: true,
    badge: 'ALT-ÜST TAM KOMBİN',
    tabTitle: '2 ADET İKİLİ TAKIM (4 PARÇA)',
    tabSub: 'Takım Başı 549,50 ₺',
    heroMain: 'İstediğin 2 Adet Alt-Üst Takım Seç,',
    heroAccent: 'Toplam 4 Parçaya 1.099 ₺ Öde.',
    heroDesc: 'İpeksi modal kumaş alt-üst ikili takımlardan dilediğiniz 2 rengi kutunuza ekleyin (toplam 4 parça giyim); takım başı sadece 549,50 ₺ ödeyin.',
    packName: '2\'li Modal Alt-Üst Takım Kutusu',
    requiredQty: 2,
    bundlePrice: 1099,
    singleRegularPrice: 1199,
    codFee: 69,
    soldLast24h: 195,
    sizes: ['S', 'M', 'L', 'XL'],
    products: [
      { id: 'tk2-1', active: true, title: 'Taş Rengi Fermuarlı Modal İkili Takım', color: 'Taş Rengi', tag: 'FAVORİ SET', img: 'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?auto=format&fit=crop&w=720&q=80', desc: 'Dik yaka yarım fermuarlı üst ve beli kordonlu boru paça eşofman altı ikili set.' },
      { id: 'tk2-2', active: true, title: 'Asil Siyah İpeksi Scuba-Modal Takım', color: 'Siyah', tag: 'ÇOK SATAN', img: 'https://images.unsplash.com/photo-1539109136881-3be0616acf4b?auto=format&fit=crop&w=720&q=80', desc: 'Diz izi yapmayan tok modal kumaş, seyahat ve günlük şıklık için ideal.' },
      { id: 'tk2-3', active: true, title: 'Moka Kahve Rahat Kesim Alt-Üst Takım', color: 'Moka Kahve', tag: 'YENİ RENK', img: 'https://images.unsplash.com/photo-1485230895905-ec40ba36b9bc?auto=format&fit=crop&w=720&q=80', desc: 'Sıcak moka tonunda dökümlü tunik boy üst ve yüksek bel pantolon takım.' },
      { id: 'tk2-4', active: true, title: 'Zeytin Yeşili Kapüşonlu İkili Takım', color: 'Zeytin Yeşili', tag: 'SPOR ŞIK', img: 'https://images.unsplash.com/photo-1509631179647-0177331693ae?auto=format&fit=crop&w=720&q=80', desc: 'Yumuşak dokulu kapüşonlu sweatshirt ve rahat kalıp jogger alt.' }
    ]
  }
];

rawCampaigns.forEach((c, cIdx) => {
  c.products.forEach((p, pIdx) => {
    const nextImg = c.products[(pIdx + 1) % c.products.length].img;
    p.media = buildMediaForProduct(p.img, nextImg, cIdx + pIdx);
  });
});

const DEFAULT_STORE_DATA = {
  siteSettings: {
    domain: 'giyimfirsatlari.com',
    brandName: 'GİYİM FIRSATLARI',
    brandBadge: 'Çok Al Az Öde',
    brandSlogan: 'Kendi Kombin Kutunu Oluştur • Şeffaf Kargo & Kapıda Ödeme',
    logoLetter: 'GF',
    logoUrl: '',
    whatsappNumber: '905550000000',
    countdownMinutes: 222,
    showTopHeroBanner: true,
    showBannerOverlayCarousel: true,
    showSizeAssistant: true,
    shippingStripLabel: 'ŞEFFAF & HIZLI KARGO',
    announcements: [
      'KENDİ KUTUNU OLUŞTUR: İstediğin renk ve bedenleri tek sepette karıştır, toptan fiyatına al',
      'ŞEFFAF KARGO GÜVENCESİ: Paketi kurye yanında açıp görerek ödeme imkanı',
      'AYNI GÜN ÇIKIŞ: Saat 16:00\'a kadar verilen kutu siparişleri bugün kargoda',
      '14 GÜN ÜCRETSİZ DEĞİŞİM & İADE: Beden uymazsa kapıdan ücretsiz değişim'
    ],
    paymentRules: {
      enableOnlineCard: true,
      onlineCardDiscountPct: 5,
      onlineCardFreeShipping: true,
      enableCodCash: true,
      enableCodCard: true
    },
    pixels: {
      metaPixelId: '',
      tiktokPixelId: '',
      ga4Id: '',
      gtmId: ''
    }
  },
  heroBanners: [
    {
      id: 'hb-1',
      active: true,
      type: 'video',
      url: 'https://assets.mixkit.co/videos/34493/34493-720.mp4',
      poster: 'https://images.unsplash.com/photo-1485230895905-ec40ba36b9bc?auto=format&fit=crop&w=1600&q=85',
      tag: '2026 SONBAHAR / KIŞ KAPSÜL FİLMİ',
      title: 'İtalyan Dokulu Triko & Hırkalarda',
      titleItalic: 'Kendi Kutunu Tasarla.',
      desc: 'Sezonun en çok aranan renklerini ve bedenlerini tek sepette özgürce karıştırın; 4\'lü kutuda adet başı sadece 224,75 ₺ ayrıcalığını yakalayın.',
      ctaText: '4\'lü Triko Kutusunu İncele',
      targetCampaignId: 'triko-4lu'
    },
    {
      id: 'hb-2',
      active: true,
      type: 'image',
      url: 'https://images.unsplash.com/photo-1490481651871-ab68de25d43d?auto=format&fit=crop&w=1600&q=85',
      poster: '',
      tag: 'EDİTORYAL VİTRİN • ÇOK AL AZ ÖDE',
      title: '3 Adet Premium Oversize Hırka',
      titleItalic: 'Tek Kutuda 999 ₺.',
      desc: 'Yumuşak selanik örgü dokusu ve doğal düğme detaylarıyla mağaza fiyatının üçte birine gardırobunuzun kurtarıcı hırka setini oluşturun.',
      ctaText: '3\'lü Hırka Paketine Geç',
      targetCampaignId: 'hirka-3lu'
    },
    {
      id: 'hb-3',
      active: true,
      type: 'video',
      url: 'https://assets.mixkit.co/videos/41645/41645-720.mp4',
      poster: 'https://images.unsplash.com/photo-1541099649105-f69ad21f3246?auto=format&fit=crop&w=1600&q=85',
      tag: 'STÜDYO ÇEKİMİ • TOPARLAYICI DENİM',
      title: '1 Beden İnce Gösteren Yüksek Bel Jean',
      titleItalic: '3\'lü Paket 999 ₺.',
      desc: '36\'dan 48 bedene kadar tam kalıp likralı denim pantolonlarda dilediğiniz 3 yıkama rengini tek kutuda birleştirin.',
      ctaText: '3\'lü Jean Kutusunu Oluştur',
      targetCampaignId: 'jean-3lu'
    },
    {
      id: 'hb-4',
      active: true,
      type: 'image',
      url: 'https://images.unsplash.com/photo-1441984904996-e0b6ba687e04?auto=format&fit=crop&w=1600&q=85',
      poster: '',
      tag: 'ŞEFFAF KARGO & KAPIDA ÖDEME GÜVENCESİ',
      title: 'Önce Paketin İçini Kurye Yanında Gör,',
      titleItalic: 'Sonra Güvenle Öde.',
      desc: 'Tüm Türkiye\'ye şeffaf paket gönderimi, 14 gün ücretsiz beden değişimi ve kapıda nakit veya kredi kartı kolaylığı.',
      ctaText: '2\'li Modal Takımları Keşfet',
      targetCampaignId: 'takim-2li'
    }
  ],
  campaigns: rawCampaigns,
  upsells: [
    {
      id: 'up-socks',
      active: true,
      title: '3\'lü Organik Pamuk Kışlık Çorap Paketi',
      desc: 'Kutu siparişine özel 299 ₺ yerine tek tıkla paketinize eklenir.',
      price: 129,
      oldPrice: 299,
      img: 'https://images.unsplash.com/photo-1586350977771-b3b0abd50c82?auto=format&fit=crop&w=160&q=80'
    },
    {
      id: 'up-care',
      active: true,
      title: 'Şarjlı Triko & Kazak Tiftik Temizleyici',
      desc: 'Kazaklarınızı ilk günkü gibi korur. Normal satış fiyatı 349 ₺.',
      price: 149,
      oldPrice: 349,
      img: 'https://images.unsplash.com/photo-1620799140408-edc6dcb6d633?auto=format&fit=crop&w=160&q=80'
    },
    {
      id: 'up-gift',
      active: true,
      title: '🎀 Özel Parfümlü Kraft Hediye Kutusu & Not Kartı',
      desc: 'Özel hediye paketi ve parfümlü pelur kağıdı ile gönderim.',
      price: 49,
      oldPrice: 99,
      img: ''
    }
  ],
  reviews: [
    {
      id: 'rv-1',
      name: 'Elif K.',
      city: 'Kadıköy / İstanbul',
      boxSummary: 'Ekru (M) • Bordo (M) • Siyah (XL) • Haki (XL)',
      comment: 'Tek bir kazağa mağazada 900 TL vermek yerine 4 rengini birden 899 TL\'ye aldım. İkisi kendime M beden, ikisi anneme XL beden seçtim. Farklı beden seçilebilmesi muhteşem!'
    },
    {
      id: 'rv-2',
      name: 'Merve A.',
      city: 'Çankaya / Ankara',
      boxSummary: '3\'lü Oversize Hırka Kutusu (999 ₺)',
      comment: 'Şeffaf poşette geldi, kuryenin yanında renkleri kontrol edip kapıda kartla ödedim. Yumuşacık dokusu var, asla kaşındırmıyor. 3 rengi de birbirinden şık duruyor.'
    },
    {
      id: 'rv-3',
      name: 'Seda T.',
      city: 'Nilüfer / Bursa',
      boxSummary: 'Buz Mavi (40) • Koyu İndigo (40) • Siyah (40)',
      comment: '3 adet yüksek bel jean kutusundan aldım. Kalıplar tam toparlayıcı ve likralı. Sayfadaki beden robotu 40 beden önerdi, üçü de üzerime dikilmiş gibi oturdu.'
    }
  ],
  faqs: [
    {
      id: 'fq-1',
      q: 'Aynı kutuda farklı renk ve farklı bedenler seçebilir miyim?',
      a: 'Evet! Kutunuzdaki her bir ürünü tamamen farklı renkte ve farklı bedende seçebilirsiniz. Örneğin 2 ürünü S beden kendiniz için, 2 ürünü L beden arkadaşınız/aileniz için aynı kampanya kutusuna ekleyebilirsiniz.'
    },
    {
      id: 'fq-2',
      q: 'Şeffaf kargo tam olarak nasıl işliyor?',
      a: 'Tüm siparişlerimiz özel şeffaf kargo poşetiyle gönderilir. Ödeme yapmadan önce paketin dışından seçtiğiniz ürünleri, renkleri ve adetleri net şekilde görerek güvenle teslim alırsınız.'
    },
    {
      id: 'fq-3',
      q: 'Kutum dolduktan sonra seçtiğim bir ürünü değiştirebilir miyim?',
      a: 'Elbette! Kampanya kutunuzun ürün adedi dolduğunda diğer ürünler otomatik olarak pasifleşir. Kutunuzdan 1 veya 2 ürünü ✕ Çıkar butonuyla kaldırdığınız anda tüm ürünler tekrar aktif olur ve dilediğiniz farklı modeli seçebilirsiniz.'
    }
  ],
  orders: [
    {
      id: 'GF-849102',
      createdAt: '2026-11-29T01:15:00.000Z',
      status: 'confirmed',
      customerName: 'Zeynep Kaya',
      customerPhone: '532 418 90 12',
      city: 'İstanbul',
      district: 'Kadıköy',
      address: 'Moda Mah. Bahariye Cad. No:42 D:5',
      campaignId: 'triko-4lu',
      campaignTitle: '4\'lü İtalyan Dokulu Triko Kutusu',
      paymentMethod: 'cod_cash',
      items: [
        { title: 'Ekru Saç Örgü Yumuşak Dokulu Triko', color: 'Ekru', size: 'M', img: 'https://images.unsplash.com/photo-1576566588028-4147f3842f27?auto=format&fit=crop&w=320&q=80' },
        { title: 'Bordo Bisiklet Yaka Premium Triko', color: 'Bordo', size: 'M', img: 'https://images.unsplash.com/photo-1620799140408-edc6dcb6d633?auto=format&fit=crop&w=320&q=80' },
        { title: 'Gece Siyahı Minimalist Triko Kazak', color: 'Siyah', size: 'L', img: 'https://images.unsplash.com/photo-1583743814966-8936f5b7be1a?auto=format&fit=crop&w=320&q=80' },
        { title: 'Sıcak Karamel Balıkçı Yaka Triko', color: 'Karamel', size: 'L', img: 'https://images.unsplash.com/photo-1591047139829-d91aecb6caea?auto=format&fit=crop&w=320&q=80' }
      ],
      upsells: [{ title: '3\'lü Organik Pamuk Kışlık Çorap Paketi', price: 129 }],
      bundleSubtotal: 899,
      upsellTotal: 129,
      shippingFee: 69,
      onlineDiscount: 0,
      grandTotal: 1097
    },
    {
      id: 'GF-849088',
      createdAt: '2026-11-28T21:40:00.000Z',
      status: 'shipped',
      customerName: 'Ayşe Demir',
      customerPhone: '544 812 33 07',
      city: 'Ankara',
      district: 'Çankaya',
      address: 'Bahçelievler 7. Cadde No:18 D:9',
      campaignId: 'hirka-3lu',
      campaignTitle: '3\'lü Selanik Örgü Hırka Kutusu',
      paymentMethod: 'online_card',
      items: [
        { title: 'Yulaf Beji Düğmeli Selanik Örgü Hırka', color: 'Yulaf Beji', size: 'S', img: 'https://images.unsplash.com/photo-1591047139829-d91aecb6caea?auto=format&fit=crop&w=320&q=80' },
        { title: 'Acı Kahve Oversize Cepli Triko Hırka', color: 'Acı Kahve', size: 'M', img: 'https://images.unsplash.com/photo-1544022613-e87ca75a784a?auto=format&fit=crop&w=320&q=80' },
        { title: 'Krem Saç Örgülü Yumuşak Hırka', color: 'Krem', size: 'M', img: 'https://images.unsplash.com/photo-1434389677669-e08b4cac3105?auto=format&fit=crop&w=320&q=80' }
      ],
      upsells: [],
      bundleSubtotal: 999,
      upsellTotal: 0,
      shippingFee: 0,
      onlineDiscount: 50,
      grandTotal: 949
    }
  ]
};

module.exports = { DEFAULT_STORE_DATA };
