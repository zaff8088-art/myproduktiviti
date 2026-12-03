#!/usr/bin/env python3
"""Ekstrak katalog agensi, aktiviti, perjawatan dan KPI daripada buku Anggaran Perbelanjaan Persekutuan 2024
(Kementerian Kewangan), kemudian cadangkan fungsi, COFOG dan output mengikut kriteria Atkinson / amalan ONS.

Input : teks buku daripada `pdftotext -layout Anggaran_Perbelanjaan_Persekutuan_2024.pdf app24.txt`
Output: src/seed/data/katalog-app2024.json

Semua cadangan ialah CADANGAN SISTEM: perlu disahkan oleh pentadbir agensi dan diluluskan oleh MPC.
Penggunaan: python3 scripts/katalog_app2024.py app24.txt src/seed/data/katalog-app2024.json
"""
import json
import re
import sys
from collections import OrderedDict

SUMBER = 'Anggaran Perbelanjaan Persekutuan 2024 (Kementerian Kewangan, 13 Okt 2023)'
FOOTER = re.compile(r'ANGGARAN PERBELANJAAN PERSEKUTUAN 2024\s*\|\s*(\d+)|^\s*(\d+)\s*\|\s*ANGGARAN PERBELANJAAN PERSEKUTUAN 2024')
B_HEAD = re.compile(r'Maksud Bekalan (\d+) – (.+?)(?:\s{2,}B\.\d+)?\s*$')
P_HEAD = re.compile(r'Maksud Pembangunan (\d+) – ')
T_HEAD = re.compile(r'Maksud Tanggungan (\d+) – ')
INTRO = re.compile(r'^\s*Maksud Bekalan(?:/Pembangunan)? (\d+)(?:, \d+ dan \d+)?\s*$')
PEGAWAI = re.compile(r'Pegawai Pengawal\s*:\s*(.+?)\s*$')
CODE_ROW = re.compile(r'^\s*(\d{6})\s+(.+?)\s+\.\.\.\s+(?:\.\.\.\s+)?([\d,]+)\s+([\d,]+)\s*$')
OBJ_ROW = re.compile(r'^\s*(?:(\S.*?)\s{2,})?(10000|20000|30000|40000|50000)\s+([\d,]+)\s+([\d,]+)(?:\s+([\d,]+)\s+([\d,]+))?\s*$')
TOTAL_ROW = re.compile(r'JUMLAH ANGGARAN PERBELANJAAN MENGURUS\s+([\d,]+)\s+([\d,]+)(?:\s+([\d,]+)\s+([\d,]+))?')
PROG = re.compile(r'^\s*PROGRAM(?:\s+(\d+))?\s*:\s*(.+?)\s*$')
AKT = re.compile(r'^\s*Aktiviti(?:\s+(\d+))?\s*:\s*(.+?)\s*$')
FUNGSI = re.compile(r'^\s*Fungsi\s*:\s*(.*)$')
OUTCOME = re.compile(r'^\s*Outcome(?:\s+\d+)?\s*:\s*(.+?)\s*$')
VAL = r'(-|[<>≥≤]?\s?[\d.,]+%?)'
KPI_VALS = re.compile(r'^(.*?)\s{2,}' + VAL + r'\s+' + VAL + r'\s+' + VAL + r'\s*$')
ONLY_VALS = re.compile(r'^\s*' + VAL + r'\s+' + VAL + r'\s+' + VAL + r'\s*$')

KECIL = {'dan', 'bagi', 'untuk', 'di', 'ke', 'kepada', 'dari', 'daripada', 'serta', 'atau', 'yang', 'oleh'}
AKRONIM = {'ICT', 'R&D', 'ESSCOM', 'APMM', 'RELA', 'MPM', 'S.P.B.', 'SPR', 'JPA', 'IPT', 'IPTA', 'TVET', 'KWSP'}


def tajuk(s: str) -> str:
    out = []
    for i, w in enumerate(s.split()):
        if w.upper() in AKRONIM:
            out.append(w.upper())
        elif i > 0 and w.lower() in KECIL:
            out.append(w.lower())
        else:
            out.append('-'.join(p[:1].upper() + p[1:].lower() for p in w.split('-')))
    return ' '.join(out)


def num(s):
    return int(s.replace(',', '')) if s else None


def norm(s: str) -> set:
    return {w for w in re.sub(r'[^a-z0-9 ]', ' ', s.lower()).split() if len(w) > 2 and w not in KECIL}


def sim(a: str, b: str) -> float:
    x, y = norm(a), norm(b)
    return len(x & y) / len(x | y) if x and y else 0.0


# ---------------------------------------------------------------- halaman
def pages_of(text: str):
    pages = []
    for i, raw in enumerate(text.split('\f')):
        lines = raw.split('\n')
        printed = None
        for ln in lines:
            m = FOOTER.search(ln)
            if m:
                printed = int(m.group(1) or m.group(2))
        body = [ln for ln in lines if not FOOTER.search(ln)]
        pages.append({'pdf': i + 1, 'ms': printed, 'lines': body})
    return pages


def page_kind(pg):
    head = [ln for ln in pg['lines'][:12] if ln.strip()]
    for ln in head:
        if P_HEAD.search(ln):
            return ('P', None, None)
        if T_HEAD.search(ln):
            return ('T', None, None)
        m = B_HEAD.search(ln)
        if m:
            return ('B', int(m.group(1)), m.group(2).strip())
    for ln in pg['lines']:
        m = INTRO.match(ln)
        if m:
            return ('INTRO', int(m.group(1)), None)
    return (None, None, None)


# ---------------------------------------------------------------- Butiran (B)
def parse_butiran(vot, pg):
    if not any('Program/Aktiviti' in ln for ln in pg['lines']):
        return
    cur = None
    for ln in pg['lines']:
        m = PEGAWAI.search(ln)
        if m and not vot.get('pegawai'):
            vot['pegawai'] = m.group(1).strip()
        t = TOTAL_ROW.search(ln)
        if t:
            vot['alloc2024'] = num(t.group(2))
            if t.group(4):
                vot['posts2024'] = num(t.group(4))
            cur = None
            continue
        m = CODE_ROW.match(ln)
        if m:
            code = m.group(1)
            cur = vot['items'].setdefault(code, {'code': code, 'name': m.group(2).strip(' .'), 'alloc2023': num(m.group(3)),
                                                 'alloc2024': num(m.group(4)), 'objek': {}, 'posts2024': None, 'ms': pg['ms']})
            continue
        if cur is None:
            continue
        m = OBJ_ROW.match(ln)
        if m:
            if m.group(1) and not cur['objek']:
                cur['name'] += ' ' + m.group(1).strip()
            cur['objek'][m.group(2)] = num(m.group(4))
            if m.group(2) == '10000' and m.group(6):
                cur['posts2024'] = num(m.group(6))
            continue
        s = ln.strip()
        if s and not cur['objek'] and not re.search(r'\d{3}', s) and len(s) < 60 and not s.startswith(('Butiran', '(Objek', 'RM')):
            cur['name'] += ' ' + s


# ---------------------------------------------------------------- Kerangka keberhasilan (intro)
def parse_intro(vot, lines_with_ms):
    prog = None
    level = 'kementerian'
    outcome = None
    kpi_mode = False
    base = 3
    last_kpi = None
    pending = []
    akt = None
    in_fungsi = False
    section = None
    for ms, ln in lines_with_ms:
        s = ln.strip()
        if s in ('VISI', 'MISI', 'PELANGGAN', 'OBJEKTIF'):
            section = s
            continue
        if section in ('VISI', 'MISI') and s and not s.startswith(('KERANGKA', 'PRESTASI')):
            vot.setdefault(section.lower(), '')
            vot[section.lower()] = (vot[section.lower()] + ' ' + s).strip()
            continue
        if 'KERANGKA KEBERHASILAN' in s or 'PRESTASI OUTCOME KEMENTERIAN' in s:
            section = 'KERANGKA'
            level = 'kementerian'
            continue
        if section != 'KERANGKA':
            continue
        m = PROG.match(ln)
        if m:
            prog = {'no': m.group(1), 'name': m.group(2).strip(), 'activities': []}
            vot['kerangka'].append(prog)
            level, kpi_mode, akt, in_fungsi, pending, last_kpi = 'program', False, None, False, [], None
            continue
        if s.startswith('PRESTASI OUTCOME PROGRAM'):
            level = 'program'
            continue
        m = OUTCOME.match(ln)
        if m:
            outcome, kpi_mode, in_fungsi, pending, last_kpi = m.group(1), False, False, [], None
            continue
        if s.startswith('Petunjuk Prestasi Utama'):
            kpi_mode, pending, last_kpi = True, [], None
            base = len(ln) - len(ln.lstrip())
            continue
        if s.startswith('(Sebenar)') or re.fullmatch(r'20\d\d\s+20\d\d\s+20\d\d', s):
            continue
        m = AKT.match(ln)
        if m:
            akt = {'no': m.group(1), 'name': m.group(2).strip(), 'fungsi': '', 'ms': ms}
            if prog is None:
                prog = {'no': None, 'name': '', 'activities': []}
                vot['kerangka'].append(prog)
            prog['activities'].append(akt)
            kpi_mode, in_fungsi = False, False
            continue
        m = FUNGSI.match(ln)
        if m and akt is not None:
            akt['fungsi'] = m.group(1).strip()
            in_fungsi = True
            continue
        if in_fungsi and akt is not None:
            if s:
                akt['fungsi'] = (akt['fungsi'] + ' ' + s).strip()
            continue
        if kpi_mode:
            if not s:
                continue
            ind = len(ln) - len(ln.lstrip())
            mv = ONLY_VALS.match(ln)
            if mv:
                text = ' '.join(pending).strip()
                pending = []
                if text:
                    last_kpi = add_kpi(vot, level, prog, outcome, text, mv.groups(), ms)
                continue
            mk = KPI_VALS.match(ln)
            if mk and mk.group(1).strip():
                text = (' '.join(pending) + ' ' + mk.group(1)).strip()
                pending = []
                last_kpi = add_kpi(vot, level, prog, outcome, text, mk.groups()[1:], ms)
                continue
            if ind > base + 1 and last_kpi is not None and not pending:
                last_kpi['text'] = (last_kpi['text'] + ' ' + s).strip()
                refresh_unit(last_kpi)
            else:
                pending.append(s)


def refresh_unit(k):
    m = re.search(r'\(([^()]*)\)\s*$', k['text'])
    k['unit'] = m.group(1).strip() if m else ''


def add_kpi(vot, level, prog, outcome, text, vals, ms):
    k = {'level': level, 'programme': prog['name'] if prog else None, 'outcome': outcome, 'text': re.sub(r'\s+', ' ', text),
         'v2022': vals[0], 't2023': vals[1], 't2024': vals[2], 'ms': ms}
    refresh_unit(k)
    vot['kpis'].append(k)
    return k


# ---------------------------------------------------------------- klasifikasi
SOKONGAN = re.compile(r'pengurusan am|pentadbiran|khidmat pengurusan|sumber manusia|teknologi maklumat|pengurusan maklumat|'
                      r'kewangan dan akaun|^kewangan$|akaun|perolehan|integriti|undang-undang|komunikasi korporat|audit dalam|'
                      r'dasar|perancangan|strategik|penyelarasan|pembangunan infrastruktur|harta modal|bertugas ke luar negara|'
                      r'emolumen kakitangan|^pengurusan$|pejabat menteri|pejabat ketua setiausaha|pengurusan korporat|keselamatan icp|'
                      r'penyelidikan dan pembangunan dasar|unit pengurusan|^pengurusan .*(ibu pejabat|negeri)|^pengurusan (hospital|perkhidmatan|penyelidikan|kesihatan|keselamatan)|pentadbiran negeri', re.I)
PINDAHAN = re.compile(r'subsidi|bantuan|pemberian|caruman|tajaan|biasiswa|geran|insentif|dana|kumpulan wang|pinjaman|'
                      r'langganan|sumbangan|pampasan|tuntutan', re.I)


def kind_of(item, prog_name):
    name = item['name']
    ob = item['objek']
    tot = sum(v or 0 for v in ob.values()) or item.get('alloc2024') or 0
    tr = (ob.get('40000') or 0) / tot if tot else 0
    if re.search(r'PROGRAM KHUSUS|PERBELANJAAN KHUSUS', prog_name or '', re.I):
        return 'program_khusus', 'Butiran di bawah Program Khusus: kos dipetakan kepada fungsi berkaitan, bukan fungsi tersendiri.'
    if tr >= 0.8:
        return 'pindahan', f'{round(tr * 100)}% peruntukan di bawah Objek Am 40000 (pemberian/pindahan): di luar input produktiviti.'
    if SOKONGAN.search(name) or re.fullmatch(r'PENGURUSAN|DASAR.*', (prog_name or '').strip(), re.I) and not item.get('_service_hint'):
        return 'sokongan', 'Aktiviti sokongan/pengurusan: kos diagih sebagai kos gunasama kepada fungsi perkhidmatan; tiada output tersendiri.'
    if PINDAHAN.search(name) and tr >= 0.5:
        return 'pindahan', f'Aktiviti bercirikan pindahan ({round(tr * 100)}% di bawah 40000).'
    return 'perkhidmatan', 'Aktiviti penyampaian perkhidmatan: dicadangkan sebagai fungsi dengan output yang boleh dikira.'


# COFOG: kata kunci aktiviti, kemudian lalai kementerian.
COFOG_RULES = [
    (r'kepolisan|\bpolis\b', '03.1'), (r'bomba|penyelamat|kebakaran', '03.2'), (r'mahkamah|kehakiman|syariah', '03.3'),
    (r'penjara|koreksional|pemulihan akhlak|henry gurney', '03.4'),
    (r'hospital|perubatan|rawatan|pesakit|pembedahan|pediatrik|obstetrik|onkologi|radiologi|pengimejan|patologi|transfusi|anaestesiologi|'
     r'psikiatri|ortopedik|nefrologi|neurologi|kardio|dermatologi|oftalmologi|urologi|rehabilitasi|forensik|dietetik', '07.3'),
    (r'kesihatan awam|kawalan penyakit|kesihatan keluarga|pemakanan|pendidikan kesihatan|pergigian|klinik|keselamatan dan kualiti makanan|'
     r'farmasi|kualiti makanan|kesihatan', '07.4'), (r'penyelidikan.*kesihatan|institut kesihatan', '07.5'),
    (r'imigresen|pendaftaran negara|pendaftaran pertubuhan|kawalan sempadan|penguatkuasaan maritim|maritim|kesukarelawan|\brela\b|dadah|'
     r'pertahanan awam|keselamatan dalam negeri|keselamatan negara|esscom|pengurusan bencana|rasuah', '03.6'),
    (r'tentera|angkatan|pertahanan|tentera darat|laut diraja|udara diraja', '02.1'),
    (r'prasekolah|pendidikan awal|pendidikan rendah|sekolah rendah', '09.1'),
    (r'lepas menengah|matrikulasi|kolej vokasional|tvet|politeknik|kolej komuniti', '09.3'),
    (r'pendidikan menengah|sekolah menengah', '09.2'),
    (r'universiti|pengajian tinggi|\bipta\b|pendidikan tinggi|tertiari', '09.4'), (r'pentaksiran|peperiksaan|kurikulum|bahan pengajaran|buku teks|'
     r'latihan perguruan|pra perkhidmatan|dalam perkhidmatan|biasiswa|nazir|jemaah nazir|penilaian', '09.6'),
    (r'kebajikan|warga emas|orang kurang upaya|\boku\b|kanak-kanak|keluarga|wanita|pembangunan masyarakat', '10.4'),
    (r'pencen|persaraan', '10.2'), (r'perumahan|\brumah\b', '06.1'), (r'bekalan air|\bair\b', '06.3'),
    (r'kerajaan tempatan|landskap|perancangan bandar|\bdesa\b|luar bandar|kemajuan wilayah|komuniti', '06.2'),
    (r'sisa pepejal|pembersihan', '05.1'), (r'alam sekitar|pencemaran', '05.3'), (r'hidupan liar|taman negara|biodiversiti|perhutanan', '05.4'),
    (r'sukan', '08.1'), (r'kebudayaan|kesenian|warisan|muzium|arkib|perpustakaan|budaya', '08.2'), (r'penyiaran|penerangan|filem|berita', '08.3'),
    (r'agama|islam|masjid|perpaduan|integrasi', '08.4'), (r'belia', '08.6'),
    (r'pertanian|tanaman|veterinar|haiwan|perikanan|\bikan\b|komoditi|perladangan|\bgetah\b|sawit|\bkoko\b|kenaf|\blada\b|pertubuhan peladang|pengairan', '04.2'),
    (r'tenaga kerja|pekerjaan|perhubungan perusahaan|kesatuan sekerja|buruh', '04.1'),
    (r'tenaga|elektrik|petroleum|gas asli', '04.3'), (r'mineral|geosains|perlombongan|pembinaan|kerja raya|\bjalan\b', '04.4'),
    (r'pengangkutan|jalan raya|kereta api|pelabuhan|penerbangan|marin|\blaut\b', '04.5'), (r'komunikasi|digital|multimedia|telekomunikasi', '04.6'),
    (r'pelancongan', '04.7'), (r'perdagangan|pengguna|koperasi|usahawan|perindustrian|pelaburan|industri', '04.1'),
    (r'sains|teknologi|inovasi|penyelidikan|nuklear|angkasa|meteorologi|kaji cuaca', '04.8'),
    (r'statistik|perangkaan|ukur|pemetaan|tanah|percetakan|audit|pilihan raya|perkhidmatan awam|perjawatan|latihan awam|intan|'
     r'peguam|perundangan|parlimen|cop mohor|perbendaharaan|kastam|\bhasil\b|belanjawan|perakaunan|akauntan', '01.3'),
    (r'luar negeri|diplomatik|perwakilan|hubungan antarabangsa', '01.1'),
]
MIN_DEFAULT = {1: '01.1', 2: '01.1', 3: '01.3', 4: '01.3', 5: '01.3', 6: '01.3', 7: '01.3', 8: '03.6', 9: '03.6', 10: '01.1', 13: '01.1',
               14: '08.4', 15: '04.1', 20: '04.2', 21: '04.2', 22: '06.2', 23: '05.6', 24: '04.1', 25: '04.1', 26: '04.1', 27: '04.4',
               28: '04.5', 30: '04.8', 31: '08.2', 40: '01.3', 42: '07.4', 43: '06.2', 45: '08.1', 46: '04.1', 47: '04.6', 48: '10.4',
               60: '02.1', 62: '03.6', 63: '09.2', 64: '09.4'}
INDIVIDU = ('07', '09', '10', '08.1', '08.2', '06.1')  # perkhidmatan individu (SNA): output lazimnya boleh diukur terus


def cofog_of(vot_no, name, fungsi=''):
    div = MIN_DEFAULT.get(vot_no, '01.3')[:2]
    if div in ('07', '09', '02', '10'):  # kementerian sektoral: utamakan bahagian COFOG kementerian jika teks menyokongnya
        for where, text in (('nama', name), ('fungsi', fungsi)):
            for pat, code in COFOG_RULES:
                m = re.search(pat, text or '', re.I)
                if m and code.startswith(div):
                    return code, f'Kata kunci “{m.group(0)}” dalam {where} aktiviti (bahagian COFOG kementerian).'
    for where, text in (('nama', name), ('fungsi', fungsi)):
        for pat, code in COFOG_RULES:
            m = re.search(pat, text or '', re.I)
            if m:
                return code, f'Kata kunci “{m.group(0)}” dalam {where} aktiviti.'
    return MIN_DEFAULT.get(vot_no, '01.3'), 'Lalai mengikut kementerian (tiada kata kunci khusus dalam aktiviti).'


# Templat output daripada kata kerja dalam teks fungsi: (corak, nama output, unit, penerima, titik siap, jenis ukuran)
OUT_RULES = [
    (r'jenayah|penjenayah|risikan', 'Kes jenayah disiasat (kertas siasatan diselesaikan)', 'kertas siasatan', 'Mangsa dan masyarakat', 'Kertas siasatan ditutup atau dirujuk ke pendakwaan', 'proksi'),
    (r'(mengeluar|pengeluaran)\w*\s+(pasport|dokumen perjalanan)', 'Pasport dan dokumen perjalanan dikeluarkan', 'dokumen', 'Pemohon', 'Dokumen dikeluarkan kepada pemohon', 'langsung'),
    (r'kad pengenalan|mykad|pendaftaran kelahiran|sijil kelahiran|pendaftaran kematian|dokumen pengenalan', 'Dokumen pendaftaran (MyKad, sijil kelahiran/kematian) dikeluarkan', 'dokumen', 'Warganegara dan penduduk', 'Dokumen dikeluarkan', 'langsung'),
    (r'(mengeluar|pengeluaran|melulus|kelulusan)\w*\s+(lesen|permit|sijil|pas|kelulusan)', 'Lesen, permit dan sijil diputuskan', 'permohonan', 'Pemohon (individu/syarikat)', 'Keputusan dimaklumkan kepada pemohon', 'langsung'),
    (r'(mempro|memproses|pemprosesan)\w*.*?(permohonan|tuntutan|pendaftar|pendaftaran)', 'Permohonan diproses hingga keputusan', 'permohonan', 'Pemohon', 'Keputusan dimaklumkan kepada pemohon', 'langsung'),
    (r'(mendaftar|pendaftaran)', 'Pendaftaran diselesaikan', 'pendaftaran', 'Pemohon', 'Rekod pendaftaran diluluskan', 'langsung'),
    (r'(merawat|rawatan|perubatan|pesakit|hospital|diagnosis|pembedahan|institutional care|makmal|ubat)', 'Episod rawatan pesakit (dalam dan luar) diselesaikan', 'episod rawatan', 'Pesakit', 'Pesakit dibenarkan pulang / lawatan selesai', 'langsung'),
    (r'(imunisasi|vaksin|saringan|kesihatan awam|kawalan penyakit)', 'Perkhidmatan kesihatan awam diberikan (saringan, imunisasi, intervensi)', 'perkhidmatan', 'Penduduk', 'Perkhidmatan diberikan dan direkod', 'langsung'),
    (r'(pergigian)', 'Rawatan pergigian diselesaikan', 'rawatan', 'Pesakit', 'Rawatan selesai', 'langsung'),
    (r'(peperiksaan|pentaksiran)', 'Calon peperiksaan/pentaksiran diproses', 'calon', 'Calon', 'Keputusan diumumkan', 'langsung'),
    (r'(murid|pelajar|pengajaran|persekolahan|sekolah|pendidikan rendah|pendidikan menengah|prasekolah|pendidikan awal)', 'Murid/pelajar diajar (enrolmen setara sepenuh masa)', 'murid', 'Murid/pelajar', 'Murid berdaftar dan hadir sepanjang tahun persekolahan', 'langsung'),
    (r'(melatih|latihan|kursus|pembangunan kapasiti|kompetensi)', 'Peserta latihan tamat kursus', 'peserta', 'Peserta', 'Peserta tamat dan diperakui', 'langsung'),
    (r'(mengaudit|pengauditan|audit)', 'Pengauditan diselesaikan (laporan dikeluarkan)', 'laporan audit', 'Entiti yang diaudit / Parlimen', 'Laporan audit dimuktamadkan', 'langsung'),
    (r'(menyiasat|siasatan|penyiasatan)', 'Kes siasatan diselesaikan', 'kes', 'Pengadu / masyarakat', 'Kertas siasatan ditutup atau dirujuk', 'proksi'),
    (r'(mendakwa|pendakwaan|litigasi|guaman|perundangan)', 'Kes perundangan dan pendakwaan diselesaikan', 'kes', 'Kerajaan / mahkamah', 'Kes diputuskan', 'proksi'),
    (r'(aduan)', 'Aduan diselesaikan', 'aduan', 'Pengadu', 'Aduan ditutup dengan maklum balas', 'langsung'),
    (r'(menguatkuasa|penguatkuasaan|pemeriksaan|memeriksa|pemantauan|rondaan|operasi)', 'Pemeriksaan dan operasi penguatkuasaan dijalankan', 'pemeriksaan', 'Masyarakat / entiti dikawal selia', 'Pemeriksaan direkod selesai', 'proksi'),
    (r'(kebajikan|bantuan|warga emas|kanak-kanak|orang kurang upaya|oku)', 'Kes perkhidmatan kebajikan diurus', 'kes', 'Penerima perkhidmatan', 'Kes diputuskan/ditutup', 'langsung'),
    (r'(penghuni|banduan|tahanan|koreksional|pemulihan)', 'Penghuni ditahan dan dipulihkan (hari-penghuni)', 'hari-penghuni', 'Penghuni', 'Hari tahanan direkod', 'proksi'),
    (r'(mengawal selia|kawal selia|pelesenan)', 'Kes kawal selia diproses (pendaftaran, pelesenan, pemeriksaan)', 'kes', 'Entiti dikawal selia', 'Keputusan atau tindakan direkod', 'proksi'),
    (r'(perundingan|khidmat nasihat|nasihat teknikal|konsultansi)', 'Khidmat nasihat teknikal diberikan', 'khidmat', 'Pelanggan agensi', 'Nasihat dikeluarkan secara rasmi', 'proksi'),
    (r'(penyelenggaraan|menyelenggara)', 'Kerja penyelenggaraan aset awam diselesaikan', 'kerja', 'Pengguna aset awam', 'Kerja disahkan siap', 'proksi'),
    (r'(penyelidikan|kajian|R&D)', 'Projek penyelidikan disiapkan', 'projek', 'Pengguna hasil penyelidikan', 'Laporan akhir diterima', 'proksi'),
    (r'(program|kempen|pendidikan dan kesedaran|kesedaran|promosi|advokasi)', 'Peserta program dan kempen awam', 'peserta', 'Orang awam', 'Kehadiran direkod', 'proksi'),
    (r'(pilihan raya)', 'Pilihan raya dan pendaftaran pemilih diuruskan', 'urusan', 'Pemilih', 'Urusan diselesaikan', 'proksi'),
    (r'(sidang|persidangan|dewan rakyat|dewan negara)', 'Hari persidangan dan urusan Parlimen diuruskan', 'hari persidangan', 'Ahli Parlimen / rakyat', 'Persidangan selesai', 'proksi'),
]
DASAR_SAHAJA = re.compile(r'^(merancang|menggubal|menyelaras|merangka|memantau|menasihati|mengurus dasar|menetapkan dasar|membangun dasar)', re.I)


def clauses(fungsi: str):
    parts = re.split(r'\([a-z]{1,4}\)\s*|;\s*', fungsi)
    return [p.strip(' .;,') for p in parts if len(p.strip()) > 8]


def candidates(item, cofog, kpis):
    text = item.get('fungsi') or item['name']
    out, seen = [], set()
    rules = OUT_RULES
    if cofog.startswith('07'):
        rules = [r for r in OUT_RULES if re.search(r'pesakit|kesihatan|pergigian', r[1], re.I)] + OUT_RULES
    for cl in clauses(text) or [text]:
        if DASAR_SAHAJA.search(cl) and not re.search(r'perkhidmatan|permohonan|lesen|rawatan|pendaftaran', cl, re.I):
            continue
        for pat, nm, unit, rec, done, mtype in rules:
            if re.search(pat, cl, re.I):
                if nm in seen:
                    break
                seen.add(nm)
                out.append({'name': nm, 'unit': unit, 'recipient': rec, 'completion_point': done,
                            'measure_type': mtype if cofog.startswith(INDIVIDU) or mtype == 'proksi' else 'proksi',
                            'clause': cl[:300]})
                break
        if len(out) >= 3:
            break
    if not out:
        out.append({'name': f'Perkhidmatan {item["name"]} diselesaikan', 'unit': 'perkhidmatan', 'recipient': '', 'completion_point': '',
                    'measure_type': 'belum_dapat_diukur', 'clause': text[:300]})
    q = [k for k in kpis if k['kind'] == 'kualiti']
    for c in out:
        langsung = c['measure_type'] == 'langsung'
        c['atkinson'] = {
            '1': f'Dicadangkan daripada fungsi aktiviti “{item["name"]}” (buku Anggaran 2024, ms. {item.get("ms_fungsi") or item.get("ms")}): “{c["clause"][:160]}”. Agensi perlu sahkan output ini meliputi perkhidmatan utama aktiviti dan tambah output lain jika perlu.',
            '2': ('Calon penunjuk kualiti daripada KPI kementerian/program: ' + '; '.join(f'“{k["text"]}”' for k in q[:2]) + '. Boleh diisi dalam slot data kualiti.') if q else
                 'Tiada KPI kualiti berkaitan dalam buku Anggaran. Cadangkan penunjuk masa penyampaian atau pematuhan piagam pelanggan.',
            '3': 'Belum diuji dengan rekod operasi. Agensi perlu menamakan sistem rekod, kaedah elak dwi-kira dan menguji data 2022–2023.',
            '4': ('Ukuran output langsung: pertumbuhan mencerminkan perkhidmatan yang diterima pengguna (selaras Atkinson/ONS).' if langsung else
                  'Ukuran proksi/aktiviti atau perkhidmatan kolektif: pertumbuhan boleh mencerminkan usaha, bukan perkhidmatan yang diterima. Tafsir dengan berhati-hati; ONS menggunakan konvensyen output = input bagi kebanyakan perkhidmatan kolektif.'),
            '5': 'Pemilik data ditetapkan oleh pentadbir agensi; definisi disemak setiap tahun bersama MPC.',
        }
    return out


def classify_kpi(k):
    t, u = k['text'].lower(), k['unit'].lower()
    if re.search(r'\brm\b|bilion|juta', u) or re.search(r'eksport|pelaburan|kdnk|pendapatan per kapita|nilai (pengeluaran|jualan|sumbangan)|kutipan hasil', t):
        return 'ekonomi', None, 'Pemboleh ubah ekonomi (nilai RM/pelaburan): bukan output atau kualiti perkhidmatan awam.'
    if re.search(r'\b(hari|minit|jam|bulan)\b', u):
        return 'kualiti', 'rendah_lebih_baik', 'Masa penyampaian: calon penunjuk kualiti (lebih rendah lebih baik).'
    if u in ('%', 'peratus') and re.search(r'piagam|tempoh|dalam masa|ketepatan|kepuasan|kepatuhan|pematuhan|diselesaikan|diproses|penyiapan|disiapkan|dalam \d+', t):
        return 'kualiti', 'tinggi_lebih_baik', 'Ketepatan masa/kepuasan/kepatuhan: calon penunjuk kualiti perkhidmatan.'
    if u in ('%', 'peratus'):
        return 'keberhasilan', 'tinggi_lebih_baik', 'Keberhasilan (outcome): bukan output; boleh dipertimbang sebagai pelarasan kualiti jika dikaitkan dengan output tertentu (cth. pencapaian murid — amalan ONS bagi pendidikan).'
    if 'bilangan' in u or re.search(r'^bilangan', t):
        return 'kuantiti', None, 'Kuantiti: semak sama ada ia perkhidmatan yang diterima pengguna (calon output) atau aktiviti dalaman/sasaran projek.'
    return 'lain', None, 'Indeks/penunjuk lain: semak kesesuaian.'


# ---------------------------------------------------------------- utama
def main(src, dst):
    text = open(src, encoding='utf-8').read()
    pages = pages_of(text)
    vots = OrderedDict()
    intro_vot = None
    intro_lines = {}
    for pg in pages:
        kind, no, name = page_kind(pg)
        if kind == 'INTRO':
            intro_vot = no
            intro_lines.setdefault(no, [])
        if kind == 'B':
            intro_vot = None
            v = vots.setdefault(no, {'no': no, 'vot': f'B.{no}', 'nameRaw': name, 'pegawai': None, 'items': OrderedDict(), 'kpis': [], 'kerangka': [],
                                     'pages': []})
            if pg['ms'] and pg['ms'] not in v['pages']:
                v['pages'].append(pg['ms'])
            parse_butiran(v, pg)
            continue
        if kind in ('P', 'T'):
            intro_vot = None
            continue
        if intro_vot is not None:
            intro_lines[intro_vot].extend((pg['ms'], ln) for ln in pg['lines'])
    for no, v in vots.items():
        parse_intro(v, intro_lines.get(no, []))

    catalogue = []
    for no, v in vots.items():
        items = list(v['items'].values())
        progs = [i for i in items if i['code'][2:] == '0000']
        acts = [i for i in items if i['code'][2:] != '0000' and i['code'][4:] == '00']
        subs = [i for i in items if i['code'][4:] != '00']
        for k in v['kpis']:
            k['kind'], k['direction'], k['note'] = classify_kpi(k)
        # padankan aktiviti Kerangka kepada Butiran: program mengikut nama, kemudian aktiviti mengikut nama/turutan
        kprogs = v['kerangka']
        out_progs = []
        used_k = set()
        for pi, p in enumerate(progs):
            best, bs = None, 0.0
            for ki, kp in enumerate(kprogs):
                if ki in used_k:
                    continue
                sc = sim(p['name'], kp['name'])
                if sc > bs:
                    best, bs = ki, sc
            if best is None or bs < 0.2:
                best = pi if pi < len(kprogs) and pi not in used_k and not re.search(r'KHUSUS', p['name']) else None
            kp = kprogs[best] if best is not None else None
            if best is not None:
                used_k.add(best)
            pacts = [a for a in acts if a['code'][:2] == p['code'][:2]]
            kacts = list(kp['activities']) if kp else []
            out_acts = []
            for ai, a in enumerate(pacts):
                ka, ks = None, 0.0
                for x in kacts:
                    sc = sim(a['name'], x['name'])
                    if sc > ks:
                        ka, ks = x, sc
                if ka is None or ks < 0.25:
                    ka = kacts[ai] if ai < len(kacts) and len(kacts) == len(pacts) else None
                a2 = dict(a)
                a2['subactivities'] = [s['name'] for s in subs if s['code'][:4] == a['code'][:4]]
                a2['kerangkaName'] = ka['name'] if ka else None
                a2['fungsi'] = ka['fungsi'] if ka else ''
                a2['ms_fungsi'] = ka['ms'] if ka else None
                kind, reason = kind_of(a2, p['name'])
                a2['kind'], a2['kindReason'] = kind, reason
                if kind == 'perkhidmatan':
                    cofog, creason = cofog_of(no, a2['name'], a2['fungsi'][:400])
                    if cofog == '09.6' and not re.search(r'pentaksiran|peperiksaan', a2['name'], re.I):
                        kind, reason = 'sokongan', 'Perkhidmatan sokongan pendidikan (COFOG 09.6): kos diagih kepada fungsi pendidikan; output pendidikan diukur melalui murid/pelajar (amalan ONS).'
                        a2['kind'], a2['kindReason'] = kind, reason
                else:
                    cofog, creason = MIN_DEFAULT.get(no, '01.3'), 'Lalai kementerian (aktiviti bukan fungsi perkhidmatan).'
                a2['cofog'], a2['cofogReason'] = cofog, creason
                a2['collective'] = not cofog.startswith(INDIVIDU)
                pk = [k for k in v['kpis'] if k['level'] == 'kementerian' or (kp and k['programme'] == kp['name'])]
                a2['candidates'] = candidates(a2, cofog, pk) if kind == 'perkhidmatan' else []
                out_acts.append(a2)
            out_progs.append({'code': p['code'], 'name': tajuk(p['name']), 'nameRaw': p['name'], 'alloc2024': p['alloc2024'], 'posts2024': p['posts2024'],
                              'objek': p['objek'], 'kerangkaName': kp['name'] if kp else None, 'activities': out_acts})
        nm = tajuk(v['nameRaw'])
        if no in (11, 12):
            role = 'pindahan'
        else:
            role = 'agensi'
        catalogue.append({'vot': v['vot'], 'no': no, 'code': f'B{no:02d}', 'name': nm, 'nameRaw': v['nameRaw'], 'pegawai': v['pegawai'],
                          'role': role, 'alloc2024': v.get('alloc2024'), 'posts2024': v.get('posts2024'), 'visi': v.get('visi'), 'misi': v.get('misi'),
                          'pages': v['pages'], 'programmes': out_progs, 'kpis': v['kpis']})
    res = {'source': SUMBER, 'url': 'https://belanjawan.mof.gov.my/en/2024/expenditure', 'generatedBy': 'scripts/katalog_app2024.py',
           'note': 'Cadangan sistem sahaja. Fungsi, COFOG dan output perlu disahkan oleh pentadbir agensi dan diluluskan oleh MPC.',
           'agencies': catalogue}
    with open(dst, 'w', encoding='utf-8') as f:
        json.dump(res, f, ensure_ascii=False, separators=(',', ':'))
    # ringkasan
    n_act = sum(len(p['activities']) for a in catalogue for p in a['programmes'])
    by = {}
    for a in catalogue:
        for p in a['programmes']:
            for x in p['activities']:
                by[x['kind']] = by.get(x['kind'], 0) + 1
    n_c = sum(len(x['candidates']) for a in catalogue for p in a['programmes'] for x in p['activities'])
    n_f = sum(1 for a in catalogue for p in a['programmes'] for x in p['activities'] if x['fungsi'])
    print(f'vot={len(catalogue)} aktiviti={n_act} {by} berfungsi={n_f} calon_output={n_c} kpi={sum(len(a["kpis"]) for a in catalogue)}')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
