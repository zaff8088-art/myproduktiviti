// Jenis data input dan output enjin pengiraan. Nombor disimpan sebagai teks (ketepatan penuh).

export type Component = 'buruh' | 'bekalan' | 'aset' | 'pemberian' | 'lain';
export type ValueStatus = 'nilai' | 'belum_diisi' | 'tidak_tersedia' | 'tidak_berkenaan';
export type MeasureType = 'langsung' | 'proksi' | 'belum_dapat_diukur';

export interface EObjectCode {
  code: string; level: number; parent: string | null; name: string;
  component: Component; flags: string[]; verification: string;
}

export interface EOrg { id: string; code: string; name: string; space: string }
export interface EFunction {
  id: string; orgId: string; name: string; cofogCode: string | null; cofogName?: string | null;
}
export interface EOutput {
  id: string; code: string; orgId: string; functionId: string; name: string; unit: string;
  measureType: MeasureType; role: 'utama' | 'sokongan';
  definitionId: string; definitionVersion: number; definitionStatus: string; definitionSimulated?: boolean;
}
export interface EQuantity {
  outputId: string; year: number; value: string | null; status: ValueStatus;
  definitionVersion?: number; entryStatus?: string; locked?: boolean; source?: string;
}
export interface EAllocation { outputId: string; mode: 'rm' | 'peratus'; amount: string; percent: string }
export interface ERecord {
  id: string; orgId: string; year: number; functionId: string | null;
  ptjCode: string; ptjName: string; votCode: string; votName: string; programme: string; activity: string;
  objectCode: string; amountType: 'anggaran' | 'sebenar'; amount: string; stockAdjustment: string;
  labourCategory: string | null; labourHours: string | null;
  includeInInput: boolean; exclusionReason: string | null; reviewFlags: string[];
  allocations: EAllocation[]; fictional: boolean; sourceRef: string; description: string; locked: boolean;
}
export interface EMovement { year: number; month: number; kind: 'tambah' | 'lupus' | 'pindah_masuk' | 'pindah_keluar'; qty: string }
export interface EAssetGroup {
  id: string; orgId: string; functionId: string | null; ptjCode: string; votCode: string; objectCode: string | null;
  assetClass: string; description: string; unit: 'unit' | 'm2'; openingQty: string;
  acquisitionYear: number | null; replacementCostPerUnit: string | null; revaluationYear: number | null;
  usefulLifeYears: string | null; landValue: string; priceBasis: 'semasa' | 'tetap'; sourceRef: string;
  fictional: boolean; movements: EMovement[]; allocations: { year: number; outputId: string; qty: string }[];
}
export interface ECfcRecord { id: string; orgId: string; functionId: string | null; assetGroupId: string | null; year: number; amount: string; priceBasis: 'semasa' | 'tetap'; source: string }
export interface ECfcRate { assetClass: string; year: number; unit: string; replacementCostPerUnit: string; usefulLifeYears: string; priceBasis: 'semasa' | 'tetap'; source: string }
export interface EDeflator { component: 'buruh' | 'bekalan' | 'cfc'; category: string; year: number; index: string; source: string }
export interface ELabourRate { category: string; baseYear: number; ratePerHour: string; source: string }
export interface EBasis { year: number; functionId: string | null; basisType: 'jam_kerja' | 'jam_mesin' | 'keluasan' | 'kos_rujukan'; outputId: string; driverValue: string; referenceCost: string | null; source: string }

export interface EngineContext {
  baseYear: number;
  years: number[];
  objectCodes: Map<string, EObjectCode>;
  deflators: EDeflator[];
  labourRates: ELabourRate[];
  cfcRates: ECfcRate[];
  deflatorVersion: string | null;
  cfcRateVersion: string | null;
}

/** Bilangan pekerja (setara sepenuh masa) bagi fungsi pada tahun tertentu — ukuran langsung input buruh. */
export interface EWorkforce { year: number; headcount: string; source?: string }
/** Nilai penunjuk kualiti bagi output pada tahun tertentu. Tiada nilai = tiada pelarasan kualiti. */
export interface EQuality { outputId: string; year: number; value: string; direction: 'tinggi_lebih_baik' | 'rendah_lebih_baik'; indicator?: string }

export interface FunctionData {
  org: EOrg; fn: EFunction; outputs: EOutput[]; quantities: EQuantity[];
  records: ERecord[]; assets: EAssetGroup[]; cfcRecords: ECfcRecord[]; bases: EBasis[];
  workforce?: EWorkforce[]; quality?: EQuality[];
}

// ---------------------- Hasil ----------------------
export interface Note { code: string; message: string }

export interface TraceLine {
  kind: 'kewangan' | 'baki_induk' | 'cfc';
  recordId?: string; assetGroupId?: string;
  ptjCode?: string; ptjName?: string; votCode?: string; votName?: string; programme?: string; activity?: string;
  objectCode?: string; objectPath?: string[]; objectName?: string;
  component: Component | 'cfc';
  category: string;
  nominal: string;          // harga semasa
  deflatorBase: string | null; deflatorYear: string | null; deflatorCategory?: string;
  base: string | null;      // harga tahun asas
  included: boolean; exclusionReason?: string;
  specific: Record<string, string>; // outputId -> RM (harga semasa)
  shared: string; unallocated: string;
  flags: string[];
  method?: string; detail?: Record<string, string | number | null>;
  fictional?: boolean; sourceRef?: string; locked?: boolean;
}

export interface ComponentResult {
  nominal: string; base: string | null; method: string; status: 'lengkap' | 'deflator_hilang' | 'anggaran_separa' | 'belum_dapat_dianggarkan' | 'tiada';
  deflatorBase?: string | null; deflatorYear?: string | null;
}

export interface OutputYearResult {
  outputId: string; year: number;
  quantity: string | null; quantityStatus: ValueStatus | 'tiada_rekod';
  specificCost: string; sharedAllocated: string | null; fullCost: string | null;
  unitCostSpecific: string | null; unitCostFull: string | null;
  unitCostStatus: 'ditentukan' | 'kos_khusus_sahaja' | 'belum_dapat_ditentukan';
  c0: string | null; c0Basis: 'kos_penuh' | 'kos_khusus_sementara' | null;
  valueAtBaseCost: string | null; // q(t) x c(0)
  weight: string | null;          // w(j,0)
  includedInIndex: boolean; exclusionReason: string | null;
  /** Faktor kualiti berbanding tahun sebelumnya (null = tiada pelarasan kualiti). */
  qualityFactor?: string | null;
  qualityValue?: string | null;
}

/** Komponen pasangan tahun (t−1, t) untuk indeks Laspeyres berantai. */
export interface ChainPair {
  prevYear: number;
  outPrev: string; outCur: string; outCurQ: string;   // Σ q(t−1)c(t−1), Σ q(t)c(t−1), Σ q(t)·QF·c(t−1)
  inPrev: string; inCur: string;                       // Σ N(k,t−1), Σ N(k,t−1)·[V(k,t)/V(k,t−1)]
  qualityCovered: string;                              // Σ q(t−1)c(t−1) bagi output yang mempunyai data kualiti
}

export interface FunctionYearResult {
  year: number;
  input: { components: Record<'buruh' | 'bekalan' | 'cfc', ComponentResult>; totalNominal: string; totalBase: string | null; status: string; excludedNominal: string; transfersNominal: string; budgetNominal: string };
  outputs: OutputYearResult[];
  sharedTotal: string; specificTotal: string; basisType: string | null;
  outputValueAtBase: string | null; baseValueMatched: string | null;
  outputIndex: string | null; inputIndex: string | null; productivityIndex: string | null;
  outputGrowth: string | null; inputGrowth: string | null; productivityGrowth: string | null;
  coverageShare: string | null; // bahagian nilai asas yang dipadankan
  /** Siri terlaras kualiti (sama dengan siri kuantiti jika tiada data kualiti). */
  outputIndexQA?: string | null; productivityIndexQA?: string | null; productivityGrowthQA?: string | null;
  /** Bahagian nilai output (kos tahun sebelumnya) yang mempunyai data kualiti bagi pasangan tahun ini. */
  qualityCoverage?: string | null;
  chain?: ChainPair | null;
  labourMethod?: string;
  status: 'lengkap' | 'output_tidak_lengkap' | 'skop_tidak_sepadan' | 'input_tidak_lengkap' | 'penyebut_sifar' | 'tiada_data';
  notes: Note[];
  lines: TraceLine[];
}

export interface FunctionMeasure {
  orgId: string; orgCode: string; orgName: string; space: string;
  functionId: string; functionName: string; cofogCode: string | null; cofogDivision: string | null; cofogName: string | null;
  baseYear: number;
  outputs: (EOutput & { isProxy: boolean })[];
  measureKind: MeasureType; // langsung jika semua output utama langsung; proksi jika ada proksi
  labourMethod: 'pekerja' | 'jam' | 'deflator';
  years: Record<number, FunctionYearResult>;
  deflatorVersion: string | null; cfcRateVersion: string | null;
}

export interface AggregateYear {
  year: number;
  functionsIncluded: number; functionsTotal: number;
  outputValue: string | null; baseOutputValue: string | null; inputBase: string | null; baseInput: string | null;
  outputIndex: string | null; inputIndex: string | null; productivityIndex: string | null;
  outputGrowth: string | null; inputGrowth: string | null; productivityGrowth: string | null;
  outputIndexQA?: string | null; productivityIndexQA?: string | null; productivityGrowthQA?: string | null; qualityCoverage?: string | null;
  coverage: { langsung: string; proksi: string; belum_tersedia: string };
  status: string; notes: Note[];
  contributions: { key: string; label: string; outputContributionPp: string | null; inputContributionPp: string | null; outputGrowth: string | null }[];
}

export interface AggregateMeasure {
  baseYear: number;
  uniqueAgencies: number; functionUnits: number; cofogDivisions: number; outputs: number;
  years: Record<number, AggregateYear>;
}
