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
    logoUrl: '/giyimfirsatlari-logo.png',
    logoHeight: 40,
    whatsappNumber: '905550000000',
    countdownMinutes: 222,
    showCarouselBgVideo: true,
    carouselBgOverlayOpacity: 66,
    carouselBgAutoRotate: true,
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
    },
    marketing: {
      searchEngines: {
        enabled: true,
        google: '',
        facebook: '',
        yandex: '',
        bing: '',
        pinterest: '',
        alexa: ''
      },
      facebookPixel: {
        enabled: true,
        pixelId: '',
        capiAccessToken: '',
        testEventCode: '',
        advancedMatching: true,
        catalogContentIds: true
      },
      googleAnalytics: {
        enabled: false,
        measurementId: '',
        apiSecret: '',
        enhancedEcommerce: true
      },
      googleAds: {
        enabled: false,
        conversionId: '',
        purchaseLabel: '',
        addToCartLabel: '',
        remarketing: true
      },
      gtm: {
        enabled: false,
        containerId: '',
        autoDataLayer: true
      },
      openaiAds: {
        enabled: false,
        pixelId: '',
        conversionApiKey: '',
        utmClickAttribution: true,
        shoppingFeedEnabled: true
      },
      tiktokPixel: {
        enabled: false,
        pixelId: '',
        eventsApiToken: '',
        testEventCode: ''
      },
      yandexMetrika: {
        enabled: false,
        counterId: '',
        webvisor: true,
        ecommerceDataLayer: true
      },
      robotsTxt: {
        enabled: true,
        content: 'User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/admin\n\nUser-agent: GPTBot\nAllow: /\n\nUser-agent: OAI-SearchBot\nAllow: /\n\nSitemap: https://giyimfirsatlari.com/sitemap.xml\n'
      },
      llmsTxt: {
        enabled: true,
        content: '# Giyim Fırsatları (giyimfirsatlari.com)\n\n> Kendi Kombin Kutunu Oluştur • Çok Al Az Öde • Şeffaf Kargo & Kapıda Ödeme Güvencesi\n\n## Mağaza Özeti\n- Resmi Adres: https://giyimfirsatlari.com/\n- Satış Modeli: Müşterilerin aynı kutuda farklı renk ve farklı bedenleri (S-XXL / 36-48) tek sabit paket fiyatına birleştirebildiği çoklu giyim kampanya platformu.\n- Teslimat & Ödeme: Tüm Türkiye\'ye Şeffaf Kargo (paketi kurye yanında açıp görerek ödeme), Kapıda Nakit, Kapıda Kredi Kartı ve Online Kartta Ek %5 İndirim + Ücretsiz Kargo.\n- İade & Değişim: 14 gün ücretsiz beden değişimi ve iade garantisi.\n\n## Aktif Kutu Kampanyaları\n- 4\'lü İtalyan Dokulu Triko Kutusu: 4 Adet Seç 899 TL (Adet başı 224,75 TL)\n- 3\'lü Selanik Örgü Oversize Hırka Kutusu: 3 Adet Seç 999 TL (Adet başı 333,00 TL)\n- 3\'lü Toparlayıcı Yüksek Bel Jean Kutusu: 3 Adet Seç 999 TL (Adet başı 333,00 TL)\n- 2\'li Modal Alt-Üst İkili Takım Kutusu (Toplam 4 Parça): 1.099 TL (Takım başı 549,50 TL)\n'
      },
      scripts: {
        enabled: true,
        head: '<!-- Özel Head Scriptleri -->',
        bodyStart: '',
        bodyEnd: '<!-- Özel Footer Scriptleri -->',
        checkoutConversion: ''
      },
      verificationFiles: [
        {
          id: 'vf-ads',
          fileName: 'ads.txt',
          content: '# giyimfirsatlari.com Authorized Digital Sellers\n',
          createdAt: '2026-11-29T01:00:00.000Z'
        }
      ]
    },
    printTemplates: {
      cargoSlip: {
        name: 'Kargo Fişi Şablonu',
        paperSize: 'A5',
        orientation: 'Dikey',
        copies: 1,
        sampleBgUrl: '',
        customWidthMm: 148,
        customHeightMm: 210,
        elements: [
          { id: 'el-logo', type: 'logo', label: 'Mağaza Başlığı & Şeffaf Kargo', x: 16, y: 14, w: 220, h: 40, fontSize: 14, bold: true, border: false, align: 'left' },
          { id: 'el-barcode', type: 'barcode', label: 'Kargo Barkodu (Code128)', x: 248, y: 12, w: 156, h: 52, fontSize: 11, bold: true, border: true, align: 'center' },
          { id: 'el-orderno', type: 'order_meta', label: 'Sipariş No & Tarih', x: 16, y: 62, w: 388, h: 32, fontSize: 11, bold: true, border: true, align: 'left' },
          { id: 'el-receiver', type: 'receiver', label: 'Alıcı Ad Soyad & Telefon', x: 16, y: 102, w: 388, h: 56, fontSize: 13, bold: true, border: true, align: 'left' },
          { id: 'el-address', type: 'address', label: 'Teslimat Adresi & İlçe / İl', x: 16, y: 166, w: 388, h: 68, fontSize: 12, bold: false, border: true, align: 'left' },
          { id: 'el-cod', type: 'payment_cod', label: 'Tahsilat Tipi & Tutar', x: 16, y: 242, w: 388, h: 44, fontSize: 14, bold: true, border: true, align: 'center' },
          { id: 'el-items', type: 'items_table', label: 'Kutu Ürün & Beden Kontrol Listesi', x: 16, y: 294, w: 388, h: 176, fontSize: 11, bold: false, border: true, align: 'left' },
          { id: 'el-sender', type: 'sender', label: 'Gönderici & İade Bilgisi', x: 16, y: 478, w: 388, h: 42, fontSize: 10, bold: false, border: false, align: 'center' }
        ]
      },
      invoiceSlip: { name: 'Fatura / E-Arşiv Şablonu', paperSize: 'A4', orientation: 'Dikey', copies: 1, sampleBgUrl: '' },
      waybillSlip: { name: 'Sevk İrsaliyesi Şablonu', paperSize: 'A5', orientation: 'Dikey', copies: 2, sampleBgUrl: '' },
      productBarcode: { name: 'Ürün Barkod Etiketi', paperSize: 'Termal (100x150 mm)', orientation: 'Yatay', copies: 1, sampleBgUrl: '' }
    },
    paymentSettings: {
      free_shipping_threshold: 1500,
      paytr: {
        active: true,
        min_total: 0,
        max_total: 100000,
        merchant_id: '',
        merchant_key: '',
        merchant_salt: '',
        test_mode: 'Kapalı',
        disable_3d_secure_intl: false,
        installments: [
          { taksit: 'Tek Çekim', oran: 0, active: true },
          { taksit: '2 Taksit', oran: 7.31, active: true },
          { taksit: '3 Taksit', oran: 9.35, active: true },
          { taksit: '4 Taksit', oran: 11.38, active: true },
          { taksit: '5 Taksit', oran: 13.43, active: true },
          { taksit: '6 Taksit', oran: 15.46, active: true },
          { taksit: '7 Taksit', oran: 17.49, active: true },
          { taksit: '8 Taksit', oran: 18.53, active: true },
          { taksit: '9 Taksit', oran: 21.58, active: true },
          { taksit: '10 Taksit', oran: 23.80, active: true },
          { taksit: '11 Taksit', oran: 25.84, active: true },
          { taksit: '12 Taksit', oran: 27.68, active: true }
        ]
      },
      posProviders: [
        { key: 'paytr', name: 'PayTR', active: true, merchantId: '', secretKey: '' },
        { key: 'moka', name: 'Moka', active: false, merchantId: '', secretKey: '' },
        { key: 'param', name: 'Param', active: false, merchantId: '', secretKey: '' },
        { key: 'sipay', name: 'SiPay', active: false, merchantId: '', secretKey: '' },
        { key: 'garanti', name: 'Garanti Bankası Sanal Pos', active: false, merchantId: '', secretKey: '' },
        { key: 'akbank', name: 'Akbank Sanal Pos', active: false, merchantId: '', secretKey: '' },
        { key: 'isbank', name: 'Türkiye İş Bankası Sanal Pos', active: false, merchantId: '', secretKey: '' },
        { key: 'yapikredi', name: 'Yapı Kredi Sanal Pos', active: false, merchantId: '', secretKey: '' },
        { key: 'ziraat', name: 'Ziraat Bankası Sanal Pos', active: false, merchantId: '', secretKey: '' },
        { key: 'qnb', name: 'QNB Finansbank Sanal Pos', active: false, merchantId: '', secretKey: '' },
        { key: 'halkbank', name: 'Halkbank Sanal Pos', active: false, merchantId: '', secretKey: '' },
        { key: 'vakifbank', name: 'VakıfBank Sanal Pos', active: false, merchantId: '', secretKey: '' },
        { key: 'iyzico', name: 'iyzico Sanal Pos', active: false, merchantId: '', secretKey: '' }
      ],
      bank_transfer: {
        active: true,
        name: 'Havale / EFT',
        adjustment_type: 'discount_percentage',
        adjustment_value: 5,
        instructions: 'Havale / EFT ödemelerinizde sipariş numaranızı açıklama kısmına yazınız.\n\nBanka: QNB Finansbank\nIBAN: TR00 0000 0000 0000 0000 0000 00\nAlıcı: Giyim Fırsatları Tekstil',
        min_total: 0,
        max_total: 100000
      },
      cash_on_delivery: {
        active: true,
        name: 'Kapıda Ödeme (Nakit)',
        adjustment_type: 'surcharge_amount',
        adjustment_value: 69,
        instructions: 'Şeffaf kargo paketinizi kurye yanında açıp görerek kapıda nakit ödeyebilirsiniz.',
        min_total: 0,
        max_total: 15000
      },
      card_on_delivery: {
        active: true,
        name: 'Kapıda Ödeme (Kredi Kartı)',
        adjustment_type: 'surcharge_amount',
        adjustment_value: 69,
        instructions: 'Şeffaf kargo paketinizi teslim alırken kurye POS cihazı ile tek çekim ödeyebilirsiniz.',
        min_total: 0,
        max_total: 15000
      }
    },
    shippingSettings: {
      systemType: 'advanced',
      standardShippingEnabled: true,
      standardShippingFee: 69,
      standardShippingCurrency: 'TL',
      standardShippingCartType: 'Tüm sepetlere ekle',
      freeShippingEnabled: true,
      freeShippingThreshold: 1500,
      freeShippingCurrency: 'TL',
      regions: [
        {
          id: 'reg_tr_all',
          countryCode: 'tr',
          countryName: 'Türkiye',
          name: 'Tüm Türkiye (81 İl Şeffaf Kargo)',
          cities: ['İstanbul', 'Ankara', 'İzmir', 'Bursa', 'Antalya', 'Adana', 'Konya', 'Kocaeli', 'Gaziantep', 'Mersin']
        }
      ],
      carriers: [
        {
          id: 'carrier_yurtici',
          key: 'yurtici',
          general: { name: 'YURTİÇİ KARGO', active: true, description: 'Şeffaf Kargo Anlaşmalı Gönderim', sortOrder: 1, taxNumber: '', customerType: 'Hepsi', companyCode: '1191', customDeliveryTime: false, limitCartTotal: false },
          api: { apiActive: true, autoGenerateBarcode: true, markAsShippedOnBranchReceive: true, barcodeGenerationStage: 'Hazırlanıyor', apiAuthorization: '', apiFrom: 'GİYİM FIRSATLARI', branchName: 'MERKEZ' },
          regions: { deliveryType: 'all' }
        },
        {
          id: 'carrier_aras',
          key: 'aras',
          general: { name: 'ARAS KARGO', active: true, description: 'Kapıda Nakit & Kart Tahsilatlı', sortOrder: 2, taxNumber: '', customerType: 'Hepsi', companyCode: '1192', customDeliveryTime: false, limitCartTotal: false },
          api: { apiActive: false, autoGenerateBarcode: true, markAsShippedOnBranchReceive: true, barcodeGenerationStage: 'Yeni Sipariş', apiAuthorization: '', apiFrom: '', branchName: '' },
          regions: { deliveryType: 'all' }
        },
        {
          id: 'carrier_kargoist',
          key: 'kargoist',
          general: { name: 'KARGOİST', active: false, description: 'Aynı Gün & Ertesi Gün Teslimat', sortOrder: 3, taxNumber: '', customerType: 'Hepsi', companyCode: '1193', customDeliveryTime: false, limitCartTotal: false },
          api: { apiActive: false, autoGenerateBarcode: true, markAsShippedOnBranchReceive: true, barcodeGenerationStage: 'Yeni Sipariş', apiAuthorization: '', apiFrom: '', branchName: '' },
          regions: { deliveryType: 'all' }
        },
        {
          id: 'carrier_ptt',
          key: 'ptt',
          general: { name: 'PTT KARGO', active: false, description: 'Tüm İlçe & Köy Teslimatı', sortOrder: 4, taxNumber: '', customerType: 'Hepsi', companyCode: '1194', customDeliveryTime: false, limitCartTotal: false },
          api: { apiActive: false, autoGenerateBarcode: true, markAsShippedOnBranchReceive: true, barcodeGenerationStage: 'Yeni Sipariş', apiAuthorization: '', apiFrom: '', branchName: '' },
          regions: { deliveryType: 'all' }
        },
        {
          id: 'carrier_mng',
          key: 'mng',
          general: { name: 'MNG KARGO', active: false, description: 'DHL eCommerce Standart Teslimat', sortOrder: 5, taxNumber: '', customerType: 'Hepsi', companyCode: '1195', customDeliveryTime: false, limitCartTotal: false },
          api: { apiActive: false, autoGenerateBarcode: true, markAsShippedOnBranchReceive: true, barcodeGenerationStage: 'Yeni Sipariş', apiAuthorization: '', apiFrom: '', branchName: '' },
          regions: { deliveryType: 'all' }
        },
        {
          id: 'carrier_surat',
          key: 'surat',
          general: { name: 'SÜRAT KARGO', active: false, description: 'Standart Kargo', sortOrder: 6, taxNumber: '', customerType: 'Hepsi', companyCode: '1196', customDeliveryTime: false, limitCartTotal: false },
          api: { apiActive: false, autoGenerateBarcode: true, markAsShippedOnBranchReceive: true, barcodeGenerationStage: 'Yeni Sipariş', apiAuthorization: '', apiFrom: '', branchName: '' },
          regions: { deliveryType: 'all' }
        }
      ]
    },
    notificationSettings: {
      email: {
        active: true,
        adminEmail: 'info@giyimfirsatlari.com',
        storeTitle: 'GİYİM FIRSATLARI',
        replyEmail: 'destek@giyimfirsatlari.com',
        service: 'smtp',
        smtpServer: 'smtp.giyimfirsatlari.com',
        smtpProtocol: 'tls',
        smtpPort: '587',
        smtpUser: 'info@giyimfirsatlari.com',
        smtpPassword: '',
        smtpSenderEmail: 'info@giyimfirsatlari.com',
        smtpSenderName: 'GİYİM FIRSATLARI',
        mailjetApiKey: '',
        mailjetApiSecret: ''
      },
      sms: {
        active: false,
        service: 'verimor',
        usercode: '',
        password: '',
        msgheader: 'GIYIMFIRSAT',
        admin_phone: '',
        otpEnabled: false
      },
      whatsapp: {
        active: true,
        service: 'ultramsg',
        adminPhones: '905550000000',
        ultramsgInstanceId: '',
        ultramsgToken: '',
        qpienPhone: '',
        qpienToken: '',
        connexeaseUser: '',
        connexeasePass: ''
      },
      mobilePush: {
        active: false,
        fcmServerKey: ''
      },
      templates: [
        { id: 71, device: 'WhatsApp', title: 'Kutu Siparişiniz Alındı (Şeffaf Kargo)', actionName: 'Yeni sipariş', status: true, customer: true, admin: true, body: 'Merhaba [AD_SOYAD], #[SIPARIS_NO] nolu [PAKET_ADI] kutu siparişiniz alındı! Hazırlanıp şeffaf kargo ile çıkış yapılacaktır.' },
        { id: 70, device: 'SMS', title: 'Siparişiniz Kargoya Verildi', actionName: 'Sipariş kargolandı', status: true, customer: true, admin: false, body: 'Sayın [AD_SOYAD], #[SIPARIS_NO] nolu kutu siparişiniz [KARGO_FIRMA] ile yola çıktı. Takip Kodu: [KARGO_TAKIP]' },
        { id: 69, device: 'E-Posta', title: 'Sipariş Onay & Kutu İçerik Özeti', actionName: 'Yeni sipariş', status: true, customer: true, admin: true, body: 'Sayın [AD_SOYAD], giyimfirsatlari.com üzerinden oluşturduğunuz [SIPARIS_TUTARI] tutarındaki kombin kutunuz hazırlanıyor.' },
        { id: 68, device: 'WhatsApp', title: 'Sepetinizdeki Kombin Kutusu Sizi Bekliyor!', actionName: 'Terk edilmiş sepet bildirimi', status: true, customer: true, admin: false, body: 'Merhaba [AD_SOYAD], seçtiğiniz ürünlerin beden stoğu tükenmeden kutunuzu tamamlayın!' },
        { id: 67, device: 'SMS', title: 'Telefon Numaranı Doğrula (OTP)', actionName: 'Doğrulama kodu', status: true, customer: true, admin: false, body: 'Giyim Fırsatları doğrulama kodunuz: [OTP_KODU]' },
        { id: 66, device: 'E-Posta', title: 'E-Arşiv Faturanız Hazır', actionName: 'Sipariş kargolandı', status: true, customer: true, admin: false, body: 'Sayın [AD_SOYAD], #[SIPARIS_NO] nolu siparişinize ait E-Arşiv faturanız ektedir.' }
      ]
    },
    erpSettings: {
      trendyolEfatura: {
        active: true,
        environment: 'Canlı (Production)',
        supplier_id: '',
        email: 'muhasebe@giyimfirsatlari.com',
        password: '',
        vkn: '',
        tax_office: '',
        earsiv_prefix: 'GFA',
        efatura_prefix: 'GFF',
        default_vat_rate: '10',
        auto_invoice_trigger: 'Sipariş Onaylandığında / Hazırlanırken',
        shipping_fee_mode: 'Faturaya Ayrı Hizmet Kalemi Olarak Ekle',
        send_internet_sale_info: true,
        use_as_despatch: true,
        auto_send_customer_email: true,
        auto_push_to_marketplace: true
      },
      configuredErps: {}
    },
    xmlFeeds: [
      {
        id: 'google-merchant',
        name: 'Google Merchant Katalog (Tüm Kutu & Ürünler)',
        format: 'Google Merchant Katalog',
        currency: 'TL',
        language: 'Türkçe (Türkçe)',
        product_source: 'giyimfirsatlari.com',
        categories: ['all'],
        brands: 'Tüm Markalar',
        price_type: 'Varsayılan Satış Fiyatı',
        status: 'Aktif Olanlar',
        stock_status: 'Stokta Olanlar',
        min_stock: 0,
        add_barcode: 'Eklensin',
        profit_margin: 0,
        hide_no_image: true
      },
      {
        id: 'meta-catalog',
        name: 'Facebook & Instagram Dinamik Ürün Kataloğu',
        format: 'Facebook - Instagram Katalog',
        currency: 'TL',
        language: 'Türkçe (Türkçe)',
        product_source: 'giyimfirsatlari.com',
        categories: ['all'],
        brands: 'Tüm Markalar',
        price_type: 'Varsayılan Satış Fiyatı',
        status: 'Aktif Olanlar',
        stock_status: 'Stokta Olanlar',
        min_stock: 0,
        add_barcode: 'Eklensin',
        profit_margin: 0,
        hide_no_image: true
      },
      {
        id: 'standart-bayi-xml',
        name: 'EntegreShop Standart Pazaryeri & Bayi XML',
        format: 'Özelleştirilmiş XML',
        currency: 'TL',
        language: 'Türkçe (Türkçe)',
        product_source: 'giyimfirsatlari.com',
        categories: ['all'],
        brands: 'Tüm Markalar',
        price_type: 'Varsayılan Satış Fiyatı',
        status: 'Aktif Olanlar',
        stock_status: 'Stokta Olanlar',
        min_stock: 0,
        add_barcode: 'Eklensin',
        profit_margin: 0,
        hide_no_image: true
      }
    ]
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
      type: 'video',
      url: 'https://assets.mixkit.co/videos/42458/42458-720.mp4',
      poster: 'https://images.unsplash.com/photo-1490481651871-ab68de25d43d?auto=format&fit=crop&w=1600&q=85',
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
      type: 'video',
      url: 'https://assets.mixkit.co/videos/39879/39879-720.mp4',
      poster: 'https://images.unsplash.com/photo-1441984904996-e0b6ba687e04?auto=format&fit=crop&w=1600&q=85',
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
