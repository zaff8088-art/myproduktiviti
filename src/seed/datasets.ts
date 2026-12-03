// Pembina dataset demo (Agensi XYZ) dan senario klinik. Data tulen tanpa pangkalan data:
// digunakan oleh seed (ditulis ke DB) dan oleh ujian enjin. Semua angka ialah ilustrasi.
import crypto from 'node:crypto';
import { d, sen, D } from '../engine/decimal.js';

export const stableId = (key: string) => {
  const h = crypto.createHash('sha256').update('myproduktiviti:' + key).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

export interface DsOutput {
  id: string; functionId: string; code: string; name: string; unit: string; measureType: 'langsung' | 'proksi' | 'belum_dapat_diukur';
  role: 'utama' | 'sokongan'; recipient: string; completionPoint: string; dedup: string; recordSource: string; qualityCheck: string; definitionId: string;
}
export interface DsRecord {
  id: string; year: number; functionId: string | null; objectCode: string; amount: string; ptjCode: string; ptjName: string;
  votCode: string; votName: string; programme: string; activity: string; description: string; sourceRef: string;
  allocations: { outputId: string; mode: 'rm' | 'peratus'; amount: string; percent: string }[];
  includeInInput?: boolean; exclusionReason?: string;
}
export interface DsAsset {
  id: string; functionId: string; assetClass: string; description: string; unit: 'unit' | 'm2'; openingQty: string;
  objectCode: string; ptjCode: string; votCode: string; sourceRef: string;
  movements: { id: string; year: number; month: number; kind: 'tambah' | 'lupus'; qty: string; note: string }[];
  allocations: { id: string; year: number; outputId: string; qty: string }[];
}
export interface DsBasis { id: string; year: number; functionId: string; basisType: 'jam_kerja'; outputId: string; driver: string; source: string }
export interface Dataset {
  space: 'demo' | 'ujian';
  demoSet?: 'nasional';
  org: { id: string; code: string; name: string; vision: string; objectives: string; mandate: string };
  functions: { id: string; name: string; description: string; beneficiaries: string; recordSources: string; cofogCode: string; sortOrder: number }[];
  services: { id: string; functionId: string; name: string; recipients: string }[];
  outputs: DsOutput[];
  quantities: { id: string; outputId: string; definitionId: string; year: number; value: string; source: string }[];
  records: DsRecord[];
  assets: DsAsset[];
  bases: DsBasis[];
  years: number[];
  /** Bilangan pekerja (setara sepenuh masa) bagi setiap fungsi dan tahun. */
  workforce?: { id: string; functionId: string; year: number; headcount: string; source: string }[];
  /** Penunjuk dan nilai kualiti bagi output terpilih (tiada = tiada pelarasan kualiti). */
  quality?: { indicatorId: string; outputId: string; name: string; unit: string; direction: 'tinggi_lebih_baik' | 'rendah_lebih_baik'; source: string; values: { id: string; year: number; value: string }[] }[];
}

const PTJ = { ptjCode: 'PTJ-DEMO-01', ptjName: 'PTJ rekaan (demo) — bukan kod rasmi' };
const VOT = { votCode: 'V-DEMO', votName: 'Vot rekaan (demo) — bukan kod peruntukan rasmi' };

// COFOG | output | q2022 | q2023 | kos seunit asas | input 2023 pada harga 2022 | unit | nama fungsi | kod COFOG aras 2
export const XYZ_TABLE: [string, string, number, number, number, number, string, string, string][] = [
  ['01', 'Permohonan bayaran balik cukai yang diputuskan', 1000, 1050, 100, 102000, 'permohonan', 'Pemprosesan bayaran balik cukai', '01.1'],
  ['02', 'Hari-unit memenuhi tahap kesiagaan, proksi demo', 100, 100, 1000, 100000, 'hari-unit', 'Kesiagaan pertahanan', '02.1'],
  ['03', 'Insiden kebakaran yang dihadiri', 500, 525, 200, 104000, 'insiden', 'Perkhidmatan bomba dan penyelamat', '03.2'],
  ['04', 'Kilometer-lorong siap disenggara mengikut spesifikasi', 100, 110, 1000, 106000, 'km-lorong', 'Penyenggaraan jalan', '04.5'],
  ['05', 'Tan sisa domestik dikutip', 2000, 2200, 50, 105000, 'tan', 'Kutipan sisa domestik', '05.1'],
  ['06', 'Meter padu air terawat dibekalkan', 50000, 51000, 2, 101000, 'meter padu', 'Bekalan air terawat', '06.3'],
  ['07', 'Konsultasi pesakit luar selesai', 10000, 11000, 24, 246000, 'konsultasi', 'Perkhidmatan klinik pesakit luar', '07.2'],
  ['08', 'Pinjaman bahan perpustakaan', 4000, 4200, 25, 103000, 'pinjaman', 'Perkhidmatan perpustakaan awam', '08.2'],
  ['09', 'Hari-murid menerima pengajaran', 20000, 21200, 5, 103000, 'hari-murid', 'Pengajaran sekolah rendah', '09.1'],
  ['10', 'Tuntutan bantuan diputuskan', 2500, 2700, 40, 104000, 'tuntutan', 'Bantuan kebajikan', '10.7'],
];
const COMPLETION: Record<string, string> = {
  '01': 'Keputusan permohonan direkodkan dalam sistem', '02': 'Hari unit disahkan memenuhi tahap kesiagaan', '03': 'Insiden ditutup selepas kehadiran (satu insiden walaupun beberapa jentera hadir)',
  '04': 'Kerja disahkan siap mengikut spesifikasi', '05': 'Timbangan di tapak pelupusan direkodkan', '06': 'Bacaan meter pukal pengeluaran', '07': 'Konsultasi ditutup dalam sistem rekod pesakit',
  '08': 'Transaksi pinjaman direkodkan', '09': 'Kehadiran murid pada hari persekolahan', '10': 'Keputusan tuntutan dimaklumkan kepada pemohon',
};

export function buildXyzDataset(): Dataset {
  return buildDemoAgency({
    keyPrefix: 'demo:', code: 'XYZ-DEMO', name: 'Agensi XYZ', rows: XYZ_TABLE, ptj: PTJ, extras: true,
    vision: 'Perkhidmatan awam yang cekap dan berkualiti (demonstrasi).',
    objectives: 'Menyampaikan perkhidmatan merentas 10 fungsi COFOG bagi tujuan demonstrasi sistem.',
    mandate: 'Agensi rekaan untuk demonstrasi MyProduktiviti. Semua angka ialah ilustrasi.',
  });
}

/**
 * Agensi demo tambahan untuk dashboard nasional (set 'nasional'). Bagi setiap fungsi, Utara + Selatan
 * = tepat jumlah Agensi XYZ (nilai output asas, output dan input), jadi indeks setiap fungsi dan indeks
 * nasional kekal 106.58 / 102.98 / 103.49 walaupun prestasi setiap agensi berbeza.
 */
const UTARA_ROWS: [string, number, number, number][] = [
  ['01', 600, 642, 61000], ['02', 60, 60, 60000], ['03', 300, 330, 62000], ['04', 60, 67, 63000], ['05', 1200, 1350, 62000],
  ['06', 30000, 30300, 61000], ['07', 6000, 6660, 147000], ['08', 2400, 2480, 62000], ['09', 12000, 12960, 61000], ['10', 1500, 1650, 61000],
];
const SELATAN_ROWS: [string, number, number, number][] = [
  ['01', 400, 408, 41000], ['02', 40, 40, 40000], ['03', 200, 195, 42000], ['04', 40, 43, 43000], ['05', 800, 850, 43000],
  ['06', 20000, 20700, 40000], ['07', 4000, 4340, 99000], ['08', 1600, 1720, 41000], ['09', 8000, 8240, 42000], ['10', 1000, 1050, 43000],
];
const fromXyz = (rows: [string, number, number, number][]) => rows.map(([cof, q22, q23, in23]) => {
  const x = XYZ_TABLE.find((r) => r[0] === cof)!;
  return [cof, x[1], q22, q23, x[4], in23, x[6], x[7], x[8]] as (typeof XYZ_TABLE)[number];
});
export function buildNationalDemoDatasets(): Dataset[] {
  const mk = (key: string, code: string, name: string, rows: [string, number, number, number][], ptjCode: string, quality: DemoQuality[]) => {
    const ds = buildDemoAgency({
      keyPrefix: `demo:${key}:`, code, name, rows: fromXyz(rows), extras: false, quality,
      ptj: { ptjCode, ptjName: 'PTJ rekaan (demo) — bukan kod rasmi' },
      vision: 'Agensi rekaan untuk dashboard nasional demonstrasi.',
      objectives: 'Menunjukkan pengagregatan merentas beberapa agensi dalam setiap fungsi COFOG.',
      mandate: 'Agensi rekaan. Semua angka ialah ilustrasi.',
    });
    ds.demoSet = 'nasional';
    return ds;
  };
  return [
    mk('utara', 'UTARA-DEMO', 'Agensi Demo Utara', UTARA_ROWS, 'PTJ-DEMO-02', [
      { cof: '07', name: 'Pesakit dirawat dalam tempoh 30 minit', unit: '%', direction: 'tinggi_lebih_baik', v22: '80', v23: '84' },
    ]),
    mk('selatan', 'SELATAN-DEMO', 'Agensi Demo Selatan', SELATAN_ROWS, 'PTJ-DEMO-03', [
      { cof: '03', name: 'Masa tindak balas purata', unit: 'minit', direction: 'rendah_lebih_baik', v22: '11', v23: '10.5' },
      { cof: '09', name: 'Murid mencapai tahap penguasaan minimum', unit: '%', direction: 'tinggi_lebih_baik', v22: '90', v23: '88.2' },
    ]),
  ];
}

interface DemoQuality { cof: string; name: string; unit: string; direction: 'tinggi_lebih_baik' | 'rendah_lebih_baik'; v22: string; v23: string }
interface DemoAgencySpec {
  keyPrefix: string; code: string; name: string; vision: string; objectives: string; mandate: string;
  rows: typeof XYZ_TABLE; ptj: { ptjCode: string; ptjName: string }; extras: boolean; quality?: DemoQuality[];
}
function buildDemoAgency(spec: DemoAgencySpec): Dataset {
  const space = 'demo' as const;
  const PTJ = spec.ptj;
  const k = (x: string) => stableId(`${spec.keyPrefix}${x}`);
  const org = { id: k('org'), code: spec.code, name: spec.name, vision: spec.vision, objectives: spec.objectives, mandate: spec.mandate };
  const ds: Dataset = { space, org, functions: [], services: [], outputs: [], quantities: [], records: [], assets: [], bases: [], years: [2022, 2023], workforce: [], quality: [] };
  spec.rows.forEach(([cof, outName, q22, q23, c, in23, unit, fnName, cof2], i) => {
    // Bilangan pekerja demo: berkadar dengan input pada harga asas (RM1,000 = 1 pekerja), jadi angka kawalan kekal
    ds.workforce!.push({ id: k(`wf:${cof}:2022`), functionId: k(`fn:${cof}`), year: 2022, headcount: String((q22 * c) / 1000), source: 'Rekod perjawatan diisi (demo, rekaan)' });
    ds.workforce!.push({ id: k(`wf:${cof}:2023`), functionId: k(`fn:${cof}`), year: 2023, headcount: String(in23 / 1000), source: 'Rekod perjawatan diisi (demo, rekaan)' });
    const qd = spec.quality?.find((x) => x.cof === cof);
    if (qd) ds.quality!.push({ indicatorId: k(`qi:${cof}`), outputId: k(`out:${cof}`), name: qd.name, unit: qd.unit, direction: qd.direction, source: 'Rekod operasi (demo, rekaan)',
      values: [{ id: k(`qv:${cof}:2022`), year: 2022, value: qd.v22 }, { id: k(`qv:${cof}:2023`), year: 2023, value: qd.v23 }] });
    const fid = k(`fn:${cof}`);
    ds.functions.push({ id: fid, name: fnName, description: `Fungsi demo ${cof}: ${fnName.toLowerCase()}.`, beneficiaries: 'Orang awam (demo)', recordSources: 'Sistem rekod operasi demo (rekaan)', cofogCode: cof2, sortOrder: i + 1 });
    const sid = k(`svc:${cof}`);
    ds.services.push({ id: sid, functionId: fid, name: fnName, recipients: 'Orang awam (demo)' });
    const oid = k(`out:${cof}`);
    const defId = k(`def:${cof}:v1`);
    ds.outputs.push({
      id: oid, functionId: fid, code: `${spec.code.replace(/-DEMO$/, '')}-${cof}-01`, name: outName, unit, measureType: cof === '02' ? 'proksi' : 'langsung', role: 'utama',
      recipient: 'Orang awam (demo)', completionPoint: COMPLETION[cof], dedup: 'Satu rekod bagi setiap kes unik dalam tempoh rujukan.',
      recordSource: 'Sistem rekod operasi demo (rekaan)', qualityCheck: 'Semakan rekonsiliasi bulanan (demo).', definitionId: defId,
    });
    ds.quantities.push({ id: k(`q:${cof}:2022`), outputId: oid, definitionId: defId, year: 2022, value: String(q22), source: 'Sistem rekod operasi demo (rekaan)' });
    ds.quantities.push({ id: k(`q:${cof}:2023`), outputId: oid, definitionId: defId, year: 2023, value: String(q23), source: 'Sistem rekod operasi demo (rekaan)' });

    for (const year of [2022, 2023]) {
      const target = year === 2022 ? d(q22).times(c) : d(in23);   // sasaran input pada harga asas
      const factor = year === 2023 ? d('1.10') : d(1);              // indeks harga ilustrasi 100 -> 110
      const labour = sen(target.times('0.6').times(factor));
      const supplies = sen(target.times('0.3').times(factor));
      const util = sen(supplies.times('0.4'));
      const other = supplies.minus(util);
      const base = { ...PTJ, ...VOT, programme: `Program demo ${cof}`, activity: `Aktiviti demo ${cof}`, functionId: fid, year };
      const full = (amt: D) => [{ outputId: oid, mode: 'peratus' as const, amount: amt.toFixed(2), percent: '100' }];
      ds.records.push({ ...base, id: k(`fr:${cof}:${year}:11000`), objectCode: '11000', amount: labour.toFixed(2), description: 'Gaji dan upahan (demo)', sourceRef: `DEMO-GL-${year}-${cof}-11000`, allocations: full(labour) });
      ds.records.push({ ...base, id: k(`fr:${cof}:${year}:20000`), objectCode: '20000', amount: supplies.toFixed(2), description: 'Jumlah kawalan Perkhidmatan dan Bekalan (demo)', sourceRef: `DEMO-GL-${year}-${cof}-20000`, allocations: [] });
      ds.records.push({ ...base, id: k(`fr:${cof}:${year}:23000`), objectCode: '23000', amount: util.toFixed(2), description: 'Utiliti (demo)', sourceRef: `DEMO-GL-${year}-${cof}-23000`, allocations: full(util) });
      ds.records.push({ ...base, id: k(`fr:${cof}:${year}:27000`), objectCode: '27000', amount: other.toFixed(2), description: 'Bekalan dan bahan lain (demo)', sourceRef: `DEMO-GL-${year}-${cof}-27000`, allocations: full(other) });
      if (spec.extras && cof === '10' && year === 2023) {
        ds.records.push({ ...base, id: k(`fr:10:2023:42000`), objectCode: '42000', amount: '1000000.00', description: 'Pindahan tunai kepada penerima bantuan (demo)', sourceRef: 'DEMO-GL-2023-10-42000', allocations: [] });
      }
      if (spec.extras && cof === '01' && year === 2023) {
        ds.records.push({ ...base, id: k(`fr:01:2023:35000`), objectCode: '35000', amount: '2200.00', description: 'Perolehan 2 unit perabot (demo) — direkod, input melalui CFC', sourceRef: 'DEMO-GL-2023-01-35000', allocations: [] });
      }
    }
    // CFC: kumpulan aset ICT (RM1,000 seunit setahun pada harga 2022) dan perabot (RM100)
    const cfc22 = d(q22).times(c).times('0.1'); const cfc23 = d(in23).times('0.1');
    const ict22 = cfc22.div(1000).floor(); const ict23 = cfc23.div(1000).floor();
    const fur22 = cfc22.minus(ict22.times(1000)).div(100); const fur23 = cfc23.minus(ict23.times(1000)).div(100);
    const mkGroup = (cls: 'ict' | 'perabot', q0: D, q1: D, label: string) => {
      const gid = k(`asset:${cof}:${cls}`);
      const mv: DsAsset['movements'] = [];
      if (q1.greaterThan(q0)) mv.push({ id: k(`mv:${cof}:${cls}:2023`), year: 2023, month: 1, kind: 'tambah', qty: q1.minus(q0).toString(), note: 'Penambahan awal tahun (demo)' });
      if (q1.lessThan(q0)) mv.push({ id: k(`mv:${cof}:${cls}:2023`), year: 2023, month: 1, kind: 'lupus', qty: q0.minus(q1).toString(), note: 'Pelupusan awal tahun (demo)' });
      ds.assets.push({
        id: gid, functionId: fid, assetClass: cls, description: label, unit: 'unit', openingQty: q0.toString(), objectCode: '35000',
        ...PTJ, ...VOT, sourceRef: `Buku Daftar Aset Agensi (demo) — ${cof}-${cls}`, movements: mv,
        allocations: [
          ...(q0.greaterThan(0) ? [{ id: k(`aa:${cof}:${cls}:2022`), year: 2022, outputId: oid, qty: q0.toString() }] : []),
          ...(q1.greaterThan(0) ? [{ id: k(`aa:${cof}:${cls}:2023`), year: 2023, outputId: oid, qty: q1.toString() }] : []),
        ],
      });
    };
    mkGroup('ict', ict22, ict23, 'Perkakasan ICT setara (demo)');
    if (fur22.greaterThan(0) || fur23.greaterThan(0)) mkGroup('perabot', fur22, fur23, 'Perabot setara (demo)');
  });
  return ds;
}

/** Senario klinik tiga output — ruang ujian berasingan. */
export function buildClinicDataset(): Dataset {
  const k = (x: string) => stableId(`ujian:${x}`);
  const org = { id: k('org'), code: 'KLINIK-UJIAN', name: 'Klinik Ujian (senario tiga output)', vision: '-', objectives: 'Menguji beberapa output, agihan gunasama dan Laspeyres.', mandate: 'Senario ujian — bukan data agensi sebenar.' };
  const fid = k('fn');
  const ds: Dataset = { space: 'ujian', org, functions: [{ id: fid, name: 'Perkhidmatan klinik kesihatan (ujian)', description: 'Senario ujian tiga output.', beneficiaries: 'Pesakit (ujian)', recordSources: 'Sistem klinik (ujian)', cofogCode: '07.2', sortOrder: 1 }], services: [], outputs: [], quantities: [], records: [], assets: [], bases: [], years: [2022, 2023] };
  const outs: [string, string, number, number, string][] = [
    ['KONS', 'Konsultasi', 10000, 11000, 'konsultasi'], ['VAKS', 'Vaksinasi', 4000, 4000, 'dos'], ['SARING', 'Saringan', 2000, 2000, 'saringan'],
  ];
  const oid: Record<string, string> = {};
  for (const [code, name, q22, q23, unit] of outs) {
    const id = k(`out:${code}`); oid[code] = id;
    const defId = k(`def:${code}:v1`);
    ds.services.push({ id: k(`svc:${code}`), functionId: fid, name, recipients: 'Pesakit (ujian)' });
    ds.outputs.push({ id, functionId: fid, code: `KLINIK-${code}`, name, unit, measureType: 'langsung', role: 'utama', recipient: 'Pesakit', completionPoint: 'Rekod ditutup dalam sistem klinik', dedup: 'Satu rekod setiap perkhidmatan', recordSource: 'Sistem klinik (ujian)', qualityCheck: 'Semakan bulanan', definitionId: defId });
    ds.quantities.push({ id: k(`q:${code}:2022`), outputId: id, definitionId: defId, year: 2022, value: String(q22), source: 'Sistem klinik (ujian)' });
    ds.quantities.push({ id: k(`q:${code}:2023`), outputId: id, definitionId: defId, year: 2023, value: String(q23), source: 'Sistem klinik (ujian)' });
  }
  const base = (year: number) => ({ ...PTJ, ...VOT, programme: 'Program ujian klinik', activity: 'Aktiviti ujian', functionId: fid, year });
  const rm = (o: string, amt: string) => ({ outputId: oid[o], mode: 'rm' as const, amount: amt, percent: d(amt).div(1).toString() });
  const pct = (o: string, p: string, total: string) => ({ outputId: oid[o], mode: 'peratus' as const, amount: sen(d(total).times(p).div(100)).toFixed(2), percent: p });
  // 2022: buruh 300,000 (khusus 150k/90k/40k, gunasama 20k); utiliti 30,000 100% gunasama; bekalan 90,000 (50k/25k/15k)
  const fixRm = (allocs: ReturnType<typeof rm>[], total: string) => allocs.map((a) => ({ ...a, percent: d(a.amount).div(d(total)).times(100).toDecimalPlaces(8).toString() }));
  ds.records.push({ ...base(2022), id: k('fr:2022:11000'), objectCode: '11000', amount: '300000.00', description: 'Gaji dan upahan', sourceRef: 'UJI-2022-11000', allocations: fixRm([rm('KONS', '150000.00'), rm('VAKS', '90000.00'), rm('SARING', '40000.00')], '300000') });
  ds.records.push({ ...base(2022), id: k('fr:2022:23000'), objectCode: '23000', amount: '30000.00', description: 'Utiliti (100% gunasama)', sourceRef: 'UJI-2022-23000', allocations: [] });
  ds.records.push({ ...base(2022), id: k('fr:2022:27000'), objectCode: '27000', amount: '90000.00', description: 'Bekalan perubatan', sourceRef: 'UJI-2022-27000', allocations: fixRm([rm('KONS', '50000.00'), rm('VAKS', '25000.00'), rm('SARING', '15000.00')], '90000') });
  // 2023 (nominal): buruh 346,500; utiliti 33,000; bekalan 99,000; CFC 33,000
  ds.records.push({ ...base(2023), id: k('fr:2023:11000'), objectCode: '11000', amount: '346500.00', description: 'Gaji dan upahan', sourceRef: 'UJI-2023-11000', allocations: [pct('KONS', '50', '346500'), pct('VAKS', '30', '346500'), pct('SARING', '13.33333333', '346500')] });
  ds.records.push({ ...base(2023), id: k('fr:2023:23000'), objectCode: '23000', amount: '33000.00', description: 'Utiliti (100% gunasama)', sourceRef: 'UJI-2023-23000', allocations: [] });
  ds.records.push({ ...base(2023), id: k('fr:2023:27000'), objectCode: '27000', amount: '99000.00', description: 'Bekalan perubatan', sourceRef: 'UJI-2023-27000', allocations: [pct('KONS', '55.55555556', '99000'), pct('VAKS', '27.77777778', '99000'), pct('SARING', '16.66666667', '99000')] });
  // CFC: 30 unit peralatan (RM10,000/10 tahun = RM1,000 setahun pada harga 2022); khusus 15/8/7 unit
  const gid = k('asset:peralatan');
  ds.assets.push({
    id: gid, functionId: fid, assetClass: 'mesin_peralatan', description: 'Peralatan klinik setara (ujian)', unit: 'unit', openingQty: '30', objectCode: '35000', ...PTJ, ...VOT,
    sourceRef: 'Daftar aset (ujian)', movements: [],
    allocations: [2022, 2023].flatMap((y) => [['KONS', '15'], ['VAKS', '8'], ['SARING', '7']].map(([o, q]) => ({ id: k(`aa:${y}:${o}`), year: y, outputId: oid[o], qty: q }))),
  });
  // Asas agihan baki gunasama (jam kerja) 50% / 30% / 20%
  for (const y of [2022, 2023]) for (const [o, h] of [['KONS', '5000'], ['VAKS', '3000'], ['SARING', '2000']]) {
    ds.bases.push({ id: k(`basis:${y}:${o}`), year: y, functionId: fid, basisType: 'jam_kerja', outputId: oid[o], driver: h, source: 'Rekod jam kerja kakitangan (ujian)' });
  }
  return ds;
}
