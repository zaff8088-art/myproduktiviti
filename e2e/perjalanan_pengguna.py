"""Ujian perjalanan pengguna MyProduktiviti dalam pelayar Chrome sebenar (Playwright).

Prasyarat: pelayan berjalan (npm run dev) dengan DEV_LOGIN=true, EMAIL_ADAPTER=setempat, AI_ADAPTER=ujian.
Penggunaan: python3 e2e/perjalanan_pengguna.py [URL_ASAS]   (lalai http://localhost:3000)
Hasil: e2e/hasil/laporan.json dan tangkapan skrin e2e/hasil/*.png
"""
import json, os, re, sys, time, traceback
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000"
OUT = Path(__file__).parent / "hasil"
OUT.mkdir(exist_ok=True)
CHROME = os.environ.get("CHROME_PATH", "/usr/bin/google-chrome")
RUN = str(int(time.time()))[-6:]
ORG = f"Jabatan Perjalanan Ujian {RUN}"
EMAIL = f"penyelaras{RUN}@jpu.gov.my"
results = []


def step(name):
    def deco(fn):
        t0 = time.time()
        try:
            fn()
            results.append({"langkah": name, "status": "LULUS", "saat": round(time.time() - t0, 2)})
            print(f"  ✓ {name}")
        except Exception as e:  # noqa
            results.append({"langkah": name, "status": "GAGAL", "ralat": str(e)[:500], "jejak": traceback.format_exc()[-1500:]})
            print(f"  ✗ {name}: {e}")
            raise
        return fn
    return deco


def shot(page, name, full=True):
    page.screenshot(path=str(OUT / f"{name}.png"), full_page=full)


def no_h_overflow(page):
    w = page.evaluate("() => [document.documentElement.scrollWidth, window.innerWidth]")
    assert w[0] <= w[1] + 1, f"halaman melimpah secara mendatar: {w}"


def dev_login(page, role_label):
    page.goto(f"{BASE}/dev/akaun")
    page.get_by_role("button", name=f"Masuk sebagai {role_label}").first.click()


def outbox_text(page, to):
    page.goto(f"{BASE}/dev/peti-keluar?kepada={to}")
    return page.locator("pre.mail-body").first.inner_text()


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
    desk = browser.new_context(viewport={"width": 1366, "height": 900}, locale="ms-MY", timezone_id="Asia/Kuala_Lumpur")
    mob = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    admin = browser.new_context(viewport={"width": 1366, "height": 900})
    approver = browser.new_context(viewport={"width": 1366, "height": 900})
    agency = browser.new_context(viewport={"width": 1366, "height": 900})
    try:
        pg = desk.new_page()

        @step("Papan kekunci: pautan langkau ialah fokus pertama dan membawa ke kandungan")
        def _():
            pg.goto(BASE + "/")
            pg.keyboard.press("Tab")
            assert pg.evaluate("document.activeElement.textContent").strip() == "Langkau ke kandungan"
            pg.keyboard.press("Enter")
            assert pg.url.endswith("#kandungan")
            # fokus kelihatan
            pg.keyboard.press("Tab")
            outline = pg.evaluate("getComputedStyle(document.activeElement).outlineStyle")
            assert outline != "none", "tiada penunjuk fokus"

        @step("Skrin pertama: log masuk dengan Jata Negara di tengah dan logo MPC di kanan; dashboard memerlukan log masuk")
        def _():
            pg.goto(BASE + "/")
            expect(pg.locator(".auth-top .brand-centre")).to_be_visible(); expect(pg.locator(".auth-top .brand-right")).to_be_visible()
            expect(pg.locator(".auth-card")).to_contain_text("Daftar akaun awam")
            shot(pg, "00-log-masuk")
            pg.goto(BASE + "/dashboard")
            pg.wait_for_url(re.compile(r"/log-masuk"))

        @step("Demo A: buka demonstrasi (data rekaan) tanpa log masuk dan lihat angka kawalan")
        def _():
            pg.goto(BASE + "/")
            pg.get_by_role("link", name=re.compile("ruang demonstrasi Agensi XYZ")).click()
            expect(pg.locator(".demo-banner")).to_contain_text("Data demonstrasi — Agensi XYZ")
            for v in ["103.49", "106.58", "102.98"]:
                expect(pg.locator(".kpis")).to_contain_text(v)
            assert pg.locator("table >> text=Proksi demo").count() >= 1
            shot(pg, "01-demo-ringkasan-desktop")

        @step("Demo: tukar tahun dengan papan kekunci dan kekalkan penapis")
        def _():
            pg.focus("#tahun")
            pg.select_option("#tahun", "2022")
            pg.keyboard.press("Tab"); pg.keyboard.press("Enter")
            pg.wait_for_url(re.compile(r"tahun=2022"))
            pg.select_option("#tahun", "2023"); pg.get_by_role("button", name="Papar").click()
            pg.wait_for_url(re.compile(r"tahun=2023"))

        @step("Demo: laluan wajib Ringkasan → 07 Kesihatan → Agensi XYZ → Konsultasi pesakit luar")
        def _():
            pg.get_by_role("link", name="Kesihatan", exact=True).click()
            expect(pg.locator("h1")).to_contain_text("07 Kesihatan")
            shot(pg, "02-demo-fungsi-07")
            pg.get_by_role("link", name="Agensi XYZ", exact=True).click()
            expect(pg.locator("h1")).to_contain_text("Agensi XYZ")
            shot(pg, "03-demo-agensi")
            pg.get_by_role("link", name="Konsultasi pesakit luar selesai").first.click()
            for v in ["10,000 → 11,000", "+10.00%", "+2.50%", "+7.32%"]:
                expect(pg.locator("main")).to_contain_text(v)
            expect(pg.locator("main")).to_contain_text("PTJ-DEMO-01")
            assert "tahun=2023" in pg.url
            shot(pg, "04-demo-jejak-konsultasi")
            pg.get_by_role("link", name="07 Kesihatan").click()
            assert "tahun=2023" in pg.url

        @step("Mudah alih: demo tanpa limpahan mendatar halaman")
        def _():
            m = mob.new_page()
            m.goto(BASE + "/demo?tahun=2023")
            no_h_overflow(m)
            shot(m, "05-demo-mudah-alih", full=False)
            m.goto(BASE + "/demo/fungsi/07/agensi/XYZ-DEMO?tahun=2023")
            no_h_overflow(m)
            shot(m, "06-demo-agensi-mudah-alih", full=False)

        @step("Keadaan ralat: pautan jemputan tidak sah")
        def _():
            pg.goto(BASE + "/jemputan/token-tidak-sah-0000000000000000")
            expect(pg.get_by_role("alert")).to_contain_text("Pautan jemputan tidak sah")
            shot(pg, "07-keadaan-ralat")

        a = admin.new_page()

        @step("MPC: Jemput agensi (keadaan berjaya)")
        def _():
            dev_login(a, "Pentadbir MPC")
            a.goto(BASE + "/mpc/jemputan")
            a.fill("#f-org_name", ORG)
            a.fill("#f-coordinator_name", "Penyelaras Ujian")
            a.fill("#f-email", EMAIL)
            a.get_by_role("button", name="Jemput agensi").click()
            expect(a.locator(".flash").first).to_contain_text("Jemputan dihantar")
            shot(a, "08-mpc-jemputan")

        u = agency.new_page()
        token = {}

        @step("Penerima: pratonton tidak menggunakan token; sahkan identiti dengan kod; Terima jemputan")
        def _():
            body = outbox_text(a, EMAIL)
            token["t"] = re.search(r"/jemputan/([A-Za-z0-9_-]{20,})", body).group(1)
            u.goto(f"{BASE}/jemputan/{token['t']}")
            u.goto(f"{BASE}/jemputan/{token['t']}")
            expect(u.locator("main")).to_contain_text("Membuka halaman ini tidak menggunakan jemputan")
            u.fill("#f-email", EMAIL)
            u.get_by_role("button", name="Hantar kod pengesahan").click()
            otp = re.search(r"Kod pengesahan anda: (\d{6})", outbox_text(a, EMAIL)).group(1)
            u.fill("#f-otp", otp)
            u.fill("#f-password", "kata-laluan-ujian-123")
            u.get_by_role("button", name="Terima jemputan").click()
            expect(u.locator("h1")).to_contain_text("Daftar profil agensi")
            shot(u, "09-daftar-profil")

        @step("Agensi: daftar profil dan fungsi")
        def _():
            u.fill("#f-vision", "Perkhidmatan kesihatan primer yang cekap")
            u.fill("#f-objectives", "Meningkatkan akses rawatan pesakit luar")
            u.get_by_role("button", name="Simpan profil").click()
            expect(u.locator(".flash").first).to_contain_text("Profil disimpan")
            u.fill("form[action='/agensi/fungsi'] #f-name", "Perkhidmatan klinik kesihatan")
            u.fill("form[action='/agensi/fungsi'] #f-beneficiaries", "Penduduk setempat")
            u.fill("form[action='/agensi/fungsi'] #f-description", "Klinik kesihatan menyediakan konsultasi pesakit luar kepada penduduk setempat pada hari bekerja.")
            u.fill("form[action='/agensi/fungsi'] #f-record_sources", "Sistem rekod pesakit klinik")
            u.fill("form[action='/agensi/fungsi'] #f-services", "Konsultasi pesakit luar")
            u.get_by_role("button", name="Tambah fungsi").click()
            expect(u.locator("h1")).to_contain_text("Perkhidmatan klinik kesihatan")

        @step("Agensi: Jana cadangan AI, semak alasan/rujukan, terima calon output")
        def _():
            u.get_by_role("button", name="Jana cadangan AI").click()
            expect(u.locator("main")).to_contain_text("Alasan (cadangan model)")
            expect(u.locator("main")).to_contain_text("COFOG 1999 (UN), kod 07.2")
            shot(u, "10-cadangan-ai")
            u.get_by_role("button", name="Terima sebagai calon output").first.click()
            expect(u.locator(".status-row")).to_contain_text("Cadangan sistem")

        @step("Agensi: simpan draf kuantiti 2022–2023 sebelum kelulusan definisi")
        def _():
            u.select_option("select[name=status_2022]", "nilai"); u.fill("input[name=value_2022]", "10000"); u.fill("input[name=source_2022]", "Sistem rekod pesakit")
            u.select_option("select[name=status_2023]", "nilai"); u.fill("input[name=value_2023]", "10800"); u.fill("input[name=source_2023]", "Sistem rekod pesakit")
            u.get_by_role("button", name="Simpan draf kuantiti").click()
            expect(u.locator(".flash").first).to_contain_text("Draf kuantiti disimpan")

        @step("Agensi: penilaian Atkinson disahkan, definisi disahkan agensi dan dihantar ke MPC")
        def _():
            for n in range(1, 6):
                u.select_option(f"#st-{n}", "disokong")
                u.fill(f"#f-evidence_{n}", f"Bukti kriteria {n}: rekod sistem klinik 2022")
            u.get_by_role("button", name="Sahkan penilaian (penyelaras)").click()
            expect(u.locator(".flash").first).to_contain_text("disahkan")
            u.get_by_role("button", name="Sahkan definisi (agensi)").click()
            u.get_by_role("button", name="Hantar ke MPC").click()
            expect(u.locator(".status-row")).to_contain_text("Semakan MPC")
            shot(u, "11-output-semakan-mpc")

        r = approver.new_page()

        @step("Pelulus MPC (log masuk dengan papan kekunci): luluskan definisi")
        def _():
            creds = (Path(__file__).parent.parent / ".data" / "akaun-setempat.txt").read_text().strip().splitlines()
            pw = [l.split("\t")[2] for l in creds if l.startswith("mpc_approver")][-1]
            r.goto(BASE + "/log-masuk")
            r.focus("#f-email"); r.keyboard.type("pelulus@mpc.local")
            r.keyboard.press("Tab"); r.keyboard.type(pw); r.keyboard.press("Enter")
            r.wait_for_url(re.compile(r"/dashboard$"))
            r.goto(BASE + "/mpc")
            r.get_by_role("link", name=re.compile(ORG)).first.click()
            r.get_by_role("button", name=re.compile("Luluskan definisi")).click()
            expect(r.locator(".flash").first).to_contain_text("Definisi diluluskan")

        @step("Pentadbir MPC: terbitkan versi deflator (rujukan berversi)")
        def _():
            a.goto(BASE + "/mpc/rujukan")
            a.fill("form[action='/mpc/rujukan/deflator'] #f-id", f"E2E-DEFLATOR-{RUN}")
            a.fill("form[action='/mpc/rujukan/deflator'] #f-label", "Deflator ujian E2E")
            a.fill("form[action='/mpc/rujukan/deflator'] #f-source", "Ujian perjalanan pengguna")
            a.fill("form[action='/mpc/rujukan/deflator'] #f-rows", "buruh,*,2022,100\nburuh,*,2023,104\nbekalan,*,2022,100\nbekalan,*,2023,104\ncfc,*,2022,100\ncfc,*,2023,104")
            a.check("form[action='/mpc/rujukan/deflator'] input[name=apply]")
            a.locator("form[action='/mpc/rujukan/deflator'] button").click()
            expect(a.locator(".flash").first).to_contain_text("diterbitkan")

        @step("Agensi: rekod kewangan 2022–2023 dan agihan 100% kepada output")
        def _():
            for year, amt in [("2022", "240000"), ("2023", "249600")]:
                u.goto(f"{BASE}/agensi/kewangan?tahun={year}")
                f = "form[action='/agensi/kewangan']"
                u.select_option(f"{f} #f-year", year)
                u.select_option(f"{f} #f-function_id", label="Perkhidmatan klinik kesihatan")
                u.fill(f"{f} #f-ptj_code", "PTJ-K1"); u.fill(f"{f} #f-vot_code", "V-K1")
                u.select_option(f"{f} #f-object_code", "11000")
                u.fill(f"{f} #f-amount", amt); u.fill(f"{f} #f-source_ref", f"GL-{year}-01")
                u.get_by_role("button", name="Tambah rekod").click()
                u.locator("input.alloc").first.fill("100")
                u.get_by_role("button", name="Simpan agihan").first.click()
                expect(u.locator(".flash").first).to_contain_text("Agihan disimpan")
            shot(u, "12-kewangan-agihan")

        @step("Agensi: isi bilangan pekerja 2022–2023 dan data kualiti output (pentadbir agensi)")
        def _():
            u.goto(BASE + "/agensi/pekerja")
            u.get_by_label("Bilangan pekerja Perkhidmatan klinik kesihatan 2022").fill("10")
            u.get_by_label("Bilangan pekerja Perkhidmatan klinik kesihatan 2023").fill("10")
            u.fill("#f-source", "HRMIS — pengisian jawatan 31 Disember (ujian)")
            u.get_by_role("button", name="Simpan bilangan pekerja").click()
            expect(u.locator(".flash").first).to_contain_text("Bilangan pekerja disimpan")
            shot(u, "12a-bilangan-pekerja")
            u.goto(BASE + "/agensi/kualiti")
            expect(u.locator("main")).to_contain_text("Tiada pelarasan kualiti")
            u.locator("input[name=name]").first.fill("Pesakit dirawat dalam 30 minit")
            u.locator("input[name=unit]").first.fill("%")
            u.locator("input[name=source]").first.fill("Sistem giliran klinik (ujian)")
            u.get_by_label("Nilai kualiti 2022").first.fill("90")
            u.get_by_label("Nilai kualiti 2023").first.fill("99")
            u.get_by_role("button", name="Simpan data kualiti").first.click()
            expect(u.locator(".flash").first).to_contain_text("Data kualiti disimpan")
            expect(u.locator("main")).to_contain_text("Ada data kualiti")
            shot(u, "12b-data-kualiti")

        @step("Keadaan kosong: laporan rasmi agensi sebelum kelulusan data tahunan")
        def _():
            u.goto(BASE + "/laporan")
            expect(u.locator("main")).to_contain_text("Tiada data dalam skop ini")

        @step("Agensi: pengukuran draf dan hantar data tahunan 2022 dan 2023")
        def _():
            u.goto(BASE + "/agensi/pengukuran?tahun=2023")
            expect(u.locator(".demo-banner")).to_contain_text("bukan laporan rasmi")
            shot(u, "13-pengukuran-draf")
            u.goto(BASE + "/agensi/hantar")
            u.get_by_role("button", name="Hantar 2022").click()
            u.get_by_role("button", name="Hantar 2023").click()
            expect(u.locator("main")).to_contain_text("Semakan MPC")

        @step("Pelulus MPC: luluskan 2022 kemudian 2023 (dikunci, petikan hasil disimpan)")
        def _():
            for year in ["2022", "2023"]:
                r.goto(BASE + "/mpc")
                r.get_by_role("link", name=re.compile(f"{ORG}.*{year}")).click()
                r.get_by_role("button", name="Luluskan dan kunci").click()
                expect(r.locator(".flash").first).to_contain_text("Dikunci")

        @step("Agensi: laporan rasmi terkunci dan rekod terkunci menawarkan Mohon pindaan")
        def _():
            u.goto(BASE + "/laporan?tahun=2023")
            expect(u.locator("main")).to_contain_text("Diluluskan MPC · Dikunci")
            expect(u.locator(".kpis")).to_contain_text("108.00")  # output 108 ÷ input (249,600 ÷ 1.04 ÷ 240,000 = 100) × 100
            shot(u, "14-laporan-rasmi-terkunci")
            u.goto(BASE + "/agensi/kewangan?tahun=2023")
            expect(u.locator("main")).to_contain_text("Mohon pindaan")

        @step("Dashboard v2 (sumber rasmi selepas kelulusan): nasional → fungsi → agensi → data mentah agensi sendiri")
        def _():
            u.goto(BASE + "/dashboard")
            expect(u.locator("main")).to_contain_text("Data diluluskan MPC")
            expect(u.locator(".big-tiles")).to_contain_text("108.00")
            expect(u.locator("main")).to_contain_text("Agregat agensi yang diukur")
            shot(u, "17-dashboard-nasional")
            # Siri terlaras kualiti: output 108 × faktor 99/90 = 118.80; input 100 (10 pekerja → 10 pekerja)
            u.get_by_role("link", name="Terlaras kualiti").first.click()
            expect(u.locator(".big-tiles")).to_contain_text("118.80")
            expect(u.locator("main")).to_contain_text("Pelarasan kualiti meliputi 100")
            shot(u, "17a-dashboard-terlaras-kualiti")
            u.get_by_role("link", name="Tanpa pelarasan kualiti").first.click()
            u.get_by_role("link", name=re.compile("Lihat prestasi mengikut fungsi")).click()
            expect(u.locator("table")).to_contain_text("Jumlah nasional")
            shot(u, "18-dashboard-fungsi")
            u.locator("tbody a[href^='/dashboard/fungsi/']").first.click()
            u.get_by_role("link", name=ORG).first.click()
            u.get_by_role("link", name="Data mentah").click()
            expect(u.locator(".rawnote")).to_contain_text("agensi sendiri")
            shot(u, "19-dashboard-data-mentah")

        @step("Orang awam: daftar melalui pautan e-mel; nasional dan 10 fungsi sahaja")
        def _():
            pctx = browser.new_context(viewport={"width": 1366, "height": 900})
            p = pctx.new_page()
            em = f"awam{RUN}@contoh.test"
            p.goto(BASE + "/"); p.get_by_role("link", name="Daftar akaun awam").click()
            p.fill("#f-name", "Orang Awam Ujian"); p.fill("#f-email", em)
            p.fill("#f-password", "kata-laluan-awam-1"); p.fill("#f-confirm", "kata-laluan-awam-1")
            p.check("input[name=consent]"); p.get_by_role("button", name="Hantar e-mel pengesahan").click()
            expect(p.locator("h2")).to_contain_text("Semak e-mel anda")
            t = re.search(r"/daftar/sahkan/([A-Za-z0-9_-]{20,})", outbox_text(a, em)).group(1)
            p.goto(f"{BASE}/daftar/sahkan/{t}"); p.get_by_role("button", name="Aktifkan dan log masuk").click()
            p.wait_for_url(re.compile(r"/dashboard$"))
            p.goto(BASE + "/dashboard/fungsi")
            expect(p.locator("main")).to_contain_text("Paparan ini sama untuk semua pengguna berdaftar")
            assert p.locator("tbody a[href^='/dashboard/fungsi/']").count() == 0
            r2 = p.goto(BASE + "/dashboard/fungsi/07"); assert r2.status == 403
            pctx.close()

        @step("MPC: muat katalog agensi daripada buku Anggaran 2024; metodologi dengan rujukan berpautan")
        def _():
            a.goto(BASE + "/mpc/agensi")
            a.get_by_role("button", name="Muat katalog agensi ke ruang rasmi").click()
            expect(a.locator(".flash").first).to_contain_text("Katalog dimuatkan: 35 agensi baharu")
            expect(a.locator("main")).to_contain_text("Kementerian Kesihatan")
            expect(a.locator("main")).to_contain_text("B.42")
            shot(a, "22-mpc-katalog-agensi")
            a.goto(BASE + "/metodologi#rujukan")
            expect(a.locator("#rujukan")).to_contain_text("Atkinson (2005)")
            expect(a.locator("#perbelanjaan")).to_contain_text("Perbelanjaan kerajaan yang diambil kira")
            shot(a, "23-metodologi-rujukan")

        @step("Mudah alih: skrin output agensi dan laporan rasmi tanpa limpahan mendatar")
        def _():
            st = agency.storage_state()
            mctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, storage_state=st)
            m = mctx.new_page()
            m.goto(BASE + "/laporan?tahun=2023"); no_h_overflow(m); shot(m, "15-laporan-mudah-alih", full=False)
            m.goto(BASE + "/agensi"); no_h_overflow(m); shot(m, "16-agensi-mudah-alih", full=False)
            m.goto(BASE + "/dashboard"); no_h_overflow(m); shot(m, "20-dashboard-mudah-alih", full=False)
            m.goto(BASE + "/dashboard/fungsi"); shot(m, "21-fungsi-mudah-alih", full=False)
            mctx.close()
    except Exception:
        pass
    finally:
        browser.close()

ok = all(r["status"] == "LULUS" for r in results)
(OUT / "laporan.json").write_text(json.dumps({"url": BASE, "masa": time.strftime("%Y-%m-%d %H:%M:%S"), "lulus": ok, "langkah": results}, ensure_ascii=False, indent=2))
print(f"\n{'LULUS' if ok else 'GAGAL'}: {sum(r['status'] == 'LULUS' for r in results)}/{len(results)} langkah. Laporan: {OUT / 'laporan.json'}")
sys.exit(0 if ok else 1)
