// Data rujukan metodologi. Diasingkan daripada cadangan model AI.
// PENTING: nama Bahasa Melayu COFOG ialah terjemahan kerja; carta akaun ialah CONTOH dan mesti disahkan
// dengan carta akaun rasmi mengikut tahun sebelum produksi.
import type { EObjectCode } from '../engine/types.js';

export const COFOG_VERSION = {
  id: 'COFOG-1999-UN',
  label: 'COFOG 1999 (UN) — seperti digunakan dalam IMF GFSM 2014',
  source: 'United Nations, Classification of the Functions of Government (COFOG), 1999; IMF GFSM 2014 Jadual 6.1. Terjemahan Bahasa Melayu ialah terjemahan kerja dan perlu disahkan.',
};

// [kod, nama BM (terjemahan kerja), nama EN]
export const COFOG: [string, string, string][] = [
  ['01', 'Perkhidmatan Awam Am', 'General public services'],
  ['01.1', 'Organ eksekutif dan perundangan, hal ehwal kewangan dan fiskal, hal ehwal luar', 'Executive and legislative organs, financial and fiscal affairs, external affairs'],
  ['01.2', 'Bantuan ekonomi luar negara', 'Foreign economic aid'],
  ['01.3', 'Perkhidmatan am', 'General services'],
  ['01.4', 'Penyelidikan asas', 'Basic research'],
  ['01.5', 'R&D perkhidmatan awam am', 'R&D General public services'],
  ['01.6', 'Perkhidmatan awam am t.t.t.l.', 'General public services n.e.c.'],
  ['01.7', 'Transaksi hutang awam', 'Public debt transactions'],
  ['01.8', 'Pindahan bersifat am antara peringkat kerajaan', 'Transfers of a general character between different levels of government'],
  ['02', 'Pertahanan', 'Defence'],
  ['02.1', 'Pertahanan ketenteraan', 'Military defence'],
  ['02.2', 'Pertahanan awam', 'Civil defence'],
  ['02.3', 'Bantuan ketenteraan luar negara', 'Foreign military aid'],
  ['02.4', 'R&D pertahanan', 'R&D Defence'],
  ['02.5', 'Pertahanan t.t.t.l.', 'Defence n.e.c.'],
  ['03', 'Ketenteraman Awam dan Keselamatan', 'Public order and safety'],
  ['03.1', 'Perkhidmatan polis', 'Police services'],
  ['03.2', 'Perkhidmatan perlindungan kebakaran', 'Fire-protection services'],
  ['03.3', 'Mahkamah', 'Law courts'],
  ['03.4', 'Penjara', 'Prisons'],
  ['03.5', 'R&D ketenteraman awam dan keselamatan', 'R&D Public order and safety'],
  ['03.6', 'Ketenteraman awam dan keselamatan t.t.t.l.', 'Public order and safety n.e.c.'],
  ['04', 'Hal Ehwal Ekonomi', 'Economic affairs'],
  ['04.1', 'Hal ehwal ekonomi, perdagangan dan buruh am', 'General economic, commercial and labour affairs'],
  ['04.2', 'Pertanian, perhutanan, perikanan dan pemburuan', 'Agriculture, forestry, fishing and hunting'],
  ['04.3', 'Bahan api dan tenaga', 'Fuel and energy'],
  ['04.4', 'Perlombongan, pembuatan dan pembinaan', 'Mining, manufacturing and construction'],
  ['04.5', 'Pengangkutan', 'Transport'],
  ['04.6', 'Komunikasi', 'Communication'],
  ['04.7', 'Industri lain', 'Other industries'],
  ['04.8', 'R&D hal ehwal ekonomi', 'R&D Economic affairs'],
  ['04.9', 'Hal ehwal ekonomi t.t.t.l.', 'Economic affairs n.e.c.'],
  ['05', 'Perlindungan Alam Sekitar', 'Environmental protection'],
  ['05.1', 'Pengurusan sisa', 'Waste management'],
  ['05.2', 'Pengurusan air sisa', 'Waste water management'],
  ['05.3', 'Pengurangan pencemaran', 'Pollution abatement'],
  ['05.4', 'Perlindungan biodiversiti dan landskap', 'Protection of biodiversity and landscape'],
  ['05.5', 'R&D perlindungan alam sekitar', 'R&D Environmental protection'],
  ['05.6', 'Perlindungan alam sekitar t.t.t.l.', 'Environmental protection n.e.c.'],
  ['06', 'Perumahan dan Kemudahan Komuniti', 'Housing and community amenities'],
  ['06.1', 'Pembangunan perumahan', 'Housing development'],
  ['06.2', 'Pembangunan komuniti', 'Community development'],
  ['06.3', 'Bekalan air', 'Water supply'],
  ['06.4', 'Lampu jalan', 'Street lighting'],
  ['06.5', 'R&D perumahan dan kemudahan komuniti', 'R&D Housing and community amenities'],
  ['06.6', 'Perumahan dan kemudahan komuniti t.t.t.l.', 'Housing and community amenities n.e.c.'],
  ['07', 'Kesihatan', 'Health'],
  ['07.1', 'Produk, perkakas dan peralatan perubatan', 'Medical products, appliances and equipment'],
  ['07.2', 'Perkhidmatan pesakit luar', 'Outpatient services'],
  ['07.3', 'Perkhidmatan hospital', 'Hospital services'],
  ['07.4', 'Perkhidmatan kesihatan awam', 'Public health services'],
  ['07.5', 'R&D kesihatan', 'R&D Health'],
  ['07.6', 'Kesihatan t.t.t.l.', 'Health n.e.c.'],
  ['08', 'Rekreasi, Kebudayaan dan Agama', 'Recreation, culture and religion'],
  ['08.1', 'Perkhidmatan rekreasi dan sukan', 'Recreational and sporting services'],
  ['08.2', 'Perkhidmatan kebudayaan', 'Cultural services'],
  ['08.3', 'Perkhidmatan penyiaran dan penerbitan', 'Broadcasting and publishing services'],
  ['08.4', 'Perkhidmatan keagamaan dan komuniti lain', 'Religious and other community services'],
  ['08.5', 'R&D rekreasi, kebudayaan dan agama', 'R&D Recreation, culture and religion'],
  ['08.6', 'Rekreasi, kebudayaan dan agama t.t.t.l.', 'Recreation, culture and religion n.e.c.'],
  ['09', 'Pendidikan', 'Education'],
  ['09.1', 'Pendidikan prasekolah dan rendah', 'Pre-primary and primary education'],
  ['09.2', 'Pendidikan menengah', 'Secondary education'],
  ['09.3', 'Pendidikan lepas menengah bukan tertiari', 'Post-secondary non-tertiary education'],
  ['09.4', 'Pendidikan tertiari', 'Tertiary education'],
  ['09.5', 'Pendidikan tidak dapat ditakrif mengikut peringkat', 'Education not definable by level'],
  ['09.6', 'Perkhidmatan sokongan pendidikan', 'Subsidiary services to education'],
  ['09.7', 'R&D pendidikan', 'R&D Education'],
  ['09.8', 'Pendidikan t.t.t.l.', 'Education n.e.c.'],
  ['10', 'Perlindungan Sosial', 'Social protection'],
  ['10.1', 'Sakit dan kecacatan', 'Sickness and disability'],
  ['10.2', 'Usia tua', 'Old age'],
  ['10.3', 'Waris', 'Survivors'],
  ['10.4', 'Keluarga dan kanak-kanak', 'Family and children'],
  ['10.5', 'Pengangguran', 'Unemployment'],
  ['10.6', 'Perumahan', 'Housing'],
  ['10.7', 'Pengecualian sosial t.t.t.l.', 'Social exclusion n.e.c.'],
  ['10.8', 'R&D perlindungan sosial', 'R&D Social protection'],
  ['10.9', 'Perlindungan sosial t.t.t.l.', 'Social protection n.e.c.'],
];
export const cofogDefinitionRef = (code: string) => `COFOG 1999 (UN), kod ${code}`;
export const cofogName = (code: string) => COFOG.find((c) => c[0] === code)?.[1] ?? null;

export const CHART_VERSION = {
  id: 'CA-CONTOH-2022',
  label: 'Carta akaun CONTOH (2022 dan seterusnya) — belum disahkan',
  note: 'Struktur Objek Am → Objek Sebagai → Objek Kumpulan Lanjut → Objek Lanjut. Kod dan nama ialah contoh untuk pembangunan; sahkan dengan carta akaun kerajaan rasmi mengikut tahun.',
};

// [kod, aras, induk, nama, komponen, bendera]
export const OBJECT_CODES: [string, number, string | null, string, EObjectCode['component'], string[]][] = [
  ['10000', 1, null, 'Emolumen', 'buruh', []],
  ['11000', 2, '10000', 'Gaji dan upahan', 'buruh', []],
  ['12000', 2, '10000', 'Elaun tetap', 'buruh', []],
  ['13000', 2, '10000', 'Sumbangan berkanun untuk kakitangan', 'buruh', []],
  ['14000', 2, '10000', 'Elaun lebih masa', 'buruh', []],
  ['15000', 2, '10000', 'Faedah kewangan lain', 'buruh', []],
  ['20000', 1, null, 'Perkhidmatan dan Bekalan', 'bekalan', []],
  ['21000', 2, '20000', 'Perjalanan dan sara hidup', 'bekalan', []],
  ['22000', 2, '20000', 'Pengangkutan barang', 'bekalan', []],
  ['23000', 2, '20000', 'Perhubungan dan utiliti', 'bekalan', []],
  ['24000', 2, '20000', 'Sewaan', 'bekalan', []],
  ['25000', 2, '20000', 'Bekalan bahan makanan dan minuman', 'bekalan', []],
  ['26000', 2, '20000', 'Bekalan bahan mentah dan bahan penyenggaraan', 'bekalan', []],
  ['27000', 2, '20000', 'Bekalan dan bahan lain', 'bekalan', []],
  ['28000', 2, '20000', 'Penyenggaraan dan pembaikan kecil', 'bekalan', []],
  ['29000', 2, '20000', 'Perkhidmatan ikhtisas, perkhidmatan lain yang dibeli dan hospitaliti', 'bekalan', []],
  ['29300', 3, '29000', 'Subkod 29300 (contoh) — perlu semakan dwi-kira kos buruh', 'bekalan', ['semak_dwi_kira_buruh']],
  ['30000', 1, null, 'Aset', 'aset', []],
  ['35000', 2, '30000', 'Harta modal (contoh)', 'aset', []],
  ['40000', 1, null, 'Pemberian dan Kenaan Bayaran Tetap', 'pemberian', []],
  ['42000', 2, '40000', 'Pemberian dan pindahan kepada isi rumah (contoh)', 'pemberian', []],
  ['46000', 2, '40000', 'Pencen dan ganjaran (contoh)', 'pemberian', []],
  ['47000', 2, '40000', 'Pampasan (contoh)', 'pemberian', []],
  ['48000', 2, '40000', 'Bayaran berkaitan hutang (contoh)', 'pemberian', []],
  ['50000', 1, null, 'Perbelanjaan Lain', 'lain', []],
];


// ===== Carta akaun rasmi: Objek Am dan Objek Sebagai mengikut buku Anggaran Perbelanjaan Persekutuan 2024 (Lampiran C) =====
export const OFFICIAL_CHART = {
  id: 'BELANJAWAN-PERSEKUTUAN-2024',
  label: 'Objek Am dan Objek Sebagai — Anggaran Perbelanjaan Persekutuan 2024 (Lampiran C, Kementerian Kewangan)',
  note: 'Disalin daripada Lampiran C “Ringkasan Anggaran Perbelanjaan Mengurus Tahun 2024 mengikut Objek Sebagai dan Am”. Objek Lanjut di bawah Objek Sebagai boleh ditambah oleh MPC mengikut keperluan.',
};
// [kod, aras, induk, nama, komponen, bendera, peruntukan mengurus 2024 (RM)]
export const OFFICIAL_OBJECT_CODES: [string, number, string | null, string, EObjectCode['component'], string[], string][] = [
  ['10000', 1, null, 'Emolumen', 'buruh', [], '95640670600'],
  ['11000', 2, '10000', 'Gaji dan Upahan', 'buruh', [], '72001712900'],
  ['12000', 2, '10000', 'Elaun/Imbuhan Tetap', 'buruh', [], '19249566500'],
  ['13000', 2, '10000', 'Sumbangan Berkanun untuk Kakitangan', 'buruh', [], '1586528200'],
  ['14000', 2, '10000', 'Bayaran Lebih Masa', 'buruh', [], '1736175500'],
  ['15000', 2, '10000', 'Faedah-faedah Kewangan yang Lain', 'buruh', [], '1057927700'],
  ['16000', 2, '10000', 'Bayaran Elaun Khas', 'buruh', [], '2738500'],
  ['17000', 2, '10000', 'Bayaran Imbuhan Tahunan dan Bantuan Kewangan', 'buruh', [], '6021300'],
  ['20000', 1, null, 'Perkhidmatan dan Bekalan', 'bekalan', [], '38009189600'],
  ['21000', 2, '20000', 'Perbelanjaan Perjalanan dan Sara Hidup', 'bekalan', [], '1173749200'],
  ['22000', 2, '20000', 'Pengangkutan Barang-barang', 'bekalan', [], '189118100'],
  ['23000', 2, '20000', 'Perhubungan dan Utiliti', 'bekalan', [], '3520230100'],
  ['24000', 2, '20000', 'Sewaan', 'bekalan', [], '2611791000'],
  ['25000', 2, '20000', 'Bahan-bahan Makanan dan Minuman', 'bekalan', [], '752707900'],
  ['26000', 2, '20000', 'Bekalan Bahan Mentah dan Bahan Penyelenggaraan dan Pembaikan', 'bekalan', [], '1657839900'],
  ['27000', 2, '20000', 'Bekalan dan Bahan Lain', 'bekalan', [], '7662541200'],
  ['28000', 2, '20000', 'Penyelenggaraan dan Pembaikan Kecil yang Dibeli', 'bekalan', [], '5565822800'],
  ['29000', 2, '20000', 'Perkhidmatan Iktisas dan Perkhidmatan Lain yang Dibeli dan Hospitaliti', 'bekalan', [], '14875389400'],
  ['30000', 1, null, 'Aset', 'aset', [], '1703546200'],
  ['31000', 2, '30000', 'Tanah dan Pembaikan Tanah', 'aset', [], '3060000'],
  ['32000', 2, '30000', 'Bangunan dan Pembaikan Bangunan', 'aset', [], '129509700'],
  ['33000', 2, '30000', 'Kemudahan dan Pembaikan Kemudahan', 'aset', [], '13120000'],
  ['34000', 2, '30000', 'Kenderaan dan Jentera', 'aset', [], '421170200'],
  ['35000', 2, '30000', 'Harta Modal yang Lain', 'aset', [], '714977900'],
  ['36000', 2, '30000', 'Binatang, Pokok dan Benih', 'aset', [], '1800000'],
  ['37000', 2, '30000', 'Pinjaman', 'aset', [], '0'],
  ['38000', 2, '30000', 'Pelaburan', 'aset', [], '0'],
  ['39000', 2, '30000', 'Aset Tak Ketara', 'aset', [], '419908400'],
  ['40000', 1, null, 'Pemberian dan Kenaan Bayaran Tetap', 'pemberian', [], '167572128800'],
  ['41000', 2, '40000', 'Biasiswa, Dermasiswa dan Bantuan Pelajaran', 'pemberian', [], '668487200'],
  ['42000', 2, '40000', 'Pemberian Dalam Negeri', 'pemberian', [], '84374600900'],
  ['43000', 2, '40000', 'Pemberian ke Luar Negeri', 'pemberian', [], '343007800'],
  ['44000', 2, '40000', 'Tuntutan Insuran dan Pampasan', 'pemberian', [], '303224200'],
  ['45000', 2, '40000', 'Faedah, Dividen dan Kenaan Bayar Hutang Negara yang Lain', 'pemberian', [], '49936732800'],
  ['46000', 2, '40000', 'Pencen', 'pemberian', [], '26000134000'],
  ['47000', 2, '40000', 'Ganjaran', 'pemberian', [], '5129670500'],
  ['48000', 2, '40000', 'Gantian Cuti Rehat', 'pemberian', [], '816271400'],
  ['50000', 1, null, 'Perbelanjaan-perbelanjaan Lain', 'lain', [], '874464800'],
  ['51000', 2, '50000', 'Pulangan Balik dan Hapuskira', 'lain', [], '533502000'],
  ['52000', 2, '50000', 'Bayaran-bayaran Lain', 'lain', [], '340959500'],
  ['58000', 2, '50000', 'Cukai', 'lain', [], '3300'],
];

// Vot mengikut buku Anggaran Perbelanjaan Persekutuan 2024 (MOF, 13 Okt 2023): [kod, nama, bekalan RM, pembangunan RM].
// Tanggungan (T) disenaraikan tanpa amaun. Jumlah Bekalan RM214,554,264,300; Pembangunan RM92,000,000,000.
export const VOT_2024: [string, string, string | null, string | null][] = [
  ['T.1', 'Peruntukan Diraja Bagi S.P.B. Yang Di-Pertuan Agong', null, null],
  ['T.2', 'Elaun-elaun Diraja', null, null],
  ['T.3', 'Ketua Hakim Negara, Hakim Besar dan Hakim', null, null],
  ['T.4', 'Ketua Audit Negara', null, null],
  ['T.5', 'Yang di-Pertua Dewan Rakyat', null, null],
  ['T.6', 'Yang di-Pertua Dewan Negara', null, null],
  ['T.7', 'Suruhanjaya Pilihan Raya', null, null],
  ['T.8', 'Suruhanjaya Perkhidmatan Kehakiman dan Perundangan', null, null],
  ['T.9', 'Suruhanjaya Perkhidmatan Awam', null, null],
  ['T.10', 'Suruhanjaya Perkhidmatan Pendidikan', null, null],
  ['T.11', 'Suruhanjaya Pasukan Polis', null, null],
  ['T.12', 'Perbendaharaan', null, null],
  ['T.13', 'Perbelanjaan Kerana Hutang Negara', null, null],
  ['T.14', 'Pencen, Elaun Bersara dan Ganjaran', null, null],
  ['B.1', 'Parlimen Malaysia', '167800200', '0'],
  ['B.2', 'Pejabat Penyimpan Mohor Besar Raja-raja', '3604700', '0'],
  ['B.3', 'Jabatan Audit Negara', '166701600', '0'],
  ['B.4', 'Suruhanjaya Pilihan Raya', '64333500', '0'],
  ['B.5', 'Suruhanjaya Perkhidmatan Awam', '45076500', '0'],
  ['B/P.6', 'Jabatan Perdana Menteri', '4964571000', '7085882300'],
  ['B/P.7', 'Jabatan Perkhidmatan Awam', '479500000', '1138426800'],
  ['B.8', 'Jabatan Peguam Negara', '241567100', '0'],
  ['B.9', 'Suruhanjaya Pencegahan Rasuah Malaysia', '313000600', '0'],
  ['B/P.10', 'Perbendaharaan', '4414561900', '12594013800'],
  ['B.11', 'Perkhidmatan Am Perbendaharaan', '47903236700', '0'],
  ['B.12', 'Peruntukan kepada Kumpulan Wang Terkanun', '1660700400', '0'],
  ['B/P.13', 'Kementerian Luar Negeri', '916848600', '209750300'],
  ['B/P.14', 'Kementerian Perpaduan Negara', '547590900', '88231000'],
  ['B/P.15', 'Kementerian Ekonomi', '551686500', '2959298300'],
  ['B/P.20', 'Kementerian Perladangan dan Komoditi', '428310200', '304396900'],
  ['B/P.21', 'Kementerian Pertanian dan Keterjaminan Makanan', '4416168800', '1754514300'],
  ['B/P.22', 'Kementerian Kemajuan Desa dan Wilayah', '4115413600', '7439174800'],
  ['B/P.23', 'Kementerian Sumber Asli, Alam Sekitar dan Perubahan Iklim', '1702499200', '5430491100'],
  ['B/P.24', 'Kementerian Pelaburan, Perdagangan dan Industri', '640811600', '1310902500'],
  ['B/P.25', 'Kementerian Perdagangan Dalam Negeri dan Kos Sara Hidup', '1813000000', '67011000'],
  ['B/P.26', 'Kementerian Pembangunan Usahawan dan Koperasi', '231771500', '547007000'],
  ['B/P.27', 'Kementerian Kerja Raya', '949372700', '8561817900'],
  ['B/P.28', 'Kementerian Pengangkutan', '1642026100', '4645604800'],
  ['B/P.30', 'Kementerian Sains, Teknologi dan Inovasi', '705625500', '535882800'],
  ['B/P.31', 'Kementerian Pelancongan, Seni dan Budaya', '933539300', '150022800'],
  ['B.40', 'Suruhanjaya Perkhidmatan Pendidikan', '22023900', '0'],
  ['B/P.42', 'Kementerian Kesihatan', '35150181800', '6067634700'],
  ['B/P.43', 'Kementerian Pembangunan Kerajaan Tempatan', '1868236300', '3778802300'],
  ['B/P.45', 'Kementerian Belia dan Sukan', '632722100', '491833500'],
  ['B/P.46', 'Kementerian Sumber Manusia', '889552900', '578026000'],
  ['B/P.47', 'Kementerian Komunikasi dan Digital', '1048270300', '1800976500'],
  ['B/P.48', 'Kementerian Pembangunan Wanita, Keluarga dan Masyarakat', '3256997500', '265784800'],
  ['B/P.60', 'Kementerian Pertahanan', '12678525900', '7052971800'],
  ['B/P.62', 'Kementerian Dalam Negeri', '13984821600', '5079227800'],
  ['B/P.63', 'Kementerian Pendidikan', '52790824900', '5935634700'],
  ['B/P.64', 'Kementerian Pendidikan Tinggi', '12212788400', '4126679500'],
  ['P.70', 'Simpanan Luar Jangka', '0', '2000000000'],
];

// Perbelanjaan mengurus Kerajaan Persekutuan (RM juta) — buku Tinjauan Ekonomi (MOF), jadual “Perangkaan Penting dan Unjuran”.
export const FEDERAL_OPEX: { year: number; amount: string; status: 'sebenar' | 'anggaran' | 'belanjawan'; source: string }[] = [
  { year: 2022, amount: '292693', status: 'sebenar', source: 'Tinjauan Ekonomi 2024' },
  { year: 2023, amount: '300140', status: 'anggaran', source: 'Tinjauan Ekonomi 2024 (anggaran disemak)' },
  { year: 2024, amount: '303800', status: 'belanjawan', source: 'Tinjauan Ekonomi 2024; Anggaran Perbelanjaan Persekutuan 2024' },
  { year: 2025, amount: '330776', status: 'sebenar', source: 'Tinjauan Ekonomi 2027' },
  { year: 2026, amount: '363055', status: 'anggaran', source: 'Tinjauan Ekonomi 2027 (anggaran disemak)' },
  { year: 2027, amount: '376840', status: 'belanjawan', source: 'Tinjauan Ekonomi 2027 (anggaran belanjawan, tidak termasuk langkah Belanjawan 2027)' },
];
export function objectCodeMap(): Map<string, EObjectCode> {
  const m = new Map<string, EObjectCode>();
  for (const [code, level, parent, name, component, flags] of OBJECT_CODES) {
    m.set(code, { code, level, parent, name, component, flags, verification: 'contoh_belum_disahkan' });
  }
  return m;
}

export const DEMO_DEFLATOR_VERSION = { id: 'DEMO-ILUSTRASI-2022', label: 'Indeks harga ilustrasi demo (2022 = 100, 2023 = 110)', base_year: 2022, source: 'Ilustrasi demonstrasi sahaja — bukan deflator rasmi.' };
export const DEMO_DEFLATORS: { component: 'buruh' | 'bekalan' | 'cfc'; category: string; year: number; index: string }[] = [
  { component: 'buruh', category: '*', year: 2022, index: '100' },
  { component: 'buruh', category: '*', year: 2023, index: '110' },
  { component: 'bekalan', category: '*', year: 2022, index: '100' },
  { component: 'bekalan', category: '*', year: 2023, index: '110' },
  { component: 'cfc', category: '*', year: 2022, index: '100' },
  { component: 'cfc', category: '*', year: 2023, index: '110' },
];
export const DEMO_CFC_VERSION = { id: 'DEMO-KADAR-CFC-2022', label: 'Kadar CFC ilustrasi demo', source: 'Ilustrasi demonstrasi sahaja — bukan kadar rujukan MPC.' };
// Kadar CFC seunit = kos penggantian seunit ÷ hayat guna (garis lurus, nilai baki sifar)
export const DEMO_CFC_RATES = [
  { asset_class: 'ict', year: 2022, unit: 'unit', rc: '5000', life: '5' },
  { asset_class: 'ict', year: 2023, unit: 'unit', rc: '5500', life: '5' },
  { asset_class: 'perabot', year: 2022, unit: 'unit', rc: '1000', life: '10' },
  { asset_class: 'perabot', year: 2023, unit: 'unit', rc: '1100', life: '10' },
  { asset_class: 'mesin_peralatan', year: 2022, unit: 'unit', rc: '10000', life: '10' },
  { asset_class: 'mesin_peralatan', year: 2023, unit: 'unit', rc: '11000', life: '10' },
  { asset_class: 'kenderaan', year: 2022, unit: 'unit', rc: '100000', life: '10' },
  { asset_class: 'kenderaan', year: 2023, unit: 'unit', rc: '110000', life: '10' },
  { asset_class: 'bangunan', year: 2022, unit: 'm2', rc: '3000', life: '50' },
  { asset_class: 'bangunan', year: 2023, unit: 'm2', rc: '3300', life: '50' },
];

export const OFFICIAL_DEFLATOR_VERSION = { id: 'RASMI-BELUM-DITERBITKAN', label: 'Deflator rasmi — belum dibekalkan (perlu diterbitkan oleh Pentadbir MPC)', base_year: 2022, source: 'Belum dibekalkan' };
export const OFFICIAL_CFC_VERSION = { id: 'RASMI-KADAR-CFC-BELUM-DITERBITKAN', label: 'Kadar CFC rujukan MPC — belum dibekalkan', source: 'Belum dibekalkan' };

export const ASSET_CLASSES: [string, string][] = [
  ['bangunan', 'Bangunan'], ['kenderaan', 'Kenderaan'], ['ict', 'Perkakasan ICT'], ['mesin_peralatan', 'Mesin/peralatan operasi'],
  ['perabot', 'Perabot'], ['infrastruktur', 'Infrastruktur'], ['perisian', 'Perisian dipermodalkan'], ['tanah', 'Tanah (tiada CFC)'],
  ['kewangan', 'Pinjaman/pelaburan kewangan (tiada CFC)'], ['lain', 'Lain-lain'],
];

export const ATKINSON_CRITERIA: [number, string, string][] = [
  [1, 'Liputan perkhidmatan', 'Sejauh mana output meliputi perkhidmatan fungsi, serta jurang yang masih ada.'],
  [2, 'Perubahan kualiti', 'Bagaimana perubahan kualiti dikesan dan sama ada indikator boleh menangkapnya.'],
  [3, 'Ujian dengan rekod operasi', 'Indikator telah diuji dengan rekod operasi sebenar.'],
  [4, 'Implikasi terhadap tafsiran produktiviti', 'Kesan pilihan indikator terhadap tafsiran pertumbuhan produktiviti.'],
  [5, 'Pemilik dan semakan berkala', 'Pemilik indikator dan aturan semakan berkala.'],
];
