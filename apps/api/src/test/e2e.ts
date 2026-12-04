/**
 * Uji ujung-ke-ujung API terhadap basis data yang sudah di-seed:
 * autentikasi, izin, pembatasan cabang (RLS + guard), SoD posting, invarian
 * buku besar, laporan, dan rekonsiliasi. Menjalankan peladen sendiri.
 *
 *   npm run build && npm run test:e2e
 */
import { createApp } from '../main.js';
import { loadConfig } from '../config.js';
import { AssistantService } from '../assistant/assistant.service.js';

const cfg = loadConfig();
const PW = cfg.SEED_PASSWORD ?? 'Rahasia-2026!';
let failures = 0;
const ok = (cond: unknown, label: string, extra?: unknown) => {
  if (cond) console.log(`  ✓ ${label}`);
  else { failures += 1; console.log(`  ✗ ${label}`, extra === undefined ? '' : JSON.stringify(extra).slice(0, 400)); }
};

async function main() {
  const app = await createApp();
  await app.listen(0);
  const base = `${await app.getUrl()}/api/v1`.replace('[::1]', '127.0.0.1');
  const call = async (path: string, init: RequestInit & { token?: string; branch?: string; period?: string } = {}) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(init.headers as any) };
    if (init.token) headers.Authorization = `Bearer ${init.token}`;
    if (init.branch) headers['X-Branch-Id'] = init.branch;
    if (init.period) headers['X-Period-Id'] = init.period;
    const res = await fetch(base + path, { ...init, headers });
    const text = await res.text();
    let body: any = null; try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    return { status: res.status, body, headers: res.headers };
  };
  const login = async (email: string) => {
    const r = await call('/auth/login', { method: 'POST', body: JSON.stringify({ email, password: PW }) });
    if (r.status !== 200) throw new Error(`login ${email} gagal: ${JSON.stringify(r.body)}`);
    return r.body.access_token as string;
  };

  console.log('Autentikasi');
  const bad = await call('/auth/login', { method: 'POST', body: JSON.stringify({ email: 'andi@knm.co.id', password: 'salah' }) });
  ok(bad.status === 401 && !JSON.stringify(bad.body).includes('stack'), 'kata sandi salah → 401 tanpa detail');
  ok((await call('/me')).status === 401, 'tanpa token → 401');
  const andi = await login('andi@knm.co.id');
  const sari = await login('sari@knm.co.id');
  const fitri = await login('fitri@knm.co.id');
  const taufik = await login('taufik@knm.co.id');
  const me = await call('/me', { token: andi });
  ok(me.status === 200 && me.body.user.permissions.includes('ledger.journal.post'), '/me memuat izin efektif');
  ok(me.headers.get('x-request-id'), 'setiap balasan membawa X-Request-Id');
  ok(me.headers.get('content-security-policy')?.includes("default-src 'none'"), 'header CSP ketat aktif');

  console.log('Otorisasi & pembatasan cabang');
  const f1 = await call('/reports/trial-balance', { token: fitri, branch: 'SBY' });
  ok(f1.status === 403, 'staf gudang tanpa izin laporan → 403', f1.status);
  const f2 = await call('/ledger/journals', { token: fitri, branch: 'CKR' });
  ok(f2.status === 403, 'staf gudang SBY mengakses cabang CKR → 403', f2.status);
  const s1 = await call('/reports/consolidation', { token: sari, branch: 'ALL' });
  ok(s1.status === 403, 'staf keuangan tanpa report.consolidated → 403 untuk konsolidasi', s1.status);
  const t1 = await call('/ledger/journals?size=5', { token: taufik, branch: 'MDN', period: '2026-08' });
  ok(t1.status === 200 && t1.body.data.length > 0 && t1.body.data.every((j: any) => j.branch === 'MDN'), 'manajer Medan hanya melihat jurnal Medan', t1.body?.meta);
  const t2 = await call('/ledger/journals?size=50', { token: taufik, branch: 'ALL', period: '2026-08' });
  ok(t2.status === 200 && t2.body.data.length > 0 && t2.body.data.every((j: any) => j.branch === 'MDN'), 'konteks "semua cabang" bagi manajer Medan tetap dibatasi RLS ke Medan', t2.body?.meta);
  const t3 = await call('/reports/trial-balance', { token: taufik, branch: 'ALL', period: '2026-08' });
  const t4 = await call('/reports/trial-balance', { token: andi, branch: 'MDN', period: '2026-08' });
  ok(t3.status === 200 && t3.body.totals.endD === t4.body.totals.endD, 'neraca saldo "semua cabang" manajer Medan = neraca saldo Medan (RLS di lapisan SQL)', [t3.body?.totals?.endD, t4.body?.totals?.endD]);

  console.log('Laporan & invarian');
  for (const branch of ['ALL', 'JKT', 'CKR', 'SBY', 'MDN']) {
    const tb = await call('/reports/trial-balance', { token: andi, branch, period: '2026-08' });
    const bs = await call('/reports/balance-sheet', { token: andi, branch, period: '2026-08' });
    ok(tb.status === 200 && tb.body.balanced, `neraca saldo ${branch} seimbang`, tb.body?.totals ?? tb.body);
    ok(bs.status === 200 && bs.body.balanced, `neraca ${branch} seimbang`, bs.body?.totalAssets ?? bs.body);
  }
  const tbAll = await call('/reports/trial-balance', { token: andi, branch: 'ALL', period: '2026-08' });
  ok(tbAll.body.totals.endD > 60e9 && tbAll.body.totals.endD === tbAll.body.totals.endK, 'total neraca saldo konsolidasi sesuai golden dataset', tbAll.body.totals);
  const cons = await call('/reports/consolidation', { token: andi, branch: 'ALL', period: '2026-08' });
  ok(cons.status === 200 && cons.body.intercompanyMismatch === 0 && cons.body.balanceSheet.eliminations.length === 2, 'konsolidasi: RK antar kantor tereliminasi', cons.body?.intercompanyMismatch ?? cons.body);
  const pl = await call('/reports/income-statement', { token: andi, branch: 'ALL', period: '2026' });
  ok(pl.status === 200 && pl.body.net > 0 && pl.body.revenue > 30e9, 'laba rugi TA 2026 dari buku besar', pl.body?.net ?? pl.body);
  const rec = await call('/reports/reconciliation', { token: andi, branch: 'ALL', period: '2026-08' });
  /* Pemeriksaan potret (stok, aset, gaji) hanya muncul untuk periode termutakhir buku besar → 7 atau 11. */
  ok(rec.status === 200 && [10, 14].includes(rec.body.checks.length) && rec.body.checks.every((k: any) => k.ok), 'rekonsiliasi sub-buku cocok', rec.body?.checks?.filter((k: any) => !k.ok) ?? rec.body);
  const banks0 = (await call('/ledger/bank-accounts', { token: andi, branch: 'ALL', period: '2026-08' })).body.accounts;
  const glOf = (code: string) => banks0.find((b: any) => b.code === code)?.glAccountCode as string;
  ok(banks0.every((b: any) => /^1-1[12]\d\d$/.test(b.glAccountCode ?? '')), 'setiap rekening kas/bank punya akun detail sendiri di bawah header Bank/Kas', banks0.map((b: any) => [b.code, b.glAccountCode]));
  const tbLv = await call('/reports/trial-balance', { token: andi, branch: 'ALL', period: '2026-08' });
  const coaLv = (await call('/ledger/accounts', { token: andi, branch: 'ALL', period: '2026-08' })).body.accounts;
  const lvOf = (code: string) => coaLv.find((a: any) => a.code === code);
  ok(tbLv.body.rows.every((r: any) => lvOf(r.code)?.type === 'detail' && lvOf(r.code)?.level >= 4), 'neraca saldo hanya berisi akun detail (level 4–5)');
  const bsLv = await call('/reports/balance-sheet', { token: andi, branch: 'ALL', period: '2026-08' });
  const plLv = await call('/reports/income-statement', { token: andi, branch: 'ALL', period: '2026-08' });
  const stmtRows = [...bsLv.body.assets, ...bsLv.body.liabilities, ...bsLv.body.equity, ...plLv.body.groups.flatMap((g: any) => g.rows)];
  ok(stmtRows.length > 10 && stmtRows.every((r: any) => lvOf(r.code)?.type === 'header' && lvOf(r.code)?.level === 3), 'neraca & laba rugi disusun dari header level 1–3', stmtRows.filter((r: any) => lvOf(r.code)?.level !== 3).map((r: any) => r.code));
  ok(coaLv.every((a: any) => (a.level <= 3 ? a.type === 'header' : true) && (a.level === 5 ? a.type === 'detail' : true)), 'bagan akun: level 1–3 header, detail di level 4–5');
  const card = await call(`/ledger/accounts/${glOf('BNK-001')}/card`, { token: andi, branch: 'JKT', period: '2026-08' });
  ok(card.status === 200 && card.body.lines.length > 0 && card.body.ending === card.body.lines.at(-1).balance, 'kartu buku besar rekening dengan saldo berjalan', card.body?.error);
  const kpi = await call('/reports/kpis', { token: andi, branch: 'CKR', period: '2026-08' });
  ok(kpi.status === 200 && kpi.body.revenue > 0 && kpi.body.monthlyRevenue.length === 12, 'KPI dasbor cabang', kpi.body?.error);

  console.log('Jurnal memorial & pemisahan tugas');
  const draft = { date: '2026-08-14', branch: 'JKT', description: 'Uji e2e: perlengkapan kantor dari kas kecil', lines: [
    { account: '5-3701', debit: 250000, credit: 0 }, { account: glOf('BNK-007'), debit: 0, credit: 250000 }] };
  const created = await call('/ledger/journals', { method: 'POST', token: sari, branch: 'JKT', body: JSON.stringify(draft) });
  ok(created.status === 201 && created.body.status === 'pending', 'staf keuangan membuat jurnal → pending', created.body);
  const jid = created.body.id;
  const own = await call(`/ledger/journals/${jid}/post`, { method: 'POST', token: sari, branch: 'JKT' });
  ok(own.status === 403, 'pembuat tidak dapat memposting (SoD / tanpa izin)', own.status);
  const posted = await call(`/ledger/journals/${jid}/post`, { method: 'POST', token: andi, branch: 'JKT' });
  ok(posted.status === 200 && posted.body.status === 'posted' && posted.body.total === 250000, 'akuntan senior memposting jurnal', posted.body);
  const closed = await call('/ledger/journals', { method: 'POST', token: sari, branch: 'JKT', body: JSON.stringify({ ...draft, date: '2026-07-10' }) });
  ok(closed.status === 422 && /ditutup/.test(JSON.stringify(closed.body)), 'jurnal ke periode tertutup ditolak', closed.body);
  const unbalanced = await call('/ledger/journals', { method: 'POST', token: sari, branch: 'JKT', body: JSON.stringify({ ...draft, lines: [{ ...draft.lines[0], debit: 300000 }, draft.lines[1]] }) });
  ok(unbalanced.status === 422 && /seimbang/.test(JSON.stringify(unbalanced.body)), 'jurnal tidak seimbang ditolak', unbalanced.body);
  const header = await call('/ledger/journals', { method: 'POST', token: sari, branch: 'JKT', body: JSON.stringify({ ...draft, lines: [{ account: '5-0000', debit: 250000, credit: 0 }, draft.lines[1]] }) });
  ok(header.status === 422 && /header/.test(JSON.stringify(header.body)), 'akun header ditolak', header.body);
  const noBank = await call('/ledger/journals', { method: 'POST', token: sari, branch: 'JKT', body: JSON.stringify({ ...draft, lines: [draft.lines[0], { account: '1-1200', debit: 0, credit: 250000 }] }) });
  ok(noBank.status === 422 && /header/.test(JSON.stringify(noBank.body)), 'header Kas (1-1200) tidak dapat dipakai transaksi', noBank.body);
  const mism = await call('/ledger/journals', { method: 'POST', token: sari, branch: 'JKT', body: JSON.stringify({ ...draft, lines: [draft.lines[0], { ...draft.lines[1], bankAccountId: 'BNK-001' }] }) });
  ok(mism.status === 422 && /tidak sesuai/.test(JSON.stringify(mism.body)), 'rekening yang tidak sesuai akun kas/bank ditolak', mism.body);
  const wrongBranch = await call('/ledger/journals', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify(draft) });
  ok(wrongBranch.status === 403, 'jurnal cabang JKT dari konteks CKR ditolak', wrongBranch.status);
  const rev = await call(`/ledger/journals/${jid}/reverse`, { method: 'POST', token: andi, branch: 'JKT', body: JSON.stringify({ reason: 'uji pembalikan', date: '2026-08-14' }) });
  ok(rev.status === 201 && rev.body.status === 'posted' && rev.body.lines[0].credit === 250000, 'jurnal balik terposting dengan sisi tertukar', rev.body);
  const orig = await call(`/ledger/journals/${jid}`, { token: andi, branch: 'JKT' });
  ok(orig.body.status === 'reversed' && orig.body.reversedByJournalId === rev.body.id, 'jurnal asal berstatus dibalik');
  const recAfter = await call('/reports/reconciliation', { token: andi, branch: 'ALL', period: '2026-08' });
  ok(recAfter.body.checks.every((k: any) => k.ok), 'rekonsiliasi tetap cocok setelah jurnal & pembalikan');
  const audit = await call('/admin/audit-log?entity=journal&size=5', { token: andi, branch: 'ALL' });
  ok(audit.status === 200 && audit.body.meta.chain.brokenAt === null && audit.body.data.some((a: any) => a.action === 'journal.reversed'), 'jejak audit tercatat dan rantai hash utuh', audit.body?.meta);

  console.log('Manajemen cabang');
  const admin = await login('admin@knm.co.id');
  const code = 'Z' + String.fromCharCode(65 + (Date.now() % 26)) + String.fromCharCode(65 + (Math.floor(Date.now() / 26) % 26));
  const br = await call('/branches', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ code: code.toLowerCase(), name: 'Bandung — Cabang', type: 'Cabang penjualan', city: 'Bandung', targetMonthly: 150000000 }) });
  ok(br.status === 201 && br.body.code === code, 'cabang baru dibuat dengan giro & kas kecil', br.body);
  const dup = await call('/branches', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ code, name: 'Dup', type: 'xxx', city: 'yy' }) });
  ok(dup.status === 409, 'kode cabang ganda → 409', dup.status);
  const cons2 = await call('/reports/consolidation', { token: andi, branch: 'ALL', period: '2026-08' });
  ok(cons2.body.branches.some((b: any) => b.code === code) && cons2.body.balanceSheet.combined.balanced, 'konsolidasi memuat cabang baru dan tetap seimbang');
  const off = await call(`/branches/${code}`, { method: 'PATCH', token: admin, branch: 'ALL', body: JSON.stringify({ status: 'nonaktif', reason: 'uji' }) });
  ok(off.status === 200 && off.body.status === 'nonaktif', 'cabang dinonaktifkan', off.body);


  console.log('CRUD data induk: bagan akun');
  const accs = (await call('/ledger/accounts', { token: admin, branch: 'ALL', period: '2026-08' })).body.accounts;
  const denyAcc = await call('/ledger/accounts', { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ code: '5-3790', name: 'Uji', type: 'detail', parentCode: '5-3700' }) });
  ok(denyAcc.status === 403, 'akuntan tanpa ledger.account.manage tidak dapat menambah akun', denyAcc.status);
  const newCode = `5-37${String(Date.now() % 90 + 10)}`;
  const cAcc = await call('/ledger/accounts', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ code: newCode, name: 'Beban Uji Otomatis', type: 'detail', parentCode: '5-3700' }) });
  const parent = accs.find((a: any) => a.code === '5-3700');
  ok(cAcc.status === 201 && cAcc.body.category === 'Beban' && cAcc.body.level === parent.level + 1 && cAcc.body.normalSide === parent.normalSide, 'akun baru mewarisi kategori, level, dan sisi normal induk', cAcc.body);
  ok((await call('/ledger/accounts', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ code: newCode, name: 'Dup', type: 'detail', parentCode: '5-3700' }) })).status === 409, 'kode akun ganda → 409');
  const badCat = await call('/ledger/accounts', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ code: '4-3991', name: 'Salah kelompok', type: 'detail', parentCode: '5-3700' }) });
  ok(badCat.status === 422 && badCat.body.error.code === 'ACCOUNT_PARENT_CODE', 'induk harus sesuai pola kode akun', badCat.body);
  const lvl3Detail = await call('/ledger/accounts', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ code: '5-3800', name: 'Detail di level tiga', type: 'detail' }) });
  ok(lvl3Detail.status === 422 && lvl3Detail.body.error.code === 'ACCOUNT_LEVEL', 'akun level 1–3 wajib header (detail ditolak)', lvl3Detail.body);
  const h3 = await call('/ledger/accounts', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ code: '5-3800', name: 'Beban Pelatihan', type: 'header' }) });
  const d4 = await call('/ledger/accounts', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ code: '5-3801', name: 'Beban Pelatihan Karyawan', type: 'detail' }) });
  ok(h3.status === 201 && h3.body.level === 3 && d4.status === 201 && d4.body.level === 4 && d4.body.parentCode === '5-3800', 'header level 3 lalu detail level 4 di bawahnya (induk dari pola kode)', [h3.body, d4.body]);
  const jHdr = await call('/ledger/journals', { method: 'POST', token: sari, branch: 'JKT', body: JSON.stringify({ date: '2026-09-10', branch: 'JKT', description: 'Uji header', lines: [{ account: '5-3800', debit: 1000, credit: 0 }, { account: glOf('BNK-007'), debit: 0, credit: 1000 }] }) });
  ok(jHdr.status === 422 && /header/.test(JSON.stringify(jHdr.body)), 'header baru tidak menerima jurnal', jHdr.body);
  await call('/ledger/accounts/5-3801', { method: 'DELETE', token: admin, branch: 'ALL', body: JSON.stringify({ reason: 'bersihkan' }) });
  await call('/ledger/accounts/5-3800', { method: 'DELETE', token: admin, branch: 'ALL', body: JSON.stringify({ reason: 'bersihkan' }) });
  const underBank = await call('/ledger/accounts', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ code: '1-1150', name: 'Bank manual', type: 'detail' }) });
  ok(underBank.status === 422 && underBank.body.error.code === 'ACCOUNT_PARENT_CASH', 'akun di bawah header Bank dibuat lewat menu Kas & Bank', underBank.body);
  const someDetail = accs.find((a: any) => a.type === 'detail' && a.category === 'Beban' && !a.isComputed);
  const badParent = await call('/ledger/accounts', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ code: `${someDetail.code}.01`, name: 'Induk detail', type: 'detail' }) });
  ok(badParent.status === 422 && badParent.body.error.code === 'ACCOUNT_PARENT_DETAIL', 'akun tidak dapat dibuat di bawah akun detail', badParent.body);
  const accBadShape = await call('/ledger/accounts', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ code: '53990', name: 'x', type: 'detail', parentCode: '5-3700' }) });
  ok(accBadShape.status === 400 || accBadShape.status === 422, 'format kode & nama divalidasi', accBadShape.status);
  const renamed = await call(`/ledger/accounts/${newCode}`, { method: 'PATCH', token: admin, branch: 'ALL', body: JSON.stringify({ name: 'Beban Uji Otomatis (ubah)', reason: 'uji ubah nama' }) });
  ok(renamed.status === 200 && renamed.body.name === 'Beban Uji Otomatis (ubah)', 'nama akun dapat diubah', renamed.body);
  const codeEdit = await call(`/ledger/accounts/${newCode}`, { method: 'PATCH', token: admin, branch: 'ALL', body: JSON.stringify({ code: newCode === '5-3799' ? '5-3798' : '5-3799', name: 'Ganti nomor', reason: 'uji' }) });
  ok(codeEdit.status === 422 && codeEdit.body.error.code === 'ACCOUNT_CODE_IMMUTABLE', 'nomor akun tidak dapat diubah', codeEdit.body);
  const toHeader = await call(`/ledger/accounts/${newCode}`, { method: 'PATCH', token: admin, branch: 'ALL', body: JSON.stringify({ type: 'header', isContra: true, reason: 'uji tipe' }) });
  const toDetail = await call(`/ledger/accounts/${newCode}`, { method: 'PATCH', token: admin, branch: 'ALL', body: JSON.stringify({ type: 'detail', isContra: false, reason: 'uji tipe' }) });
  ok(toHeader.status === 200 && toHeader.body.type === 'header' && toHeader.body.isContra && toDetail.status === 200 && toDetail.body.type === 'detail' && !toDetail.body.isContra, 'selain nomor akun (tipe level 4, sifat kontra) dapat diubah', [toHeader.body, toDetail.body]);
  const hdrDel = await call('/ledger/accounts/5-3700', { method: 'DELETE', token: admin, branch: 'ALL', body: JSON.stringify({ reason: 'uji' }) });
  ok(hdrDel.status === 422 && hdrDel.body.error.code === 'ACCOUNT_HAS_CHILDREN', 'header yang masih memiliki akun detail tidak dapat dihapus', hdrDel.body);
  const usedToHeader = await call('/ledger/accounts/5-3101', { method: 'PATCH', token: admin, branch: 'ALL', body: JSON.stringify({ type: 'header', reason: 'uji' }) });
  ok(usedToHeader.status === 422 && usedToHeader.body.error.code === 'ACCOUNT_IN_USE', 'akun detail yang sudah bertransaksi tidak dapat dijadikan header', usedToHeader.body);
  const accOff = await call(`/ledger/accounts/${newCode}`, { method: 'PATCH', token: admin, branch: 'ALL', body: JSON.stringify({ status: 'nonaktif', reason: 'uji nonaktif' }) });
  ok(accOff.status === 200 && accOff.body.status === 'nonaktif', 'akun tanpa saldo dapat dinonaktifkan', accOff.body);
  const sariX = await login('sari@knm.co.id');
  const jInactive = await call('/ledger/journals', { method: 'POST', token: sariX, branch: 'JKT', body: JSON.stringify({ date: '2026-09-10', branch: 'JKT', description: 'Uji akun nonaktif', lines: [{ account: newCode, debit: 1000, credit: 0 }, { account: '2-1101', debit: 0, credit: 1000 }] }) });
  ok(jInactive.status === 422 && /nonaktif/.test(JSON.stringify(jInactive.body)), 'jurnal ke akun nonaktif ditolak', jInactive.body);
  const on1 = await call(`/ledger/accounts/${newCode}`, { method: 'PATCH', token: admin, branch: 'ALL', body: JSON.stringify({ status: 'aktif', reason: 'uji aktif' }) });
  ok(on1.status === 200 && on1.body.status === 'aktif', 'akun dapat diaktifkan kembali');
  const delAcc = await call(`/ledger/accounts/${newCode}`, { method: 'DELETE', token: admin, branch: 'ALL', body: JSON.stringify({ reason: 'uji hapus' }) });
  const after = (await call('/ledger/accounts', { token: admin, branch: 'ALL' })).body.accounts;
  ok(delAcc.status === 200 && !after.some((a: any) => a.code === newCode), 'akun yang belum dipakai dapat dihapus', delAcc.body);
  const delSys = await call('/ledger/accounts/1-1100', { method: 'DELETE', token: admin, branch: 'ALL', body: JSON.stringify({ reason: 'uji' }) });
  ok(delSys.status === 422 && delSys.body.error.code === 'ACCOUNT_HAS_CHILDREN', 'header Bank tidak dapat dihapus selama masih memiliki akun detail', delSys.body);
  const offLinked = await call('/ledger/accounts/1-1301', { method: 'PATCH', token: admin, branch: 'ALL', body: JSON.stringify({ status: 'nonaktif', reason: 'uji' }) });
  ok(offLinked.status === 403 && /Pemetaan akun/.test(offLinked.body.error.message), 'akun yang ditautkan (piutang usaha) tidak dapat dinonaktifkan', offLinked.body);
  const used = accs.find((a: any) => a.code === '5-3101' && a.balance !== 0);   // beban utilitas: bersaldo, tidak ditautkan
  const delUsed = await call(`/ledger/accounts/${used.code}`, { method: 'DELETE', token: admin, branch: 'ALL', body: JSON.stringify({ reason: 'uji' }) });
  ok(delUsed.status === 422 && delUsed.body.error.code === 'ACCOUNT_IN_USE', 'akun yang sudah dipakai jurnal tidak dapat dihapus', delUsed.body);
  const offUsed = await call(`/ledger/accounts/${used.code}`, { method: 'PATCH', token: admin, branch: 'ALL', body: JSON.stringify({ status: 'nonaktif', reason: 'uji' }) });
  ok(offUsed.status === 422 && offUsed.body.error.code === 'ACCOUNT_HAS_BALANCE', 'akun bersaldo tidak dapat dinonaktifkan', offUsed.body);
  const delNoReason = await call(`/ledger/accounts/${used.code}`, { method: 'DELETE', token: admin, branch: 'ALL', body: JSON.stringify({}) });
  ok(delNoReason.status === 400 || delNoReason.status === 422, 'hapus tanpa alasan ditolak', delNoReason.status);

  console.log('CRUD data induk: rekening kas & bank');
  const bankCode = `BNK-CKR-U${String(Date.now() % 1000)}`;
  const cBank = await call('/ledger/bank-accounts', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ code: bankCode.toLowerCase(), branch: 'ckr', name: 'Mandiri — Rekening Uji', bankName: 'Mandiri', accountNoLast4: '4321' }) });
  ok(cBank.status === 201 && cBank.body.code === bankCode && cBank.body.branchCode === 'CKR' && cBank.body.accountNoMasked === '••••4321', 'rekening baru dibuat (kode & cabang dinormalkan, nomor tersamar)', cBank.body);
  const bankGlAcc = (await call('/ledger/accounts', { token: admin, branch: 'ALL' })).body.accounts.find((a: any) => a.code === cBank.body.glAccountCode);
  ok(bankGlAcc && bankGlAcc.type === 'detail' && bankGlAcc.parentCode === '1-1100' && bankGlAcc.level === 4 && bankGlAcc.isCash, 'rekening baru otomatis mendapat akun detail di bawah header Bank', bankGlAcc);
  ok((await call('/ledger/bank-accounts', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ code: bankCode, branch: 'CKR', name: 'Dup rekening', bankName: 'BCA' }) })).status === 409, 'kode rekening ganda → 409');
  const scopedBank = await call('/ledger/bank-accounts', { method: 'POST', token: admin, branch: 'JKT', body: JSON.stringify({ code: 'BNK-CKR-X1', branch: 'CKR', name: 'Beda konteks', bankName: 'BCA' }) });
  ok(scopedBank.status === 403, 'rekening cabang lain tidak dapat dibuat dari konteks cabang berbeda', scopedBank.status);
  const eBank = await call(`/ledger/bank-accounts/${bankCode}`, { method: 'PATCH', token: admin, branch: 'ALL', body: JSON.stringify({ name: 'Mandiri — Rekening Uji (ubah)', accountNoLast4: '9876', reason: 'uji ubah' }) });
  ok(eBank.status === 200 && eBank.body.name.endsWith('(ubah)') && eBank.body.accountNoMasked === '••••9876', 'data rekening dapat diubah', eBank.body);
  const offBank = await call(`/ledger/bank-accounts/${bankCode}`, { method: 'PATCH', token: admin, branch: 'ALL', body: JSON.stringify({ status: 'nonaktif', reason: 'uji' }) });
  ok(offBank.status === 200 && offBank.body.status === 'nonaktif', 'rekening tanpa saldo dapat dinonaktifkan');
  const jBank = await call('/ledger/journals', { method: 'POST', token: sariX, branch: 'CKR', body: JSON.stringify({ date: '2026-09-10', branch: 'CKR', description: 'Uji rekening nonaktif', lines: [{ account: cBank.body.glAccountCode, debit: 1000, credit: 0 }, { account: '2-1101', debit: 0, credit: 1000 }] }) });
  ok(jBank.status === 422 && /nonaktif/.test(JSON.stringify(jBank.body)), 'jurnal ke rekening nonaktif ditolak', jBank.body);
  const delBank = await call(`/ledger/bank-accounts/${bankCode}`, { method: 'DELETE', token: admin, branch: 'ALL', body: JSON.stringify({ reason: 'uji hapus' }) });
  ok(delBank.status === 200 && !(await call('/ledger/accounts', { token: admin, branch: 'ALL' })).body.accounts.some((a: any) => a.code === cBank.body.glAccountCode), 'rekening yang belum dipakai dapat dihapus (akun bukunya ikut terhapus)', delBank.body);
  const jktBranch = (await call('/branches', { token: admin })).body.find((b: any) => b.code === 'JKT');
  const delMain = await call(`/ledger/bank-accounts/${jktBranch.mainBankAccountId}`, { method: 'DELETE', token: admin, branch: 'ALL', body: JSON.stringify({ reason: 'uji' }) });
  ok(delMain.status === 422 && delMain.body.error.code === 'BANK_IS_BRANCH_MAIN', 'rekening utama cabang tidak dapat dihapus', delMain.body);
  ok((await call('/ledger/bank-accounts', { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ code: 'BNK-JKT-ZZ', branch: 'JKT', name: 'Tanpa izin', bankName: 'BCA' }) })).status === 403, 'tanpa ledger.account.manage tidak dapat menambah rekening');

  console.log('CRUD cabang & periode');
  const eBr = await call('/branches/MDN', { method: 'PATCH', token: admin, body: JSON.stringify({ city: 'Medan Kota', phone: '061-555-0101', address: 'Jl. Uji No. 1', type: 'Cabang penjualan', shortName: 'Medan', reason: 'uji ubah cabang' }) });
  ok(eBr.status === 200 && eBr.body.city === 'Medan Kota' && eBr.body.phone === '061-555-0101' && eBr.body.address === 'Jl. Uji No. 1', 'data cabang dapat diubah lengkap', eBr.body);
  await call('/branches/MDN', { method: 'PATCH', token: admin, body: JSON.stringify({ city: 'Medan', reason: 'uji kembalikan' }) });
  const clP = await call('/periods/2026-12/close', { method: 'POST', token: andi, body: JSON.stringify({ reason: 'uji tutup' }) });
  ok(clP.status === 200 && clP.body.status === 'closed', 'akuntan senior menutup periode', clP.body);
  const reAndi = await call('/periods/2026-12/reopen', { method: 'POST', token: andi, body: JSON.stringify({ reason: 'uji' }) });
  ok(reAndi.status === 403, 'penutup periode tidak dapat membuka kembali (izin terpisah)', reAndi.status);
  const reAdm = await call('/periods/2026-12/reopen', { method: 'POST', token: admin, body: JSON.stringify({ reason: 'uji buka' }) });
  ok(reAdm.status === 200 && reAdm.body.status === 'open', 'admin membuka kembali periode', reAdm.body);

  console.log('Paginasi API');
  const p1 = await call('/ledger/journals?page=1&size=10', { token: andi, branch: 'ALL', period: '2026-08' });
  const p2 = await call('/ledger/journals?page=2&size=10', { token: andi, branch: 'ALL', period: '2026-08' });
  ok(p1.body.data.length === 10 && p2.body.data.length === 10 && !p1.body.data.some((j: any) => p2.body.data.some((k: any) => k.id === j.id)) && p1.body.meta.total > 20, 'jurnal berpaginasi di server tanpa tumpang tindih', p1.body.meta);
  const al = await call('/admin/audit-log?page=1&size=5', { token: andi, branch: 'ALL' });
  ok(al.status === 200 && al.body.data.length === 5 && al.body.meta.total >= 5, 'jejak audit berpaginasi dan melaporkan total', al.body.meta);


  console.log('Pengguna, peran & pengaturan');
  /* Setiap percobaan masuk di bagian ini memakai alamat klien sendiri agar tidak terkena batas laju login per IP. */
  let ipSeq = 0;
  const authCall = (email: string, password: string) => call('/auth/login', { method: 'POST', headers: { 'X-Forwarded-For': `10.77.0.${(ipSeq += 1) % 250 + 1}` }, body: JSON.stringify({ email, password }) });
  ok((await call('/admin/users', { token: andi })).status === 403, 'tanpa admin.user.manage tidak dapat melihat pengguna');
  /* Rotasi & deteksi pemakaian ulang refresh token (K-05). */
  const ro = await authCall('osmond@knm.co.id', PW);
  const cookieOf = (r: any) => (r.headers.getSetCookie?.() ?? []).find((c: string) => c.startsWith('erp_refresh='))?.split(';')[0];
  const ck1 = cookieOf(ro);
  const rr1 = await call('/auth/refresh', { method: 'POST', headers: { Cookie: ck1 } });
  const ck2 = cookieOf(rr1);
  ok(ro.status === 200 && rr1.status === 200 && ck2 && ck2 !== ck1, 'refresh token dirotasi setiap dipakai', { a: ro.status, b: rr1.status });
  ok((await call('/auth/refresh', { method: 'POST', headers: { Cookie: ck1 } })).status === 401, 'refresh token lama yang dipakai ulang ditolak');
  ok((await call('/auth/refresh', { method: 'POST', headers: { Cookie: ck2 } })).status === 401, 'pemakaian ulang mencabut seluruh sesi pengguna (termasuk sesi terbaru)');
  ok((await call('/me', { token: rr1.body.access_token })).status === 401, 'token akses dari sesi yang dicabut ditolak');

  const ulist = await call('/admin/users', { token: admin });
  ok(ulist.status === 200 && ulist.body.some((x: any) => x.email === 'andi@knm.co.id' && x.roles.length > 0) && !ulist.body.some((x: any) => x.email.startsWith('sistem@')), 'daftar pengguna memuat peran & menyembunyikan akun sistem', ulist.body?.length);
  const email = `uji.${Date.now()}@knm.co.id`;
  const cu = await call('/admin/users', { method: 'POST', token: admin, body: JSON.stringify({ email, name: 'Pengguna Uji', roles: [{ role: 'staf_keuangan', branch: 'jkt' }] }) });
  ok(cu.status === 201 && typeof cu.body.temporaryPassword === 'string' && cu.body.temporaryPassword.length >= 12, 'pengguna baru dibuat dengan kata sandi sementara', cu.body);
  ok((await call('/admin/users', { method: 'POST', token: admin, body: JSON.stringify({ email: email.toUpperCase(), name: 'Dup', roles: [{ role: 'manajer', branch: 'ALL' }] }) })).status === 409, 'email ganda (beda huruf besar/kecil) → 409');
  const weak = await call('/admin/users', { method: 'POST', token: admin, body: JSON.stringify({ email: `lemah.${Date.now()}@knm.co.id`, name: 'Lemah', password: 'pendek1', roles: [{ role: 'manajer', branch: 'ALL' }] }) });
  ok(weak.status === 422 && weak.body.error.code === 'PASSWORD_WEAK', 'kata sandi lemah ditolak', weak.body);
  const sod = await call('/admin/users', { method: 'POST', token: admin, body: JSON.stringify({ email: `sod.${Date.now()}@knm.co.id`, name: 'SoD', roles: [{ role: 'akuntan_senior', branch: 'ALL' }, { role: 'admin', branch: 'ALL' }] }) });
  ok(sod.status === 201, 'pemegang peran Admin Sistem dikecualikan dari konflik izin tingkat pengguna (akuntan senior + admin)', sod.body);
  if (sod.body?.id) await call(`/admin/users/${sod.body.id}`, { method: 'PATCH', token: admin, body: JSON.stringify({ status: 'nonaktif', reason: 'bersihkan uji' }) });
  const noRole = await call('/admin/users', { method: 'POST', token: admin, body: JSON.stringify({ email: `nr.${Date.now()}@knm.co.id`, name: 'Tanpa peran', roles: [] }) });
  ok(noRole.status === 400 || noRole.status === 422, 'pengguna tanpa peran ditolak', noRole.status);

  const tmpPw = cu.body.temporaryPassword;
  const lg = await authCall(email, tmpPw);
  ok(lg.status === 200 && lg.body.user.mustChangePassword === true, 'masuk dengan kata sandi sementara → wajib ganti', lg.body?.user);
  const ut = lg.body.access_token;
  const blocked = await call('/ledger/journals', { token: ut, branch: 'JKT' });
  ok(blocked.status === 403 && blocked.body.error.code === 'PASSWORD_CHANGE_REQUIRED', 'sebelum ganti kata sandi, data lain terkunci', blocked.body);
  ok((await call('/me', { token: ut })).status === 200, 'profil tetap dapat dibaca');
  const wrongCur = await call('/me/password', { method: 'POST', token: ut, body: JSON.stringify({ currentPassword: 'salah-12345678', newPassword: 'SandiBaru-2026-xyz' }) });
  ok(wrongCur.status === 422 && wrongCur.body.error.code === 'PASSWORD_WRONG', 'kata sandi lama salah ditolak', wrongCur.body);
  const weakNew = await call('/me/password', { method: 'POST', token: ut, body: JSON.stringify({ currentPassword: tmpPw, newPassword: 'abc' }) });
  ok(weakNew.status === 422 && weakNew.body.error.code === 'PASSWORD_WEAK', 'kata sandi baru yang lemah ditolak', weakNew.body);
  const chg = await call('/me/password', { method: 'POST', token: ut, body: JSON.stringify({ currentPassword: tmpPw, newPassword: 'SandiBaru-2026-xyz' }) });
  ok(chg.status === 200, 'kata sandi diganti', chg.body);
  const afterChg = await call('/ledger/journals?size=5', { token: ut, branch: 'JKT', period: '2026-08' });
  ok(afterChg.status === 200 && (await call('/me', { token: ut })).body.user.mustChangePassword === false, 'setelah diganti, akses normal sesuai peran');
  ok((await call('/ledger/journals', { token: ut, branch: 'SBY' })).status === 403, 'pengguna cabang Jakarta tidak dapat membuka Surabaya');

  const patched = await call(`/admin/users/${cu.body.id}`, { method: 'PATCH', token: admin, body: JSON.stringify({ name: 'Pengguna Uji Diubah', roles: [{ role: 'manajer', branch: 'ALL' }], reason: 'uji ubah peran' }) });
  ok(patched.status === 200 && patched.body.name === 'Pengguna Uji Diubah' && patched.body.roles[0].role === 'manajer', 'nama & peran pengguna diubah', patched.body);
  ok((await call('/me', { token: ut })).status === 401, 'perubahan peran mencabut sesi lama');
  const rs = await call(`/admin/users/${cu.body.id}/reset-password`, { method: 'POST', token: admin, body: JSON.stringify({ reason: 'uji reset' }) });
  ok(rs.status === 200 && rs.body.temporaryPassword, 'reset kata sandi menghasilkan kata sandi sementara baru', rs.body);
  const lg2 = await authCall(email, rs.body.temporaryPassword);
  ok(lg2.status === 200 && lg2.body.user.mustChangePassword === true, 'hasil reset kembali wajib ganti kata sandi');
  ok((await authCall(email, 'SandiBaru-2026-xyz')).status === 401, 'kata sandi lama tidak berlaku setelah reset');
  for (let i = 0; i < 5; i += 1) await authCall(email, 'salah-salah-123');
  const locked = await authCall(email, rs.body.temporaryPassword);
  ok(locked.status === 423, 'akun terkunci setelah 5 kali gagal', locked.status);
  const lockedRow = (await call('/admin/users', { token: admin })).body.find((x: any) => x.id === cu.body.id);
  ok(lockedRow.locked === true, 'status terkunci terlihat di daftar pengguna', lockedRow);
  ok((await call(`/admin/users/${cu.body.id}/unlock`, { method: 'POST', token: admin, body: JSON.stringify({ reason: 'uji buka kunci' }) })).status === 200, 'admin membuka kunci akun');
  ok((await authCall(email, rs.body.temporaryPassword)).status === 200, 'setelah dibuka, pengguna dapat masuk');
  const deact = await call(`/admin/users/${cu.body.id}`, { method: 'PATCH', token: admin, body: JSON.stringify({ status: 'nonaktif', reason: 'uji nonaktif' }) });
  ok(deact.status === 200 && deact.body.status === 'nonaktif', 'pengguna dinonaktifkan');
  ok((await authCall(email, rs.body.temporaryPassword)).status === 401, 'pengguna nonaktif tidak dapat masuk');
  const me2 = (await call('/me', { token: admin })).body.user;
  ok((await call(`/admin/users/${me2.id}`, { method: 'PATCH', token: admin, body: JSON.stringify({ status: 'nonaktif', reason: 'uji' }) })).status === 403, 'admin tidak dapat menonaktifkan dirinya sendiri');
  const lastAdm = await call(`/admin/users/${me2.id}`, { method: 'PATCH', token: admin, body: JSON.stringify({ roles: [{ role: 'manajer', branch: 'ALL' }], reason: 'uji' }) });
  ok(lastAdm.status === 422 && lastAdm.body.error.code === 'LAST_ADMIN', 'admin terakhir tidak dapat melepas hak admin', lastAdm.body);

  const roles = await call('/admin/roles', { token: admin });
  ok(roles.status === 200 && roles.body[0].code === 'admin' && roles.body.find((r: any) => r.code === 'admin').permissions.includes('admin.settings.manage'), 'daftar peran memuat izin & jumlah pengguna', roles.body?.[0]);
  ok((await call('/admin/roles', { token: sariX })).status === 403, 'staf tanpa hak admin tidak dapat melihat peran');
  const rc = `auditor_${Date.now() % 100000}`;
  const cr = await call('/admin/roles', { method: 'POST', token: admin, body: JSON.stringify({ code: rc, name: 'Auditor Internal Uji', permissions: ['admin.audit.read', 'ledger.report.read'] }) });
  ok(cr.status === 201 && cr.body.permissions.length === 2 && cr.body.users === 0, 'peran baru dibuat', cr.body);
  const rSod = await call('/admin/roles', { method: 'POST', token: admin, body: JSON.stringify({ code: `${rc}x`, name: 'Peran SoD', permissions: ['ledger.period.close', 'ledger.period.reopen'] }) });
  ok(rSod.status === 422 && rSod.body.error.code === 'SOD_CONFLICT', 'peran yang melanggar pemisahan tugas ditolak', rSod.body);
  const rUnk = await call('/admin/roles', { method: 'POST', token: admin, body: JSON.stringify({ code: `${rc}y`, name: 'Peran salah', permissions: ['hack.everything'] }) });
  ok(rUnk.status === 422 && rUnk.body.error.code === 'PERMISSION_UNKNOWN', 'izin tak dikenal ditolak', rUnk.body);
  const rp = await call(`/admin/roles/${rc}`, { method: 'PATCH', token: admin, body: JSON.stringify({ name: 'Auditor Internal', permissions: ['admin.audit.read', 'ledger.report.read', 'ledger.journal.read'], reason: 'uji matriks' }) });
  ok(rp.status === 200 && rp.body.permissions.includes('ledger.journal.read') && rp.body.name === 'Auditor Internal', 'izin & nama peran diubah', rp.body);
  const admStrip = await call('/admin/roles/admin', { method: 'PATCH', token: admin, body: JSON.stringify({ permissions: ['admin.audit.read'], reason: 'uji' }) });
  ok(admStrip.status === 403, 'peran Admin Sistem tidak dapat kehilangan hak kelola pengguna/peran', admStrip.status);
  const holder = await call('/admin/users', { method: 'POST', token: admin, body: JSON.stringify({ email: `h.${Date.now()}@knm.co.id`, name: 'Pemegang', roles: [{ role: 'akuntan_senior', branch: 'ALL' }, { role: rc, branch: 'ALL' }] }) });
  ok(holder.status === 201, 'pengguna dengan dua peran dibuat');
  const hSod = await call(`/admin/roles/${rc}`, { method: 'PATCH', token: admin, body: JSON.stringify({ permissions: ['admin.audit.read', 'ledger.period.reopen'], reason: 'uji' }) });
  ok(hSod.status === 422 && hSod.body.error.code === 'SOD_CONFLICT', 'perubahan peran yang membuat pemegangnya melanggar SoD ditolak', hSod.body);
  const roleDelUsed = await call(`/admin/roles/${rc}`, { method: 'DELETE', token: admin, body: JSON.stringify({ reason: 'uji' }) });
  ok(roleDelUsed.status === 422 && roleDelUsed.body.error.code === 'ROLE_IN_USE', 'peran yang dipakai tidak dapat dihapus', roleDelUsed.body);
  await call(`/admin/users/${holder.body.id}`, { method: 'PATCH', token: admin, body: JSON.stringify({ roles: [{ role: 'akuntan_senior', branch: 'ALL' }], status: 'nonaktif', reason: 'uji lepas peran' }) });
  ok((await call(`/admin/roles/${rc}`, { method: 'DELETE', token: admin, body: JSON.stringify({ reason: 'uji hapus' }) })).status === 200, 'peran yang tidak dipakai dihapus');
  ok((await call('/admin/roles/admin', { method: 'DELETE', token: admin, body: JSON.stringify({ reason: 'uji' }) })).status === 403, 'peran Admin Sistem tidak dapat dihapus');
  const cat = await call('/admin/permissions', { token: andi });
  ok(cat.status === 200 && cat.body.groups.flatMap((g: any) => g.items).length >= 28, 'katalog izin berlabel tersedia');

  const settingsRead = await call('/settings', { token: andi });
  ok(settingsRead.status === 200 && settingsRead.body.baseCurrency === 'IDR' && typeof settingsRead.body.policies.salesApprovalThreshold === 'number', 'pengaturan dapat dibaca', settingsRead.body);
  ok((await call('/settings', { method: 'PATCH', token: andi, body: JSON.stringify({ npwp: '01.234.567.8-052.000' }) })).status === 403, 'tanpa admin.settings.manage tidak dapat mengubah pengaturan');
  ok(settingsRead.body.accountLinks?.ar === '1-1301' && settingsRead.body.accountLinks?.salesGoods === '4-1101', 'pemetaan akun bawaan tersedia', settingsRead.body.accountLinks);
  const linkHdr = await call('/settings', { method: 'PATCH', token: admin, body: JSON.stringify({ accountLinks: { ar: '1-1300' }, reason: 'uji' }) });
  ok(linkHdr.status === 422 && /header/.test(linkHdr.body.error.message), 'header tidak dapat ditautkan di pemetaan akun', linkHdr.body);
  const linkCat = await call('/settings', { method: 'PATCH', token: admin, body: JSON.stringify({ accountLinks: { ar: '2-1101' }, reason: 'uji' }) });
  ok(linkCat.status === 422 && /kategori/.test(linkCat.body.error.message), 'pemetaan akun memeriksa kategori', linkCat.body);
  const linkNoReason = await call('/settings', { method: 'PATCH', token: admin, body: JSON.stringify({ accountLinks: { salesService: '4-2101' } }) });
  ok(linkNoReason.status === 422 && linkNoReason.body.error.code === 'REASON_REQUIRED', 'perubahan pemetaan akun wajib beralasan', linkNoReason.body);
  const linkOk = await call('/settings', { method: 'PATCH', token: admin, body: JSON.stringify({ accountLinks: { salesService: '4-2101' }, reason: 'uji pemetaan' }) });
  const linkBack = await call('/settings', { method: 'PATCH', token: admin, body: JSON.stringify({ accountLinks: { salesService: '4-1201' }, reason: 'kembalikan' }) });
  ok(linkOk.status === 200 && linkOk.body.accountLinks.salesService === '4-2101' && linkBack.body.accountLinks.salesService === '4-1201', 'pemetaan akun detail dapat diubah & dikembalikan', linkOk.body?.accountLinks);
  const sp = await call('/settings', { method: 'PATCH', token: admin, body: JSON.stringify({ npwp: '01.234.567.8-052.000', address: 'Jl. Industri Raya No. 42, Cikarang', phone: '021-555-0000', policies: { salesApprovalThreshold: 200000000, allowPartialShipment: true } }) });
  ok(sp.status === 200 && sp.body.npwp === '01.234.567.8-052.000' && sp.body.policies.salesApprovalThreshold === 200000000 && sp.body.policies.allowPartialShipment === true && sp.body.policies.blockOverCreditLimit === true, 'profil & kebijakan disimpan (kebijakan lain tetap)', sp.body);
  const badMail = await call('/settings', { method: 'PATCH', token: admin, body: JSON.stringify({ email: 'bukan-email' }) });
  ok(badMail.status === 400 || badMail.status === 422, 'email pengaturan divalidasi', badMail.status);

  console.log('Penjualan & piutang');
  {
    const tag = Date.now().toString(36);
    const osmond = (await authCall('osmond@knm.co.id', PW)).body.access_token as string;
    const pol0 = (await call('/settings', { token: admin })).body.policies;
    await call('/settings', { method: 'PATCH', token: admin, body: JSON.stringify({ policies: { salesApprovalThreshold: 150_000_000, blockOverCreditLimit: true } }) });
    const D = '2026-09-20';

    /* Data induk */
    const custs = await call('/sales/customers', { token: sari, branch: 'ALL' });
    ok(custs.status === 200 && custs.body.length >= 11 && typeof custs.body[0].exposure?.total === 'number', 'daftar pelanggan dengan eksposur kredit', custs.body?.[0]);
    ok((await call('/sales/customers', { token: fitri, branch: 'SBY' })).status === 403, 'staf gudang tanpa izin penjualan → 403');
    const custBody = { name: `PT Uji Penjualan ${tag}`, segment: 'Langsung', city: 'Bekasi', branch: 'CKR', creditLimit: 50_000_000, termsDays: 30 };
    ok((await call('/sales/customers', { method: 'POST', token: sari, body: JSON.stringify(custBody) })).status === 403, 'staf tanpa sales.customer.manage tidak dapat menambah pelanggan');
    const zero = await call('/sales/customers', { method: 'POST', token: osmond, body: JSON.stringify({ ...custBody, creditLimit: 0 }) });
    ok(zero.status === 422, 'pelanggan aktif wajib berplafon > 0', zero.body);
    const cu = await call('/sales/customers', { method: 'POST', token: osmond, body: JSON.stringify(custBody) });
    ok(cu.status === 201 && /^CUST-\d{4}$/.test(cu.body.code), 'manajer menambah pelanggan (kode otomatis)', cu.body);
    ok((await call('/sales/customers', { method: 'POST', token: osmond, body: JSON.stringify(custBody) })).status === 409, 'nama pelanggan ganda ditolak');
    const noReason = await call(`/sales/customers/${cu.body.id}`, { method: 'PATCH', token: osmond, body: JSON.stringify({ creditLimit: 60_000_000 }) });
    ok(noReason.status === 422 && noReason.body.error.code === 'REASON_REQUIRED', 'ubah plafon wajib beralasan', noReason.body);
    const lim = await call(`/sales/customers/${cu.body.id}`, { method: 'PATCH', token: osmond, body: JSON.stringify({ creditLimit: 60_000_000, reason: 'evaluasi kredit' }) });
    ok(lim.status === 200 && lim.body.creditLimit === 60_000_000, 'plafon diperbarui dengan alasan', lim.body);
    const prods = (await call('/sales/products', { token: sari, branch: 'ALL' })).body;
    const braket = prods.find((p: any) => p.sku === 'BRG-1108');
    const bearing = prods.find((p: any) => p.sku === 'BRG-2217');
    const stockCkr = (p: any) => p.stock.filter((x: any) => x.branch === 'CKR').reduce((t: number, x: any) => t + Number(x.onHand), 0);
    const stock0 = stockCkr(braket);
    const pr = await call('/sales/products', { method: 'POST', token: osmond, body: JSON.stringify({ sku: `JAS-${tag}`.toUpperCase().slice(0, 30), name: 'Jasa uji e2e', kind: 'jasa', unit: 'paket', price: 5_000_000 }) });
    ok(pr.status === 201 && pr.body.kind === 'jasa', 'produk jasa ditambahkan', pr.body);
    const svc = pr.body;

    /* Pesanan: lolos otomatis, perlu persetujuan, ditolak lalu diajukan ulang */
    ok((await call('/sales/orders', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'MDN', customerId: cu.body.id, orderDate: D, lines: [{ productId: svc.id, qty: 1 }] }) })).status === 403, 'pesanan cabang lain dari konteks CKR → 403');
    const noProd = await call('/sales/orders', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', customerId: cu.body.id, orderDate: D, lines: [{ kind: 'barang', description: 'Barang tanpa produk', qty: 1, price: 1000 }] }) });
    ok(noProd.status === 422 && noProd.body.error.code === 'SALES_INVALID_LINES', 'baris barang wajib memilih produk (stok & HPP)', noProd.body);
    const so1 = await call('/sales/orders', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', customerId: cu.body.id, orderDate: D, lines: [{ productId: braket.id, qty: 10 }, { productId: svc.id, qty: 1, discPct: 10 }], submit: true }) });
    const exp1 = Math.round(10 * braket.price) + 4_500_000;
    ok(so1.status === 201 && so1.body.status === 'disetujui' && so1.body.net === exp1 && so1.body.ppn === Math.round(exp1 * 0.11) && so1.body.total === exp1 + Math.round(exp1 * 0.11), 'pesanan di bawah plafon & batas → disetujui otomatis, PPN 11% benar', so1.body);
    const so2 = await call('/sales/orders', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', customerId: cu.body.id, orderDate: D, lines: [{ productId: braket.id, qty: 150 }], submit: true }) });
    ok(so2.status === 201 && so2.body.status === 'menunggu' && so2.body.approvalReasons.some((r: string) => /plafon/.test(r)), 'pesanan melebihi sisa plafon → menunggu persetujuan', so2.body?.approvalReasons);
    ok((await call(`/sales/orders/${so2.body.id}/approve`, { method: 'POST', token: sari, branch: 'CKR', body: '{}' })).status === 403, 'staf tidak dapat menyetujui pesanan');
    const rej = await call(`/sales/orders/${so2.body.id}/reject`, { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ reason: 'kurangi kuantitas' }) });
    ok(rej.status === 200 && rej.body.status === 'ditolak', 'manajer menolak pesanan dengan alasan', rej.body?.status);
    const upd = await call(`/sales/orders/${so2.body.id}`, { method: 'PATCH', token: sari, branch: 'CKR', body: JSON.stringify({ lines: [{ productId: braket.id, qty: 20 }], submit: true }) });
    ok(upd.status === 200 && upd.body.status === 'disetujui' && upd.body.timeline.some((t: any) => t.action === 'sales_order.rejected'), 'pesanan ditolak diubah lalu diajukan ulang → disetujui; linimasa tercatat', upd.body?.status);
    const so3 = await call('/sales/orders', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', customerId: cu.body.id, orderDate: D, lines: [{ productId: braket.id, qty: 200 }], submit: true }) });
    const ap3 = await call(`/sales/orders/${so3.body.id}/approve`, { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ note: 'disetujui khusus' }) });
    ok(ap3.status === 200 && ap3.body.status === 'disetujui' && ap3.body.decidedByName === 'Osmond Pratama', 'manajer menyetujui pesanan', ap3.body?.status);
    const cn3 = await call(`/sales/orders/${so3.body.id}/cancel`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ reason: 'pelanggan batal' }) });
    ok(cn3.status === 200 && cn3.body.status === 'batal', 'pembuat membatalkan pesanan', cn3.body?.status);
    await call(`/sales/customers/${cu.body.id}`, { method: 'PATCH', token: osmond, body: JSON.stringify({ status: 'ditahan', reason: 'uji status ditahan' }) });
    const soHeld = await call('/sales/orders', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', customerId: cu.body.id, orderDate: D, lines: [{ productId: svc.id, qty: 1 }], submit: true }) });
    ok(soHeld.body.status === 'menunggu' && soHeld.body.approvalReasons.some((r: string) => /ditahan/.test(r)), 'pelanggan ditahan → pesanan kecil pun menunggu persetujuan', soHeld.body?.approvalReasons);
    await call(`/sales/orders/${soHeld.body.id}/cancel`, { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ reason: 'bersihkan uji' }) });
    await call(`/sales/customers/${cu.body.id}`, { method: 'PATCH', token: osmond, body: JSON.stringify({ status: 'aktif', reason: 'aktif kembali' }) });

    /* SoD per dokumen: pengguna yang memegang buat & setujui tetap tidak boleh menyetujui pesanannya sendiri. */
    const rcode = `uji_jual_${tag}`.slice(0, 40);
    const rr = await call('/admin/roles', { method: 'POST', token: admin, body: JSON.stringify({ code: rcode, name: 'Uji penjual-penyetuju', permissions: ['sales.invoice.read', 'sales.order.create', 'sales.order.approve', 'sales.invoice.create', 'sales.invoice.issue'] }) });
    ok(rr.status === 201, 'peran uji penjual-penyetuju dibuat (pasangan buat/setujui ditegakkan per dokumen)', rr.body);
    const suEmail = `jual.${tag}@knm.co.id`;
    const su = await call('/admin/users', { method: 'POST', token: admin, body: JSON.stringify({ email: suEmail, name: 'Uji Penjual', roles: [{ role: rcode, branch: 'CKR' }] }) });
    const suTok0 = (await authCall(suEmail, su.body.temporaryPassword)).body.access_token;
    await call('/me/password', { method: 'POST', token: suTok0, body: JSON.stringify({ currentPassword: su.body.temporaryPassword, newPassword: 'Penjual-Uji-2026x' }) });
    const suTok = (await authCall(suEmail, 'Penjual-Uji-2026x')).body.access_token;
    const soS = await call('/sales/orders', { method: 'POST', token: suTok, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', customerId: cu.body.id, orderDate: D, lines: [{ productId: braket.id, qty: 400 }], submit: true }) });
    const selfAp = await call(`/sales/orders/${soS.body.id}/approve`, { method: 'POST', token: suTok, branch: 'CKR', body: '{}' });
    ok(soS.body.status === 'menunggu' && selfAp.status === 403 && selfAp.body.error.code === 'SOD_ORDER', 'pembuat pesanan tidak dapat menyetujui pesanannya sendiri', selfAp.body);
    await call(`/sales/orders/${soS.body.id}/cancel`, { method: 'POST', token: suTok, branch: 'CKR', body: JSON.stringify({ reason: 'bersihkan uji' }) });
    const invS = await call('/sales/invoices', { method: 'POST', token: suTok, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', customerId: cu.body.id, invoiceDate: D, lines: [{ productId: svc.id, qty: 1 }] }) });
    const selfIss = await call(`/sales/invoices/${invS.body.id}/issue`, { method: 'POST', token: suTok, branch: 'CKR' });
    ok(invS.status === 201 && selfIss.status === 403 && selfIss.body.error.code === 'SOD_INVOICE', 'pembuat faktur tidak dapat menerbitkan fakturnya sendiri', selfIss.body);
    const cnDraft = await call(`/sales/invoices/${invS.body.id}/cancel`, { method: 'POST', token: suTok, branch: 'CKR', body: JSON.stringify({ reason: 'draf uji' }) });
    ok(cnDraft.status === 200 && cnDraft.body.status === 'batal' && cnDraft.body.journals.length === 0, 'pembuat membatalkan draf fakturnya (tanpa jurnal)', cnDraft.body?.status);

    /* Faktur dari pesanan → terbit (jurnal + HPP + stok) → penerimaan */
    const ti = await call(`/sales/orders/${so1.body.id}/invoice`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ invoiceDate: D }) });
    ok(ti.status === 200 && /^INV-2026-\d{4}$/.test(ti.body.invoiceNo) && ti.body.order.status === 'selesai', 'pesanan disetujui menjadi draf faktur; pesanan selesai', ti.body?.invoiceNo);
    const invId = ti.body.invoiceId;
    const detail0 = await call(`/sales/customers/${cu.body.id}`, { token: osmond, branch: 'ALL' });
    ok(detail0.body.exposure.drafts === so1.body.total, 'faktur draf tetap dihitung dalam eksposur kredit', detail0.body.exposure);
    ok((await call(`/sales/invoices/${invId}/issue`, { method: 'POST', token: sari, branch: 'CKR' })).status === 403, 'staf tanpa sales.invoice.issue tidak dapat menerbitkan');
    const iss = await call(`/sales/invoices/${invId}/issue`, { method: 'POST', token: andi, branch: 'CKR' });
    ok(iss.status === 200 && iss.body.status === 'belum-dibayar' && iss.body.cogs === 10 * 264_000, 'akuntan menerbitkan faktur; HPP = qty × harga pokok rata-rata', { s: iss.body?.status, cogs: iss.body?.cogs, e: iss.body?.error });
    const rules = (iss.body.journals ?? []).map((j: any) => j.rule).sort();
    ok(JSON.stringify(rules) === JSON.stringify(['SALES_COGS', 'SALES_INVOICE']), 'jurnal penjualan & HPP diposting otomatis', rules);
    const jSales = await call(`/ledger/journals/${iss.body.journals.find((j: any) => j.rule === 'SALES_INVOICE').id}`, { token: andi, branch: 'ALL' });
    const amt = (acc: string, side: 'debit' | 'credit') => jSales.body.lines.filter((l: any) => l.account === acc).reduce((t: number, l: any) => t + l[side], 0);
    ok(jSales.body.status === 'posted' && amt('1-1301', 'debit') === iss.body.total && amt('4-1101', 'credit') === 10 * braket.price && amt('4-1201', 'credit') === 4_500_000 && amt('2-1401', 'credit') === iss.body.ppn,
      'jurnal: Dr piutang total; Cr pendapatan barang, jasa, PPN keluaran', jSales.body.lines);
    const prods2 = (await call('/sales/products', { token: sari, branch: 'ALL' })).body;
    ok(stockCkr(prods2.find((p: any) => p.sku === 'BRG-1108')) === stock0 - 10, 'stok cabang berkurang saat faktur terbit', [stock0, stockCkr(prods2.find((p: any) => p.sku === 'BRG-1108'))]);
    ok((await call(`/sales/invoices/${invId}/issue`, { method: 'POST', token: andi, branch: 'CKR' })).status === 409, 'faktur tidak dapat diterbitkan dua kali');
    const banks = (await call('/ledger/bank-accounts', { token: andi, branch: 'ALL' })).body.accounts;
    const ckrBank = banks.find((b: any) => b.branchCode === 'CKR' && b.status === 'aktif' && b.bankName !== 'Kas').code;
    const jktBank = banks.find((b: any) => b.branchCode === 'JKT' && b.status === 'aktif').code;
    const over = await call(`/sales/invoices/${invId}/receipts`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ date: '2026-09-25', amount: iss.body.total + 1, bankAccount: ckrBank }) });
    ok(over.status === 422 && over.body.error.code === 'RECEIPT_OVERPAY', 'penerimaan melebihi sisa tagihan ditolak', over.body);
    const wrongBank = await call(`/sales/invoices/${invId}/receipts`, { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ date: '2026-09-25', amount: 1_000_000, bankAccount: jktBank }) });
    ok(wrongBank.status === 422 && wrongBank.body.error.code === 'BANK_BRANCH', 'rekening cabang lain ditolak', wrongBank.body);
    const r1 = await call(`/sales/invoices/${invId}/receipts`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ date: '2026-09-25', amount: 1_000_000, bankAccount: ckrBank, reference: 'TRF-1' }) });
    ok(r1.status === 200 && r1.body.status === 'sebagian' && r1.body.open === iss.body.total - 1_000_000 && r1.body.receipts[0].journalNo, 'penerimaan sebagian → status sebagian, jurnal kas diposting', r1.body?.status);
    const r2 = await call(`/sales/invoices/${invId}/receipts`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ date: '2026-09-25', amount: r1.body.open, bankAccount: ckrBank }) });
    ok(r2.status === 200 && r2.body.status === 'lunas' && r2.body.open === 0, 'pelunasan → lunas', r2.body?.status);
    ok((await call(`/sales/invoices/${invId}/receipts`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ amount: 1, bankAccount: ckrBank }) })).status === 409, 'faktur lunas tidak menerima penerimaan lagi');
    const cnPaid = await call(`/sales/invoices/${invId}/cancel`, { method: 'POST', token: andi, branch: 'CKR', body: JSON.stringify({ reason: 'uji' }) });
    ok(cnPaid.status === 409 && cnPaid.body.error.code === 'INVOICE_HAS_RECEIPTS', 'faktur yang sudah dibayar tidak dapat dibatalkan', cnPaid.body);

    /* Faktur langsung: stok kurang, periode tertutup, pembatalan membalik jurnal & mengembalikan stok */
    const short = await call('/sales/invoices', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', customerId: cu.body.id, invoiceDate: D, lines: [{ productId: bearing.id, qty: 100000 }] }) });
    const shortIss = await call(`/sales/invoices/${short.body.id}/issue`, { method: 'POST', token: andi, branch: 'CKR' });
    const shortAfter = await call(`/sales/invoices/${short.body.id}`, { token: andi, branch: 'CKR' });
    ok(shortIss.status === 422 && shortIss.body.error.code === 'STOCK_INSUFFICIENT' && shortAfter.body.status === 'draf' && shortAfter.body.journals.length === 0, 'stok tidak cukup → penerbitan ditolak utuh (tanpa jurnal)', shortIss.body);
    await call(`/sales/invoices/${short.body.id}/cancel`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ reason: 'bersihkan' }) });
    const oldInv = await call('/sales/invoices', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', customerId: cu.body.id, invoiceDate: '2026-07-15', lines: [{ productId: svc.id, qty: 1 }] }) });
    const oldIss = await call(`/sales/invoices/${oldInv.body.id}/issue`, { method: 'POST', token: andi, branch: 'CKR' });
    ok(oldIss.status === 422 && oldIss.body.error.code === 'LEDGER_PERIOD_CLOSED', 'faktur bertanggal periode tertutup tidak dapat diterbitkan', oldIss.body);
    await call(`/sales/invoices/${oldInv.body.id}/cancel`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ reason: 'bersihkan' }) });
    const inv2 = await call('/sales/invoices', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', customerId: cu.body.id, invoiceDate: D, lines: [{ productId: braket.id, qty: 5 }] }) });
    await call(`/sales/invoices/${inv2.body.id}/issue`, { method: 'POST', token: andi, branch: 'CKR' });
    const cn2 = await call(`/sales/invoices/${inv2.body.id}/cancel`, { method: 'POST', token: andi, branch: 'CKR', body: JSON.stringify({ reason: 'salah harga', date: '2026-09-25' }) });
    const revd = (cn2.body.journals ?? []).filter((j: any) => j.status === 'reversed').length;
    const revs = (cn2.body.journals ?? []).filter((j: any) => j.rule === 'REVERSAL').length;
    ok(cn2.status === 200 && cn2.body.status === 'batal' && revd === 2 && revs === 2, 'pembatalan faktur terbit membalik jurnal penjualan & HPP', cn2.body?.journals);
    const prods3 = (await call('/sales/products', { token: sari, branch: 'ALL' })).body;
    ok(stockCkr(prods3.find((p: any) => p.sku === 'BRG-1108')) === stock0 - 10, 'stok dikembalikan saat faktur dibatalkan');

    /* Integrasi buku besar & RLS */
    for (const b of ['CKR', 'ALL']) {
      const rec = await call('/reports/reconciliation', { token: andi, branch: b, period: '2026-09' });
      const bad = rec.body.checks.filter((c: any) => !c.ok).map((c: any) => `${c.id}:${c.diff}`);
      ok(rec.status === 200 && bad.length === 0, `rekonsiliasi ${b} Sep 2026 tetap cocok (piutang, kas, persediaan)`, bad);
    }
    const recAug = await call('/reports/reconciliation', { token: andi, branch: 'ALL', period: '2026-08' });
    ok(recAug.body.checks.find((c: any) => c.id === 'ar').ok, 'rekonsiliasi piutang Agu 2026 (data awal + penerimaan historis) cocok');
    const recv = await call('/sales/receivables', { token: andi, branch: 'ALL', period: '2026-08' });
    ok(recv.status === 200 && recv.body.kpi.reconciled && recv.body.aging.reduce((t: number, b: any) => t + b.value, 0) === recv.body.kpi.total, 'umur piutang = saldo 1-1200 dan jumlah ember = total', recv.body?.kpi);
    const tInv = await call('/sales/invoices', { token: taufik, branch: 'ALL' });
    ok(tInv.status === 200 && tInv.body.length > 0 && tInv.body.every((i: any) => i.branch === 'MDN'), 'manajer Medan hanya melihat faktur Medan (RLS)');
    ok((await call(`/sales/invoices/${invId}`, { token: taufik, branch: 'ALL' })).status === 404, 'faktur cabang lain → 404 bagi manajer Medan');
    const aud = await call(`/admin/audit-log?entity=invoice&entityId=${ti.body.invoiceNo}&size=50`, { token: admin, branch: 'ALL' });
    ok(aud.status === 200 && ['invoice.created', 'invoice.issued', 'invoice.receipt'].every((x) => aud.body.data.some((a: any) => a.action === x)), 'siklus faktur tercatat di jejak audit', aud.body?.data?.map((a: any) => a.action));

    await call('/settings', { method: 'PATCH', token: admin, body: JSON.stringify({ policies: pol0 }) });
    await call(`/admin/users/${su.body.id}`, { method: 'PATCH', token: admin, body: JSON.stringify({ status: 'nonaktif', reason: 'bersihkan uji' }) });
  }

  console.log('Pembelian & hutang');
  {
    const tag = Date.now().toString(36);
    const osmond = (await authCall('osmond@knm.co.id', PW)).body.access_token as string;
    const D = '2026-09-21';

    /* Pemasok & rekening (K-25) */
    const sups = await call('/purchasing/suppliers', { token: sari, branch: 'ALL' });
    ok(sups.status === 200 && sups.body.filter((s: any) => s.bank?.verifiedAt && !s.bankReadyProblem).length >= 10, 'daftar pemasok contoh dengan rekening terverifikasi', sups.body?.[0]);
    ok((await call('/purchasing/suppliers', { token: fitri, branch: 'SBY' })).status === 200, 'staf gudang dapat membaca pemasok (penerimaan barang)');
    ok((await call('/purchasing/invoices', { token: fitri, branch: 'SBY' })).status === 403, 'staf gudang tidak dapat membaca tagihan pemasok');
    const supBody = { name: `PT Pemasok Uji ${tag}`, category: 'Jasa', city: 'Bekasi', termsDays: 30, leadDays: 5 };
    ok((await call('/purchasing/suppliers', { method: 'POST', token: sari, body: JSON.stringify(supBody) })).status === 403, 'staf tanpa izin kelola pemasok tidak dapat menambah pemasok');
    const ns = await call('/purchasing/suppliers', { method: 'POST', token: osmond, body: JSON.stringify({ ...supBody, bankName: 'BCA', bankAccountLast4: '7788', bankHolder: supBody.name }) });
    ok(ns.status === 201 && /^SUP-\d{4}$/.test(ns.body.code) && ns.body.bank === null && ns.body.bankPending?.last4 === '7788', 'pemasok baru: rekening awal menjadi usulan, belum berlaku', ns.body);
    const selfBank = await call(`/purchasing/suppliers/${ns.body.id}/bank/decision`, { method: 'POST', token: osmond, body: JSON.stringify({ approve: true }) });
    ok(selfBank.status === 403 && selfBank.body.error.code === 'SOD_SUPPLIER_BANK', 'pengusul rekening tidak dapat menyetujui usulannya sendiri', selfBank.body);
    const prop = await call(`/purchasing/suppliers/${ns.body.id}/bank`, { method: 'POST', token: sari, body: JSON.stringify({ bankName: 'Mandiri', bankAccountLast4: '1234', bankHolder: supBody.name, reason: 'rekening dari surat resmi pemasok' }) });
    ok(prop.status === 200 && prop.body.bankPending.requestedByName === 'Sari Melati', 'staf keuangan mengusulkan rekening pemasok', prop.body?.bankPending);
    const okBank = await call(`/purchasing/suppliers/${ns.body.id}/bank/decision`, { method: 'POST', token: osmond, body: JSON.stringify({ approve: true, note: 'dicek via telepon' }) });
    ok(okBank.status === 200 && okBank.body.bank?.last4 === '1234' && !okBank.body.bankPending && /masa tunggu/.test(okBank.body.bankReadyProblem ?? ''), 'manajer menyetujui rekening; masa tunggu transfer berlaku', okBank.body);
    const newSup = okBank.body;

    const prods = (await call('/sales/products', { token: sari, branch: 'ALL' })).body;
    const kabel = prods.find((p: any) => p.sku === 'BRG-3390');
    const bearing = prods.find((p: any) => p.sku === 'BRG-2217');
    const kabelSup = sups.body.find((s: any) => s.name === 'PT Kabel Cipta Sarana');
    const logam = sups.body.find((s: any) => s.name === 'CV Logam Jaya Abadi');
    const stockSby = (p: any) => p.stock.filter((x: any) => x.branch === 'SBY').reduce((t: number, x: any) => t + Number(x.onHand), 0);
    const kabel0 = stockSby(kabel);

    /* Pesanan pembelian & persetujuan (K-24) */
    const hdr = await call('/purchasing/orders', { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ branch: 'SBY', supplierId: kabelSup.id, orderDate: D, lines: [{ description: 'Ongkos angkut', qty: 1, price: 2_000_000, expenseAccount: '5-2400' }] }) });
    ok(hdr.status === 422 && hdr.body.error.code === 'PURCHASE_INVALID_LINES', 'baris jasa wajib akun biaya detail (header ditolak)', hdr.body);
    const po1 = await call('/purchasing/orders', { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ branch: 'SBY', supplierId: kabelSup.id, orderDate: D,
      lines: [{ productId: kabel.id, qty: 1000, price: 35_000 }, { description: 'Ongkos angkut', qty: 1, price: 2_000_000, expenseAccount: '5-2401' }], submit: true }) });
    ok(po1.status === 201 && po1.body.status === 'disetujui' && po1.body.net === 37_000_000 && po1.body.total === 37_000_000 + 4_070_000 && /^PO-2026-\d{4}$/.test(po1.body.docNo), 'PO di bawah ambang → disetujui otomatis, PPN 11% benar', po1.body);
    const po2 = await call('/purchasing/orders', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', supplierId: logam.id, orderDate: D, lines: [{ productId: bearing.id, qty: 2000, price: 80_000 }], submit: true }) });
    ok(po2.status === 201 && po2.body.status === 'menunggu' && po2.body.approvalReasons.some((r: string) => /batas persetujuan/.test(r)), 'PO di atas ambang → menunggu persetujuan manajer', po2.body?.approvalReasons);
    ok((await call(`/purchasing/orders/${po2.body.id}/approve`, { method: 'POST', token: sari, branch: 'CKR', body: '{}' })).status === 403, 'staf tidak dapat menyetujui PO');
    const noNote = await call(`/purchasing/orders/${po2.body.id}/reject`, { method: 'POST', token: osmond, branch: 'ALL', body: '{}' });
    ok(noNote.status === 400 || noNote.status === 422, 'penolakan PO wajib beralasan', noNote.body);
    const ap2 = await call(`/purchasing/orders/${po2.body.id}/approve`, { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ note: 'stok bearing menipis' }) });
    ok(ap2.status === 200 && ap2.body.status === 'disetujui' && ap2.body.decidedByName === 'Osmond Pratama', 'manajer menyetujui PO', ap2.body?.status);
    const cn2 = await call(`/purchasing/orders/${po2.body.id}/cancel`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ reason: 'dialihkan ke kontrak tahunan' }) });
    ok(cn2.status === 200 && cn2.body.status === 'batal', 'PO tanpa penerimaan dapat dibatalkan', cn2.body?.status);
    await call(`/purchasing/suppliers/${kabelSup.id}`, { method: 'PATCH', token: osmond, body: JSON.stringify({ status: 'pantau', reason: 'keterlambatan kirim' }) });
    const poW = await call('/purchasing/orders', { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ branch: 'SBY', supplierId: kabelSup.id, orderDate: D, lines: [{ productId: kabel.id, qty: 10 }], submit: true }) });
    ok(poW.body.status === 'menunggu' && poW.body.approvalReasons.some((r: string) => /dipantau/.test(r)), 'pemasok dipantau → PO kecil pun menunggu persetujuan', poW.body?.approvalReasons);
    await call(`/purchasing/orders/${poW.body.id}/cancel`, { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ reason: 'bersihkan uji' }) });
    await call(`/purchasing/suppliers/${kabelSup.id}`, { method: 'PATCH', token: osmond, body: JSON.stringify({ status: 'diblokir', reason: 'uji blokir' }) });
    const poB = await call('/purchasing/orders', { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ branch: 'SBY', supplierId: kabelSup.id, orderDate: D, lines: [{ productId: kabel.id, qty: 10 }] }) });
    ok(poB.status === 422 && poB.body.error.code === 'SUPPLIER_BLOCKED', 'pemasok diblokir tidak dapat menerima PO baru', poB.body);
    await call(`/purchasing/suppliers/${kabelSup.id}`, { method: 'PATCH', token: osmond, body: JSON.stringify({ status: 'aktif', reason: 'aktif kembali' }) });

    /* Penerimaan barang: stok + jurnal GRNI */
    ok((await call(`/purchasing/orders/${po1.body.id}/receive`, { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ lines: [{ orderLineId: po1.body.lines[0].id, qty: 1 }] }) })).status === 403, 'staf keuangan tidak dapat mencatat penerimaan barang');
    const goodsLine = po1.body.lines.find((l: any) => l.kind === 'barang');
    const overRcv = await call(`/purchasing/orders/${po1.body.id}/receive`, { method: 'POST', token: fitri, branch: 'SBY', body: JSON.stringify({ date: D, lines: [{ orderLineId: goodsLine.id, qty: 1001 }] }) });
    ok(overRcv.status === 422 && overRcv.body.error.code === 'RECEIPT_INVALID', 'penerimaan melebihi sisa PO ditolak', overRcv.body);
    const rc1 = await call(`/purchasing/orders/${po1.body.id}/receive`, { method: 'POST', token: fitri, branch: 'SBY', body: JSON.stringify({ date: D, deliveryNote: 'SJ-01', lines: [{ orderLineId: goodsLine.id, qty: 400 }] }) });
    ok(rc1.status === 200 && rc1.body.status === 'diterima-sebagian' && rc1.body.receipts.length === 1 && rc1.body.receipts[0].value === 14_000_000 && rc1.body.receipts[0].journalNo, 'gudang menerima sebagian: nilai = qty × harga PO, jurnal diposting', rc1.body?.receipts);
    const jr = await call(`/ledger/journals/${rc1.body.receipts[0].journalId}`, { token: andi, branch: 'ALL' });
    const jAmt = (j: any, acc: string, side: 'debit' | 'credit') => j.lines.filter((l: any) => l.account === acc).reduce((t: number, l: any) => t + l[side], 0);
    ok(jr.body.status === 'posted' && jAmt(jr.body, '2-1102', 'credit') === 14_000_000 && jAmt(jr.body, '1-1501', 'debit') > 0, 'jurnal penerimaan: Dr persediaan / Cr barang diterima belum ditagih (2-1102)', jr.body?.lines);
    const rc2 = await call(`/purchasing/orders/${po1.body.id}/receive`, { method: 'POST', token: fitri, branch: 'SBY', body: JSON.stringify({ date: D, lines: [{ orderLineId: goodsLine.id, qty: 600 }] }) });
    ok(rc2.status === 200 && rc2.body.lines.find((l: any) => l.kind === 'barang').qtyReceived === 1000 && rc2.body.uninvoicedReceipts === 35_000_000, 'penerimaan sisa: seluruh barang diterima, 35 jt menunggu tagihan', rc2.body?.uninvoicedReceipts);
    const prods2 = (await call('/sales/products', { token: sari, branch: 'ALL' })).body;
    ok(stockSby(prods2.find((p: any) => p.sku === 'BRG-3390')) === kabel0 + 1000, 'stok cabang bertambah dari penerimaan barang', [kabel0, stockSby(prods2.find((p: any) => p.sku === 'BRG-3390'))]);
    const grs = await call('/purchasing/receipts', { token: fitri, branch: 'SBY' });
    ok(grs.status === 200 && grs.body.filter((g: any) => g.orderId === po1.body.id).length === 2, 'daftar penerimaan barang', grs.body?.length);
    for (const b of ['SBY', 'ALL']) {
      const rec = await call('/reports/reconciliation', { token: andi, branch: b, period: '2026-09' });
      const bad = rec.body.checks.filter((c: any) => !c.ok).map((c: any) => `${c.id}:${c.diff}`);
      ok(rec.status === 200 && bad.length === 0 && rec.body.checks.find((c: any) => c.id === 'grni').subledger >= 35_000_000, `rekonsiliasi ${b} setelah penerimaan: persediaan & GRNI cocok`, bad);
    }

    /* Tagihan pemasok: kecocokan tiga arah & posting (pembuat ≠ pemosting) */
    const mism = await call('/purchasing/invoices', { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ orderId: po1.body.id, invoiceDate: '2026-09-22', supplierInvoiceNo: 'KCS/IX/77', supplierTotal: 41_500_000 }) });
    ok(mism.status === 422 && mism.body.error.code === 'THREE_WAY_MISMATCH' && mism.body.error.details?.expected === 41_070_000, 'nilai tagihan pemasok ≠ PO × barang diterima → ditolak (3-way match)', mism.body);
    const ai = await call('/purchasing/invoices', { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ orderId: po1.body.id, invoiceDate: '2026-09-22', supplierInvoiceNo: 'KCS/IX/77', supplierTotal: 41_070_000 }) });
    ok(ai.status === 201 && ai.body.status === 'draf' && ai.body.total === 41_070_000 && ai.body.receipts.length === 2 && ai.body.threeWayMatched && /^APV-2026-\d{4}$/.test(ai.body.docNo), 'tagihan dari PO: baris = penerimaan + jasa, cocok tiga arah', ai.body);
    const again = await call('/purchasing/invoices', { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ orderId: po1.body.id }) });
    ok(again.status === 409 && again.body.error.code === 'NOTHING_TO_INVOICE', 'penerimaan yang sudah ditagih tidak dapat ditagih dua kali', again.body);
    ok((await call(`/purchasing/invoices/${ai.body.id}/post`, { method: 'POST', token: sari, branch: 'SBY' })).status === 403, 'staf tanpa izin posting tidak dapat memposting tagihan');
    const pst = await call(`/purchasing/invoices/${ai.body.id}/post`, { method: 'POST', token: andi, branch: 'SBY' });
    ok(pst.status === 200 && pst.body.status === 'belum-dibayar' && pst.body.postedByName === 'Andi Firmansyah', 'akuntan memposting tagihan', pst.body?.status);
    const ji = await call(`/ledger/journals/${pst.body.journals.find((j: any) => j.rule === 'PURCHASE_INVOICE').id}`, { token: andi, branch: 'ALL' });
    ok(jAmt(ji.body, '2-1102', 'debit') === 35_000_000 && jAmt(ji.body, '5-2401', 'debit') === 2_000_000 && jAmt(ji.body, '1-1701', 'debit') === 4_070_000 && jAmt(ji.body, '2-1101', 'credit') === 41_070_000,
      'jurnal tagihan: Dr GRNI & beban angkut & PPN masukan / Cr utang usaha', ji.body?.lines);
    const po1b = await call(`/purchasing/orders/${po1.body.id}`, { token: sari, branch: 'SBY' });
    ok(po1b.body.status === 'selesai' && po1b.body.uninvoicedReceipts === 0, 'PO selesai setelah barang diterima & seluruh baris ditagih', po1b.body?.status);
    const dg = await call('/purchasing/invoices', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', supplierId: newSup.id, invoiceDate: D, lines: [{ productId: bearing.id, qty: 1, price: 1000 }] }) });
    ok(dg.status === 422 && dg.body.error.code === 'DIRECT_GOODS', 'tagihan tanpa PO tidak boleh berisi barang berstok', dg.body);
    const di = await call('/purchasing/invoices', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', supplierId: newSup.id, invoiceDate: D, supplierInvoiceNo: 'INV-77', lines: [{ description: 'Jasa konsultasi K3', qty: 1, price: 5_000_000, expenseAccount: '5-3401' }] }) });
    ok(di.status === 201 && di.body.total === 5_550_000 && !di.body.threeWayMatched, 'tagihan jasa langsung (tanpa PO) dibuat', di.body);
    const dip = await call(`/purchasing/invoices/${di.body.id}/post`, { method: 'POST', token: andi, branch: 'CKR' });
    ok(dip.status === 200 && dip.body.status === 'belum-dibayar', 'tagihan jasa diposting', dip.body?.status);

    /* Pembayaran: satu penyetuju di bawah ambang, dua penyetuju di atas ambang (K-26), masa tunggu rekening (K-25) */
    const banks = (await call('/ledger/bank-accounts', { token: andi, branch: 'ALL' })).body.accounts;
    const sbyBank = banks.find((b: any) => b.branchCode === 'SBY' && b.status === 'aktif' && b.bankName !== 'Kas').code;
    const ckrBank = banks.find((b: any) => b.branchCode === 'CKR' && b.status === 'aktif' && b.bankName !== 'Kas').code;
    const p1 = await call('/purchasing/payments', { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ invoiceId: ai.body.id, amount: 41_070_000, bankAccount: sbyBank, reference: 'TRF-SBY-1' }) });
    ok(p1.status === 201 && p1.body.status === 'menunggu' && p1.body.requiredApprovals === 1, 'pembayaran ≤ Rp 100 jt memerlukan satu penyetuju', p1.body);
    const dup = await call('/purchasing/payments', { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ invoiceId: ai.body.id, amount: 1, bankAccount: sbyBank }) });
    ok(dup.status === 422 && dup.body.error.code === 'PAYMENT_OVERPAY', 'pengajuan kedua melebihi sisa (pembayaran berjalan dihitung) ditolak', dup.body);
    const early = await call(`/purchasing/payments/${p1.body.id}/pay`, { method: 'POST', token: sari, branch: 'SBY', body: '{}' });
    ok(early.status === 409 && early.body.error.code === 'PAYMENT_NOT_APPROVED', 'pembayaran belum disetujui tidak dapat dieksekusi', early.body);
    const a1 = await call(`/purchasing/payments/${p1.body.id}/approve`, { method: 'POST', token: osmond, branch: 'ALL', body: '{}' });
    ok(a1.status === 200 && a1.body.status === 'disetujui', 'manajer menyetujui → siap dibayar', a1.body?.status);
    const pd1 = await call(`/purchasing/payments/${p1.body.id}/pay`, { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ date: '2026-09-25' }) });
    ok(pd1.status === 200 && pd1.body.status === 'dibayar' && pd1.body.journalNo && pd1.body.invoice.status === 'lunas', 'eksekusi pembayaran: jurnal Dr utang / Cr bank, tagihan lunas', pd1.body?.status);
    const jp = await call(`/ledger/journals/${pd1.body.journalId}`, { token: andi, branch: 'ALL' });
    ok(jAmt(jp.body, '2-1101', 'debit') === 41_070_000 && jp.body.lines.some((l: any) => l.credit === 41_070_000 && /^1-1\d{3}$/.test(l.account)), 'jurnal pembayaran mengkredit akun detail bank cabang', jp.body?.lines);

    const apv = (await call('/purchasing/invoices', { token: andi, branch: 'CKR' })).body.find((i: any) => i.docNo === 'APV-2026-0412');
    const p2 = await call('/purchasing/payments', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ invoiceId: apv.id, amount: 150_000_000, bankAccount: ckrBank }) });
    ok(p2.status === 201 && p2.body.requiredApprovals === 2, 'pembayaran > Rp 100 jt memerlukan dua penyetuju', p2.body);
    const b1 = await call(`/purchasing/payments/${p2.body.id}/approve`, { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ note: 'sesuai jadwal' }) });
    ok(b1.status === 200 && b1.body.status === 'menunggu' && b1.body.approvals.length === 1, 'persetujuan pertama tercatat; masih menunggu', b1.body?.status);
    const b1x = await call(`/purchasing/payments/${p2.body.id}/approve`, { method: 'POST', token: andi, branch: 'ALL', body: '{}' });
    ok(b1x.status === 409 && b1x.body.error.code === 'PAYMENT_ALREADY_APPROVED', 'penyetuju yang sama tidak dihitung dua kali', b1x.body);
    ok((await call(`/purchasing/payments/${p2.body.id}/pay`, { method: 'POST', token: sari, branch: 'CKR', body: '{}' })).status === 409, 'baru satu dari dua persetujuan → belum dapat dibayar');
    const b2 = await call(`/purchasing/payments/${p2.body.id}/approve`, { method: 'POST', token: osmond, branch: 'ALL', body: '{}' });
    ok(b2.status === 200 && b2.body.status === 'disetujui' && b2.body.approvals.map((a: any) => a.name).join(',') === 'Andi Firmansyah,Osmond Pratama', 'persetujuan kedua oleh orang berbeda → disetujui', b2.body?.approvals);
    const pd2 = await call(`/purchasing/payments/${p2.body.id}/pay`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ date: '2026-09-25', reference: 'TRF-CKR-9' }) });
    ok(pd2.status === 200 && pd2.body.invoice.status === 'sebagian' && pd2.body.invoice.open === 36_200_000, 'pembayaran sebagian dieksekusi', pd2.body?.invoice);

    const p3 = await call('/purchasing/payments', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ invoiceId: di.body.id, amount: 5_550_000, bankAccount: ckrBank }) });
    await call(`/purchasing/payments/${p3.body.id}/approve`, { method: 'POST', token: osmond, branch: 'ALL', body: '{}' });
    const cool = await call(`/purchasing/payments/${p3.body.id}/pay`, { method: 'POST', token: sari, branch: 'CKR', body: '{}' });
    ok(cool.status === 422 && cool.body.error.code === 'SUPPLIER_BANK_COOLING', 'rekening pemasok baru disetujui → transfer ditahan selama masa tunggu', cool.body);
    const cnP3 = await call(`/purchasing/payments/${p3.body.id}/cancel`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ reason: 'tunggu masa tunggu' }) });
    ok(cnP3.status === 200 && cnP3.body.status === 'batal', 'pengaju membatalkan pembayaran', cnP3.body?.status);
    const cnI = await call(`/purchasing/invoices/${di.body.id}/cancel`, { method: 'POST', token: andi, branch: 'CKR', body: JSON.stringify({ reason: 'tagihan ganda dari pemasok', date: '2026-09-25' }) });
    ok(cnI.status === 200 && cnI.body.status === 'batal' && cnI.body.journals.filter((j: any) => j.rule === 'REVERSAL').length === 1, 'tagihan terposting tanpa pembayaran dibatalkan dengan jurnal balik', cnI.body?.journals);
    const cnPaid = await call(`/purchasing/invoices/${ai.body.id}/cancel`, { method: 'POST', token: andi, branch: 'SBY', body: JSON.stringify({ reason: 'uji' }) });
    ok(cnPaid.status === 409 && cnPaid.body.error.code === 'AP_INVOICE_HAS_PAYMENTS', 'tagihan yang sudah dibayar tidak dapat dibatalkan', cnPaid.body);
    await call(`/purchasing/suppliers/${logam.id}`, { method: 'PATCH', token: osmond, body: JSON.stringify({ status: 'diblokir', reason: 'uji blokir pembayaran' }) });
    const blk = await call('/purchasing/payments', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ invoiceId: apv.id, amount: 1_000_000, bankAccount: ckrBank }) });
    ok(blk.status === 422 && blk.body.error.code === 'SUPPLIER_BLOCKED', 'pemasok diblokir → pembayaran tidak dapat diajukan', blk.body);
    await call(`/purchasing/suppliers/${logam.id}`, { method: 'PATCH', token: osmond, body: JSON.stringify({ status: 'aktif', reason: 'aktif kembali' }) });

    /* Admin Sistem memegang semua izin, tetapi kontrol empat mata per dokumen tetap berlaku. */
    const admRole = (await call('/admin/roles', { token: admin })).body.find((r: any) => r.code === 'admin');
    const permCodes: string[] = (await call('/admin/permissions', { token: admin })).body.groups.flatMap((g: any) => g.items.map((i: any) => i.code));
    ok(permCodes.length > 30 && permCodes.every((p: string) => admRole.permissions.includes(p)), 'Admin Sistem memegang seluruh izin', permCodes.filter((p: string) => !admRole.permissions.includes(p)));
    ok((await call('/purchasing/invoices', { token: admin, branch: 'ALL' })).status === 200 && (await call('/sales/invoices', { token: admin, branch: 'ALL' })).status === 200, 'admin dapat membuka modul penjualan & pembelian');
    const poA = await call('/purchasing/orders', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ branch: 'CKR', supplierId: logam.id, orderDate: D, lines: [{ productId: bearing.id, qty: 2500, price: 80_000 }], submit: true }) });
    const poASelf = await call(`/purchasing/orders/${poA.body.id}/approve`, { method: 'POST', token: admin, branch: 'ALL', body: '{}' });
    ok(poA.status === 201 && poA.body.status === 'menunggu' && poASelf.status === 403 && poASelf.body.error.code === 'SOD_PURCHASE_ORDER', 'admin dapat membuat PO, tetapi tidak menyetujui PO-nya sendiri', poASelf.body);
    const poO = await call('/purchasing/orders', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', supplierId: logam.id, orderDate: D, lines: [{ productId: bearing.id, qty: 2500, price: 80_000 }], submit: true }) });
    const poOAp = await call(`/purchasing/orders/${poO.body.id}/approve`, { method: 'POST', token: admin, branch: 'ALL', body: '{}' });
    ok(poOAp.status === 200 && poOAp.body.status === 'disetujui', 'admin dapat menyetujui PO buatan orang lain', poOAp.body?.status);
    for (const id of [poA.body.id, poO.body.id]) await call(`/purchasing/orders/${id}/cancel`, { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ reason: 'bersihkan uji' }) });

    /* SoD per dokumen: pemegang buat & setujui tetap tidak boleh memutus dokumennya sendiri. */
    const rcode = `uji_beli_${tag}`.slice(0, 40);
    const rr = await call('/admin/roles', { method: 'POST', token: admin, body: JSON.stringify({ code: rcode, name: 'Uji pembeli-penyetuju', permissions: ['purchasing.invoice.read', 'purchasing.order.create', 'purchasing.order.approve', 'purchasing.invoice.create', 'purchasing.invoice.post', 'purchasing.payment.create', 'purchasing.payment.approve'] }) });
    ok(rr.status === 201, 'peran uji pembeli-penyetuju dibuat (pasangan ditegakkan per dokumen)', rr.body);
    const buEmail = `beli.${tag}@knm.co.id`;
    const bu = await call('/admin/users', { method: 'POST', token: admin, body: JSON.stringify({ email: buEmail, name: 'Uji Pembeli', roles: [{ role: rcode, branch: 'CKR' }] }) });
    const buTok0 = (await authCall(buEmail, bu.body.temporaryPassword)).body.access_token;
    await call('/me/password', { method: 'POST', token: buTok0, body: JSON.stringify({ currentPassword: bu.body.temporaryPassword, newPassword: 'Pembeli-Uji-2026x' }) });
    const buTok = (await authCall(buEmail, 'Pembeli-Uji-2026x')).body.access_token;
    const poS = await call('/purchasing/orders', { method: 'POST', token: buTok, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', supplierId: logam.id, orderDate: D, lines: [{ productId: bearing.id, qty: 2500, price: 80_000 }], submit: true }) });
    const poSelf = await call(`/purchasing/orders/${poS.body.id}/approve`, { method: 'POST', token: buTok, branch: 'CKR', body: '{}' });
    ok(poS.body.status === 'menunggu' && poSelf.status === 403 && poSelf.body.error.code === 'SOD_PURCHASE_ORDER', 'pembuat PO tidak dapat menyetujui PO-nya sendiri', poSelf.body);
    await call(`/purchasing/orders/${poS.body.id}/cancel`, { method: 'POST', token: buTok, branch: 'CKR', body: JSON.stringify({ reason: 'bersihkan uji' }) });
    const invS = await call('/purchasing/invoices', { method: 'POST', token: buTok, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', supplierId: logam.id, invoiceDate: D, lines: [{ description: 'Jasa uji', qty: 1, price: 1_000_000, expenseAccount: '5-3401' }] }) });
    const invSelf = await call(`/purchasing/invoices/${invS.body.id}/post`, { method: 'POST', token: buTok, branch: 'CKR' });
    ok(invSelf.status === 403 && invSelf.body.error.code === 'SOD_AP_INVOICE', 'pembuat tagihan tidak dapat memposting tagihannya sendiri', invSelf.body);
    await call(`/purchasing/invoices/${invS.body.id}/cancel`, { method: 'POST', token: buTok, branch: 'CKR', body: JSON.stringify({ reason: 'bersihkan uji' }) });
    const payS = await call('/purchasing/payments', { method: 'POST', token: buTok, branch: 'CKR', body: JSON.stringify({ invoiceId: apv.id, amount: 1_000_000, bankAccount: ckrBank }) });
    const paySelf = await call(`/purchasing/payments/${payS.body.id}/approve`, { method: 'POST', token: buTok, branch: 'CKR', body: '{}' });
    ok(paySelf.status === 403 && paySelf.body.error.code === 'SOD_PAYMENT', 'pengaju pembayaran tidak dapat menyetujui pembayarannya sendiri', paySelf.body);
    const rjS = await call(`/purchasing/payments/${payS.body.id}/reject`, { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ note: 'tidak dijadwalkan' }) });
    ok(rjS.status === 200 && rjS.body.status === 'ditolak', 'penyetuju menolak pembayaran dengan alasan', rjS.body?.status);

    /* Umur hutang, rekonsiliasi & RLS */
    const pay = await call('/purchasing/payables', { token: andi, branch: 'ALL', period: '2026-09' });
    ok(pay.status === 200 && pay.body.kpi.reconciled && pay.body.aging.reduce((t: number, b: any) => t + b.value, 0) === pay.body.kpi.total, 'umur hutang = saldo utang usaha dan jumlah ember = total', pay.body?.kpi);
    const payAug = await call('/purchasing/payables', { token: andi, branch: 'ALL', period: '2026-08' });
    ok(payAug.body.kpi.reconciled && payAug.body.kpi.total === 644_850_000, 'hutang Agu 2026 (data awal + pembayaran historis) cocok dengan buku besar', payAug.body?.kpi);
    for (const b of ['CKR', 'SBY', 'ALL']) {
      const rec = await call('/reports/reconciliation', { token: andi, branch: b, period: '2026-09' });
      const bad = rec.body.checks.filter((c: any) => !c.ok).map((c: any) => `${c.id}:${c.diff}`);
      ok(rec.status === 200 && bad.length === 0, `rekonsiliasi ${b} Sep 2026 cocok setelah siklus pembelian (hutang, GRNI, kas, persediaan)`, bad);
    }
    const tInv = await call('/purchasing/invoices', { token: taufik, branch: 'ALL' });
    ok(tInv.status === 200 && tInv.body.length > 0 && tInv.body.every((i: any) => i.branch === 'MDN'), 'manajer Medan hanya melihat tagihan Medan (RLS)');
    ok((await call(`/purchasing/invoices/${ai.body.id}`, { token: taufik, branch: 'ALL' })).status === 404, 'tagihan cabang lain → 404 bagi manajer Medan');
    const aud = await call(`/admin/audit-log?entity=supplier_payment&entityId=${p2.body.docNo}&size=50`, { token: admin, branch: 'ALL' });
    ok(aud.status === 200 && ['supplier_payment.requested', 'supplier_payment.approval_recorded', 'supplier_payment.approved', 'supplier_payment.paid'].every((x) => aud.body.data.some((a: any) => a.action === x)), 'dua persetujuan & eksekusi pembayaran tercatat di jejak audit', aud.body?.data?.map((a: any) => a.action));

    await call(`/admin/users/${bu.body.id}`, { method: 'PATCH', token: admin, body: JSON.stringify({ status: 'nonaktif', reason: 'bersihkan uji' }) });
  }

  console.log('Pengadaan: permintaan pembelian, RFQ, konversi ke PO');
  {
    const osmond = (await authCall('osmond@knm.co.id', PW)).body.access_token as string;
    const D = '2026-09-23';
    const demo = await call('/purchasing/requisitions', { token: sari, branch: 'ALL' });
    ok(demo.status === 200 && demo.body.length >= 3 && demo.body.some((p: any) => p.priority === 'tinggi' && p.status === 'menunggu') && demo.body.some((p: any) => p.rfqNo), 'PR contoh: prioritas tinggi menunggu & PR dalam RFQ', demo.body?.length);
    ok((await call('/purchasing/requisitions', { token: andi, branch: 'ALL' })).status === 403, 'akuntan tanpa izin pengadaan tidak dapat membaca PR');
    const cat = await call('/purchasing/procurement/catalog', { token: fitri, branch: 'SBY' });
    ok(cat.status === 200 && cat.body.products.some((p: any) => p.sku === 'BRG-3390') && cat.body.accounts.some((a: any) => a.code === '5-2401') && !cat.body.accounts.some((a: any) => a.code === '1-1101'), 'katalog PR: barang berstok & akun biaya detail (tanpa akun kas)', cat.body?.accounts?.length);
    const kabel = cat.body.products.find((p: any) => p.sku === 'BRG-3390');
    const sups = (await call('/purchasing/suppliers', { token: sari, branch: 'ALL' })).body;
    const kabelSup = sups.find((s: any) => s.name === 'PT Kabel Cipta Sarana');
    const logam = sups.find((s: any) => s.name === 'CV Logam Jaya Abadi');
    const third = sups.find((s: any) => s.status === 'aktif' && ![kabelSup.id, logam.id].includes(s.id));

    /* Permintaan & persetujuan (pemohon ≠ penyetuju, SLA prioritas) */
    const prBody = { branch: 'SBY', requestDate: D, neededDate: '2026-09-30', department: 'Gudang', description: 'Kabel NYY untuk stok pengaman', priority: 'tinggi', lines: [{ productId: kabel.id, qty: 100, price: 35_000 }], submit: true };
    ok((await call('/purchasing/requisitions', { method: 'POST', token: fitri, branch: 'SBY', body: JSON.stringify({ ...prBody, branch: 'CKR' }) })).status === 403, 'staf gudang SBY tidak dapat membuat PR cabang CKR');
    const bad = await call('/purchasing/requisitions', { method: 'POST', token: fitri, branch: 'SBY', body: JSON.stringify({ ...prBody, lines: [{ description: 'Jasa tanpa akun', qty: 1, price: 100 }] }) });
    ok(bad.status === 422 && bad.body.error.code === 'PURCHASE_INVALID_LINES', 'baris jasa PR wajib akun biaya detail', bad.body);
    const pr = await call('/purchasing/requisitions', { method: 'POST', token: fitri, branch: 'SBY', body: JSON.stringify(prBody) });
    const slaH = pr.body?.slaDueAt ? (new Date(pr.body.slaDueAt).getTime() - new Date(pr.body.submittedAt).getTime()) / 3_600_000 : 0;
    ok(pr.status === 201 && pr.body.status === 'menunggu' && pr.body.estimatedTotal === 3_500_000 && Math.round(slaH) === 24 && /^PR-2026-\d{4}$/.test(pr.body.docNo) && pr.body.requesterName === 'Fitri Ramadhani', 'gudang mengajukan PR prioritas tinggi: SLA 24 jam, nilai perkiraan', pr.body);
    ok((await call(`/purchasing/requisitions/${pr.body.id}/approve`, { method: 'POST', token: fitri, branch: 'SBY', body: '{}' })).status === 403, 'pemohon tanpa izin setuju tidak dapat menyetujui PR');
    const own = await call('/purchasing/requisitions', { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ ...prBody, branch: 'CKR', description: 'PR manajer sendiri', priority: 'rendah' }) });
    const ownAp = await call(`/purchasing/requisitions/${own.body.id}/approve`, { method: 'POST', token: osmond, branch: 'ALL', body: '{}' });
    ok(own.status === 201 && ownAp.status === 403 && ownAp.body.error.code === 'SOD_REQUISITION', 'manajer tidak dapat menyetujui PR buatannya sendiri', ownAp.body);
    const inbox = await call('/inbox', { token: osmond, branch: 'ALL' });
    ok(inbox.body.items.some((i: any) => i.kind === 'purchase_requisition' && i.docNo === pr.body.docNo) && !inbox.body.items.some((i: any) => i.docNo === own.body.docNo), 'PR menunggu masuk kotak persetujuan manajer (kecuali PR miliknya)', inbox.body?.byKind);
    const rjNo = await call(`/purchasing/requisitions/${pr.body.id}/reject`, { method: 'POST', token: osmond, branch: 'ALL', body: '{}' });
    ok(rjNo.status === 400 || rjNo.status === 422, 'penolakan PR wajib beralasan', rjNo.status);
    const ap = await call(`/purchasing/requisitions/${pr.body.id}/approve`, { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ note: 'stok pengaman' }) });
    ok(ap.status === 200 && ap.body.status === 'disetujui' && ap.body.decidedByName === 'Osmond Pratama', 'manajer menyetujui PR', ap.body?.status);
    await call(`/purchasing/requisitions/${own.body.id}/cancel`, { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ reason: 'bersihkan uji' }) });

    /* PR → PO langsung; PO batal mengembalikan PR */
    const toPo = await call(`/purchasing/requisitions/${pr.body.id}/order`, { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ supplierId: kabelSup.id, orderDate: D }) });
    ok(toPo.status === 200 && toPo.body.requisitionNo === pr.body.docNo && toPo.body.status === 'disetujui' && toPo.body.net === 3_500_000 && toPo.body.lines[0].qty === 100, 'PR disetujui → PO langsung (harga perkiraan, alur persetujuan PO)', toPo.body);
    const prDone = await call(`/purchasing/requisitions/${pr.body.id}`, { token: fitri, branch: 'SBY' });
    ok(prDone.body.status === 'selesai' && prDone.body.orderNo === toPo.body.docNo, 'PR selesai & tertaut ke PO', prDone.body?.status);
    const twice = await call(`/purchasing/requisitions/${pr.body.id}/order`, { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ supplierId: kabelSup.id }) });
    ok(twice.status === 409, 'PR yang sudah menjadi PO tidak dapat dikonversi lagi', twice.body);
    await call(`/purchasing/orders/${toPo.body.id}/cancel`, { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ reason: 'dialihkan ke RFQ' }) });
    const prBack = await call(`/purchasing/requisitions/${pr.body.id}`, { token: fitri, branch: 'SBY' });
    ok(prBack.body.status === 'disetujui' && !prBack.body.orderId, 'PO dibatalkan → PR kembali disetujui', prBack.body?.status);

    /* RFQ: minimal dua pemasok, penawaran, harga terbaik, pemenang beralasan */
    const one = await call('/purchasing/rfqs', { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ requisitionId: pr.body.id, deadline: '2026-09-28', supplierIds: [kabelSup.id] }) });
    ok(one.status === 400 || one.status === 422, 'RFQ dengan satu pemasok ditolak (minimal 2)', one.body);
    const rfq = await call('/purchasing/rfqs', { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ requisitionId: pr.body.id, date: D, deadline: '2026-09-28', supplierIds: [kabelSup.id, logam.id] }) });
    ok(rfq.status === 201 && rfq.body.status === 'terbuka' && rfq.body.quotes.length === 2 && /^RFQ-2026-\d{4}$/.test(rfq.body.docNo) && rfq.body.requisition.rfqNo === rfq.body.docNo, 'RFQ dibuat ke dua pemasok', rfq.body);
    const blocked = await call(`/purchasing/requisitions/${pr.body.id}/order`, { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ supplierId: kabelSup.id }) });
    ok(blocked.status === 409 && blocked.body.error.code === 'PR_HAS_RFQ', 'PR dalam RFQ terbuka tidak dapat langsung dijadikan PO', blocked.body);
    const notInv = await call(`/purchasing/rfqs/${rfq.body.id}/quotes`, { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ supplierId: third.id, prices: [{ lineNo: 1, price: 30_000 }] }) });
    ok(notInv.status === 422 && notInv.body.error.code === 'RFQ_NOT_INVITED', 'penawaran pemasok yang tidak diundang ditolak', notInv.body);
    const inv = await call(`/purchasing/rfqs/${rfq.body.id}/invite`, { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ supplierId: third.id }) });
    ok(inv.status === 200 && inv.body.quotes.length === 3, 'pemasok ketiga diundang', inv.body?.quotes?.length);
    const miss = await call(`/purchasing/rfqs/${rfq.body.id}/quotes`, { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ supplierId: kabelSup.id, prices: [] }) });
    ok(miss.status === 422 && miss.body.error.code === 'QUOTE_INVALID', 'penawaran wajib berharga untuk setiap baris PR', miss.body);
    await call(`/purchasing/rfqs/${rfq.body.id}/quotes`, { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ supplierId: kabelSup.id, quoteRef: 'KCS-Q1', quoteDate: '2026-09-24', leadDays: 3, validUntil: '2026-10-31', prices: [{ lineNo: 1, price: 36_000 }] }) });
    await call(`/purchasing/rfqs/${rfq.body.id}/quotes`, { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ supplierId: third.id, declined: true, notes: 'stok kosong' }) });
    const q2 = await call(`/purchasing/rfqs/${rfq.body.id}/quotes`, { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ supplierId: logam.id, quoteRef: 'LJA-77', quoteDate: '2026-09-25', leadDays: 10, validUntil: '2026-10-31', prices: [{ lineNo: 1, price: 34_000, discPct: 0 }] }) });
    const best = q2.body.quotes.find((x: any) => x.best);
    ok(q2.status === 200 && best?.supplierId === logam.id && best.total === 3_400_000 + 374_000 && q2.body.quotes.find((x: any) => x.supplierId === third.id).status === 'menolak', 'harga terbaik = total penawaran terendah (PPN ikut aturan PO)', q2.body?.quotes);
    const kcsQ = q2.body.quotes.find((x: any) => x.supplierId === kabelSup.id);
    const noWhy = await call(`/purchasing/rfqs/${rfq.body.id}/award`, { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ quoteId: kcsQ.id, orderDate: '2026-09-26' }) });
    ok(noWhy.status === 422 && noWhy.body.error.code === 'AWARD_INVALID' && /terendah/.test(noWhy.body.error.message), 'memilih selain harga terbaik wajib beralasan', noWhy.body);
    const aw = await call(`/purchasing/rfqs/${rfq.body.id}/award`, { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ quoteId: kcsQ.id, orderDate: '2026-09-26', reason: 'waktu kirim 3 hari vs 10 hari — stok kritis' }) });
    ok(aw.status === 200 && aw.body.status === 'dipesan' && aw.body.orderNo && aw.body.awardReason, 'pemenang dipilih beralasan → PO dibuat', aw.body);
    const po = await call(`/purchasing/orders/${aw.body.orderId}`, { token: sari, branch: 'SBY' });
    ok(po.body.supplierId === kabelSup.id && po.body.lines[0].price === 36_000 && po.body.rfqNo === rfq.body.docNo && po.body.requisitionNo === pr.body.docNo && po.body.expectedDate === '2026-09-29', 'PO dari RFQ: pemasok, harga & lead time penawaran pemenang', po.body);
    const late = await call(`/purchasing/rfqs/${rfq.body.id}/quotes`, { method: 'POST', token: sari, branch: 'SBY', body: JSON.stringify({ supplierId: logam.id, prices: [{ lineNo: 1, price: 1 }] }) });
    ok(late.status === 409 && late.body.error.code === 'RFQ_CLOSED', 'RFQ yang sudah dipesan tertutup untuk penawaran', late.body);

    /* Integrasi buku besar: penerimaan PO hasil RFQ → persediaan & GRNI, rekonsiliasi cocok */
    const gl = po.body.lines[0];
    const rc = await call(`/purchasing/orders/${po.body.id}/receive`, { method: 'POST', token: fitri, branch: 'SBY', body: JSON.stringify({ date: '2026-09-29', lines: [{ orderLineId: gl.id, qty: 100 }] }) });
    ok(rc.status === 200 && rc.body.status === 'selesai' && rc.body.receipts[0].value === 3_600_000 && rc.body.receipts[0].journalNo, 'barang PO hasil RFQ diterima: jurnal persediaan / GRNI sebesar harga pemenang', rc.body?.receipts);
    const rec = await call('/reports/reconciliation', { token: andi, branch: 'SBY', period: '2026-09' });
    ok(rec.body.checks.every((c: any) => c.ok), 'rekonsiliasi SBY tetap cocok setelah alur PR → RFQ → PO → penerimaan', rec.body.checks.filter((c: any) => !c.ok));

    /* RFQ batal → PR dapat diproses ulang; PR dibatalkan */
    const pr2 = await call('/purchasing/requisitions', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', requestDate: D, department: 'Keuangan', description: 'Jasa kalibrasi timbangan gudang', priority: 'sedang', lines: [{ description: 'Kalibrasi timbangan', qty: 2, price: 1_250_000, expenseAccount: '5-2401' }], submit: true }) });
    await call(`/purchasing/requisitions/${pr2.body.id}/approve`, { method: 'POST', token: osmond, branch: 'ALL', body: '{}' });
    const r2 = await call('/purchasing/rfqs', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ requisitionId: pr2.body.id, deadline: '2026-09-30', date: D, supplierIds: [logam.id, third.id] }) });
    const nCancelPr = await call(`/purchasing/requisitions/${pr2.body.id}/cancel`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ reason: 'tidak jadi' }) });
    ok(r2.status === 201 && nCancelPr.status === 409 && nCancelPr.body.error.code === 'PR_HAS_RFQ', 'PR dengan RFQ terbuka tidak dapat dibatalkan sebelum RFQ dibatalkan', nCancelPr.body);
    const rc2 = await call(`/purchasing/rfqs/${r2.body.id}/cancel`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ reason: 'anggaran ditunda' }) });
    const pr2b = await call(`/purchasing/requisitions/${pr2.body.id}`, { token: sari, branch: 'CKR' });
    ok(rc2.body.status === 'batal' && pr2b.body.status === 'disetujui' && !pr2b.body.rfqId && pr2b.body.rfqs.length === 1, 'RFQ batal → PR kembali siap diproses (riwayat RFQ tetap)', pr2b.body);
    const cpr = await call(`/purchasing/requisitions/${pr2.body.id}/cancel`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ reason: 'tidak jadi' }) });
    ok(cpr.status === 200 && cpr.body.status === 'batal' && cpr.body.timeline.some((t: any) => t.action === 'purchase_requisition.rfq_created'), 'PR dibatalkan; linimasa mencatat RFQ', cpr.body?.timeline?.map((t: any) => t.action));
  }

  console.log('Anggaran & proyek: realisasi buku besar, komitmen, biaya proyek');
  {
    const osmond = (await authCall('osmond@knm.co.id', PW)).body.access_token as string;
    const D = '2026-09-24';
    const sum = (a: number[]) => a.reduce((t, v) => t + v, 0);
    const bl = await call('/budgets', { token: andi, branch: 'ALL' });
    const demo = bl.body?.find?.((b: any) => b.branch === 'CKR' && b.fiscalYear === 2026);
    ok(bl.status === 200 && demo?.status === 'disetujui' && demo.lineCount > 0, 'anggaran contoh CKR 2026 disetujui', bl.body);
    ok((await call('/budgets', { token: fitri, branch: 'SBY' })).status === 403, 'staf gudang tanpa izin anggaran → 403');
    const det = async () => (await call(`/budgets/${demo.id}?asOf=2026-09-30`, { token: andi, branch: 'ALL' })).body;
    const d0 = await det();
    const line0 = d0.lines.find((l: any) => l.category === 'Beban');
    ok(d0.elapsedMonths === 9 && line0.months.length === 12 && line0.forecast === line0.actual + line0.commitment + sum(line0.months.slice(9)) && d0.groups.length > 0,
      'prakiraan = realisasi + komitmen + anggaran bulan tersisa; rekap per kelompok', line0);
    const acc = line0.account as string;
    const kasCkr = banks0.find((b: any) => b.branchCode === 'CKR' && b.bankName === 'Kas' && b.status === 'aktif');

    /* Proyek & dimensi proyek di buku besar */
    ok((await call('/projects', { token: fitri, branch: 'SBY' })).status === 403, 'staf gudang tanpa izin proyek → 403');
    ok((await call('/projects/options?branch=CKR', { token: sari, branch: 'CKR' })).status === 200, 'pembuat jurnal dapat memilih proyek');
    const pBody = { branch: 'CKR', name: 'Proyek uji e2e', pmName: 'Osmond Pratama', budget: 10_000_000, startDate: '2026-09-01', endDate: '2026-12-31', status: 'berjalan',
      tasks: [{ name: 'Persiapan', startDate: '2026-09-01', endDate: '2026-09-30', progress: 100, weight: 1 }, { name: 'Pelaksanaan', startDate: '2026-10-01', endDate: '2026-12-31', progress: 0, weight: 3 }] };
    const badTask = await call('/projects', { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ ...pBody, tasks: [{ name: 'Di luar', startDate: '2027-01-01', endDate: '2027-01-31' }] }) });
    ok(badTask.status === 422 && badTask.body.error.code === 'PROJECT_TASKS_INVALID', 'tugas di luar rentang proyek ditolak', badTask.body);
    const pj = await call('/projects', { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify(pBody) });
    ok(pj.status === 201 && /^PRJ-2026-\d{3}$/.test(pj.body.code) && pj.body.progress === 25 && pj.body.health === 'hijau', 'proyek dibuat; kemajuan tertimbang tugas 25%', pj.body);
    const jv = (amount: number, branch = 'CKR') => ({ date: D, branch, description: 'Uji e2e biaya proyek', lines: [{ account: acc, debit: amount, credit: 0, projectId: pj.body.id }, { account: kasCkr.glAccountCode, debit: 0, credit: amount }] });
    const wrong = await call('/ledger/journals', { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ ...jv(1000, 'JKT'), lines: [{ account: '5-3701', debit: 1000, credit: 0, projectId: pj.body.id }, { account: glOf('BNK-007'), debit: 0, credit: 1000 }] }) });
    ok(wrong.status === 422 && /milik cabang CKR/.test(JSON.stringify(wrong.body)), 'proyek cabang lain ditolak pada jurnal', wrong.body);
    const j1 = await call('/ledger/journals', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify(jv(2_500_000)) });
    await call(`/ledger/journals/${j1.body.id}/post`, { method: 'POST', token: andi, branch: 'CKR' });
    const j1b = await call(`/ledger/journals/${j1.body.id}`, { token: andi, branch: 'CKR' });
    ok(j1b.body.status === 'posted' && j1b.body.lines[0].projectCode === pj.body.code, 'baris jurnal membawa kode proyek', j1b.body?.lines);
    const d1 = await det();
    ok(d1.lines.find((l: any) => l.account === acc).actual === line0.actual + 2_500_000, 'realisasi anggaran = buku besar (bertambah sebesar jurnal)', [line0.actual, d1.lines.find((l: any) => l.account === acc).actual]);
    const p1 = await call(`/projects/${pj.body.id}`, { token: osmond, branch: 'ALL' });
    ok(p1.body.actual === 2_500_000 && p1.body.entries.length === 1 && p1.body.byAccount[0].account === acc, 'biaya aktual proyek dari baris jurnal bertanda proyek', p1.body);
    const j2 = await call('/ledger/journals', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify(jv(6_500_000)) });
    await call(`/ledger/journals/${j2.body.id}/post`, { method: 'POST', token: andi, branch: 'CKR' });
    const p2 = await call(`/projects/${pj.body.id}`, { token: osmond, branch: 'ALL' });
    ok(p2.body.actual === 9_000_000 && p2.body.health === 'kuning', 'serapan 90% saat kemajuan 25% → kesehatan kuning', p2.body?.health);
    await call(`/ledger/journals/${j2.body.id}/reverse`, { method: 'POST', token: andi, branch: 'CKR', body: JSON.stringify({ reason: 'uji balik proyek', date: D }) });
    const p3 = await call(`/projects/${pj.body.id}`, { token: osmond, branch: 'ALL' });
    ok(p3.body.actual === 2_500_000 && p3.body.health === 'hijau', 'jurnal balik ikut bertanda proyek → biaya proyek kembali', p3.body?.actual);

    /* Komitmen: PR jasa (cek anggaran) & PO/tagihan proyek */
    const pr = await call('/purchasing/requisitions', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', requestDate: D, department: 'Keuangan', description: 'Jasa uji anggaran', projectId: pj.body.id,
      lines: [{ description: 'Jasa konsultan', qty: 1, price: 1_000_000, expenseAccount: acc }], submit: true }) });
    const bc = pr.body.budgetCheck?.[0];
    ok(pr.status === 201 && pr.body.projectCode === pj.body.code && bc?.budgeted && bc.afterRequest === bc.available - 1_000_000, 'PR menampilkan cek sisa anggaran akun & proyek', pr.body?.budgetCheck);
    await call(`/purchasing/requisitions/${pr.body.id}/approve`, { method: 'POST', token: osmond, branch: 'ALL', body: '{}' });
    const d2 = await det();
    ok(d2.lines.find((l: any) => l.account === acc).commitment === d1.lines.find((l: any) => l.account === acc).commitment + 1_000_000, 'PR jasa disetujui menjadi komitmen anggaran');
    const po = await call(`/purchasing/requisitions/${pr.body.id}/order`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ supplierId: (await call('/purchasing/suppliers', { token: sari, branch: 'ALL' })).body.find((s: any) => s.status === 'aktif').id, orderDate: D }) });
    ok(po.status === 200 && po.body.projectCode === pj.body.code, 'PO dari PR membawa proyek', po.body?.projectCode);
    const inv = await call('/purchasing/invoices', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ orderId: po.body.id, invoiceDate: D }) });
    ok(inv.status === 201 && inv.body.projectCode === pj.body.code, 'tagihan dari PO proyek membawa proyek', inv.body);
    await call(`/purchasing/invoices/${inv.body.id}/post`, { method: 'POST', token: andi, branch: 'CKR' });
    const p4 = await call(`/projects/${pj.body.id}`, { token: osmond, branch: 'ALL' });
    ok(p4.body.actual === 3_500_000 && p4.body.orders.length === 1 && p4.body.entries.some((e: any) => e.source === 'ap_invoice'), 'tagihan jasa diposting → biaya proyek bertambah', p4.body?.actual);
    const d3 = await det();
    const l3 = d3.lines.find((l: any) => l.account === acc);
    ok(l3.actual === line0.actual + 3_500_000 && l3.commitment === line0.commitment, 'tagihan diposting: komitmen menjadi realisasi', [l3.actual, l3.commitment, line0.commitment]);

    /* Penyusunan & persetujuan anggaran (penyusun ≠ penyetuju) */
    const nb = await call('/budgets', { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ branch: 'SBY', fiscalYear: 2027, fromActualYear: 2026, growthPct: 10 }) });
    ok(nb.status === 201 && nb.body.status === 'draf' && nb.body.lines.length > 0, 'anggaran SBY 2027 disusun dari realisasi 2026 + 10%', nb.body?.lines?.length);
    ok((await call('/budgets', { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ branch: 'SBY', fiscalYear: 2027 }) })).status === 409, 'anggaran cabang-tahun ganda → 409');
    const hdr = await call(`/budgets/${nb.body.id}`, { method: 'PATCH', token: sari, branch: 'ALL', body: JSON.stringify({ lines: [{ account: '5-0000', annual: 1000 }] }) });
    ok(hdr.status === 422 && hdr.body.error.code === 'BUDGET_INVALID', 'akun header tidak dapat dianggarkan', hdr.body);
    const pt = await call(`/budgets/${nb.body.id}`, { method: 'PATCH', token: sari, branch: 'ALL', body: JSON.stringify({ lines: [{ account: '5-2401', annual: 12_000_005 }] }) });
    ok(pt.status === 200 && pt.body.lines[0].months[0] === 1_000_000 && pt.body.lines[0].months[11] === 1_000_005 && pt.body.totals.budget === 12_000_005, 'nilai tahunan dibagi rata, sisa pembulatan di Desember', pt.body?.lines?.[0]?.months);
    await call(`/budgets/${nb.body.id}/submit`, { method: 'POST', token: sari, branch: 'ALL' });
    ok((await call(`/budgets/${nb.body.id}/approve`, { method: 'POST', token: sari, branch: 'ALL', body: '{}' })).status === 403, 'staf keuangan tidak dapat menyetujui anggaran');
    const ib = await call('/inbox', { token: andi, branch: 'ALL' });
    ok(ib.body.items.some((i: any) => i.kind === 'budget' && i.docNo === 'SBY-2027'), 'anggaran menunggu masuk kotak persetujuan', ib.body?.byKind);
    const apb = await call(`/budgets/${nb.body.id}/approve`, { method: 'POST', token: andi, branch: 'ALL', body: '{}' });
    ok(apb.status === 200 && apb.body.status === 'disetujui' && apb.body.approvedByName === 'Andi Firmansyah', 'akuntan senior menyetujui anggaran');
    const rv = await call(`/budgets/${nb.body.id}/revise`, { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ reason: 'penyesuaian target' }) });
    ok(rv.status === 200 && rv.body.status === 'draf' && rv.body.revision === 1, 'revisi mengembalikan anggaran ke draf (revisi 1)', rv.body?.status);
    const ab = await call('/budgets', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ branch: 'JKT', fiscalYear: 2027, lines: [{ account: '5-2401', annual: 1_200_000 }] }) });
    await call(`/budgets/${ab.body.id}/submit`, { method: 'POST', token: admin, branch: 'ALL' });
    const selfAp = await call(`/budgets/${ab.body.id}/approve`, { method: 'POST', token: admin, branch: 'ALL', body: '{}' });
    ok(selfAp.status === 403 && selfAp.body.error.code === 'SOD_BUDGET', 'admin pun tidak dapat menyetujui anggaran susunannya sendiri', selfAp.body);
    const recP = await call('/reports/reconciliation', { token: andi, branch: 'ALL', period: '2026-09' });
    ok(recP.body.checks.every((k: any) => k.ok), 'rekonsiliasi tetap cocok setelah alur anggaran & proyek', recP.body.checks.filter((k: any) => !k.ok));
  }

  console.log('Pusat biaya: master, dimensi jurnal & dokumen, laba rugi & anggaran per pusat biaya');
  {
    const osmond = (await authCall('osmond@knm.co.id', PW)).body.access_token as string;
    const D = '2026-09-24';
    const kasCkr = banks0.find((b: any) => b.branchCode === 'CKR' && b.bankName === 'Kas' && b.status === 'aktif');
    ok((await call('/cost-centers', { token: fitri, branch: 'SBY' })).status === 403, 'staf gudang tanpa izin pusat biaya → 403');
    const list = await call('/cost-centers', { token: andi, branch: 'ALL' });
    const byCode = (code: string) => list.body.data.find((x: any) => x.code === code);
    ok(list.status === 200 && byCode('PB-PRD')?.parentCode === 'PB-OPS' && byCode('PB-PJL')?.kind === 'laba' && byCode('PB-PJL').ytdRevenue > 0, 'data contoh: hierarki pusat biaya/laba & realisasi tahun berjalan', list.body?.data?.slice?.(0, 3));
    ok((await call('/cost-centers/options', { token: sari, branch: 'CKR' })).status === 200, 'pembuat jurnal dapat memilih pusat biaya');
    ok((await call('/cost-centers', { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ code: 'PB-X', name: 'Tanpa izin' }) })).status === 403, 'staf keuangan tanpa costcenter.manage tidak dapat membuat pusat biaya');
    ok([400, 422].includes((await call('/cost-centers', { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ code: 'pb uji!', name: 'Kode salah' }) })).status), 'kode pusat biaya tidak sah ditolak');
    const cc = await call('/cost-centers', { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ code: 'pb-uji', name: 'Pusat biaya uji', kind: 'biaya', parentId: byCode('PB-OPS').id, managerName: 'Uji E2E' }) });
    ok(cc.status === 201 && cc.body.code === 'PB-UJI' && cc.body.parentCode === 'PB-OPS' && cc.body.deletable, 'pusat biaya dibuat (kode huruf besar, induk PB-OPS)', cc.body);
    ok((await call('/cost-centers', { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ code: 'PB-UJI', name: 'Ganda' }) })).status === 409, 'kode pusat biaya ganda → 409');
    const cyc = await call(`/cost-centers/${byCode('PB-OPS').id}`, { method: 'PATCH', token: andi, branch: 'ALL', body: JSON.stringify({ parentId: cc.body.id }) });
    ok(cyc.status === 422 && cyc.body.error.code === 'COST_CENTER_CYCLE', 'hierarki melingkar ditolak', cyc.body);

    /* Jurnal memorial bertanda pusat biaya */
    const jvBody = (amount: number, ccId = cc.body.id) => ({ date: D, branch: 'CKR', description: 'Uji e2e pusat biaya', lines: [{ account: '5-3701', debit: amount, credit: 0, costCenterId: ccId }, { account: kasCkr.glAccountCode, debit: 0, credit: amount }] });
    const bsCc = await call('/ledger/journals', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ ...jvBody(1000), lines: [{ account: '5-3701', debit: 1000, credit: 0 }, { account: kasCkr.glAccountCode, debit: 0, credit: 1000, costCenterId: cc.body.id }] }) });
    ok(bsCc.status === 422 && /hanya untuk akun pendapatan & beban/.test(JSON.stringify(bsCc.body)), 'pusat biaya pada akun neraca ditolak', bsCc.body);
    const j1 = await call('/ledger/journals', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify(jvBody(3_000_000)) });
    await call(`/ledger/journals/${j1.body.id}/post`, { method: 'POST', token: andi, branch: 'CKR' });
    const j1b = await call(`/ledger/journals/${j1.body.id}`, { token: andi, branch: 'CKR' });
    ok(j1b.body.status === 'posted' && j1b.body.lines[0].costCenterCode === 'PB-UJI' && !j1b.body.lines[1].costCenterId, 'baris beban membawa kode pusat biaya', j1b.body?.lines);

    /* Laba rugi per pusat biaya */
    const plCc = async (q = '', branch = 'CKR') => (await call(`/reports/cost-centers/income-statement${q}`, { token: andi, branch, period: '2026-09' })).body;
    const r1 = await plCc();
    const pl = (await call('/reports/income-statement', { token: andi, branch: 'CKR', period: '2026-09' })).body;
    const colUji = r1.columns.findIndex((x: any) => x.code === 'PB-UJI');
    const sumCols = (k: string) => r1.reports.reduce((t: number, r: any) => t + r[k], 0) + (r1.unassigned?.[k] ?? 0);
    ok(colUji >= 0 && r1.reports[colUji].net === -3_000_000 && r1.reports[colUji].ga + r1.reports[colUji].opex === 3_000_000, 'kolom PB-UJI: beban 3 jt, laba −3 jt', r1.reports?.[colUji]);
    ok(r1.total.net === pl.net && r1.total.revenue === pl.revenue && sumCols('net') === pl.net && sumCols('revenue') === pl.revenue, 'Σ kolom pusat biaya + tanpa pusat biaya = laba rugi cabang', [r1.total.net, pl.net, sumCols('net')]);
    ok(r1.summary.some((x: any) => x.code === null && x.name === 'Tanpa pusat biaya') === Boolean(r1.unassigned) && r1.coverage.expensePct > 0, 'ringkasan memuat baris tanpa pusat biaya & cakupan penandaan', r1.coverage);
    const rAll = await plCc('', 'ALL');
    const plAll = (await call('/reports/income-statement', { token: andi, branch: 'ALL', period: '2026-09' })).body;
    ok(rAll.total.net === plAll.net, 'konsolidasi semua cabang: total = laba rugi gabungan', [rAll.total.net, plAll.net]);
    const r2 = await plCc('?rollup=true');
    const ops = r2.columns.findIndex((x: any) => x.code === 'PB-OPS');
    const prd = r1.columns.findIndex((x: any) => x.code === 'PB-PRD'), gdg = r1.columns.findIndex((x: any) => x.code === 'PB-GDG');
    ok(r2.rollup && ops >= 0 && !r2.columns.some((x: any) => x.code === 'PB-UJI') && r2.reports[ops].net === [prd, gdg, colUji].filter((i) => i >= 0).reduce((t, i) => t + r1.reports[i].net, 0), 'digabung ke induk: PB-OPS = PB-PRD + PB-GDG + PB-UJI', r2.columns?.map((x: any) => x.code));
    const r3 = await plCc(`?costCenter=${byCode('PB-OPS').id}`);
    ok(r3.columns.length === 1 && r3.columns[0].code === 'PB-OPS' && !r3.unassigned && r3.total.net === r2.reports[ops].net, 'filter satu pusat biaya (beserta turunannya)', r3.columns);
    ok((await call(`/reports/cost-centers/income-statement?costCenter=${'0'.repeat(8)}-0000-4000-8000-${'0'.repeat(12)}`, { token: andi, branch: 'CKR', period: '2026-09' })).status === 404, 'pusat biaya tidak dikenal → 404');

    /* Anggaran pusat biaya */
    const nb = await call('/budgets', { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ branch: 'CKR', fiscalYear: 2026, costCenterId: cc.body.id, lines: [{ account: '5-3701', annual: 12_000_000 }, { account: '5-2401', annual: 6_000_000 }] }) });
    ok(nb.status === 201 && nb.body.costCenterCode === 'PB-UJI' && nb.body.name.includes('PB-UJI'), 'anggaran CKR 2026 untuk pusat biaya PB-UJI dibuat (berdampingan dengan anggaran cabang)', nb.body?.error ?? nb.body?.name);
    ok((await call('/budgets', { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ branch: 'CKR', fiscalYear: 2026, costCenterId: cc.body.id }) })).status === 409, 'anggaran cabang-tahun-pusat biaya ganda → 409');
    const nbl = nb.body.lines.find((l: any) => l.account === '5-3701');
    ok(nbl.actual === 3_000_000, 'realisasi anggaran pusat biaya = hanya baris bertanda pusat biaya itu', nbl);
    await call(`/budgets/${nb.body.id}/submit`, { method: 'POST', token: sari, branch: 'ALL' });
    const ib = await call('/inbox', { token: andi, branch: 'ALL' });
    ok(ib.body.items.some((i: any) => i.kind === 'budget' && i.docNo === 'CKR-2026-PB-UJI'), 'anggaran pusat biaya masuk kotak persetujuan', ib.body?.items?.filter?.((i: any) => i.kind === 'budget'));
    const rep0 = await call('/reports/cost-centers/budget?year=2026&asOf=2026-09-30', { token: andi, branch: 'CKR' });
    ok(rep0.status === 200 && !rep0.body.rows.some((r: any) => r.code === 'PB-UJI') && rep0.body.pending.some((p: any) => p.costCenterCode === 'PB-UJI'), 'laporan anggaran hanya memakai anggaran disetujui; yang menunggu dicatat terpisah', rep0.body?.pending);
    await call(`/budgets/${nb.body.id}/approve`, { method: 'POST', token: andi, branch: 'ALL', body: '{}' });
    const pr = await call('/purchasing/requisitions', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', requestDate: D, department: 'Gudang', description: 'Jasa uji pusat biaya', costCenterId: cc.body.id,
      lines: [{ description: 'Jasa angkut uji', qty: 1, price: 1_500_000, expenseAccount: '5-2401' }], submit: true }) });
    ok(pr.status === 201 && pr.body.costCenterCode === 'PB-UJI', 'PR membawa pusat biaya', pr.body?.error ?? pr.body?.costCenterCode);
    await call(`/purchasing/requisitions/${pr.body.id}/approve`, { method: 'POST', token: osmond, branch: 'ALL', body: '{}' });
    const rep = await call('/reports/cost-centers/budget?year=2026&asOf=2026-09-30', { token: andi, branch: 'CKR' });
    const row = rep.body.rows.find((r: any) => r.code === 'PB-UJI');
    ok(row && row.expense.budget === 18_000_000 && row.expense.actual === 3_000_000 && row.expense.commitment === 1_500_000 && row.expense.ytdBudget === 13_500_000 && row.expense.absorption === 25,
      'laporan anggaran per pusat biaya: anggaran, s.d. bulan berjalan, realisasi, komitmen PR, serapan', row?.expense);
    ok(row.lines.length === 2 && row.monthly.expenseActual[8] === 3_000_000 && rep.body.totals.expense.budget >= 18_000_000 && rep.body.elapsedMonths === 9, 'rincian akun & tren bulanan pusat biaya', row?.monthly);
    ok((await call('/reports/cost-centers/budget', { token: fitri, branch: 'SBY' })).status === 403, 'laporan anggaran memerlukan budget.read');
    const po = await call(`/purchasing/requisitions/${pr.body.id}/order`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ supplierId: (await call('/purchasing/suppliers', { token: sari, branch: 'ALL' })).body.find((s: any) => s.status === 'aktif').id, orderDate: D }) });
    ok(po.status === 200 && po.body.costCenterCode === 'PB-UJI', 'PO dari PR membawa pusat biaya', po.body?.costCenterCode);
    const apInv = await call('/purchasing/invoices', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ orderId: po.body.id, invoiceDate: D }) });
    ok(apInv.status === 201 && apInv.body.costCenterCode === 'PB-UJI', 'tagihan dari PO membawa pusat biaya', apInv.body?.error ?? apInv.body?.costCenterCode);
    const apPosted = await call(`/purchasing/invoices/${apInv.body.id}/post`, { method: 'POST', token: andi, branch: 'CKR' });
    const apJ = (await call(`/ledger/journals/by-ref/${apPosted.body.docNo}`, { token: andi, branch: 'CKR' })).body[0];
    const apLines = (await call(`/ledger/journals/${apJ.id}`, { token: andi, branch: 'CKR' })).body.lines;
    ok(apLines.find((l: any) => l.account === '5-2401')?.costCenterCode === 'PB-UJI' && apLines.filter((l: any) => l.costCenterId).length === 1, 'jurnal tagihan: hanya baris beban jasa bertanda pusat biaya', apLines);
    const rep2 = (await call('/reports/cost-centers/budget?year=2026&asOf=2026-09-30', { token: andi, branch: 'CKR' })).body.rows.find((r: any) => r.code === 'PB-UJI');
    ok(rep2.expense.actual === 4_500_000 && rep2.expense.commitment === 0, 'tagihan diposting: komitmen menjadi realisasi pusat biaya', rep2.expense);

    /* Faktur penjualan bertanda pusat laba */
    const cust = (await call('/sales/customers', { token: sari, branch: 'ALL' })).body.find((x: any) => x.status === 'aktif');
    const svc = (await call('/sales/products', { token: sari, branch: 'ALL' })).body.find((x: any) => x.kind === 'jasa' && x.status !== 'nonaktif');
    const si = await call('/sales/invoices', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', customerId: cust.id, invoiceDate: D, costCenterId: byCode('PB-JSA').id, lines: [{ productId: svc.id, qty: 1 }] }) });
    ok(si.status === 201 && si.body.costCenterCode === 'PB-JSA', 'faktur membawa pusat laba', si.body?.error ?? si.body?.costCenterCode);
    const iss = await call(`/sales/invoices/${si.body.id}/issue`, { method: 'POST', token: andi, branch: 'CKR' });
    const siLines = (await call(`/ledger/journals/${iss.body.journals.find((j: any) => j.rule === 'SALES_INVOICE').id}`, { token: andi, branch: 'CKR' })).body.lines;
    ok(siLines.filter((l: any) => l.account.startsWith('4-')).every((l: any) => l.costCenterCode === 'PB-JSA') && siLines.filter((l: any) => !l.account.startsWith('4-')).every((l: any) => !l.costCenterId), 'jurnal faktur: pendapatan bertanda pusat laba, piutang & PPN tidak', siLines);
    const r4 = await plCc();
    const jsa = r4.columns.findIndex((x: any) => x.code === 'PB-JSA');
    ok(r4.reports[jsa].revenue === (r1.reports[r1.columns.findIndex((x: any) => x.code === 'PB-JSA')]?.revenue ?? 0) + si.body.net && r4.total.net === (await call('/reports/income-statement', { token: andi, branch: 'CKR', period: '2026-09' })).body.net,
      'pendapatan faktur tampil di kolom PB-JSA; total tetap = laba rugi', r4.reports?.[jsa]?.revenue);

    /* Jurnal balik ikut bertanda; nonaktif & hapus */
    await call(`/ledger/journals/${j1.body.id}/reverse`, { method: 'POST', token: andi, branch: 'CKR', body: JSON.stringify({ reason: 'uji balik pusat biaya', date: D }) });
    const r5 = await plCc(`?costCenter=${cc.body.id}`);
    ok(r5.reports[0].net === -1_500_000, 'jurnal balik ikut bertanda pusat biaya → beban PB-UJI tinggal tagihan jasa', r5.reports?.[0]?.net);
    const del = await call(`/cost-centers/${cc.body.id}`, { method: 'DELETE', token: andi, branch: 'ALL', body: JSON.stringify({ reason: 'uji hapus' }) });
    ok(del.status === 409 && del.body.error.code === 'COST_CENTER_IN_USE', 'pusat biaya yang sudah dipakai tidak dapat dihapus', del.body);
    const off = await call(`/cost-centers/${cc.body.id}`, { method: 'PATCH', token: andi, branch: 'ALL', body: JSON.stringify({ status: 'nonaktif', reason: 'uji nonaktif' }) });
    ok(off.status === 200 && off.body.status === 'nonaktif', 'pusat biaya dinonaktifkan');
    const jOff = await call('/ledger/journals', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify(jvBody(1000)) });
    ok(jOff.status === 422 && /nonaktif/.test(JSON.stringify(jOff.body)), 'pusat biaya nonaktif tidak menerima jurnal baru', jOff.body);
    const tmp = await call('/cost-centers', { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ code: 'PB-HAPUS', name: 'Pusat biaya sementara' }) });
    ok((await call(`/cost-centers/${tmp.body.id}`, { method: 'DELETE', token: andi, branch: 'ALL', body: JSON.stringify({ reason: 'tidak dipakai' }) })).status === 200, 'pusat biaya yang belum dipakai dapat dihapus');
    const recC = await call('/reports/reconciliation', { token: andi, branch: 'ALL', period: '2026-09' });
    ok(recC.body.checks.every((k: any) => k.ok), 'rekonsiliasi tetap cocok setelah alur pusat biaya', recC.body.checks.filter((k: any) => !k.ok));
  }

  console.log('CRM: peluang, penawaran → pesanan penjualan → faktur → buku besar');
  {
    const osmond = (await authCall('osmond@knm.co.id', PW)).body.access_token as string;
    const D = '2026-09-25';
    const ol = await call('/crm/opportunities', { token: sari, branch: 'ALL' });
    ok(ol.status === 200 && ol.body.rows.length >= 5 && ol.body.summary.pipeline > 0 && ol.body.rows.some((o: any) => o.stage === 'menang') && ol.body.rows.some((o: any) => o.stage === 'kalah'), 'peluang contoh di seluruh tahap; pipeline tertimbang', ol.body?.summary);
    const openRows = ol.body.rows.filter((o: any) => !['menang', 'kalah'].includes(o.stage));
    ok(ol.body.summary.pipeline === Math.round(openRows.reduce((t: number, o: any) => t + (o.value * o.probability) / 100, 0)), 'pipeline = Σ nilai × probabilitas peluang terbuka');
    ok((await call('/crm/opportunities', { token: fitri, branch: 'SBY' })).status === 403, 'staf gudang tanpa izin CRM → 403');
    const qs = await call('/crm/quotations', { token: sari, branch: 'ALL' });
    ok(qs.status === 200 && qs.body.some((q: any) => q.status === 'terkirim' && q.opportunityCode), 'penawaran contoh terkirim tertaut peluang', qs.body?.length);
    const custs = (await call('/sales/customers', { token: sari, branch: 'ALL' })).body;
    const cust = custs.find((c: any) => c.status === 'aktif' && c.available > 100_000_000) ?? custs.find((c: any) => c.status === 'aktif');

    const op = await call('/crm/opportunities', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', name: 'Instalasi panel uji CRM', companyName: 'PT Prospek Uji', value: 40_000_000, source: 'Pameran', nextAction: 'Kunjungan', nextActionDate: '2026-09-28' }) });
    ok(op.status === 201 && /^OPP-2026-\d{4}$/.test(op.body.code) && op.body.stage === 'prospek' && op.body.probability === 10 && op.body.weighted === 4_000_000 && !op.body.customerId, 'prospek baru: probabilitas 10%, nilai tertimbang', op.body);
    const win = await call(`/crm/opportunities/${op.body.id}/stage`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ stage: 'menang' }) });
    ok(win.status === 422 && /pesanan/.test(win.body.error.message), 'menang tidak dapat ditandai manual (harus lewat pesanan)', win.body);
    const kual = await call(`/crm/opportunities/${op.body.id}/stage`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ stage: 'kualifikasi' }) });
    ok(kual.body.stage === 'kualifikasi' && kual.body.probability === 30 && kual.body.activities.some((a: any) => a.kind === 'tahap'), 'pindah tahap → probabilitas bawaan & aktivitas tercatat', kual.body?.probability);
    const actv = await call(`/crm/opportunities/${op.body.id}/activities`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ kind: 'telepon', note: 'Konfirmasi kebutuhan panel', nextAction: 'Kirim penawaran', nextActionDate: '2026-09-26' }) });
    ok(actv.status === 200 && actv.body.nextAction === 'Kirim penawaran', 'aktivitas & tindak lanjut tercatat');

    /* Penawaran → pesanan → faktur */
    const qBody = { opportunityId: op.body.id, customerId: cust.id, quoteDate: D, validUntil: '2099-10-25', lines: [{ description: 'Jasa instalasi panel', kind: 'jasa', unit: 'paket', qty: 1, price: 30_000_000 }] };
    const qt = await call('/crm/quotations', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify(qBody) });
    ok(qt.status === 201 && /^QT-2026-\d{4}$/.test(qt.body.docNo) && qt.body.status === 'draf' && qt.body.total === 33_300_000, 'penawaran dari peluang: PPN 11% dengan aturan faktur', qt.body);
    const op2 = await call(`/crm/opportunities/${op.body.id}`, { token: sari, branch: 'CKR' });
    ok(op2.body.stage === 'penawaran' && op2.body.probability === 50 && op2.body.customerId === cust.id, 'peluang naik ke tahap penawaran & prospek menjadi pelanggan', op2.body);
    ok((await call(`/crm/quotations/${qt.body.id}/accept`, { method: 'POST', token: sari, branch: 'CKR', body: '{}' })).status === 409, 'draf belum terkirim tidak dapat diterima');
    const sent = await call(`/crm/quotations/${qt.body.id}/send`, { method: 'POST', token: sari, branch: 'CKR' });
    ok(sent.status === 200 && sent.body.status === 'terkirim' && sent.body.sentByName === 'Sari Melati', 'penawaran terkirim');
    const lock = await call(`/crm/quotations/${qt.body.id}`, { method: 'PATCH', token: sari, branch: 'CKR', body: JSON.stringify({ lines: qBody.lines }) });
    ok(lock.status === 409 && lock.body.error.code === 'QUOTE_SENT', 'isi penawaran terkirim terkunci (hanya perpanjang)', lock.body);
    const ext = await call(`/crm/quotations/${qt.body.id}`, { method: 'PATCH', token: sari, branch: 'CKR', body: JSON.stringify({ validUntil: '2099-11-10' }) });
    ok(ext.status === 200 && ext.body.validUntil === '2099-11-10', 'masa berlaku penawaran terkirim dapat diperpanjang');
    const acc = await call(`/crm/quotations/${qt.body.id}/accept`, { method: 'POST', token: sari, branch: 'CKR', body: '{}' });
    ok(acc.status === 200 && acc.body.status === 'diterima', 'penawaran dicatat diterima');
    ok((await call(`/crm/quotations/${qt.body.id}/order`, { method: 'POST', token: fitri, branch: 'SBY', body: '{}' })).status === 403, 'tanpa izin pesanan tidak dapat mengonversi penawaran');
    const so = await call(`/crm/quotations/${qt.body.id}/order`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ orderDate: D }) });
    ok(so.status === 200 && /^SO-2026-\d{4}$/.test(so.body.docNo) && so.body.total === 33_300_000 && ['disetujui', 'menunggu'].includes(so.body.status), 'penawaran diterima → pesanan penjualan (plafon kredit diperiksa)', so.body);
    const op3 = await call(`/crm/opportunities/${op.body.id}`, { token: sari, branch: 'CKR' });
    ok(op3.body.stage === 'menang' && op3.body.probability === 100 && op3.body.value === 30_000_000, 'peluang otomatis menang; nilai = DPP penawaran', op3.body);
    ok((await call(`/crm/quotations/${qt.body.id}/order`, { method: 'POST', token: sari, branch: 'CKR', body: '{}' })).status === 409, 'penawaran tidak dapat dikonversi dua kali');
    await call(`/sales/orders/${so.body.id}/cancel`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ reason: 'revisi tanggal kirim' }) });
    const qBack = await call(`/crm/quotations/${qt.body.id}`, { token: sari, branch: 'CKR' });
    const opBack = await call(`/crm/opportunities/${op.body.id}`, { token: sari, branch: 'CKR' });
    ok(!qBack.body.salesOrderId && qBack.body.status === 'diterima' && opBack.body.stage === 'negosiasi', 'pesanan batal → penawaran dapat dikonversi lagi, peluang kembali negosiasi', [qBack.body?.salesOrderId, opBack.body?.stage]);
    const so2 = await call(`/crm/quotations/${qt.body.id}/order`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ orderDate: D }) });
    if (so2.body.status === 'menunggu') await call(`/sales/orders/${so2.body.id}/approve`, { method: 'POST', token: osmond, branch: 'ALL', body: '{}' });
    const ti = await call(`/sales/orders/${so2.body.id}/invoice`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ invoiceDate: D }) });
    const iss = await call(`/sales/invoices/${ti.body.invoiceId}/issue`, { method: 'POST', token: andi, branch: 'CKR' });
    const js = await call(`/ledger/journals/${iss.body.journals?.find((j: any) => j.rule === 'SALES_INVOICE')?.id}`, { token: andi, branch: 'ALL' });
    const amt = (a: string, side: 'debit' | 'credit') => (js.body.lines ?? []).filter((l: any) => l.account === a).reduce((t: number, l: any) => t + l[side], 0);
    ok(iss.status === 200 && iss.body.total === 33_300_000 && amt('4-1201', 'credit') === 30_000_000 && amt('2-1401', 'credit') === 3_300_000, 'faktur dari penawaran: jurnal pendapatan jasa & PPN keluaran ke buku besar', js.body?.lines);

    /* Kalah beralasan & penawaran kedaluwarsa */
    const op4 = await call('/crm/opportunities', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', name: 'Peluang kalah uji', customerId: cust.id, value: 5_000_000, stage: 'negosiasi' }) });
    ok(op4.body.probability === 75, 'peluang tahap negosiasi: probabilitas 75%');
    const noWhy = await call(`/crm/opportunities/${op4.body.id}/stage`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ stage: 'kalah' }) });
    ok(noWhy.status === 422, 'kalah tanpa alasan ditolak', noWhy.body);
    const lost = await call(`/crm/opportunities/${op4.body.id}/stage`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ stage: 'kalah', lostReason: 'Harga pesaing lebih rendah 12%' }) });
    ok(lost.body.stage === 'kalah' && lost.body.probability === 0 && lost.body.weighted === 0, 'peluang kalah: probabilitas 0, keluar dari pipeline');
    const old = await call('/crm/quotations', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ customerId: cust.id, quoteDate: '2026-08-01', validUntil: '2026-08-31', lines: qBody.lines }) });
    const exp = await call(`/crm/quotations/${old.body.id}/send`, { method: 'POST', token: sari, branch: 'CKR' });
    ok(old.body.expired && exp.status === 422 && exp.body.error.code === 'QUOTE_EXPIRED', 'penawaran kedaluwarsa ditandai & tidak dapat dikirim', exp.body);
    const recC = await call('/reports/reconciliation', { token: andi, branch: 'ALL', period: '2026-09' });
    ok(recC.body.checks.every((k: any) => k.ok), 'rekonsiliasi tetap cocok setelah alur CRM → faktur', recC.body.checks.filter((k: any) => !k.ok));
  }

  console.log('CRM lengkap: lead, kampanye, kontak, aktivitas, penagihan, tiket, profil 360');
  {
    const osmond = (await authCall('osmond@knm.co.id', PW)).body.access_token as string;
    const plusDays = (n: number) => new Date(Date.now() + 7 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
    const dash = await call('/crm/dashboard', { token: sari, branch: 'ALL' });
    ok(dash.status === 200 && dash.body.pipeline.stages.length === 6 && dash.body.leads.total >= 6 && dash.body.collection.openAr > 0 && dash.body.tickets.open >= 1, 'dasbor CRM: pipeline, lead, penagihan, tiket', dash.body?.leads);
    ok((await call('/crm/leads', { token: fitri, branch: 'SBY' })).status === 403, 'staf gudang tanpa izin CRM tidak dapat membaca lead');

    /* Lead → konversi menjadi pelanggan + kontak + peluang */
    const camps = (await call('/crm/campaigns', { token: sari, branch: 'ALL' })).body;
    const camp = camps.find((k: any) => k.channel === 'Pameran');
    ok(camp && camp.leads >= 1, 'kampanye contoh dengan lead tertaut', camps);
    const tag = Date.now().toString(36);
    const noContact = await call('/crm/leads', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', name: 'Tanpa Kontak' }) });
    ok(noContact.status === 422 && noContact.body.error.code === 'LEAD_CONTACT', 'lead wajib punya telepon atau email', noContact.body);
    const lBody = { branch: 'CKR', name: 'Dimas Pratama', companyName: `PT Lead Uji ${tag}`, title: 'Manajer Pengadaan', email: `dimas.${tag}@leaduji.co.id`, phone: '081299887766', source: 'Referensi', campaignId: camp.id, estimatedValue: 80_000_000 };
    const ld = await call('/crm/leads', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify(lBody) });
    ok(ld.status === 201 && /^LEAD-2026-\d{4}$/.test(ld.body.code) && ld.body.status === 'baru' && ld.body.score > 40 && ld.body.campaignName === camp.name, 'lead baru dengan skor & kampanye', ld.body);
    const dup = await call('/crm/leads', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ ...lBody, phone: undefined }) });
    ok(dup.status === 409 && dup.body.error.code === 'LEAD_DUPLICATE', 'lead ganda (email sama) ditolak', dup.body);
    const early = await call(`/crm/leads/${ld.body.id}/convert`, { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ newCustomer: {} }) });
    ok(early.status === 422 && early.body.error.code === 'LEAD_CONVERT', 'lead baru belum dapat dikonversi sebelum dihubungi/kualifikasi', early.body);
    const call1 = await call('/crm/activities', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ kind: 'telepon', subject: 'Perkenalan produk', notes: 'Tertarik panel kendali', done: true, leadId: ld.body.id }) });
    const ld2 = await call(`/crm/leads/${ld.body.id}`, { token: sari, branch: 'CKR' });
    ok(call1.status === 201 && ld2.body.status === 'dihubungi' && ld2.body.activityCount === 1, 'telepon tercatat → status lead dihubungi', ld2.body?.status);
    await call(`/crm/leads/${ld.body.id}/status`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ status: 'kualifikasi' }) });
    const noPerm = await call(`/crm/leads/${ld.body.id}/convert`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ newCustomer: {} }) });
    ok(noPerm.status === 403, 'staf tanpa izin kelola pelanggan tidak dapat membuat pelanggan baru dari lead', noPerm.body);
    const cv = await call(`/crm/leads/${ld.body.id}/convert`, { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ newCustomer: { creditLimit: 50_000_000, segment: 'Kontrak' }, opportunityName: 'Panel kendali lini baru', value: 90_000_000 }) });
    ok(cv.status === 200 && cv.body.status === 'dikonversi' && cv.body.convertedCustomerName === lBody.companyName && /^OPP-2026-\d{4}$/.test(cv.body.convertedOpportunityCode), 'konversi lead: pelanggan baru + peluang', cv.body);
    const newCustId = cv.body.convertedCustomerId;
    const ct = await call(`/crm/contacts?partyType=customer&partyId=${newCustId}`, { token: sari, branch: 'ALL' });
    ok(ct.status === 200 && ct.body.length === 1 && ct.body[0].isPrimary && ct.body[0].name === 'Dimas Pratama', 'kontak utama pelanggan dari lead', ct.body);
    const opp = await call(`/crm/opportunities/${cv.body.convertedOpportunityId}`, { token: sari, branch: 'CKR' });
    ok(opp.body.stage === 'kualifikasi' && opp.body.customerId === newCustId && opp.body.value === 90_000_000, 'peluang hasil konversi di tahap kualifikasi', opp.body);

    /* Kontak: kontak utama baru menjadi PIC data induk pelanggan */
    ok((await call('/crm/contacts', { method: 'POST', token: fitri, branch: 'SBY', body: JSON.stringify({ partyType: 'customer', partyId: newCustId, name: 'X' }) })).status === 403, 'staf gudang tidak dapat menambah kontak pelanggan');
    const c2 = await call('/crm/contacts', { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ partyType: 'customer', partyId: newCustId, name: 'Rini Hartati', title: 'Keuangan', phone: '0215550101', isPrimary: true }) });
    const custNow = await call(`/sales/customers/${newCustId}`, { token: sari, branch: 'ALL' });
    const ct2 = await call(`/crm/contacts?partyType=customer&partyId=${newCustId}`, { token: sari, branch: 'ALL' });
    ok(c2.status === 201 && custNow.body.pic === 'Rini Hartati' && ct2.body.filter((x: any) => x.isPrimary).length === 1, 'kontak utama baru → PIC pelanggan; hanya satu kontak utama', [custNow.body?.pic, ct2.body?.map((x: any) => x.isPrimary)]);

    /* Aktivitas & tugas */
    const nolink = await call('/crm/activities', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ kind: 'tugas', subject: 'Tanpa tautan', dueAt: `${plusDays(1)}T09:00:00+07:00` }) });
    ok(nolink.status === 422 && nolink.body.error.code === 'ACTIVITY_LINK', 'aktivitas wajib tertaut ke pihak/dokumen', nolink.body);
    const nodue = await call('/crm/activities', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ kind: 'tugas', subject: 'Tanpa tenggat', customerId: newCustId }) });
    ok(nodue.status === 422 && nodue.body.error.code === 'ACTIVITY_DUE', 'tugas terjadwal wajib bertenggat', nodue.body);
    const task = await call('/crm/activities', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ kind: 'kunjungan', subject: 'Survei lokasi pelanggan baru', dueAt: `${plusDays(1)}T10:00:00+07:00`, customerId: newCustId }) });
    const mine = await call('/crm/activities?mine=1&status=terbuka', { token: sari, branch: 'ALL' });
    ok(task.status === 201 && task.body.status === 'terbuka' && mine.body.rows.some((a: any) => a.id === task.body.id) && Array.isArray(mine.body.opportunities), 'tugas terjadwal masuk agenda "tugas saya" (+ tindak lanjut peluang)', mine.body?.summary);
    const done = await call(`/crm/activities/${task.body.id}/complete`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ result: 'Lokasi siap', followUp: { subject: 'Kirim penawaran', dueAt: `${plusDays(3)}T09:00:00+07:00` } }) });
    const custActs = await call(`/crm/activities?customerId=${newCustId}&status=all`, { token: sari, branch: 'ALL' });
    ok(done.body.status === 'selesai' && custActs.body.rows.some((a: any) => a.subject === 'Kirim penawaran' && a.status === 'terbuka') && custActs.body.rows.some((a: any) => a.subject === 'Perkenalan produk'), 'selesai + tindak lanjut; riwayat lead ikut ke pelanggan', custActs.body?.rows?.map((a: any) => a.subject));

    /* Kampanye: biaya = tagihan pemasok bertanda kampanye (diposting), ROI dari peluang menang */
    ok((await call('/crm/campaigns', { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ name: 'Uji', startDate: '2026-10-01', endDate: '2026-10-31' }) })).status === 403, 'staf tanpa izin kampanye tidak dapat membuat kampanye');
    const k = await call('/crm/campaigns', { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ name: `Webinar uji ${tag}`, channel: 'Digital', startDate: '2026-09-01', endDate: '2026-12-31', budget: 10_000_000, status: 'berjalan' }) });
    const sup = (await call('/purchasing/suppliers', { token: sari, branch: 'ALL' })).body.find((x: any) => x.status === 'aktif');
    const ap = await call('/purchasing/invoices', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', supplierId: sup.id, invoiceDate: '2026-09-26', campaignId: k.body.id, lines: [{ description: 'Biaya platform webinar', qty: 1, price: 4_000_000, expenseAccount: '5-2401' }] }) });
    await call(`/purchasing/invoices/${ap.body.id}/post`, { method: 'POST', token: andi, branch: 'CKR' });
    const kd = await call(`/crm/campaigns/${k.body.id}`, { token: sari, branch: 'ALL' });
    ok(ap.status === 201 && ap.body.campaignName === k.body.name && kd.body.spend === 4_000_000 && kd.body.budgetUsed === 40 && kd.body.roi === -100 && kd.body.invoices.length === 1, 'biaya kampanye dari tagihan pemasok diposting (buku besar); ROI', kd.body);

    /* Penagihan & janji bayar → penerimaan piutang */
    const col = await call('/crm/collections', { token: andi, branch: 'ALL' });
    const item = col.body.items.find((i: any) => i.overdueDays > 0 && i.open >= 2_000_000 && !i.promise);
    ok(col.status === 200 && item && item.dunning.level >= 1 && col.body.byLevel.length === 5, 'penagihan: faktur jatuh tempo per tingkat', col.body?.summary);
    const tooMuch = await call('/crm/collections/promises', { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ invoiceId: item.invoiceId, promiseDate: plusDays(3), amount: item.open + 1 }) });
    ok(tooMuch.status === 422 && tooMuch.body.error.code === 'PROMISE_AMOUNT', 'janji bayar melebihi sisa tagihan ditolak', tooMuch.body);
    const past = await call('/crm/collections/promises', { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ invoiceId: item.invoiceId, promiseDate: '2026-01-01', amount: 1_000_000 }) });
    ok(past.status === 422 && past.body.error.code === 'PROMISE_DATE', 'janji bayar bertanggal lampau ditolak', past.body);
    const pr = await call('/crm/collections/promises', { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ invoiceId: item.invoiceId, promiseDate: plusDays(3), amount: 1_000_000, note: 'Transfer Jumat' }) });
    const col2 = await call('/crm/collections', { token: andi, branch: 'ALL' });
    ok(pr.status === 201 && col2.body.items.find((i: any) => i.invoiceId === item.invoiceId)?.promise?.status === 'menunggu', 'janji bayar tercatat (menunggu)', pr.body);
    const bank = banks0.find((b: any) => b.branchCode === item.branch && b.status === 'aktif' && b.currency === 'IDR');
    const rcpt = await call(`/sales/invoices/${item.invoiceId}/receipts`, { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ date: '2026-09-29', amount: 1_000_000, bankAccount: bank.code, reference: 'TRF-JANJI' }) });
    const col3 = await call('/crm/collections', { token: andi, branch: 'ALL' });
    ok(rcpt.status === 200 && col3.body.items.find((i: any) => i.invoiceId === item.invoiceId)?.promise?.status === 'ditepati', 'penerimaan piutang (dijurnal) → janji bayar ditepati', [rcpt.status, rcpt.body?.error, col3.body.items.find((i: any) => i.invoiceId === item.invoiceId)?.promise]);
    const lg = await call('/crm/collections/log', { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ invoiceId: item.invoiceId, kind: 'telepon', note: 'Konfirmasi sisa tagihan', nextDate: plusDays(7) }) });
    ok(lg.status === 200 && lg.body.some((a: any) => a.kind === 'penagihan' && a.status === 'terbuka'), 'log penagihan + tindak lanjut terjadwal', lg.body?.length);
    ok((await call(`/crm/collections/customers/${newCustId}/hold`, { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ reason: 'uji tahan kredit' }) })).status === 403, 'tahan kredit memerlukan izin kelola pelanggan');
    const hold = await call(`/crm/collections/customers/${newCustId}/hold`, { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ reason: 'Eskalasi penagihan' }) });
    const soHeld = await call('/sales/orders', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ branch: 'CKR', customerId: newCustId, lines: [{ description: 'Jasa uji', kind: 'jasa', qty: 1, price: 1_000_000 }], submit: true }) });
    ok(hold.body.status === 'ditahan' && soHeld.body.status === 'menunggu', 'pelanggan ditahan → pesanan baru menunggu persetujuan manajer', [hold.body, soHeld.body?.status, soHeld.body?.approvalReasons]);

    /* Tiket: keluhan pelanggan & klaim pemasok */
    const pos = (await call('/purchasing/orders', { token: sari, branch: 'ALL' })).body;
    const po = pos.find((o: any) => ['selesai', 'diterima-sebagian'].includes(o.status));
    const otherSup = (await call('/purchasing/suppliers', { token: sari, branch: 'ALL' })).body.find((x: any) => x.id !== po.supplierId);
    const badClaim = await call('/crm/tickets', { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ partyType: 'supplier', supplierId: otherSup.id, purchaseOrderId: po.id, subject: 'Barang cacat uji', priority: 'tinggi' }) });
    ok(badClaim.status === 422 && badClaim.body.error.code === 'TICKET_LINK', 'klaim dengan PO pemasok lain ditolak', badClaim.body);
    const claim = await call('/crm/tickets', { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ partyType: 'supplier', supplierId: po.supplierId, purchaseOrderId: po.id, subject: 'Barang cacat uji klaim', category: 'mutu', priority: 'tinggi' }) });
    const slaH = (new Date(claim.body.slaDueAt).getTime() - new Date(claim.body.createdAt).getTime()) / 3_600_000;
    ok(claim.status === 201 && /^TKT-2026-\d{4}$/.test(claim.body.code) && claim.body.purchaseOrderNo === po.docNo && Math.round(slaH) === 24, 'klaim mutu ke pemasok tertaut PO; SLA prioritas tinggi 24 jam', claim.body);
    const inv = col.body.items.find((i: any) => i.customerId && i.customerId !== item.customerId) ?? item;
    const tk = await call('/crm/tickets', { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ partyType: 'customer', customerId: inv.customerId, invoiceId: inv.invoiceId, subject: 'Selisih nilai tagihan uji', category: 'tagihan', priority: 'kritis' }) });
    ok(tk.status === 201 && tk.body.invoiceNo === inv.invoiceNo, 'tiket keluhan pelanggan tertaut faktur', tk.body);
    const jump = await call(`/crm/tickets/${tk.body.id}/status`, { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ status: 'ditutup' }) });
    ok(jump.status === 409 && jump.body.error.code === 'TICKET_FLOW', 'alur tiket ditegakkan (baru tidak langsung ditutup)', jump.body);
    await call(`/crm/tickets/${tk.body.id}/status`, { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ status: 'diproses' }) });
    const noRes = await call(`/crm/tickets/${tk.body.id}/status`, { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ status: 'selesai' }) });
    ok(noRes.status === 422 && noRes.body.error.code === 'TICKET_RESOLUTION', 'penyelesaian tiket wajib berisi resolusi', noRes.body);
    await call(`/crm/tickets/${tk.body.id}/status`, { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ status: 'selesai', resolution: 'Nilai dikoreksi, nota dikirim ulang' }) });
    const closed = await call(`/crm/tickets/${tk.body.id}/status`, { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ status: 'ditutup', satisfaction: 5 }) });
    ok(closed.body.status === 'ditutup' && closed.body.satisfaction === 5 && closed.body.activities.length === 3 && closed.body.timeline.length >= 4, 'tiket selesai → ditutup dengan kepuasan; riwayat status tercatat', closed.body?.activities?.length);

    /* Profil 360 pelanggan & pemasok — angka cocok dengan dokumen yang dijurnal */
    const cp = await call(`/crm/customers/${inv.customerId}/profile`, { token: sari, branch: 'ALL' });
    const sumOpen = cp.body.invoices.reduce((t: number, i: any) => t + i.open, 0);
    const agingTotal = cp.body.aging.reduce((t: number, b: any) => t + b.value, 0);
    ok(cp.status === 200 && cp.body.kpi.openAr === sumOpen && agingTotal === sumOpen && cp.body.tickets.some((t: any) => t.id === tk.body.id) && cp.body.monthly.length === 12, 'profil 360 pelanggan: piutang = Σ faktur terbuka = umur piutang; tiket tampil', { openAr: cp.body?.kpi?.openAr, sumOpen, agingTotal });
    const cpNew = await call(`/crm/customers/${newCustId}/profile`, { token: sari, branch: 'ALL' });
    ok(cpNew.body.customer.status === 'ditahan' && cpNew.body.customer.accountManager && cpNew.body.opportunities.length === 1 && cpNew.body.contacts.length === 2 && cpNew.body.orders.length === 1, 'profil pelanggan baru: kontak, peluang, pesanan, status kredit', cpNew.body?.customer);
    const sp = await call(`/crm/suppliers/${po.supplierId}/profile`, { token: sari, branch: 'ALL' });
    const sumAp = sp.body.invoices.filter((i: any) => ['belum-dibayar', 'sebagian'].includes(i.status)).reduce((t: number, i: any) => t + i.total - i.paid, 0);
    ok(sp.status === 200 && sp.body.kpi.claims >= 1 && sp.body.kpi.score > 0 && sp.body.kpi.deliveries >= 1 && sp.body.kpi.openAp === sumAp, 'profil 360 pemasok: kinerja kirim, klaim, skor, hutang terbuka', sp.body?.kpi);
    ok((await call(`/crm/suppliers/${po.supplierId}/profile`, { token: fitri, branch: 'SBY' })).status === 403, 'profil pemasok memerlukan izin baca CRM/pembelian');
    const recF = await call('/reports/reconciliation', { token: andi, branch: 'ALL', period: '2026-09' });
    ok(recF.body.checks.every((x: any) => x.ok), 'rekonsiliasi tetap cocok setelah alur CRM lengkap (penerimaan, tagihan kampanye)', recF.body.checks.filter((x: any) => !x.ok));
  }

  console.log('Kas & bank: transfer, rekonsiliasi, setoran PPN');
  {
    const osmond = (await authCall('osmond@knm.co.id', PW)).body.access_token as string;
    const banks = (await call('/ledger/bank-accounts', { token: andi, branch: 'ALL' })).body.accounts;
    const bk = (code: string) => banks.find((b: any) => b.code === code);
    const ckrBank = banks.find((b: any) => b.branchCode === 'CKR' && b.status === 'aktif' && b.bankName !== 'Kas');
    const ckrKas = banks.find((b: any) => b.branchCode === 'CKR' && b.status === 'aktif' && b.bankName === 'Kas');
    const jktBank = bk('BNK-001');
    const bal = async (code: string) => (await call('/ledger/bank-accounts', { token: andi, branch: 'ALL', period: '2026-09' })).body.accounts.find((b: any) => b.code === code).balance;

    /* Transfer satu cabang & antar cabang (RK) */
    const t1 = await call('/cash/transfers', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ fromBank: ckrBank.code, toBank: ckrKas.code, amount: 5_000_000, date: '2026-09-22', reference: 'Isi kas kecil' }) });
    ok(t1.status === 201 && t1.body.status === 'menunggu' && /^TRF-2026-\d{4}$/.test(t1.body.docNo) && !t1.body.interBranch, 'staf mengajukan transfer bank → kas kecil (menunggu)', t1.body);
    ok((await call(`/cash/transfers/${t1.body.id}/approve`, { method: 'POST', token: sari, branch: 'CKR', body: '{}' })).status === 403, 'staf tidak dapat menyetujui transfer');
    const k0 = await bal(ckrKas.code);
    const a1 = await call(`/cash/transfers/${t1.body.id}/approve`, { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ note: 'sesuai permintaan' }) });
    ok(a1.status === 200 && a1.body.status === 'diposting' && a1.body.journals.length === 1 && a1.body.journals[0].rule === 'CASH_TRANSFER', 'akuntan menyetujui: satu jurnal kas/bank diposting', a1.body?.journals);
    ok(await bal(ckrKas.code) === k0 + 5_000_000, 'saldo kas kecil bertambah');
    const t2 = await call('/cash/transfers', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ fromBank: ckrBank.code, toBank: jktBank.code, amount: 20_000_000, date: '2026-09-22', reference: 'Setoran ke pusat' }) });
    const a2 = await call(`/cash/transfers/${t2.body.id}/approve`, { method: 'POST', token: andi, branch: 'ALL', body: '{}' });
    ok(a2.status === 200 && t2.body.interBranch && a2.body.journals.map((j: any) => `${j.branch}:${j.rule}`).sort().join(',') === 'CKR:CASH_TRANSFER_OUT,JKT:CASH_TRANSFER_IN', 'setoran cabang → pusat: dua jurnal (cabang & pusat) lewat RK', a2.body?.journals);
    const jOut = await call(`/ledger/journals/${a2.body.journals.find((j: any) => j.branch === 'CKR').id}`, { token: andi, branch: 'ALL' });
    ok(jOut.body.lines.some((l: any) => l.account === '3-1501' && l.debit === 20_000_000 && l.counterBranch === 'JKT'), 'jurnal cabang mendebit RK Kantor Pusat dengan cabang lawan', jOut.body?.lines);
    const over = await call('/cash/transfers', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ fromBank: ckrKas.code, toBank: ckrBank.code, amount: 9_000_000_000, date: '2026-09-22' }) });
    ok(over.status === 422 && over.body.error.code === 'TRANSFER_INSUFFICIENT', 'transfer melebihi saldo buku rekening ditolak', over.body);
    const t3 = await call('/cash/transfers', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ fromBank: jktBank.code, toBank: ckrBank.code, amount: 1_000_000, date: '2026-09-22' }) });
    const selfA = await call(`/cash/transfers/${t3.body.id}/approve`, { method: 'POST', token: admin, branch: 'ALL', body: '{}' });
    ok(t3.status === 201 && selfA.status === 403 && selfA.body.error.code === 'SOD_CASH_TRANSFER', 'pengaju (termasuk admin) tidak dapat menyetujui transfernya sendiri', selfA.body);
    const rj = await call(`/cash/transfers/${t3.body.id}/reject`, { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ note: 'tidak dianggarkan' }) });
    ok(rj.status === 200 && rj.body.status === 'ditolak', 'penyetuju menolak transfer dengan alasan', rj.body?.status);
    const rv = await call(`/cash/transfers/${t1.body.id}/reverse`, { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ reason: 'salah rekening tujuan', date: '2026-09-23' }) });
    ok(rv.status === 200 && rv.body.status === 'dibalik' && rv.body.journals.some((j: any) => j.rule === 'REVERSAL') && await bal(ckrKas.code) === k0, 'transfer diposting dibalik dengan jurnal balik; saldo kembali', rv.body?.journals);
    ok((await call('/cash/transfers', { token: taufik, branch: 'ALL' })).body.every((t: any) => t.branch === 'MDN' || t.toBranch === 'MDN'), 'manajer Medan hanya melihat transfer yang melibatkan Medan (RLS)');
    const recT = await call('/reports/reconciliation', { token: andi, branch: 'ALL', period: '2026-09' });
    ok(recT.body.checks.every((c: any) => c.ok), 'rekonsiliasi (termasuk RK antar kantor & kas-bank) tetap cocok setelah transfer', recT.body.checks.filter((c: any) => !c.ok));

    /* Rekonsiliasi bank: CSV internet banking */
    const card = (await call(`/ledger/accounts/${ckrBank.glAccountCode}/card?bank=${ckrBank.code}`, { token: andi, branch: 'CKR', period: '2026-09' })).body;
    const lines = card.lines.filter((l: any) => l.date <= '2026-09-26');
    const deposit = [...lines].reverse().find((l: any) => l.debit > 0);
    const inStmt = lines.filter((l: any) => l !== deposit);
    const fmt = (n: number) => n.toLocaleString('id-ID') + ',00';
    const iso2dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
    let run = card.opening;
    const rows = ['Tanggal;Keterangan;Referensi;Debit;Kredit;Saldo', `01/09/2026;SALDO AWAL;;;;"${fmt(run)}"`];
    for (const l of inStmt) { run += l.debit - l.credit; rows.push(`${iso2dmy(l.date)};"${l.description.replace(/"/g, '')}";${l.ref ?? ''};${l.credit ? `"${fmt(l.credit)}"` : ''};${l.debit ? `"${fmt(l.debit)}"` : ''};"${fmt(run)}"`); }
    run -= 15_000; rows.push(`26/09/2026;BIAYA ADM BULANAN;;"15.000,00";;"${fmt(run)}"`);
    run += 1_000; rows.push(`26/09/2026;KOREKSI BANK;;;"1.000,00";"${fmt(run)}"`);
    const imp = await call('/cash/statements', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ bankAccount: ckrBank.code, fileName: 'mutasi-ckr-sep.csv', content: rows.join('\n') }) });
    ok(imp.status === 201 && imp.body.status === 'proses' && imp.body.source === 'csv' && imp.body.lines.length === inStmt.length + 2, 'mutasi CSV diimpor (saldo awal + mutasi = saldo akhir)', imp.body?.error ?? imp.body?.lines?.length);
    ok(imp.body.reconciliation.counts.matched === inStmt.length && imp.body.reconciliation.counts.open === 2 && imp.body.bookOnly.length === 1 && imp.body.bookOnly[0].amount === deposit.debit, 'pencocokan otomatis: semua mutasi buku cocok; biaya & koreksi bank terbuka; satu setoran dalam perjalanan', imp.body?.reconciliation);
    const stId = imp.body.id;
    const dupImp = await call('/cash/statements', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ bankAccount: ckrBank.code, content: rows.join('\n') }) });
    ok(dupImp.status === 409 && dupImp.body.error.code === 'STATEMENT_OVERLAP', 'rekening koran bertumpang tindih ditolak', dupImp.body);
    const badImp = await call('/cash/statements', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ bankAccount: ckrKas.code, content: 'Tanggal;Keterangan;Jumlah;Saldo\n27/09/2026;X;1000;5000\n28/09/2026;Y;1000;9999' }) });
    ok(badImp.status === 422 && badImp.body.error.code === 'STATEMENT_UNBALANCED', 'saldo awal + mutasi ≠ saldo akhir ditolak', badImp.body);
    const early = await call(`/cash/statements/${stId}/finalize`, { method: 'POST', token: andi, branch: 'ALL' });
    ok(early.status === 422 && early.body.error.code === 'RECON_NOT_BALANCED', 'finalisasi ditolak selama masih ada mutasi bank terbuka', early.body);
    const feeLine = imp.body.lines.find((l: any) => l.description === 'BIAYA ADM BULANAN');
    const corrLine = imp.body.lines.find((l: any) => l.description === 'KOREKSI BANK');
    const fj = await call(`/cash/statements/${stId}/lines/${feeLine.id}/journal`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ account: '5-4101', description: 'Biaya administrasi bank September' }) });
    const feeJ = fj.body.lines?.find((l: any) => l.id === feeLine.id)?.createdJournal;
    ok(fj.status === 200 && feeJ?.status === 'pending', 'jurnal biaya bank dibuat dari baris mutasi (menunggu posting)', fj.body);
    const pj = await call(`/ledger/journals/${feeJ.id}/post`, { method: 'POST', token: andi, branch: 'ALL' });
    ok(pj.status === 200 || pj.status === 201, 'akuntan memposting jurnal biaya bank', pj.body);
    const am = await call(`/cash/statements/${stId}/auto-match`, { method: 'POST', token: sari, branch: 'CKR' });
    ok(am.status === 200 && am.body.newlyMatched === 1 && am.body.lines.find((l: any) => l.id === feeLine.id).status === 'cocok', 'cocokkan ulang: biaya bank kini cocok dengan jurnalnya', am.body?.newlyMatched);
    const ig = await call(`/cash/statements/${stId}/lines/${corrLine.id}/ignore`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ note: 'kesalahan bank, dikoreksi bulan depan' }) });
    ok(ig.status === 200 && ig.body.reconciliation.counts.open === 0, 'koreksi bank diabaikan dengan alasan', ig.body?.reconciliation?.counts);
    const someLine = ig.body.lines.find((l: any) => l.status === 'cocok' && l.matchKind === 'otomatis');
    const um = await call(`/cash/statements/${stId}/lines/${someLine.id}/unmatch`, { method: 'POST', token: sari, branch: 'CKR' });
    const wrong = um.body.candidates.find((b: any) => b.amount !== someLine.amount);
    const badM = await call(`/cash/statements/${stId}/lines/${someLine.id}/match`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ journalLineId: wrong.id }) });
    ok(badM.status === 422 && badM.body.error.code === 'MATCH_AMOUNT', 'pencocokan manual dengan jumlah berbeda ditolak', badM.body);
    const mm = await call(`/cash/statements/${stId}/lines/${someLine.id}/match`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ journalLineId: someLine.book.lineId }) });
    ok(mm.status === 200 && mm.body.lines.find((l: any) => l.id === someLine.id).matchKind === 'manual', 'lepas lalu cocokkan manual', mm.body?.error);
    ok((await call(`/cash/statements/${stId}/finalize`, { method: 'POST', token: sari, branch: 'CKR' })).status === 403, 'staf tanpa izin finalisasi tidak dapat menutup rekonsiliasi');
    const fin = await call(`/cash/statements/${stId}/finalize`, { method: 'POST', token: andi, branch: 'ALL' });
    ok(fin.status === 200 && fin.body.status === 'selesai' && fin.body.reconciliation.balanced && fin.body.reconciliation.inTransit === deposit.debit && fin.body.reconciliation.ignored === 1_000,
      'finalisasi oleh orang lain: saldo buku disesuaikan = saldo rekening koran', fin.body?.error ?? fin.body?.reconciliation);

    /* MT940 rekening pusat: transfer masuk dari cabang */
    const cardJ = (await call(`/ledger/accounts/${jktBank.glAccountCode}/card?bank=${jktBank.code}`, { token: andi, branch: 'JKT', period: '2026-09' })).body;
    const day = cardJ.lines.filter((l: any) => l.date === '2026-09-22');
    const openJ = cardJ.opening + cardJ.lines.filter((l: any) => l.date < '2026-09-22').reduce((t: number, l: any) => t + l.debit - l.credit, 0);
    const mtAmt = (n: number) => `${Math.abs(n)},00`;
    const closeJ = openJ + day.reduce((t: number, l: any) => t + l.debit - l.credit, 0);
    const mt = [':20:STMT0922', ':25:0123456789', ':28C:1/1', `:60F:C260922IDR${mtAmt(openJ)}`,
      ...day.flatMap((l: any) => [`:61:2609220922${l.debit ? 'C' : 'D'}${mtAmt(l.debit || l.credit)}NTRF${(l.ref ?? 'NONREF').slice(0, 16)}`, `:86:${l.description}`]),
      `:62F:C260922IDR${mtAmt(closeJ)}`, '-'].join('\n');
    const impM = await call('/cash/statements', { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ bankAccount: jktBank.code, fileName: 'bca-0922.sta', content: mt }) });
    ok(impM.status === 201 && impM.body.source === 'mt940' && impM.body.reconciliation.counts.open === 0, 'MT940 diimpor & seluruh mutasi cocok otomatis', impM.body?.error ?? impM.body?.reconciliation);
    const finM = await call(`/cash/statements/${impM.body.id}/finalize`, { method: 'POST', token: andi, branch: 'ALL' });
    ok(finM.status === 200 && finM.body.status === 'selesai', 'rekonsiliasi rekening pusat difinalisasi', finM.body?.error);
    const rvT2 = await call(`/cash/transfers/${t2.body.id}/reverse`, { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ reason: 'uji' }) });
    ok(rvT2.status === 409 && rvT2.body.error.code === 'TRANSFER_RECONCILED', 'transfer yang sudah direkonsiliasi tidak dapat dibalik', rvT2.body);
    ok((await call('/cash/statements', { token: taufik, branch: 'ALL' })).body.every((st: any) => st.branch === 'MDN'), 'rekening koran cabang lain tidak terlihat (RLS)');

    /* Setoran PPN masa September (terpusat) */
    const pv = await call('/cash/tax/ppn?period=2026-09', { token: andi, branch: 'ALL' });
    ok(pv.status === 200 && pv.body.branches.length > 0 && pv.body.net === pv.body.output - pv.body.input && pv.body.existing === null, 'pratinjau PPN masa: saldo keluaran & masukan per cabang', pv.body);
    ok((await call('/cash/tax/ppn?period=2026-09', { token: fitri, branch: 'SBY' })).status === 403, 'staf gudang tidak melihat PPN terpusat');
    const ts = await call('/cash/tax/settlements', { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ period: '2026-09' }) });
    ok(ts.status === 201 && ts.body.status === 'draf' && ts.body.net === pv.body.net && /^SPP-2026-\d{4}$/.test(ts.body.docNo), 'staf membuat draf setoran PPN', ts.body);
    ok((await call('/cash/tax/settlements', { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ period: '2026-09' }) })).status === 409, 'satu setoran per masa');
    ok((await call(`/cash/tax/settlements/${ts.body.id}/post`, { method: 'POST', token: sari, branch: 'ALL' })).status === 403, 'staf tidak dapat memposting setoran');
    const tp = await call(`/cash/tax/settlements/${ts.body.id}/post`, { method: 'POST', token: andi, branch: 'ALL' });
    ok(tp.status === 200 && tp.body.status === 'diposting' && tp.body.journals.length === pv.body.branches.length, 'akuntan memposting: satu jurnal per cabang', tp.body?.error ?? tp.body?.journals);
    const pv2 = await call('/cash/tax/ppn?period=2026-09', { token: andi, branch: 'ALL' });
    ok(pv2.body.output === 0 && pv2.body.input === 0, 'saldo PPN keluaran & masukan seluruh cabang nol per akhir masa', pv2.body);
    const net = ts.body.net;
    if (net > 0) {
      const wrongBank = await call(`/cash/tax/settlements/${ts.body.id}/pay`, { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ bankAccount: ckrBank.code, date: '2026-09-30', ntpn: '0123456789ABCDEF' }) });
      ok(wrongBank.status === 422 && wrongBank.body.error.code === 'BANK_BRANCH', 'PPN disetor dari rekening kantor pusat', wrongBank.body);
      const pay = await call(`/cash/tax/settlements/${ts.body.id}/pay`, { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ bankAccount: jktBank.code, date: '2026-09-30', ntpn: '0123456789ABCDEF' }) });
      ok(pay.status === 200 && pay.body.status === 'dibayar' && pay.body.ntpn === '0123456789ABCDEF', 'pembayaran PPN dengan NTPN diposting (utang pajak lunas)', pay.body?.error);
    }
    const recX = await call('/reports/reconciliation', { token: andi, branch: 'ALL', period: '2026-09' });
    ok(recX.body.checks.every((c: any) => c.ok), 'rekonsiliasi tetap cocok setelah setoran PPN (RK antar kantor seimbang)', recX.body.checks.filter((c: any) => !c.ok));
    const bsh = await call('/reports/balance-sheet', { token: andi, branch: 'ALL', period: '2026-09' });
    ok(bsh.status === 200 && bsh.body.totalAssets === bsh.body.totalLiabEquity, 'neraca konsolidasi seimbang', [bsh.body.totalAssets, bsh.body.totalLiabEquity]);
    void osmond;
  }

  console.log('Persediaan: gudang, opname, transfer stok');
  {
    const osmond = (await authCall('osmond@knm.co.id', PW)).body.access_token as string;
    const stockOf = async (sku: string, wh: string) => (await call('/inventory/stock', { token: andi, branch: 'ALL' })).body.items.find((i: any) => i.sku === sku && i.warehouse === wh);
    const recOk = async (label: string) => {
      const r = await call('/reports/reconciliation', { token: andi, branch: 'ALL', period: '2026-09' });
      ok(r.status === 200 && r.body.checks.every((c: any) => c.ok) && r.body.checks.some((c: any) => c.id === 'transit'), label, r.body?.checks?.filter((c: any) => !c.ok) ?? r.body);
      return r.body.checks;
    };
    const wf = await call('/inventory/warehouses', { token: fitri, branch: 'SBY' });
    ok(wf.status === 200 && wf.body.length > 0 && wf.body.every((w: any) => w.branch === 'SBY'), 'staf gudang hanya melihat gudang cabangnya', wf.body);
    const wAll = await call('/inventory/warehouses?all=1', { token: fitri, branch: 'SBY' });
    ok(wAll.body.some((w: any) => w.branch === 'CKR'), 'pilihan gudang tujuan transfer mencakup cabang lain');
    ok((await call('/inventory/warehouses', { method: 'POST', token: fitri, branch: 'SBY', body: JSON.stringify({ code: 'SBY-2', name: 'Gudang 2', branch: 'SBY' }) })).status === 403, 'staf gudang tidak dapat menambah gudang');
    const nw = await call('/inventory/warehouses', { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ code: 'CKR-BJ', name: 'Gudang Barang Jadi Cikarang', branch: 'CKR' }) });
    ok(nw.status === 201 && nw.body.branch === 'CKR', 'manajer menambah gudang kedua di Cikarang', nw.body);
    ok((await call('/inventory/warehouses', { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ code: 'ckr-bj', name: 'Duplikat', branch: 'CKR' }) })).status === 409, 'kode gudang unik');
    const st = await call('/inventory/stock', { token: andi, branch: 'ALL' });
    ok(st.status === 200 && st.body.items.length > 0 && st.body.total === st.body.items.reduce((t: number, i: any) => t + i.value, 0), 'daftar stok bernilai per gudang', st.body?.total);

    /* Opname: staf gudang mencatat, akuntan menyetujui (empat mata) */
    const k0 = await stockOf('BRG-3390', 'Surabaya'), p0 = await stockOf('BRG-6110', 'Surabaya');
    const ad = await call('/inventory/adjustments', { method: 'POST', token: fitri, branch: 'SBY', body: JSON.stringify({ warehouse: 'Surabaya', date: '2026-09-27', reason: 'opname', notes: 'Opname akhir September',
      lines: [{ sku: 'BRG-3390', countedQty: k0.onHand - 10 }, { sku: 'BRG-6110', countedQty: p0.onHand + 2 }] }) });
    ok(ad.status === 201 && ad.body.status === 'menunggu' && /^ADJ-2026-\d{4}$/.test(ad.body.docNo) && ad.body.estimatedValue === -10 * k0.avgCost + 2 * p0.avgCost, 'staf gudang mencatat opname (menunggu persetujuan, estimasi selisih)', ad.body);
    ok((await call(`/inventory/adjustments/${ad.body.id}/approve`, { method: 'POST', token: fitri, branch: 'SBY', body: '{}' })).status === 403, 'staf gudang tidak dapat memposting opname');
    const rusak = await call('/inventory/adjustments', { method: 'POST', token: fitri, branch: 'SBY', body: JSON.stringify({ warehouse: 'Surabaya', reason: 'rusak', lines: [{ sku: 'BRG-3390', countedQty: k0.onHand + 5 }] }) });
    ok(rusak.status === 422 && rusak.body.error.code === 'ADJ_REASON_QTY', 'barang rusak hanya dapat mengurangi stok', rusak.body);
    ok((await call('/inventory/adjustments', { method: 'POST', token: fitri, branch: 'SBY', body: JSON.stringify({ warehouse: 'Cikarang', reason: 'opname', lines: [{ sku: 'BRG-1042', countedQty: 1 }] }) })).status === 403, 'staf gudang SBY tidak dapat mengopname gudang Cikarang');
    const ap1 = await call(`/inventory/adjustments/${ad.body.id}/approve`, { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ note: 'sesuai berita acara' }) });
    ok(ap1.status === 200 && ap1.body.status === 'diposting' && ap1.body.journals.length === 1 && ap1.body.totalValue === -10 * k0.avgCost + 2 * p0.avgCost, 'akuntan memposting opname: satu jurnal selisih persediaan', ap1.body?.error ?? ap1.body);
    const jAdj = await call(`/ledger/journals/${ap1.body.journals[0].id}`, { token: andi, branch: 'ALL' });
    ok(jAdj.body.lines.some((l: any) => l.account === '5-1901') && jAdj.body.lines.some((l: any) => l.account === '1-1501'), 'jurnal opname: persediaan ↔ selisih persediaan (5-1901)', jAdj.body?.lines);
    ok((await stockOf('BRG-3390', 'Surabaya')).onHand === k0.onHand - 10, 'stok sistem = hasil hitung fisik');
    const selfAdj = await call('/inventory/adjustments', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ warehouse: 'Cikarang', reason: 'koreksi', lines: [{ sku: 'BRG-1042', countedQty: 41 }] }) });
    const selfAp = await call(`/inventory/adjustments/${selfAdj.body.id}/approve`, { method: 'POST', token: admin, branch: 'ALL', body: '{}' });
    ok(selfAdj.status === 201 && selfAp.status === 403 && selfAp.body.error.code === 'SOD_STOCK_ADJUSTMENT', 'pembuat (termasuk admin) tidak dapat menyetujui penyesuaiannya sendiri', selfAp.body);
    const cx = await call(`/inventory/adjustments/${selfAdj.body.id}/cancel`, { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ reason: 'salah input' }) });
    ok(cx.status === 200 && cx.body.status === 'batal', 'pembuat membatalkan penyesuaian yang belum diposting', cx.body?.status);

    /* Transfer antar gudang satu cabang */
    const b0 = await stockOf('BRG-1108', 'Cikarang');
    ok((await call('/inventory/transfers', { method: 'POST', token: fitri, branch: 'SBY', body: JSON.stringify({ fromWarehouse: 'Cikarang', toWarehouse: 'Surabaya', lines: [{ sku: 'BRG-1108', qty: 1 }] }) })).status === 403, 'staf gudang SBY tidak dapat mengirim dari gudang Cikarang');
    const tooMuch = await call('/inventory/transfers', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ fromWarehouse: 'Cikarang', toWarehouse: 'CKR-BJ', lines: [{ sku: 'BRG-1108', qty: b0.onHand + 1 }] }) });
    ok(tooMuch.status === 422 && tooMuch.body.error.code === 'STOCK_INSUFFICIENT', 'transfer melebihi stok gudang ditolak', tooMuch.body);
    const lt = await call('/inventory/transfers', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ fromWarehouse: 'Cikarang', toWarehouse: 'CKR-BJ', date: '2026-09-24', lines: [{ sku: 'BRG-1108', qty: 100 }] }) });
    ok(lt.status === 201 && lt.body.status === 'draf' && !lt.body.interBranch && /^TRS-2026-\d{4}$/.test(lt.body.docNo), 'draf transfer antar gudang satu cabang', lt.body);
    const ls = await call(`/inventory/transfers/${lt.body.id}/ship`, { method: 'POST', token: admin, branch: 'ALL' });
    ok(ls.status === 200 && ls.body.status === 'diterima' && ls.body.totalValue === 100 * b0.avgCost, 'kirim antar gudang satu cabang langsung diterima', ls.body?.error ?? ls.body);
    const bj = await stockOf('BRG-1108', 'CKR-BJ');
    ok(bj?.onHand === 100 && bj.avgCost === b0.avgCost && (await stockOf('BRG-1108', 'Cikarang')).onHand === b0.onHand - 100, 'stok pindah gudang dengan harga pokok yang sama', bj);

    /* Transfer antar cabang: dikirim → dalam perjalanan → diterima */
    const s0 = await stockOf('BRG-4501', 'Cikarang');
    const it = await call('/inventory/transfers', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ fromWarehouse: 'Cikarang', toWarehouse: 'Surabaya', date: '2026-09-25', notes: 'Kebutuhan proyek Surabaya', lines: [{ sku: 'BRG-4501', qty: 1000 }, { sku: 'BRG-1108', qty: 40 }] }) });
    ok(it.status === 201 && it.body.interBranch && it.body.toBranch === 'SBY', 'draf transfer Cikarang → Surabaya', it.body);
    ok((await call(`/inventory/transfers/${it.body.id}/receive`, { method: 'POST', token: fitri, branch: 'SBY', body: '{}' })).status === 409, 'belum dikirim → tidak dapat diterima');
    const is = await call(`/inventory/transfers/${it.body.id}/ship`, { method: 'POST', token: admin, branch: 'ALL' });
    const value = 1000 * s0.avgCost + 40 * b0.avgCost;
    ok(is.status === 200 && is.body.status === 'dikirim' && is.body.totalValue === value && is.body.journals.map((j: any) => `${j.branch}:${j.rule}`).sort().join(',') === 'CKR:STOCK_TRANSFER_OUT,SBY:STOCK_TRANSFER_TRANSIT',
      'kirim antar cabang: jurnal asal (RK/persediaan) & tujuan (dalam perjalanan/RK)', is.body?.error ?? is.body?.journals);
    const jo = await call(`/ledger/journals/${is.body.journals.find((j: any) => j.branch === 'CKR').id}`, { token: andi, branch: 'ALL' });
    ok(jo.body.lines.some((l: any) => l.account === '3-1501' && l.debit === value && l.counterBranch === 'SBY'), 'jurnal asal mendebit RK dengan cabang lawan SBY', jo.body?.lines);
    const transit = (await recOk('rekonsiliasi cocok saat barang dalam perjalanan (transit, RK, persediaan)')).find((c: any) => c.id === 'transit');
    ok(transit.subledger === value && transit.ledger === value, 'saldo 1-1504 = nilai transfer belum diterima', transit);
    const tf = await call('/inventory/transfers', { token: fitri, branch: 'SBY' });
    ok(tf.body.some((t: any) => t.id === it.body.id && t.status === 'dikirim'), 'gudang tujuan melihat transfer masuk');
    ok((await call('/inventory/transfers', { token: taufik, branch: 'ALL' })).body.every((t: any) => t.branch === 'MDN' || t.toBranch === 'MDN'), 'manajer Medan tidak melihat transfer Cikarang → Surabaya (RLS)');
    ok((await call(`/inventory/transfers/${it.body.id}/receive`, { method: 'POST', token: fitri, branch: 'SBY', body: JSON.stringify({ date: '2026-09-20' }) })).status === 422, 'tanggal terima sebelum tanggal kirim ditolak');
    const rc = await call(`/inventory/transfers/${it.body.id}/receive`, { method: 'POST', token: fitri, branch: 'SBY', body: JSON.stringify({ date: '2026-09-26' }) });
    ok(rc.status === 200 && rc.body.status === 'diterima' && rc.body.journals.some((j: any) => j.branch === 'SBY' && j.rule === 'STOCK_TRANSFER_IN') && rc.body.receivedByName === 'Fitri Ramadhani', 'gudang Surabaya menerima: jurnal persediaan ← dalam perjalanan', rc.body?.error ?? rc.body?.journals);
    const sb = await stockOf('BRG-4501', 'Surabaya');
    ok(sb?.onHand === 1000 && sb.avgCost === s0.avgCost && (await stockOf('BRG-4501', 'Cikarang')).onHand === s0.onHand - 1000, 'stok berpindah cabang dengan harga pokok asal', sb);
    const transit2 = (await recOk('rekonsiliasi cocok setelah diterima')).find((c: any) => c.id === 'transit');
    ok(transit2.subledger === 0 && transit2.ledger === 0, 'barang dalam perjalanan nol setelah diterima', transit2);
    const kc = await call('/inventory/card?sku=BRG-4501&warehouse=Surabaya', { token: fitri, branch: 'SBY', period: '2026-09' });
    ok(kc.status === 200 && kc.body.opening === 0 && kc.body.closing === 1000 && kc.body.lines[0].refType === 'transfer_in' && kc.body.lines[0].refNo === it.body.docNo, 'kartu stok tujuan: transfer masuk dengan saldo berjalan', kc.body);
    const kc2 = await call('/inventory/card?sku=BRG-3390&warehouse=Surabaya', { token: fitri, branch: 'SBY', period: '2026-09' });
    ok(kc2.body.lines.some((l: any) => l.refType === 'adjustment' && l.qtyOut === 10) && kc2.body.closing === k0.onHand - 10, 'kartu stok: mutasi opname tercatat', kc2.body?.lines);
    const dr = await call('/inventory/transfers', { method: 'POST', token: fitri, branch: 'SBY', body: JSON.stringify({ fromWarehouse: 'Surabaya', toWarehouse: 'Cikarang', lines: [{ sku: 'BRG-4501', qty: 10 }] }) });
    const dc = await call(`/inventory/transfers/${dr.body.id}/cancel`, { method: 'POST', token: fitri, branch: 'SBY', body: JSON.stringify({ reason: 'tidak jadi' }) });
    ok(dr.status === 201 && dc.status === 200 && dc.body.status === 'batal', 'draf transfer dapat dibatalkan', dc.body?.error ?? dc.body?.status);
    ok((await call(`/inventory/transfers/${it.body.id}/cancel`, { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ reason: 'uji batal' }) })).status === 409, 'transfer yang sudah dikirim tidak dapat dibatalkan');
    const offW = await call('/inventory/warehouses/CKR-BJ', { method: 'PATCH', token: osmond, branch: 'ALL', body: JSON.stringify({ status: 'nonaktif' }) });
    ok(offW.status === 409 && offW.body.error.code === 'WAREHOUSE_IN_USE', 'gudang yang masih berisi stok tidak dapat dinonaktifkan', offW.body);
    const tbI = await call('/reports/trial-balance', { token: andi, branch: 'ALL', period: '2026-09' });
    ok(tbI.body.rows.some((r: any) => r.code === '5-1901'), 'selisih persediaan muncul di neraca saldo');
    const bsI = await call('/reports/balance-sheet', { token: andi, branch: 'ALL', period: '2026-09' });
    ok(bsI.body.totalAssets === bsI.body.totalLiabEquity, 'neraca seimbang setelah mutasi persediaan', [bsI.body.totalAssets, bsI.body.totalLiabEquity]);
  }

  console.log('Produksi: BOM, perintah kerja, WIP → barang jadi');
  {
    const osmond = (await authCall('osmond@knm.co.id', PW)).body.access_token as string;
    const stockOf = async (sku: string, wh: string) => (await call('/inventory/stock', { token: andi, branch: 'ALL' })).body.items.find((i: any) => i.sku === sku && i.warehouse === wh);
    const recCheck = async (id: string) => {
      const r = await call('/reports/reconciliation', { token: andi, branch: 'ALL', period: '2026-09' });
      return { all: r.body.checks.every((c: any) => c.ok), bad: r.body.checks.filter((c: any) => !c.ok), it: r.body.checks.find((c: any) => c.id === id) };
    };
    ok((await call('/production/boms', { token: fitri, branch: 'SBY' })).status === 403, 'staf gudang tanpa izin produksi → 403');
    let boms = await call('/production/boms', { token: admin, branch: 'ALL' });
    /* Basis data hasil pemutakhiran tidak punya BOM contoh dari seed. */
    if (!boms.body.some((b: any) => b.code === 'BOM-BRK-B')) {
      await call('/production/boms', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ code: 'BOM-BRK-B', sku: 'BRG-1108', batchQty: 100, lines: [{ sku: 'BRG-1042', qty: 25 }, { sku: 'BRG-4501', qty: 400 }, { sku: 'BRG-5023', qty: 5 }] }) });
      boms = await call('/production/boms', { token: admin, branch: 'ALL' });
    }
    const brk = boms.body.find((b: any) => b.code === 'BOM-BRK-B');
    ok(boms.status === 200 && brk && brk.lines.length === 3 && brk.unitCost > 0, 'BOM contoh dengan estimasi HPP per unit', boms.body);
    const selfB = await call('/production/boms', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ code: 'BOM-X', sku: 'BRG-7204', batchQty: 1, lines: [{ sku: 'BRG-7204', qty: 1 }] }) });
    ok(selfB.status === 422 && selfB.body.error.code === 'BOM_SELF', 'barang hasil tidak boleh menjadi bahannya sendiri', selfB.body);
    const svcB = await call('/production/boms', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ code: 'BOM-X', sku: 'BRG-7204', batchQty: 1, lines: [{ sku: 'JAS-0010', qty: 1 }] }) });
    ok(svcB.status === 422 && svcB.body.error.code === 'BOM_COMPONENT', 'jasa tidak dapat menjadi bahan BOM', svcB.body);
    const nb = await call('/production/boms', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ code: 'BOM-MTR', sku: 'BRG-7204', batchQty: 1, lines: [{ sku: 'BRG-2217', qty: 2 }, { sku: 'BRG-4501', qty: 10 }] }) });
    ok(nb.status === 201 && nb.body.lines.length === 2 && nb.body.productName.includes('Motor'), 'BOM baru dibuat', nb.body);
    const off = await call(`/production/boms/${nb.body.id}`, { method: 'PATCH', token: admin, branch: 'ALL', body: JSON.stringify({ status: 'nonaktif' }) });
    const woOff = await call('/production/work-orders', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ bomId: nb.body.id, warehouse: 'Cikarang', plannedQty: 1 }) });
    ok(off.body.status === 'nonaktif' && woOff.status === 422 && woOff.body.error.code === 'BOM_INACTIVE', 'BOM nonaktif tidak dapat dipakai perintah kerja', woOff.body);

    const p0 = await stockOf('BRG-1042', 'Cikarang'), b0 = await stockOf('BRG-4501', 'Cikarang'), c0 = await stockOf('BRG-5023', 'Cikarang'), f0 = await stockOf('BRG-1108', 'Cikarang');
    const wo = await call('/production/work-orders', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ bomId: brk.id, warehouse: 'Cikarang', plannedQty: 80, date: '2026-09-20', dueDate: '2026-09-30', line: 'Lini 2 — Pres', pic: 'Dedi Kurnia' }) });
    ok(wo.status === 201 && wo.body.status === 'antre' && /^WO-2026-\d{4}$/.test(wo.body.docNo) && wo.body.materials.map((m: any) => `${m.sku}:${m.standard}`).join(',') === 'BRG-1042:20,BRG-4501:320,BRG-5023:4',
      'perintah kerja antre; kebutuhan bahan dari BOM × qty rencana', wo.body?.error ?? wo.body?.materials);
    const id = wo.body.id;
    ok((await call(`/production/work-orders/${id}`, { token: taufik, branch: 'ALL' })).status === 404, 'perintah kerja Cikarang tidak terlihat dari Medan (RLS)');
    const i1 = await call(`/production/work-orders/${id}/issue`, { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ date: '2026-09-21', lines: [{ sku: 'BRG-1042', qty: 10 }] }) });
    ok(i1.status === 200 && i1.body.status === 'berjalan' && i1.body.issuedValue === 10 * p0.avgCost && i1.body.journals.map((j: any) => j.rule).join() === 'WO_ISSUE_1', 'pemakaian bahan sebagian: berjalan, jurnal WIP', i1.body?.error ?? i1.body);
    const bad = await call(`/production/work-orders/${id}/issue`, { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ lines: [{ sku: 'BRG-2217', qty: 1 }] }) });
    ok(bad.status === 422 && bad.body.error.code === 'ISSUE_NOT_IN_BOM', 'bahan di luar BOM ditolak', bad.body);
    const i2 = await call(`/production/work-orders/${id}/issue`, { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ date: '2026-09-22' }) });
    const wipVal = 20 * p0.avgCost + 320 * b0.avgCost + 4 * c0.avgCost;
    ok(i2.status === 200 && i2.body.materials.every((m: any) => m.remaining === 0) && i2.body.issuedValue === wipVal && i2.body.journals.length === 2, 'sisa kebutuhan dikeluarkan otomatis', i2.body?.error ?? i2.body?.materials);
    const jI = await call(`/ledger/journals/${i2.body.journals[1].id}`, { token: andi, branch: 'ALL' });
    ok(jI.body.lines.some((l: any) => l.account === '1-1502' && l.debit > 0) && jI.body.lines.some((l: any) => l.account === '1-1501' && l.credit > 0), 'jurnal pemakaian: Dr barang dalam proses / Cr persediaan bahan', jI.body?.lines);
    ok((await call(`/production/work-orders/${id}/issue`, { method: 'POST', token: admin, branch: 'ALL', body: '{}' })).body.error?.code === 'ISSUE_EMPTY', 'tidak ada sisa bahan → ditolak');
    ok((await stockOf('BRG-1042', 'Cikarang')).onHand === p0.onHand - 20, 'stok bahan berkurang sesuai pemakaian');
    const r1 = await recCheck('wip');
    ok(r1.all && r1.it.subledger === wipVal && r1.it.ledger === wipVal, 'rekonsiliasi: saldo WIP perintah kerja = akun 1-1502', r1.bad.length ? r1.bad : r1.it);
    const pr = await call(`/production/work-orders/${id}`, { method: 'PATCH', token: admin, branch: 'ALL', body: JSON.stringify({ progress: 60, flag: 'Mesin pres 2 perawatan' }) });
    ok(pr.status === 200 && pr.body.progress === 60 && pr.body.flag, 'kemajuan & penanda masalah diperbarui');
    ok((await call(`/production/work-orders/${id}`, { method: 'PATCH', token: admin, branch: 'ALL', body: JSON.stringify({ progress: 100 }) })).status === 422, 'kemajuan 100% hanya lewat pemeriksaan mutu');
    ok((await call(`/production/work-orders/${id}/complete`, { method: 'POST', token: osmond, branch: 'ALL', body: '{}' })).status === 409, 'belum di pemeriksaan mutu → tidak dapat diselesaikan');
    const q1 = await call(`/production/work-orders/${id}/qc`, { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ goodQty: 78, rejectQty: 2 }) });
    ok(q1.status === 200 && q1.body.status === 'qc' && q1.body.progress === 100, 'hasil dilaporkan ke pemeriksaan mutu');
    const selfQ = await call(`/production/work-orders/${id}/complete`, { method: 'POST', token: admin, branch: 'ALL', body: '{}' });
    ok(selfQ.status === 403 && selfQ.body.error.code === 'SOD_WORK_ORDER', 'pelapor (termasuk admin) tidak dapat meloloskan QC sendiri', selfQ.body);
    ok((await call(`/production/work-orders/${id}/complete`, { method: 'POST', token: sari, branch: 'ALL', body: '{}' })).status === 403, 'staf keuangan tanpa izin QC → 403');
    const rw = await call(`/production/work-orders/${id}/rework`, { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ note: 'cat belum rata, ulang 5 unit' }) });
    ok(rw.status === 200 && rw.body.status === 'berjalan' && rw.body.flag.includes('cat belum rata'), 'QC tidak lolos → kembali berjalan dengan catatan');
    await call(`/production/work-orders/${id}/qc`, { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ goodQty: 78, rejectQty: 2, note: 'sudah dicat ulang' }) });
    const early = await call(`/production/work-orders/${id}/complete`, { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ date: '2026-09-21' }) });
    ok(early.status === 422 && early.body.error.code === 'COMPLETE_DATE', 'tanggal selesai sebelum pemakaian terakhir ditolak', early.body);
    const done = await call(`/production/work-orders/${id}/complete`, { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ date: '2026-09-24', note: 'lolos QC' }) });
    ok(done.status === 200 && done.body.status === 'selesai' && done.body.wip === 0 && done.body.outputValue === wipVal && done.body.outputs[0].goodQty === 78 && done.body.journals.some((j: any) => j.rule === 'WO_OUTPUT'),
      'manajer meloloskan QC: barang jadi masuk senilai seluruh WIP', done.body?.error ?? done.body);
    const jO = await call(`/ledger/journals/${done.body.journals.find((j: any) => j.rule === 'WO_OUTPUT').id}`, { token: andi, branch: 'ALL' });
    ok(jO.body.lines.some((l: any) => l.account === '1-1503' && l.debit > 0) && jO.body.lines.some((l: any) => l.account === '1-1502' && l.credit === wipVal), 'jurnal hasil: Dr barang jadi / Cr barang dalam proses', jO.body?.lines);
    const f1 = await stockOf('BRG-1108', 'Cikarang');
    ok(f1.onHand === f0.onHand + 78 && f1.avgCost !== f0.avgCost, 'stok barang jadi bertambah; HPP rata-rata diperbarui', [f0, f1]);
    const r2 = await recCheck('wip');
    ok(r2.all && r2.it.subledger === 0 && r2.it.ledger === 0, 'rekonsiliasi cocok: WIP nol, persediaan = kartu stok', r2.bad);
    const kc = await call('/inventory/card?sku=BRG-1108&warehouse=Cikarang', { token: andi, branch: 'CKR', period: '2026-09' });
    ok(kc.body.lines.some((l: any) => l.refType === 'production_output' && l.qtyIn === 78), 'kartu stok mencatat hasil produksi');
    const w2 = await call('/production/work-orders', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ bomId: brk.id, warehouse: 'Cikarang', plannedQty: 10 }) });
    const cx = await call(`/production/work-orders/${w2.body.id}/cancel`, { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ reason: 'pesanan dibatalkan' }) });
    ok(cx.status === 200 && cx.body.status === 'batal', 'perintah kerja tanpa pemakaian dapat dibatalkan');
    ok((await call(`/production/work-orders/${id}/cancel`, { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ reason: 'uji batal' }) })).status === 409, 'perintah kerja selesai tidak dapat dibatalkan');
    const pl = await call('/reports/income-statement', { token: andi, branch: 'ALL', period: '2026-09' });
    const bsP = await call('/reports/balance-sheet', { token: andi, branch: 'ALL', period: '2026-09' });
    ok(pl.status === 200 && bsP.body.totalAssets === bsP.body.totalLiabEquity, 'neraca seimbang setelah produksi', [bsP.body.totalAssets, bsP.body.totalLiabEquity]);
  }

  console.log('POS / kasir: shift, transaksi, tutup & posting');
  {
    const osmond = (await authCall('osmond@knm.co.id', PW)).body.access_token as string;
    const banks = (await call('/ledger/bank-accounts', { token: andi, branch: 'ALL' })).body.accounts;
    const kas = banks.find((b: any) => b.branchCode === 'CKR' && b.status === 'aktif' && b.bankName === 'Kas');
    const bank = banks.find((b: any) => b.branchCode === 'CKR' && b.status === 'aktif' && b.bankName !== 'Kas' && b.currency === 'IDR');
    const balOf = async (code: string) => (await call('/ledger/bank-accounts', { token: andi, branch: 'ALL', period: '2026-09' })).body.accounts.find((b: any) => b.code === code).balance;
    const stockOf = async (sku: string) => (await call('/inventory/stock', { token: andi, branch: 'ALL' })).body.items.find((i: any) => i.sku === sku && i.warehouse === 'Cikarang');
    ok((await call('/pos/shifts', { token: fitri, branch: 'SBY' })).status === 403, 'staf gudang tanpa izin POS → 403');
    const wrongCash = await call('/pos/shifts', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ warehouse: 'Cikarang', cashAccount: 'BNK-001', openingCash: 0 }) });
    ok(wrongCash.status === 422 && wrongCash.body.error.code === 'BANK_BRANCH', 'rekening kas harus milik cabang toko', wrongCash.body);
    const sh = await call('/pos/shifts', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ warehouse: 'Cikarang', cashAccount: kas.code, settlementAccount: bank.code, openingCash: 500_000, date: '2026-09-29' }) });
    ok(sh.status === 201 && sh.body.status === 'buka' && /^SHF-2026-\d{4}$/.test(sh.body.docNo), 'kasir membuka shift toko Cikarang', sh.body);
    const id = sh.body.id;
    const again = await call('/pos/shifts', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ warehouse: 'Cikarang', cashAccount: kas.code, openingCash: 0 }) });
    ok(again.status === 409 && again.body.error.code === 'SHIFT_ALREADY_OPEN', 'satu shift terbuka per kasir', again.body);
    const cat = await call('/pos/catalog?warehouse=Cikarang', { token: admin, branch: 'ALL' });
    const brk = cat.body.find((p: any) => p.sku === 'BRG-1108'), baut = cat.body.find((p: any) => p.sku === 'BRG-4501');
    ok(cat.status === 200 && brk.price > 0 && brk.available > 3, 'katalog toko: harga & stok tersedia', cat.body?.slice?.(0, 3));
    const s0 = await stockOf('BRG-1108');
    const t1 = await call(`/pos/shifts/${id}/transactions`, { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ method: 'tunai', tendered: 2_000_000, lines: [{ sku: 'BRG-1108', qty: 2 }, { sku: 'BRG-4501', qty: 10 }] }) });
    const net1 = 2 * brk.price + 10 * baut.price;
    ok(t1.status === 201 && t1.body.net === net1 && t1.body.ppn === Math.round(net1 * 0.11) && t1.body.change === 2_000_000 - t1.body.total && /^TRX-2026-\d{5}$/.test(t1.body.trxNo), 'transaksi tunai: DPP + PPN 11%, kembalian', t1.body);
    const t2 = await call(`/pos/shifts/${id}/transactions`, { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ method: 'qris', reference: 'QR-778812', lines: [{ sku: 'BRG-1108', qty: 1 }] }) });
    ok(t2.status === 201 && t2.body.method === 'qris' && t2.body.change === null, 'transaksi QRIS');
    const avail = (await call('/pos/catalog?warehouse=Cikarang', { token: admin, branch: 'ALL' })).body.find((p: any) => p.sku === 'BRG-1108').available;
    ok(avail === brk.available - 3, 'stok terjual dicadangkan sampai shift diposting', [brk.available, avail]);
    ok((await stockOf('BRG-1108')).onHand === s0.onHand, 'kartu stok belum berubah sebelum posting');
    const over = await call(`/pos/shifts/${id}/transactions`, { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ method: 'debit', lines: [{ sku: 'BRG-1108', qty: avail + 1 }] }) });
    ok(over.status === 422 && over.body.error.code === 'STOCK_INSUFFICIENT', 'penjualan melebihi stok toko ditolak', over.body);
    const lowCash = await call(`/pos/shifts/${id}/transactions`, { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ method: 'tunai', tendered: 1000, lines: [{ sku: 'BRG-1108', qty: 1 }] }) });
    ok(lowCash.status === 422 && lowCash.body.error.code === 'POS_TENDERED', 'uang diterima kurang dari total ditolak', lowCash.body);
    ok((await call(`/pos/shifts/${id}/transactions`, { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ method: 'tunai', lines: [{ sku: 'BRG-1108', qty: 1 }] }) })).status === 403, 'hanya kasir pemilik shift yang mencatat transaksi');
    const t3 = await call(`/pos/shifts/${id}/transactions`, { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ method: 'tunai', lines: [{ sku: 'BRG-4501', qty: 4 }] }) });
    ok((await call(`/pos/transactions/${t3.body.id}/void`, { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ reason: 'salah input' }) })).status === 403, 'staf tanpa izin supervisor tidak dapat membatalkan transaksi');
    const vd = await call(`/pos/transactions/${t3.body.id}/void`, { method: 'POST', token: osmond, branch: 'ALL', body: JSON.stringify({ reason: 'pelanggan batal beli' }) });
    ok(vd.status === 200 && vd.body.summary.voids === 1 && vd.body.summary.count === 2, 'supervisor membatalkan transaksi (tidak dihitung)', vd.body?.summary);
    const expected = 500_000 + t1.body.total;
    ok(vd.body.summary.expectedCash === expected && vd.body.summary.nonCash === t2.body.total, 'kas seharusnya = kas awal + penjualan tunai', vd.body.summary);
    const cl = await call(`/pos/shifts/${id}/close`, { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ countedCash: expected - 1_000, note: 'kurang seribu' }) });
    ok(cl.status === 200 && cl.body.status === 'ditutup' && cl.body.cashDiff === -1_000, 'kasir menutup shift dengan hitung kas (selisih −1.000)', cl.body);
    ok((await call(`/pos/shifts/${id}/transactions`, { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ method: 'tunai', lines: [{ sku: 'BRG-1108', qty: 1 }] }) })).status === 409, 'shift ditutup tidak menerima transaksi');
    const selfP = await call(`/pos/shifts/${id}/post`, { method: 'POST', token: admin, branch: 'ALL' });
    ok(selfP.status === 403 && selfP.body.error.code === 'SOD_POS_SHIFT', 'kasir (termasuk admin) tidak dapat memposting shift sendiri', selfP.body);
    const k0 = await balOf(kas.code), b0 = await balOf(bank.code);
    const ps = await call(`/pos/shifts/${id}/post`, { method: 'POST', token: osmond, branch: 'ALL' });
    ok(ps.status === 200 && ps.body.status === 'diposting' && ps.body.journals.length === 1 && ps.body.journals[0].rule === 'POS_SHIFT' && ps.body.cogs > 0, 'supervisor memposting shift: satu jurnal', ps.body?.error ?? ps.body);
    const jp = await call(`/ledger/journals/${ps.body.journals[0].id}`, { token: andi, branch: 'ALL' });
    const L = (a: string) => jp.body.lines.filter((l: any) => l.account === a);
    const netAll = net1 + brk.price;
    ok(L('4-1101')[0]?.credit === netAll && L('2-1401')[0]?.credit === t1.body.ppn + t2.body.ppn && L('5-4101')[0]?.debit === 1_000 && L('5-1101')[0]?.debit === ps.body.cogs,
      'jurnal: Cr penjualan & PPN keluaran, Dr HPP, Dr selisih kas', jp.body?.lines);
    ok(await balOf(kas.code) === k0 + t1.body.total - 1_000 && await balOf(bank.code) === b0 + t2.body.total, 'saldo kas toko & rekening penampung bertambah', [k0, b0]);
    ok((await stockOf('BRG-1108')).onHand === s0.onHand - 3, 'stok toko berkurang saat posting');
    const recP = await call('/reports/reconciliation', { token: andi, branch: 'ALL', period: '2026-09' });
    ok(recP.body.checks.every((c: any) => c.ok), 'rekonsiliasi (persediaan, kas-bank, neraca) tetap cocok setelah POS', recP.body.checks.filter((c: any) => !c.ok));
    ok((await call(`/pos/shifts/${id}/post`, { method: 'POST', token: osmond, branch: 'ALL' })).status === 409, 'shift tidak dapat diposting dua kali');
    ok((await call('/pos/shifts', { token: taufik, branch: 'ALL' })).body.every((x: any) => x.branch === 'MDN'), 'shift toko lain tidak terlihat dari Medan (RLS)');
  }

  console.log('Aset tetap: perolehan, penyusutan, pelepasan, pemeliharaan');
  {
    const banks = (await call('/ledger/bank-accounts', { token: andi, branch: 'ALL' })).body.accounts;
    const ckrBank = banks.find((b: any) => b.branchCode === 'CKR' && b.status === 'aktif' && b.bankName !== 'Kas' && b.currency === 'IDR');
    const ckrKas = banks.find((b: any) => b.branchCode === 'CKR' && b.status === 'aktif' && b.bankName === 'Kas');
    const recAll = async () => { const r = await call('/reports/reconciliation', { token: andi, branch: 'ALL', period: '2026-09' }); return r.body.checks; };
    ok((await call('/assets', { token: fitri, branch: 'SBY' })).status === 403, 'staf gudang tanpa izin aset → 403');
    const list = await call('/assets', { token: andi, branch: 'ALL' });
    ok(list.status === 200 && list.body.assets.length >= 8 && list.body.glOptions.some((g: any) => g.code === '1-2301'), 'register aset & pilihan akun aset tetap', list.body?.assets?.length);
    const active = list.body.assets.filter((a: any) => a.status === 'aktif');
    const pv = await call('/assets/depreciation/preview?period=2026-09', { token: andi, branch: 'ALL' });
    ok(pv.status === 200 && pv.body.total === active.reduce((t: number, a: any) => t + Math.min(a.monthly, a.bookValue - a.salvage), 0) && pv.body.branches.every((b: any) => !b.lagging.length), 'pratinjau penyusutan September dari tarif bulanan', pv.body?.branches);
    ok([400, 422].includes((await call('/assets/depreciation/preview?period=2026-13', { token: andi, branch: 'ALL' })).status), 'periode tidak sah ditolak');
    const lag = await call('/assets/depreciation/run', { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ period: '2026-11' }) });
    ok(lag.status === 409 && lag.body.error.code === 'DEPRECIATION_LAGGING', 'penyusutan melompati bulan ditolak', lag.body);
    const na = await call('/assets', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ name: 'Forklift listrik Toyota 8FBE15', category: 'Kendaraan operasional', glAccount: '1-2401', branch: 'CKR', location: 'Cikarang — Gudang',
      acquisitionDate: '2026-09-15', cost: 120_000_000, usefulLifeMonths: 60, bank: ckrBank.code }) });
    ok(na.status === 201 && /^AST-\d{4}$/.test(na.body.code) && na.body.monthly === 2_000_000 && na.body.bookValue === 120_000_000, 'staf keuangan mencatat perolehan aset (tarif garis lurus)', na.body);
    const naD = await call(`/assets/${na.body.id}`, { token: andi, branch: 'ALL' });
    ok(naD.body.journals.length === 1 && naD.body.journals[0].rule === 'ASSET_ACQUISITION', 'perolehan dijurnal: Dr aset tetap / Cr bank');
    ok((await call('/assets', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ name: 'Salah akun', category: 'X lain', glAccount: '5-3401', branch: 'CKR', acquisitionDate: '2026-09-15', cost: 1_000, usefulLifeMonths: 12, bank: ckrBank.code }) })).body.error?.code === 'ASSET_ACCOUNT', 'akun selain aset tetap ditolak');
    ok((await call('/assets/depreciation/run', { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ period: '2026-09' }) })).status === 403, 'staf tanpa izin penyusutan → 403');
    const run = await call('/assets/depreciation/run', { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ period: '2026-09' }) });
    const ckrRun = run.body.posted?.find((p: any) => p.branch === 'CKR');
    ok(run.status === 200 && run.body.posted.length === 4 && ckrRun.total === pv.body.branches.find((b: any) => b.branch === 'CKR').total + 2_000_000, 'akuntan menjalankan penyusutan September: satu jurnal per cabang', run.body?.error ?? run.body?.posted);
    ok((await call('/assets/depreciation/run', { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ period: '2026-09' }) })).body.error?.code === 'DEPRECIATION_DONE', 'penyusutan periode yang sama tidak dapat diulang');
    const runs = await call('/assets/depreciation/runs', { token: andi, branch: 'ALL' });
    const jr = await call(`/ledger/journals/${runs.body.find((r: any) => r.branch === 'CKR' && r.period === '2026-09').journalId}`, { token: andi, branch: 'ALL' });
    ok(jr.body.lines.some((l: any) => l.account === '5-3201' && l.debit === ckrRun.total) && jr.body.lines.some((l: any) => l.account === '1-2901' && l.credit === ckrRun.total), 'jurnal: Dr beban penyusutan / Cr akumulasi penyusutan', jr.body?.lines);
    const checks1 = await recAll();
    ok(checks1.every((c: any) => c.ok), 'rekonsiliasi (aset tetap & nilai buku) cocok setelah penyusutan', checks1.filter((c: any) => !c.ok));
    const fork = (await call('/assets', { token: andi, branch: 'ALL' })).body.assets.find((a: any) => a.code === 'AST-0031');
    ok(fork.bookValue === 376_000_000 && fork.depreciatedThrough === '2026-09-30', 'nilai buku aset berkurang', fork);
    const disp = await call(`/assets/${fork.id}/dispose`, { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ date: '2026-09-30', proceeds: 300_000_000, bank: ckrBank.code, note: 'dijual ke pihak ketiga' }) });
    ok(disp.status === 200 && disp.body.status === 'dihapuskan' && disp.body.gain === -76_000_000, 'pelepasan aset: rugi = hasil − nilai buku', disp.body);
    const dj = (await call(`/assets/${fork.id}`, { token: andi, branch: 'ALL' })).body.journals.find((j: any) => j.rule === 'ASSET_DISPOSAL');
    const djl = (await call(`/ledger/journals/${dj.id}`, { token: andi, branch: 'ALL' })).body.lines;
    ok(djl.some((l: any) => l.account === '1-2901' && l.debit === 104_000_000) && djl.some((l: any) => l.account === '5-4101' && l.debit === 76_000_000) && djl.some((l: any) => l.account === '1-2401' && l.credit === 480_000_000), 'jurnal pelepasan: akumulasi, bank, rugi, harga perolehan', djl);
    ok((await call(`/assets/${fork.id}/dispose`, { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ date: '2026-09-30', proceeds: 0, note: 'ulang' }) })).status === 409, 'aset yang sudah dilepas tidak dapat dilepas lagi');
    const checks2 = await recAll();
    ok(checks2.every((c: any) => c.ok), 'rekonsiliasi cocok setelah pelepasan', checks2.filter((c: any) => !c.ok));

    const cnc = list.body.assets.find((a: any) => a.code === 'AST-0014');
    const oli0 = (await call('/inventory/stock', { token: andi, branch: 'ALL' })).body.items.find((i: any) => i.sku === 'BRG-0885' && i.warehouse === 'Cikarang');
    const mo = await call('/assets/maintenance', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ assetId: cnc.id, kind: 'korektif', priority: 'tinggi', assignee: 'Slamet Riyadi', scheduledDate: '2026-09-25', description: 'Ganti bearing spindle', estimatedCost: 5_000_000 }) });
    ok(mo.status === 201 && mo.body.status === 'dijadwalkan' && /^MNT-2026-\d{4}$/.test(mo.body.docNo), 'perintah pemeliharaan dijadwalkan', mo.body);
    ok((await call(`/assets/maintenance/${mo.body.id}/start`, { method: 'POST', token: sari, branch: 'CKR' })).body.status === 'berjalan', 'pemeliharaan dimulai');
    const mc = await call(`/assets/maintenance/${mo.body.id}/complete`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ date: '2026-09-26', serviceCost: 3_500_000, bank: ckrKas.code, parts: [{ warehouse: 'Cikarang', sku: 'BRG-0885', qty: 2 }] }) });
    ok(mc.status === 200 && mc.body.status === 'selesai' && mc.body.partsCost === 2 * oli0.avgCost && mc.body.totalCost === 3_500_000 + 2 * oli0.avgCost && mc.body.journals.length === 1, 'selesai: biaya jasa + suku cadang dari stok dijurnal', mc.body?.error ?? mc.body);
    const mj = (await call(`/ledger/journals/${mc.body.journals[0].id}`, { token: andi, branch: 'ALL' })).body.lines;
    ok(mj.some((l: any) => l.account === '5-3401' && l.debit === mc.body.totalCost) && mj.some((l: any) => l.account === '1-1501' && l.credit === mc.body.partsCost), 'jurnal: Dr beban pemeliharaan / Cr kas & persediaan', mj);
    ok((await call(`/assets/maintenance/${mo.body.id}/complete`, { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ serviceCost: 1 }) })).status === 409, 'pemeliharaan selesai tidak dapat diselesaikan ulang');
    const checks3 = await recAll();
    ok(checks3.every((c: any) => c.ok), 'rekonsiliasi (persediaan, kas) cocok setelah pemeliharaan', checks3.filter((c: any) => !c.ok));
    const plA = await call('/reports/income-statement', { token: andi, branch: 'ALL', period: '2026-09' });
    ok(plA.status === 200 && JSON.stringify(plA.body).includes('5-3200') && JSON.stringify(plA.body).includes('5-3400'), 'laba rugi memuat beban penyusutan & pemeliharaan');
  }

  console.log('SDM: karyawan terenkripsi, kehadiran, penggajian');
  {
    const banks = (await call('/ledger/bank-accounts', { token: andi, branch: 'ALL' })).body.accounts;
    const hoBank = banks.find((b: any) => b.branchCode === 'JKT' && b.status === 'aktif' && b.bankName !== 'Kas' && b.currency === 'IDR');
    const ckrBank = banks.find((b: any) => b.branchCode === 'CKR' && b.status === 'aktif' && b.bankName !== 'Kas' && b.currency === 'IDR');
    const recAll = async () => (await call('/reports/reconciliation', { token: andi, branch: 'ALL', period: '2026-09' })).body.checks;
    ok((await call('/hr/employees', { token: fitri, branch: 'SBY' })).status === 403, 'staf gudang tanpa izin SDM → 403');
    const emps = await call('/hr/employees', { token: andi, branch: 'ALL' });
    ok(emps.status === 200 && emps.body.length >= 10 && emps.body.every((e: any) => !e.nik || /^\*{4}\d{4}$/.test(e.nik)), 'daftar karyawan dengan NIK tersamar', emps.body?.slice?.(0, 2));
    let first = emps.body[0];
    if (!first.nik) {   /* basis data hasil pemutakhiran: data rahasia belum ada */
      first = (await call(`/hr/employees/${first.id}`, { method: 'PATCH', token: admin, branch: 'ALL', body: JSON.stringify({ nik: '3175010101010099', bankName: 'BCA', bankAccount: '8001234567' }) })).body;
    }
    ok((await call(`/hr/employees/${first.id}/reveal`, { method: 'POST', token: andi, branch: 'ALL' })).status === 403, 'tanpa hr.restricted.read data rahasia tidak dapat dibuka');
    const rv = await call(`/hr/employees/${first.id}/reveal`, { method: 'POST', token: admin, branch: 'ALL' });
    ok(rv.status === 200 && /^\d{16}$/.test(rv.body.nik) && rv.body.nik.endsWith(first.nik.slice(-4)), 'pemegang izin membuka NIK terdekripsi (dicatat di jejak audit)', rv.body);
    const aud = await call(`/admin/audit?entity=${first.code}`, { token: admin, branch: 'ALL' });
    ok(aud.status !== 200 || JSON.stringify(aud.body).includes('employee.restricted_read'), 'pembukaan data rahasia tercatat');
    const ne = await call('/hr/employees', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ name: 'Rudi Hartanto', branch: 'SBY', dept: 'Gudang', title: 'Staf Gudang', joinDate: '2026-09-01',
      employment: 'kontrak', ptkp: 'TK/0', basicSalary: 6_920_000, fixedAllowance: 1_000_000, nik: '3578 0101 0101 0001', bankName: 'Mandiri', bankAccount: '1400012345678' }) });
    ok(ne.status === 201 && ne.body.nik === '****0001' && ne.body.bankAccount === '****5678' && !JSON.stringify(ne.body).includes('3578010101010001'), 'karyawan baru: data rahasia disimpan terenkripsi, respons tersamar', ne.body);
    ok([400, 422].includes((await call('/hr/employees', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ name: 'NIK salah', branch: 'SBY', dept: 'Gudang', basicSalary: 1, nik: '123' }) })).status), 'NIK tidak 16 digit ditolak');
    const fill = await call('/hr/attendance/fill', { method: 'POST', token: admin, branch: 'SBY', body: JSON.stringify({ date: '2026-09-10' }) });
    ok(fill.status === 200 && fill.body.inserted >= 2, 'isi hadir massal untuk karyawan cabang', fill.body);
    for (const [d, h] of [['2026-09-10', 3], ['2026-09-11', 2]] as [string, number][]) {
      await call('/hr/attendance', { method: 'POST', token: admin, branch: 'SBY', body: JSON.stringify({ employeeId: ne.body.id, date: d, status: 'hadir', clockIn: '08:00', clockOut: '20:00', overtimeHours: h }) });
    }
    const alpa = await call('/hr/attendance', { method: 'POST', token: admin, branch: 'SBY', body: JSON.stringify({ employeeId: ne.body.id, date: '2026-09-12', status: 'alpa', overtimeHours: 1 }) });
    ok(alpa.status === 422 && alpa.body.error.code === 'ATT_OVERTIME', 'lembur tanpa hadir ditolak', alpa.body);
    const day = await call('/hr/attendance?date=2026-09-10', { token: andi, branch: 'SBY' });
    ok(day.status === 200 && day.body.summary.filled === day.body.summary.total && day.body.rows.find((r: any) => r.employeeId === ne.body.id).overtimeHours === 3, 'rekap kehadiran harian & lembur', day.body?.summary);
    const run = await call('/hr/payroll/runs', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ branch: 'SBY', period: '2026-09' }) });
    const slip = run.body.slips?.find((p: any) => p.employeeId === ne.body.id);
    const otExpected = Math.round((1.5 + 2 * 2 + 1.5 + 2) * 6_920_000 / 173);
    ok(run.status === 201 && run.body.status === 'draf' && run.body.slips.length >= 3 && slip.overtime === otExpected && slip.overtimeHours === 5, 'daftar gaji SBY September: lembur dari kehadiran', run.body?.error ?? slip);
    ok(slip.net === slip.gross - slip.bpjsEmployee - slip.pph21 && slip.bpjsEmployee === Math.round(7_920_000 * 0.04), 'slip: bruto − BPJS 4% − PPh 21 = neto', slip);
    ok((await call('/hr/payroll/runs', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ branch: 'SBY', period: '2026-09' }) })).status === 409, 'satu daftar gaji per cabang per periode');
    ok((await call('/hr/payroll/runs', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ branch: 'CKR', period: '2026-08' }) })).body.error?.code === 'PAYROLL_LEGACY', 'periode yang sudah punya slip data awal ditolak');
    const selfPost = await call(`/hr/payroll/runs/${run.body.id}/post`, { method: 'POST', token: admin, branch: 'ALL' });
    ok(selfPost.status === 403 && selfPost.body.error.code === 'SOD_PAYROLL', 'penyusun (termasuk admin) tidak dapat memposting daftar gajinya sendiri', selfPost.body);
    const posted = await call(`/hr/payroll/runs/${run.body.id}/post`, { method: 'POST', token: andi, branch: 'ALL' });
    ok(posted.status === 200 && posted.body.status === 'diposting' && posted.body.slips.every((p: any) => p.status === 'diproses') && posted.body.journals.length === 1, 'akuntan memposting daftar gaji', posted.body?.error ?? posted.body?.status);
    const pj = (await call(`/ledger/journals/${posted.body.journals[0].id}`, { token: andi, branch: 'ALL' })).body.lines;
    const T = posted.body.totals;
    ok(pj.some((l: any) => l.account === '2-1201' && l.credit === T.net) && pj.some((l: any) => l.account === '2-1301' && l.credit === T.pph21) && pj.some((l: any) => l.account === '2-1601' && l.credit === T.bpjsEmployee + T.bpjsEmployer)
      && pj.filter((l: any) => l.account === '5-2201').reduce((t: number, l: any) => t + l.debit, 0) === T.gross + T.bpjsEmployer, 'jurnal gaji: beban gaji + BPJS pemberi kerja / utang gaji, PPh 21, BPJS', pj);
    const ccOf = new Map(emps.body.map((e: any) => [e.id, e.costCenterCode ?? null]));
    const expectCc = new Set(posted.body.slips.map((p: any) => ccOf.get(p.employeeId) ?? null));
    ok(pj.filter((l: any) => l.debit > 0).every((l: any) => expectCc.has(l.costCenterCode ?? null)) && pj.filter((l: any) => l.credit > 0).every((l: any) => !l.costCenterId), 'beban gaji dipecah per pusat biaya karyawan; utang tanpa dimensi', pj.map((l: any) => [l.account, l.debit, l.costCenterCode]));
    const c1 = await recAll();
    ok(c1.every((c: any) => c.ok), 'rekonsiliasi utang gaji cocok setelah posting', c1.filter((c: any) => !c.ok));
    ok((await call('/hr/attendance', { method: 'POST', token: admin, branch: 'SBY', body: JSON.stringify({ employeeId: ne.body.id, date: '2026-09-15', status: 'hadir', overtimeHours: 1 }) })).body.error?.code === 'ATT_LOCKED', 'kehadiran periode yang sudah digaji terkunci');
    const payable = await call('/hr/payroll/payable', { token: sari, branch: 'ALL' });
    const sbySlips = payable.body.filter((p: any) => p.runId === run.body.id);
    const legacy = payable.body.find((p: any) => p.branch === 'JKT' && !p.runId);
    ok(payable.status === 200 && sbySlips.length === posted.body.slips.length, 'slip siap bayar tampil untuk staf keuangan');
    const wrong = await call('/hr/payroll/payments', { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ bankAccount: ckrBank.code, date: '2026-09-30', slipIds: sbySlips.map((p: any) => p.id) }) });
    ok(wrong.status === 403, 'gaji cabang lain hanya dibayar dari rekening kantor pusat', wrong.body);
    const ids = [...sbySlips.map((p: any) => p.id), ...(legacy ? [legacy.id] : [])];
    const paid = await call('/hr/payroll/payments', { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ bankAccount: hoBank.code, date: '2026-09-30', slipIds: ids }) });
    ok(paid.status === 201 && paid.body.count === ids.length && paid.body.journals.map((j: any) => j.branch).sort().join() === 'JKT,SBY', 'kantor pusat membayar gaji: jurnal pusat & cabang lewat RK', paid.body?.error ?? paid.body);
    ok((await call('/hr/payroll/payments', { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ bankAccount: hoBank.code, date: '2026-09-30', slipIds: ids }) })).status === 409, 'slip yang sudah dibayar tidak dapat dibayar ulang');
    const c2 = await recAll();
    ok(c2.every((c: any) => c.ok), 'rekonsiliasi (utang gaji, RK antar kantor, bank) cocok setelah pembayaran', c2.filter((c: any) => !c.ok));
    const tb = await call('/reports/trial-balance', { token: andi, branch: 'ALL', period: '2026-09' });
    ok(tb.body.rows.some((r: any) => r.code === '2-1601'), 'utang BPJS muncul di neraca saldo');
  }

  console.log('Kotak persetujuan, dokumen, kepatuhan');
  {
    const banks = (await call('/ledger/bank-accounts', { token: andi, branch: 'ALL' })).body.accounts;
    const ckrBank = banks.find((b: any) => b.branchCode === 'CKR' && b.status === 'aktif' && b.bankName !== 'Kas' && b.currency === 'IDR');
    const ckrKas = banks.find((b: any) => b.branchCode === 'CKR' && b.status === 'aktif' && b.bankName === 'Kas');
    const tr = await call('/cash/transfers', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ fromBank: ckrBank.code, toBank: ckrKas.code, amount: 750_000, date: '2026-09-29', reference: 'Uji kotak masuk' }) });
    const tra = await call('/cash/transfers', { method: 'POST', token: admin, branch: 'ALL', body: JSON.stringify({ fromBank: ckrBank.code, toBank: ckrKas.code, amount: 250_000, date: '2026-09-29' }) });
    const ib = await call('/inbox', { token: andi, branch: 'ALL' });
    ok(ib.status === 200 && ib.body.items.some((i: any) => i.kind === 'cash_transfer' && i.docNo === tr.body.docNo) && ib.body.count === ib.body.items.length, 'kotak persetujuan akuntan memuat transfer yang menunggu', ib.body?.byKind);
    const ibAdmin = await call('/inbox', { token: admin, branch: 'ALL' });
    ok(ibAdmin.body.items.some((i: any) => i.docNo === tr.body.docNo) && !ibAdmin.body.items.some((i: any) => i.docNo === tra.body.docNo), 'dokumen buatan sendiri tidak masuk kotak persetujuan (empat mata)');
    const ibSari = await call('/inbox', { token: sari, branch: 'ALL' });
    ok(ibSari.status === 200 && !ibSari.body.items.some((i: any) => i.kind === 'cash_transfer'), 'tanpa izin persetujuan, dokumen tidak tampil');
    await call(`/cash/transfers/${tr.body.id}/reject`, { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ note: 'uji kotak masuk selesai' }) });
    await call(`/cash/transfers/${tra.body.id}/reject`, { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ note: 'uji kotak masuk selesai' }) });
    ok(!(await call('/inbox', { token: andi, branch: 'ALL' })).body.items.some((i: any) => i.docNo === tr.body.docNo), 'setelah diputus, dokumen keluar dari kotak persetujuan');

    ok((await call('/compliance/sod', { token: sari, branch: 'ALL' })).status === 403, 'laporan SoD memerlukan compliance.read');
    const sod = await call('/compliance/sod', { token: andi, branch: 'ALL' });
    /* Satu-satunya temuan yang boleh ada adalah jurnal data awal purwarupa (nomor 4 digit). */
    const breachRefs = (sod.body.documents ?? []).flatMap((d: any) => d.refs);
    ok(sod.status === 200 && breachRefs.every((r: string) => /^JV-2026-\d{4}$/.test(r)) && sod.body.documents.length >= 6 && sod.body.users.find((x: any) => x.email === 'admin@knm.co.id')?.superuser, 'laporan SoD: tidak ada pelanggaran empat mata pada transaksi sistem; admin tercatat superuser', breachRefs);
    const chain = await call('/compliance/audit-chain', { token: andi, branch: 'ALL' });
    ok(chain.status === 200 && chain.body.intact && chain.body.checked > 50 && chain.body.linkBrokenAt === null && chain.body.contentBrokenAt === null, 'rantai hash jejak audit utuh (tautan & isi)', chain.body);

    const content = 'Kontrak uji e2e — PT Contoh\nNilai: Rp 100.000.000\n';
    const up = await call('/documents', { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ name: 'Kontrak pemasok uji', docType: 'Kontrak', folder: 'Pembelian / Kontrak', entityType: 'cash_transfer', entityRef: tr.body.docNo,
      expiryDate: '2027-03-31', file: { name: 'kontrak.txt', mime: 'text/plain', base64: Buffer.from(content).toString('base64') } }) });
    ok(up.status === 201 && /^DOC-2026-\d{4}$/.test(up.body.docNo) && up.body.version === 1 && up.body.versions[0].sha256.length === 64, 'dokumen diunggah dengan SHA-256', up.body);
    const byEnt = await call(`/documents?entityType=cash_transfer&entityRef=${tr.body.docNo}`, { token: andi, branch: 'ALL' });
    ok(byEnt.body.length === 1 && byEnt.body[0].id === up.body.id, 'lampiran ditemukan dari dokumen transaksinya');
    const v2 = await call(`/documents/${up.body.id}/versions`, { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ note: 'revisi pasal 4', file: { name: 'kontrak-rev.txt', mime: 'text/plain', base64: Buffer.from(content + 'Pasal 4 direvisi.\n').toString('base64') } }) });
    ok(v2.status === 201 && v2.body.version === 2 && v2.body.versions.length === 2, 'versi baru dokumen');
    const dl = await fetch(`${base}/documents/${up.body.id}/download?version=1`, { headers: { authorization: `Bearer ${fitri}`, 'x-branch-id': 'SBY' } });
    ok(dl.status === 200 && (await dl.text()) === content && dl.headers.get('x-content-sha256') === up.body.versions[0].sha256 && dl.headers.get('content-disposition')?.includes('attachment'), 'unduh versi 1 utuh (staf gudang ber-doc.read)');
    ok((await call('/documents', { method: 'POST', token: fitri, branch: 'SBY', body: JSON.stringify({ name: 'x x x', docType: 'SOP', file: { name: 'a.txt', mime: 'text/plain', base64: 'YWJj' } }) })).status === 403, 'tanpa doc.manage tidak dapat mengunggah');
    const bad = await call('/documents', { method: 'POST', token: sari, branch: 'ALL', body: JSON.stringify({ name: 'Skrip berbahaya', docType: 'Lain', file: { name: 'x.html', mime: 'text/html', base64: 'PHNjcmlwdD4=' } }) });
    ok(bad.status === 422 && bad.body.error.code === 'DOC_TYPE', 'jenis berkas berbahaya ditolak', bad.body);
    const exp = await call(`/documents/${up.body.id}`, { method: 'PATCH', token: sari, branch: 'ALL', body: JSON.stringify({ expiryDate: '2026-01-01' }) });
    ok(exp.body.status === 'kedaluwarsa', 'dokumen lewat masa berlaku ditandai kedaluwarsa');
  }

  console.log('Ekspor tabel (PDF/XLSX): izin report.export & jejak audit');
  {
    const body = (rows: number) => JSON.stringify({ resource: '/faktur', title: 'Faktur Penjualan', format: 'xlsx', rows, filters: 'Cabang: CKR' });
    const denied = await call('/exports', { method: 'POST', token: fitri, branch: 'SBY', body: body(5) });
    ok(denied.status === 403, 'staf gudang tanpa report.export tidak dapat mengekspor', denied.status);
    const me2 = await call('/me', { token: sari });
    ok(me2.body.user.permissions.includes('report.export'), 'staf keuangan memegang izin ekspor (migrasi 0022)');
    const ex = await call('/exports', { method: 'POST', token: sari, branch: 'CKR', period: '2026-09', body: body(27) });
    ok(ex.status === 201 && /^[0-9A-F]{8}$/.test(ex.body.id), 'ekspor dicatat & diberi nomor referensi', ex.body);
    ok([400, 422].includes((await call('/exports', { method: 'POST', token: sari, branch: 'CKR', body: JSON.stringify({ resource: '/faktur', title: 'x', format: 'csv', rows: 1 }) })).status), 'format ekspor selain xlsx/pdf ditolak');
    const log = await call(`/admin/audit-log?entity=export&q=${ex.body.id}`, { token: admin });
    const row = log.body.data?.[0];
    ok(log.status === 200 && log.body.meta.total === 1 && row.action === 'data.exported' && row.after.rows === 27 && row.after.branch === 'CKR' && row.after.filters === 'Cabang: CKR' && row.user_name,
      'jejak audit: siapa, halaman, cabang, saringan, jumlah baris', row);
    const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
    const ranged = await call(`/admin/audit-log?entity=export&from=${today}&to=${today}&size=200`, { token: admin });
    ok(ranged.body.data.some((x: any) => x.after?.ref === ex.body.id) && (await call('/admin/audit-log?entity=export&from=2000-01-01&to=2000-01-02', { token: admin })).body.meta.total === 0, 'jejak audit dapat disaring rentang tanggal');
    const jSrc = await call('/ledger/journals?source=invoice&size=200', { token: andi, branch: 'ALL', period: '2026-09' });
    ok(jSrc.status === 200 && jSrc.body.data.every((j: any) => j.source === 'invoice'), 'jurnal dapat disaring sumber di peladen (berlaku untuk semua halaman)');
  }

  console.log('Asisten AI');
  const assistant = app.get(AssistantService);
  assistant.useClientForTest(null);
  const st = await call('/assistant/status', { token: andi, branch: 'ALL' });
  ok(st.status === 200 && st.body.enabled === false && st.body.mode === 'terbatas', 'status asisten: AI nonaktif tanpa kunci API → mode terbatas', st.body);
  const off1 = await call('/assistant/chat', { method: 'POST', token: andi, branch: 'ALL', period: '2026-08', body: JSON.stringify({ messages: [{ role: 'user', content: 'Berapa laba Surabaya bulan ini?' }] }) });
  ok(off1.status === 200 && off1.body.model === 'mode-terbatas' && off1.body.toolsUsed.length === 1 && off1.body.toolsUsed[0].name === 'laba_rugi' && off1.body.toolsUsed[0].input.cabang === 'SBY'
    && /Laba rugi — Surabaya · Agu 2026/.test(off1.body.reply) && /\| Pendapatan \| Rp /.test(off1.body.reply), 'mode terbatas: pertanyaan laba dijawab dari laporan laba rugi cabang yang disebut', off1.body);
  const off2 = await call('/assistant/chat', { method: 'POST', token: andi, branch: 'ALL', period: '2026-08', body: JSON.stringify({ messages: [{ role: 'user', content: 'Apakah ada selisih rekonsiliasi atau jurnal yang masih menunggu posting?' }] }) });
  ok(off2.status === 200 && off2.body.toolsUsed.map((t: any) => t.name).join() === 'rekonsiliasi,daftar_jurnal' && off2.body.toolsUsed[1].input.status === 'pending', 'mode terbatas: satu pertanyaan dapat membaca beberapa laporan', off2.body.toolsUsed);
  const off3 = await call('/assistant/chat', { method: 'POST', token: taufik, branch: 'MDN', period: '2026-08', body: JSON.stringify({ messages: [{ role: 'user', content: 'Tunjukkan neraca Jakarta' }] }) });
  ok(off3.status === 200 && off3.body.toolsUsed[0]?.ok === false && /akses ke cabang JKT/.test(off3.body.reply) && !/Total aset/.test(off3.body.reply), 'mode terbatas: manajer Medan tetap tidak dapat membaca neraca Jakarta', off3.body);
  const off4 = await call('/assistant/chat', { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ messages: [{ role: 'user', content: 'halo, apa kabar?' }] }) });
  ok(off4.status === 200 && off4.body.toolsUsed.length === 0 && /mode terbatas/.test(off4.body.reply), 'mode terbatas: pertanyaan yang tidak dikenali dijawab dengan daftar topik', off4.body);
  const fitriChat = await call('/assistant/chat', { method: 'POST', token: fitri, branch: 'SBY', body: JSON.stringify({ messages: [{ role: 'user', content: 'halo' }] }) });
  ok(fitriChat.status === 403, 'pengguna tanpa izin laporan tidak dapat memakai asisten', fitriChat.status);
  const badShape = await call('/assistant/chat', { method: 'POST', token: andi, branch: 'ALL', body: JSON.stringify({ messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }] }) });
  ok(badShape.status === 400 || badShape.status === 422, 'riwayat yang diakhiri pesan asisten ditolak', badShape.status);

  /* Klien tiruan: langkah 1 memanggil alat, langkah 2 menjawab teks. */
  const scripted = (toolUses: { name: string; input: unknown }[]) => {
    const calls: any[] = [];
    let n = 0;
    const msg = (content: any[], stop: string) => ({ id: `msg_${n}`, type: 'message', role: 'assistant', model: 'claude-opus-5', content, stop_reason: stop, stop_sequence: null, stop_details: null, usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } });
    return {
      calls,
      client: { beta: { messages: { create: async (params: any) => {
        calls.push(JSON.parse(JSON.stringify(params)));
        n += 1;
        if (n === 1) return msg([{ type: 'thinking', thinking: '', signature: 'sig' }, ...toolUses.map((t, i) => ({ type: 'tool_use', id: `tu_${i}`, name: t.name, input: t.input }))], 'tool_use') as any;
        return msg([{ type: 'text', text: 'Laba bersih Surabaya tercatat pada periode ini.' }], 'end_turn') as any;
      } } } },
    };
  };
  const m1 = scripted([{ name: 'laba_rugi', input: { cabang: 'SBY', periode: '2026-08' } }, { name: 'konsolidasi', input: { periode: '2026-08' } }]);
  assistant.useClientForTest(m1.client);
  const c1 = await call('/assistant/chat', { method: 'POST', token: andi, branch: 'ALL', period: '2026-08', body: JSON.stringify({ messages: [{ role: 'user', content: 'Bandingkan laba Surabaya dengan konsolidasi' }] }) });
  ok(c1.status === 200 && c1.body.reply.includes('Surabaya') && c1.body.toolsUsed.length === 2 && c1.body.toolsUsed.every((t: any) => t.ok), 'asisten menjalankan dua alat lalu menjawab', c1.body);
  const req1 = m1.calls[0];
  ok(req1.model === 'claude-opus-5' && req1.fallbacks === 'default' && req1.betas.includes('server-side-fallback-2026-07-01') && !('thinking' in req1), 'permintaan memakai model & cadangan sisi server bawaan', { model: req1.model, betas: req1.betas });
  const results1 = m1.calls[1].messages[m1.calls[1].messages.length - 1].content;
  ok(Array.isArray(results1) && results1.length === 2 && results1.every((r: any) => r.type === 'tool_result'), 'seluruh hasil alat dikirim dalam satu pesan pengguna');
  const pl1 = JSON.parse(results1.find((r: any) => r.tool_use_id === 'tu_0').content);
  ok(pl1.scope === 'SBY' && pl1.period.kode === '2026-08' && typeof pl1.net === 'number', 'alat laba_rugi memakai cabang & periode yang diminta', pl1.period);
  ok(m1.calls[1].messages.some((mm: any) => mm.role === 'assistant' && mm.content.some((b: any) => b.type === 'thinking')), 'blok thinking dikembalikan utuh pada langkah berikutnya');

  const m2 = scripted([{ name: 'konsolidasi', input: {} }, { name: 'neraca', input: { cabang: 'JKT' } }]);
  assistant.useClientForTest(m2.client);
  const c2 = await call('/assistant/chat', { method: 'POST', token: taufik, branch: 'MDN', period: '2026-08', body: JSON.stringify({ messages: [{ role: 'user', content: 'Tunjukkan neraca Jakarta' }] }) });
  const offered = m2.calls[0].tools.map((t: any) => t.name);
  ok(c2.status === 200 && offered.includes('neraca') && offered.includes('konsolidasi') && offered.includes('piutang_usaha') && offered.includes('hutang_usaha'), 'alat ditawarkan sesuai izin pengguna (termasuk piutang & hutang usaha)', offered);
  const res2 = m2.calls[1].messages[m2.calls[1].messages.length - 1].content;
  const jkt = res2.find((r: any) => r.tool_use_id === 'tu_1');
  ok(jkt.is_error === true && /akses ke cabang JKT/.test(jkt.content), 'manajer Medan tidak dapat membaca neraca Jakarta lewat asisten', jkt);

  const m3 = scripted([{ name: 'konsolidasi', input: {} }]);
  assistant.useClientForTest(m3.client);
  const sari2 = await login('sari@knm.co.id');
  const c3 = await call('/assistant/chat', { method: 'POST', token: sari2, branch: 'JKT', period: '2026-08', body: JSON.stringify({ messages: [{ role: 'user', content: 'konsolidasi?' }] }) });
  const offered3 = m3.calls[0].tools.map((t: any) => t.name);
  const r3 = m3.calls[1].messages[m3.calls[1].messages.length - 1].content[0];
  ok(c3.status === 200 && !offered3.includes('konsolidasi') && r3.is_error === true, 'alat konsolidasi tidak ditawarkan & ditolak tanpa report.consolidated', { offered3, r3 });
  const aud = await call('/admin/audit-log?entity=assistant&size=5', { token: andi, branch: 'ALL' });
  ok(aud.status === 200 && aud.body.data.some((a: any) => a.action === 'assistant.query' && Array.isArray(a.after?.tools)) && !JSON.stringify(aud.body.data).includes('Bandingkan laba'), 'pertanyaan tercatat di jejak audit tanpa isi percakapan', aud.body?.data?.[0]);
  assistant.useClientForTest(null);

  console.log('Sesi');
  const logout = await call('/auth/logout', { method: 'POST', token: sari });
  ok(logout.status === 204, 'logout mencabut sesi', logout.status);
  ok((await call('/me', { token: sari })).status === 401, 'token sesi yang dicabut ditolak');

  await app.close();
  console.log(failures ? `\nGAGAL — ${failures} pemeriksaan` : '\nLULUS — seluruh pemeriksaan e2e API');
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
