<script setup lang="ts">
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { landingFor } from '@/router';
import Icon from '@/components/Icon.vue';
import { useSession } from '@/stores/session';
import { useContext } from '@/stores/context';

const session = useSession();
const ctx = useContext();
const router = useRouter();
const route = useRoute();
const email = ref('');
const password = ref('');
const error = ref('');
const busy = ref(false);
const year = new Date().getFullYear();

/* Ringkasan modul untuk panel informasi fitur di halaman masuk. */
const FEATURES = [
  { icon: 'ledger', title: 'Keuangan & Buku Besar', desc: 'Jurnal umum, bagan akun bertingkat, kas & bank, rekonsiliasi, setoran pajak.' },
  { icon: 'layers', title: 'Multi-cabang & Konsolidasi', desc: 'Laporan per cabang dan konsolidasi dengan eliminasi RK antar kantor.' },
  { icon: 'cart', title: 'Penjualan, Pembelian & POS', desc: 'Penawaran hingga faktur, PR–RFQ–PO, piutang & hutang, kasir.' },
  { icon: 'boxes', title: 'Persediaan & Produksi', desc: 'Kartu stok, opname, transfer gudang, BOM, dan perintah kerja.' },
  { icon: 'users', title: 'CRM, SDM & Aset', desc: 'Prospek & pipeline, tiket layanan, penggajian, aset tetap & penyusutan.' },
  { icon: 'sparkles', title: 'Anggaran & Asisten AI', desc: 'Anggaran per pusat biaya & proyek, tanya data keuangan ke Asisten AI.' },
];
const TAGS = ['Laporan real-time', 'Ekspor PDF & Excel', 'Peran & izin (RBAC)', 'Jejak audit'];

async function submit() {
  error.value = ''; busy.value = true;
  try {
    await session.login(email.value.trim(), password.value);
    ctx.reconcile();
    router.push(session.user?.mustChangePassword ? { path: '/profil', query: { wajib: '1' } } : String(route.query.next || landingFor(session)));
  } catch (e) {
    error.value = (e as Error).message || 'Tidak dapat masuk.';
  } finally { busy.value = false; }
}
</script>

<template>
  <div class="su-login">
    <header class="su-login-nav">
      <span class="rail-mark"><Icon name="boxes" /></span>
      <b>ERP Enterprise</b>
      <span class="su-nav-note">Buku besar terpadu per cabang</span>
    </header>

    <main class="su-login-main" id="content">
      <div class="su-login-col">
        <form class="su-login-card" @submit.prevent="submit">
          <div class="su-login-head">
            <h1>Selamat datang kembali</h1>
            <p>Masukkan email dan kata sandi Anda untuk masuk</p>
          </div>
          <div class="field"><label for="email">Email</label><input id="email" v-model="email" class="input" type="email" autocomplete="username" placeholder="nama@perusahaan.co.id" required></div>
          <div class="field"><label for="password">Kata sandi</label><input id="password" v-model="password" class="input" type="password" autocomplete="current-password" placeholder="Kata sandi" required minlength="1"></div>
          <p v-if="error" class="field-hint neg" role="alert">{{ error }}</p>
          <button class="btn btn-primary" type="submit" :disabled="busy">{{ busy ? 'Memeriksa…' : 'Masuk' }}</button>
          <p class="su-login-hint"><Icon name="shield" /><span>Sesi berakhir otomatis setelah 30 menit tidak aktif. Akun terkunci 15 menit setelah 5 kali gagal. Peran keuangan wajib MFA pada lingkungan produksi.</span></p>
        </form>
      </div>

      <div class="su-login-art" aria-hidden="true"><div class="su-login-art-bg"></div></div>

      <section class="su-features" aria-labelledby="fitur-judul">
        <span class="su-features-kicker">Fitur ERP Enterprise</span>
        <h2 id="fitur-judul">Satu platform untuk seluruh operasional bisnis</h2>
        <p class="su-features-lead">Setiap transaksi langsung terposting ke buku besar per cabang, sehingga laporan keuangan dan konsolidasi selalu mutakhir.</p>
        <ul class="su-feature-list">
          <li v-for="f in FEATURES" :key="f.title" class="su-feature">
            <span class="su-feature-ico"><Icon :name="f.icon" /></span>
            <div><b>{{ f.title }}</b><span>{{ f.desc }}</span></div>
          </li>
        </ul>
        <div class="su-feature-tags"><span v-for="t in TAGS" :key="t">{{ t }}</span></div>
      </section>
    </main>

    <footer class="su-login-foot">© {{ year }} ERP Enterprise · Tema Soft UI oleh Creative Tim (MIT)</footer>
  </div>
</template>
