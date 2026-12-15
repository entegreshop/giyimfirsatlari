const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
let sharp = null;
try { sharp = require('sharp'); } catch (e) { sharp = null; }
const { DEFAULT_STORE_DATA } = require('./default-data');

const PORT = process.env.PORT || 3098;
const DATA_DIR = path.join(__dirname, 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const IMG_CACHE_DIR = path.join(UPLOADS_DIR, '.cache');
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_FILE = path.join(DATA_DIR, 'store-data.json');
const AUTH_FILE = path.join(DATA_DIR, 'admin-auth.json');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(IMG_CACHE_DIR, { recursive: true });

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
const liveVisitors = new Map();   // sid -> { lastSeen, device }
const dailySeenSessions = new Map(); // 'YYYY-MM-DD' -> { visitors: Set, carts: Set, checkouts: Set, addresses: Set }

function getTodayKeyTr() {
  const now = new Date(Date.now() + 3 * 3600 * 1000);
  return now.toISOString().slice(0, 10);
}

function getLiveVisitorSnapshot() {
  const cutoff = Date.now() - 10 * 60 * 1000;
  let total = 0, desktop = 0, mobile = 0;
  for (const [sid, rec] of liveVisitors.entries()) {
    if (rec.lastSeen < cutoff) { liveVisitors.delete(sid); continue; }
    total++;
    if (rec.device === 'mobile') mobile++;
    else desktop++;
  }
  const desktopPct = total > 0 ? Math.round((desktop / total) * 100) : 0;
  const mobilePct = total > 0 ? (100 - desktopPct) : 0;
  return { total, desktop, mobile, desktopPct, mobilePct };
}
const SESSIONS_FILE = path.join(DATA_DIR, 'admin-sessions.json');
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function loadPersistedSessions() {
  try {
    if (!fs.existsSync(SESSIONS_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8'));
    const now = Date.now();
    if (raw && typeof raw === 'object') {
      for (const [sid, rec] of Object.entries(raw)) {
        if (rec && rec.username && Number(rec.expiresAt) > now) {
          activeSessions.set(sid, { username: String(rec.username), expiresAt: Number(rec.expiresAt) });
        }
      }
    }
  } catch (err) {
    console.error('Session load error:', err.message);
  }
}

function savePersistedSessions() {
  try {
    const now = Date.now();
    const obj = {};
    for (const [sid, rec] of activeSessions.entries()) {
      if (rec && Number(rec.expiresAt) > now) obj[sid] = rec;
      else activeSessions.delete(sid);
    }
    fs.writeFileSync(SESSIONS_FILE, JSON.stringify(obj, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch (err) {
    console.error('Session save error:', err.message);
  }
}
loadPersistedSessions();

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
  savePersistedSessions();
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  res.setHeader('Set-Cookie', `gf_admin_sid=${sid}; HttpOnly; Path=/; Max-Age=${maxAge}; SameSite=Lax`);
}

function clearAdminSession(req, res) {
  const cookies = parseCookies(req);
  if (cookies.gf_admin_sid) {
    activeSessions.delete(cookies.gf_admin_sid);
    savePersistedSessions();
  }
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
  if (!data.siteSettings.logoUrl && data.siteSettings.logoDisabled !== true) {
    data.siteSettings.logoUrl = defS.logoUrl || '/giyimfirsatlari-logo.png';
  }
  if (!data.siteSettings.logoHeight) {
    data.siteSettings.logoHeight = defS.logoHeight || 40;
  }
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
  if (!data.analytics || typeof data.analytics !== 'object') {
    data.analytics = { daily: {}, resetAt: null };
  }
  if (!data.analytics.daily || typeof data.analytics.daily !== 'object') {
    data.analytics.daily = {};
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

const NOVA_BASE_URL = 'https://webpostman.novakargo.com/restapi/client';
const NOVA_TRACKING_BASE_URL = 'https://webpostman.novakargo.com/tracking';
const NOVA_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const NOVA_STATUS_LABELS = {
  '00': 'Kabul Bekliyor',
  '01': 'Kabul Edildi',
  '10': 'Teslim Edildi',
  '20': 'İade - İade Süreci Başlatıldı',
  '21': 'İade - Göndericiye İade Edildi',
  '22': 'İade - Kurye İade Sürecini Başlattı',
  '23': 'İade - İade Çıkış Şubesine Ulaştı',
  '24': 'İade - Şubeden İade Süreci Başlatıldı',
  '30': 'Teslim Edilemedi - Tekrar Dağıtım Planlamasında',
  '40': 'Transfer Sürecinde',
  '41': 'Teslimat Şubesinde',
  '42': 'Kurye Dağıtımda',
  '50': 'Teslim Edilemedi',
  '60': 'Teslim Edilemedi - Teslimat Şubesinde'
};

function classifyNovaStatus(statuNo, durum, sonuc) {
  const code = String(statuNo ?? '').trim().padStart(2, '0');
  const durumStr = String(durum ?? '').trim();
  const sonucUpper = String(sonuc ?? '').toLocaleUpperCase('tr-TR');
  if (code === '10' || durumStr === '1' || sonucUpper === 'TESLİM' || sonucUpper === 'TESLIM') {
    return { status: 'delivered', phase: 'teslim', label: NOVA_STATUS_LABELS[code] || 'Teslim Edildi', statusCode: code || '10' };
  }
  if (['20', '21', '22', '23', '24'].includes(code) || durumStr === '2' || sonucUpper.includes('İADE') || sonucUpper.includes('IADE')) {
    return { status: 'cancelled', phase: 'iade', label: NOVA_STATUS_LABELS[code] || 'İade Sürecinde', statusCode: code || '20' };
  }
  if (['30', '50', '60'].includes(code) || ['3', '5', '6'].includes(durumStr) || sonucUpper.includes('EDİLEMEDİ') || sonucUpper.includes('EDILEMEDI')) {
    return { status: 'shipped', phase: 'sorunlu', label: NOVA_STATUS_LABELS[code] || 'Sorunlu / Teslim Edilemedi', statusCode: code || '50' };
  }
  if (code === '42') {
    return { status: 'shipped', phase: 'dagitimda', label: 'Kurye Dağıtımda', statusCode: '42' };
  }
  return { status: 'shipped', phase: 'kargoda', label: NOVA_STATUS_LABELS[code] || (sonuc ? String(sonuc) : 'Kargoda'), statusCode: code || '00' };
}

function getNovaTrackingUrl(barcode) {
  return `${NOVA_TRACKING_BASE_URL}?har_kod=${encodeURIComponent(String(barcode || '').trim())}`;
}

function resolveNovaCarrierConfig(data) {
  const carriers = Array.isArray(data?.siteSettings?.shippingSettings?.carriers) ? data.siteSettings.shippingSettings.carriers : [];
  // Priority 1: Explicit "kargonova" carrier with credentials
  let carrier = carriers.find(c => String(c?.key || '').toLowerCase() === 'kargonova' && String(c?.api?.apiAuthorization || '').trim() && String(c?.api?.apiFrom || '').trim());
  // Priority 2: Any carrier whose name mentions "nova" with credentials
  if (!carrier) {
    carrier = carriers.find(c => String(c?.general?.name || '').toLowerCase().includes('nova') && String(c?.api?.apiAuthorization || '').trim() && String(c?.api?.apiFrom || '').trim());
  }
  // Priority 3: "kargoist" (7 Nolu Kargo Firması - Nova Kargo IST branch) with credentials
  if (!carrier) {
    carrier = carriers.find(c => (String(c?.key || '').toLowerCase() === 'kargoist' || String(c?.general?.name || '').toLowerCase().includes('kargoist') || c?.id === 'carrier_kargoist') && String(c?.api?.apiAuthorization || '').trim() && String(c?.api?.apiFrom || '').trim());
  }
  // Priority 4: Any active carrier whose apiFrom contains novakargo
  if (!carrier) {
    carrier = carriers.find(c => String(c?.api?.apiFrom || '').toLowerCase().includes('novakargo') && String(c?.api?.apiAuthorization || '').trim());
  }
  // Priority 5: Fallback kargonova entry for clearer error
  if (!carrier) {
    carrier = carriers.find(c => String(c?.key || '').toLowerCase() === 'kargonova') || null;
  }
  if (!carrier) return null;
  const api = carrier.api || {};
  const general = carrier.general || {};
  return {
    carrier,
    apiAuthorization: String(api.apiAuthorization || '').trim(),
    apiFrom: String(api.apiFrom || '').trim(),
    branchCode: String(api.branchName || '').trim(),
    carrierKey: String(carrier.key || 'kargonova'),
    carrierName: String(general.name || 'KargoNOVA'),
    autoGenerateBarcode: Boolean(api.autoGenerateBarcode),
    active: Boolean(general.active || api.apiActive || (api.apiAuthorization && api.apiFrom))
  };
}

function buildNovaHeaders(cfg, includeFormContentType = false) {
  const headers = {
    Authorization: cfg.apiAuthorization,
    From: cfg.apiFrom,
    'User-Agent': NOVA_USER_AGENT,
    Accept: 'application/json'
  };
  if (includeFormContentType) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  return headers;
}

function formatNovaDecimal2(val, fallback = '1.00') {
  if (val === undefined || val === null || val === '') return fallback;
  const num = Number(String(val).replace(',', '.'));
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return num.toFixed(2);
}

function extractNovaError(result, httpStatus) {
  if (!result) return `Nova Kargo HTTP ${httpStatus} hatası`;
  if (typeof result === 'string') return result;
  const codePrefix = result.code ? `[Kod ${result.code}] ` : '';
  if (Array.isArray(result.result) && result.result.length > 0) return `${codePrefix}${result.result.join(' | ')}`;
  if (result.message && typeof result.message === 'string') return `${codePrefix}${result.message}`;
  if (typeof result.result === 'string' && result.result.trim()) return `${codePrefix}${result.result}`;
  return `${codePrefix}Bilinmeyen Nova Kargo API Hatası (HTTP ${httpStatus})`;
}

async function createNovaConsignment(order, data) {
  const cfg = resolveNovaCarrierConfig(data);
  if (!cfg) {
    return { success: false, error: 'KargoNOVA ayarı bulunamadı. Araçlar > Kargo ve Teslimat ekranından API bilgilerini kaydedin.' };
  }
  if (!cfg.apiAuthorization || !cfg.apiFrom) {
    return { success: false, error: 'Nova Kargo API ayarları eksik (API Yetki Anahtarı veya Gönderici E-Posta/From boş).' };
  }
  const branchCode = cfg.branchCode;
  if (!branchCode) {
    return { success: false, error: 'Nova Kargo Şube Kodu (branch_code) eksik. Örn: IST.' };
  }

  const toTrUpper = (s) => String(s || '').toLocaleUpperCase('tr-TR').trim();
  const isCodCash = order.paymentMethod === 'cod_cash';
  const isCodCard = order.paymentMethod === 'cod_card';
  const orderNum = String(order.id || '').replace(/^#/, '');
  const brandName = (data?.siteSettings?.brandName || 'GİYİM FIRSATLARI').trim();
  const itemsSummary = Array.isArray(order.items) && order.items.length > 0
    ? order.items.map(it => `${it.title || 'Ürün'} (${it.color || ''}/${it.size || ''})`).join(', ').slice(0, 180)
    : `Sipariş #${orderNum}`;

  const formData = new URLSearchParams();
  formData.append('customer', String(order.customerName || 'Müşteri').trim());
  formData.append('province_name', toTrUpper(order.city || 'İSTANBUL'));
  formData.append('county_name', toTrUpper(order.district || 'MERKEZ'));
  formData.append('address', String(order.address || 'Adres belirtilmemiş').trim());
  formData.append('telephone', String(order.customerPhone || '').replace(/\s+/g, '').trim());
  formData.append('branch_code', branchCode);
  formData.append('quantity', '1');
  formData.append('consignment_type_id', '2'); // 2: Paket
  formData.append('amount_type_id', isCodCard ? '6' : '3'); // 3: Nakit / Peşin, 6: Kapıda Kredi Kartı
  formData.append('distribution_type_id', '1'); // 1: Ertesi Gün Teslimat
  if (isCodCash || isCodCard) {
    formData.append('amount', formatNovaDecimal2(order.grandTotal, '0.00'));
  }
  formData.append('currency_name', 'TL');
  formData.append('order_number', orderNum);
  formData.append('output_number', orderNum);
  formData.append('seller', brandName);
  formData.append('summary', itemsSummary);
  formData.append('weight', '1.00');
  formData.append('total_weight', '1.00');
  formData.append('total_bulk', '1.00');

  try {
    const response = await fetch(`${NOVA_BASE_URL}/consignment/add`, {
      method: 'POST',
      headers: buildNovaHeaders(cfg, true),
      body: formData.toString(),
      signal: AbortSignal.timeout(15000)
    });
    const rawText = await response.text();
    let result = null;
    try { result = JSON.parse(rawText); } catch {
      return { success: false, error: `Nova Kargo geçersiz yanıt döndü (HTTP ${response.status}): ${rawText.slice(0, 200)}` };
    }
    const isSuccess = (result?.error === false || result?.error === 'false' || result?.code === '200') && (response.status === 200 || response.status === 201);
    if (isSuccess) {
      const barcode = String(result?.barcode || result?.data?.barcode || '');
      const recordId = result?.record_id ?? result?.data?.record_id ?? '';
      return { success: true, barcode, record_id: recordId, tracking_url: barcode ? getNovaTrackingUrl(barcode) : '', carrierName: cfg.carrierName };
    }
    return { success: false, error: extractNovaError(result, response.status), code: result?.code };
  } catch (err) {
    console.error('[Nova Cargo] API Error:', err.message);
    return { success: false, error: err.message || 'Nova Kargo bağlantı hatası' };
  }
}

async function getNovaBarcodePdf(barcode, data, ext = 'pdf') {
  const cfg = resolveNovaCarrierConfig(data);
  if (!cfg || !cfg.apiAuthorization || !cfg.apiFrom) {
    return { success: false, error: 'Nova Kargo API ayarları eksik.' };
  }
  try {
    const url = new URL(`${NOVA_BASE_URL}/consignment/get_barcode`);
    url.searchParams.append('barcode', String(barcode).trim());
    url.searchParams.append('ext', ext);
    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: buildNovaHeaders(cfg, false),
      signal: AbortSignal.timeout(15000)
    });
    const result = await response.json();
    if (result?.return && Array.isArray(result.return) && result.return.length > 0) {
      const first = result.return[0];
      if (first && (first.error === false || first.error === 'false') && first.barcode) {
        return { success: true, base64: first.barcode, ext: result.ext || ext };
      }
    }
    return { success: false, error: extractNovaError(result, response.status) };
  } catch (err) {
    return { success: false, error: err.message || 'Barkod alma hatası' };
  }
}

async function getNovaMovements(barcode, data) {
  const cfg = resolveNovaCarrierConfig(data);
  if (!cfg || !cfg.apiAuthorization || !cfg.apiFrom) return { success: false, error: 'Nova Kargo API ayarları eksik.' };
  try {
    const response = await fetch(`${NOVA_BASE_URL}/movements/${encodeURIComponent(String(barcode).trim())}`, {
      method: 'GET',
      headers: buildNovaHeaders(cfg, false),
      signal: AbortSignal.timeout(15000)
    });
    const result = await response.json();
    if (result && (result.error === false || result.error === 'false')) {
      const statuNo = String(result.statu_no || '');
      return { success: true, status_code: statuNo, status_label: NOVA_STATUS_LABELS[statuNo] || result.durum || 'Bilinmiyor', tracking_url: result.url || getNovaTrackingUrl(barcode), data: result };
    }
    return { success: false, error: extractNovaError(result, response.status) };
  } catch (err) {
    return { success: false, error: err.message || 'Hareket sorgulama hatası' };
  }
}

async function deleteNovaConsignment(barcode, data) {
  const cfg = resolveNovaCarrierConfig(data);
  if (!cfg || !cfg.apiAuthorization || !cfg.apiFrom) return { success: false, error: 'Nova Kargo API ayarları eksik.' };
  try {
    const response = await fetch(`${NOVA_BASE_URL}/consignment/delete/${encodeURIComponent(String(barcode).trim())}`, {
      method: 'DELETE',
      headers: buildNovaHeaders(cfg, false),
      signal: AbortSignal.timeout(15000)
    });
    const result = await response.json();
    if (result && (result.error === false || result.error === 'false')) {
      return { success: true, message: result.message || 'Kayıt silindi' };
    }
    return { success: false, error: extractNovaError(result, response.status) };
  } catch (err) {
    return { success: false, error: err.message || 'Gönderi silme hatası' };
  }
}

async function trackNovaBulk(barcodes, data) {
  const cfg = resolveNovaCarrierConfig(data);
  if (!cfg || !cfg.apiAuthorization || !cfg.apiFrom) return { success: false, error: 'Nova Kargo API ayarları eksik.', data: [] };
  const cleanBarcodes = barcodes.map(b => String(b || '').trim()).filter(Boolean);
  if (!cleanBarcodes.length) return { success: true, data: [] };
  try {
    const fd = new URLSearchParams();
    fd.append('gonderino', cleanBarcodes.join(','));
    fd.append('durums', '-1');
    const response = await fetch(`${NOVA_BASE_URL}/tracking`, {
      method: 'POST',
      headers: buildNovaHeaders(cfg, true),
      body: fd.toString(),
      signal: AbortSignal.timeout(20000)
    });
    const result = await response.json().catch(() => null);
    if (result && result.error === false && Array.isArray(result.data)) return { success: true, data: result.data };
    const fdAlt = new URLSearchParams();
    fdAlt.append('barkod', cleanBarcodes.join(','));
    fdAlt.append('durums', '-1');
    const resAlt = await fetch(`${NOVA_BASE_URL}/tracking`, {
      method: 'POST',
      headers: buildNovaHeaders(cfg, true),
      body: fdAlt.toString(),
      signal: AbortSignal.timeout(20000)
    });
    const altResult = await resAlt.json().catch(() => null);
    if (altResult && altResult.error === false && Array.isArray(altResult.data)) return { success: true, data: altResult.data };
    return { success: false, error: extractNovaError(result, response.status), data: [] };
  } catch (err) {
    return { success: false, error: err.message || 'Toplu kargo hareket sorgulama hatası', data: [] };
  }
}

async function syncNovaOrdersStatus() {
  const data = loadStoreData();
  const cfg = resolveNovaCarrierConfig(data);
  if (!cfg || !cfg.apiAuthorization || !cfg.apiFrom) return { success: false, checked: 0, updated: 0, error: 'Nova Kargo API ayarları eksik.' };
  const novaOrders = (data.orders || []).filter(o => o && o.novaBarcode && o.status !== 'delivered' && o.status !== 'cancelled');
  if (!novaOrders.length) return { success: true, checked: 0, updated: 0, summary: { teslim: 0, iade: 0, sorunlu: 0, dagitimda: 0, kargoda: 0 } };
  const barcodeToOrder = new Map();
  novaOrders.forEach(o => barcodeToOrder.set(String(o.novaBarcode).trim(), o));
  const allBarcodes = Array.from(barcodeToOrder.keys());
  const trackedByBc = new Map();
  for (let i = 0; i < allBarcodes.length; i += 50) {
    const bulkRes = await trackNovaBulk(allBarcodes.slice(i, i + 50), data);
    if (bulkRes.success && bulkRes.data.length > 0) {
      for (const item of bulkRes.data) {
        [item.gonderino, item.musteribarkod, item.cikisno].map(k => String(k || '').trim()).filter(Boolean).forEach(k => {
          if (barcodeToOrder.has(k)) trackedByBc.set(k, item);
        });
      }
    }
  }
  let updated = 0;
  const summary = { teslim: 0, iade: 0, sorunlu: 0, dagitimda: 0, kargoda: 0 };
  const nowIso = new Date().toISOString();
  for (const [bc, ord] of barcodeToOrder.entries()) {
    let item = trackedByBc.get(bc);
    if (!item && novaOrders.length <= 15) {
      const mov = await getNovaMovements(bc, data);
      if (mov.success && mov.data) {
        item = { statu_no: mov.data.statu_no, durum: mov.data.durum, sonuc: mov.data.sonuc_durum || mov.data.sonuc_aciklama, sube: mov.data.varis_subesi, degisimTarih: mov.data.sonuc_tarihi || mov.data.kabul_tarihi, url: mov.data.url };
      }
    }
    if (!item) continue;
    const classified = classifyNovaStatus(item.statu_no, item.durum, item.sonuc);
    summary[classified.phase] += 1;
    const changed = ord.novaStatusCode !== classified.statusCode || ord.novaPhase !== classified.phase || ord.status !== classified.status;
    ord.status = classified.status;
    ord.novaStatusCode = classified.statusCode;
    ord.novaStatusLabel = classified.label;
    ord.novaPhase = classified.phase;
    ord.novaTrackingUrl = item.url || ord.novaTrackingUrl || getNovaTrackingUrl(bc);
    ord.novaLastSync = nowIso;
    if (changed) updated++;
  }
  saveStoreData(data);
  return { success: true, checked: novaOrders.length, updated, summary };
}

async function testNovaConnection(data, carrierId = '') {
  let cfg = null;
  if (carrierId) {
    const carriers = Array.isArray(data?.siteSettings?.shippingSettings?.carriers) ? data.siteSettings.shippingSettings.carriers : [];
    const exact = carriers.find(c => String(c?.id || '') === String(carrierId));
    if (exact) {
      cfg = {
        carrier: exact,
        apiAuthorization: String(exact.api?.apiAuthorization || '').trim(),
        apiFrom: String(exact.api?.apiFrom || '').trim(),
        branchCode: String(exact.api?.branchName || '').trim(),
        carrierKey: String(exact.key || ''),
        carrierName: String(exact.general?.name || 'KargoNOVA'),
        active: true
      };
    }
  }
  if (!cfg) cfg = resolveNovaCarrierConfig(data);
  if (!cfg || !cfg.apiAuthorization || !cfg.apiFrom) {
    return { success: false, error: 'Nova Kargo API Yetki Anahtarı veya Gönderici E-Posta (From) eksik.' };
  }
  try {
    const url = new URL(`${NOVA_BASE_URL}/consignments`);
    url.searchParams.append('show_page', '1');
    url.searchParams.append('p', '0');
    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: buildNovaHeaders(cfg, false),
      signal: AbortSignal.timeout(15000)
    });
    const rawText = await response.text();
    let result = null;
    try { result = JSON.parse(rawText); } catch {
      return { success: false, httpStatus: response.status, error: `Geçersiz yanıt (HTTP ${response.status}): ${rawText.slice(0, 160)}` };
    }
    if (response.status === 401 || String(result?.code || '') === '401' || /erişim reddedildi|geçersiz api/i.test(String(result?.message || ''))) {
      return { success: false, httpStatus: 401, error: 'Kimlik doğrulama hatası (401). API Yetki Anahtarı veya From e-posta adresini kontrol edin.' };
    }
    if ((response.ok && result?.error !== true) || String(result?.code || '') === '100') {
      return { success: true, httpStatus: response.status, carrierKey: cfg.carrierKey, carrierName: cfg.carrierName, branchCode: cfg.branchCode, message: `Nova Kargo kimlik doğrulama başarılı (${cfg.carrierName} / Şube: ${cfg.branchCode || '-'}). Sipariş göndermeye hazır!` };
    }
    return { success: false, httpStatus: response.status, error: extractNovaError(result, response.status) };
  } catch (err) {
    return { success: false, error: err.message || 'Nova Kargo sunucusuna bağlanılamadı.' };
  }
}

// 10-minute background Nova Kargo live status sync (matching cizgibutik nova-cargo-sync.ts)
setInterval(() => { syncNovaOrdersStatus().catch(() => {}); }, 10 * 60 * 1000);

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
    clone.shippingSettings.carriers.forEach(c => {
      if (c.api) {
        delete c.api.apiAuthorization;
        delete c.api.apiFrom;
      }
    });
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

  const isLongCache = ['.jpg', '.jpeg', '.png', '.webp', '.svg', '.gif', '.woff2', '.mp4', '.webm'].includes(ext);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': (ext === '.html' || ext === '.js') ? 'no-store' : (isLongCache ? 'public, max-age=2592000, immutable' : 'public, max-age=3600')
  });
  fs.createReadStream(filePath).pipe(res);
}

function escapeXmlSeo(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeAttrSeo(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function toAbsUrl(dom, rawUrl) {
  if (!rawUrl) return `https://${dom}/favicon.svg`;
  if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
  return `https://${dom}${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
}

function sendCompressed(req, res, statusCode, contentType, bodyStr, extraHeaders = {}) {
  const buf = Buffer.from(bodyStr, 'utf8');
  const acceptEnc = String(req.headers['accept-encoding'] || '');
  const baseHeaders = {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Vary': 'Accept-Encoding',
    ...extraHeaders
  };
  if (acceptEnc.includes('gzip') && buf.length > 512) {
    const gz = zlib.gzipSync(buf);
    res.writeHead(statusCode, { ...baseHeaders, 'Content-Encoding': 'gzip', 'Content-Length': gz.length });
    res.end(gz);
    return;
  }
  res.writeHead(statusCode, { ...baseHeaders, 'Content-Length': buf.length });
  res.end(buf);
}

function slugifyTr(str) {
  return String(str || '')
    .replace(/Ğ/g, 'g').replace(/ğ/g, 'g')
    .replace(/Ü/g, 'u').replace(/ü/g, 'u')
    .replace(/Ş/g, 's').replace(/ş/g, 's')
    .replace(/İ/g, 'i').replace(/I/g, 'i').replace(/ı/g, 'i')
    .replace(/Ö/g, 'o').replace(/ö/g, 'o')
    .replace(/Ç/g, 'c').replace(/ç/g, 'c')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'paket';
}

function getCampaignSlug(camp) {
  if (!camp) return 'paket';
  const raw = String(camp.slug || '').trim();
  if (raw) return slugifyTr(raw);
  return slugifyTr(camp.tabTitle || camp.packName || camp.id || 'paket');
}

function findCampaignBySlugOrId(campaigns, slugOrId) {
  const clean = decodeURIComponent(String(slugOrId || '')).replace(/^\/+|\/+$/g, '').trim().toLowerCase();
  if (!clean) return null;
  const active = (campaigns || []).filter(c => c && c.active !== false);
  return (
    active.find(c => getCampaignSlug(c) === clean) ||
    active.find(c => String(c.id || '').toLowerCase() === clean) ||
    null
  );
}

function buildSeoPackage(data, targetCamp = null) {
  const s = data.siteSettings || {};
  const dom = s.domain || 'giyimfirsatlari.com';
  const brandName = s.brandName || 'Giyim Fırsatları';
  const activeCamps = (data.campaigns || []).filter(c => c.active !== false);
  const reviews = Array.isArray(data.reviews) ? data.reviews : [];
  const faqs = Array.isArray(data.faqs) ? data.faqs : [];

  const canonicalUrl = targetCamp ? `https://${dom}/${encodeURIComponent(getCampaignSlug(targetCamp))}` : `https://${dom}/`;
  const firstProdWithImg = (targetCamp ? (targetCamp.products || []) : activeCamps.flatMap(c => c.products || []))
    .find(p => p && p.active !== false && p.img);
  const ogImage = toAbsUrl(dom, firstProdWithImg?.img || s.logoUrl || '/favicon.svg');

  const pageTitle = targetCamp
    ? `${targetCamp.packName || targetCamp.tabTitle} — Sadece ${Number(targetCamp.bundlePrice).toLocaleString('tr-TR')} TL | ${brandName}`
    : `${brandName} — Kendi Kombin Kutunu Oluştur | Çok Al Az Öde Kadın Giyim`;

  const packNamesSummary = activeCamps.slice(0, 4).map(c => `${c.tabTitle} (${c.bundlePrice} TL)`).join(', ');
  const pageDesc = targetCamp
    ? `${targetCamp.tabTitle}: ${targetCamp.requiredQty} adet seçili ürün tek kutuda sadece ${targetCamp.bundlePrice} TL! Renk ve bedenleri özgürce karıştırın, şeffaf kargo ve kapıda ödeme güvencesiyle sipariş verin.`
    : `${brandName} (${dom}) ile kendi kombin kutunu oluştur! ${packNamesSummary}. İstediğin renk ve bedenleri karıştır, şeffaf kargo ve kapıda ödeme avantajıyla hemen sipariş ver.`;

  const keywords = [
    'giyim fırsatları', 'giyimfirsatlari.com', 'çok al az öde kadın giyim', 'kendi kutunu oluştur',
    'kombin kutusu', 'kapıda ödemeli kadın giyim', 'şeffaf kargo giyim', 'ucuz kadın giyim paketleri',
    ...activeCamps.map(c => c.tabTitle),
    ...activeCamps.map(c => c.packName)
  ].filter(Boolean).join(', ');

  const shippingDetails = {
    '@type': 'OfferShippingDetails',
    shippingRate: { '@type': 'MonetaryAmount', value: '0', currency: 'TRY' },
    shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'TR' },
    deliveryTime: {
      '@type': 'ShippingDeliveryTime',
      handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 1, unitCode: 'DAY' },
      transitTime: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 3, unitCode: 'DAY' }
    }
  };

  const returnPolicy = {
    '@type': 'MerchantReturnPolicy',
    applicableCountry: 'TR',
    returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
    merchantReturnDays: 14,
    returnMethod: 'https://schema.org/ReturnByMail',
    returnFees: 'https://schema.org/FreeReturn'
  };

  const schemaReviews = reviews.slice(0, 6).map(r => ({
    '@type': 'Review',
    author: { '@type': 'Person', name: r.name || 'Doğrulanmış Müşteri' },
    reviewRating: { '@type': 'Rating', ratingValue: '5', bestRating: '5', worstRating: '1' },
    reviewBody: r.comment || ''
  }));

  const productSchemas = (targetCamp ? [targetCamp] : activeCamps).map((c, idx) => {
    const prods = (c.products || []).filter(p => p.active !== false);
    const images = prods.slice(0, 6).map(p => toAbsUrl(dom, p.img)).filter(Boolean);
    const campUrl = `https://${dom}/${encodeURIComponent(getCampaignSlug(c))}`;
    return {
      '@type': 'Product',
      '@id': `${campUrl}#product`,
      name: `${c.packName || c.tabTitle} (${c.requiredQty} Adet)`,
      description: c.heroDesc || `${c.tabTitle} — ${c.requiredQty} adet seçili ürün tek kutuda ${c.bundlePrice} TL.`,
      sku: c.id,
      category: 'Kadın Giyim > Çoklu Kombin Kutusu',
      image: images.length > 0 ? images : [ogImage],
      brand: { '@type': 'Brand', name: brandName },
      offers: {
        '@type': 'Offer',
        url: campUrl,
        priceCurrency: 'TRY',
        price: String(Number(c.bundlePrice) || 0),
        priceValidUntil: '2027-12-31',
        itemCondition: 'https://schema.org/NewCondition',
        availability: 'https://schema.org/InStock',
        seller: { '@type': 'Organization', name: brandName, url: `https://${dom}/` },
        shippingDetails,
        hasMerchantReturnPolicy: returnPolicy
      },
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: '4.9',
        reviewCount: String(Math.max(48, (c.soldLast24h || 85) + reviews.length)),
        bestRating: '5',
        worstRating: '1'
      },
      ...(idx === 0 && schemaReviews.length > 0 ? { review: schemaReviews } : {})
    };
  });

  const graph = [
    {
      '@type': 'ClothingStore',
      '@id': `https://${dom}/#organization`,
      name: brandName,
      url: `https://${dom}/`,
      logo: toAbsUrl(dom, s.logoUrl || '/favicon.svg'),
      image: ogImage,
      description: pageDesc,
      priceRange: '₺₺',
      areaServed: { '@type': 'Country', name: 'Türkiye' },
      paymentAccepted: 'Kredi Kartı, Banka Kartı, Kapıda Nakit, Kapıda Kredi Kartı',
      currenciesAccepted: 'TRY'
    },
    {
      '@type': 'WebSite',
      '@id': `https://${dom}/#website`,
      url: `https://${dom}/`,
      name: brandName,
      inLanguage: 'tr-TR',
      publisher: { '@id': `https://${dom}/#organization` }
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: targetCamp
        ? [
          { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: `https://${dom}/` },
          { '@type': 'ListItem', position: 2, name: targetCamp.tabTitle, item: canonicalUrl }
        ]
        : [
          { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: `https://${dom}/` }
        ]
    },
    ...productSchemas
  ];

  if (!targetCamp && activeCamps.length > 0) {
    graph.push({
      '@type': 'ItemList',
      name: `${brandName} Çok Al Az Öde Paketleri`,
      numberOfItems: activeCamps.length,
      itemListElement: activeCamps.map((c, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: c.packName || c.tabTitle,
        url: `https://${dom}/${encodeURIComponent(getCampaignSlug(c))}`
      }))
    });
  }

  if (faqs.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: faqs.map(f => ({
        '@type': 'Question',
        name: f.q || '',
        acceptedAnswer: { '@type': 'Answer', text: f.a || '' }
      }))
    });
  }

  const jsonLdStr = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/<\/script/gi, '<\\/script');

  const metaTags = [
    `<meta name="keywords" content="${escapeAttrSeo(keywords)}" />`,
    `<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />`,
    `<meta name="googlebot" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />`,
    `<meta name="author" content="${escapeAttrSeo(brandName)}" />`,
    `<meta name="theme-color" content="#121212" />`,
    `<meta property="og:locale" content="tr_TR" />`,
    `<meta property="og:description" content="${escapeAttrSeo(pageDesc)}" />`,
    `<meta property="og:image" content="${escapeAttrSeo(ogImage)}" />`,
    `<meta property="og:image:alt" content="${escapeAttrSeo(pageTitle)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeAttrSeo(pageTitle)}" />`,
    `<meta name="twitter:description" content="${escapeAttrSeo(pageDesc)}" />`,
    `<meta name="twitter:image" content="${escapeAttrSeo(ogImage)}" />`,
    `<script type="application/ld+json">${jsonLdStr}</script>`,
    targetCamp ? `<script>window.__INITIAL_CAMPAIGN_ID__=${JSON.stringify(targetCamp.id)};</script>` : ''
  ].filter(Boolean).join('\n  ');

  // SSR semantic internal links & crawlable bundle summary
  const seoLinksHtml = activeCamps.map(c => {
    const unitP = Math.round((Number(c.bundlePrice) || 0) / Math.max(1, Number(c.requiredQty) || 1));
    const cSlug = getCampaignSlug(c);
    return `<a href="/${encodeURIComponent(cSlug)}" onclick="event.preventDefault(); selectCampaign('${escapeAttrSeo(c.id)}'); document.getElementById('urun-koleksiyonu')?.scrollIntoView({behavior:'smooth'});" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-alabaster hover:bg-sand border border-line text-xs font-bold text-ink transition">${escapeAttrSeo(c.tabTitle)} · <span class="font-mono text-emeraldLux-600">${Number(c.bundlePrice).toLocaleString('tr-TR')} ₺</span> <span class="text-[10px] text-neutral-500">(Adet ~${unitP} ₺)</span></a>`;
  }).join(' ');

  return { pageTitle, pageDesc, canonicalUrl, metaTags, seoLinksHtml };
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
      const activeCamps = (data.campaigns || []).filter(c => c.active !== false);
      const urls = [];

      // Home URL + top product images
      const homeImgs = activeCamps
        .flatMap(c => (c.products || []).filter(p => p.active !== false && p.img).slice(0, 3))
        .slice(0, 12)
        .map(p => `    <image:image><image:loc>${escapeXmlSeo(toAbsUrl(dom, p.img))}</image:loc><image:title>${escapeXmlSeo(p.title)}</image:title></image:image>`)
        .join('\n');
      urls.push(`  <url>\n    <loc>https://${dom}/</loc>\n    <lastmod>${now}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n${homeImgs}\n  </url>`);

      // Per-campaign SEO URLs (/:slug)
      for (const c of activeCamps) {
        const cSlug = getCampaignSlug(c);
        const cImgs = (c.products || [])
          .filter(p => p.active !== false && p.img)
          .slice(0, 8)
          .map(p => `    <image:image><image:loc>${escapeXmlSeo(toAbsUrl(dom, p.img))}</image:loc><image:title>${escapeXmlSeo(p.title + ' - ' + (c.tabTitle || ''))}</image:title></image:image>`)
          .join('\n');
        urls.push(`  <url>\n    <loc>https://${dom}/${encodeURIComponent(cSlug)}</loc>\n    <lastmod>${now}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>0.9</priority>\n${cImgs}\n  </url>`);
      }

      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join('\n')}\n</urlset>`;
      sendCompressed(req, res, 200, 'application/xml; charset=utf-8', xml, { 'Cache-Control': 'public, max-age=1800' });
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
          slug: getCampaignSlug(c),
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

    // PUBLIC CUSTOMER REVIEW SUBMISSION & HELPFUL VOTE API
    if (pathname === '/api/store/reviews' && req.method === 'POST') {
      const body = await readJsonBody(req, 6 * 1024 * 1024);
      const comment = String(body.comment || '').trim().slice(0, 1200);
      if (!comment || comment.length < 3) {
        sendJson(res, 400, { error: 'Lütfen yorumunuzu yazınız.' });
        return;
      }
      const data = loadStoreData();
      if (!Array.isArray(data.reviews)) data.reviews = [];
      let photoUrl = '';
      if (typeof body.photoDataUrl === 'string' && body.photoDataUrl.startsWith('data:image/')) {
        const m = body.photoDataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
        if (m) {
          const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
          const buf = Buffer.from(m[2], 'base64');
          if (buf.length <= 4 * 1024 * 1024) {
            const fname = `rev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${ext}`;
            fs.writeFileSync(path.join(UPLOADS_DIR, fname), buf);
            photoUrl = `/uploads/${fname}`;
          }
        }
      }
      const nowTr = new Date(Date.now() + 3 * 3600 * 1000);
      const monthsTr = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
      const dateLabel = `${String(nowTr.getUTCDate()).padStart(2, '0')} ${monthsTr[nowTr.getUTCMonth()]} ${nowTr.getUTCFullYear()}`;
      const newRev = {
        id: 'rev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        name: String(body.name || 'Müşteri').trim().slice(0, 60) || 'Müşteri',
        city: String(body.city || '').trim().slice(0, 40),
        rating: Math.min(5, Math.max(1, parseInt(body.rating, 10) || 5)),
        fit: String(body.fit || 'Tam Kalıp').trim().slice(0, 40),
        variant: String(body.variant || '').trim().slice(0, 40),
        pack: String(body.pack || '').trim().slice(0, 80),
        comment,
        photoUrl,
        date: dateLabel,
        helpfulCount: 0,
        verified: true
      };
      data.reviews.unshift(newRev);
      saveStoreData(data);
      sendJson(res, 200, { ok: true, review: newRev, reviews: data.reviews });
      return;
    }

    if (pathname === '/api/store/reviews/helpful' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const revId = String(body.id || '').trim();
      const data = loadStoreData();
      const target = (data.reviews || []).find(r => String(r.id || '') === revId);
      if (target) {
        target.helpfulCount = (Number(target.helpfulCount) || 0) + 1;
        saveStoreData(data);
        sendJson(res, 200, { ok: true, helpfulCount: target.helpfulCount });
        return;
      }
      sendJson(res, 200, { ok: true, helpfulCount: 1 });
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
        trafficSource: String(body.trafficSource || 'direct').trim().toLowerCase(),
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

      // Server-Side Meta Conversions API (CAPI) Purchase with Deduplication (event_id)
      const fbCfg = data.siteSettings?.marketing?.facebookPixel || {};
      const eventId = String(body.eventId || ('gf_pur_' + orderId));
      if (fbCfg.enabled !== false && fbCfg.pixelId && fbCfg.capiAccessToken) {
        try {
          const sha256 = (v) => v ? crypto.createHash('sha256').update(String(v).trim().toLowerCase()).digest('hex') : undefined;
          const cleanPhone = String(newOrder.customerPhone || '').replace(/\D/g, '');
          const normPhone = cleanPhone ? (cleanPhone.startsWith('90') ? cleanPhone : '90' + cleanPhone.replace(/^0/, '')) : '';
          const nameParts = String(newOrder.customerName || '').trim().split(/\s+/);
          const clientIp = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || '';
          const capiPayload = {
            data: [{
              event_name: 'Purchase',
              event_time: Math.floor(Date.now() / 1000),
              event_id: eventId,
              action_source: 'website',
              event_source_url: String(body.eventSourceUrl || `https://${data.siteSettings?.domain || 'giyimfirsatlari.com'}/`),
              user_data: {
                client_ip_address: clientIp || undefined,
                client_user_agent: req.headers['user-agent'] || undefined,
                ph: normPhone ? [sha256(normPhone)] : undefined,
                fn: nameParts[0] ? [sha256(nameParts[0])] : undefined,
                ln: nameParts.length > 1 ? [sha256(nameParts.slice(1).join(' '))] : undefined,
                ct: newOrder.city ? [sha256(newOrder.city)] : undefined,
                country: [sha256('tr')]
              },
              custom_data: {
                currency: 'TRY',
                value: Number(newOrder.grandTotal) || 0,
                content_type: 'product',
                content_ids: (newOrder.items || []).map(i => i.productId || i.title),
                num_items: (newOrder.items || []).length || 1,
                order_id: orderId
              }
            }],
            ...(fbCfg.testEventCode ? { test_event_code: String(fbCfg.testEventCode).trim() } : {})
          };
          const postData = JSON.stringify(capiPayload);
          const capiReq = https.request({
            hostname: 'graph.facebook.com',
            path: `/v20.0/${encodeURIComponent(String(fbCfg.pixelId).trim())}/events?access_token=${encodeURIComponent(String(fbCfg.capiAccessToken).trim())}`,
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(postData) }
          }, (capiRes) => { capiRes.resume(); });
          capiReq.on('error', () => { });
          capiReq.write(postData);
          capiReq.end();
        } catch (capiErr) { }
      }

      sendJson(res, 201, { ok: true, order: newOrder, eventId });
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

    // PUBLIC REAL-TIME ANALYTICS TRACKER (page_view, heartbeat, add_to_cart, begin_checkout, address_entered)
    if (pathname === '/api/store/analytics' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const event = String(body.event || 'page_view').trim();
      const sid = String(body.sid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || ('anon_' + getClientIp(req));
      const device = body.device === 'mobile' ? 'mobile' : 'desktop';
      liveVisitors.set(sid, { lastSeen: Date.now(), device });

      const allowedEvents = { page_view: 'visitors', add_to_cart: 'carts', begin_checkout: 'checkouts', address_entered: 'addresses' };
      const bucket = allowedEvents[event];
      if (bucket) {
        const dayKey = getTodayKeyTr();
        if (!dailySeenSessions.has(dayKey)) {
          dailySeenSessions.set(dayKey, { visitors: new Set(), carts: new Set(), checkouts: new Set(), addresses: new Set() });
        }
        const seen = dailySeenSessions.get(dayKey)[bucket];
        if (!seen.has(sid)) {
          seen.add(sid);
          const data = loadStoreData();
          if (!data.analytics.daily[dayKey]) {
            data.analytics.daily[dayKey] = { visitors: 0, carts: 0, checkouts: 0, addresses: 0, sources: {} };
          }
          data.analytics.daily[dayKey][bucket] = (Number(data.analytics.daily[dayKey][bucket]) || 0) + 1;
          if (bucket === 'visitors') {
            const rawSrc = String(body.source || 'direct').toLowerCase().trim();
            const safeSrc = ['instagram', 'facebook', 'tiktok', 'google', 'direct'].includes(rawSrc) ? rawSrc : 'direct';
            if (!data.analytics.daily[dayKey].sources || typeof data.analytics.daily[dayKey].sources !== 'object') {
              data.analytics.daily[dayKey].sources = {};
            }
            data.analytics.daily[dayKey].sources[safeSrc] = (Number(data.analytics.daily[dayKey].sources[safeSrc]) || 0) + 1;
          }
          saveStoreData(data);
        }
      }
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
        const d = loadStoreData();
        d.liveAnalytics = getLiveVisitorSnapshot();
        sendJson(res, 200, d);
        return;
      }

      if (pathname === '/api/admin/reset-analytics' && req.method === 'POST') {
        const current = loadStoreData();
        // Only reset orders & analytics; NEVER touch siteSettings, campaigns, heroBanners, upsells, reviews, faqs
        current.orders = [];
        current.analytics = { daily: {}, resetAt: new Date().toISOString() };
        liveVisitors.clear();
        dailySeenSessions.clear();
        saveStoreData(current);
        current.liveAnalytics = getLiveVisitorSnapshot();
        sendJson(res, 200, { ok: true, data: current });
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
          orders: Array.isArray(body.orders) ? body.orders : current.orders,
          analytics: (body.analytics && typeof body.analytics === 'object') ? body.analytics : (current.analytics || { daily: {}, resetAt: null })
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
        let novaResult = null;
        if (body.status === 'shipped' && !target.novaBarcode) {
          const novaCfg = resolveNovaCarrierConfig(data);
          if (novaCfg && novaCfg.active && novaCfg.autoGenerateBarcode) {
            novaResult = await createNovaConsignment(target, data);
            if (novaResult.success && novaResult.barcode) {
              target.novaBarcode = novaResult.barcode;
              target.novaRecordId = novaResult.record_id;
              target.novaTrackingUrl = novaResult.tracking_url || getNovaTrackingUrl(novaResult.barcode);
              target.carrierBarcode = novaResult.barcode;
              target.carrierName = novaResult.carrierName || 'KargoNOVA';
            }
          }
        }
        saveStoreData(data);
        sendJson(res, 200, { ok: true, order: target, nova: novaResult });
        return;
      }

      if (pathname === '/api/admin/kargonova/test' && req.method === 'GET') {
        const data = loadStoreData();
        const carrierId = String(parsedUrl.searchParams.get('carrierId') || '').trim();
        const tRes = await testNovaConnection(data, carrierId);
        sendJson(res, tRes.success ? 200 : 400, { ok: tRes.success, ...tRes });
        return;
      }

      if (pathname === '/api/admin/kargonova/sync' && req.method === 'GET') {
        const sRes = await syncNovaOrdersStatus();
        sendJson(res, sRes.success ? 200 : 400, { ok: sRes.success, ...sRes });
        return;
      }

      if (pathname === '/api/admin/kargonova/movements' && req.method === 'GET') {
        const barcode = String(parsedUrl.searchParams.get('barcode') || '').trim();
        if (!barcode) { sendJson(res, 400, { ok: false, error: 'Barkod parametresi gerekli' }); return; }
        const data = loadStoreData();
        const mRes = await getNovaMovements(barcode, data);
        sendJson(res, mRes.success ? 200 : 400, { ok: mRes.success, ...mRes });
        return;
      }

      if (pathname === '/api/admin/kargonova/consignment' && req.method === 'DELETE') {
        const barcode = String(parsedUrl.searchParams.get('barcode') || '').trim();
        if (!barcode) { sendJson(res, 400, { ok: false, error: 'Barkod parametresi gerekli' }); return; }
        const data = loadStoreData();
        const dRes = await deleteNovaConsignment(barcode, data);
        sendJson(res, dRes.success ? 200 : 400, { ok: dRes.success, ...dRes });
        return;
      }

      if (pathname === '/api/admin/kargonova/send' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const orderId = String(body.orderId || '').trim();
        const data = loadStoreData();
        const target = (data.orders || []).find(o => o.id === orderId);
        if (!target) {
          sendJson(res, 404, { ok: false, error: 'Sipariş bulunamadı' });
          return;
        }
        if (target.novaBarcode) {
          sendJson(res, 200, { ok: true, alreadySent: true, barcode: target.novaBarcode, tracking_url: target.novaTrackingUrl || getNovaTrackingUrl(target.novaBarcode), order: target });
          return;
        }
        const novaRes = await createNovaConsignment(target, data);
        if (!novaRes.success) {
          sendJson(res, 400, { ok: false, error: novaRes.error });
          return;
        }
        target.novaBarcode = novaRes.barcode;
        target.novaRecordId = novaRes.record_id;
        target.novaTrackingUrl = novaRes.tracking_url || getNovaTrackingUrl(novaRes.barcode);
        target.carrierBarcode = novaRes.barcode;
        target.carrierName = novaRes.carrierName || 'KargoNOVA';
        if (body.markShipped !== false) target.status = 'shipped';
        saveStoreData(data);
        sendJson(res, 200, { ok: true, barcode: novaRes.barcode, record_id: novaRes.record_id, tracking_url: target.novaTrackingUrl, order: target });
        return;
      }

      if (pathname === '/api/admin/kargonova/bulk-send' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const orderIds = Array.isArray(body.orderIds) ? body.orderIds : [];
        const data = loadStoreData();
        const results = [];
        for (const oid of orderIds) {
          const target = (data.orders || []).find(o => o.id === oid);
          if (!target) { results.push({ orderId: oid, ok: false, error: 'Bulunamadı' }); continue; }
          if (target.novaBarcode) { results.push({ orderId: oid, ok: true, alreadySent: true, barcode: target.novaBarcode }); continue; }
          const novaRes = await createNovaConsignment(target, data);
          if (novaRes.success && novaRes.barcode) {
            target.novaBarcode = novaRes.barcode;
            target.novaRecordId = novaRes.record_id;
            target.novaTrackingUrl = novaRes.tracking_url || getNovaTrackingUrl(novaRes.barcode);
            target.carrierBarcode = novaRes.barcode;
            target.carrierName = novaRes.carrierName || 'KargoNOVA';
            target.status = 'shipped';
            results.push({ orderId: oid, ok: true, barcode: novaRes.barcode });
          } else {
            results.push({ orderId: oid, ok: false, error: novaRes.error });
          }
        }
        saveStoreData(data);
        sendJson(res, 200, { ok: true, results });
        return;
      }

      if (pathname === '/api/admin/kargonova/barcode' && req.method === 'GET') {
        const barcode = String(parsedUrl.searchParams.get('barcode') || '').trim();
        if (!barcode) {
          sendJson(res, 400, { ok: false, error: 'Barkod parametresi gerekli' });
          return;
        }
        const data = loadStoreData();
        const extParam = String(parsedUrl.searchParams.get('ext') || 'pdf').toLowerCase();
        const ext = (extParam === 'png' || extParam === 'zpl') ? extParam : 'pdf';
        const pdfRes = await getNovaBarcodePdf(barcode, data, ext);
        if (!pdfRes.success) {
          sendJson(res, 404, { ok: false, error: pdfRes.error });
          return;
        }
        sendJson(res, 200, { ok: true, base64: pdfRes.base64, ext: pdfRes.ext });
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

    // SERVE UPLOADED MEDIA (with on-the-fly WebP resizing + disk cache for blazing fast page loads)
    if (pathname.startsWith('/uploads/')) {
      const fileName = path.basename(pathname);
      const origPath = path.join(UPLOADS_DIR, fileName);
      const reqW = parseInt(parsedUrl.searchParams.get('w') || '0', 10);
      const ext = path.extname(fileName).toLowerCase();
      if (sharp && reqW > 0 && ['.png', '.jpg', '.jpeg', '.webp'].includes(ext) && fs.existsSync(origPath)) {
        try {
          const allowedWidths = [180, 320, 420, 640, 960, 1280];
          const snapW = allowedWidths.find(w => w >= reqW) || 1280;
          const q = Math.min(90, Math.max(55, parseInt(parsedUrl.searchParams.get('q') || '78', 10) || 78));
          const cacheFile = path.join(IMG_CACHE_DIR, `${fileName}.w${snapW}.q${q}.webp`);
          if (!fs.existsSync(cacheFile)) {
            await sharp(origPath)
              .rotate()
              .resize({ width: snapW, withoutEnlargement: true })
              .webp({ quality: q, effort: 4 })
              .toFile(cacheFile);
          }
          const stat = fs.statSync(cacheFile);
          res.writeHead(200, {
            'Content-Type': 'image/webp',
            'Content-Length': stat.size,
            'Cache-Control': 'public, max-age=31536000, immutable'
          });
          fs.createReadStream(cacheFile).pipe(res);
          return;
        } catch (imgErr) {
          console.error('Image optimize fallback:', imgErr.message);
        }
      }
      serveStaticFile(req, res, origPath);
      return;
    }

    // HTML ROUTES (Storefront with SSR SEO + JSON-LD + Marketing Injection & /:slug or /paket/:id SEO URLs)
    {
      const dataForRoute = loadStoreData();
      let matchedRouteCamp = null;
      const isRootStorefront = pathname === '/' || pathname === '/index.html';
      const isLegacyPaket = pathname.startsWith('/paket/');
      const cleanSeg = pathname.replace(/^\/+|\/+$/g, '');
      const isPotentialSlug =
        !isRootStorefront &&
        !isLegacyPaket &&
        cleanSeg &&
        !cleanSeg.includes('/') &&
        !cleanSeg.includes('.') &&
        !['admin', 'api', 'app', 'uploads', 'xml', 'robots.txt', 'sitemap.xml'].includes(cleanSeg.toLowerCase());

      if (isLegacyPaket) {
        matchedRouteCamp = findCampaignBySlugOrId(dataForRoute.campaigns, pathname.replace(/^\/paket\//, ''));
      } else if (isPotentialSlug) {
        matchedRouteCamp = findCampaignBySlugOrId(dataForRoute.campaigns, cleanSeg);
      }

      if (isRootStorefront || isLegacyPaket || matchedRouteCamp) {
        const indexPath = path.join(PUBLIC_DIR, 'index.html');
        let html = fs.readFileSync(indexPath, 'utf8');
        const data = dataForRoute;
        const targetCamp = matchedRouteCamp;
        const seo = buildSeoPackage(data, targetCamp);
        const inj = buildStorefrontInjections(data.siteSettings);

        // Update dynamic SSR title, description, canonical & og tags
        html = html.replace(/<title id="pageMetaTitle">[\s\S]*?<\/title>/i, `<title id="pageMetaTitle">${escapeAttrSeo(seo.pageTitle)}</title>`);
        html = html.replace(/<meta name="description" content="[^"]*"\s*\/?>/i, `<meta name="description" content="${escapeAttrSeo(seo.pageDesc)}" />`);
        html = html.replace(/<link rel="canonical" href="[^"]*"\s*\/?>/i, `<link rel="canonical" href="${escapeAttrSeo(seo.canonicalUrl)}" />`);
        html = html.replace(/<meta property="og:title" content="[^"]*"\s*\/?>/i, `<meta property="og:title" content="${escapeAttrSeo(seo.pageTitle)}" />`);
        html = html.replace(/<meta property="og:url" content="[^"]*"\s*\/?>/i, `<meta property="og:url" content="${escapeAttrSeo(seo.canonicalUrl)}" />`);
        html = html.replace('<!-- SSR_SEO_LINKS -->', seo.seoLinksHtml);

        const combinedHead = [seo.metaTags, inj.headHtml].filter(Boolean).join('\n  ');
        const activeCampaigns = (data.campaigns || [])
          .filter(c => c.active !== false)
          .map(c => ({ ...c, slug: getCampaignSlug(c), products: (c.products || []).filter(p => p.active !== false) }));
        const initialStorePayload = {
          siteSettings: sanitizePublicSiteSettings(data.siteSettings),
          heroBanners: (data.heroBanners || []).filter(h => h.active !== false),
          campaigns: activeCampaigns,
          upsells: (data.upsells || []).filter(u => u.active !== false),
          reviews: data.reviews || [],
          faqs: data.faqs || []
        };
        const safeStoreJson = JSON.stringify(initialStorePayload).replace(/<\//g, '<\\/').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
        const initCampIdJson = JSON.stringify(targetCamp ? targetCamp.id : null);
        const bootScript = `<script>window.__INITIAL_CAMPAIGN_ID__=${initCampIdJson};window.__INITIAL_STORE_CONFIG__=${safeStoreJson};</script>`;
        const headInject = [combinedHead, bootScript].filter(Boolean).join('\n  ');
        if (headInject) html = html.replace('</head>', `  ${headInject}\n</head>`);
        if (inj.bodyStartHtml) html = html.replace(/<body([^>]*)>/i, `<body$1>\n  ${inj.bodyStartHtml}`);
        if (inj.bodyEndHtml) html = html.replace('</body>', `  ${inj.bodyEndHtml}\n</body>`);

        sendCompressed(req, res, 200, 'text/html; charset=utf-8', html, { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' });
        return;
      }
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
