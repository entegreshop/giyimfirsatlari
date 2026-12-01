const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DEFAULT_STORE_DATA } = require('./default-data');

const PORT = process.env.PORT || 3098;
const DATA_DIR = path.join(__dirname, 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_FILE = path.join(DATA_DIR, 'store-data.json');
const AUTH_FILE = path.join(DATA_DIR, 'admin-auth.json');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// Bootstrap seed data into Persistent Volume (/app/data) on first container start
(function bootstrapSeedData() {
  const seedDir = path.join(__dirname, 'seed-data');
  if (!fs.existsSync(seedDir)) return;
  try {
    const seedStoreFile = path.join(seedDir, 'store-data.json');
    if (!fs.existsSync(DATA_FILE) && fs.existsSync(seedStoreFile)) {
      fs.copyFileSync(seedStoreFile, DATA_FILE);
    }
    const seedUploadsDir = path.join(seedDir, 'uploads');
    if (fs.existsSync(seedUploadsDir)) {
      for (const fname of fs.readdirSync(seedUploadsDir)) {
        if (fname === '.gitkeep') continue;
        const src = path.join(seedUploadsDir, fname);
        const dst = path.join(UPLOADS_DIR, fname);
        if (!fs.existsSync(dst) && fs.statSync(src).isFile()) {
          fs.copyFileSync(src, dst);
        }
      }
    }
  } catch (err) {
    console.error('[Seed Bootstrap Error]', err.message);
  }
})();

// =========================================================================
// ADMIN AUTHENTICATION (scrypt Salted Hash + HttpOnly Session Cookie)
// =========================================================================
const activeSessions = new Map(); // token -> { username, expiresAt }
const loginAttempts = new Map();  // ip -> { count, resetAt }
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function hashPassword(password, saltHex) {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyPassword(password, salt, expectedHash) {
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function getAuthRecord() {
  if (process.env.ADMIN_PASSWORD) {
    const envUser = process.env.ADMIN_USER || 'admin';
    const { salt, hash } = hashPassword(process.env.ADMIN_PASSWORD, 'env_static_salt_gf_v1');
    return { username: envUser, salt, hash, fromEnv: true };
  }
  if (!fs.existsSync(AUTH_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8'));
  } catch {
    return null;
  }
}

function saveAuthRecord(username, password) {
  const { salt, hash } = hashPassword(password);
  const record = { username: String(username).trim(), salt, hash, updatedAt: new Date().toISOString() };
  fs.writeFileSync(AUTH_FILE, JSON.stringify(record, null, 2), { encoding: 'utf8', mode: 0o600 });
  return record;
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  header.split(';').forEach(part => {
    const idx = part.indexOf('=');
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  });
  return out;
}

function getAuthenticatedSession(req) {
  const cookies = parseCookies(req);
  const sid = cookies.gf_admin_sid;
  if (!sid) return null;
  const sess = activeSessions.get(sid);
  if (!sess) return null;
  if (Date.now() > sess.expiresAt) {
    activeSessions.delete(sid);
    return null;
  }
  return { sid, ...sess };
}

function createAdminSession(res, username) {
  const sid = crypto.randomBytes(32).toString('hex');
  activeSessions.set(sid, { username, expiresAt: Date.now() + SESSION_TTL_MS });
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  res.setHeader('Set-Cookie', `gf_admin_sid=${sid}; HttpOnly; Path=/; Max-Age=${maxAge}; SameSite=Lax`);
}

function clearAdminSession(req, res) {
  const cookies = parseCookies(req);
  if (cookies.gf_admin_sid) activeSessions.delete(cookies.gf_admin_sid);
  res.setHeader('Set-Cookie', 'gf_admin_sid=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax');
}

function checkRateLimit(ip) {
  const now = Date.now();
  const rec = loginAttempts.get(ip);
  if (!rec || now > rec.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  rec.count++;
  return rec.count <= 8;
}

// =========================================================================
// STORE DATA PERSISTENCE
// =========================================================================
function ensureMarketingDefaults(data) {
  if (!data.siteSettings) data.siteSettings = {};
  const defS = DEFAULT_STORE_DATA.siteSettings;
  for (const modKey of ['marketing', 'printTemplates', 'paymentSettings', 'shippingSettings', 'notificationSettings', 'erpSettings', 'xmlFeeds']) {
    if (data.siteSettings[modKey] === undefined) {
      data.siteSettings[modKey] = JSON.parse(JSON.stringify(defS[modKey]));
    } else if (typeof defS[modKey] === 'object' && !Array.isArray(defS[modKey]) && defS[modKey] !== null) {
      for (const k of Object.keys(defS[modKey])) {
        if (data.siteSettings[modKey][k] === undefined) {
          data.siteSettings[modKey][k] = JSON.parse(JSON.stringify(defS[modKey][k]));
        }
      }
    }
  }
  return data;
}

function loadStoreData() {
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(DEFAULT_STORE_DATA, null, 2), 'utf8');
    return JSON.parse(JSON.stringify(DEFAULT_STORE_DATA));
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    return ensureMarketingDefaults(parsed);
  } catch (err) {
    console.error('Failed to parse store-data.json, restoring defaults:', err.message);
    return JSON.parse(JSON.stringify(DEFAULT_STORE_DATA));
  }
}

function extractVerifyToken(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/content\s*=\s*["']([^"']+)["']/i);
  return m ? m[1].trim() : s.replace(/[<>"']/g, '').trim();
}

function escAttr(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function buildStorefrontInjections(siteSettings) {
  const mkt = siteSettings?.marketing || {};
  const pxLegacy = siteSettings?.pixels || {};
  const headParts = [];
  const bodyStartParts = [];
  const bodyEndParts = [];

  // 1. Arama Motorları Doğrulama Meta Etiketleri
  if (mkt.searchEngines?.enabled !== false) {
    const se = mkt.searchEngines || {};
    const g = extractVerifyToken(se.google);
    const fb = extractVerifyToken(se.facebook);
    const yn = extractVerifyToken(se.yandex);
    const bg = extractVerifyToken(se.bing);
    const pn = extractVerifyToken(se.pinterest);
    const ax = extractVerifyToken(se.alexa);
    if (g) headParts.push(`<meta name="google-site-verification" content="${escAttr(g)}" />`);
    if (fb) headParts.push(`<meta name="facebook-domain-verification" content="${escAttr(fb)}" />`);
    if (yn) headParts.push(`<meta name="yandex-verification" content="${escAttr(yn)}" />`);
    if (bg) headParts.push(`<meta name="msvalidate.01" content="${escAttr(bg)}" />`);
    if (pn) headParts.push(`<meta name="p:domain_verify" content="${escAttr(pn)}" />`);
    if (ax) headParts.push(`<meta name="alexaVerifyID" content="${escAttr(ax)}" />`);
  }

  // 2. Google Tag Manager
  const gtmId = (mkt.gtm?.enabled && mkt.gtm?.containerId) ? mkt.gtm.containerId.trim() : (pxLegacy.gtmId || '').trim();
  if (gtmId) {
    const safeGtm = escAttr(gtmId);
    headParts.push(`<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${safeGtm}');</script>`);
    bodyStartParts.push(`<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${safeGtm}" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>`);
  }

  // 3. Google Analytics 4 (GA4) & Google Ads (gtag.js)
  const ga4Id = (mkt.googleAnalytics?.enabled && mkt.googleAnalytics?.measurementId) ? mkt.googleAnalytics.measurementId.trim() : (pxLegacy.ga4Id || '').trim();
  const gAdsId = (mkt.googleAds?.enabled && mkt.googleAds?.conversionId) ? mkt.googleAds.conversionId.trim() : '';
  const primaryGtag = ga4Id || gAdsId;
  if (primaryGtag) {
    headParts.push(`<script async src="https://www.googletagmanager.com/gtag/js?id=${escAttr(primaryGtag)}"></script>`);
    headParts.push(`<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());${ga4Id ? `gtag('config','${escAttr(ga4Id)}');` : ''}${gAdsId ? `gtag('config','${escAttr(gAdsId)}');` : ''}</script>`);
  }

  // 4. Meta (Facebook) Pixel
  const fbPixelId = (mkt.facebookPixel?.enabled !== false && mkt.facebookPixel?.pixelId) ? mkt.facebookPixel.pixelId.trim() : (pxLegacy.metaPixelId || '').trim();
  if (fbPixelId) {
    const safeFb = escAttr(fbPixelId);
    headParts.push(`<script>!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${safeFb}');fbq('track','PageView');</script>`);
  }

  // 5. TikTok Pixel
  const ttPixelId = (mkt.tiktokPixel?.enabled && mkt.tiktokPixel?.pixelId) ? mkt.tiktokPixel.pixelId.trim() : (pxLegacy.tiktokPixelId || '').trim();
  if (ttPixelId) {
    const safeTt = escAttr(ttPixelId);
    headParts.push(`<script>!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.load=function(e,n){var i="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{},ttq._i[e]=[],ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};var o=document.createElement("script");o.type="text/javascript",o.async=!0,o.src=i+"?sdkid="+e+"&lib="+t;var a=document.getElementsByTagName("script")[0];a.parentNode.insertBefore(o,a)};ttq.load('${safeTt}');ttq.page()}(window,document,'ttq');</script>`);
  }

  // 6. Yandex Metrika
  if (mkt.yandexMetrika?.enabled && mkt.yandexMetrika?.counterId) {
    const ymId = String(mkt.yandexMetrika.counterId).replace(/[^0-9]/g, '');
    if (ymId) {
      const webvisor = mkt.yandexMetrika.webvisor !== false;
      const ecom = mkt.yandexMetrika.ecommerceDataLayer !== false;
      headParts.push(`<script>(function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};m[i].l=1*new Date();for(var j=0;j<document.scripts.length;j++){if(document.scripts[j].src===r){return;}}k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)})(window,document,"script","https://mc.yandex.ru/metrika/tag.js","ym");ym(${ymId},"init",{clickmap:true,trackLinks:true,accurateTrackBounce:true,webvisor:${webvisor}${ecom ? ',ecommerce:"dataLayer"' : ''}});</script>`);
    }
  }

  // 7. OpenAI Ads / ChatGPT Attribution Pixel
  if (mkt.openaiAds?.enabled && mkt.openaiAds?.pixelId) {
    const safeOai = escAttr(mkt.openaiAds.pixelId.trim());
    headParts.push(`<meta name="openai-ads-pixel" content="${safeOai}" />`);
    headParts.push(`<script>window.__oaiAdsPixelId="${safeOai}";(function(){try{var u=new URLSearchParams(location.search);var cid=u.get('oai_click_id')||u.get('utm_source');if(cid)sessionStorage.setItem('gf_oai_attr',cid);}catch(e){}})();</script>`);
  }

  // 8. Özel Scriptler (Head, Body Start, Body End)
  if (mkt.scripts?.enabled !== false) {
    if (mkt.scripts?.head && !mkt.scripts.head.startsWith('<!-- Özel Head Scriptleri -->')) {
      headParts.push(mkt.scripts.head);
    } else if (mkt.scripts?.head && mkt.scripts.head.length > 32) {
      headParts.push(mkt.scripts.head);
    }
    if (mkt.scripts?.bodyStart) bodyStartParts.push(mkt.scripts.bodyStart);
    if (mkt.scripts?.bodyEnd && mkt.scripts.bodyEnd !== '<!-- Özel Footer Scriptleri -->') {
      bodyEndParts.push(mkt.scripts.bodyEnd);
    }
  }

  return {
    headHtml: headParts.join('\n  '),
    bodyStartHtml: bodyStartParts.join('\n  '),
    bodyEndHtml: bodyEndParts.join('\n  ')
  };
}

function sanitizePublicSiteSettings(siteSettings) {
  const clone = JSON.parse(JSON.stringify(siteSettings || {}));
  if (clone.marketing) {
    if (clone.marketing.facebookPixel) delete clone.marketing.facebookPixel.capiAccessToken;
    if (clone.marketing.googleAnalytics) delete clone.marketing.googleAnalytics.apiSecret;
    if (clone.marketing.tiktokPixel) delete clone.marketing.tiktokPixel.eventsApiToken;
    if (clone.marketing.openaiAds) delete clone.marketing.openaiAds.conversionApiKey;
  }
  if (clone.paymentSettings) {
    if (clone.paymentSettings.paytr) {
      delete clone.paymentSettings.paytr.merchant_key;
      delete clone.paymentSettings.paytr.merchant_salt;
    }
    delete clone.paymentSettings.posProviders;
  }
  delete clone.notificationSettings;
  delete clone.erpSettings;
  if (clone.shippingSettings?.carriers) {
    clone.shippingSettings.carriers.forEach(c => { if (c.api) delete c.api.apiAuthorization; });
  }
  return clone;
}

function xmlEscape(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function generateLiveXmlFeed(data, feed) {
  const s = data.siteSettings || {};
  const dom = s.domain || 'giyimfirsatlari.com';
  const brand = s.brandName || 'GİYİM FIRSATLARI';
  const curr = feed.currency || 'TRY';
  const currCode = curr === 'TL' ? 'TRY' : curr;
  const marginMult = 1 + ((Number(feed.profit_margin) || 0) / 100);
  const selectedCats = Array.isArray(feed.categories) ? feed.categories : ['all'];
  const includeAllCats = selectedCats.length === 0 || selectedCats.includes('all');

  const camps = (data.campaigns || []).filter(c => {
    if (feed.status === 'Aktif Olanlar' && c.active === false) return false;
    if (!includeAllCats && !selectedCats.includes(c.id)) return false;
    return true;
  });

  const fmt = String(feed.format || '');
  const isRssCatalog = fmt.includes('Google Merchant') || fmt.includes('Facebook') || fmt.includes('TikTok');

  if (isRssCatalog) {
    const itemsXml = [];
    camps.forEach((c, cIdx) => {
      const regPrice = Math.round((Number(c.singleRegularPrice) || Number(c.bundlePrice) || 699) * marginMult * 100) / 100;
      const effUnit = Math.round(((Number(c.bundlePrice) || 899) / (Number(c.requiredQty) || 1)) * marginMult * 100) / 100;
      (c.products || []).forEach((p, pIdx) => {
        if (feed.status === 'Aktif Olanlar' && p.active === false) return;
        const imgUrl = p.img || '';
        if (feed.hide_no_image && !imgUrl) return;
        const barcode = `8690098${String(cIdx + 1).padStart(2, '0')}${String(pIdx + 1).padStart(3, '0')}`;
        itemsXml.push([
          '    <item>',
          `      <g:id>${xmlEscape(p.id)}</g:id>`,
          `      <g:item_group_id>${xmlEscape(c.id)}</g:item_group_id>`,
          `      <g:title>${xmlEscape(p.title + ' (' + (c.tabTitle || c.packName) + ')')}</g:title>`,
          `      <g:description>${xmlEscape(p.desc || c.heroDesc || '')}</g:description>`,
          `      <g:link>https://${xmlEscape(dom)}/#${xmlEscape(c.id)}</g:link>`,
          `      <g:image_link>${xmlEscape(imgUrl.startsWith('http') ? imgUrl : ('https://' + dom + imgUrl))}</g:image_link>`,
          `      <g:brand>${xmlEscape(brand)}</g:brand>`,
          `      <g:condition>new</g:condition>`,
          `      <g:availability>in_stock</g:availability>`,
          `      <g:price>${regPrice.toFixed(2)} ${currCode}</g:price>`,
          `      <g:sale_price>${effUnit.toFixed(2)} ${currCode}</g:sale_price>`,
          `      <g:color>${xmlEscape(p.color || '')}</g:color>`,
          `      <g:size>${xmlEscape((c.sizes || []).join('/'))}</g:size>`,
          feed.add_barcode !== 'Eklenmesin' ? `      <g:gtin>${barcode}</g:gtin>` : '',
          '    </item>'
        ].filter(Boolean).join('\n'));
      });
    });

    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
      '  <channel>',
      `    <title>${xmlEscape(feed.name || brand)}</title>`,
      `    <link>https://${xmlEscape(dom)}/</link>`,
      `    <description>${xmlEscape(s.brandSlogan || '')}</description>`,
      ...itemsXml,
      '  </channel>',
      '</rss>'
    ].join('\n');
  }

  // Özelleştirilmiş Standart / Bayi / Pazaryeri XML
  const urunRows = [];
  camps.forEach((c, cIdx) => {
    const bundlePrice = Math.round((Number(c.bundlePrice) || 0) * marginMult * 100) / 100;
    const singlePrice = Math.round((Number(c.singleRegularPrice) || bundlePrice) * marginMult * 100) / 100;
    const unitBoxPrice = Math.round((bundlePrice / (Number(c.requiredQty) || 1)) * 100) / 100;
    (c.products || []).forEach((p, pIdx) => {
      if (feed.status === 'Aktif Olanlar' && p.active === false) return;
      const barcode = `8690098${String(cIdx + 1).padStart(2, '0')}${String(pIdx + 1).padStart(3, '0')}`;
      const vid = (p.media || []).find(m => m.type === 'video')?.url || '';
      const imgs = (p.media || []).filter(m => m.type === 'image').map((m, i) => `      <Resim${i + 1}>${xmlEscape(m.url)}</Resim${i + 1}>`).join('\n');
      const vars = (c.sizes || []).map((sz, sIdx) => `      <Varyant><Beden>${xmlEscape(sz)}</Beden><Stok>50</Stok><Barkod>${barcode}${sIdx + 1}</Barkod></Varyant>`).join('\n');
      urunRows.push([
        '  <Urun>',
        `    <UrunKodu>${xmlEscape(p.id)}</UrunKodu>`,
        `    <UrunAdi>${xmlEscape(p.title)}</UrunAdi>`,
        `    <Kategori>${xmlEscape(c.packName || c.tabTitle)}</Kategori>`,
        `    <Marka>${xmlEscape(brand)}</Marka>`,
        `    <Renk>${xmlEscape(p.color || '')}</Renk>`,
        `    <ParaBirimi>${xmlEscape(curr)}</ParaBirimi>`,
        `    <TekilListeFiyati>${singlePrice.toFixed(2)}</TekilListeFiyati>`,
        `    <KutuKampanyaAdedi>${Number(c.requiredQty) || 1}</KutuKampanyaAdedi>`,
        `    <KutuToplamFiyati>${bundlePrice.toFixed(2)}</KutuToplamFiyati>`,
        `    <KutuBirimFiyati>${unitBoxPrice.toFixed(2)}</KutuBirimFiyati>`,
        `    <KdvOrani>10</KdvOrani>`,
        feed.add_barcode !== 'Eklenmesin' ? `    <AnaBarkod>${barcode}</AnaBarkod>` : '',
        `    <Aciklama><![CDATA[${p.desc || c.heroDesc || ''}]]></Aciklama>`,
        vid ? `    <VideoUrl>${xmlEscape(vid)}</VideoUrl>` : '',
        '    <Gorseller>',
        imgs || `      <Resim1>${xmlEscape(p.img || '')}</Resim1>`,
        '    </Gorseller>',
        '    <Varyantlar>',
        vars,
        '    </Varyantlar>',
        '  </Urun>'
      ].filter(Boolean).join('\n'));
    });
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<Urunler Magaza="${xmlEscape(dom)}" Format="${xmlEscape(feed.format)}" Tarih="${new Date().toISOString()}">`,
    ...urunRows,
    '</Urunler>'
  ].join('\n');
}

function saveStoreData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function readJsonBody(req, maxBytes = 90 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', chunk => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(obj));
}

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime'
};

function serveStaticFile(req, res, filePath) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_MAP[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);

  const range = req.headers.range;
  if (range && (ext === '.mp4' || ext === '.webm' || ext === '.mov')) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
    const chunkSize = (end - start) + 1;
    const stream = fs.createReadStream(filePath, { start, end });
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType
    });
    stream.pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Cache-Control': (ext === '.html' || ext === '.js') ? 'no-store' : 'public, max-age=3600'
  });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = parsedUrl.pathname;

  try {
    // HEALTHCHECK (Coolify / Docker)
    if (pathname === '/api/health') {
      const data = loadStoreData();
      sendJson(res, 200, {
        ok: true,
        service: 'giyimfirsatlari-platform',
        domain: data.siteSettings?.domain || 'giyimfirsatlari.com',
        uptime: Math.round(process.uptime())
      });
      return;
    }

    // SEO ROBOTS, LLMS.TXT & SITEMAP
    if (pathname === '/robots.txt') {
      const data = loadStoreData();
      const dom = data.siteSettings?.domain || 'giyimfirsatlari.com';
      const rCfg = data.siteSettings?.marketing?.robotsTxt;
      const txt = (rCfg && rCfg.enabled !== false && rCfg.content)
        ? rCfg.content
        : `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/admin\nSitemap: https://${dom}/sitemap.xml\n`;
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(txt);
      return;
    }

    if (pathname === '/llms.txt') {
      const data = loadStoreData();
      const lCfg = data.siteSettings?.marketing?.llmsTxt;
      if (lCfg && lCfg.enabled === false) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('LLMs.txt disabled');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(lCfg?.content || `# ${data.siteSettings?.brandName || 'Giyim Fırsatları'}\nhttps://${data.siteSettings?.domain || 'giyimfirsatlari.com'}/\n`);
      return;
    }

    if (pathname === '/sitemap.xml') {
      const data = loadStoreData();
      const dom = data.siteSettings?.domain || 'giyimfirsatlari.com';
      const now = new Date().toISOString();
      res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' });
      res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://${dom}/</loc><lastmod>${now}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>\n</urlset>`);
      return;
    }

    // OPENAI SHOPPING / AI CATALOG FEED
    if (pathname === '/api/store/openai-feed.json' && req.method === 'GET') {
      const data = loadStoreData();
      if (data.siteSettings?.marketing?.openaiAds?.shoppingFeedEnabled === false) {
        sendJson(res, 404, { error: 'OpenAI Shopping Feed disabled' });
        return;
      }
      const dom = data.siteSettings?.domain || 'giyimfirsatlari.com';
      const feedItems = (data.campaigns || []).filter(c => c.active !== false).map(c => ({
        id: c.id,
        title: c.packName || c.tabTitle,
        description: c.heroDesc,
        bundle_quantity: c.requiredQty,
        price: `${c.bundlePrice} TRY`,
        unit_effective_price: `${((c.bundlePrice || 0) / (c.requiredQty || 1)).toFixed(2)} TRY`,
        availability: 'in_stock',
        url: `https://${dom}/#${c.id}`,
        sizes: c.sizes || [],
        models: (c.products || []).filter(p => p.active !== false).map(p => ({
          id: p.id,
          title: p.title,
          color: p.color,
          image: p.img
        }))
      }));
      sendJson(res, 200, { store: dom, currency: 'TRY', updated_at: new Date().toISOString(), bundles: feedItems });
      return;
    }

    // PUBLIC STOREFRONT CONFIG API (Secret server tokens stripped)
    if (pathname === '/api/store/config' && req.method === 'GET') {
      const data = loadStoreData();
      const activeCampaigns = (data.campaigns || [])
        .filter(c => c.active !== false)
        .map(c => ({
          ...c,
          products: (c.products || []).filter(p => p.active !== false)
        }));
      sendJson(res, 200, {
        siteSettings: sanitizePublicSiteSettings(data.siteSettings),
        heroBanners: (data.heroBanners || []).filter(h => h.active !== false),
        campaigns: activeCampaigns,
        upsells: (data.upsells || []).filter(u => u.active !== false),
        reviews: data.reviews || [],
        faqs: data.faqs || []
      });
      return;
    }

    // PUBLIC CREATE BUNDLE ORDER API
    if (pathname === '/api/store/orders' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const data = loadStoreData();
      const orderId = 'GF-' + Math.floor(100000 + Math.random() * 900000);
      const newOrder = {
        id: orderId,
        createdAt: new Date().toISOString(),
        status: 'pending',
        customerName: String(body.customerName || '').trim(),
        customerPhone: String(body.customerPhone || '').trim(),
        city: String(body.city || '').trim(),
        district: String(body.district || '').trim(),
        address: String(body.address || '').trim(),
        campaignId: body.campaignId || '',
        campaignTitle: body.campaignTitle || '',
        paymentMethod: body.paymentMethod || 'cod_cash',
        items: Array.isArray(body.items) ? body.items : [],
        upsells: Array.isArray(body.upsells) ? body.upsells : [],
        bundleSubtotal: Number(body.bundleSubtotal) || 0,
        upsellTotal: Number(body.upsellTotal) || 0,
        shippingFee: Number(body.shippingFee) || 0,
        onlineDiscount: Number(body.onlineDiscount) || 0,
        grandTotal: Number(body.grandTotal) || 0
      };
      if (!Array.isArray(data.orders)) data.orders = [];
      data.orders.unshift(newOrder);
      saveStoreData(data);
      sendJson(res, 201, { ok: true, order: newOrder });
      return;
    }

    // =========================================================================
    // ADMIN AUTH ROUTES
    // =========================================================================
    if (pathname === '/api/admin/auth/status' && req.method === 'GET') {
      const record = getAuthRecord();
      const sess = getAuthenticatedSession(req);
      sendJson(res, 200, {
        authenticated: Boolean(sess),
        needsSetup: !record,
        username: sess ? sess.username : undefined,
        fromEnv: Boolean(record?.fromEnv)
      });
      return;
    }

    if (pathname === '/api/admin/auth/setup' && req.method === 'POST') {
      const existing = getAuthRecord();
      if (existing) {
        sendJson(res, 403, { error: 'Yönetici hesabı zaten oluşturulmuş.' });
        return;
      }
      const body = await readJsonBody(req);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      if (username.length < 3 || password.length < 6) {
        sendJson(res, 400, { error: 'Kullanıcı adı en az 3, şifre en az 6 karakter olmalıdır.' });
        return;
      }
      const saved = saveAuthRecord(username, password);
      createAdminSession(res, saved.username);
      sendJson(res, 200, { ok: true, username: saved.username });
      return;
    }

    if (pathname === '/api/admin/auth/login' && req.method === 'POST') {
      const ip = req.socket.remoteAddress || 'local';
      if (!checkRateLimit(ip)) {
        sendJson(res, 429, { error: 'Çok fazla başarısız deneme. Lütfen 1 dakika bekleyin.' });
        return;
      }
      const record = getAuthRecord();
      if (!record) {
        sendJson(res, 400, { error: 'Önce yönetici hesabını oluşturun.', needsSetup: true });
        return;
      }
      const body = await readJsonBody(req);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      if (username !== record.username || !verifyPassword(password, record.salt, record.hash)) {
        sendJson(res, 401, { error: 'Kullanıcı adı veya şifre hatalı.' });
        return;
      }
      createAdminSession(res, record.username);
      sendJson(res, 200, { ok: true, username: record.username });
      return;
    }

    if (pathname === '/api/admin/auth/logout' && req.method === 'POST') {
      clearAdminSession(req, res);
      sendJson(res, 200, { ok: true });
      return;
    }

    // PROTECTED ADMIN ROUTES GUARD
    if (pathname.startsWith('/api/admin/')) {
      const sess = getAuthenticatedSession(req);
      if (!sess) {
        sendJson(res, 401, { error: 'Oturum açmanız gerekiyor.', unauthorized: true });
        return;
      }

      if (pathname === '/api/admin/auth/change-password' && req.method === 'POST') {
        const record = getAuthRecord();
        if (record?.fromEnv) {
          sendJson(res, 400, { error: 'Şifre sunucu ortam değişkeni (ADMIN_PASSWORD) ile yönetiliyor.' });
          return;
        }
        const body = await readJsonBody(req);
        if (!record || !verifyPassword(String(body.currentPassword || ''), record.salt, record.hash)) {
          sendJson(res, 401, { error: 'Mevcut şifreniz hatalı.' });
          return;
        }
        const nextUser = String(body.newUsername || record.username).trim();
        const nextPass = String(body.newPassword || '');
        if (nextUser.length < 3 || nextPass.length < 6) {
          sendJson(res, 400, { error: 'Yeni kullanıcı adı en az 3, yeni şifre en az 6 karakter olmalıdır.' });
          return;
        }
        const updated = saveAuthRecord(nextUser, nextPass);
        createAdminSession(res, updated.username);
        sendJson(res, 200, { ok: true, username: updated.username });
        return;
      }

      if (pathname === '/api/admin/config' && req.method === 'GET') {
        sendJson(res, 200, loadStoreData());
        return;
      }

      if (pathname === '/api/admin/config' && req.method === 'PUT') {
        const body = await readJsonBody(req);
        const current = loadStoreData();
        const updated = {
          siteSettings: body.siteSettings || current.siteSettings,
          heroBanners: Array.isArray(body.heroBanners) ? body.heroBanners : current.heroBanners,
          campaigns: Array.isArray(body.campaigns) ? body.campaigns : current.campaigns,
          upsells: Array.isArray(body.upsells) ? body.upsells : current.upsells,
          reviews: Array.isArray(body.reviews) ? body.reviews : current.reviews,
          faqs: Array.isArray(body.faqs) ? body.faqs : current.faqs,
          orders: Array.isArray(body.orders) ? body.orders : current.orders
        };
        saveStoreData(updated);
        sendJson(res, 200, { ok: true, data: updated });
        return;
      }

      if (pathname.startsWith('/api/admin/orders/') && (req.method === 'PATCH' || req.method === 'DELETE')) {
        const orderId = decodeURIComponent(pathname.replace('/api/admin/orders/', ''));
        const data = loadStoreData();
        if (req.method === 'DELETE') {
          data.orders = (data.orders || []).filter(o => o.id !== orderId);
          saveStoreData(data);
          sendJson(res, 200, { ok: true });
          return;
        }
        const body = await readJsonBody(req);
        const target = (data.orders || []).find(o => o.id === orderId);
        if (!target) {
          sendJson(res, 404, { error: 'Sipariş bulunamadı' });
          return;
        }
        if (body.status) target.status = body.status;
        saveStoreData(data);
        sendJson(res, 200, { ok: true, order: target });
        return;
      }

      if (pathname === '/api/admin/upload' && req.method === 'POST') {
        const body = await readJsonBody(req, 90 * 1024 * 1024);
        const rawName = String(body.fileName || 'media.bin').replace(/[^a-zA-Z0-9._-]/g, '_');
        const ext = path.extname(rawName).toLowerCase() || '.bin';
        const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}${ext}`;
        const base64Data = String(body.dataUrl || '').replace(/^data:[^;]+;base64,/, '');
        const buf = Buffer.from(base64Data, 'base64');
        fs.writeFileSync(path.join(UPLOADS_DIR, safeName), buf);
        const isVideo = ['.mp4', '.webm', '.mov', '.m4v'].includes(ext) || String(body.mimeType || '').startsWith('video/');
        sendJson(res, 200, {
          ok: true,
          url: `/uploads/${safeName}`,
          type: isVideo ? 'video' : 'image',
          fileName: rawName
        });
        return;
      }
    }

    // SERVE UPLOADED MEDIA
    if (pathname.startsWith('/uploads/')) {
      const fileName = path.basename(pathname);
      serveStaticFile(req, res, path.join(UPLOADS_DIR, fileName));
      return;
    }

    // HTML ROUTES (Storefront with SSR Marketing/Verification Injection & Admin)
    if (pathname === '/' || pathname === '/index.html') {
      const indexPath = path.join(PUBLIC_DIR, 'index.html');
      let html = fs.readFileSync(indexPath, 'utf8');
      const data = loadStoreData();
      const inj = buildStorefrontInjections(data.siteSettings);
      if (inj.headHtml) html = html.replace('</head>', `  ${inj.headHtml}\n</head>`);
      if (inj.bodyStartHtml) html = html.replace(/<body([^>]*)>/i, `<body$1>\n  ${inj.bodyStartHtml}`);
      if (inj.bodyEndHtml) html = html.replace('</body>', `  ${inj.bodyEndHtml}\n</body>`);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(html);
      return;
    }

    // LIVE XML EXPORT FEEDS (/xml/:id)
    if (pathname.startsWith('/xml/')) {
      const feedId = decodeURIComponent(pathname.replace('/xml/', '').replace(/\.xml$/i, '')).trim();
      const data = loadStoreData();
      const feeds = data.siteSettings?.xmlFeeds || [];
      const feed = feeds.find(f => String(f.id) === feedId) || feeds[0];
      if (!feed) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('XML Feed not found');
        return;
      }
      const xmlOut = generateLiveXmlFeed(data, feed);
      const headers = {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'no-store'
      };
      if (parsedUrl.searchParams.get('download') === '1') {
        headers['Content-Disposition'] = `attachment; filename="${feed.id}.xml"`;
      }
      res.writeHead(200, headers);
      res.end(xmlOut);
      return;
    }

    if (
      pathname === '/admin' ||
      pathname === '/admin/' ||
      pathname === '/admin/index.html' ||
      pathname === '/app/dashboard' ||
      pathname === '/app/store-settings' ||
      pathname === '/app/payment-settings' ||
      pathname === '/app/odeme-yontemleri' ||
      pathname === '/app/shipping-settings' ||
      pathname === '/app/kargo-teslimat' ||
      pathname === '/app/sms-settings' ||
      pathname === '/app/e-fatura' ||
      pathname === '/app/xml-operations'
    ) {
      serveStaticFile(req, res, path.join(PUBLIC_DIR, 'admin.html'));
      return;
    }

    // ROOT MARKETING VERIFICATION FILES (e.g. /ads.txt, /google12345.html, /.well-known/...)
    {
      const data = loadStoreData();
      const vFiles = data.siteSettings?.marketing?.verificationFiles || [];
      const reqPathClean = pathname.replace(/^\/+/, '');
      const matchedVf = vFiles.find(f => String(f.fileName || '').replace(/^\/+/, '') === reqPathClean);
      if (matchedVf) {
        const vfExt = path.extname(matchedVf.fileName || '').toLowerCase();
        const vfMime = MIME_MAP[vfExt] || 'text/plain; charset=utf-8';
        res.writeHead(200, { 'Content-Type': vfMime, 'Cache-Control': 'no-store' });
        res.end(String(matchedVf.content || ''));
        return;
      }
    }

    // STATIC ASSETS
    const safeRel = path.normalize(pathname).replace(/^(\.\.[\/\\])+/, '');
    const candidate = path.join(PUBLIC_DIR, safeRel);
    if (candidate.startsWith(PUBLIC_DIR)) {
      serveStaticFile(req, res, candidate);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  } catch (err) {
    console.error('Server error:', err);
    sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
});

server.listen(PORT, () => {
  console.log(`GiyimFirsatlari.com Platform running:`);
  console.log(`  Storefront : http://localhost:${PORT}/`);
  console.log(`  Admin Panel: http://localhost:${PORT}/admin`);
});
