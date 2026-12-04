"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * Data contoh (dummy) untuk pengujian aplikasi oleh pengguna.
 *
 * Melengkapi data hasil seed dasar sehingga setiap menu berisi contoh yang
 * dapat dicoba: transfer kas, rekening koran, setoran pajak, opname & transfer
 * stok, perintah kerja, kasir (POS), kehadiran & penggajian, penyusutan,
 * pemeliharaan, dokumen, pengadaan (PR → RFQ → PO → penerimaan → tagihan),
 * anggaran, penawaran, kontak, kampanye, tiket, janji bayar, dan proyek —
 * termasuk untuk Kantor Pusat (JKT).
 *
 * Semua data dibuat lewat API aplikasi sendiri (validasi, SoD, jurnal otomatis,
 * dan RLS tetap berlaku), bukan disisipkan langsung ke tabel. Seed dasar tidak
 * diubah sehingga uji e2e tetap memakai dataset emas yang sama.
 *
 * Idempoten: dilewati bila penanda (dokumen "Panduan Data Contoh") sudah ada.
 *
 *   npm run build && npm run seed:demo        (setelah migrate & seed)
 */
const node_crypto_1 = require("node:crypto");
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const main_js_1 = require("../main.js");
const config_js_1 = require("../config.js");
const node_path_1 = require("node:path");
const db_service_js_1 = require("../db/db.service.js");
const seed_js_1 = require("./seed.js");
const MARKER = 'Panduan Data Contoh';
async function main() {
    const cfg = (0, config_js_1.loadConfig)();
    const app = await (0, main_js_1.createApp)();
    app.useLogger(['error']);
    await app.listen(0);
    const base = `${await app.getUrl()}/api/v1`.replace('[::1]', '127.0.0.1');
    const db = app.get(db_service_js_1.DbService);
    const failures = [];
    const done = [];
    /* Token akses untuk pengguna seed tanpa kata sandi: sesi dibuat seperti login. */
    const tokens = new Map();
    const mint = async (emails) => {
        const rows = await db.run((0, db_service_js_1.systemContext)(), async (c) => (await c.query(`SELECT id, email, display_name, company_id FROM users WHERE status = 'aktif' AND lower(email) = ANY($1)`, [emails])).rows);
        for (const u of rows) {
            const sid = await db.run((0, db_service_js_1.systemContext)(), async (c) => (await c.query('INSERT INTO sessions (user_id, refresh_token_hash, ip, user_agent, expires_at) VALUES ($1,$2,$3,$4,$5) RETURNING id', [u.id, (0, node_crypto_1.createHash)('sha256').update((0, node_crypto_1.randomBytes)(32)).digest('hex'), '127.0.0.1', 'seed-demo', new Date(Date.now() + 2 * 3_600_000)])).rows[0].id);
            tokens.set(u.email.split('@')[0], jsonwebtoken_1.default.sign({ sub: u.id, sid, cid: u.company_id, email: u.email, name: u.display_name }, cfg.JWT_SECRET, { algorithm: 'HS256', expiresIn: 7200, audience: 'erp-api', issuer: 'erp-auth' }));
        }
    };
    await mint(['admin@knm.co.id', 'andi@knm.co.id', 'sari@knm.co.id', 'osmond@knm.co.id', 'fitri@knm.co.id', 'taufik@knm.co.id', 'kasir@knm.co.id']);
    for (const who of ['admin', 'andi', 'sari', 'osmond', 'fitri'])
        if (!tokens.has(who))
            throw new Error(`Pengguna seed ${who}@knm.co.id tidak ditemukan/aktif.`);
    /* Pastikan data contoh dasar modul yang ditambahkan setelah seed pertama sudah ada
       (jalur upgrade seed — idempoten; perusahaan sudah ada sehingga kata sandi tidak dipakai). */
    if (cfg.DATABASE_ADMIN_URL) {
        const root = process.env.PROTOTYPE_ASSETS_DIR || (0, node_path_1.resolve)(__dirname, '../../../../prototype/assets');
        const up = await (0, seed_js_1.seed)(cfg.DATABASE_ADMIN_URL, (0, node_crypto_1.randomBytes)(24).toString('base64url'), root);
        console.log(up.upgraded?.length ? `Seed dasar dilengkapi: ${up.upgraded.join('; ')}.` : 'Seed dasar sudah lengkap.');
    }
    const call = async (path, init) => {
        const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.get(init.as)}`, 'X-Branch-Id': init.branch ?? 'ALL' };
        if (init.period)
            headers['X-Period-Id'] = init.period;
        const res = await fetch(base + path, { method: init.method ?? (init.body === undefined ? 'GET' : 'POST'), headers, body: init.body === undefined ? (init.method === 'POST' ? '{}' : undefined) : JSON.stringify(init.body) });
        const text = await res.text();
        let body = null;
        try {
            body = text ? JSON.parse(text) : null;
        }
        catch {
            body = text;
        }
        return { status: res.status, body };
    };
    /** Panggilan yang wajib berhasil; kegagalan dilempar ke langkah pemanggil. */
    const must = async (label, path, init) => {
        const r = await call(path, init);
        if (r.status >= 300)
            throw new Error(`${label}: ${r.status} ${JSON.stringify(r.body?.error ?? r.body).slice(0, 300)}`);
        return r.body;
    };
    const post = (label, path, as, body = {}, branch = 'ALL') => must(label, path, { as, branch, method: 'POST', body });
    /** PO di bawah ambang persetujuan langsung disetujui; setujui hanya bila menunggu. */
    const approvePo = async (po, note) => { if (po.status === 'menunggu')
        await post('setujui PO', `/purchasing/orders/${po.id}/approve`, 'osmond', note ? { note } : {}); };
    /* DEMO_ONLY=kasir,... — jalankan ulang hanya langkah yang namanya memuat kata kunci (tanpa cek penanda). */
    const only = (process.env.DEMO_ONLY ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    const step = async (name, fn) => {
        if (only.length && !only.some((k) => name.toLowerCase().includes(k)))
            return;
        try {
            await fn();
            done.push(name);
            console.log(`  ✓ ${name}`);
        }
        catch (e) {
            failures.push(`${name}: ${e.message}`);
            console.log(`  ✗ ${name}: ${e.message}`);
        }
    };
    /* Penanda idempoten */
    const marker = await call(`/documents?q=${encodeURIComponent(MARKER)}`, { as: 'admin' });
    const docs = Array.isArray(marker.body) ? marker.body : marker.body?.data ?? marker.body?.documents ?? [];
    if (!only.length && docs.some((d) => d.name === MARKER)) {
        console.log('Data contoh sudah ada — dilewati.');
        await app.close();
        return;
    }
    const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
    const plusDays = (n) => new Date(Date.now() + 7 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
    const banks = (await must('rekening', '/ledger/bank-accounts', { as: 'andi' })).accounts;
    const bankOf = (branch, kas) => banks.find((b) => b.branchCode === branch && b.status === 'aktif' && (b.bankName === 'Kas') === kas && (kas || b.currency === 'IDR'))?.code;
    const products = await (async () => { const r = await must('produk', '/sales/products', { as: 'admin' }); return Array.isArray(r) ? r : r.data ?? r.products ?? []; })();
    const prod = (sku) => { const p = products.find((x) => x.sku === sku); if (!p)
        throw new Error(`produk ${sku} tidak ada`); return p; };
    const customers = await (async () => { const r = await must('pelanggan', '/sales/customers', { as: 'osmond' }); return Array.isArray(r) ? r : r.data ?? r.customers ?? []; })();
    const suppliers = await (async () => { const r = await must('pemasok', '/purchasing/suppliers', { as: 'osmond' }); return Array.isArray(r) ? r : r.data ?? r.suppliers ?? []; })();
    const activeSup = suppliers.filter((s) => (s.status ?? 'aktif') === 'aktif');
    const activeCust = customers.filter((c) => (c.status ?? 'aktif') === 'aktif');
    console.log('Data contoh: kas & bank');
    await step('transfer kas & bank (diposting, antar cabang, menunggu, ditolak)', async () => {
        const mk = (as, b) => post('transfer', '/cash/transfers', as, b);
        const t1 = await mk('sari', { fromBank: bankOf('JKT', false), toBank: bankOf('JKT', true), amount: 15_000_000, date: '2026-10-05', reference: 'Pengisian kas kecil kantor pusat' });
        await post('setujui transfer', `/cash/transfers/${t1.id}/approve`, 'andi', { note: 'Sesuai kebutuhan operasional' });
        const t2 = await mk('sari', { fromBank: bankOf('CKR', false), toBank: bankOf('CKR', true), amount: 7_500_000, date: '2026-10-12', reference: 'Kas kecil pabrik Oktober' });
        await post('setujui transfer', `/cash/transfers/${t2.id}/approve`, 'andi', {});
        const t3 = await mk('sari', { fromBank: bankOf('SBY', false), toBank: bankOf('JKT', false), amount: 25_000_000, date: '2026-10-20', reference: 'Setoran kelebihan kas Surabaya ke pusat' });
        await post('setujui transfer', `/cash/transfers/${t3.id}/approve`, 'andi', { note: 'Setoran rutin' });
        const t4 = await mk('sari', { fromBank: bankOf('JKT', false), toBank: bankOf('MDN', false), amount: 40_000_000, date: '2026-11-03', reference: 'Dropping modal kerja Medan' });
        await post('setujui transfer', `/cash/transfers/${t4.id}/approve`, 'andi', {});
        await mk('sari', { fromBank: bankOf('MDN', false), toBank: bankOf('MDN', true), amount: 3_000_000, date: '2026-11-25', reference: 'Kas kecil Medan Desember' });
        await mk('admin', { fromBank: bankOf('CKR', false), toBank: bankOf('JKT', false), amount: 12_000_000, date: '2026-12-01', reference: 'Setoran Cikarang — menunggu persetujuan' });
        const t7 = await mk('sari', { fromBank: bankOf('JKT', false), toBank: bankOf('SBY', true), amount: 2_000_000, date: '2026-11-18', reference: 'Permintaan kas kecil di luar anggaran' });
        await post('tolak transfer', `/cash/transfers/${t7.id}/reject`, 'andi', { note: 'Tidak dianggarkan bulan ini' });
    });
    await step('rekening koran (impor CSV & pencocokan otomatis)', async () => {
        const jkt = banks.find((b) => b.code === bankOf('JKT', false));
        const card = await must('kartu bank', `/ledger/accounts/${jkt.glAccountCode}/card?bank=${jkt.code}`, { as: 'andi', branch: 'JKT', period: '2026-10' });
        const fmt = (n) => n.toLocaleString('id-ID') + ',00';
        const dmy = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
        let run = card.opening;
        const rows = ['Tanggal;Keterangan;Referensi;Debit;Kredit;Saldo', `01/10/2026;SALDO AWAL;;;;"${fmt(run)}"`];
        for (const l of card.lines) {
            run += l.debit - l.credit;
            rows.push(`${dmy(l.date)};"${String(l.description).replace(/"/g, '')}";${l.ref ?? ''};${l.credit ? `"${fmt(l.credit)}"` : ''};${l.debit ? `"${fmt(l.debit)}"` : ''};"${fmt(run)}"`);
        }
        run -= 25_000;
        rows.push(`31/10/2026;BIAYA ADMINISTRASI BULANAN;;"25.000,00";;"${fmt(run)}"`);
        run += 184_250;
        rows.push(`31/10/2026;BUNGA JASA GIRO;;;"184.250,00";"${fmt(run)}"`);
        await post('impor rekening koran', '/cash/statements', 'sari', { bankAccount: jkt.code, fileName: `mutasi-${jkt.code.toLowerCase()}-okt-2026.csv`, content: rows.join('\n') });
    });
    console.log('Data contoh: persediaan');
    await step('transfer stok (antar cabang diterima, dalam perjalanan, draf)', async () => {
        const t1 = await post('transfer stok', '/inventory/transfers', 'admin', { fromWarehouse: 'Cikarang', toWarehouse: 'Jakarta', date: '2026-10-06', notes: 'Stok suku cadang kantor pusat', lines: [{ sku: 'BRG-4501', qty: 600 }, { sku: 'BRG-2217', qty: 30 }, { sku: 'BRG-0885', qty: 2 }] });
        await post('kirim', `/inventory/transfers/${t1.id}/ship`, 'admin');
        await post('terima', `/inventory/transfers/${t1.id}/receive`, 'admin', { date: '2026-10-07' });
        const t2 = await post('transfer stok', '/inventory/transfers', 'admin', { fromWarehouse: 'Cikarang', toWarehouse: 'Surabaya', date: '2026-11-10', notes: 'Kebutuhan proyek Surabaya', lines: [{ sku: 'BRG-1108', qty: 60 }, { sku: 'BRG-8302', qty: 40 }] });
        await post('kirim', `/inventory/transfers/${t2.id}/ship`, 'admin');
        await post('terima', `/inventory/transfers/${t2.id}/receive`, 'fitri', { date: '2026-11-12' }, 'SBY');
        const t3 = await post('transfer stok', '/inventory/transfers', 'admin', { fromWarehouse: 'Cikarang', toWarehouse: 'Medan', date: '2026-12-02', notes: 'Pengiriman via ekspedisi laut', lines: [{ sku: 'BRG-9014', qty: 4 }, { sku: 'BRG-4501', qty: 1000 }] });
        await post('kirim', `/inventory/transfers/${t3.id}/ship`, 'admin');
        await post('transfer stok', '/inventory/transfers', 'fitri', { fromWarehouse: 'Surabaya', toWarehouse: 'Medan', notes: 'Rencana kirim kabel ke Medan', lines: [{ sku: 'BRG-3390', qty: 50 }] }, 'SBY');
    });
    await step('penyesuaian & opname stok (diposting, menunggu)', async () => {
        const stock = (await must('stok', '/inventory/stock', { as: 'andi' })).items;
        const on = (sku, wh) => stock.find((i) => i.sku === sku && i.warehouse === wh)?.onHand ?? 0;
        const a1 = await post('opname', '/inventory/adjustments', 'fitri', { warehouse: 'Surabaya', date: '2026-10-31', reason: 'opname', notes: 'Opname akhir Oktober', lines: [{ sku: 'BRG-3390', countedQty: on('BRG-3390', 'Surabaya') - 6 }, { sku: 'BRG-6110', countedQty: on('BRG-6110', 'Surabaya') + 1 }] }, 'SBY');
        await post('setujui opname', `/inventory/adjustments/${a1.id}/approve`, 'andi', { note: 'Sesuai berita acara opname' });
        const a2 = await post('barang rusak', '/inventory/adjustments', 'admin', { warehouse: 'Cikarang', date: '2026-11-14', reason: 'rusak', notes: 'Kaleng cat penyok saat bongkar muat', lines: [{ sku: 'BRG-5023', countedQty: on('BRG-5023', 'Cikarang') - 3 }] });
        await post('setujui', `/inventory/adjustments/${a2.id}/approve`, 'andi', {});
        await post('opname', '/inventory/adjustments', 'admin', { warehouse: 'Jakarta', date: '2026-11-30', reason: 'opname', notes: 'Opname gudang pusat November', lines: [{ sku: 'BRG-4501', countedQty: on('BRG-4501', 'Jakarta') - 12 }] });
        await post('opname', '/inventory/adjustments', 'admin', { warehouse: 'Medan', date: '2026-12-01', reason: 'opname', notes: 'Opname Medan awal Desember', lines: [{ sku: 'BRG-1108', countedQty: on('BRG-1108', 'Medan') - 2 }] });
    });
    console.log('Data contoh: produksi & kasir');
    await step('perintah kerja produksi (selesai, berjalan, antre)', async () => {
        const boms = await (async () => { const r = await must('BOM', '/production/boms', { as: 'admin' }); return Array.isArray(r) ? r : r.data ?? r.boms ?? []; })();
        const brk = boms.find((b) => b.code === 'BOM-BRK-B'), pnl = boms.find((b) => b.code === 'BOM-PNL-IP65');
        if (!brk)
            throw new Error('BOM-BRK-B tidak ditemukan');
        const w1 = await post('WO', '/production/work-orders', 'admin', { bomId: brk.id, warehouse: 'Cikarang', plannedQty: 40, date: '2026-10-14', dueDate: '2026-10-24', line: 'Lini 2 — Pres', pic: 'Dedi Kurnia' });
        await post('keluarkan bahan', `/production/work-orders/${w1.id}/issue`, 'admin', { date: '2026-10-15' });
        await post('QC', `/production/work-orders/${w1.id}/qc`, 'admin', { goodQty: 39, rejectQty: 1, note: 'Satu unit retak las' });
        await post('selesai', `/production/work-orders/${w1.id}/complete`, 'osmond', {});
        const w2 = await post('WO', '/production/work-orders', 'admin', { bomId: brk.id, warehouse: 'Cikarang', plannedQty: 24, date: '2026-11-25', dueDate: '2026-12-10', line: 'Lini 1 — Potong', pic: 'Agus Salim' });
        await post('keluarkan bahan', `/production/work-orders/${w2.id}/issue`, 'admin', { date: '2026-11-26', lines: [{ sku: 'BRG-1042', qty: 4 }] });
        if (pnl)
            await post('WO', '/production/work-orders', 'admin', { bomId: pnl.id, warehouse: 'Cikarang', plannedQty: 6, date: today, dueDate: plusDays(14), line: 'Lini 3 — Rakit Panel', pic: 'Dedi Kurnia' });
    });
    await step('kasir/POS (shift diposting, ditutup, terbuka)', async () => {
        /* Akun kasir khusus data uji: shift admin yang sudah ada tidak disentuh.
           Kata sandi sementara tidak dicatat — administrator mengatur ulang lewat menu Pengguna. */
        if (!tokens.has('kasir')) {
            const r = await call('/admin/users', { as: 'admin', method: 'POST', body: { email: 'kasir@knm.co.id', name: 'Kasir Toko', roles: [{ role: 'kasir', branch: 'ALL' }] } });
            if (r.status >= 300 && r.status !== 409)
                throw new Error(`akun kasir: ${r.status} ${JSON.stringify(r.body?.error ?? r.body).slice(0, 200)}`);
            await mint(['kasir@knm.co.id']);
            if (!tokens.has('kasir'))
                throw new Error('akun kasir@knm.co.id tidak aktif');
        }
        /* Akun baru wajib ganti kata sandi sementara sebelum memakai API. Kata sandi sementara
           tidak diketahui siapa pun, jadi kewajiban itu dilepas selama akun belum pernah login;
           "Atur ulang kata sandi" di menu Pengguna memasangnya kembali. */
        await db.run((0, db_service_js_1.systemContext)(), (c) => c.query(`UPDATE users SET must_change_password = false WHERE lower(email) = 'kasir@knm.co.id' AND last_login_at IS NULL`));
        const sh1 = await post('buka shift', '/pos/shifts', 'kasir', { warehouse: 'Cikarang', cashAccount: bankOf('CKR', true), settlementAccount: bankOf('CKR', false), openingCash: 500_000, date: '2026-11-27' });
        await post('trx', `/pos/shifts/${sh1.id}/transactions`, 'kasir', { method: 'tunai', tendered: 1_000_000, lines: [{ sku: 'BRG-1108', qty: 2 }] });
        await post('trx', `/pos/shifts/${sh1.id}/transactions`, 'kasir', { method: 'qris', reference: 'QR-240117', lines: [{ sku: 'BRG-4501', qty: 50 }, { sku: 'BRG-2217', qty: 4 }] });
        await post('trx', `/pos/shifts/${sh1.id}/transactions`, 'kasir', { method: 'debit', reference: 'EDC-55102', lines: [{ sku: 'BRG-0885', qty: 1 }] });
        const t4 = await post('trx', `/pos/shifts/${sh1.id}/transactions`, 'kasir', { method: 'tunai', tendered: 100_000, lines: [{ sku: 'BRG-4501', qty: 5 }] });
        const v = await post('void', `/pos/transactions/${t4.id}/void`, 'osmond', { reason: 'Pelanggan batal membeli' });
        await post('tutup shift', `/pos/shifts/${sh1.id}/close`, 'kasir', { countedCash: v.summary.expectedCash, note: 'Kas sesuai' });
        await post('posting shift', `/pos/shifts/${sh1.id}/post`, 'osmond');
        const sh2 = await post('buka shift', '/pos/shifts', 'kasir', { warehouse: 'Surabaya', cashAccount: bankOf('SBY', true), settlementAccount: bankOf('SBY', false), openingCash: 300_000, date: '2026-12-02' });
        await post('trx', `/pos/shifts/${sh2.id}/transactions`, 'kasir', { method: 'tunai', tendered: 500_000, lines: [{ sku: 'BRG-3390', qty: 8 }] });
        const t6 = await post('trx', `/pos/shifts/${sh2.id}/transactions`, 'kasir', { method: 'transfer', reference: 'BCA-8812', lines: [{ sku: 'BRG-6110', qty: 1 }] }).catch(() => post('trx', `/pos/shifts/${sh2.id}/transactions`, 'kasir', { method: 'qris', reference: 'QR-240212', lines: [{ sku: 'BRG-6110', qty: 1 }] }));
        void t6;
        const s2 = await must('shift', `/pos/shifts/${sh2.id}`, { as: 'kasir' });
        await post('tutup shift', `/pos/shifts/${sh2.id}/close`, 'kasir', { countedCash: (s2.summary?.expectedCash ?? 300_000) - 2_000, note: 'Selisih kurang Rp2.000 — menunggu posting supervisor' });
        /* Toko kantor pusat (gudang Jakarta, stok dari transfer contoh) — shift diposting */
        const shj = await post('buka shift', '/pos/shifts', 'kasir', { warehouse: 'Jakarta', cashAccount: bankOf('JKT', true), settlementAccount: bankOf('JKT', false), openingCash: 250_000, date: '2026-11-30' });
        await post('trx', `/pos/shifts/${shj.id}/transactions`, 'kasir', { method: 'tunai', tendered: 300_000, lines: [{ sku: 'BRG-4501', qty: 40 }] });
        const tj = await post('trx', `/pos/shifts/${shj.id}/transactions`, 'kasir', { method: 'qris', reference: 'QR-241130', lines: [{ sku: 'BRG-2217', qty: 6 }] });
        const sj = await must('shift', `/pos/shifts/${shj.id}`, { as: 'kasir' });
        void tj;
        await post('tutup shift', `/pos/shifts/${shj.id}/close`, 'kasir', { countedCash: sj.summary?.expectedCash ?? 250_000, note: 'Kas sesuai' });
        await post('posting shift', `/pos/shifts/${shj.id}/post`, 'osmond');
        /* Toko Medan — shift diposting */
        const shm = await post('buka shift', '/pos/shifts', 'kasir', { warehouse: 'Medan', cashAccount: bankOf('MDN', true), settlementAccount: bankOf('MDN', false), openingCash: 200_000, date: '2026-11-21' });
        await post('trx', `/pos/shifts/${shm.id}/transactions`, 'kasir', { method: 'tunai', tendered: 1_000_000, lines: [{ sku: 'BRG-1108', qty: 2 }] });
        await post('trx', `/pos/shifts/${shm.id}/transactions`, 'kasir', { method: 'qris', reference: 'QR-241121', lines: [{ sku: 'BRG-4501', qty: 100 }] });
        const sm = await must('shift', `/pos/shifts/${shm.id}`, { as: 'kasir' });
        await post('tutup shift', `/pos/shifts/${shm.id}/close`, 'kasir', { countedCash: sm.summary?.expectedCash ?? 200_000, note: 'Kas sesuai' });
        await post('posting shift', `/pos/shifts/${shm.id}/post`, 'osmond');
        const sh3 = await post('buka shift', '/pos/shifts', 'kasir', { warehouse: 'Cikarang', cashAccount: bankOf('CKR', true), settlementAccount: bankOf('CKR', false), openingCash: 500_000, date: today });
        await post('trx', `/pos/shifts/${sh3.id}/transactions`, 'kasir', { method: 'tunai', tendered: 500_000, lines: [{ sku: 'BRG-8302', qty: 3 }] });
    });
    console.log('Data contoh: SDM & aset');
    await step('kehadiran Oktober–Desember (semua cabang)', async () => {
        const days = [];
        for (let d = new Date('2026-10-01T00:00:00Z'); d.toISOString().slice(0, 10) <= today; d.setUTCDate(d.getUTCDate() + 1)) {
            if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6)
                days.push(d.toISOString().slice(0, 10));
        }
        for (const br of ['JKT', 'CKR', 'SBY', 'MDN'])
            for (const date of days)
                await post(`isi kehadiran ${br} ${date}`, '/hr/attendance/fill', 'admin', { date }, br);
        /* Variasi: lembur, izin, sakit, dan alpa */
        const emps = await (async () => { const r = await must('karyawan', '/hr/employees', { as: 'admin' }); return Array.isArray(r) ? r : r.data ?? r.employees ?? []; })();
        const byBr = (br) => emps.filter((e) => (e.branch ?? e.branchCode) === br && (e.status ?? 'aktif') === 'aktif');
        const pick = [...byBr('CKR').slice(0, 2), ...byBr('JKT').slice(0, 1), ...byBr('SBY').slice(0, 1)];
        const marks = [
            { date: '2026-11-05', status: 'hadir', clockIn: '07:55', clockOut: '20:10', overtimeHours: 3 },
            { date: '2026-11-12', status: 'izin' }, { date: '2026-11-19', status: 'sakit' },
            { date: '2026-11-26', status: 'hadir', clockIn: '08:00', clockOut: '19:00', overtimeHours: 2 }, { date: '2026-12-02', status: 'alpa' },
        ];
        for (const [i, e] of pick.entries())
            for (const m of marks.slice(i % 2, i % 2 + 3))
                await post('kehadiran', '/hr/attendance', 'admin', { employeeId: e.id, ...m }, e.branch ?? e.branchCode);
    });
    await step('penggajian Oktober (diposting & dibayar) dan November (draf)', async () => {
        const runs = [];
        for (const br of ['JKT', 'CKR', 'SBY', 'MDN'])
            runs.push(await post(`daftar gaji ${br}`, '/hr/payroll/runs', 'admin', { branch: br, period: '2026-10' }));
        for (const r of runs)
            await post('posting gaji', `/hr/payroll/runs/${r.id}/post`, 'andi');
        const payable = await must('slip', '/hr/payroll/payable', { as: 'sari' });
        const ids = payable.filter((p) => runs.some((r) => r.id === p.runId)).map((p) => p.id);
        if (ids.length)
            await post('bayar gaji', '/hr/payroll/payments', 'sari', { bankAccount: bankOf('JKT', false), date: '2026-10-30', slipIds: ids });
        await post('daftar gaji', '/hr/payroll/runs', 'admin', { branch: 'CKR', period: '2026-11' });
    });
    await step('penyusutan aset Agustus–November', async () => {
        for (const period of ['2026-08', '2026-09', '2026-10', '2026-11']) {
            const r = await call('/assets/depreciation/run', { as: 'andi', method: 'POST', body: { period } });
            if (r.status >= 300 && r.body?.error?.code !== 'DEPRECIATION_DONE')
                throw new Error(`penyusutan ${period}: ${r.status} ${JSON.stringify(r.body?.error ?? r.body).slice(0, 200)}`);
        }
    });
    await step('pemeliharaan aset (terjadwal, berjalan, selesai + suku cadang)', async () => {
        const assets = (await must('aset', '/assets', { as: 'andi' })).assets;
        const a = (code) => assets.find((x) => x.code === code);
        const hilux = a('AST-0045'), server = a('AST-0051'), cnc = a('AST-0014'), crane = a('AST-0056');
        if (hilux) {
            const m = await post('pemeliharaan', '/assets/maintenance', 'sari', { assetId: hilux.id, kind: 'preventif', priority: 'sedang', assignee: 'Bengkel Auto2000', scheduledDate: '2026-11-08', description: 'Servis berkala 40.000 km', estimatedCost: 2_500_000 });
            await post('mulai', `/assets/maintenance/${m.id}/start`, 'sari', undefined, 'JKT');
            await post('selesai', `/assets/maintenance/${m.id}/complete`, 'sari', { date: '2026-11-09', serviceCost: 1_850_000, bank: bankOf('JKT', true), parts: [{ warehouse: 'Jakarta', sku: 'BRG-0885', qty: 1 }] }, 'JKT');
        }
        if (server) {
            const m = await post('pemeliharaan', '/assets/maintenance', 'sari', { assetId: server.id, kind: 'korektif', priority: 'tinggi', assignee: 'Tim TI Pusat', scheduledDate: '2026-12-03', description: 'Ganti hard disk RAID yang rusak', estimatedCost: 6_000_000 });
            await post('mulai', `/assets/maintenance/${m.id}/start`, 'sari', undefined, 'JKT');
            await post('pemeliharaan', '/assets/maintenance', 'sari', { assetId: server.id, kind: 'preventif', priority: 'rendah', assignee: 'Tim TI Pusat', scheduledDate: plusDays(20), description: 'Pembaruan firmware & pembersihan rak', estimatedCost: 750_000 });
        }
        if (cnc) {
            const m = await post('pemeliharaan', '/assets/maintenance', 'sari', { assetId: cnc.id, kind: 'preventif', priority: 'sedang', assignee: 'Slamet Riyadi', scheduledDate: '2026-11-20', description: 'Penggantian bearing & oli hidrolik', estimatedCost: 3_000_000 });
            await post('mulai', `/assets/maintenance/${m.id}/start`, 'sari', undefined, 'CKR');
            await post('selesai', `/assets/maintenance/${m.id}/complete`, 'sari', { date: '2026-11-21', serviceCost: 1_200_000, bank: bankOf('CKR', true), parts: [{ warehouse: 'Cikarang', sku: 'BRG-2217', qty: 4 }, { warehouse: 'Cikarang', sku: 'BRG-0885', qty: 1 }] }, 'CKR');
        }
        if (crane)
            await post('pemeliharaan', '/assets/maintenance', 'sari', { assetId: crane.id, kind: 'inspeksi', priority: 'tinggi', assignee: 'PT Sertifikasi Angkat', scheduledDate: plusDays(10), description: 'Inspeksi & sertifikasi K3 tahunan', estimatedCost: 4_500_000 })
                .catch(() => post('pemeliharaan', '/assets/maintenance', 'sari', { assetId: crane.id, kind: 'preventif', priority: 'tinggi', assignee: 'PT Sertifikasi Angkat', scheduledDate: plusDays(10), description: 'Inspeksi & sertifikasi K3 tahunan', estimatedCost: 4_500_000 }));
    });
    console.log('Data contoh: pengadaan');
    await step('PR → RFQ → PO kantor pusat (JKT)', async () => {
        const pr = await post('PR', '/purchasing/requisitions', 'sari', { branch: 'JKT', requestDate: '2026-11-02', neededDate: '2026-11-20', department: 'Keuangan', description: 'Perlengkapan kantor & perangkat staf baru', priority: 'sedang', submit: true,
            lines: [{ description: 'Laptop 14" i5/16GB untuk staf keuangan', qty: 2, price: 14_500_000, expenseAccount: '5-3701' }, { description: 'Kertas A4 80gsm (rim)', qty: 40, price: 52_000, expenseAccount: '5-3701' }] }, 'JKT');
        await post('setujui PR', `/purchasing/requisitions/${pr.id}/approve`, 'osmond', { note: 'Sesuai anggaran perlengkapan' });
        const [s1, s2] = activeSup;
        const rfq = await post('RFQ', '/purchasing/rfqs', 'sari', { requisitionId: pr.id, date: '2026-11-04', deadline: '2026-11-11', supplierIds: [s1.id, s2.id] }, 'JKT');
        const prDetail = await must('PR', `/purchasing/requisitions/${pr.id}`, { as: 'sari', branch: 'JKT' });
        const lineNos = (prDetail.lines ?? []).map((l) => l.lineNo);
        await post('penawaran vendor', `/purchasing/rfqs/${rfq.id}/quotes`, 'sari', { supplierId: s1.id, quoteRef: 'Q-JKT-1101', quoteDate: '2026-11-08', leadDays: 5, validUntil: '2026-12-31', prices: lineNos.map((n, i) => ({ lineNo: n, price: i === 0 ? 14_200_000 : 50_500 })) }, 'JKT');
        await post('penawaran vendor', `/purchasing/rfqs/${rfq.id}/quotes`, 'sari', { supplierId: s2.id, quoteRef: 'Q-JKT-1102', quoteDate: '2026-11-09', leadDays: 3, validUntil: '2026-12-31', prices: lineNos.map((n, i) => ({ lineNo: n, price: i === 0 ? 14_650_000 : 49_000 })) }, 'JKT');
        const rfqNow = await must('RFQ', `/purchasing/rfqs/${rfq.id}`, { as: 'sari', branch: 'JKT' });
        const q1id = (rfqNow.quotes ?? []).find((q) => q.supplierId === s1.id)?.id;
        if (!q1id)
            throw new Error('penawaran vendor pemenang tidak ditemukan');
        await post('pilih pemenang', `/purchasing/rfqs/${rfq.id}/award`, 'sari', { quoteId: q1id, orderDate: '2026-11-12', reason: 'Harga laptop terendah, garansi resmi 3 tahun' }, 'JKT');
        /* PR kedua menunggu persetujuan & RFQ terbuka */
        await post('PR', '/purchasing/requisitions', 'sari', { branch: 'JKT', requestDate: '2026-11-28', neededDate: '2026-12-15', department: 'Umum', description: 'Kursi ergonomis ruang rapat', priority: 'rendah', submit: true, lines: [{ description: 'Kursi ergonomis', qty: 10, price: 1_750_000, expenseAccount: '5-3701' }] }, 'JKT');
        const pr3 = await post('PR', '/purchasing/requisitions', 'sari', { branch: 'JKT', requestDate: '2026-12-01', neededDate: '2026-12-20', department: 'TI', description: 'Perangkat jaringan cadangan', priority: 'tinggi', submit: true, lines: [{ description: 'Switch 24 port gigabit', qty: 2, price: 4_800_000, expenseAccount: '5-3401' }] }, 'JKT');
        await post('setujui PR', `/purchasing/requisitions/${pr3.id}/approve`, 'osmond', {});
        await post('RFQ', '/purchasing/rfqs', 'sari', { requisitionId: pr3.id, date: today, deadline: plusDays(7), supplierIds: activeSup.slice(0, 3).map((s) => s.id) }, 'JKT');
        /* Gudang Surabaya: PR dari staf gudang → disetujui → RFQ menunggu penawaran */
        const prs = await post('PR', '/purchasing/requisitions', 'fitri', { branch: 'SBY', requestDate: '2026-11-24', neededDate: '2026-12-12', department: 'Gudang', description: 'Selang hidrolik untuk stok pengaman', priority: 'tinggi', submit: true, lines: [{ productId: prod('BRG-7811').id, qty: 60, price: 118_000 }] }, 'SBY');
        await post('setujui PR', `/purchasing/requisitions/${prs.id}/approve`, 'osmond', { note: 'Stok selang habis' });
        await post('RFQ', '/purchasing/rfqs', 'sari', { requisitionId: prs.id, date: '2026-11-26', deadline: plusDays(5), supplierIds: activeSup.slice(1, 3).map((s) => s.id) }, 'SBY');
        /* Cabang Medan: PR disetujui → RFQ; satu PR menunggu */
        const prm = await post('PR', '/purchasing/requisitions', 'sari', { branch: 'MDN', requestDate: '2026-11-17', neededDate: '2026-12-05', department: 'Operasional', description: 'Rantai transmisi untuk pelanggan perkebunan', priority: 'sedang', submit: true, lines: [{ productId: prod('BRG-8302').id, qty: 120, price: 97_000 }] }, 'MDN');
        await post('setujui PR', `/purchasing/requisitions/${prm.id}/approve`, 'taufik', { note: 'Pesanan pelanggan sudah masuk' }).catch(() => post('setujui PR', `/purchasing/requisitions/${prm.id}/approve`, 'osmond', {}));
        await post('RFQ', '/purchasing/rfqs', 'sari', { requisitionId: prm.id, date: '2026-11-19', deadline: plusDays(4), supplierIds: activeSup.slice(0, 2).map((s) => s.id) }, 'MDN');
        await post('PR', '/purchasing/requisitions', 'sari', { branch: 'MDN', requestDate: '2026-12-02', neededDate: '2026-12-20', department: 'Umum', description: 'Alat pelindung diri gudang', priority: 'rendah', submit: true, lines: [{ description: 'Sepatu & helm keselamatan', qty: 12, price: 450_000, expenseAccount: '5-3701' }] }, 'MDN');
    });
    await step('PO barang → penerimaan → tagihan → pembayaran (CKR, SBY)', async () => {
        const sup = activeSup[0], sup2 = activeSup[1] ?? activeSup[0];
        const po = await post('PO', '/purchasing/orders', 'sari', { branch: 'CKR', supplierId: sup.id, orderDate: '2026-10-08', lines: [{ productId: prod('BRG-2217').id, qty: 200, price: 79_000 }, { productId: prod('BRG-5023').id, qty: 60, price: 92_000 }], submit: true }, 'CKR');
        await approvePo(po, 'Stok pengaman produksi');
        const full = await must('PO', `/purchasing/orders/${po.id}`, { as: 'admin' });
        await post('terima barang', `/purchasing/orders/${po.id}/receive`, 'admin', { date: '2026-10-13', lines: full.lines.map((l) => ({ orderLineId: l.id, qty: l.qty })) });
        const inv = await post('tagihan', '/purchasing/invoices', 'sari', { orderId: po.id, invoiceDate: '2026-10-14', supplierInvoiceNo: 'INV/X/2026/0451', supplierTotal: full.total }, 'CKR');
        await post('posting tagihan', `/purchasing/invoices/${inv.id}/post`, 'andi', undefined, 'CKR');
        await post('ajukan bayar', '/purchasing/payments', 'sari', { invoiceId: inv.id, amount: full.total, bankAccount: bankOf('CKR', false), reference: 'Pelunasan INV/X/2026/0451' }, 'CKR');
        /* SBY: diterima sebagian */
        const po2 = await post('PO', '/purchasing/orders', 'sari', { branch: 'SBY', supplierId: sup2.id, orderDate: '2026-11-16', lines: [{ productId: prod('BRG-3390').id, qty: 300, price: 35_000 }, { productId: prod('BRG-7811').id, qty: 80, price: 117_000 }], submit: true }, 'SBY');
        await approvePo(po2);
        const f2 = await must('PO', `/purchasing/orders/${po2.id}`, { as: 'fitri', branch: 'SBY' });
        await post('terima sebagian', `/purchasing/orders/${po2.id}/receive`, 'fitri', { date: '2026-11-20', lines: [{ orderLineId: f2.lines[0].id, qty: 200 }, { orderLineId: f2.lines[1].id, qty: 80 }] }, 'SBY');
        /* JKT: PO jasa menunggu persetujuan */
        await post('PO', '/purchasing/orders', 'sari', { branch: 'JKT', supplierId: sup.id, orderDate: '2026-12-01', lines: [{ description: 'Jasa kebersihan gedung Desember', qty: 1, price: 18_000_000, expenseAccount: '5-3101' }], submit: true }, 'JKT');
    });
    console.log('Data contoh: perencanaan & CRM');
    await step('anggaran kantor pusat (cabang & pusat biaya)', async () => {
        const ccs = await (async () => { const r = await must('pusat biaya', '/cost-centers', { as: 'admin' }); return Array.isArray(r) ? r : r.data ?? r.costCenters ?? []; })();
        const adm = ccs.find((c) => c.code === 'PB-ADM'), kom = ccs.find((c) => c.code === 'PB-KOM');
        const lines = [{ account: '5-2201', annual: 1_440_000_000 }, { account: '5-3101', annual: 216_000_000 }, { account: '5-3301', annual: 360_000_000 }, { account: '5-3601', annual: 120_000_000 }, { account: '5-3701', annual: 96_000_000 }];
        const b1 = await post('anggaran', '/budgets', 'sari', { branch: 'JKT', fiscalYear: 2026, name: 'Anggaran Kantor Pusat 2026', lines });
        await post('ajukan', `/budgets/${b1.id}/submit`, 'sari');
        await post('setujui', `/budgets/${b1.id}/approve`, 'andi', {});
        if (adm) {
            const b2 = await post('anggaran', '/budgets', 'sari', { branch: 'JKT', costCenterId: adm.id, fiscalYear: 2026, name: 'Administrasi & Umum — Pusat 2026', lines: [{ account: '5-3701', annual: 60_000_000 }, { account: '5-3101', annual: 150_000_000 }, { account: '5-3601', annual: 48_000_000 }] });
            await post('ajukan', `/budgets/${b2.id}/submit`, 'sari');
            await post('setujui', `/budgets/${b2.id}/approve`, 'andi', {});
        }
        if (kom) {
            const b3 = await post('anggaran', '/budgets', 'sari', { branch: 'JKT', costCenterId: kom.id, fiscalYear: 2026, name: 'Komersial — Pusat 2026', lines: [{ account: '5-2301', annual: 240_000_000 }, { account: '5-3601', annual: 90_000_000 }] });
            await post('ajukan', `/budgets/${b3.id}/submit`, 'sari');
        }
        await post('anggaran', '/budgets', 'sari', { branch: 'JKT', fiscalYear: 2027, name: 'Rancangan Anggaran Kantor Pusat 2027', fromActualYear: 2026, growthPct: 8 });
        const bm = await post('anggaran', '/budgets', 'sari', { branch: 'MDN', fiscalYear: 2026, name: 'Anggaran Cabang Medan 2026', lines: [{ account: '5-2201', annual: 420_000_000 }, { account: '5-2401', annual: 96_000_000 }, { account: '5-3101', annual: 60_000_000 }, { account: '5-3301', annual: 144_000_000 }] });
        await post('ajukan', `/budgets/${bm.id}/submit`, 'sari');
        await post('setujui', `/budgets/${bm.id}/approve`, 'andi', {});
        const ops = ccs.find((c) => c.code === 'PB-OPS');
        if (ops) {
            const bo = await post('anggaran', '/budgets', 'sari', { branch: 'MDN', costCenterId: ops.id, fiscalYear: 2026, name: 'Operasional — Medan 2026', lines: [{ account: '5-2401', annual: 72_000_000 }, { account: '5-3401', annual: 36_000_000 }] });
            await post('ajukan', `/budgets/${bo.id}/submit`, 'sari');
            await post('setujui', `/budgets/${bo.id}/approve`, 'andi', {});
        }
    });
    await step('penawaran penjualan kantor pusat (draf, terkirim, diterima)', async () => {
        const svc = prod('JAS-0031'), kal = prod('JAS-0020'), mnt = prod('JAS-0010');
        const [c1, c2, c3] = activeCust;
        const q1 = await post('penawaran', '/crm/quotations', 'sari', { branch: 'JKT', customerId: c1.id, quoteDate: '2026-11-18', validUntil: plusDays(30), notes: 'Termasuk mobilisasi tim', lines: [{ productId: svc.id, description: svc.name, kind: 'jasa', unit: 'paket', qty: 1, price: svc.price }, { productId: kal.id, description: kal.name, kind: 'jasa', unit: 'paket', qty: 2, price: kal.price }] }, 'JKT');
        await post('kirim', `/crm/quotations/${q1.id}/send`, 'sari', undefined, 'JKT');
        await post('diterima', `/crm/quotations/${q1.id}/accept`, 'sari', {}, 'JKT');
        const q2 = await post('penawaran', '/crm/quotations', 'sari', { branch: 'JKT', customerId: (c2 ?? c1).id, quoteDate: '2026-11-28', validUntil: plusDays(21), lines: [{ productId: mnt.id, description: 'Kontrak perawatan mesin 12 bulan', kind: 'jasa', unit: 'bulan', qty: 12, price: mnt.price }] }, 'JKT');
        await post('kirim', `/crm/quotations/${q2.id}/send`, 'sari', undefined, 'JKT');
        await post('penawaran', '/crm/quotations', 'sari', { branch: 'JKT', customerId: (c3 ?? c1).id, quoteDate: today, validUntil: plusDays(30), lines: [{ productId: kal.id, description: 'Kalibrasi alat ukur tahunan', kind: 'jasa', unit: 'paket', qty: 3, price: kal.price }] }, 'JKT');
        const qm = await post('penawaran', '/crm/quotations', 'sari', { branch: 'MDN', customerId: (c2 ?? c1).id, quoteDate: '2026-11-26', validUntil: plusDays(25), lines: [{ productId: prod('BRG-1108').id, description: prod('BRG-1108').name, kind: 'barang', unit: 'pcs', qty: 40, price: prod('BRG-1108').price }, { productId: mnt.id, description: 'Perawatan mesin di lokasi', kind: 'jasa', unit: 'paket', qty: 1, price: mnt.price }] }, 'MDN');
        await post('kirim', `/crm/quotations/${qm.id}/send`, 'sari', undefined, 'MDN');
    });
    await step('kontak pelanggan & pemasok', async () => {
        const names = [['Rina Wijayanti', 'Manajer Pengadaan', '081233445566'], ['Budi Santoso', 'Kepala Teknik', '081377889900'], ['Lestari Ayu', 'Staf Keuangan (AP)', '085611223344'], ['Hendra Gunawan', 'Direktur Operasional', '081122334455'], ['Maya Puspita', 'Koordinator Logistik', '087788990011']];
        for (const [i, c] of activeCust.slice(0, 5).entries()) {
            const [name, title, phone] = names[i];
            await post('kontak', '/crm/contacts', 'osmond', { partyType: 'customer', partyId: c.id, name, title, phone, email: `${name.split(' ')[0].toLowerCase()}@contoh-pelanggan.co.id`, isPrimary: true });
        }
        for (const [i, s] of activeSup.slice(0, 3).entries()) {
            await post('kontak', '/crm/contacts', 'osmond', { partyType: 'supplier', partyId: s.id, name: ['Agus Haryanto', 'Dewi Kartika', 'Fajar Nugroho'][i], title: 'Account Manager', phone: `08129${String(100000 + i * 7311).padStart(6, '0')}`, isPrimary: true });
        }
    });
    await step('kampanye, prospek, aktivitas, tiket layanan & janji bayar', async () => {
        const k1 = await post('kampanye', '/crm/campaigns', 'osmond', { name: 'Pameran Manufaktur Indonesia 2026', channel: 'Pameran', startDate: '2026-11-25', endDate: '2026-11-28', budget: 85_000_000, status: 'selesai' })
            .catch(() => post('kampanye', '/crm/campaigns', 'osmond', { name: 'Pameran Manufaktur Indonesia 2026', channel: 'Pameran', startDate: '2026-11-25', endDate: '2026-11-28', budget: 85_000_000, status: 'berjalan' }));
        await post('kampanye', '/crm/campaigns', 'osmond', { name: 'Promo Kontrak Perawatan Akhir Tahun', channel: 'Digital', startDate: '2026-12-01', endDate: '2026-12-31', budget: 25_000_000, status: 'berjalan' });
        const leads = [['Yusuf Maulana', 'PT Baja Prima Nusantara', 'Kepala Pembelian', 120_000_000], ['Citra Anggraini', 'CV Sinar Teknik Mandiri', 'Pemilik', 45_000_000], ['Rahmat Hidayat', 'PT Agro Lestari Sejahtera', 'Manajer Pabrik', 260_000_000]];
        for (const [i, [name, companyName, title, estimatedValue]] of leads.entries()) {
            const ld = await post('prospek', '/crm/leads', 'sari', { branch: 'JKT', name, companyName, title, email: `${name.split(' ')[0].toLowerCase()}@${companyName.split(' ')[1].toLowerCase()}.co.id`, phone: `0812${String(55500000 + i * 1234567).slice(0, 8)}`, source: 'Pameran', campaignId: k1.id, estimatedValue }, 'JKT');
            await post('aktivitas', '/crm/activities', 'sari', { kind: 'telepon', subject: `Tindak lanjut pameran — ${companyName}`, notes: 'Meminta katalog dan daftar harga', done: true, leadId: ld.id }, 'JKT');
            if (i === 0)
                await post('aktivitas', '/crm/activities', 'sari', { kind: 'rapat', subject: 'Presentasi solusi di lokasi pelanggan', leadId: ld.id, dueAt: `${plusDays(3)}T10:00:00+07:00` }, 'JKT');
        }
        const invs = await (async () => { const r = await must('faktur', '/sales/invoices?size=50', { as: 'andi' }); return Array.isArray(r) ? r : r.data ?? []; })();
        const inv = invs.find((x) => ['belum-dibayar', 'sebagian', 'jatuh-tempo'].includes(x.status)) ?? invs[0];
        const t1 = await post('tiket', '/crm/tickets', 'sari', { partyType: 'customer', customerId: inv.customerId, invoiceId: inv.id, subject: 'Permintaan salinan faktur pajak', category: 'tagihan', priority: 'rendah' });
        await post('status tiket', `/crm/tickets/${t1.id}/status`, 'sari', { status: 'diproses' });
        await post('status tiket', `/crm/tickets/${t1.id}/status`, 'sari', { status: 'selesai', resolution: 'Salinan faktur pajak dikirim melalui email' });
        await post('status tiket', `/crm/tickets/${t1.id}/status`, 'sari', { status: 'ditutup', satisfaction: 5 });
        const t2 = await post('tiket', '/crm/tickets', 'sari', { partyType: 'customer', customerId: activeCust[1]?.id ?? inv.customerId, subject: 'Panel kendali sering trip saat beban puncak', category: 'produk', priority: 'tinggi' });
        await post('status tiket', `/crm/tickets/${t2.id}/status`, 'sari', { status: 'diproses' });
        await post('tiket', '/crm/tickets', 'sari', { partyType: 'customer', customerId: activeCust[2]?.id ?? inv.customerId, subject: 'Jadwal kunjungan kalibrasi berikutnya', category: 'layanan', priority: 'sedang' })
            .catch(() => post('tiket', '/crm/tickets', 'sari', { partyType: 'customer', customerId: activeCust[2]?.id ?? inv.customerId, subject: 'Jadwal kunjungan kalibrasi berikutnya', priority: 'sedang' }));
        const col = await must('penagihan', '/crm/collections', { as: 'andi' });
        const items = (col.items ?? []).filter((i) => i.overdueDays > 0 && i.open >= 2_000_000 && !i.promise).slice(0, 2);
        for (const [i, it] of items.entries()) {
            await post('log penagihan', '/crm/collections/log', 'andi', { invoiceId: it.invoiceId, kind: 'telepon', notes: 'Pelanggan mengonfirmasi akan membayar' }).catch(() => undefined);
            await post('janji bayar', '/crm/collections/promises', 'andi', { invoiceId: it.invoiceId, promiseDate: plusDays(5 + i * 7), amount: Math.min(it.open, Math.round(it.open / 2 / 1000) * 1000 || it.open), note: i ? 'Bayar setelah tagihan proyek cair' : 'Transfer akhir pekan' });
        }
    });
    await step('proyek kantor pusat', async () => {
        await post('proyek', '/projects', 'osmond', { branch: 'JKT', name: 'Implementasi ERP fase 2 (modul SDM)', pmName: 'Osmond Pratama', budget: 350_000_000, startDate: '2026-09-01', endDate: '2027-02-28', status: 'berjalan',
            tasks: [{ name: 'Analisis kebutuhan', startDate: '2026-09-01', endDate: '2026-09-30', progress: 100, weight: 1 }, { name: 'Konfigurasi & migrasi data', startDate: '2026-10-01', endDate: '2026-12-15', progress: 60, weight: 3 }, { name: 'Pelatihan & go-live', startDate: '2026-12-16', endDate: '2027-02-28', progress: 0, weight: 2 }] });
        await post('proyek', '/projects', 'osmond', { branch: 'JKT', name: 'Renovasi ruang rapat lantai 3', pmName: 'Andi Wijaya', budget: 180_000_000, startDate: '2026-11-15', endDate: '2027-01-31', status: 'perencanaan',
            tasks: [{ name: 'Desain & RAB', startDate: '2026-11-15', endDate: '2026-12-15', progress: 40, weight: 1 }, { name: 'Pelaksanaan renovasi', startDate: '2026-12-16', endDate: '2027-01-31', progress: 0, weight: 3 }] })
            .catch(() => post('proyek', '/projects', 'osmond', { branch: 'JKT', name: 'Renovasi ruang rapat lantai 3', pmName: 'Andi Wijaya', budget: 180_000_000, startDate: '2026-11-15', endDate: '2027-01-31', status: 'berjalan',
            tasks: [{ name: 'Desain & RAB', startDate: '2026-11-15', endDate: '2026-12-15', progress: 40, weight: 1 }, { name: 'Pelaksanaan renovasi', startDate: '2026-12-16', endDate: '2027-01-31', progress: 0, weight: 3 }] }));
    });
    await step('setoran PPN masa Agustus (diposting) & November (draf)', async () => {
        const s8 = await post('setoran PPN', '/cash/tax/settlements', 'sari', { period: '2026-08' });
        await post('posting setoran', `/cash/tax/settlements/${s8.id}/post`, 'andi');
        /* Draf masa berjalan (November: PPN dari kasir & pembelian contoh) */
        const r = await call('/cash/tax/settlements', { as: 'sari', method: 'POST', body: { period: '2026-11' } });
        if (r.status >= 300 && r.body?.error?.code !== 'TAX_NOTHING')
            throw new Error(`setoran PPN 2026-11: ${r.status} ${JSON.stringify(r.body?.error).slice(0, 200)}`);
    });
    await step('proyek cabang Medan', async () => {
        await post('proyek', '/projects', 'osmond', { branch: 'MDN', name: 'Pemasangan konveyor PKS Sumatera Agro', pmName: 'Taufik Hidayat', budget: 420_000_000, startDate: '2026-10-15', endDate: '2027-01-15', status: 'berjalan',
            tasks: [{ name: 'Survei & desain', startDate: '2026-10-15', endDate: '2026-10-31', progress: 100, weight: 1 }, { name: 'Fabrikasi', startDate: '2026-11-01', endDate: '2026-12-15', progress: 55, weight: 3 }, { name: 'Pemasangan & uji coba', startDate: '2026-12-16', endDate: '2027-01-15', progress: 0, weight: 2 }] });
    });
    console.log('Data contoh: dokumen');
    await step('repositori dokumen', async () => {
        const file = (name, text) => ({ name, mime: 'text/plain', base64: Buffer.from(text, 'utf8').toString('base64') });
        const docs = [
            { name: 'SOP Persetujuan Pembelian', docType: 'SOP', folder: 'Kebijakan / SOP', text: 'SOP-PUR-01\n1. PR diajukan pemohon.\n2. Disetujui manajer cabang.\n3. RFQ minimal dua vendor untuk nilai > Rp10 juta.\n' },
            { name: 'Kontrak Sewa Gedung Kantor Pusat', docType: 'Kontrak', folder: 'Legal / Kontrak', expiryDate: '2027-06-30', text: 'Perjanjian sewa gedung kantor pusat, Jakarta.\nMasa sewa: 1 Juli 2024 – 30 Juni 2027.\n' },
            { name: 'Polis Asuransi Aset Tetap 2026', docType: 'Polis', folder: 'Keuangan / Asuransi', expiryDate: '2026-12-31', text: 'Polis all-risk mesin & kendaraan operasional tahun 2026.\n' },
            { name: 'Sertifikat ISO 9001:2015', docType: 'Sertifikat', folder: 'Mutu', expiryDate: '2027-09-14', text: 'Sertifikat sistem manajemen mutu — lingkup: manufaktur komponen logam.\n' },
            { name: 'SPT Masa PPN Oktober 2026', docType: 'Pajak', folder: 'Keuangan / Pajak', text: 'Bukti penerimaan elektronik SPT Masa PPN masa Oktober 2026.\n' },
            { name: MARKER, docType: 'Panduan', folder: 'Panduan', text: 'Data contoh untuk uji aplikasi. Dibuat otomatis oleh seed:demo.\nLogin contoh: admin@, andi@, sari@, osmond@, fitri@, taufik@knm.co.id; kasir@knm.co.id (kasir toko — atur kata sandi lewat menu Pengguna).\n' },
        ];
        for (const d of docs)
            await post('dokumen', '/documents', 'sari', { name: d.name, docType: d.docType, folder: d.folder, expiryDate: d.expiryDate, file: file(`${d.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`, d.text) });
    });
    console.log(`\nData contoh: ${done.length} langkah berhasil, ${failures.length} gagal.`);
    if (failures.length) {
        for (const f of failures)
            console.log('  - ' + f);
        process.exitCode = 1;
    }
    await app.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
//# sourceMappingURL=demo.js.map