/** @jsxImportSource hono/jsx */
// Rujukan metodologi pengukuran (awam; tidak memerlukan log masuk).
import type { Hono } from 'hono';
import fs from 'node:fs';
import path from 'node:path';
import type { Env } from '../context.js';
import { pageCtx } from '../context.js';
import { Layout } from '../ui.js';
import { config } from '../../config.js';
import { COFOG, COFOG_VERSION } from '../../seed/reference.js';

const B = config.baseYear;

/** Rujukan metodologi (pautan disemak 23 Nov 2026). */
type Ruj = { id: string; kump: string; cite: string; tajuk: string; terbit: string; url: string; guna: string };
const RUJUKAN: Ruj[] = [
  { id: 'atkinson', kump: 'Kerangka utama', cite: 'Atkinson (2005)',
    tajuk: 'Atkinson Review: Final Report — Measurement of Government Output and Productivity for the National Accounts',
    terbit: 'Office for National Statistics / Palgrave Macmillan, Januari 2005',
    url: 'https://webarchive.nationalarchives.gov.uk/20160105160709/http://www.ons.gov.uk/ons/guide-method/method-quality/specific/public-sector-methodology/articles/atkinson-review-final-report.pdf',
    guna: 'Prinsip asas: ukur output secara langsung (bukan output = input), wajaran kos, pelarasan kualiti, dan liputan dilaporkan.' },
  { id: 'nsr2025', kump: 'Kerangka utama', cite: 'UKSA (2025)',
    tajuk: 'National Statistician’s Independent Review of the Measurement of Public Services Productivity',
    terbit: 'UK Statistics Authority, Mac 2025',
    url: 'https://uksa.statisticsauthority.gov.uk/publication/national-statisticians-independent-review-of-the-measurement-of-public-services-productivity/pages/1',
    guna: 'Kemas kini prinsip Atkinson: liputan perkhidmatan, pelarasan kualiti, ukuran input dan anggaran semasa.' },
  { id: 'ons-total', kump: 'Kerangka utama', cite: 'ONS (2026)',
    tajuk: 'Public service productivity: total, UK, 2023',
    terbit: 'Office for National Statistics, 30 Mac 2026',
    url: 'https://www.ons.gov.uk/economy/economicoutputandproductivity/publicservicesproductivity/articles/publicservicesproductivityestimatestotalpublicservices/latest',
    guna: 'Terbitan rasmi terkini: indeks output, input dan produktiviti mengikut bidang perkhidmatan, dengan dan tanpa pelarasan kualiti.' },
  { id: 'ons-sm', kump: 'Kerangka utama', cite: 'ONS — Sumber dan kaedah',
    tajuk: 'Public service productivity estimates: sources and methods',
    terbit: 'Office for National Statistics (dikemas kini 2026)',
    url: 'https://www.ons.gov.uk/economy/economicoutputandproductivity/publicservicesproductivity/methodologies/sourcesandmethodsforpublicserviceproductivityestimates',
    guna: 'Indeks aktiviti berwajaran kos (CWAI), perantaian tahunan, ukuran input buruh, barangan dan modal, serta pengagregatan.' },
  { id: 'ons-qa', kump: 'Kerangka utama', cite: 'ONS (2019)',
    tajuk: 'A guide to quality adjustment in public service productivity measures',
    terbit: 'Office for National Statistics, 7 Ogos 2019',
    url: 'https://www.ons.gov.uk/economy/economicoutputandproductivity/publicservicesproductivity/articles/aguidetoqualityadjustmentinpublicserviceproductivitymeasures/2019-08-07',
    guna: 'Konsep dan ciri penunjuk pelarasan kualiti yang baik; asas slot data kualiti setiap output.' },
  { id: 'sna2008', kump: 'Piawaian antarabangsa', cite: 'UN et al. (2009)',
    tajuk: 'System of National Accounts 2008 (2008 SNA)',
    terbit: 'Pertubuhan Bangsa-Bangsa Bersatu, Suruhanjaya Eropah, IMF, OECD dan Bank Dunia',
    url: 'https://unstats.un.org/unsd/nationalaccount/sna2008.asp',
    guna: 'Ukuran harga dan isi padu, indeks berantai, dan layanan output kerajaan bukan pasaran.' },
  { id: 'eurostat', kump: 'Piawaian antarabangsa', cite: 'Eurostat (2016)',
    tajuk: 'Handbook on prices and volume measures in national accounts, edisi 2016',
    terbit: 'Eurostat, Manuals and guidelines',
    url: 'https://unstats.un.org/unsd/nationalaccount/docs/KS-GQ-14-005-EN-N.pdf',
    guna: 'Kaedah A/B/C bagi ukuran isi padu perkhidmatan bukan pasaran; kaedah input (C) tidak digunakan.' },
  { id: 'schreyer', kump: 'Piawaian antarabangsa', cite: 'Schreyer (2010)',
    tajuk: 'Towards Measuring the Volume Output of Education and Health Services: A Handbook',
    terbit: 'OECD Statistics Working Papers 2010/02',
    url: 'https://doi.org/10.1787/5kmd34g1zk9x-en',
    guna: 'Ukuran output berasaskan aktiviti dan pelarasan kualiti bagi perkhidmatan kesihatan dan pendidikan.' },
  { id: 'oecd-pm', kump: 'Piawaian antarabangsa', cite: 'OECD (2001)',
    tajuk: 'Measuring Productivity — OECD Manual: Measurement of Aggregate and Industry-level Productivity Growth',
    terbit: 'OECD',
    url: 'https://www.oecd.org/std/productivity-stats/2352458.pdf',
    guna: 'Asas teori indeks produktiviti, ukuran input buruh dan modal, serta formula indeks.' },
  { id: 'cofog', kump: 'Piawaian antarabangsa', cite: 'UNSD — COFOG',
    tajuk: 'Classification of the Functions of Government (COFOG)',
    terbit: 'Bahagian Statistik PBB, Siri M No. 84',
    url: 'https://unstats.un.org/unsd/classifications/Family/Detail/4',
    guna: 'Klasifikasi 10 fungsi kerajaan dan kumpulannya yang digunakan untuk memetakan fungsi agensi.' },
  { id: 'nzpc', kump: 'Amalan negara lain', cite: 'NZPC (2018)',
    tajuk: 'Measuring and improving state sector productivity (laporan akhir, jilid 1 dan 2)',
    terbit: 'New Zealand Productivity Commission, Ogos 2018',
    url: 'https://www.treasury.govt.nz/publications/state-sector-productivity-productivity-commission-inquiry-material-2017-2018',
    guna: 'Panduan praktikal mengukur produktiviti di peringkat agensi dan sektor; rujukan bagi pengukuran mengikut agensi.' },
  { id: 'rogs', kump: 'Amalan negara lain', cite: 'Productivity Commission Australia — RoGS',
    tajuk: 'Report on Government Services',
    terbit: 'Productivity Commission bagi Steering Committee for the Review of Government Service Provision (tahunan)',
    url: 'https://www.pc.gov.au/research/ongoing/report-on-government-services',
    guna: 'Pendekatan pelengkap: penunjuk ekuiti, keberkesanan dan kecekapan (kos seunit) mengikut perkhidmatan, bukan indeks produktiviti agregat.' },
  { id: 'iorwerth', kump: 'Amalan negara lain', cite: 'ab Iorwerth (2006)',
    tajuk: 'How to Measure Government Productivity: A Review Article on the Atkinson Report',
    terbit: 'International Productivity Monitor, No. 13, ms. 57–74',
    url: 'https://www.csls.ca/ipm-archive/ipm-issue-13/how-to-measure-government-productivity-a-review-article-on-measurement-of-government-output-and-productivity-for-the-national-accounts-the-atkinson-report/',
    guna: 'Ulasan ringkas prinsip dan cabaran pelaksanaan Atkinson; sesuai sebagai bacaan pengenalan.' },
  { id: 'app2024', kump: 'Sumber data dan kod Malaysia', cite: 'MOF (2023a)',
    tajuk: 'Anggaran Perbelanjaan Persekutuan 2024',
    terbit: 'Kementerian Kewangan Malaysia, dibentangkan 13 Oktober 2023',
    url: 'https://belanjawan.mof.gov.my/en/2024/expenditure',
    guna: 'Senarai Vot (B, P, T) dan peruntukan bekalan dan pembangunan.' },
  { id: 'lampiranc', kump: 'Sumber data dan kod Malaysia', cite: 'MOF (2023b)',
    tajuk: 'Lampiran C — Ringkasan Anggaran Perbelanjaan Mengurus Tahun 2024 mengikut Objek Sebagai dan Am',
    terbit: 'Kementerian Kewangan Malaysia, Anggaran Perbelanjaan Persekutuan 2024',
    url: 'https://belanjawan.mof.gov.my/pdf/belanjawan2024/perbelanjaan/lampiran_c.pdf',
    guna: 'Kod Objek Am dan Objek Sebagai (10000–50000) dan pemetaannya kepada komponen input.' },
  { id: 'ps11', kump: 'Sumber data dan kod Malaysia', cite: 'MOF — PS 1.1',
    tajuk: 'Pekeliling Perbendaharaan PS 1.1: Penjenisan Kod Hasil dan Perbelanjaan',
    terbit: 'Kementerian Kewangan Malaysia (salinan data.gov.my)',
    url: 'https://storage.data.gov.my/publicadmin/penjenisan_kod.pdf',
    guna: 'Takrif empat peringkat kod objek (Objek Am, Objek Sebagai, Objek Kumpulan Lanjut, Objek Lanjut) yang digunakan untuk mengelas input.' },
  { id: 'janm', kump: 'Sumber data dan kod Malaysia', cite: 'JANM — Penyata Kewangan',
    tajuk: 'Penyata Kewangan Kerajaan Persekutuan',
    terbit: 'Jabatan Akauntan Negara Malaysia (tahunan; diaudit Ketua Audit Negara)',
    url: 'https://www.anm.gov.my',
    guna: 'Perbelanjaan sebenar mengikut objek dan, di bawah perakaunan akruan (MPSAS), susut nilai aset — sumber pengesahan kewangan dan CFC.' },
  { id: 'te2024', kump: 'Sumber data dan kod Malaysia', cite: 'MOF (2023c)',
    tajuk: 'Tinjauan Ekonomi 2024',
    terbit: 'Kementerian Kewangan Malaysia, 13 Oktober 2023',
    url: 'https://belanjawan.mof.gov.my/pdf/belanjawan2024/ekonomi/ekonomi-2024.pdf',
    guna: 'Perbelanjaan mengurus Kerajaan Persekutuan 2022–2024 (penyebut liputan).' },
  { id: 'te2027', kump: 'Sumber data dan kod Malaysia', cite: 'MOF (2026)',
    tajuk: 'Tinjauan Ekonomi 2027',
    terbit: 'Kementerian Kewangan Malaysia, 9 Oktober 2026',
    url: 'https://belanjawan.mof.gov.my/pdf/belanjawan2027/ekonomi/ekonomi-2027.pdf',
    guna: 'Perbelanjaan mengurus Kerajaan Persekutuan 2025–2027 (penyebut liputan).' },
];
const RUJ = new Map(RUJUKAN.map((r) => [r.id, r]));
const KUMP = [...new Set(RUJUKAN.map((r) => r.kump))];
const hos = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const SECTIONS: { id: string; t: string; p: string[]; f?: string[]; table?: 'fungsi' | 'perbelanjaan'; r?: string[] }[] = [
  { id: 'apa', r: ['atkinson', 'nsr2025', 'oecd-pm'], t: 'Apa yang diukur', p: [
    'Produktiviti perkhidmatan awam ialah nisbah indeks output kepada indeks input. Ia menunjukkan sama ada lebih banyak perkhidmatan dihasilkan bagi setiap unit sumber berbanding tahun asas.',
    'Pengukuran meliputi 10 fungsi kerajaan (lihat bahagian 2). Kebanyakan perkhidmatan awam bukan pasaran, jadi output diukur melalui kuantiti perkhidmatan yang diselesaikan, bukan nilai jualan.'],
    f: ['Indeks produktiviti = 100 × indeks output ÷ indeks input'] },
  { id: 'fungsi', r: ['cofog'], t: '10 fungsi kerajaan (klasifikasi COFOG)', table: 'fungsi', p: [
    'Fungsi dalam dashboard mengikut COFOG — Classification of the Functions of Government — iaitu klasifikasi antarabangsa yang mengelaskan aktiviti dan perbelanjaan kerajaan mengikut tujuan atau fungsinya, bukan mengikut kementerian atau agensi yang melaksanakannya. COFOG dibangunkan oleh OECD dan diterbitkan oleh Bahagian Statistik Pertubuhan Bangsa-Bangsa Bersatu (1999), dan digunakan dalam Manual Statistik Kewangan Kerajaan IMF (GFSM 2014).',
    'COFOG mempunyai dua peringkat yang digunakan dalam sistem ini: 10 bahagian (kod dua digit, contoh 07 Kesihatan) dan kumpulan di bawahnya (kod seperti 07.2). Dashboard memaparkan 10 bahagian sebagai “fungsi” supaya mudah difahami; kod kumpulan digunakan semasa pendaftaran dan pemetaan.',
    'Setiap fungsi agensi dipetakan kepada satu kumpulan COFOG. Cadangan pemetaan (termasuk cadangan AI) disemak terhadap senarai rasmi — kod yang tidak wujud ditolak — kemudian disahkan oleh agensi dan diluluskan oleh MPC. Satu agensi boleh mempunyai beberapa fungsi dalam bahagian yang berbeza, dan satu fungsi boleh dilaksanakan oleh beberapa agensi.',
    'Pengelasan mengikut fungsi membolehkan prestasi dijumlahkan merentas agensi secara konsisten, tidak terjejas oleh penstrukturan semula kementerian, dan boleh dibandingkan dengan amalan antarabangsa.',
    `Versi rujukan: ${COFOG_VERSION.label}. Nama Bahasa Melayu ialah terjemahan kerja dan perlu disahkan sebelum penerbitan rasmi.`] },
  { id: 'output', r: ['atkinson', 'eurostat', 'schreyer', 'ons-sm'], t: 'Output', p: [
    'Output ialah kuantiti perkhidmatan siap mengikut definisi yang diluluskan (contoh: konsultasi pesakit luar selesai, tuntutan bantuan diputuskan). Definisi menetapkan unit, titik siap, kaedah mengelak pendua dan sumber rekod, dan dinilai berdasarkan kriteria Atkinson.',
    'Ukuran langsung mengira perkhidmatan yang diterima pengguna. Ukuran proksi digunakan jika output tidak boleh dikira terus (contoh: kesiagaan pertahanan) dan ditanda dalam paparan.'] },
  { id: 'pelarasan-kualiti', r: ['ons-qa', 'atkinson', 'schreyer'], t: 'Pelarasan kualiti output', p: [
    'Pentadbir agensi boleh menetapkan satu penunjuk kualiti bagi setiap output (contoh: peratus permohonan diputuskan dalam tempoh piagam, masa menunggu dalam minit) dan mengisi nilainya setiap tahun. Penunjuk menyatakan arah: nilai lebih tinggi lebih baik, atau nilai lebih rendah lebih baik.',
    'Jika penunjuk atau nilai bagi tahun berkenaan tidak diisi, output itu tidak dilaraskan kualiti (faktor = 1). Penunjuk dan nilainya disemak dan diluluskan oleh MPC bersama data tahunan, dan dikunci selepas kelulusan.',
    'Dua siri diterbitkan: siri tanpa pelarasan kualiti (paparan lalai) dan siri terlaras kualiti. Siri terlaras melaporkan peratus nilai output yang mempunyai data kualiti (liputan pelarasan). Pada liputan rendah, kedua-dua siri hampir sama dan perbezaan tidak boleh ditafsir sebagai perubahan kualiti keseluruhan.'],
    f: ['Faktor kualiti (lebih tinggi lebih baik) = Q(t) ÷ Q(t−1)', 'Faktor kualiti (lebih rendah lebih baik) = Q(t−1) ÷ Q(t)', 'Output terlaras kualiti bagi output j = q(j,t) × faktor kualiti(j,t)'] },
  { id: 'input', r: ['ons-sm', 'oecd-pm', 'app2024', 'lampiranc'], t: 'Input', p: [
    'Input merangkumi buruh (Objek Am 10000 Emolumen), perkhidmatan dan bekalan (Objek Am 20000), serta penggunaan modal tetap (CFC) bagi aset yang digunakan. Pemberian dan kenaan bayaran tetap (40000), perbelanjaan lain (50000) dan perolehan aset (30000) tidak dikira sebagai input tahun semasa; aset masuk melalui CFC.',
    'Kos dipetakan mengikut PTJ, Vot dan kod Objek Sebagai seperti dalam buku Anggaran Perbelanjaan Persekutuan (Lampiran C, Kementerian Kewangan). Kos khusus diagihkan terus kepada output; kos gunasama diagih menggunakan asas agihan yang direkodkan.',
    'Buruh diukur secara langsung melalui bilangan pekerja setara sepenuh masa (perjawatan diisi, bukan perjawatan diluluskan) bagi setiap fungsi, yang diisi oleh agensi. Data jam bekerja tidak digunakan. Bilangan pekerja dinilai pada kos seorang pekerja tahun asas, supaya kenaikan gaji tidak dibaca sebagai pertambahan buruh. Jika bilangan pekerja tidak diisi bagi sesuatu tahun, emolumen dideflasi dan ini ditanda dalam paparan.',
    'Perkhidmatan dan bekalan serta CFC dideflasi kepada harga tahun asas mengikut komponen.'],
    f: [`Buruh harga asas = bilangan pekerja(t) × emolumen(${B}) ÷ bilangan pekerja(${B})`, 'Input lain harga asas = Σ amaun tahun semasa × deflator tahun asas ÷ deflator tahun semasa', 'CFC = unit-bulan aset × kadar CFC tahunan seunit ÷ 12'] },
  { id: 'perbelanjaan', r: ['lampiranc', 'ps11', 'janm', 'te2024', 'sna2008', 'ons-sm'], t: 'Perbelanjaan kerajaan yang diambil kira', table: 'perbelanjaan', p: [
    'Input ialah sumber yang digunakan untuk menghasilkan perkhidmatan dalam tahun berkenaan. Perbelanjaan diklasifikasikan mengikut sifat ekonominya — kod Objek Am dan Objek Sebagai mengikut Pekeliling Perbendaharaan PS 1.1 — bukan mengikut jenis peruntukan (Bekalan, Tanggungan atau Pembangunan).',
    'Sumber data: buku Anggaran Perbelanjaan Persekutuan (Kementerian Kewangan) memberi peruntukan mengikut Maksud dan Objek Am/Sebagai (Lampiran C) serta perjawatan diluluskan; Penyata Kewangan Kerajaan Persekutuan (Jabatan Akauntan Negara) memberi perbelanjaan sebenar dan, di bawah perakaunan akruan, susut nilai aset; Tinjauan Ekonomi (Kementerian Kewangan) memberi jumlah perbelanjaan mengurus tanpa pecahan objek, dan digunakan sebagai penyebut liputan.',
    'Jadual menunjukkan peruntukan mengurus 2024 (RM303.8 bilion) mengikut Objek Am. Hanya 44.0% (Emolumen dan Perkhidmatan dan Bekalan) ialah input pengeluaran perkhidmatan; bahagian terbesar ialah pindahan.',
    'Pengecualian dan had: (i) pemberian kepada badan berkanun yang menyampaikan perkhidmatan (contoh universiti awam, Dewan Bahasa dan Pustaka) tidak dikira sebagai input kementerian — badan itu patut diukur sebagai unit sendiri menggunakan emolumen dan bekalannya supaya output dan input sepadan; (ii) pencen dan ganjaran tidak dikira kerana ia manfaat bagi perkhidmatan lalu, maka wajaran kos pegawai berpencen sedikit terkurang berbanding pegawai yang dicarum KWSP (13000) — caruman pencen tersirat (SNA 2008) boleh dipertimbang kemudian; (iii) perbelanjaan pembangunan bersifat semasa (contoh latihan, kajian) direkod mengikut kod objeknya dan ditanda untuk semakan.'] },
  { id: 'katalog', r: ['app2024', 'atkinson', 'ons-sm', 'cofog'], t: 'Katalog agensi dan cadangan output', p: [
    'Agensi Kerajaan Persekutuan dipra-daftar daripada buku Anggaran Perbelanjaan Persekutuan 2024 mengikut Maksud Bekalan (35 agensi; B.11 dan B.12 dikecualikan kerana peruntukan pindahan). Setiap aktiviti dalam jadual butiran direkod bersama peruntukan, pecahan Objek Am, perjawatan diluluskan dan fungsinya dalam Kerangka Keberhasilan Kementerian.',
    'Aktiviti diklasifikasikan kepada empat jenis: perkhidmatan (dicadangkan sebagai fungsi dengan kod COFOG dan calon output), sokongan/pengurusan (kos gunasama, tiada output tersendiri — amalan ONS), program khusus (kos dipetakan kepada fungsi berkaitan) dan pindahan (sekurang-kurangnya 80% di bawah 40000; di luar input).',
    'Calon output diterbitkan daripada kata kerja dalam teks fungsi aktiviti (contoh: memproses permohonan, merawat pesakit, mengeluarkan dokumen) dan dinilai terhadap lima kriteria Atkinson. Perkhidmatan individu (kesihatan, pendidikan, perlindungan sosial) dicadangkan sebagai ukuran langsung; perkhidmatan kolektif (pertahanan, ketenteraman awam, hal ehwal ekonomi) sebagai proksi.',
    'KPI dalam buku Anggaran kebanyakannya keberhasilan (peratus) dan bukan output. KPI masa penyampaian, pematuhan piagam atau kepuasan pelanggan ditanda sebagai calon penunjuk kualiti; nilai ekonomi (eksport, pelaburan) dikecualikan.',
    'Semua fungsi dan output berstatus “Cadangan sistem”. Pentadbir agensi mesti melengkapkan sumber rekod, titik siap dan kaedah elak dwi-kira, mengesahkan, dan menghantar kepada MPC untuk kelulusan. Kuantiti output tidak terdapat dalam buku Anggaran dan mesti datang daripada rekod operasi agensi.'] },
  { id: 'indeks', r: ['ons-sm', 'sna2008', 'eurostat', 'ons-total', 'te2024', 'te2027'], t: 'Indeks dan pengagregatan', p: [
    'Indeks dirantai setiap tahun (Laspeyres berantai), selaras dengan amalan Pejabat Statistik Kebangsaan UK (ONS) bagi produktiviti perkhidmatan awam. Pertumbuhan output setiap tahun ditimbang dengan kos seunit tahun sebelumnya, dan pertumbuhan input ditimbang dengan bahagian kos nominal tahun sebelumnya. Indeks tahun t ialah hasil darab pertumbuhan tahunan sejak tahun asas. Bagi tahun pertama selepas tahun asas, keputusannya sama dengan Laspeyres berpangkalan tetap.',
    'Perantaian mengemas kini wajaran setiap tahun apabila campuran perkhidmatan dan kos seunit berubah, dan membolehkan output atau komponen baharu dimasukkan tanpa menyusun semula tahun asas.',
    'Agregat fungsi dan nasional dikira daripada jumlah nilai output dan input semua fungsi agensi yang dipadankan — bukan purata mudah indeks agensi. Bagi setiap pasangan tahun, hanya fungsi yang lengkap bagi kedua-dua tahun dimasukkan, dan liputan dilaporkan.',
    'Angka nasional ialah agregat agensi yang diukur, bukan keseluruhan perkhidmatan awam. Liputan dinyatakan sebagai input yang diukur berbanding perbelanjaan mengurus Kerajaan Persekutuan tahun berkenaan (Tinjauan Ekonomi, Kementerian Kewangan). Penyebut ini termasuk pemberian, bayaran khidmat hutang dan pencen, jadi peratus liputan adalah konservatif.'],
    f: ['Pertumbuhan output (t−1→t) = Σ q(j,t)·c(j,t−1) ÷ Σ q(j,t−1)·c(j,t−1)', 'Pertumbuhan input (t−1→t) = Σ input harga t−1 (t) ÷ Σ input nominal (t−1)', `Indeks(t) = 100 × Π pertumbuhan tahunan dari ${B} hingga t`] },
  { id: 'had', r: ['nsr2025', 'nzpc', 'rogs'], t: 'Liputan dan had', p: [
    'Indeks ini mengukur kecekapan teknikal (output bagi setiap input). Siri terlaras kualiti hanya meliputi output yang mempunyai penunjuk kualiti; ia tidak mengukur kepuasan pengguna atau impak dasar.',
    'Perbandingan terus antara fungsi atau antara agensi perlu dibuat dengan berhati-hati kerana jenis perkhidmatan, skala dan keadaan operasi berbeza. Perubahan satu tahun boleh dipengaruhi faktor sementara.'] },
  { id: 'kualiti', t: 'Kualiti data, kelulusan dan akses', p: [
    'Data dikemukakan oleh agensi, disemak, kemudian diluluskan oleh MPC. Angka yang diluluskan dikunci sebagai petikan hasil; sebarang pindaan dibuat sebagai versi baharu dengan sebab yang direkodkan.',
    'Semua pengguna berdaftar, termasuk orang awam, melihat paparan yang sama: indeks nasional dan 10 fungsi. Pegawai dan pentadbir agensi juga boleh melihat butiran agensi sendiri (indeks agensi dan output). Data mentah (kuantiti, kewangan mengikut kod objek, CFC) terhad kepada pentadbir agensi berkenaan, pentadbir yang diberi akses oleh MPC bagi agensi yang ditetapkan, dan MPC yang boleh melihat semua peringkat. Setiap akses data mentah direkodkan dalam log audit.'] },
  { id: 'glosari', t: 'Glosari', p: [
    'Fungsi — salah satu daripada 10 bahagian COFOG (lihat bahagian 2). COFOG — Classification of the Functions of Government. CFC — penggunaan modal tetap. Deflator — indeks harga untuk menukar harga semasa kepada harga tahun asas. Tahun asas — tahun rujukan yang bernilai 100. Laspeyres berantai — indeks yang menggunakan wajaran tahun sebelumnya bagi setiap pertumbuhan tahunan, kemudian dirantai. Pekerja setara sepenuh masa — bilangan pekerja dengan pekerja separuh masa dikira mengikut pecahan masa. Faktor kualiti — nisbah penunjuk kualiti tahun semasa kepada tahun sebelumnya. Objek Am / Objek Sebagai — kod kategori perbelanjaan dalam buku Anggaran Perbelanjaan Persekutuan.'] },
];

const DOC = path.resolve('docs/FORMULA-DAN-ANDAIAN.md');

const FungsiTable = () => (
  <div class="tbl-wrap"><table>
    <caption>10 fungsi kerajaan (bahagian COFOG) dan kumpulan di bawahnya</caption>
    <thead><tr><th scope="col">Kod</th><th scope="col">Fungsi</th><th scope="col">Nama asal (English)</th><th scope="col">Kumpulan (peringkat 2)</th></tr></thead>
    <tbody>{COFOG.filter(([c]) => !c.includes('.')).map(([code, ms, en]) => (
      <tr>
        <td>{code}</td><th scope="row">{ms}</th><td class="small">{en}</td>
        <td class="small"><ul class="plain">{COFOG.filter(([c]) => c.startsWith(code + '.')).map(([c, m]) => <li><span class="mono">{c}</span> {m}</li>)}</ul></td>
      </tr>
    ))}</tbody>
  </table></div>
);


const PERB: [string, string, number, string, string][] = [
  ['10000', 'Emolumen', 95640.7, 'Diambil kira — buruh', 'Pampasan pekerja. Isi padu diukur melalui bilangan pekerja; nilai digunakan sebagai wajaran.'],
  ['20000', 'Perkhidmatan dan Bekalan', 38009.2, 'Diambil kira — bekalan', 'Barangan dan perkhidmatan yang digunakan dalam tahun itu (penggunaan perantaraan).'],
  ['30000', 'Aset', 1703.5, 'Tidak (diganti CFC)', 'Pembelian aset ialah pembentukan modal. Input modal diukur melalui penggunaan modal tetap daripada daftar aset supaya tiada lonjakan; 37000 pinjaman dan 38000 pelaburan ialah transaksi kewangan.'],
  ['40000', 'Pemberian dan Kenaan Bayaran Tetap', 167572.1, 'Tidak', 'Pindahan: pemberian dalam negeri (27.8%), faedah hutang (16.4%), pencen dan ganjaran (10.3%), biasiswa, pemberian luar negeri dan pampasan — bukan sumber yang digunakan agensi untuk menghasilkan perkhidmatannya.'],
  ['50000', 'Perbelanjaan-perbelanjaan Lain', 874.5, 'Tidak (ditanda untuk semakan)', 'Pulangan balik, hapus kira dan cukai — bukan input pengeluaran. Item yang sebenarnya pembelian perkhidmatan perlu dikod semula ke 20000.'],
];
const PerbelanjaanTable = () => (
  <div class="tbl-wrap"><table>
    <caption class="small muted">Peruntukan mengurus 2024 mengikut Objek Am (RM juta). Sumber: Anggaran Perbelanjaan Persekutuan 2024, Lampiran C.</caption>
    <thead><tr><th>Objek Am</th><th class="num">RM juta</th><th class="num">%</th><th>Layanan</th><th>Sebab</th></tr></thead>
    <tbody>{PERB.map(([k, n, v, l, w]) => <tr><th scope="row"><span class="mono">{k}</span> {n}</th><td class="num">{v.toLocaleString('en-MY', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</td><td class="num">{(v / 3038).toFixed(1)}</td><td>{l}</td><td class="small">{w}</td></tr>)}
      <tr><th scope="row">Jumlah perbelanjaan mengurus</th><td class="num">303,800.0</td><td class="num">100.0</td><td colspan={2} class="small">Dalam skop input: 133,649.9 (44.0%).</td></tr>
      <tr><th scope="row">Perbelanjaan pembangunan</th><td class="num">92,000.0</td><td class="num">—</td><td>Tidak sebagai input semasa</td><td class="small">Aset yang siap masuk melalui CFC apabila digunakan.</td></tr>
      <tr><th scope="row">Perbelanjaan tanggungan (T.1–T.14)</th><td class="num">89,245.7</td><td class="num">—</td><td>Mengikut kod objek</td><td class="small">Termasuk dalam jumlah mengurus. Emolumen hakim, Ketua Audit Negara dan suruhanjaya (T.3–T.11) diambil kira jika fungsinya diukur; khidmat hutang (T.13) dan pencen (T.14) tidak.</td></tr>
    </tbody>
  </table></div>
);

export function mountMetodologi(app: Hono<Env>) {
  app.get('/metodologi', (c) => c.html(
    <Layout ctx={pageCtx(c)} title="Rujukan metodologi">
      <div class="dash-head"><div>
        <h1>Rujukan metodologi pengukuran</h1>
        <p>Ringkasan cara indeks output, input dan produktiviti perkhidmatan awam dikira. Metodologi v3 (indeks berantai tahunan) · tahun asas {B}.</p>
      </div></div>
      <div class="method-grid method">
        <aside class="method-toc" aria-label="Kandungan">
          <strong>Kandungan</strong>
          <ol>{SECTIONS.map((s) => <li><a href={`#${s.id}`}>{s.t}</a></li>)}<li><a href="#rujukan">Rujukan</a></li></ol>
          <p class="toc-cta"><a class="btn btn-primary" href="/metodologi/formula-dan-andaian.md">Muat turun dokumen teknikal penuh</a></p>
          <p class="muted small">Formula, andaian dan contoh pengiraan terperinci (Markdown).</p>
        </aside>
        <div>{SECTIONS.map((s, i) => (
          <details id={s.id} open={i === 0 || s.id === 'fungsi' || s.id === 'indeks' || s.id === 'perbelanjaan'}>
            <summary>{i + 1}. {s.t}</summary>
            <div class="m-body">
              {s.p.map((p) => <p>{p}</p>)}
              {s.f ? <div class="formula">{s.f.map((f) => <div class="mono">{f}</div>)}</div> : null}
              {s.table === 'fungsi' ? <FungsiTable /> : null}
              {s.table === 'perbelanjaan' ? <PerbelanjaanTable /> : null}
              {s.r?.length ? <p class="ref-inline small">Rujukan: {s.r.map((id, k) => <>{k ? '; ' : ''}<a href={`#ruj-${id}`}>{RUJ.get(id)!.cite}</a></>)}</p> : null}
            </div>
          </details>
        ))}
          <section id="rujukan" class="refs" aria-labelledby="rujukan-h">
            <h2 id="rujukan-h">Rujukan</h2>
            <p class="muted small">Pautan dibuka dalam tab baharu. Sistem ini mengikut prinsip Atkinson dan amalan ONS, disesuaikan dengan data yang ada di Malaysia; perbezaan dinyatakan dalam dokumen teknikal.</p>
            {KUMP.map((k) => (
              <>
                <h3>{k}</h3>
                <ol class="ref-list">{RUJUKAN.filter((r) => r.kump === k).map((r) => (
                  <li id={`ruj-${r.id}`}>
                    <strong>{r.cite}.</strong>{' '}
                    <a href={r.url} target="_blank" rel="noopener noreferrer">{r.tajuk}</a>
                    <span class="muted"> — {r.terbit} ({hos(r.url)})</span>
                    <div class="small">{r.guna}</div>
                  </li>
                ))}</ol>
              </>
            ))}
          </section>
        </div>
      </div>
    </Layout>,
  ));
  app.get('/metodologi/formula-dan-andaian.md', (c) => {
    if (!fs.existsSync(DOC)) return c.notFound();
    c.header('Content-Type', 'text/markdown; charset=utf-8');
    c.header('Content-Disposition', 'attachment; filename="MyProduktiviti-formula-dan-andaian.md"');
    return c.body(fs.readFileSync(DOC, 'utf8'));
  });
}
