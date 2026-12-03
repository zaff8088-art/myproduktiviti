// Pemformatan paparan (ms-MY, RM, Asia/Kuala_Lumpur). Pengiraan tidak dibuat di sini.
import { d } from '../engine/decimal.js';

const nf = (min: number, max: number) => new Intl.NumberFormat('ms-MY', { minimumFractionDigits: min, maximumFractionDigits: max });
const nf2 = nf(2, 2); const nf0 = nf(0, 4);

export const rm = (x: string | number | null | undefined) => (x === null || x === undefined || x === '' ? '—' : 'RM' + nf2.format(Number(d(x).toFixed(2))));
export const idx = (x: string | null | undefined) => (x === null || x === undefined ? '—' : nf2.format(Number(d(x).toFixed(2))));
export const pct = (x: string | null | undefined, signed = false) => {
  if (x === null || x === undefined) return '—';
  const v = d(x).toFixed(2);
  const s = nf2.format(Number(v));
  return (signed && Number(v) > 0 ? '+' : '') + s + '%';
};
/** Bahagian (0..1) -> peratus */
export const share = (x: string | null | undefined) => (x === null || x === undefined ? '—' : nf2.format(Number(d(x).times(100).toFixed(2))) + '%');
export const num = (x: string | number | null | undefined) => (x === null || x === undefined || x === '' ? '—' : nf0.format(Number(d(x).toFixed(4))));
export const pp = (x: string | null | undefined) => (x === null || x === undefined ? '—' : (Number(d(x).toFixed(2)) > 0 ? '+' : '') + nf2.format(Number(d(x).toFixed(2))) + ' mata %');

export const dt = (x: string | Date | null | undefined) => {
  if (!x) return '—';
  return new Date(x).toLocaleString('ms-MY', { timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

export const MEASURE_LABEL: Record<string, string> = { langsung: 'Langsung', proksi: 'Proksi', belum_dapat_diukur: 'Belum dapat diukur' };
export const DEF_STATUS_LABEL: Record<string, string> = {
  cadangan_sistem: 'Cadangan sistem', semakan_agensi: 'Semakan agensi', disahkan_agensi: 'Disahkan agensi', semakan_mpc: 'Semakan MPC',
  diluluskan: 'Diluluskan', dikembalikan: 'Dikembalikan', ditolak: 'Ditolak',
};
export const VALUE_STATUS_LABEL: Record<string, string> = { nilai: 'Nilai', belum_diisi: 'Belum diisi', tidak_tersedia: 'Tidak tersedia', tidak_berkenaan: 'Tidak berkenaan', tiada_rekod: 'Belum diisi' };
export const ATK_STATUS_LABEL: Record<string, string> = { disokong: 'Disokong bukti', sebahagian: 'Disokong sebahagian', belum_mencukupi: 'Bukti belum mencukupi' };
export const COMPONENT_LABEL: Record<string, string> = { buruh: 'Buruh (10000)', bekalan: 'Bekalan & perkhidmatan (20000)', cfc: 'CFC aset (30000)', aset: 'Perolehan aset (30000)', pemberian: 'Pemberian (40000)', lain: 'Lain-lain' };
export const FLAG_LABEL: Record<string, string> = {
  pecahan_belum_tersedia: 'Pecahan belum tersedia', rekonsiliasi_gagal: 'Rekonsiliasi gagal', baki_induk_belum_dipecahkan: 'Baki induk belum dipecahkan',
  semak_dwi_kira_buruh: 'Semak dwi-kira kos buruh', deflator_hilang: 'Deflator hilang', perbelanjaan_lain_semak_klasifikasi: 'Semak klasifikasi',
  cfc_belum_dapat_dianggarkan: 'CFC belum dapat dianggarkan', tiada_cfc: 'Tiada CFC', harga_tetap_tanpa_deflasi: 'Harga tetap — tanpa deflasi',
};
export const CFC_METHOD_LABEL: Record<string, string> = {
  cfc_tersedia: '1. CFC tersedia & bersumber', daftar_aset: '2. Daftar aset agensi', kadar_rujukan_mpc: '3. Kuantiti × kadar rujukan', belum_dapat_dianggarkan: '4. Belum dapat dianggarkan', tiada_cfc: 'Tiada CFC',
};
export const BASIS_LABEL: Record<string, string> = { jam_kerja: 'Jam kerja', jam_mesin: 'Jam mesin', keluasan: 'Keluasan', kos_rujukan: 'Kuantiti × kos rujukan bebas' };
