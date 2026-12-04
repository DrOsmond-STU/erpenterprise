/* Membangkitkan index.html landing page dari data di bawah (FAQ dipakai juga untuk JSON-LD). */
import { writeFileSync } from 'node:fs';
const dir = new URL('.', import.meta.url).pathname;
const SITE = 'https://aplikasierpaccounting.semestateknologiutama.com/';
const WA = '628128195542', WA_TXT = '0812-8195-542';
const wa = (t) => `https://wa.me/${WA}?text=${encodeURIComponent(t)}`;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const strip = (s) => s.replace(/<[^>]+>/g, '');

const ICON = {
  ledger: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M8 7h8M8 11h6"/>',
  chart: '<path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/>',
  cart: '<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>',
  truck: '<path d="M1 3h15v13H1z"/><path d="M16 8h4l3 3v5h-7z"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/>',
  box: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.27 6.96 12 12.01l8.73-5.05M12 22.08V12"/>',
  pos: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  building: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78z"/>',
  bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  spark: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/><circle cx="12" cy="12" r="3"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M9 15l2 2 4-4"/>',
  trend: '<path d="m23 6-9.5 9.5-5-5L1 18"/><path d="M17 6h6v6"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
  folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
};
const ico = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;

const PAINS = [
  ['Data tercecer di banyak spreadsheet', 'Penjualan, gudang, dan keuangan memegang file sendiri-sendiri. Angka berbeda di tiap divisi dan tidak ada satu sumber data yang bisa dipercaya.', 'Semua divisi bekerja di <strong>satu database</strong>.'],
  ['Input berulang & salah ketik', 'Satu transaksi dicatat ulang oleh admin penjualan, gudang, lalu staf akuntansi. Makin sering diketik, makin besar peluang salah.', 'Transaksi dicatat sekali, <strong>jurnal terbentuk otomatis</strong>.'],
  ['Laporan keuangan selalu terlambat', 'Tutup buku memakan waktu berminggu-minggu, sehingga pimpinan mengambil keputusan dengan data bulan lalu.', 'Laba rugi dan neraca <strong>tersedia setiap saat</strong>.'],
  ['Cabang sulit dikendalikan', 'Laporan cabang dikirim lewat email, digabung manual, dan transaksi antar kantor sering tercatat ganda saat konsolidasi.', '<strong>Konsolidasi otomatis</strong> dengan eliminasi antar kantor.'],
  ['Celah kecurangan terbuka', 'Orang yang sama bisa membuat sekaligus menyetujui pembayaran, dan perubahan data tidak meninggalkan jejak.', '<strong>Maker–checker</strong> dan jejak audit di setiap dokumen.'],
  ['Stok tidak pernah cocok', 'Selisih antara fisik dan catatan, barang kosong saat dibutuhkan atau menumpuk di gudang, dan HPP dihitung kira-kira.', 'Kartu stok dan <strong>HPP rata-rata bergerak</strong> otomatis.'],
  ['Piutang menumpuk, kas seret', 'Tidak jelas pelanggan mana yang sudah lewat jatuh tempo, sehingga penagihan terlambat dan arus kas terganggu.', '<strong>Umur piutang</strong> dan daftar penagihan selalu terbaru.'],
  ['Repot saat audit & pajak', 'Bukti transaksi tersebar, rekonsiliasi bank dan PPN dikerjakan manual, sehingga rawan koreksi dan denda.', 'Rekonsiliasi dan <strong>setoran PPN</strong> langsung dari sistem.'],
];
const BENEFITS = [
  ['bolt', 'Laporan real-time', 'Neraca, laba rugi, arus kas, dan dasbor KPI dihitung langsung dari buku besar, kapan pun dibutuhkan.'],
  ['clock', 'Tutup buku lebih cepat', 'Jurnal terbentuk dari transaksi operasional, sehingga akuntan cukup meninjau, merekonsiliasi, lalu menutup periode.'],
  ['shield', 'Kontrol internal kuat', 'Hak akses per peran, pemisahan tugas pembuat dan penyetuju, periode terkunci, dan jejak audit berantai.'],
  ['eye', 'Seluruh cabang terlihat', 'Pantau kinerja tiap cabang atau lihat gabungannya dalam satu klik, lengkap dengan eliminasi rekening antar kantor.'],
  ['trend', 'Keputusan berbasis data', 'Anggaran vs realisasi, laba per pusat biaya, pipeline penjualan, serta Asisten AI yang menjawab pertanyaan keuangan.'],
  ['file', 'Siap audit & pajak', 'Setiap angka dapat ditelusuri sampai dokumen sumbernya. PPN keluaran/masukan dan PPh 21 tercatat otomatis.'],
  ['heart', 'Biaya operasional turun', 'Lebih sedikit input ulang, selisih stok, dan piutang macet berarti waktu dan biaya tim berkurang.'],
  ['globe', 'Akses dari mana saja', 'Berbasis web: cukup browser di komputer atau ponsel. Tambah cabang dan pengguna kapan saja tanpa instalasi.'],
];
const FEATURES = [
  ['ledger', 'Akuntansi & Buku Besar', 'Inti ERP: semua modul bermuara ke buku besar per cabang.', ['Bagan akun 4 level & jurnal umum', 'Jurnal memorial dengan persetujuan', 'Periode fiskal, tutup & buka kembali', 'Pusat biaya / pusat laba']],
  ['chart', 'Laporan Keuangan', 'Laporan standar per cabang maupun konsolidasi.', ['Neraca saldo, laba rugi, neraca', 'Kartu buku besar sampai jurnal sumber', 'Konsolidasi dengan eliminasi RK', 'Ekspor Excel/CSV & PDF']],
  ['layers', 'Kas, Bank & Pajak', 'Kelola likuiditas dan kewajiban pajak.', ['Rekening bank & kas kecil per cabang', 'Transfer kas antar cabang', 'Rekonsiliasi bank (impor CSV/MT940)', 'Setoran PPN masa']],
  ['cart', 'CRM & Penjualan', 'Dari prospek sampai uang masuk ke rekening.', ['Lead, peluang, aktivitas & kampanye', 'Penawaran, pesanan, faktur', 'Batas kredit & persetujuan manajer', 'Umur piutang & penagihan']],
  ['truck', 'Pembelian', 'Procure-to-pay yang terkendali.', ['Permintaan pembelian & RFQ vendor', 'Pesanan pembelian berjenjang', 'Penerimaan barang & 3-way match', 'Tagihan, pembayaran & umur hutang']],
  ['box', 'Persediaan', 'Stok akurat di setiap gudang dan cabang.', ['Kartu stok & biaya rata-rata bergerak', 'Batas minimum/maksimum', 'Penyesuaian & stok opname', 'Transfer stok antar cabang']],
  ['pos', 'Kasir (POS)', 'Penjualan eceran yang langsung masuk pembukuan.', ['Shift kasir & hitung kas fisik', 'Tunai, QRIS, debit, kredit, transfer', 'Posting shift: penjualan, PPN, HPP', 'Laporan per toko/cabang']],
  ['gear', 'Produksi & Proyek', 'Biaya produksi dan proyek terukur.', ['Bill of materials (BOM)', 'Perintah kerja & pemeriksaan mutu', 'Barang dalam proses → barang jadi', 'Anggaran vs biaya aktual proyek']],
  ['users', 'SDM & Penggajian', 'Gaji akurat dan langsung terjurnal.', ['Data karyawan, kehadiran & lembur', 'BPJS & PPh 21 otomatis', 'Slip gaji & pembayaran terpusat', 'Utang gaji, pajak & BPJS']],
  ['building', 'Aset Tetap', 'Register aset dan penyusutan rutin.', ['Register aset per cabang & kategori', 'Penyusutan garis lurus bulanan', 'Pelepasan aset (laba/rugi)', 'Jadwal pemeliharaan']],
  ['spark', 'Dasbor & Asisten AI', 'Ringkasan untuk pimpinan.', ['KPI: pendapatan vs target, kas, piutang', 'Kotak persetujuan terpadu', 'Asisten AI berbahasa Indonesia', 'Anggaran vs realisasi']],
  ['shield', 'Sistem & Kepatuhan', 'Tata kelola dan keamanan data.', ['Peran & izin (RBAC) per cabang', 'Maker–checker di seluruh dokumen', 'Jejak audit berantai & dokumen', 'Sesi otomatis berakhir, kunci login']],
];
const FLOWS = [
  ['Faktur penjualan', 'Piutang Usaha · Pendapatan · PPN Keluaran · HPP & Persediaan'],
  ['Penerimaan pelanggan', 'Bank · Piutang Usaha'],
  ['Penerimaan barang', 'Persediaan · Utang Barang Diterima'],
  ['Tagihan & pembayaran pemasok', 'PPN Masukan · Utang Usaha · Bank'],
  ['Shift kasir (POS)', 'Kas/Bank · Pendapatan · PPN · HPP'],
  ['Penggajian', 'Beban Gaji · Utang Gaji · Utang PPh 21 · Utang BPJS'],
  ['Produksi', 'Barang Dalam Proses · Barang Jadi · Selisih'],
  ['Penyusutan aset', 'Beban Penyusutan · Akumulasi Penyusutan'],
];
const GALLERY = [
  ['jurnal', 'Jurnal umum', 'Jurnal otomatis dan memorial dengan status draf, menunggu posting, dan diposting.'],
  ['laba-rugi', 'Laba rugi per cabang', 'Pendapatan, HPP, beban, dan laba bersih tiap cabang beserta totalnya.'],
  ['neraca', 'Neraca', 'Aset, liabilitas, dan ekuitas per cabang dengan kolom eliminasi.'],
  ['faktur', 'Faktur penjualan', 'Faktur memposting piutang, pendapatan, PPN, dan HPP sekaligus.'],
  ['pembelian', 'Pesanan pembelian', 'Progres penerimaan barang per PO dan status persetujuan.'],
  ['stok', 'Stok & kartu stok', 'Nilai persediaan per gudang, batas minimum, dan status stok.'],
  ['kasir', 'Kasir (POS)', 'Shift kasir per toko, penjualan harian, dan selisih kas.'],
  ['produksi', 'Perintah kerja', 'Papan produksi dari antre sampai selesai berdasarkan BOM.'],
  ['penggajian', 'Penggajian', 'Daftar gaji per cabang dengan BPJS dan PPh 21.'],
  ['rekonsiliasi', 'Rekonsiliasi bank', 'Impor rekening koran dan cocokkan otomatis dengan jurnal.'],
  ['anggaran', 'Anggaran', 'Anggaran per akun dan cabang dibandingkan dengan realisasi.'],
  ['crm', 'Dasbor CRM', 'Pipeline peluang, perkiraan closing, dan piutang jatuh tempo.'],
];
const MODULES = ['Dasbor eksekutif', 'Asisten AI', 'Kotak persetujuan', 'Bagan akun', 'Jurnal umum', 'Kas & bank', 'Transfer kas', 'Rekonsiliasi bank', 'Setoran pajak', 'Periode fiskal', 'Anggaran', 'Pusat biaya', 'Kartu buku besar', 'Neraca saldo', 'Laba rugi', 'Neraca', 'Laporan konsolidasi', 'Integrasi sub-buku', 'Prospek & lead', 'Peluang', 'Kampanye', 'Tiket layanan', 'Penawaran', 'Pesanan penjualan', 'Faktur', 'Piutang usaha', 'Permintaan pembelian', 'RFQ & vendor', 'Pesanan pembelian', 'Penerimaan barang', 'Tagihan pemasok', 'Hutang usaha', 'Stok & kartu stok', 'Stok opname', 'Transfer stok', 'Kasir POS', 'Proyek', 'Perintah kerja', 'BOM', 'Karyawan', 'Kehadiran & lembur', 'Penggajian', 'Aset tetap', 'Pemeliharaan', 'Repositori dokumen', 'Manajemen cabang', 'Pengguna & peran', 'Jejak audit', 'Kepatuhan'];
const FAQ = [
  ['Apa itu aplikasi ERP accounting?', 'ERP (Enterprise Resource Planning) accounting adalah sistem yang menyatukan seluruh proses bisnis — penjualan, pembelian, persediaan, kasir, produksi, SDM, dan aset — dalam satu database, dengan akuntansi sebagai pusatnya. Setiap transaksi operasional otomatis membentuk jurnal di buku besar, sehingga laporan keuangan selalu sesuai dengan kegiatan usaha tanpa input ulang.'],
  ['Apa bedanya dengan software akuntansi biasa?', 'Software akuntansi biasa umumnya hanya mencatat jurnal dan laporan; data penjualan, stok, atau gaji tetap dikerjakan di tempat lain lalu diinput ulang. ERP accounting mencatat transaksi di sumbernya (faktur, penerimaan barang, shift kasir, penggajian) dan langsung membukukannya, lengkap dengan alur persetujuan, kontrol stok, dan konsolidasi antar cabang.'],
  ['Cocok untuk perusahaan seperti apa?', 'Perusahaan dagang, distributor, manufaktur, ritel, dan jasa yang memiliki kantor pusat dengan beberapa cabang, gudang, toko, atau pabrik dan membutuhkan laporan per cabang sekaligus konsolidasi.'],
  ['Apakah perlu memasang aplikasi di komputer?', 'Tidak. Aplikasi berbasis web dan cukup dibuka melalui browser di komputer, tablet, atau ponsel. Aplikasi dapat dipasang di server perusahaan Anda atau di server yang kami siapkan.'],
  ['Bagaimana dengan perusahaan multi-cabang?', 'Setiap cabang memiliki buku besar sendiri dan pengguna hanya dapat melihat cabang yang menjadi haknya. Transaksi antar kantor dicatat melalui rekening koran antar kantor dan dieliminasi otomatis pada laporan konsolidasi.'],
  ['Bagaimana keamanan datanya?', 'Hak akses diatur per peran dan per cabang, dan pembatasan data cabang diterapkan langsung di tingkat basis data. Pembuat dokumen tidak dapat menyetujui dokumennya sendiri, jurnal yang sudah diposting tidak dapat diubah, dan setiap tindakan tercatat di jejak audit berantai.'],
  ['Apakah bagan akun dan laporan bisa disesuaikan?', 'Bisa. Bagan akun, peran dan hak akses, cabang, format nomor dokumen, tarif pajak, serta templat laporan disesuaikan dengan kebutuhan perusahaan. Saldo awal dan data master (pelanggan, pemasok, barang, karyawan) dapat diimpor.'],
  ['Bagaimana cara mendapatkan demo atau penawaran harga?', `Hubungi kami melalui WhatsApp <a href="https://wa.me/${WA}" target="_blank" rel="noopener">${WA_TXT}</a>. Kami akan menyiapkan akun demo, menjadwalkan presentasi, dan menyusun penawaran sesuai kebutuhan perusahaan Anda.`],
];

const ld = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'Organization', '@id': 'https://semestateknologiutama.com/#organization', name: 'Semesta Teknologi Utama', url: 'https://semestateknologiutama.com/', contactPoint: { '@type': 'ContactPoint', telephone: '+62-812-8195-542', contactType: 'sales', areaServed: 'ID', availableLanguage: ['id'] } },
    { '@type': 'WebSite', '@id': SITE + '#website', url: SITE, name: 'Aplikasi ERP Accounting Multi-Cabang', inLanguage: 'id-ID', publisher: { '@id': 'https://semestateknologiutama.com/#organization' } },
    { '@type': 'SoftwareApplication', name: 'Aplikasi ERP Accounting Multi-Cabang', applicationCategory: 'BusinessApplication', applicationSubCategory: 'Enterprise Resource Planning', operatingSystem: 'Web browser', inLanguage: 'id-ID', url: SITE, image: SITE + 'og-image.png',
      screenshot: ['dasbor', ...GALLERY.map((g) => g[0])].map((n) => `${SITE}img/${n}.webp`),
      description: 'Aplikasi ERP accounting berbasis web untuk perusahaan multi-cabang: akuntansi & buku besar, laporan konsolidasi, kas & bank, pajak, CRM, penjualan, pembelian, persediaan, kasir POS, produksi, penggajian, aset tetap, dan Asisten AI.',
      featureList: FEATURES.map((f) => `${f[1]}: ${f[3].join(', ')}`), provider: { '@id': 'https://semestateknologiutama.com/#organization' } },
    { '@type': 'FAQPage', mainEntity: FAQ.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: strip(a) } })) },
  ],
};

const TITLE = 'Aplikasi ERP Accounting Multi-Cabang Berbasis Web';
const DESC = 'Aplikasi ERP accounting berbasis web untuk perusahaan multi-cabang: jurnal otomatis dari penjualan, pembelian, stok, kasir, produksi & gaji, laporan keuangan real-time dan konsolidasi, kontrol maker-checker, jejak audit, serta Asisten AI.';
const shot = (img, url, alt, extra = '') => `<figure class="shot${extra}"><div class="shot-bar"><b></b><b></b><b></b><span>erp.perusahaan-anda.co.id/${url}</span></div><img src="/img/${img}.webp" width="1600" height="1000" alt="${esc(alt)}" loading="lazy" decoding="async"></figure>`;

const html = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${TITLE} | Semesta Teknologi Utama</title>
<meta name="description" content="${esc(DESC)}">
<meta name="keywords" content="aplikasi erp accounting, aplikasi erp, software erp, erp akuntansi, aplikasi akuntansi multi cabang, software akuntansi perusahaan, aplikasi erp berbasis web, erp indonesia, aplikasi laporan keuangan konsolidasi, aplikasi persediaan dan akuntansi, aplikasi pos dan akuntansi, aplikasi penggajian dan akuntansi">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
<meta name="author" content="Semesta Teknologi Utama">
<meta name="theme-color" content="#1b1d3a">
<link rel="canonical" href="${SITE}">
<link rel="alternate" hreflang="id" href="${SITE}">
<link rel="alternate" hreflang="x-default" href="${SITE}">
<meta property="og:type" content="website">
<meta property="og:locale" content="id_ID">
<meta property="og:site_name" content="${TITLE}">
<meta property="og:title" content="${TITLE}">
<meta property="og:description" content="Satu buku besar untuk seluruh operasional bisnis: jurnal otomatis, laporan real-time per cabang dan konsolidasi, kontrol internal, dan Asisten AI.">
<meta property="og:url" content="${SITE}">
<meta property="og:image" content="${SITE}og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${TITLE}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${TITLE}">
<meta name="twitter:description" content="Jurnal otomatis, laporan real-time per cabang dan konsolidasi, kontrol internal, dan Asisten AI dalam satu aplikasi web.">
<meta name="twitter:image" content="${SITE}og-image.png">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<link rel="preload" as="image" href="/img/dasbor.webp" fetchpriority="high">
<script type="application/ld+json">
${JSON.stringify(ld, null, 2)}
</script>
<style>
:root{
  --ink:#141727; --ink-2:#424866; --ink-3:#6b7193; --line:#e4e6f0; --bg:#fff; --bg-2:#f6f6fb;
  --navy:#1b1d3a; --navy-2:#2b2f5c; --purple:#7928ca; --pink:#ff0080; --magenta:#cb0c9f; --cyan:#21d4fd;
  --grad:linear-gradient(310deg,#7928ca,#ff0080); --grad-h:linear-gradient(310deg,#8a3ad6,#ff2a95);
  --soft:#fdf4ff; --radius:18px; --shadow:0 18px 40px -18px rgba(27,29,58,.35);
}
*{box-sizing:border-box;margin:0;padding:0}
html{scroll-behavior:smooth;-webkit-text-size-adjust:100%}
body{font-family:"Plus Jakarta Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:var(--bg);line-height:1.6;font-size:16px}
img,svg{display:block;max-width:100%}
a{color:inherit;text-decoration:none}
.wrap{max-width:1180px;margin:0 auto;padding:0 20px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;font-weight:700;border-radius:999px;padding:14px 26px;font-size:16px;border:0;white-space:nowrap;transition:transform .2s ease,box-shadow .2s ease,background .2s ease}
.btn:hover,.btn:focus-visible{transform:translateY(-3px)}
.btn svg{width:20px;height:20px}
.btn-primary{background:var(--grad);color:#fff;box-shadow:0 14px 28px -10px rgba(203,12,159,.7),inset 0 1px 0 rgba(255,255,255,.3)}
.btn-primary:hover{background:var(--grad-h);box-shadow:0 20px 36px -12px rgba(203,12,159,.8)}
.btn-ghost{background:rgba(255,255,255,.1);color:#fff;border:1.5px solid rgba(255,255,255,.35)}
.btn-ghost:hover{background:rgba(255,255,255,.18)}
.btn-light{background:#fff;color:var(--magenta);box-shadow:0 14px 28px -12px rgba(0,0,0,.45)}

header.top{position:sticky;top:0;z-index:50;background:rgba(27,29,58,.9);backdrop-filter:saturate(1.4) blur(10px);-webkit-backdrop-filter:saturate(1.4) blur(10px);border-bottom:1px solid rgba(255,255,255,.06)}
.nav{display:flex;align-items:center;justify-content:space-between;height:68px;gap:16px}
.logo{display:flex;align-items:center;gap:10px;color:#fff;font-weight:800;font-size:17px;line-height:1.15}
.logo small{display:block;font-weight:500;font-size:12px;color:#c9b8f0}
.logo-mark{width:38px;height:38px;flex:none}
.nav ul{display:flex;gap:24px;list-style:none}
.nav ul a{color:#d9d6f2;font-weight:500;font-size:15px}
.nav ul a:hover{color:#fff}
.nav .btn{padding:10px 18px;font-size:14px}
@media (max-width:980px){.nav ul{display:none}}
@media (max-width:480px){.nav .btn span{display:none}.nav .btn{padding:10px 12px}.logo{font-size:15px}}

.hero{background:radial-gradient(900px 480px at 92% -5%,rgba(255,0,128,.32),transparent 60%),radial-gradient(800px 460px at -10% 110%,rgba(33,212,253,.18),transparent 60%),linear-gradient(160deg,#121331,#1b1d3a 45%,#3a1d6e);color:#fff;padding:76px 0 100px;overflow:hidden}
.hero-grid{display:grid;grid-template-columns:.95fr 1.1fr;gap:52px;align-items:center}
.eyebrow{display:inline-flex;align-items:center;gap:8px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.18);padding:6px 14px;border-radius:999px;font-size:13px;font-weight:600;color:#f0e6ff;margin-bottom:22px}
.eyebrow i{width:8px;height:8px;border-radius:50%;background:#ff5bb0;box-shadow:0 0 0 4px rgba(255,0,128,.25);display:block}
.hero h1{font-size:clamp(32px,4.4vw,54px);line-height:1.08;font-weight:800;letter-spacing:-.02em;margin-bottom:14px}
.hero h1 em{font-style:normal;white-space:nowrap;background:linear-gradient(90deg,#ff7ac6,#ff3d9a 40%,#c08cff);-webkit-background-clip:text;background-clip:text;color:transparent}
.hero .tagline{font-size:clamp(19px,2vw,24px);font-weight:700;margin-bottom:16px}
.hero p.lead{font-size:clamp(16px,1.6vw,18.5px);color:#d8d4f0;max-width:570px;margin-bottom:32px}
.ctas{display:flex;gap:14px;flex-wrap:wrap}
.checks{display:flex;flex-wrap:wrap;gap:10px 22px;margin-top:30px;list-style:none;font-size:14px;color:#d4cff0}
.checks li{display:flex;align-items:center;gap:8px}
.checks svg{width:18px;height:18px;color:#ff7ac6}
@media (max-width:960px){.hero-grid{grid-template-columns:1fr;gap:44px}.hero{padding:56px 0 72px}}

.shot{background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 26px 54px -24px rgba(27,29,58,.5);border:1px solid var(--line);margin:0}
.shot-bar{display:flex;align-items:center;gap:6px;padding:9px 12px;background:#f1f0f8;border-bottom:1px solid var(--line)}
.shot-bar b{width:10px;height:10px;border-radius:50%;background:#dcd9ea;display:block}
.shot-bar span{margin-left:8px;font-size:11px;color:var(--ink-3);background:#fff;border-radius:6px;padding:3px 10px;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.shot img{width:100%;height:auto}
.hero .shot{box-shadow:0 34px 70px -24px rgba(0,0,0,.6);border:0;transform:perspective(1600px) rotateY(-6deg) rotateX(2deg)}
@media (max-width:960px){.hero .shot{transform:none}}

.strip{padding:24px 0;border-bottom:1px solid var(--line)}
.strip p{text-align:center;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--ink-3);margin-bottom:12px}
.strip ul{list-style:none;display:flex;flex-wrap:wrap;justify-content:center;gap:10px 30px;font-weight:700;color:var(--navy-2);font-size:15px}

section{padding:88px 0}
.alt{background:var(--bg-2)}
.sec-head{text-align:center;max-width:760px;margin:0 auto 52px}
.kicker{display:inline-block;font-size:13px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;background:var(--grad);-webkit-background-clip:text;background-clip:text;color:transparent;margin-bottom:12px}
h2{font-size:clamp(26px,3.3vw,40px);line-height:1.18;letter-spacing:-.015em;font-weight:800;margin-bottom:14px}
.sec-head p{color:var(--ink-2);font-size:17px}

.split{display:grid;grid-template-columns:1fr 1.1fr;gap:56px;align-items:center}
.split.rev{grid-template-columns:1.1fr 1fr}
.split.rev > :first-child{order:2}
.split + .split{margin-top:96px}
.split p{color:var(--ink-2);font-size:17px;margin-bottom:18px}
@media (max-width:900px){.split,.split.rev{grid-template-columns:1fr;gap:36px}.split.rev > :first-child{order:0}}
.bul{list-style:none;display:grid;gap:14px;margin-top:8px}
.bul li{display:flex;gap:14px;align-items:flex-start}
.bul li b{flex:none;width:30px;height:30px;border-radius:9px;background:var(--grad);box-shadow:0 8px 16px -8px rgba(203,12,159,.8);color:#fff;display:grid;place-items:center;font-size:13px}
.bul strong{display:block;font-size:16px}
.bul span{font-size:15px;color:var(--ink-2)}

/* diagram */
.erp-diagram{background:#fff;border:1px solid var(--line);border-radius:22px;padding:26px;box-shadow:var(--shadow);display:grid;grid-template-columns:1fr auto 1.05fr auto 1fr;gap:12px;align-items:center}
.erp-diagram .col{display:grid;gap:9px}
.erp-diagram .n{border:1.5px solid #ead7f6;background:var(--soft);border-radius:12px;padding:9px 10px;font-size:13.5px;font-weight:700;text-align:center;color:var(--navy-2)}
.erp-diagram .core{background:var(--grad);color:#fff;border:0;padding:22px 12px;font-size:15.5px;box-shadow:0 16px 30px -14px rgba(203,12,159,.8)}
.erp-diagram .core small{display:block;font-weight:500;font-size:12px;opacity:.92;margin-top:4px}
.erp-diagram .arr{color:var(--magenta);font-size:22px;font-weight:800}
.erp-diagram .out{background:#eef9fd;border-color:#c5ecf8}
@media (max-width:620px){.erp-diagram{grid-template-columns:1fr;text-align:center}.erp-diagram .arr{transform:rotate(90deg);justify-self:center}}

.pains{display:grid;grid-template-columns:repeat(4,1fr);gap:18px}
.pain{background:#fff;border:1px solid var(--line);border-radius:var(--radius);padding:22px;display:flex;flex-direction:column}
.pain .x{width:36px;height:36px;border-radius:10px;background:#fff0f0;color:#d63c3c;display:grid;place-items:center;font-weight:800;margin-bottom:12px}
.pain h3{font-size:16.5px;line-height:1.3;margin-bottom:8px}
.pain p{font-size:14.5px;color:var(--ink-2);margin-bottom:14px;flex:1}
.pain .v{font-size:13.5px;color:var(--ink-2);background:var(--soft);border-radius:10px;padding:9px 11px}
.pain .v strong{color:var(--magenta)}
@media (max-width:1000px){.pains{grid-template-columns:repeat(2,1fr)}}
@media (max-width:560px){.pains{grid-template-columns:1fr}}

.benefits{display:grid;grid-template-columns:repeat(4,1fr);gap:20px}
.ben{padding:26px;border-radius:var(--radius);background:#fff;border:1px solid var(--line);transition:box-shadow .2s,transform .2s}
.ben:hover{box-shadow:var(--shadow);transform:translateY(-3px)}
.ico{width:48px;height:48px;border-radius:13px;background:var(--grad);color:#fff;display:grid;place-items:center;margin-bottom:16px;box-shadow:0 10px 20px -10px rgba(203,12,159,.8)}
.ico svg{width:24px;height:24px}
.ben h3{font-size:17.5px;margin-bottom:6px}
.ben p{font-size:14.5px;color:var(--ink-2)}
@media (max-width:1000px){.benefits{grid-template-columns:repeat(2,1fr)}}
@media (max-width:560px){.benefits{grid-template-columns:1fr}}

.features{display:grid;grid-template-columns:repeat(3,1fr);gap:20px}
.feat{background:#fff;border:1px solid var(--line);border-radius:var(--radius);padding:26px;transition:box-shadow .2s,transform .2s}
.feat:hover{box-shadow:var(--shadow);transform:translateY(-3px)}
.feat .ico{background:var(--soft);color:var(--magenta);box-shadow:none}
.feat h3{font-size:18.5px;margin-bottom:6px}
.feat p{color:var(--ink-2);font-size:14.5px;margin-bottom:12px}
.feat ul{list-style:none;display:grid;gap:6px}
.feat li{font-size:14px;color:var(--ink-2);padding-left:22px;position:relative}
.feat li::before{content:"";position:absolute;left:1px;top:7px;width:11px;height:6px;border-left:2px solid var(--magenta);border-bottom:2px solid var(--magenta);transform:rotate(-45deg)}
@media (max-width:960px){.features{grid-template-columns:repeat(2,1fr)}}
@media (max-width:620px){.features{grid-template-columns:1fr}}

.flows{display:grid;gap:10px;margin:6px 0 4px}
.flow{display:grid;grid-template-columns:minmax(150px,.8fr) auto 1.6fr;gap:12px;align-items:center;background:#fff;border:1px solid var(--line);border-radius:12px;padding:11px 14px;font-size:14.5px}
.flow b{font-weight:700}
.flow i{font-style:normal;color:var(--magenta);font-weight:800}
.flow span{color:var(--ink-2);font-size:13.5px}
@media (max-width:520px){.flow{grid-template-columns:1fr}.flow i{display:none}}

.gallery{display:grid;grid-template-columns:repeat(3,1fr);gap:24px}
.g-item{margin:0;background:#fff;border:1px solid var(--line);border-radius:var(--radius);overflow:hidden;transition:box-shadow .2s,transform .2s}
.g-item:hover{box-shadow:var(--shadow);transform:translateY(-3px)}
.g-item img{width:100%;height:auto;border-bottom:1px solid var(--line)}
.g-item figcaption{padding:16px 18px}
.g-item strong{display:block;font-size:16px;margin-bottom:3px}
.g-item span{font-size:14px;color:var(--ink-2)}
@media (max-width:960px){.gallery{grid-template-columns:repeat(2,1fr)}}
@media (max-width:620px){.gallery{grid-template-columns:1fr}}

.modules{display:flex;flex-wrap:wrap;gap:10px;justify-content:center}
.modules span{background:#fff;border:1px solid var(--line);border-radius:999px;padding:8px 15px;font-size:14px;font-weight:600;color:var(--ink-2)}

.steps{display:grid;grid-template-columns:repeat(4,1fr);gap:20px;counter-reset:s}
.step{padding:26px;border-radius:var(--radius);background:#fff;border:1px solid var(--line)}
.step::before{counter-increment:s;content:counter(s);width:40px;height:40px;border-radius:50%;background:var(--grad);color:#fff;font-weight:800;display:grid;place-items:center;margin-bottom:14px;box-shadow:0 10px 20px -8px rgba(203,12,159,.75)}
.step h3{font-size:17px;margin-bottom:6px}
.step p{font-size:14.5px;color:var(--ink-2)}
@media (max-width:960px){.steps{grid-template-columns:repeat(2,1fr)}}
@media (max-width:560px){.steps{grid-template-columns:1fr}}

.faq{max-width:840px;margin:0 auto;display:grid;gap:12px}
.faq details{background:#fff;border:1px solid var(--line);border-radius:14px;padding:4px 22px}
.faq summary{cursor:pointer;list-style:none;font-weight:700;font-size:16.5px;padding:16px 30px 16px 0;position:relative}
.faq summary::-webkit-details-marker{display:none}
.faq summary::after{content:"+";position:absolute;right:0;top:11px;font-size:24px;color:var(--magenta);font-weight:500}
.faq details[open] summary::after{content:"−"}
.faq details p{color:var(--ink-2);padding:0 0 18px;font-size:15.5px}
.faq a{color:var(--magenta);font-weight:700}

.cta{background:radial-gradient(600px 300px at 100% 0%,rgba(255,0,128,.35),transparent 60%),linear-gradient(140deg,#1b1d3a,#4a1f86);color:#fff;border-radius:28px;padding:56px 48px;display:grid;grid-template-columns:1.4fr auto;gap:32px;align-items:center;position:relative;overflow:hidden}
.cta::after{content:"";position:absolute;right:-80px;top:-80px;width:280px;height:280px;border-radius:50%;background:rgba(255,255,255,.07)}
.cta p{color:#e0dbf5;font-size:17px}
.cta .btn{position:relative;z-index:1}
@media (max-width:820px){.cta{grid-template-columns:1fr;padding:40px 26px}}

footer{background:#121331;color:#b9b5d6;padding:48px 0 28px;font-size:14px;margin-top:88px}
.foot{display:grid;grid-template-columns:1.6fr 1fr 1fr;gap:32px;margin-bottom:28px}
.foot h4{color:#fff;font-size:15px;margin-bottom:12px}
.foot ul{list-style:none;display:grid;gap:8px}
.foot a:hover{color:#fff}
.copy{border-top:1px solid rgba(255,255,255,.1);padding-top:20px;font-size:13px}
@media (max-width:760px){.foot{grid-template-columns:1fr}}

.wa-float{position:fixed;right:18px;bottom:18px;z-index:60;width:58px;height:58px;border-radius:50%;background:linear-gradient(135deg,#5af08e,#25d366 50%,#128c4a);color:#fff;display:grid;place-items:center;box-shadow:0 16px 30px -8px rgba(18,140,74,.6);transition:transform .2s}
.wa-float svg{width:30px;height:30px}
.wa-float:hover{transform:translateY(-3px) scale(1.05)}
:focus-visible{outline:3px solid #ff7ac6;outline-offset:2px;border-radius:6px}
@media (prefers-reduced-motion:reduce){*{transition:none!important;scroll-behavior:auto!important}}
</style>
</head>
<body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true">
  <symbol id="i-wa" viewBox="0 0 24 24"><path fill="currentColor" d="M17.47 14.38c-.3-.15-1.75-.86-2.02-.96-.27-.1-.47-.15-.67.15-.2.3-.77.96-.94 1.16-.17.2-.35.22-.64.07-.3-.15-1.25-.46-2.38-1.47-.88-.79-1.47-1.76-1.65-2.06-.17-.3-.02-.46.13-.6.13-.14.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.6-.92-2.2-.24-.58-.49-.5-.67-.5h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.06 2.88 1.21 3.08c.15.2 2.1 3.2 5.08 4.48.71.31 1.26.49 1.7.63.71.22 1.36.19 1.87.12.57-.09 1.75-.72 2-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35M12.05 21.5h-.01a9.4 9.4 0 0 1-4.8-1.31l-.34-.2-3.56.93.95-3.47-.22-.36a9.4 9.4 0 0 1-1.44-5.01c0-5.2 4.23-9.43 9.43-9.43a9.4 9.4 0 0 1 9.42 9.43c0 5.2-4.23 9.43-9.43 9.43M20.07 3.92A11.27 11.27 0 0 0 12.05.6C5.8.6.72 5.68.72 11.93c0 2 .52 3.95 1.52 5.66L.62 23.4l5.95-1.56a11.3 11.3 0 0 0 5.48 1.4h.01c6.25 0 11.33-5.08 11.33-11.33 0-3.03-1.18-5.87-3.32-8"/></symbol>
  <symbol id="i-check" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M20 6 9 17l-5-5"/></symbol>
</svg>

<header class="top">
  <div class="wrap nav">
    <a class="logo" href="/" aria-label="Beranda Aplikasi ERP Accounting">
      <svg class="logo-mark" viewBox="0 0 40 40" aria-hidden="true"><defs><linearGradient id="lg" x1="1" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#7928ca"/><stop offset="1" stop-color="#ff0080"/></linearGradient></defs><rect width="40" height="40" rx="11" fill="url(#lg)"/><path d="M11 28V18M17 28V12M23 28v-7M29 28V15" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/></svg>
      <span>Aplikasi ERP Accounting<small>Multi-cabang · berbasis web</small></span>
    </a>
    <nav aria-label="Navigasi utama"><ul>
      <li><a href="#apa-itu-erp">Apa itu ERP</a></li><li><a href="#kerugian">Kerugian tanpa ERP</a></li><li><a href="#manfaat">Manfaat</a></li><li><a href="#fitur">Fitur</a></li><li><a href="#akuntansi">Alur akuntansi</a></li><li><a href="#faq">FAQ</a></li>
    </ul></nav>
    <a class="btn btn-primary" href="${wa('Halo, saya ingin demo Aplikasi ERP Accounting')}" target="_blank" rel="noopener"><svg aria-hidden="true"><use href="#i-wa"/></svg><span>Minta Demo</span></a>
  </div>
</header>

<main>
<section class="hero" aria-labelledby="judul">
  <div class="wrap hero-grid">
    <div>
      <span class="eyebrow"><i></i>Untuk perusahaan dengan kantor pusat &amp; cabang</span>
      <h1 id="judul">Aplikasi ERP Accounting <em>Multi-Cabang</em> Berbasis Web</h1>
      <p class="tagline">Satu buku besar untuk seluruh operasional bisnis.</p>
      <p class="lead">Penjualan, pembelian, persediaan, kasir, produksi, penggajian, dan aset terhubung dalam satu sistem. Setiap transaksi langsung menjadi jurnal di buku besar cabangnya, sehingga laporan keuangan per cabang maupun konsolidasi selalu siap tanpa input ulang.</p>
      <div class="ctas">
        <a class="btn btn-primary" href="${wa('Halo, saya ingin jadwalkan demo Aplikasi ERP Accounting')}" target="_blank" rel="noopener"><svg aria-hidden="true"><use href="#i-wa"/></svg>Jadwalkan Demo Gratis</a>
        <a class="btn btn-ghost" href="#fitur">Lihat Fitur</a>
      </div>
      <ul class="checks">
        <li><svg aria-hidden="true"><use href="#i-check"/></svg>Jurnal otomatis dari setiap transaksi</li>
        <li><svg aria-hidden="true"><use href="#i-check"/></svg>Laporan konsolidasi real-time</li>
        <li><svg aria-hidden="true"><use href="#i-check"/></svg>Maker–checker &amp; jejak audit</li>
      </ul>
    </div>
    <figure class="shot"><div class="shot-bar"><b></b><b></b><b></b><span>erp.perusahaan-anda.co.id/dasbor</span></div><img src="/img/dasbor.webp" width="1600" height="1000" alt="Tangkapan layar dasbor aplikasi ERP accounting: pendapatan vs target, laba kotor, saldo kas dan bank, piutang jatuh tempo, grafik pendapatan bulanan dan laba rugi per cabang" fetchpriority="high" decoding="async"></figure>
  </div>
</section>

<section class="strip" aria-label="Cakupan modul">
  <div class="wrap"><p>Satu aplikasi untuk seluruh divisi</p>
    <ul><li>Akuntansi</li><li>Penjualan &amp; CRM</li><li>Pembelian</li><li>Persediaan</li><li>Kasir POS</li><li>Produksi</li><li>Proyek</li><li>SDM &amp; Gaji</li><li>Aset Tetap</li></ul>
  </div>
</section>

<section id="apa-itu-erp" aria-labelledby="erp-h">
  <div class="wrap">
    <div class="split">
      <div>
        <span class="kicker">Apa itu ERP accounting</span>
        <h2 id="erp-h">Semua proses bisnis bermuara ke satu buku besar</h2>
        <p><strong>ERP (Enterprise Resource Planning)</strong> adalah sistem yang menyatukan data dan proses seluruh divisi perusahaan dalam satu database. Pada <strong>ERP accounting</strong>, akuntansi menjadi pusatnya: tim penjualan, gudang, kasir, produksi, dan SDM bekerja di modul masing-masing, dan setiap transaksinya otomatis dibukukan.</p>
        <ul class="bul">
          <li><b>1</b><div><strong>Satu sumber data</strong><span>Pelanggan, barang, karyawan, dan rekening dipakai bersama oleh semua modul, tidak ada lagi versi file yang berbeda.</span></div></li>
          <li><b>2</b><div><strong>Proses yang saling terhubung</strong><span>Pesanan menjadi faktur, penerimaan barang menjadi tagihan, kehadiran menjadi slip gaji, tanpa mengetik ulang.</span></div></li>
          <li><b>3</b><div><strong>Akuntansi otomatis</strong><span>Jurnal terbentuk di cabang yang tepat, laporan selalu sama dengan kegiatan operasional.</span></div></li>
        </ul>
      </div>
      <div class="erp-diagram" role="img" aria-label="Diagram: modul operasional mengalir ke buku besar per cabang, lalu menjadi laporan keuangan dan konsolidasi">
        <div class="col"><div class="n">Penjualan &amp; CRM</div><div class="n">Pembelian</div><div class="n">Persediaan</div><div class="n">Kasir POS</div><div class="n">Produksi</div><div class="n">SDM &amp; Gaji</div></div>
        <div class="arr">→</div>
        <div class="col"><div class="n core">Buku Besar per Cabang<small>jurnal otomatis · persetujuan · periode fiskal</small></div><div class="n">Kas, Bank &amp; Pajak</div><div class="n">Aset Tetap</div></div>
        <div class="arr">→</div>
        <div class="col"><div class="n out">Neraca Saldo</div><div class="n out">Laba Rugi</div><div class="n out">Neraca</div><div class="n out">Konsolidasi</div><div class="n out">Dasbor &amp; Asisten AI</div></div>
      </div>
    </div>
  </div>
</section>

<section class="alt" id="kerugian" aria-labelledby="rugi-h">
  <div class="wrap">
    <div class="sec-head">
      <span class="kicker">Kerugian tanpa ERP</span>
      <h2 id="rugi-h">Biaya tersembunyi mengelola bisnis dengan spreadsheet</h2>
      <p>Tanpa sistem terintegrasi, perusahaan membayar mahal lewat waktu yang terbuang, angka yang salah, dan keputusan yang terlambat.</p>
    </div>
    <div class="pains">
      ${PAINS.map(([t, p, v]) => `<article class="pain"><div class="x" aria-hidden="true">✕</div><h3>${t}</h3><p>${p}</p><div class="v">Dengan ERP: ${v}</div></article>`).join('\n      ')}
    </div>
  </div>
</section>

<section id="manfaat" aria-labelledby="manfaat-h">
  <div class="wrap">
    <div class="sec-head">
      <span class="kicker">Manfaat</span>
      <h2 id="manfaat-h">Apa yang perusahaan Anda dapatkan?</h2>
      <p>ERP accounting bukan sekadar mengganti spreadsheet, tetapi membuat seluruh perusahaan bekerja dengan data yang sama.</p>
    </div>
    <div class="benefits">
      ${BENEFITS.map(([i, t, p]) => `<article class="ben"><div class="ico">${ico(i)}</div><h3>${t}</h3><p>${p}</p></article>`).join('\n      ')}
    </div>
  </div>
</section>

<section class="alt" id="fitur" aria-labelledby="fitur-h">
  <div class="wrap">
    <div class="sec-head">
      <span class="kicker">Fitur lengkap</span>
      <h2 id="fitur-h">Fitur aplikasi ERP accounting dalam satu website</h2>
      <p>Dua belas kelompok modul yang memakai satu buku besar yang sama, dari prospek penjualan sampai laporan konsolidasi.</p>
    </div>
    <div class="features">
      ${FEATURES.map(([i, t, p, l]) => `<article class="feat"><div class="ico">${ico(i)}</div><h3>${t}</h3><p>${p}</p><ul>${l.map((x) => `<li>${x}</li>`).join('')}</ul></article>`).join('\n      ')}
    </div>
  </div>
</section>

<section id="akuntansi" aria-labelledby="akt-h">
  <div class="wrap">
    <div class="split">
      <div>
        <span class="kicker">Alur akuntansi otomatis</span>
        <h2 id="akt-h">Tim mencatat transaksi, sistem membentuk jurnal</h2>
        <p>Setiap dokumen operasional yang disetujui langsung memposting jurnal double entry ke cabang yang bersangkutan. Akuntan cukup meninjau, merekonsiliasi, dan menutup periode.</p>
        <div class="flows">
          ${FLOWS.map(([a, b]) => `<div class="flow"><b>${a}</b><i aria-hidden="true">→</i><span>${b}</span></div>`).join('\n          ')}
        </div>
      </div>
      ${shot('jurnal', 'jurnal', 'Tangkapan layar jurnal umum: daftar jurnal otomatis dan memorial per cabang dengan status diposting dan menunggu posting')}
    </div>
    <div class="split rev">
      <div>
        <span class="kicker">Multi-cabang &amp; konsolidasi</span>
        <h2>Laporan per cabang dan gabungan dalam satu klik</h2>
        <p>Setiap cabang punya buku besar sendiri. Transaksi antar kantor dicatat dua sisi melalui rekening koran antar kantor, lalu dieliminasi otomatis saat konsolidasi.</p>
        <ul class="bul">
          <li><b>✓</b><div><strong>Kontribusi tiap cabang</strong><span>Pendapatan, laba, margin, kas, dan aset per cabang berdampingan dengan total konsolidasi.</span></div></li>
          <li><b>✓</b><div><strong>Data cabang terlindungi</strong><span>Pengguna cabang hanya melihat data cabangnya; pembatasan diterapkan langsung di basis data.</span></div></li>
          <li><b>✓</b><div><strong>Sub-buku selalu cocok</strong><span>Piutang, hutang, persediaan, dan aset dicek otomatis terhadap akun kontrol di buku besar.</span></div></li>
        </ul>
      </div>
      ${shot('konsolidasi', 'konsolidasi', 'Tangkapan layar laporan konsolidasi: kontribusi pendapatan, laba dan aset per cabang serta eliminasi rekening antar kantor')}
    </div>
    <div class="split">
      <div>
        <span class="kicker">Kontrol internal</span>
        <h2>Pembuat dan penyetuju selalu orang yang berbeda</h2>
        <p>Jurnal, pesanan, faktur, PO, pembayaran, transfer kas, opname, dan penggajian melalui alur persetujuan. Semua dokumen yang menunggu keputusan berkumpul di satu Kotak Persetujuan.</p>
        <ul class="bul">
          <li><b>✓</b><div><strong>Hak akses per peran &amp; cabang</strong><span>Admin, akuntan, staf keuangan, manajer, gudang, SDM, produksi, dan kasir dengan izin yang dapat diatur.</span></div></li>
          <li><b>✓</b><div><strong>Buku besar tidak dapat diubah</strong><span>Jurnal yang sudah diposting dikoreksi dengan jurnal pembalik; periode yang ditutup terkunci.</span></div></li>
          <li><b>✓</b><div><strong>Jejak audit berantai</strong><span>Siapa, kapan, apa, dan dari mana — setiap tindakan tercatat dan terlindungi rantai hash.</span></div></li>
        </ul>
      </div>
      ${shot('persetujuan', 'kotak-masuk', 'Tangkapan layar kotak persetujuan: jurnal memorial dan pesanan penjualan yang menunggu keputusan')}
    </div>
    <div class="split rev">
      <div>
        <span class="kicker">Asisten AI</span>
        <h2>Tanya angka keuangan dengan bahasa sehari-hari</h2>
        <p>“Bagaimana laba Medan bulan ini?”, “Piutang mana yang lewat jatuh tempo?”. Asisten membaca data langsung dari buku besar dan hanya menampilkan data yang boleh dilihat penggunanya.</p>
        <ul class="bul">
          <li><b>✓</b><div><strong>Laporan dalam hitungan detik</strong><span>KPI, laba rugi, neraca, kas &amp; bank, piutang, hutang, konsolidasi, dan rekonsiliasi.</span></div></li>
          <li><b>✓</b><div><strong>Aman dan tercatat</strong><span>Mengikuti peran dan cabang pengguna; setiap pertanyaan masuk ke jejak audit.</span></div></li>
        </ul>
      </div>
      ${shot('asisten', 'asisten', 'Tangkapan layar Asisten AI dengan contoh pertanyaan keuangan')}
    </div>
  </div>
</section>

<section class="alt" id="tampilan" aria-labelledby="tampil-h">
  <div class="wrap">
    <div class="sec-head">
      <span class="kicker">Tampilan aplikasi</span>
      <h2 id="tampil-h">Tampilan aplikasi ERP accounting</h2>
      <p>Tangkapan layar asli dari aplikasi dengan data contoh perusahaan fiktif empat cabang. Klik gambar untuk memperbesar.</p>
    </div>
    <div class="gallery">
      ${GALLERY.map(([f, t, d]) => `<figure class="g-item"><a href="/img/${f}.webp" target="_blank" rel="noopener"><img src="/img/${f}.webp" width="1600" height="1000" alt="Tangkapan layar ${t.toLowerCase()} aplikasi ERP accounting" loading="lazy" decoding="async"></a><figcaption><strong>${t}</strong><span>${d}</span></figcaption></figure>`).join('\n      ')}
    </div>
  </div>
</section>

<section aria-labelledby="modul-h">
  <div class="wrap">
    <div class="sec-head"><span class="kicker">Daftar modul</span><h2 id="modul-h">${MODULES.length} menu siap pakai dalam satu aplikasi</h2></div>
    <div class="modules">${MODULES.map((m) => `<span>${m}</span>`).join('')}</div>
  </div>
</section>

<section class="alt" id="implementasi" aria-labelledby="impl-h">
  <div class="wrap">
    <div class="sec-head">
      <span class="kicker">Implementasi</span>
      <h2 id="impl-h">Mulai menggunakan ERP dalam empat langkah</h2>
      <p>Kami mendampingi dari demo sampai perusahaan Anda berjalan penuh di aplikasi.</p>
    </div>
    <div class="steps">
      <div class="step"><h3>Konsultasi &amp; demo</h3><p>Kami pelajari alur kerja dan struktur cabang Anda, lalu tunjukkan aplikasinya secara langsung.</p></div>
      <div class="step"><h3>Pemasangan</h3><p>Aplikasi dipasang di server perusahaan atau server yang kami siapkan, lengkap dengan identitas perusahaan Anda.</p></div>
      <div class="step"><h3>Penyiapan data</h3><p>Bagan akun, cabang, peran dan pengguna, saldo awal, serta data master pelanggan, pemasok, barang, dan karyawan.</p></div>
      <div class="step"><h3>Pelatihan &amp; go-live</h3><p>Tim keuangan, penjualan, gudang, kasir, dan SDM dilatih sampai siap bertransaksi.</p></div>
    </div>
  </div>
</section>

<section id="faq" aria-labelledby="faq-h">
  <div class="wrap">
    <div class="sec-head"><span class="kicker">FAQ</span><h2 id="faq-h">Pertanyaan yang sering diajukan</h2></div>
    <div class="faq">
      ${FAQ.map(([q, a], i) => `<details${i === 0 ? ' open' : ''}><summary>${q}</summary><p>${a}</p></details>`).join('\n      ')}
    </div>
  </div>
</section>

<section aria-labelledby="cta-h" style="padding-bottom:0">
  <div class="wrap">
    <div class="cta">
      <div><h2 id="cta-h">Siap menyatukan operasional dan keuangan perusahaan Anda?</h2><p>Konsultasikan kebutuhan perusahaan Anda dan dapatkan demo aplikasi tanpa biaya.</p></div>
      <a class="btn btn-light" href="${wa('Halo, saya tertarik dengan Aplikasi ERP Accounting Multi-Cabang')}" target="_blank" rel="noopener"><svg aria-hidden="true"><use href="#i-wa"/></svg>Chat WhatsApp ${WA_TXT}</a>
    </div>
  </div>
</section>
</main>

<footer>
  <div class="wrap">
    <div class="foot">
      <div><h4>Aplikasi ERP Accounting Multi-Cabang</h4><p>Aplikasi ERP accounting berbasis web untuk perusahaan dengan kantor pusat dan cabang. Dikembangkan oleh <a href="https://semestateknologiutama.com/">Semesta Teknologi Utama</a>.</p></div>
      <div><h4>Halaman</h4><ul><li><a href="#apa-itu-erp">Apa itu ERP</a></li><li><a href="#kerugian">Kerugian tanpa ERP</a></li><li><a href="#manfaat">Manfaat</a></li><li><a href="#fitur">Fitur</a></li><li><a href="#faq">FAQ</a></li></ul></div>
      <div><h4>Kontak</h4><ul><li><a href="https://wa.me/${WA}" target="_blank" rel="noopener">WhatsApp: ${WA_TXT}</a></li><li><a href="https://semestateknologiutama.com/">semestateknologiutama.com</a></li></ul></div>
    </div>
    <div class="copy">© <span id="yr">2026</span> Semesta Teknologi Utama. Seluruh hak dilindungi.</div>
  </div>
</footer>
<a class="wa-float" href="${wa('Halo, saya ingin info Aplikasi ERP Accounting')}" target="_blank" rel="noopener" aria-label="Chat WhatsApp"><svg aria-hidden="true"><use href="#i-wa"/></svg></a>
<script>document.getElementById('yr').textContent=new Date().getFullYear();</script>
</body>
</html>
`;
writeFileSync(dir + 'public/index.html', html);
const imgs = ['', 'img/dasbor.webp', ...GALLERY.map((g) => `img/${g[0]}.webp`)];
writeFileSync(dir + 'public/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <url>
    <loc>${SITE}</loc>
    <lastmod>${new Date().toISOString().slice(0, 10)}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>1.0</priority>
${imgs.slice(1).map((i) => `    <image:image><image:loc>${SITE}${i}</image:loc></image:image>`).join('\n')}
  </url>
</urlset>
`);
writeFileSync(dir + 'public/robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE}sitemap.xml\n`);
console.log('landing siap', (html.length / 1024).toFixed(1), 'KB');
