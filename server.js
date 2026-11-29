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
function loadStoreData() {
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(DEFAULT_STORE_DATA, null, 2), 'utf8');
    return JSON.parse(JSON.stringify(DEFAULT_STORE_DATA));
  }
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (err) {
    console.error('Failed to parse store-data.json, restoring defaults:', err.message);
    return JSON.parse(JSON.stringify(DEFAULT_STORE_DATA));
  }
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
    'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=3600'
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

    // SEO ROBOTS & SITEMAP
    if (pathname === '/robots.txt') {
      const data = loadStoreData();
      const dom = data.siteSettings?.domain || 'giyimfirsatlari.com';
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/admin\nSitemap: https://${dom}/sitemap.xml\n`);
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

    // PUBLIC STOREFRONT CONFIG API
    if (pathname === '/api/store/config' && req.method === 'GET') {
      const data = loadStoreData();
      const activeCampaigns = (data.campaigns || [])
        .filter(c => c.active !== false)
        .map(c => ({
          ...c,
          products: (c.products || []).filter(p => p.active !== false)
        }));
      sendJson(res, 200, {
        siteSettings: data.siteSettings,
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

    // HTML ROUTES
    if (pathname === '/' || pathname === '/index.html') {
      serveStaticFile(req, res, path.join(PUBLIC_DIR, 'index.html'));
      return;
    }
    if (pathname === '/admin' || pathname === '/admin/' || pathname === '/admin/index.html') {
      serveStaticFile(req, res, path.join(PUBLIC_DIR, 'admin.html'));
      return;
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
