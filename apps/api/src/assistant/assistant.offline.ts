/**
 * Mode terbatas asisten: dipakai bila ANTHROPIC_API_KEY belum diisi.
 *
 * Pertanyaan dicocokkan dengan kata kunci ke alat hanya-baca yang sama dengan
 * mode AI (assistant.tools.ts), lalu hasilnya disusun menjadi jawaban Markdown
 * dengan templat tetap. Tidak ada layanan luar yang dipanggil; izin, RLS, dan
 * batas cabang tetap ditegakkan oleh alat itu sendiri.
 */

export type ToolOutcome = { ok: true; data: any } | { ok: false; message: string };
export type ToolRunner = (name: string, input: Record<string, unknown>) => Promise<ToolOutcome>;

export interface OfflineContext {
  /** Cabang & periode yang dipilih di layar. */
  branch: string;
  period: string | null;
  /** Cabang perusahaan (untuk mengenali nama di pertanyaan; akses diperiksa alat). */
  branches: { code: string; name: string; short: string }[];
  periods: { id: string; label: string }[];
  /** Nama alat yang diizinkan untuk pengguna. */
  tools: string[];
  allAllowed: boolean;
  /** Label untuk cakupan ALL (pengguna dengan cabang terbatas hanya melihat cabangnya). */
  allLabel?: string;
}

export interface OfflineAnswer { reply: string; used: { name: string; input: unknown; ok: boolean }[] }

export const OFFLINE_MODEL = 'mode-terbatas';

/* ───────────── format angka ───────────── */

const idNum = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
export const rp = (v: unknown) => { const n = Math.round(num(v)); return n < 0 ? `−Rp ${idNum.format(-n)}` : `Rp ${idNum.format(n)}`; };
const pct = (v: number) => `${v.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).replace('-', '−')}%`;
const ratio = (a: number, b: number) => (b ? pct((a / b) * 100) : '–');
const cell = (s: unknown) => String(s ?? '').replace(/\|/g, '/').replace(/[\r\n]+/g, ' ').trim();
const table = (head: string[], align: ('l' | 'r')[], rows: unknown[][]) => [
  `| ${head.join(' | ')} |`,
  `| ${align.map((a) => (a === 'r' ? '---:' : '---')).join(' | ')} |`,
  ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`),
].join('\n');

/* ───────────── pengenalan cabang & periode ───────────── */

const MONTHS: [RegExp, string][] = [
  [/\bjan(uari)?\b/, '01'], [/\bfeb(ruari)?\b/, '02'], [/\bmar(et)?\b/, '03'], [/\bapr(il)?\b/, '04'],
  [/\bmei\b/, '05'], [/\bjuni?\b/, '06'], [/\bjuli?\b/, '07'], [/\b(agu(stus)?|agt)\b/, '08'],
  [/\bsep(t(ember)?)?\b/, '09'], [/\bokt(ober)?\b/, '10'], [/\bnov(ember)?\b/, '11'], [/\bdes(ember)?\b/, '12'],
];
const ROMAN: Record<string, string> = { i: '1', ii: '2', iii: '3', iv: '4', '1': '1', '2': '2', '3': '3', '4': '4' };

export function detectPeriod(q: string, ctx: OfflineContext): string | null {
  const known = new Set(ctx.periods.map((p) => p.id));
  const pick = (id: string) => (known.has(id) ? id : null);
  const code = /\b(20\d{2})-(0[1-9]|1[0-2]|q[1-4])\b/i.exec(q);
  if (code) return pick(`${code[1]}-${code[2].toUpperCase()}`);
  const baseYear = (ctx.period ?? '').slice(0, 4) || String(new Date().getFullYear());
  const year = /\b(20\d{2})\b/.exec(q)?.[1] ?? baseYear;
  const kw = /\b(kuartal|triwulan|q)\s*(iv|iii|ii|i|[1-4])\b/i.exec(q);
  if (kw) return pick(`${year}-Q${ROMAN[kw[2].toLowerCase()]}`);
  for (const [re, mm] of MONTHS) if (re.test(q)) return pick(`${year}-${mm}`);
  if (/\b(tahun|ta)\s+20\d{2}\b/.test(q) || /\b(setahun|tahun ini|sepanjang tahun)\b/.test(q)) return pick(year);
  return null;
}

export function detectBranch(q: string, ctx: OfflineContext): string | null {
  if (/\b(semua|seluruh)\s+cabang\b/.test(q)) return 'ALL';
  /* Kata yang lebih longgar hanya berarti "semua cabang" bila pengguna memang boleh. */
  if (ctx.allAllowed && /\bgabungan\b|\bkonsolidasi(an)?\b|\bperusahaan\b/.test(q)) return 'ALL';
  for (const b of ctx.branches) {
    const names = [b.code, b.short, b.name.split(/[—–-]/)[0]].map((s) => s.trim().toLowerCase()).filter((s) => s.length >= 3);
    if (names.some((n) => new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(q))) return b.code;
  }
  return null;
}

/* ───────────── pengenalan maksud ───────────── */

interface Intent { tool: string; input: Record<string, unknown> }

export function detectIntents(q: string, ctx: OfflineContext): Intent[] {
  const out: Intent[] = [];
  const add = (tool: string, input: Record<string, unknown> = {}) => { if (!out.some((i) => i.tool === tool)) out.push({ tool, input }); };
  const account = /\b([1-5]-\d{4}(?:\.\d{2})?)\b/.exec(q)?.[1];

  const perBranch = /\b(per|tiap|setiap|antar|masing-masing)\s+cabang\b|\bcabang\s+(mana|apa|yang)\b|\bbandingkan\b.*\bcabang\b|\bkonsolidasi/.test(q);
  if (perBranch) add('konsolidasi');
  if (account && /\b(kartu|buku besar|mutasi|riwayat)\b/.test(q)) add('kartu_buku_besar', { kode_akun: account });
  if (/\bneraca saldo\b|\btrial balance\b/.test(q)) add('neraca_saldo');
  if (/\bbagan akun\b|\bdaftar akun\b|\bchart of accounts?\b|\bcoa\b/.test(q)) add('bagan_akun');
  if (/\bneraca\b(?!\s+saldo)|\baset\b|\baktiva\b|\bekuitas\b|\bliabilitas\b|\bkewajiban\b|\bposisi keuangan\b/.test(q)) add('neraca');
  if (/\blaba\b|\brugi\b|\bpendapatan\b|\bpenjualan\b|\bomzet\b|\bomset\b|\bbeban\b|\bbiaya\b|\bhpp\b|\bmargin\b|\bprofit\b/.test(q) && !perBranch) add('laba_rugi');
  if (/\bkas\b|\bbank\b|\brekening\b|\blikuiditas\b|\bsaldo uang\b/.test(q)) add('saldo_kas_bank');
  if (/\bpiutang\b|\breceivables?\b|\bpelanggan\b.*\b(belum|telat|terlambat|tunggak)/.test(q)) add('piutang_usaha');
  if (/\b(hutang|utang)\s+(usaha|dagang|pemasok|supplier)\b|\bhutang\b|\bpemasok\b|\bsupplier\b|\bpayables?\b/.test(q)) add('hutang_usaha');
  if (/\brekonsiliasi\b|\bselisih\b|\btidak cocok\b/.test(q)) add('rekonsiliasi');
  if (/\bjurnal\b|\bposting\b|\bmenunggu\b|\bdraf(t)?\b|\bditolak\b/.test(q)) {
    const status = /\bmenunggu\b|\bpending\b|\bbelum (di)?posting\b/.test(q) ? 'pending'
      : /\bdraf(t)?\b/.test(q) ? 'draft' : /\bditolak\b/.test(q) ? 'rejected' : /\bdibalik\b/.test(q) ? 'reversed' : undefined;
    add('daftar_jurnal', status ? { status } : {});
  }
  if (/\bkpi\b|\bkinerja\b|\btarget\b|\bringkasan\b|\bikhtisar\b|\bperforma\b|\bkondisi\b|\bkesehatan\b|\bgambaran\b/.test(q)) add('ringkasan_kpi');
  return out.slice(0, 3);
}

/* ───────────── templat jawaban per alat ───────────── */

type Names = (code: string) => string;

const JOURNAL_STATUS: Record<string, string> = { draft: 'draf', pending: 'menunggu posting', posted: 'diposting', rejected: 'ditolak', reversed: 'dibalik' };
const money = (v: unknown, cur?: string) => (!cur || cur === 'IDR' ? rp(v) : `${cur} ${idNum.format(Math.round(num(v)))}`);

const FORMATTERS: Record<string, (d: any, name: Names, input: Record<string, unknown>) => string> = {
  ringkasan_kpi: (d, name) => {
    const target = num(d.target);
    return [
      `**Ringkasan kinerja — ${name(d.scope)} · ${d.period?.label ?? ''}**`, '',
      table(['Indikator', 'Nilai'], ['l', 'r'], [
        ['Pendapatan', rp(d.revenue)],
        ...(target ? [['Target pendapatan', rp(target)], ['Pencapaian target', ratio(num(d.revenue), target)]] : []),
        ['Laba kotor', rp(d.gross)], ['Margin kotor', ratio(num(d.gross), num(d.revenue))],
        ['Laba bersih', rp(d.net)], ['Margin bersih', ratio(num(d.net), num(d.revenue))],
        ['Kas & bank', rp(d.cash)], ['Piutang usaha', rp(d.ar)], ['Hutang usaha', rp(d.ap)],
        ['Faktur lewat jatuh tempo', `${num(d.overdueInvoices)} faktur · ${rp(d.overdueAmount)}`],
        ['Jurnal menunggu posting', String(num(d.pendingJournals))],
      ]),
      '',
      target ? (num(d.revenue) >= target ? '- Pendapatan periode ini **sudah mencapai** target.' : `- Pendapatan masih **${rp(target - num(d.revenue))}** di bawah target.`) : '',
      num(d.net) < 0 ? '- Periode ini mencatat **rugi bersih**; periksa rincian beban pada laporan laba rugi.' : '',
    ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n').trim();
  },

  laba_rugi: (d, name) => {
    const rows: any[] = (d.groups ?? []).filter((g: any) => g.id === 'opex' || g.id === 'ga').flatMap((g: any) => g.rows ?? []);
    const top = rows.filter((r) => num(r.amount) > 0).sort((a, b) => num(b.amount) - num(a.amount)).slice(0, 5);
    const totalExp = rows.reduce((s, r) => s + num(r.amount), 0);
    return [
      `**Laba rugi — ${name(d.scope)} · ${d.period?.label ?? ''}**`, '',
      table(['Pos', 'Jumlah', '% pendapatan'], ['l', 'r', 'r'], [
        ['Pendapatan', rp(d.revenue), num(d.revenue) ? '100,0%' : '–'],
        ['Harga pokok penjualan', rp(d.cogs), ratio(num(d.cogs), num(d.revenue))],
        ['**Laba kotor**', `**${rp(d.gross)}**`, ratio(num(d.gross), num(d.revenue))],
        ['Beban operasional', rp(d.opex), ratio(num(d.opex), num(d.revenue))],
        ['Beban umum & administrasi', rp(d.ga), ratio(num(d.ga), num(d.revenue))],
        ['Laba usaha', rp(d.operating), ratio(num(d.operating), num(d.revenue))],
        ['Pendapatan (beban) lain-lain', rp(d.other), ratio(num(d.other), num(d.revenue))],
        ['**Laba bersih**', `**${rp(d.net)}**`, ratio(num(d.net), num(d.revenue))],
      ]),
      ...(top.length ? ['', '**Beban terbesar**', '', table(['Akun', 'Jumlah', 'Porsi beban'], ['l', 'r', 'r'], top.map((r) => [`${r.code} ${r.name}`, rp(r.amount), ratio(num(r.amount), totalExp)]))] : []),
    ].join('\n');
  },

  neraca: (d, name) => {
    const sec = (title: string, rows: any[]) => rows.length ? ['', `**${title}**`, '', table(['Akun', 'Saldo'], ['l', 'r'], rows.map((r) => [`${r.code} ${r.name}`, rp(r.amount)]))] : [];
    return [
      `**Neraca — ${name(d.scope)} · per ${d.asOf ?? d.period?.to ?? ''}**`, '',
      table(['Ringkasan', 'Jumlah'], ['l', 'r'], [
        ['Aset lancar', rp(d.currentAssets)], ['Aset tetap', rp(d.fixedAssets)], ['**Total aset**', `**${rp(d.totalAssets)}**`],
        ['Total liabilitas', rp(d.totalLiab)], ['Total ekuitas', rp(d.totalEquity)], ['**Total liabilitas & ekuitas**', `**${rp(d.totalLiabEquity)}**`],
      ]),
      '', d.balanced ? '- Neraca **seimbang**.' : '- ⚠ Neraca **tidak seimbang** — periksa laporan Neraca dan Rekonsiliasi.',
      `- Laba tahun berjalan (sudah termasuk dalam ekuitas): ${rp(d.profit)}.`,
      ...sec('Aset', d.assets ?? []), ...sec('Liabilitas', d.liabilities ?? []), ...sec('Ekuitas', d.equity ?? []),
    ].join('\n');
  },

  neraca_saldo: (d, name) => {
    const all: any[] = d.rows ?? [];
    const moved = all.filter((r) => num(r.debit) || num(r.credit));
    const shown = (moved.length ? moved : all).slice(0, 20);
    const end = (r: any) => { const v = num(r.end?.d) - num(r.end?.k); return v >= 0 ? `${rp(v)} D` : `${rp(-v)} K`; };
    const t = d.totals ?? {};
    return [
      `**Neraca saldo — ${name(d.scope)} · ${d.period?.label ?? ''}**`, '',
      table(['Akun', 'Debit', 'Kredit', 'Saldo akhir'], ['l', 'r', 'r', 'r'], shown.map((r) => [`${r.code} ${r.name}`, rp(r.debit), rp(r.credit), end(r)])),
      '',
      `- ${moved.length ? `Menampilkan ${shown.length} dari ${moved.length} akun yang bermutasi pada periode ini.` : `Tidak ada mutasi pada periode ini; menampilkan ${shown.length} dari ${all.length} akun.`}`,
      `- Total mutasi: debit ${rp(t.debit)} · kredit ${rp(t.credit)}.`,
      `- Total saldo akhir: debit ${rp(t.endD)} · kredit ${rp(t.endK)} — ${d.balanced ? '**seimbang**' : '⚠ **tidak seimbang**'}.`,
    ].join('\n');
  },

  konsolidasi: (d) => {
    const k: any[] = d.kpiPerCabang ?? [];
    const withRev = k.filter((r) => num(r.revenue) > 0);
    const lowest = [...withRev].sort((a, b) => num(a.net) / num(a.revenue) - num(b.net) / num(b.revenue))[0];
    const best = [...k].sort((a, b) => num(b.net) - num(a.net))[0];
    const is = d.labaRugiGabungan ?? {};
    const elim = (d.eliminasi ?? []).map((e: any) => `${e.name} ${rp(e.amount)}`).join(' ↔ ');
    return [
      `**Kinerja per cabang · ${d.period?.label ?? ''}**`, '',
      table(['Cabang', 'Pendapatan', 'Laba bersih', 'Margin bersih', 'Kas & bank', 'Piutang'], ['l', 'r', 'r', 'r', 'r', 'r'],
        k.map((r) => [r.short || r.name || r.branch, rp(r.revenue), rp(r.net), ratio(num(r.net), num(r.revenue)), rp(r.cash), rp(r.ar)])),
      '',
      `- Gabungan: pendapatan ${rp(is.revenue)}, laba bersih **${rp(is.net)}** (margin ${ratio(num(is.net), num(is.revenue))}).`,
      best ? `- Laba bersih terbesar: **${best.short || best.name}** (${rp(best.net)}).` : null,
      lowest ? `- Margin bersih terendah: **${lowest.short || lowest.name}** (${ratio(num(lowest.net), num(lowest.revenue))}). Buka Laba Rugi cabang tersebut untuk melihat pos beban penyebabnya.` : '- Belum ada pendapatan tercatat pada periode ini.',
      elim ? `- Dieliminasi saat konsolidasi: ${elim}.` : null,
      `- Selisih rekening antar kantor: ${num(d.selisihAntarKantor) ? `⚠ ${rp(d.selisihAntarKantor)}` : 'tidak ada'}.`,
    ].filter((l) => l !== null).join('\n');
  },

  saldo_kas_bank: (d, name) => {
    const acc: any[] = d.accounts ?? [];
    const total = acc.filter((a) => !a.currency || a.currency === 'IDR').reduce((s, a) => s + num(a.balance), 0);
    return [
      `**Saldo kas & bank — ${name(d.scope)} · ${d.period?.label ?? ''}**`, '',
      acc.length ? table(['Rekening', 'Cabang', 'Nomor', 'Saldo'], ['l', 'l', 'l', 'r'], [
        ...acc.map((a) => [a.name, a.branch ?? a.branchCode, a.accountNoMasked ?? '', money(a.balance, a.currency)]),
        [acc.some((a) => a.currency && a.currency !== 'IDR') ? '**Total rekening Rupiah**' : '**Total**', '', '', `**${rp(total)}**`],
      ]) : 'Belum ada rekening kas/bank pada cakupan ini.',
    ].join('\n');
  },

  piutang_usaha: (d, name) => subledger(d, name, 'Piutang usaha', 'pelanggan', 'faktur_terbuka', 'pelanggan', 'customerName'),
  hutang_usaha: (d, name) => subledger(d, name, 'Hutang usaha', 'pemasok', 'tagihan_terbuka', 'pemasok', 'supplierName'),

  rekonsiliasi: (d, name) => {
    const checks: any[] = d.checks ?? [];
    const bad = checks.filter((c) => !c.ok);
    const pending = (d.postingSummary ?? []).reduce((s: number, p: any) => s + num(p.pending), 0);
    const fmt = (c: any, v: unknown) => (c.count ? idNum.format(num(v)) : rp(v));
    return [
      `**Rekonsiliasi subledger ↔ buku besar — ${name(d.scope)} · ${d.period?.label ?? ''}**`, '',
      bad.length ? `⚠ **${bad.length} dari ${checks.length}** pemeriksaan memiliki selisih.` : `✓ Seluruh **${checks.length}** pemeriksaan cocok (tanpa selisih).`, '',
      table(['Pemeriksaan', 'Subledger', 'Buku besar', 'Selisih', 'Status'], ['l', 'r', 'r', 'r', 'l'],
        [...bad, ...checks.filter((c) => c.ok)].map((c) => [c.label, fmt(c, c.subledger), fmt(c, c.ledger), fmt(c, c.diff), c.ok ? 'cocok' : 'SELISIH'])),
      '', `- Jurnal otomatis yang belum diposting: ${pending}.`,
    ].join('\n');
  },

  daftar_jurnal: (d, _name, input) => {
    const list: any[] = d.data ?? [];
    const m = d.meta ?? {};
    const status = typeof input.status === 'string' ? input.status : null;
    const counts = Object.entries(m.statusCounts ?? {}).map(([k, v]) => `${JOURNAL_STATUS[k] ?? k} ${v}`).join(' · ');
    return [
      `**Jurnal${status ? ` ${JOURNAL_STATUS[status]}` : ''} · ${m.period?.label ?? ''}** — ${num(m.total)} jurnal`,
      counts ? `Seluruh jurnal periode ini menurut status: ${counts}.` : '', '',
      list.length ? table(['Nomor', 'Tanggal', 'Cabang', 'Uraian', 'Status', 'Total'], ['l', 'l', 'l', 'l', 'l', 'r'],
        list.slice(0, 10).map((j) => [j.journalNo ?? '(draf)', j.date, j.branch, String(j.description ?? '').slice(0, 60), j.statusLabel ?? j.status, rp(j.total)]))
        : status ? `Tidak ada jurnal berstatus ${JOURNAL_STATUS[status]}.` : 'Tidak ada jurnal pada periode ini.',
      list.length > 10 ? `\n_Menampilkan 10 dari ${num(m.total)} jurnal. Buka menu Jurnal Umum untuk daftar lengkap._` : '',
    ].join('\n').trim();
  },

  bagan_akun: (d, name) => {
    const acc: any[] = d.accounts ?? [];
    return [
      `**Bagan akun — ${name(d.scope)}** (${acc.length} akun)`, '',
      table(['Kode', 'Nama', 'Kategori', 'Saldo'], ['l', 'l', 'l', 'r'], acc.slice(0, 40).map((a) => [a.kode, a.nama, a.kategori ?? a.jenis, rp(a.saldo)])),
      acc.length > 40 ? `\n_Menampilkan 40 dari ${acc.length} akun._` : '',
    ].join('\n').trim();
  },

  kartu_buku_besar: (d, name) => {
    const lines: any[] = (d.mutasiTerakhir ?? []).slice(-10);
    return [
      `**Kartu buku besar ${d.account?.code ?? ''} ${d.account?.name ?? ''} — ${name(d.scope)} · ${d.period?.label ?? ''}**`, '',
      table(['Ringkasan', 'Jumlah'], ['l', 'r'], [['Saldo awal', rp(d.opening)], ['Debit', rp(d.debit)], ['Kredit', rp(d.credit)], ['**Saldo akhir**', `**${rp(d.ending)}**`]]),
      ...(lines.length ? ['', `**Mutasi terakhir** (${lines.length} dari ${num(d.jumlahMutasi)})`, '',
        table(['Tanggal', 'Jurnal', 'Uraian', 'Debit', 'Kredit', 'Saldo'], ['l', 'l', 'l', 'r', 'r', 'r'], lines.map((l) => [l.tanggal, l.jurnal, String(l.uraian ?? '').slice(0, 50), rp(l.debit), rp(l.kredit), rp(l.saldo)]))] : ['', 'Tidak ada mutasi pada periode ini.']),
    ].join('\n');
  },
};

function subledger(d: any, name: Names, title: string, partyLabel: string, openKey: string, partyKey: string, partyName: string): string {
  const k = d.kpi ?? {};
  const parties: any[] = (d[partyKey] ?? []).slice().sort((a: any, b: any) => num(b.open) - num(a.open)).slice(0, 5);
  const open: any[] = d[openKey] ?? [];
  return [
    `**${title} — ${name(d.cakupan)} · per ${d.per_tanggal ?? ''}**`, '',
    table(['Indikator', 'Nilai'], ['l', 'r'], [
      ['Total terbuka', rp(k.total)], ['Lewat jatuh tempo', `${rp(k.overdue)} (${ratio(num(k.overdue), num(k.total))})`], ['Jumlah dokumen terbuka', String(num(k.count))],
      ...(k.pendingCount ? [['Pembayaran sedang diproses', `${num(k.pendingCount)} · ${rp(k.pendingAmount)}`]] : []),
      ['Cocok dengan buku besar', k.reconciled ? 'ya' : `tidak (buku besar ${rp(k.ledger)})`],
    ]),
    ...((d.umur ?? []).some((a: any) => num(a.value)) ? ['', '**Umur saldo**', '', table(['Kelompok', 'Dokumen', 'Nilai'], ['l', 'r', 'r'], (d.umur ?? []).map((a: any) => [a.label, String(num(a.count)), rp(a.value)]))] : []),
    ...(parties.length ? ['', `**Saldo terbesar per ${partyLabel}**`, '', table([partyLabel[0].toUpperCase() + partyLabel.slice(1), 'Terbuka', 'Lewat jatuh tempo', 'Tertua (hari)'], ['l', 'r', 'r', 'r'],
      parties.map((p) => [p[partyName] ?? p.name ?? '', rp(p.open), rp(p.overdue), String(num(p.oldestDays))]))] : []),
    ...(open.length ? ['', `- Dokumen paling lama terlambat: ${open.slice().sort((a, b) => num(b.hari_terlambat) - num(a.hari_terlambat))[0].nomor}.`] : []),
  ].join('\n');
}

const TOPICS = [
  ['ringkasan_kpi', 'Ringkasan kinerja & target — "bagaimana kinerja periode ini?"'],
  ['laba_rugi', 'Laba rugi & beban terbesar — "berapa laba bersih Jakarta bulan Agustus?"'],
  ['neraca', 'Neraca (aset, liabilitas, ekuitas) — "tampilkan neraca"'],
  ['neraca_saldo', 'Neraca saldo — "neraca saldo kuartal III"'],
  ['konsolidasi', 'Perbandingan antar cabang — "cabang mana yang marginnya paling rendah?"'],
  ['saldo_kas_bank', 'Saldo kas & bank per rekening — "berapa saldo bank?"'],
  ['piutang_usaha', 'Piutang usaha & umur piutang — "piutang yang lewat jatuh tempo"'],
  ['hutang_usaha', 'Hutang usaha ke pemasok — "berapa hutang ke pemasok?"'],
  ['rekonsiliasi', 'Rekonsiliasi subledger ↔ buku besar — "apakah ada selisih rekonsiliasi?"'],
  ['daftar_jurnal', 'Jurnal (mis. yang menunggu posting) — "jurnal yang menunggu posting"'],
  ['kartu_buku_besar', 'Kartu buku besar — "kartu buku besar 1-1101"'],
] as const;

export function helpText(ctx: OfflineContext): string {
  const topics = TOPICS.filter(([t]) => ctx.tools.includes(t));
  return [
    'Asisten sedang berjalan dalam **mode terbatas** (tanpa AI), sehingga hanya dapat menjawab pertanyaan dengan topik yang dikenali. Topik yang tersedia untuk Anda:', '',
    ...topics.map(([, d]) => `- ${d}`), '',
    'Sebutkan nama cabang (mis. Jakarta, Surabaya) atau bulan/periode (mis. Agustus 2026, 2026-Q3) bila ingin di luar pilihan di layar.', '',
    'Untuk analisis bebas dengan bahasa sehari-hari, administrator dapat mengaktifkan AI dengan mengisi `ANTHROPIC_API_KEY` di server.',
  ].join('\n');
}

const READ_ONLY = /^\s*(tolong\s+|mohon\s+|silakan\s+)?(buat(kan)?|posting(kan)?|hapus|balik(kan)?|batalkan|tutup|ubah|edit|setujui)\b/;

export async function answerOffline(question: string, ctx: OfflineContext, run: ToolRunner): Promise<OfflineAnswer> {
  const q = question.toLowerCase().replace(/\s+/g, ' ');
  if (READ_ONLY.test(q)) {
    return { reply: 'Asisten hanya dapat **membaca** data. Membuat, memposting, membalik, atau menghapus jurnal serta menutup periode dilakukan lewat menu terkait di aplikasi dan melalui alur persetujuan.', used: [] };
  }
  const intents = detectIntents(q, ctx);
  if (!intents.length) return { reply: helpText(ctx), used: [] };

  const branch = detectBranch(q, ctx);
  const period = detectPeriod(q, ctx);
  const branchName = new Map(ctx.branches.map((b) => [b.code, b.short || b.name]));
  const name: Names = (code) => (code === 'ALL' ? ctx.allLabel ?? 'Semua cabang' : branchName.get(code) ?? code);
  const used: OfflineAnswer['used'] = [];
  const parts: string[] = [];

  for (const it of intents) {
    if (!ctx.tools.includes(it.tool)) {
      const label = TOPICS.find(([t]) => t === it.tool)?.[1].split(' — ')[0] ?? it.tool;
      parts.push(`⚠ ${label}: Anda tidak memiliki izin untuk membaca data ini.`);
      continue;
    }
    const input: Record<string, unknown> = { ...it.input };
    /* Konsolidasi selalu lintas cabang; daftar jurnal tidak menerima periode. */
    if (branch && it.tool !== 'konsolidasi') input.cabang = branch;
    if (period && it.tool !== 'daftar_jurnal') input.periode = period;
    const res = await run(it.tool, input);
    used.push({ name: it.tool, input, ok: res.ok });
    if (!res.ok) { parts.push(`⚠ ${res.message}`); continue; }
    parts.push(FORMATTERS[it.tool]?.(res.data, name, input) ?? '```\n' + JSON.stringify(res.data, null, 2).slice(0, 3000) + '\n```');
  }
  return { reply: parts.join('\n\n---\n\n'), used };
}
