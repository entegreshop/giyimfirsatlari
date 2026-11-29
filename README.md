# GiyimFirsatlari.com — Çoklu Kutu Kampanya Vitrin & Yönetim Sistemi

`giyimfirsatlari.com` alan adı için sıfırdan yapılandırılmış **Çoklu Ürün Kutu Oluşturucu (Mix & Match Bundle OnePage)** vitrini, önyüzdeki her bileşeni birebir yöneten **Admin Paneli** ve **Coolify / Docker + Medusa v2** uyumlu sunucu mimarisi.

## Yerel Çalıştırma

```bash
cd giyimfirsatlari
node server.js
```

- **Müşteri Vitrini:** `http://localhost:3098/`
- **Yönetim Paneli:** `http://localhost:3098/admin`
- **Sağlık Kontrolü (Coolify Healthcheck):** `http://localhost:3098/api/health`
- **SEO Uçları:** `http://localhost:3098/robots.txt` · `http://localhost:3098/sitemap.xml`

## Coolify / Sunucu Dağıtımı (`giyimfirsatlari.com`)

1. Cloudflare DNS üzerinde `giyimfirsatlari.com` (`@` ve `www`) için sunucu IP'nize **A kaydı** ekleyin.
2. Coolify'da bu klasörü (`Dockerfile`, `PORT=3000`) bağlayın ve verilerin/yüklenen videoların kalıcı olması için `/app/data` dizinine bir **Persistent Volume** tanımlayın.
