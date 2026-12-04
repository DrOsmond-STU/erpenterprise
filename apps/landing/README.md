# Landing page — aplikasierpaccounting.semestateknologiutama.com

Halaman statis untuk pemasaran Aplikasi ERP Accounting.

- `build.mjs` membangkitkan `public/index.html`, `sitemap.xml`, dan `robots.txt` (konten, FAQ & JSON-LD ada di sana). Jalankan `node apps/landing/build.mjs` setelah menyunting.
- `public/img/*.webp` adalah tangkapan layar aplikasi live dengan data demo (1600×1000).
- `tools/build-hosting.mjs` menyalin `public/` ke `landing/` pada branch `deploy/hosting`; subdomain di cPanel menunjuk ke `erp.semestateknologiutama.com/landing`.
- `public/.htaccess` mengalihkan akses lewat `erp.semestateknologiutama.com/landing/` ke domain landing.
