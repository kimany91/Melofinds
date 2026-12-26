import contextlib
import shutil
import hashlib, hmac, importlib.util, json, re, tempfile, time, unittest
from pathlib import Path

import os, sys
os.environ.setdefault("MELOFINDS_HOME", tempfile.mkdtemp(prefix="mf-test-"))
sys.path.insert(0, str(Path(__file__).parent))
import mf_core as mpc
os.environ["MELOFINDS_QUOTA"] = "0"  # le vrai reste du jour de ntfy.sh ne doit pas jouer sur les tests
import mf_install as inst
KEY = "ab" * 32


def signed(payload, key=KEY):
    p = json.dumps(payload)
    return json.dumps({"p": p, "s": hmac.new(bytes.fromhex(key), p.encode(), hashlib.sha256).hexdigest()})



@contextlib.contextmanager
def polling(fn):
    """Faux ntfy.sh : `fn(code, since)` répond pour un sujet ; le programme interroge tous les
    sujets en une requête (poll_many) et relit un sujet seul pour les annulations (poll)."""
    many = lambda codes, since: [dict(ev, topic=c) for c in codes for ev in fn(c, since)]
    with mock.patch.object(mpc, "poll", fn), mock.patch.object(mpc, "poll_many", many):
        yield

class Names(unittest.TestCase):
    def test_jamais_free(self):
        cases = {
            '[FREE FOR PROFIT] Lil Uzi Vert Type Beat - "bankroll"': "Lil Uzi Vert Type Beat - 'bankroll'",
            "(FREE) Luther x Summrs Type Beat": "Luther x Summrs Type Beat",
            "FREE Lucki Type Beat | Free For Profit": "Lucki Type Beat",
            "[FREE] FFP Pluggnb Type Beat": "Pluggnb Type Beat",
            "Free For Profit Beats - Dark Trap Type Beat": "Dark Trap Type Beat",
            'Lil Uzi Type Beat - "Free"': "Lil Uzi Type Beat",
            "Damso Type Beat (Free for non profit) 100% FREE": "Damso Type Beat",
            "Instru rap gratuite | Royalty Free": "Instru rap",
            "【FREE】 Yeat Type Beat": "Yeat Type Beat",
        }
        for inp, out in cases.items():
            self.assertEqual(mpc.clean_title(inp), out, inp)
            self.assertNotRegex(mpc.clean_title(inp).lower(), r"free|ffp|gratuit")

    def test_cle_et_bpm(self):
        self.assertEqual(mpc.build_name("[FREE] Luther Type Beat - TREE", "F# min", 140), "Luther Type Beat - TREE [F# min, 140 BPM]")
        self.assertEqual(mpc.build_name("Luther Type Beat", None, 150), "Luther Type Beat [150 BPM]")
        self.assertEqual(mpc.build_name("Luther Type Beat", "C maj", None), "Luther Type Beat [C maj]")
        self.assertEqual(mpc.build_name("Luther Type Beat"), "Luther Type Beat")

    def test_etiquette_licence(self):
        self.assertEqual(mpc.build_name("[FREE FOR PROFIT] Luther Type Beat - TREE", "F# min", 140, "ffp"), "Luther Type Beat - TREE [F# min, 140 BPM] [FFP]")
        self.assertEqual(mpc.build_name("(FREE) Damso Type Beat", None, None, "fnp"), "Damso Type Beat [F]")
        self.assertEqual(mpc.build_name("Luther Type Beat", None, 150, "upto", 5000), "Luther Type Beat [150 BPM] [FFP, UPTO 5000]")
        self.assertEqual(mpc.build_name("Luther Type Beat", None, None, "upto", "pas un nombre"), "Luther Type Beat [FFP, UPTO]")
        self.assertEqual(mpc.build_name("Luther Type Beat", None, None, "paid"), "Luther Type Beat")
        self.assertEqual(mpc.build_name("Luther Type Beat", None, None, "../../evil"), "Luther Type Beat")

    def test_caracteres_dangereux(self):
        n = mpc.build_name('..\\..\\Windows\\system32/evil:*?"<>|.exe')
        for ch in '\\/:*?"<>|':
            self.assertNotIn(ch, n)
        self.assertEqual(mpc.build_name("CON"), "Prod CON")

    def test_detection_cle_bpm(self):
        self.assertEqual(mpc.find_key("bpm: 155 key: B min"), "B min")
        self.assertEqual(mpc.find_key("Tonalité : F# mineur"), "F# min")
        self.assertEqual(mpc.find_key("140bpm C#m\nFree for profit YouTube/SoundCloud only"), "C# min")
        self.assertEqual(mpc.find_key("🔑 C#m | 140 BPM"), "C# min")
        self.assertEqual(mpc.find_key("📈 140 BPM 🎹 Gm"), "G min")
        self.assertEqual(mpc.find_key("Bbm 150 BPM"), "Bb min")
        self.assertIsNone(mpc.find_key("150 BPM am I right"))
        self.assertIsNone(mpc.find_key("🎹 Beat made in FL"))
        self.assertEqual(mpc.find_bpm("prod. wondor D# Minor | 155 BPM"), 155)
        self.assertIsNone(mpc.find_bpm("12 bpm"))
        self.assertIsNone(mpc.valid_key("F# min; rm -rf /"))
        self.assertEqual(mpc.valid_key("C# min"), "C# min")
        self.assertIsNone(mpc.valid_bpm("999"))


class Signature(unittest.TestCase):
    def ok(self, **kw):
        m = {"mf": 2, "v": "r_RyAVAUr5w", "ts": int(time.time() * 1000), "n": "0123456789abcdef"}
        m.update(kw)
        return m

    def test_envoi_signe_accepte(self):
        self.assertEqual(mpc.verify(signed(self.ok()), KEY)["v"], "r_RyAVAUr5w")

    def test_mauvaise_cle_refusee(self):
        self.assertIsNone(mpc.verify(signed(self.ok(), "cd" * 32), KEY))

    def test_contenu_modifie_refuse(self):
        env = json.loads(signed(self.ok()))
        env["p"] = env["p"].replace("r_RyAVAUr5w", "XXXXXXXXXXX")
        self.assertIsNone(mpc.verify(json.dumps(env), KEY))

    def test_sans_signature_refuse(self):
        self.assertIsNone(mpc.verify(json.dumps(self.ok()), KEY))
        self.assertIsNone(mpc.verify("pas du json", KEY))

    def test_trop_vieux_refuse(self):
        self.assertIsNone(mpc.verify(signed(self.ok(ts=int((time.time() - 3 * 86400) * 1000))), KEY))

    def test_mauvaise_version_refusee(self):
        self.assertIsNone(mpc.verify(signed(self.ok(mf=1)), KEY))


class Fichiers(unittest.TestCase):
    def test_wav_et_dossier(self):
        with tempfile.TemporaryDirectory() as d:
            good = Path(d) / "a.wav"
            good.write_bytes(b"RIFF\x00\x00\x00\x00WAVEfmt ")
            fake = Path(d) / "b.wav"
            fake.write_bytes(b"MZ\x90\x00 pas un wav")
            self.assertTrue(mpc.is_wav(good))
            self.assertFalse(mpc.is_wav(fake))
            self.assertTrue(mpc.inside(Path(d) / "x.wav", d))
            self.assertFalse(mpc.inside(Path(d) / ".." / "x.wav", d))
            self.assertEqual(mpc.unique_path(d, "a").name, "a (2).wav")


class Installation(unittest.TestCase):
    def test_code_appairage(self):
        tok = "melofinds-" + "0a" * 16 + "." + "5b" * 32
        self.assertEqual(mpc.parse_pairing(tok), ("melofinds-" + "0a" * 16, "5b" * 32))
        self.assertEqual(mpc.parse_pairing("  " + tok.upper() + "\n"), ("melofinds-" + "0a" * 16, "5b" * 32))
        self.assertIsNone(mpc.parse_pairing("melofinds-123.abc"))
        self.assertIsNone(mpc.parse_pairing(tok + "; del C:"))
        # QR code : le PC crée un code valide, la clé reste après « # » (jamais envoyée au site)
        code, key = mpc.new_pairing()
        url = mpc.pairing_url(code, key)
        self.assertEqual(mpc.parse_pairing(url.split("#pair=")[1]), (code, key))
        self.assertTrue(url.startswith("https://kimany91.github.io/Melofinds/#pair="))
        self.assertNotEqual(mpc.new_pairing(), (code, key))
        rows = mpc.qr_rows(url)
        if rows is not None:  # segno installé (toujours dans le programme Windows)
            self.assertGreater(len(rows), 40)
            self.assertTrue(all(len(r) == len(rows) for r in rows))

    def test_versions(self):
        self.assertGreater(mpc.version_tuple("2.0.10"), mpc.version_tuple("2.0.9"))
        self.assertEqual(mpc.version_tuple("v2.1.0"), (2, 1, 0))
        # nouvelle numérotation : 1.20.1 vient après 3.20.0 (et vaut 3.20.1 pour les PC en 3.x)
        self.assertGreater(mpc.version_tuple("1.20.1"), mpc.version_tuple("3.20.0"))
        self.assertEqual(mpc.version_tuple("1.20.1"), mpc.version_tuple("3.20.1"))
        self.assertGreater(mpc.version_tuple("1.21.0"), mpc.version_tuple("1.20.1"))
        self.assertEqual(mpc.compat_version("1.20.1"), "3.20.1")

    def test_qr_le_panneau_entend_le_telephone(self):
        """La fenêtre du QR code reçoit le « ping » signé du téléphone par un flux ntfy
        (un faux serveur ici) ; les envois mal signés sont ignorés."""
        import threading
        from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
        good = signed({"mf": 2, "ts": int(time.time() * 1000), "n": "0123456789abcdef", "ping": 1, "dev": "Android · Chrome"})
        bad = signed({"mf": 2, "ts": int(time.time() * 1000), "n": "fedcba9876543210", "ping": 1}, "cd" * 32)
        hits = []

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_GET(self):
                hits.append(self.path)
                lines = [{"event": "open"}, {"event": "message", "id": "a1", "message": bad},
                         {"event": "keepalive"}, {"event": "message", "id": "a2", "message": good}]
                body = "".join(json.dumps(x) + "\n" for x in lines).encode()
                self.send_response(200)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        old = mpc.NTFY
        mpc.NTFY = f"http://127.0.0.1:{srv.server_address[1]}"
        try:
            msg = mpc.wait_signed("melofinds-" + "0" * 32, KEY, threading.Event(), timeout=5)
            stop = threading.Event()
            stop.set()
            self.assertIsNone(mpc.wait_signed("melofinds-" + "0" * 32, KEY, stop))  # fenêtre fermée
        finally:
            mpc.NTFY = old
            srv.shutdown()
        self.assertEqual(msg["n"], "0123456789abcdef")
        self.assertEqual(msg["dev"], "Android · Chrome")
        self.assertEqual(len(hits), 1)
        self.assertIn("/json?since=", hits[0])


class MiseAJour(unittest.TestCase):
    def manifest(self, **kw):
        m = {"version": "9.9.9", "url": f"{mpc.RELEASES}/download/pc-v9.9.9/MelofindsPC.exe", "sha256": "ab" * 32}
        m.update(kw)
        old = mpc.http_get
        mpc.http_get = lambda url, timeout=40: json.dumps(m).encode()
        try:
            return mpc.check_update()
        finally:
            mpc.http_get = old

    def test_version_officielle_acceptee(self):
        self.assertEqual(self.manifest()[0], "9.9.9")

    def test_deja_a_jour(self):
        self.assertIsNone(self.manifest(version=mpc.VERSION))
        # version.json publié : « version » = numéro pour les PC en 3.x, « display » = le vrai
        self.assertIsNone(self.manifest(version=mpc.compat_version(), display=mpc.VERSION))
        self.assertEqual(self.manifest(version="3.99.0", display="1.99.0")[0], "1.99.0")

    def test_autre_site_refuse(self):
        with self.assertRaises(ValueError):
            self.manifest(url="https://evil.example/MelofindsPC.exe")
        with self.assertRaises(ValueError):
            self.manifest(url="https://github.com/pirate/Melofinds/releases/download/x/MelofindsPC.exe")

    def test_sans_empreinte_refuse(self):
        with self.assertRaises(ValueError):
            self.manifest(sha256="pas-une-empreinte")


class Appareils(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp(prefix="mf-cfg-"))
        mpc.P.set(self.d)

    def test_migration_2x(self):
        code, key = "melofinds-" + "1a" * 16, "2b" * 32
        (self.d / "config.json").write_text(json.dumps({"code": code, "cle": key, "dossier": "/x", "since": "m9", "done": ["abcdefghijk"], "history": [{"t": "a"}]}))
        cfg = mpc.load_config()
        self.assertEqual(len(cfg["devices"]), 1)
        self.assertEqual(cfg["devices"][0]["code"], code)
        self.assertNotIn("cle", cfg)
        st = mpc.load_state()
        self.assertEqual(st["since"][code], "m9")
        self.assertEqual(st["done"], ["abcdefghijk"])

    def test_telephone_ajoute_pendant_un_tour_du_programme(self):
        """Le programme en ligne a lu les réglages au début de son tour ; le panneau ajoute un
        téléphone (QR code) ; le programme enregistre ses liens : le téléphone reste."""
        cfg = mpc.load_config()
        inst.add_device(cfg, "melofinds-" + "1a" * 16 + "." + "2b" * 32, "Ancien")
        mpc.save_config(cfg)
        worker = mpc.load_config()
        gui = mpc.load_config()
        inst.add_device(gui, "melofinds-" + "3c" * 16 + "." + "4d" * 32, "Téléphone (QR code)")
        mpc.save_config(gui)
        worker["yt_links"] = {"p1": "abcdefghijk"}
        mpc.save_config(worker)
        worker["yt_links"]["p2"] = "bbbbbbbbbbb"
        mpc.save_config(worker)
        now = mpc.load_config()
        self.assertEqual([d["name"] for d in now["devices"]], ["Ancien", "Téléphone (QR code)"])
        self.assertEqual(now["yt_links"], {"p1": "abcdefghijk", "p2": "bbbbbbbbbbb"})
        # retirer un appareil marche toujours
        g = mpc.load_config()
        g["devices"] = [d for d in g["devices"] if d["name"] != "Ancien"]
        mpc.save_config(g)
        self.assertEqual([d["name"] for d in mpc.load_config()["devices"]], ["Téléphone (QR code)"])

    def test_plusieurs_appareils(self):
        cfg = mpc.load_config()
        a = inst.add_device(cfg, "melofinds-" + "1a" * 16 + "." + "2b" * 32, "iPhone")
        b = inst.add_device(cfg, "melofinds-" + "3c" * 16 + "." + "4d" * 32, "")
        self.assertEqual([d["name"] for d in cfg["devices"]], ["iPhone", "Appareil 2"])
        inst.add_device(cfg, "melofinds-" + "1a" * 16 + "." + "5e" * 32, "")  # même téléphone, nouvelle clé
        self.assertEqual(len(cfg["devices"]), 2)
        self.assertEqual(cfg["devices"][0]["cle"], "5e" * 32)
        with self.assertRaises(ValueError):
            inst.add_device(cfg, "n'importe quoi", "")
        mpc.save_config(cfg)
        self.assertEqual(len(mpc.load_config()["devices"]), 2)
        self.assertNotEqual(a["id"], b["id"])

    def test_appareil_invalide_ignore(self):
        (self.d / "config.json").write_text(json.dumps({"devices": [{"code": "x", "cle": "y"}, {"code": "melofinds-" + "1a" * 16, "cle": "2b" * 32, "id": "d1"}]}))
        self.assertEqual(len(mpc.load_config()["devices"]), 1)


class Configuration(unittest.TestCase):
    def test_reprise_ancienne_version_et_configuration(self):
        old = Path(tempfile.mkdtemp(prefix="mf-old-"))
        new = Path(tempfile.mkdtemp(prefix="mf-new-"))
        code, key = "melofinds-" + "6f" * 16, "7a" * 32
        (old / "config.json").write_text(json.dumps({"code": code, "cle": key, "dossier": str(old / "Prods")}))
        (old / "tools").mkdir()
        (old / "tools" / "yt-dlp.exe").write_text("x")
        orig = mpc.previous_install_dirs
        mpc.previous_install_dirs = lambda: [old]
        try:
            mpc.P.set(new)
            cfg = inst.configure(dossier=str(new / "Mes prods"), pairing="melofinds-" + "8b" * 16 + "." + "9c" * 32, device_name="PC portable")
        finally:
            mpc.previous_install_dirs = orig
        self.assertEqual([d["code"] for d in cfg["devices"]], [code, "melofinds-" + "8b" * 16])  # ancien téléphone gardé
        self.assertEqual(cfg["dossier"], str(new / "Mes prods"))
        self.assertTrue((new / "Mes prods").is_dir())
        self.assertTrue((new / "tools" / "yt-dlp.exe").exists())  # outils repris, pas retéléchargés
        self.assertTrue((old / "config.json").exists())  # l'ancien dossier n'est pas modifié

    def test_code_invalide_refuse(self):
        mpc.P.set(Path(tempfile.mkdtemp(prefix="mf-cfg-")))
        with self.assertRaises(ValueError):
            inst.configure(pairing="pas un code")


if __name__ == "__main__":
    unittest.main()


# ---------------------------------------------------------------------------
# FLmake : projet FL Studio préparé à partir du modèle

import struct
import mf_flmake as FM


def _ev(eid, val):
    if eid >= 192:
        return bytes([eid]) + FM._varint(len(val)) + val
    return bytes([eid]) + val


def _u16(s):
    return (s + "\0").encode("utf-16-le")


def fake_flp(version="25.2.4.4960", tempo=130, clip=False, ppq=96, tracks=("INSTRU", "VOICE", "")):
    """Petit projet au format FL : version, tempo, un canal « Kick » (sampler), le
    mixer avec un plugin (Graillon…), un arrangement avec des pistes nommées."""
    evs = [_ev(199, (version + "\0").encode()), _ev(172, b"\x01"), _ev(1, b"\0"), _ev(194, _u16("MODEL FL"))]
    if tempo:
        evs.append(_ev(156, struct.pack("<I", tempo * 1000)))
    evs += [_ev(64, struct.pack("<H", 0)), _ev(21, b"\0"), _ev(201, _u16("")), _ev(203, _u16("Kick")),
            _ev(212, bytes(36) + struct.pack("<II", 7, 9) + bytes(8)), _ev(196, _u16(r"%FLStudioFactoryData%\Kick.wav"))]
    nchan = 1
    if clip:  # un son déjà posé sur la piste INSTRU
        evs += [_ev(64, struct.pack("<H", 1)), _ev(21, b"\4"), _ev(201, _u16("")), _ev(203, _u16("placeholder")),
                _ev(212, bytes(44)), _ev(196, _u16(r"C:\Sons\placeholder.wav"))]
        nchan = 2
    major = int(version.split(".")[0])
    size = 80 if major >= 25 else 60 if major >= 21 else 32
    rec = b""
    if clip:
        rec = FM._clip_record(size, 96, 1, 1234, 499, 1)
    evs += [_ev(99, struct.pack("<H", 0)), _ev(241, _u16("Arrangement")), _ev(233, rec)]
    for n, name in enumerate(tracks, 1):
        evs.append(_ev(238, struct.pack("<I", n) + bytes(66)))
        if name:
            evs.append(_ev(239, _u16(name)))
    evs += [_ev(236, bytes(12)), _ev(213, bytes(range(256)) * 2), _ev(203, _u16("Graillon 3"))]  # mixer : insert 2
    body = b"".join(evs)
    return struct.pack("<4sIhHH", b"FLhd", 6, 0, nchan, ppq) + b"FLdt" + struct.pack("<I", len(body)) + body


def fake_wav(seconds=10, rate=48000, ch=2):
    data = b"\0" * (rate * ch * 2 * seconds)
    fmt = struct.pack("<HHIIHH", 1, ch, rate, rate * ch * 2, ch * 2, 16)
    return b"RIFF" + struct.pack("<I", 36 + len(data) + 12) + b"WAVE" + b"fmt " + struct.pack("<I", 16) + fmt \
        + b"LIST" + struct.pack("<I", 4) + b"INFO" + b"data" + struct.pack("<I", len(data)) + data


class FLmake(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp(prefix="mf-fl-"))
        self.wav = self.d / "Prod [C# min, 150 BPM].wav"
        self.wav.write_bytes(fake_wav(10))

    def tpl(self, **kw):
        p = self.d / f"tpl{len(list(self.d.glob('tpl*')))}.flp"
        p.write_bytes(fake_flp(**kw))
        return p

    def build(self, **kw):
        out = self.d / "out" / "Prod.flp"
        FM.build_project(self.tpl(**kw), self.wav, out, bpm=150, title="Prod")
        return FM.Project(out.read_bytes())

    def instru(self, pr):
        size, blob, clips = pr.clips()
        ch = pr.channels()
        return size, [(c, ch[c["item"]]) for c in clips if c["item"] < FM.PATTERN_BASE and ch.get(c["item"], {}).get("sample") == str(self.wav.resolve())]

    def test_changer_le_bpm_dun_projet(self):
        """Nouveau BPM sur un projet existant : tempo + longueur du clip de l'instru, copie de l'ancien gardée."""
        out = self.d / "out" / "Prod.flp"
        FM.build_project(self.tpl(tracks=("VOICE", "INSTRU", "")), self.wav, out, bpm=150, title="Prod")
        before = self.instru(FM.Project(out.read_bytes()))[1][0][0]["len"]
        self.assertIn("120 BPM", FM.retempo(out, 120))
        pr = FM.Project(out.read_bytes())
        self.assertEqual(FM.project_tempo(out), 120.0)
        after = self.instru(pr)[1][0][0]["len"]
        self.assertAlmostEqual(after / before, 120 / 150, delta=0.01)
        self.assertTrue((out.parent / "Prod (avant changement de BPM).flp.bak").exists())
        with self.assertRaises(FM.FlpError):
            FM.retempo(out, 999)

    def test_lecture_ecriture_identique(self):
        for v in ("25.2.4.4960", "21.2.3.4004", "20.8.4.2576"):
            data = fake_flp(version=v, clip=True)
            self.assertEqual(FM.write_flp(*FM.read_flp(data)), data)

    def test_evenement_172_fl25(self):
        fmt, nchan, ppq, evs = FM.read_flp(fake_flp())
        self.assertEqual(nchan, 1)
        self.assertEqual(evs[1], [172, b"\x01"])  # 1 octet, pas 4 (sinon tout se décale)

    def test_modele_fl25_sans_son_instru_creee_sur_la_piste_instru(self):
        pr = self.build(tracks=("VOICE", "INSTRU", ""))
        size, mine = self.instru(pr)
        self.assertEqual(size, 80)
        self.assertEqual(len(mine), 1)
        clip, ch = mine[0]
        self.assertEqual((clip["track"], clip["pos"], clip["len"]), (2, 0, 10 * 150 / 60 * 96))
        self.assertEqual((ch["type"], ch["name"]), (4, "Prod [C# min, 150 BPM]"))
        self.assertEqual(pr.nchan, 2)
        blob = pr.clips()[1]
        self.assertEqual(struct.unpack_from("<ff", blob, 24), (-1.0, -1.0))  # clip entier
        self.assertEqual(struct.unpack_from("<f", blob, 52)[0], 1.0)
        self.assertEqual(struct.unpack_from("<d", blob, 64)[0], 1.0)
        rt = [v for e, v in pr.events[ch["start"]:ch["end"]] if e == FM.EV_CHANNEL_RUNTIME][0]
        self.assertEqual(struct.unpack_from("<II", rt, 36), (8, 10))  # identifiants de voix uniques

    def test_piste_du_haut_par_defaut(self):
        pr = self.build(tracks=("", "VOICE"))
        self.assertEqual(self.instru(pr)[1][0][0]["track"], 1)

    def test_formats_fl21_et_fl20(self):
        for v, size in (("21.2.3.4004", 60), ("20.8.4.2576", 32)):
            got, mine = self.instru(self.build(version=v))
            self.assertEqual((got, len(mine)), (size, 1), v)

    def test_tempo(self):
        pr = self.build(tempo=130)
        self.assertEqual([struct.unpack("<I", v)[0] for e, v in pr.events if e == 156], [150000])
        pr = self.build(tempo=None)  # FL n'écrit pas le tempo par défaut : on l'ajoute
        self.assertEqual([struct.unpack("<I", v)[0] for e, v in pr.events if e == 156], [150000])
        self.assertEqual(pr.events[-1][0], 156)

    def test_son_deja_pose_remplace(self):
        pr = self.build(clip=True)
        size, mine = self.instru(pr)
        self.assertEqual(pr.nchan, 2)  # pas de canal en plus
        self.assertEqual(len(mine), 1)
        self.assertEqual((mine[0][0]["pos"], mine[0][0]["len"]), (0, 2400))

    def test_reste_du_modele_intact(self):
        pr = self.build()
        self.assertIn([213, bytes(range(256)) * 2], pr.events)  # plugins du mixer (preset de voix)
        self.assertEqual([FM._text(v, True) for e, v in pr.events if e == 194], ["Prod"])
        kick = pr.channels()[0]
        self.assertEqual(kick["sample"], r"%FLStudioFactoryData%\Kick.wav")

    def test_duree_wav(self):
        self.assertAlmostEqual(FM.wav_seconds(self.wav), 10.0)

    def test_modeles_refuses(self):
        self.assertFalse(FM.inspect_template(self.d / "absent.flp")["ok"])
        (self.d / "faux.flp").write_bytes(b"MThd pas un projet")
        self.assertFalse(FM.inspect_template(self.d / "faux.flp")["ok"])
        t = FM.inspect_template(self.tpl())
        self.assertTrue(t["ok"], t["msg"])
        self.assertEqual((t["track"], t["track_name"]), (1, "INSTRU"))

    def test_make_dossier_au_nom_de_la_prod(self):
        tpl = self.tpl()
        cfg = {"dossier": str(self.d), "flmake": {"on": True, "template": str(tpl), "dossier": str(self.d / "FL")}}
        out, msg = FM.make(self.wav, "C# min", 150, None, cfg)
        self.assertEqual(out, self.d / "FL" / "Prod [C# min, 150 BPM]" / "Prod [C# min, 150 BPM].flp")
        out2, _ = FM.make(self.wav, "C# min", 150, None, cfg)
        self.assertEqual(out2, self.d / "FL" / "Prod [C# min, 150 BPM] (2)" / "Prod [C# min, 150 BPM] (2).flp")
        self.assertIn("C# min", msg)
        self.assertEqual([p.name for p in FM.recent_projects(cfg)][:1], [out2.name])
        self.assertEqual(FM.split_key("Bb maj"), ("Bb", "maj"))
        self.assertEqual(FM.maybe_make(self.wav, None, None, None, {"flmake": {"on": False}}), (None, None))

    def test_script_fl_valide(self):
        compile(FM.script_text(), "device_MelofindsFLmake.py", "exec")
        self.assertIn("# name=Melofinds FLmake", FM.script_text().splitlines()[0])


# ---------------------------------------------------------------------------
# Mes projets FL : un dossier par prod (« Nom/Nom.wav » + « Nom/Nom.flp »)

import mf_library as L


class MesProjetsFL(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp(prefix="mf-lib-"))
        mpc.P.set(self.d / "prog")
        self.root = self.d / "Projets FL"
        self.root.mkdir()
        tpl = self.d / "MODEL FL.flp"
        tpl.write_bytes(fake_flp())
        self.cfg = {"dossier": str(self.d / "Prods (ancien)"), "devices": [],
                    "flmake": {"on": True, "template": str(tpl), "dossier": str(self.root)}}
        mpc.save_config(self.cfg)
        self.name = "Lucki Type Beat - 'Haze' [C# min, 150 BPM] [FFP]"
        # comme un téléchargement : la prod arrive dans son propre dossier
        self.wav = mpc.unique_project(self.root, self.name)
        self.wav.parent.mkdir()
        self.wav.write_bytes(fake_wav(2))
        self.flp, _ = FM.make(self.wav, "C# min", 150, None, mpc.load_config())
        (self.flp.parent / f"{self.name} (autosave).flp").write_bytes(self.flp.read_bytes())
        (self.flp.parent / f"{self.name}.mp3").write_bytes(b"export")

    def project(self, name=None):
        return next(i for i in L.scan_projects() if i.name == (name or self.name))

    def test_un_dossier_par_prod(self):
        self.assertEqual(self.wav, self.root / self.name / f"{self.name}.wav")
        self.assertEqual(self.flp, self.root / self.name / f"{self.name}.flp")  # projet à côté de la prod
        self.assertIn(str(self.wav.resolve()), L._flp_samples(self.flp))
        self.assertEqual(mpc.unique_project(self.root, self.name), self.root / f"{self.name} (2)" / f"{self.name} (2).wav")
        self.assertEqual(mpc.projects_root(mpc.load_config()), self.root)

    def test_prod_venue_d_ailleurs_copiee_dans_son_projet(self):
        ext = self.d / "Ailleurs" / "Beat [D min, 90 BPM].wav"
        ext.parent.mkdir()
        ext.write_bytes(fake_wav(1))
        out, _ = FM.make(ext, "D min", 90, None, mpc.load_config())
        self.assertEqual(out.parent, self.root / ext.stem)
        copy = out.parent / f"{ext.stem}.wav"
        self.assertTrue(copy.exists() and ext.exists())
        self.assertIn(str(copy.resolve()), L._flp_samples(out))

    def test_noms(self):
        self.assertEqual(L.parse_name(self.name), ("Lucki Type Beat - 'Haze'", "[C# min, 150 BPM] [FFP]", "C# min", 150, "FFP"))
        self.assertEqual(L.parse_name("Prod [FFP, UPTO 5000] (2)")[1:], ("[FFP, UPTO 5000]", "", None, "FFP, UPTO 5000"))
        self.assertEqual(L.parse_name("Beat [Remix] [C min]")[:2], ("Beat [Remix]", "[C min]"))
        self.assertEqual(L.clean_new_title(' Ma prod: "finale"? '), "Ma prod finale")

    def test_liste_des_projets(self):
        perso = self.root / "Mon son perso"
        perso.mkdir()
        (perso / "Mon son perso.flp").write_bytes(fake_flp())
        (self.root / "Vieux projet.flp").write_bytes(fake_flp())
        seule = self.root / "Prod seule [140 BPM]"
        seule.mkdir()
        (seule / "Prod seule [140 BPM].wav").write_bytes(fake_wav(1))  # FLmake désactivé : la prod seule
        items = {i.name: i for i in L.scan_projects()}
        self.assertEqual(sorted(items), sorted([self.name, "Mon son perso", "Vieux projet", "Prod seule [140 BPM]"]))
        it = items[self.name]
        self.assertEqual((it.kind, it.key, it.bpm, it.extra["instru"], it.extra["files"]), ("project", "C# min", 150, "Lucki Type Beat - 'Haze'", 4))
        self.assertEqual(it.extra["instru_path"].resolve(), self.wav.resolve())
        self.assertIsNone(items["Vieux projet"].folder)
        self.assertIsNone(items["Prod seule [140 BPM]"].flp)
        # ouvrir un projet qui n'a que la prod : le projet FL est créé à côté
        out, _ = FM.make(items["Prod seule [140 BPM]"].extra["instru_path"], None, 140, None, mpc.load_config())
        self.assertEqual(out, seule / "Prod seule [140 BPM].flp")

    def test_favori_projet(self):
        L.toggle_fav(self.project())
        self.assertTrue(self.project().fav)
        self.assertEqual(mpc.load_config().get("fav_projects"), [f"p:{self.name.lower()}"])
        L.toggle_fav(self.project())
        self.assertFalse(self.project().fav)

    def test_renommer_tout_le_projet(self):
        L.toggle_fav(self.project())
        new = L.rename(self.project(), "Haze (finale)")
        self.assertEqual(new, "Haze (finale) [C# min, 150 BPM] [FFP]")
        folder = self.root / new
        self.assertEqual(sorted(p.name for p in folder.iterdir()),
                         sorted([f"{new}.flp", f"{new} (autosave).flp", f"{new}.mp3", f"{new}.wav"]))
        new_wav = folder / f"{new}.wav"
        for f in folder.glob("*.flp"):
            self.assertIn(str(new_wav.resolve()), L._flp_samples(f))  # l'instru suit
            titles = [FM._text(v, True) for e, v in FM.read_flp(f.read_bytes())[3] if e == FM.EV_TITLE]
            self.assertEqual(titles, [new])
        it = self.project(new)
        self.assertTrue(it.fav)
        # le PC ne retélécharge pas une prod dont le projet a été renommé
        st = {"files": {"jNQXAC9IVRw": str(self.wav.resolve())}}
        self.assertEqual(mpc.received_file(st, mpc.load_config(), "jNQXAC9IVRw", [self.root]).resolve(), new_wav.resolve())

    def test_renommer_annule_si_nom_pris(self):
        (self.root / "Pris [C# min, 150 BPM] [FFP]").mkdir()
        before = sorted(str(p.relative_to(self.d)) for p in self.d.rglob("*"))
        flp_bytes = self.flp.read_bytes()
        with self.assertRaises(L.LibError):
            L.rename(self.project(), "Pris")
        self.assertEqual(sorted(str(p.relative_to(self.d)) for p in self.d.rglob("*")), before)  # tout est remis
        self.assertEqual(self.flp.read_bytes(), flp_bytes)

    def test_renommer_quand_windows_refuse_un_instant(self):
        # l'antivirus / l'indexation ouvrent le dossier une seconde : on réessaie, et le lecteur lâche le son
        real, calls, released = L.os.replace, {"n": 0}, []
        L.BEFORE_MOVE.append(lambda it: released.append(it.name))

        def flaky(a, b):
            calls["n"] += 1
            if calls["n"] <= 2:
                raise PermissionError(5, "Accès refusé")
            return real(a, b)
        try:
            with mock.patch.object(L.os, "replace", flaky), mock.patch.object(L.time, "sleep", lambda s: None):
                new = L.rename(self.project(), "Haze (finale)")
        finally:
            L.BEFORE_MOVE.pop()
        self.assertEqual(new, "Haze (finale) [C# min, 150 BPM] [FFP]")
        self.assertTrue((self.root / new).is_dir())
        self.assertEqual(released, [self.name])
        # toujours refusé : tout est remis et le message dit quoi faire
        before = sorted(str(p.relative_to(self.d)) for p in self.d.rglob("*"))

        def never(a, b):
            raise PermissionError(5, "Accès refusé")
        with mock.patch.object(L.os, "replace", never), mock.patch.object(L.time, "sleep", lambda s: None):
            with self.assertRaises(L.LibError) as cm:
                L.rename(self.project(new), "Autre")
        self.assertIn("ouvert dans un autre programme", str(cm.exception))
        self.assertIn("FL Studio", str(cm.exception))
        self.assertEqual(sorted(str(p.relative_to(self.d)) for p in self.d.rglob("*")), before)

    def test_prod_supprimee_retelechargee(self):
        st = {"files": {"jNQXAC9IVRw": str(self.wav)}}
        self.assertEqual(mpc.received_file(st, self.cfg, "jNQXAC9IVRw", [self.root]), self.wav)
        self.wav.unlink()
        self.assertIsNone(mpc.received_file(st, self.cfg, "jNQXAC9IVRw", [self.root]))
        self.assertIsNone(mpc.received_file({}, self.cfg, "jNQXAC9IVRw", [self.root]))
        # anciennes versions : nom seul, dans l'ancien dossier des prods
        old = Path(self.cfg["dossier"])
        old.mkdir()
        (old / "x.wav").write_bytes(fake_wav(1))
        self.assertEqual(mpc.received_file({"files": {"v": "x.wav"}}, self.cfg, "v", [self.root, old]), old / "x.wav")


class StyleDesProjets(MesProjetsFL):
    def test_couleur_auto_stable_puis_choisie(self):
        it = self.project()
        color, icon, styled = it.extra["color"], it.extra["icon"], it.extra["styled"]
        self.assertIn(color, L.PALETTE)
        self.assertEqual((icon, styled), (L.ICONS[0], False))
        self.assertEqual(self.project().extra["color"], color)  # toujours la même couleur
        L.set_style(it, "#ec4899", "☾")
        it = self.project()
        self.assertEqual((it.extra["color"], it.extra["icon"], it.extra["styled"]), ("#ec4899", "☾", True))
        L.set_style(it, None, None)  # par défaut
        self.assertEqual((self.project().extra["color"], self.project().extra["icon"]), (color, L.ICONS[0]))

    def test_style_suit_le_renommage(self):
        L.set_style(self.project(), "#22d3ee", "⚡")
        new = L.rename(self.project(), "Autre nom")
        it = self.project(new)
        self.assertEqual((it.extra["color"], it.extra["icon"]), ("#22d3ee", "⚡"))

    def test_style_inconnu_ignore(self):
        cfg = mpc.load_config()
        cfg["project_style"] = {self.project().id: {"color": "red; rm -rf", "icon": "<script>"}}
        mpc.save_config(cfg)
        it = self.project()
        self.assertIn(it.extra["color"], L.PALETTE)
        self.assertEqual(it.extra["icon"], L.ICONS[0])


class Tunebat(unittest.TestCase):
    """Clé / BPM trouvés avec Tunebat : bon morceau seulement, marqués [TB …] dans le nom."""
    ITEMS = [
        {"n": "COLD", "as": ["Nemzzz"], "d": 160000, "k": "A♯ minor", "b": 142},
        {"n": "NEMZZZ TYPE BEAT", "as": ["Nemzzz"], "d": 173000, "k": "D major", "b": 145},
        {"n": "Haze", "as": ["Kxvi Beats"], "d": 151000, "k": "C♯ Minor", "b": 150.2},
        {"n": "Haze", "as": ["Someone Else"], "d": 200000, "k": "E minor", "b": 90},
    ]

    def test_meme_choix_que_l_app_web(self):
        self.assertEqual(mpc.beat_name('[FREE] Lucki Type Beat "Haze" | Free For Profit'), "Haze")
        self.assertEqual(mpc.beat_name("Don't Stop Type Beat 'Nuit'"), "Nuit")
        self.assertEqual(mpc.tb_queries('[FREE] Lucki Type Beat "Haze"', "Kxvi Beats"), ["Haze Kxvi", "Haze"])
        self.assertEqual([mpc.tb_key("A♯ minor"), mpc.tb_key("D Major"), mpc.tb_key("B♭ minor"), mpc.tb_key("???")],
                         ["A# min", "D maj", "Bb min", None])
        p = mpc.tb_pick(self.ITEMS, 'Lucki Type Beat "Haze"', "Kxvi Beats", 152)
        self.assertEqual((p["key"], p["bpm"]), ("C# min", 150))
        self.assertIsNone(mpc.tb_pick([self.ITEMS[3]], 'Lucki Type Beat "Haze"', "Kxvi Beats", 152))
        self.assertEqual(mpc.tb_pick(self.ITEMS, "NEMZZZ TYPE BEAT", "", 175)["bpm"], 145)
        self.assertIsNone(mpc.tb_pick(self.ITEMS, 'Pop Smoke Type Beat "Dior"', "Random", 120))
        self.assertIsNone(mpc.tb_pick("pas une liste", "x", "", 0))
        # valeurs bizarres renvoyées par le site : ignorées
        self.assertIsNone(mpc.tb_pick([{"n": "Haze", "as": ["Kxvi"], "d": 151000, "k": "<script>", "b": "abc"}], '"Haze"', "Kxvi", 151))

    def test_nom_avec_tb(self):
        t = '[FREE] Lucki Type Beat "Haze"'
        self.assertEqual(mpc.build_name(t, "C# min", 150, "ffp", tb_key=True, tb_bpm=True), "Lucki Type Beat 'Haze' [(Finded) Key C# minor, 150 BPM] [FFP]")
        self.assertEqual(mpc.build_name(t, "C# min", 150, tb_bpm=True), "Lucki Type Beat 'Haze' [C# min] [(Finded) 150 BPM]")
        self.assertEqual(mpc.build_name(t, "B min", None, tb_key=True), "Lucki Type Beat 'Haze' [(Finded) Key B minor]")
        self.assertEqual(mpc.build_name(t, "Bb maj", None, tb_key=True), "Lucki Type Beat 'Haze' [(Finded) Key Bb major]")
        self.assertEqual(mpc.build_name(t, "C# min", 150), "Lucki Type Beat 'Haze' [C# min, 150 BPM]")
        self.assertNotIn("free", mpc.build_name(t, "C# min", 150, "fnp", tb_key=True).lower())

    def test_priorite(self):
        self.assertEqual(mpc.pick_value("C min", False, "D min"), ("C min", False))   # précisée dans l'app
        self.assertEqual(mpc.pick_value("C min", True, "D min"), ("D min", False))    # description > Tunebat
        self.assertEqual(mpc.pick_value("C min", True, None), ("C min", True))        # Tunebat (téléphone)
        self.assertEqual(mpc.pick_value(None, True, None), (None, False))

    def test_lecture_du_nom(self):
        r = L.parse_name_tb("Haze [C# min] [TB 150 BPM] [FFP]")
        self.assertEqual(r, ("Haze", "[C# min] [TB 150 BPM] [FFP]", "C# min", 150, "FFP", {"bpm"}))
        self.assertEqual(L.parse_name_tb("Haze [TB C# min, 150 BPM]")[5], {"key", "bpm"})
        self.assertEqual(L.parse_name("Haze [TB C# min, 150 BPM] [F]"), ("Haze", "[TB C# min, 150 BPM] [F]", "C# min", 150, "F"))
        self.assertEqual(L.parse_name_tb("Haze [TB toto]")[:2], ("Haze [TB toto]", ""))

    def test_lecture_du_nom_finded(self):
        r = L.parse_name_tb("Haze [(Finded) Key B minor, 140 BPM] [FFP]")
        self.assertEqual(r, ("Haze", "[(Finded) Key B minor, 140 BPM] [FFP]", "B min", 140, "FFP", {"key", "bpm"}))
        self.assertEqual(L.parse_name_tb("Haze [C# min] [(Finded) 150 BPM]")[2:], ("C# min", 150, "", {"bpm"}))
        self.assertEqual(L.parse_name_tb("Haze [(Finded) Key Bb major]")[2], "Bb maj")
        # le nom refait à partir de la lecture est identique (pas de renommage en boucle)
        name = mpc.build_name("Haze", "B min", 140, "ffp", tb_key=True, tb_bpm=True)
        title, suffix, key, bpm, lic, tb = L.parse_name_tb(name)
        self.assertEqual(mpc.build_name(title, key, bpm, "ffp", tb_key="key" in tb, tb_bpm="bpm" in tb), name)

    def _projet(self, name):
        d = Path(tempfile.mkdtemp(prefix="mf-tags-"))
        mpc.P.set(d / "prog")
        root = d / "Projets FL"
        root.mkdir()
        mpc.save_config({"dossier": str(root), "devices": [], "flmake": {"on": False, "dossier": str(root)}})
        wav = mpc.unique_project(root, name)
        wav.parent.mkdir()
        wav.write_bytes(fake_wav(1))
        return root, next(x for x in L.scan_projects() if x.name == name)

    def test_tags_trouves_apres_coup(self):
        root, it = self._projet("Haze [FFP]")
        self.assertEqual(L.set_tags(it, "B min", 140), "Haze [(Finded) Key B minor, 140 BPM] [FFP]")
        self.assertTrue((root / "Haze [(Finded) Key B minor, 140 BPM] [FFP]" / "Haze [(Finded) Key B minor, 140 BPM] [FFP].wav").exists())
        # nouvelle analyse : remplace ce qui avait été trouvé
        it = next(x for x in L.scan_projects() if x.title == "Haze")
        self.assertEqual(L.set_tags(it, "A min", 142), "Haze [(Finded) Key A minor, 142 BPM] [FFP]")
        # correction à la main : plus marquée « Finded »
        it = next(x for x in L.scan_projects() if x.title == "Haze")
        self.assertEqual(L.set_tags(it, "A min", None, user=True), "Haze [A min] [(Finded) 142 BPM] [FFP]")
        # rien de nouveau : pas de renommage
        it = next(x for x in L.scan_projects() if x.title == "Haze")
        self.assertEqual(L.set_tags(it, "A min", 142, user=True), "Haze [A min, 142 BPM] [FFP]")
        it = next(x for x in L.scan_projects() if x.title == "Haze")
        self.assertEqual(L.set_tags(it, "A min", 142, user=True), it.name)

    def test_cle_bpm_appliques_partout(self):
        """Re-Tunebat ou à la main : nom du dossier / des fichiers ET tempo du projet FL (chemins suivis)."""
        root, it = self._projet("Precious [(Finded) Key A major, 76 BPM] [FFP]")
        wav = next(it.folder.glob("*.wav"))
        tpl = it.folder.parent / "modele.flp"
        tpl.write_bytes(fake_flp(tracks=("VOICE", "INSTRU", "")))
        flp = it.folder / f"{it.folder.name}.flp"
        FM.build_project(tpl, wav, flp, bpm=76, title=it.folder.name)
        tpl.unlink()
        it = next(x for x in L.scan_projects() if x.title == "Precious")
        r = L.apply_key_bpm(it, "D min", 147, found=True)  # Re-Tunebat : remplace, marqué « (Finded) »
        self.assertEqual(r["name"], "Precious [(Finded) Key D minor, 147 BPM] [FFP]")
        new_flp = Path(r["flp"])
        self.assertTrue(new_flp.exists() and new_flp.parent.name == r["name"])
        self.assertEqual(FM.project_tempo(new_flp), 147.0)
        pr = FM.Project(new_flp.read_bytes())  # l'instru du projet pointe vers le fichier renommé
        self.assertTrue(any(Path(c["sample"]).exists() for c in pr.channels().values() if c["sample"]))
        it = next(x for x in L.scan_projects() if x.title == "Precious")
        r = L.apply_key_bpm(it, "E min", 150)  # à la main : plus « (Finded) »
        self.assertEqual(r["name"], "Precious [E min, 150 BPM] [FFP]")
        self.assertEqual(FM.project_tempo(r["flp"]), 150.0)
        with self.assertRaises(L.LibError):
            L.apply_key_bpm(it, "X maj", 999)

    def test_tags_ne_touchent_pas_au_beatmaker(self):
        root, it = self._projet("Nuit [C# min, 150 BPM]")
        # ce que le beatmaker a écrit reste ; l'analyse ne fait que compléter
        self.assertEqual(L.set_tags(it, "D min", 151), "Nuit [C# min, 150 BPM]")
        root, it = self._projet("Nuit [150 BPM]")
        self.assertEqual(L.set_tags(it, "D min", 151), "Nuit [150 BPM] [(Finded) Key D minor]")

    def test_renommer_garde_le_tb(self):
        d = Path(tempfile.mkdtemp(prefix="mf-tb-"))
        mpc.P.set(d / "prog")
        root = d / "Projets FL"
        root.mkdir()
        mpc.save_config({"dossier": str(root), "devices": [], "flmake": {"on": False, "dossier": str(root)}})
        name = "Haze [TB C# min, 150 BPM]"
        wav = mpc.unique_project(root, name)
        wav.parent.mkdir()
        wav.write_bytes(fake_wav(1))
        it = next(x for x in L.scan_projects() if x.name == name)
        self.assertEqual((it.key, it.bpm, it.extra["tb"]), ("C# min", 150, {"key", "bpm"}))
        self.assertEqual(L.rename(it, "Brume"), "Brume [TB C# min, 150 BPM]")
        self.assertTrue((root / "Brume [TB C# min, 150 BPM]" / "Brume [TB C# min, 150 BPM].wav").exists())


import http.client
import threading
from unittest import mock
import mf_worker as W
import melofinds_pc as MAIN


class Reconnexion(unittest.TestCase):
    """Le PC reste en ligne : plantages évités, réannonce, seul « Mettre hors ligne » l'arrête."""
    CODE = "melofinds-" + "a" * 32

    def setUp(self):
        self.d = Path(tempfile.mkdtemp(prefix="mf-reco-"))
        mpc.P.set(self.d)
        mpc._ntfy.update(day="", n=0, blocked=0.0)  # compteur de ntfy.sh remis à zéro (état du module)
        mpc.LOCAL_CODES.clear()
        self.cfg = {"dossier": str(self.d / "Prods"), "devices": [{"id": "d1", "name": "Tel", "code": self.CODE, "cle": "b" * 64}],
                    "flmake": {"on": False, "dossier": str(self.d / "Projets")}}
        mpc.save_config(self.cfg)
        self.replies = []
        self.patches = [mock.patch.object(mpc, "ensure_tools", lambda *a: []),
                        mock.patch.object(mpc, "update_ytdlp", lambda: None),
                        mock.patch.object(mpc, "resolve_install_dir", lambda: self.d),
                        mock.patch.object(mpc, "reply", lambda code, p: self.replies.append(p) or True)]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()

    def test_en_ligne_voulu(self):
        self.assertTrue(inst.wants_online())
        with mock.patch.object(inst, "stop_worker", lambda **k: True):
            inst.go_offline()
        self.assertFalse(inst.wants_online())
        with mock.patch.object(inst, "start_worker", lambda: True):
            inst.go_online()
        self.assertTrue(inst.wants_online())
        self.assertFalse(inst.wants_online({"devices": [], "online": True}))

    def test_demarrage_windows_respecte_hors_ligne(self):
        mpc.save_config({**mpc.load_config(), "online": False})
        with mock.patch.object(MAIN, "worker", side_effect=AssertionError("ne doit pas se mettre en ligne")):
            self.assertEqual(MAIN.main(["--background"]), 0)
        mpc.save_config({**mpc.load_config(), "online": True})
        with mock.patch.object(MAIN, "worker", return_value=0) as w:
            MAIN.main(["--background"])
            w.assert_called_once()

    def test_ancien_reglage_autostart_oublie(self):
        mpc.save_config({**mpc.load_config(), "autostart": False})
        cfg = inst.configure()
        self.assertNotIn("autostart", cfg)
        self.assertTrue(inst.wants_online(cfg))

    def test_erreurs_reseau_et_prod_qui_plante_sans_arret(self):
        msg = {"mf": 2, "n": "f" * 16, "v": "jNQXAC9IVRw", "t": "Prod"}
        calls = {"n": 0}

        def poll(code, since):
            calls["n"] += 1
            if calls["n"] == 1:
                raise http.client.IncompleteRead(b"")  # réseau coupé en pleine réponse
            return [{"id": "e1", "event": "message", "message": "x"}]
        with polling(poll), mock.patch.object(mpc, "verify", lambda raw, key: dict(msg)), \
                mock.patch.object(mpc, "download", side_effect=RuntimeError("boum")):
            self.assertEqual(W.worker(once=True), 0)  # 1er tour : coupure réseau
            self.assertEqual(W.worker(once=True), 0)  # 2e tour : la prod plante
        st = mpc.load_state()
        self.assertIn("f" * 16, st["seen"])  # pas retentée en boucle
        self.assertFalse(st["history"][0]["ok"])
        self.assertTrue(any(p.get("v") == "jNQXAC9IVRw" and p.get("ok") is False for p in self.replies))

    def test_reannonce_tant_que_le_reseau_ne_repond_pas(self):
        tries = []

        def reply(code, p):
            if p.get("pc") == "online":
                tries.append(1)
                if len(tries) >= 3:
                    mpc.P.stop.write_text("stop", encoding="utf-8")
                return len(tries) >= 3
            return True
        with mock.patch.object(mpc, "reply", reply), polling(lambda c, s: []), \
                mock.patch.object(mpc, "POLL_SECONDS", 0):
            t = threading.Thread(target=W.worker)
            t.start()
            t.join(20)
        self.assertFalse(t.is_alive())
        self.assertEqual(len(tries), 3)

    def test_mise_a_jour_ne_dit_pas_hors_ligne(self):
        with polling(lambda c, s: []), mock.patch.object(mpc, "POLL_SECONDS", 0):
            t = threading.Thread(target=W.worker)
            t.start()
            for _ in range(100):
                if mpc.lock_held():
                    break
                time.sleep(0.05)
            self.assertTrue(mpc.running())
            inst.stop_worker(timeout=10, reason="update")
            t.join(10)
        self.assertFalse(mpc.lock_held())
        self.assertFalse(any(p.get("pc") == "offline" for p in self.replies))
        self.assertTrue(inst.update_in_progress())  # le panneau ne le relance pas pendant la mise à jour
        # arrêt normal (« Mettre hors ligne ») : le téléphone est prévenu
        self.replies.clear()
        with polling(lambda c, s: []), mock.patch.object(mpc, "POLL_SECONDS", 0):
            t = threading.Thread(target=W.worker)
            t.start()
            for _ in range(100):
                if any(p.get("pc") == "online" for p in self.replies):
                    break
                time.sleep(0.05)
            inst.stop_worker(timeout=10)
            t.join(10)
        self.assertTrue(any(p.get("pc") == "offline" for p in self.replies))
        self.assertFalse(mpc.P.stop.exists())


class EcouteEtGestionDepuisLApp(unittest.TestCase):
    """Onglet « File d'attente » de l'app web : liste des projets, sons par version, commandes."""
    CODE = "melofinds-" + "c" * 32

    def setUp(self):
        mpc._ntfy.update(day="", n=0, blocked=0.0)  # compteur de ntfy.sh remis à zéro
        self.d = Path(tempfile.mkdtemp(prefix="mf-remote-"))
        mpc.P.set(self.d / "prog")
        self.root = self.d / "Projets FL"
        self.root.mkdir()
        mpc.save_config({"dossier": str(self.root), "devices": [{"id": "d1", "name": "Tel", "code": self.CODE, "cle": "b" * 64}],
                         "flmake": {"on": False, "dossier": str(self.root)}})
        self.name = "Haze [C# min, 150 BPM] [FFP]"
        p = self.root / self.name
        p.mkdir()
        for n in (f"{self.name}.wav", "Haze 1.3.3.wav", "Haze 0.1.wav", "Haze v1.0 (mix).mp3", "Haze 0.2.wav", "voix brute.wav"):
            (p / n).write_bytes(fake_wav(1))
        (p / "notes.txt").write_text("x")
        self.sent, self.files = [], []
        self.patches = [mock.patch.object(mpc, "reply", lambda code, m: self.sent.append(m) or True),
                        mock.patch.object(mpc, "publish_attachment", lambda code, data, fn, meta, timeout=60: self.files.append((fn, meta, len(data))) or True),
                        mock.patch.object(mpc, "make_preview", lambda src, out: (Path(out).write_bytes(b"a" * 4_000_000), Path(out))[1])]
        for x in self.patches:
            x.start()

    def tearDown(self):
        for x in self.patches:
            x.stop()

    def project(self):
        return next(i for i in L.scan_projects() if i.name == self.name)

    def test_versions(self):
        self.assertEqual([L.version_of(n) for n in ("Haze 1.3.3", "Haze v2", "Haze_v0.1 (mix)", "Haze [C# min, 150 BPM]", "Haze 140 bpm")],
                         [(1, 3, 3), (2,), (0, 1), None, None])
        files = L.audio_files(self.project())
        self.assertEqual([f["name"] for f in files][:5], [self.name, "Haze 0.1", "Haze 0.2", "Haze v1.0 (mix)", "Haze 1.3.3"])
        self.assertTrue(files[0]["instru"])
        self.assertEqual([f["name"] for f in files if f.get("latest")], ["Haze 1.3.3"])
        self.assertNotIn("notes", [f["name"] for f in files])

    def test_liste_pour_l_app(self):
        lib = L.library_index()
        p = lib["projects"][0]
        self.assertEqual((p["t"], p["k"], p["b"], p["lic"]), ("Haze", "C# min", 150, "FFP"))
        self.assertEqual(p["files"][0]["i"], 1)
        self.assertEqual(p["files"][4]["v"], "v1.3.3")
        self.assertIn(p["c"], lib["palette"])
        json.dumps(lib)  # envoyable tel quel

    def test_le_logiciel_en_3d(self):
        """La machine 3D lit les projets du disque et change les réglages, sans jamais recevoir de chemin."""
        import mf_app
        import mf_embed
        import mf_promo as PM
        svc = PM.Service()
        go = lambda cmd_, /, **a: svc.call(cmd_, a, lambda *x: None)  # noqa: E731
        p = go("lib")["projects"][0]
        self.assertEqual(p["t"], "Haze")
        f = p["files"][0]
        self.assertEqual(svc.path_of(go("lib.audio", f=f["f"])["token"]).stem, self.name)
        for bad in ({"f": "../config.json"}, {"f": str(self.root)}, {}):
            with self.assertRaises(L.LibError):
                go("lib.audio", **bad)
        go("lib.cmd", cmd="fav", p=p["p"], on=True)
        go("lib.cmd", cmd="fav", p=p["p"], on=True)  # deux fois : reste favori
        self.assertEqual(go("lib")["projects"][0]["fav"], 1)
        go("lib.cmd", cmd="style", p=p["p"], c=L.PALETTE[2], i=L.ICONS[2])
        self.assertEqual(go("lib")["projects"][0]["c"], L.PALETTE[2])
        with self.assertRaises(L.LibError):
            go("lib.cmd", cmd="style", p=p["p"], c="#000000", i="x")
        with mock.patch.object(L, "open_item", lambda it, cfg: f"ouvre {it.title}"):
            self.assertEqual(go("lib.open", p=p["p"])["msg"], "ouvre Haze")
        go("lib.cmd", cmd="ren", p=p["p"], t="Brouillard")
        self.assertEqual(go("lib")["projects"][0]["t"], "Brouillard")
        # réglages et appareils
        seen = []
        svc.on_app_set = lambda k, v: seen.append((k, v))
        self.assertIs(go("app.set", k="fl.open", v=False)["fl"]["open"], False)
        self.assertIs(go("app.set", k="remote", v=False)["set"]["remote"], False)
        self.assertIs(go("app.set", k="mode3d", v=True)["set"]["mode3d"], True)
        self.assertEqual(seen, [("fl.open", False), ("remote", False), ("mode3d", True)])
        with self.assertRaises(L.LibError):
            go("app.set", k="dossier", v=True)
        self.assertNotEqual(mpc.load_config().get("dossier"), True)
        cfg = mpc.load_config()
        cfg["devices"] = [{"id": x, "code": "melofinds-" + x * 32, "cle": x * 64, "name": n} for x, n in (("a", "iPhone"), ("b", "Tablette"))]
        mpc.save_config(cfg)
        self.assertEqual(go("app.do", do="dev.rename", id="a", name="Mon tel")["state"]["devices"][0]["name"], "Mon tel")
        self.assertEqual([d["id"] for d in go("app.do", do="dev.remove", id="a")["state"]["devices"]], ["b"])
        self.assertNotIn("b" * 32, json.dumps(mf_app.state()))  # le code secret ne part jamais dans la page
        svc.on_app = {"log": lambda: "ouvert"}
        self.assertEqual(go("app.do", do="log")["msg"], "ouvert")
        with self.assertRaises(L.LibError):
            go("app.do", do="os.system")
        # tout ce que fait la page 2D « Mes projets FL »
        two = self.root / "Autre [D min, 140 BPM]"
        two.mkdir()
        (two / f"{two.name}.wav").write_bytes(fake_wav(1))
        ids = [x["p"] for x in go("lib")["projects"]]
        go("lib.cmd", cmd="order", ids=ids[::-1])
        self.assertEqual([x["p"] for x in go("lib")["projects"]], ids[::-1])
        for bad in (None, "x", [], [1], ["a", "a"], ["x" * 300]):
            with self.assertRaises(L.LibError):
                go("lib.cmd", cmd="order", ids=bad)
        lib = {x["t"]: x for x in go("lib")["projects"]}
        p, f = lib["Brouillard"]["p"], lib["Brouillard"]["files"][0]["f"]
        opened = []
        with mock.patch.object(mf_app, "_open", lambda path, show=False: opened.append((Path(path).name, show))):
            go("lib.cmd", cmd="dir", p=p)
            go("lib.cmd", cmd="sound", f=f)
            for bad in ({"cmd": "dir", "p": str(self.root)}, {"cmd": "sound", "f": "../config.json"}):
                with self.assertRaises(L.LibError):
                    go("lib.cmd", **bad)
            with mock.patch.object(mf_embed, "OPEN_URL", lambda u: opened.append((u, None))):
                go("lib.kb", do="web", p=p)
        new = "Brouillard [C# min, 150 BPM] [FFP]"
        self.assertEqual(opened, [(new, False), (f"{new}.wav", False), ("https://tunebat.com/Analyzer", None), (f"{new}.wav", True)])
        plan = go("lib.cmd", cmd="plan", p=p, t="Brume")
        self.assertEqual((plan["new"], plan["folder"]), ("Brume [C# min, 150 BPM] [FFP]", True))
        self.assertTrue((self.root / new).is_dir())  # l'aperçu ne renomme rien
        with self.assertRaises(L.LibError):
            go("lib.cmd", cmd="plan", p=p, t="")
        self.assertEqual(go("lib.kb", do="get", p=p), {"key": "C# min", "bpm": 150, "found": False, "wav": f"{new}.wav"})
        self.assertEqual(go("lib.kb", do="name", p=p, key="F# maj", bpm=76)["name"], "Brouillard [F# maj, 76 BPM] [FFP]")
        import mf_tunebat
        with mock.patch.object(mf_tunebat, "analyze", lambda wav, **k: {"key": "A min", "bpm": 141}):
            self.assertEqual(go("lib.kb", do="auto", p=p), {"key": "A min", "bpm": 141})
        with self.assertRaises(L.LibError):
            go("lib.kb", do="set", p=p, key="<x>", bpm=9999)
        self.assertIn("Clé / BPM", go("lib.kb", do="set", p=p, key="A min", bpm=141, found=False, fl=False)["msg"])
        self.assertTrue((self.root / "Brouillard [A min, 141 BPM] [FFP]").is_dir())
        # File d'attente : ce qui arrive, et une erreur expliquée
        self.assertIsNone(go("app.get")["dl"])
        mpc.P.progress.write_text(json.dumps({"t": "Lune", "stage": "download", "pct": 41.6, "queue": 1, "pending": ["Sable", 3], "at": time.time()}), encoding="utf-8")
        d = go("app.get")["dl"]
        self.assertEqual((d["t"], d["pct"], d["queue"], d["wait"]), ("Lune", 42, 1, ["Sable"]))
        mpc.P.progress.unlink()
        st = mpc.load_state()
        st["history"].insert(0, {"ok": False, "t": "Rouge", "detail": "ERROR: Private video", "at": 1})
        mpc.save_state(st)
        self.assertIn("privée", go("app.get")["hist"][0]["help"])
        # un identifiant inconnu ne donne jamais de chemin
        self.assertEqual(L.find_audio("deadbeef0000"), (None, None))

    def test_commandes(self):
        r = W.Remote(mpc.load_state())
        cfg = mpc.load_config()
        pid = self.project().id
        r.command(self.CODE, {"cmd": "fav", "p": pid, "on": True}, cfg)
        self.assertTrue(self.project().fav)
        r.command(self.CODE, {"cmd": "style", "p": pid, "c": "#bad", "i": "x"}, mpc.load_config())
        self.assertFalse(self.sent[-1]["ok"])
        r.command(self.CODE, {"cmd": "style", "p": pid, "c": L.PALETTE[3], "i": L.ICONS[5]}, mpc.load_config())
        self.assertEqual((self.project().extra["color"], self.project().extra["icon"]), (L.PALETTE[3], L.ICONS[5]))
        r.command(self.CODE, {"cmd": "ren", "p": pid, "t": "Brume / ../.."}, mpc.load_config())
        self.assertTrue(self.sent[-1]["ok"], self.sent[-1])
        new = self.sent[-1]["new"]
        self.assertTrue((self.root / new / f"{new}.wav").exists())
        self.assertTrue((self.root / new / "Haze 1.3.3.wav").exists())  # les versions restent
        it = next(i for i in L.scan_projects() if i.name == new)
        self.assertTrue(it.fav)
        self.assertEqual(it.extra["color"], L.PALETTE[3])
        r.command(self.CODE, {"cmd": "ren", "p": "p:inconnu"}, mpc.load_config())
        self.assertFalse(self.sent[-1]["ok"])
        # BPM / clé arrivés après coup : jamais par-dessus ceux du beatmaker…
        r.command(self.CODE, {"cmd": "tags", "p": it.id, "key": "D min", "bpm": 151}, mpc.load_config())
        self.assertEqual(self.sent[-1]["new"], new)
        # …sauf correction à la main ; valeurs bizarres refusées
        r.command(self.CODE, {"cmd": "tags", "p": it.id, "key": "<x>", "bpm": "151"}, mpc.load_config())
        self.assertFalse(self.sent[-1]["ok"])
        r.command(self.CODE, {"cmd": "tags", "p": it.id, "key": "D min", "user": True}, mpc.load_config())
        self.assertTrue(self.sent[-1]["ok"], self.sent[-1])
        self.assertIn("[D min, 150 BPM]", self.sent[-1]["new"])
        self.assertTrue((self.root / self.sent[-1]["new"] / f"{self.sent[-1]['new']}.wav").exists())
        # la liste part à l'appareil qui l'a demandée
        r.tick(mpc.load_config()["devices"], mpc.load_config())
        self.assertEqual(self.files[-1][0], "projets.json")
        self.assertEqual(self.files[-1][1]["lib"], 1)

    def test_copie_d_ecoute_decoupee_et_limitee(self):
        r = W.Remote(mpc.load_state())
        f = L.audio_files(self.project())[4]
        r.command(self.CODE, {"cmd": "play", "f": f["id"]}, mpc.load_config())
        parts = [m for _, m, _ in self.files]
        self.assertEqual([(m["i"], m["of"]) for m in parts], [(0, 3), (1, 3), (2, 3)])  # 4 Mo → 3 pièces de 1,9 Mo max
        self.assertTrue(all(n <= mpc.ATTACH_MAX for _, _, n in self.files))
        self.assertEqual((parts[0]["aud"], parts[0]["v"], parts[0]["len"]), (f["id"], "v1.3.3", 4_000_000))
        for _ in range(5):  # 17 Mo max par 3 h (ntfy.sh : 20 Mo)
            r.command(self.CODE, {"cmd": "play", "f": f["id"]}, mpc.load_config())
        self.assertIn("limite", self.sent[-1]["err"])
        r.command(self.CODE, {"cmd": "play", "f": "../../etc"}, mpc.load_config())
        self.assertIn("introuvable", self.sent[-1]["err"])

    def test_desactive_sur_le_pc(self):
        mpc.save_config({**mpc.load_config(), "remote": False})
        r = W.Remote(mpc.load_state())
        r.command(self.CODE, {"cmd": "fav", "p": self.project().id, "on": True}, mpc.load_config())
        self.assertFalse(self.sent[-1]["ok"])
        self.assertFalse(self.project().fav)


class EnvoiAutomatiqueALApp(EcouteEtGestionDepuisLApp):
    """Le PC tient l'app à jour tout seul : liste au démarrage, à chaque changement, à
    l'arrêt ; les nouveaux sons (versions exportées) partent en copie d'écoute."""

    def devices(self):
        return mpc.load_config()["devices"]

    def test_liste_au_demarrage_puis_seulement_si_ca_change(self):
        r = W.Remote(mpc.load_state())
        r.want.add(self.CODE)  # annoncé en ligne → liste tout de suite
        r.tick(self.devices(), mpc.load_config())
        libs = lambda: [m for fn, m, _ in self.files if fn == "projets.json"]
        self.assertEqual(len(libs()), 1)
        r.checked = 0
        r.tick(self.devices(), mpc.load_config())
        self.assertEqual(len(libs()), 1)  # rien n'a changé
        # sauvegarde auto de FL (dates seulement) : pas de renvoi
        os.utime(self.root / self.name / f"{self.name}.wav", (time.time() + 50, time.time() + 50))
        r.checked, r.sent_at[self.CODE] = 0, 0
        r.tick(self.devices(), mpc.load_config())
        self.assertEqual(len(libs()), 1)
        # nouveau projet : renvoyée (au plus toutes les 3 min)
        (self.root / "Nuit").mkdir()
        (self.root / "Nuit" / "Nuit.wav").write_bytes(fake_wav(1))
        r.checked, r.sent_at[self.CODE] = 0, time.time() - 60
        r.tick(self.devices(), mpc.load_config())
        self.assertEqual(len(libs()), 1)  # envoyée il y a moins de 3 min
        r.checked, r.sent_at[self.CODE] = 0, 0
        r.tick(self.devices(), mpc.load_config())
        self.assertEqual(len(libs()), 1)  # appareil pas utilisé depuis 30 min : il la demandera (limite ntfy.sh)
        r.active[self.CODE] = time.time()  # l'app est ouverte (commande récente)
        r.checked = 0
        r.tick(self.devices(), mpc.load_config())
        self.assertEqual(len(libs()), 2)
        # arrêt : dernière liste si elle a changé
        (self.root / "Brume").mkdir()
        (self.root / "Brume" / "Brume 0.1.mp3").write_bytes(b"x")  # projet sans .wav ni .flp : compté quand même
        r.tick(self.devices(), mpc.load_config(), final=True)
        self.assertEqual(len(libs()), 3)
        self.assertIn("Brume", [p["t"] for p in L.library_index()["projects"]])

    def test_nouvelle_version_envoyee_toute_seule(self):
        r = W.Remote(mpc.load_state())
        r.tick(self.devices(), mpc.load_config())  # 1er passage : l'existant est noté, rien n'est envoyé
        self.assertFalse([m for _, m, _ in self.files if "aud" in m])
        new = self.root / self.name / "Haze 1.4.wav"
        new.write_bytes(fake_wav(1))
        old = time.time() - 60
        os.utime(new, (old, old))
        r.checked = 0
        r.tick(self.devices(), mpc.load_config())
        sent = [m for _, m, _ in self.files if "aud" in m]
        self.assertEqual({(m["n"], m["v"]) for m in sent}, {("Haze 1.4", "v1.4")})
        r.checked = 0
        n = len(self.files)
        r.tick(self.devices(), mpc.load_config())
        self.assertEqual(len([1 for _, m, _ in self.files[n:] if "aud" in m]), 0)  # pas deux fois

    def test_nouvelle_version_pas_oubliee_si_limite(self):
        """ntfy.sh limite les envois (téléphone et PC sur le même Wi-Fi) : la nouvelle version
        n'est pas perdue, elle part dès que c'est de nouveau possible, même après un redémarrage."""
        r = W.Remote(mpc.load_state())
        r.tick(self.devices(), mpc.load_config())
        new = self.root / self.name / "Haze 1.4.wav"
        new.write_bytes(fake_wav(1))
        old = time.time() - 60
        os.utime(new, (old, old))
        r.checked = 0
        with mock.patch.dict(mpc._quota, left=3, at=time.time()):
            r.tick(self.devices(), mpc.load_config())
        self.assertFalse([m for _, m, _ in self.files if "aud" in m])  # plus assez d'envois : rien
        self.assertTrue(r.st["sync_q"][self.CODE])  # mais gardée pour plus tard
        r2 = W.Remote(r.st)  # le PC redémarre
        r2.tick(self.devices(), mpc.load_config())
        sent = [m for _, m, _ in self.files if "aud" in m]
        self.assertEqual({(m["n"], m["v"]) for m in sent}, {("Haze 1.4", "v1.4")})
        self.assertFalse(r2.st.get("sync_q", {}).get(self.CODE))

    def test_versions_fl(self):
        self.assertEqual(L.version_of("Haze_2"), (2,))
        self.assertEqual(L.version_of("Haze_2 [C# min, 150 BPM]"), (2,))


class SynchroDuTelephone(unittest.TestCase):
    """Le téléphone garde la dernière version de chaque projet : il dit ce qui lui manque,
    le PC l'envoie petit à petit sans dépasser les limites de ntfy.sh."""
    CODE = EcouteEtGestionDepuisLApp.CODE
    tearDown = EcouteEtGestionDepuisLApp.tearDown

    def setUp(self):
        EcouteEtGestionDepuisLApp.setUp(self)
        for x in self.patches:  # copies d'écoute de 1,5 Mo (une seule pièce jointe)
            x.stop()
        self.patches = [mock.patch.object(mpc, "reply", lambda code, m: self.sent.append(m) or True),
                        mock.patch.object(mpc, "publish_attachment", lambda code, data, fn, meta, timeout=60: self.files.append((fn, meta, len(data))) or True),
                        mock.patch.object(mpc, "make_preview", lambda src, out: (Path(out).write_bytes(b"a" * 1_500_000), Path(out))[1])]
        for x in self.patches:
            x.start()
        for n in ("Nuit", "Brume", "Ciel"):
            (self.root / n).mkdir()
            (self.root / n / f"{n}.wav").write_bytes(fake_wav(1))

    def targets(self):
        fmap = {}
        L.library_index(files_out=fmap)
        return fmap, W.phone_targets(fmap)

    def test_cible_derniere_version_sinon_instru(self):
        fmap, t = self.targets()
        names = sorted(fmap[f][1]["name"] for f in t)
        self.assertEqual(names, ["Brume", "Ciel", "Haze 1.3.3", "Nuit"])

    def test_envoi_petit_a_petit(self):
        r = W.Remote(mpc.load_state())
        devs = mpc.load_config()["devices"]
        _, t = self.targets()
        r.command(self.CODE, {"cmd": "sync", "f": sorted(t) + ["zz", 5]}, mpc.load_config())
        r.tick(devs, mpc.load_config())
        auds = [m for _, m, _ in self.files if "aud" in m]
        self.assertEqual(len(auds), W.Remote.SYNC_PER_TICK)  # 3 par tour
        self.assertEqual(self.sent[-1]["sync"]["left"], 1)
        r.checked = 0
        r.tick(devs, mpc.load_config())
        self.assertEqual(len([m for _, m, _ in self.files if "aud" in m]), 4)
        self.assertEqual(self.sent[-1], {"sync": {"left": 0, "wait": 0}})
        # redemandés tout de suite (le téléphone ne les a pas encore récupérés) : pas renvoyés
        r.command(self.CODE, {"cmd": "sync", "f": sorted(t)}, mpc.load_config())
        r.checked = 0
        r.tick(devs, mpc.load_config())
        self.assertEqual(len([m for _, m, _ in self.files if "aud" in m]), 4)

    def test_vider_et_retelecharger(self):
        r = W.Remote(mpc.load_state())
        devs = mpc.load_config()["devices"]
        _, t = self.targets()
        r.command(self.CODE, {"cmd": "sync", "f": sorted(t)}, mpc.load_config())
        for _ in range(2):
            r.checked = 0
            r.tick(devs, mpc.load_config())
        auds = lambda: len([m for _, m, _ in self.files if "aud" in m])
        self.assertEqual(auds(), 4)
        # le téléphone a tout effacé : sans « reset », le PC croirait qu'il les a encore
        r.command(self.CODE, {"cmd": "sync", "f": sorted(t), "reset": 1}, mpc.load_config())
        for _ in range(2):
            r.checked = 0
            r.tick(devs, mpc.load_config())
        self.assertEqual(auds(), 8)

    def test_limite_ntfy_attente_annoncee(self):
        r = W.Remote(mpc.load_state())
        r.audio = [(time.time() - 3600, 16_000_000)]  # 16 Mo déjà envoyés il y a 1 h
        devs = mpc.load_config()["devices"]
        _, t = self.targets()
        r.command(self.CODE, {"cmd": "sync", "f": sorted(t)}, mpc.load_config())
        r.tick(devs, mpc.load_config())
        self.assertFalse([m for _, m, _ in self.files if "aud" in m])
        st = self.sent[-1]["sync"]
        self.assertEqual(st["left"], 4)
        self.assertTrue(7000 < st["wait"] <= 7300)  # ~2 h : quand les 16 Mo expirent

    def test_debit_adapte(self):
        self.assertEqual(mpc.preview_kbps(180), 73)
        self.assertEqual(mpc.preview_kbps(120), 96)
        self.assertEqual(mpc.preview_kbps(330), 64)
        self.assertEqual(mpc.preview_kbps(None), 80)


class OrdreLienEtDuree(unittest.TestCase):
    """Mes projets FL : ordre au glisser-déposer, lien de la vidéo YouTube, durée."""

    def setUp(self):
        self.d = Path(tempfile.mkdtemp(prefix="mf-ordre-"))
        mpc.P.set(self.d / "prog")
        self.root = self.d / "Projets FL"
        self.root.mkdir()
        mpc.save_config({"dossier": str(self.root), "devices": [], "flmake": {"on": False, "dossier": str(self.root)}})
        for n, age in (("Aube", 300), ("Brume", 200), ("Ciel", 100)):
            p = self.root / n
            p.mkdir()
            (p / f"{n}.wav").write_bytes(fake_wav(3))
            os.utime(p / f"{n}.wav", (time.time() - age, time.time() - age))

    def titles(self):
        return [i.title for i in L.scan_projects()]

    def test_ordre(self):
        self.assertEqual(self.titles(), ["Ciel", "Brume", "Aube"])  # sans ordre : les plus récents d'abord
        L.move_project("p:ciel", "p:aube")  # vers le bas : après la cible
        self.assertEqual(self.titles(), ["Brume", "Aube", "Ciel"])
        L.move_project("p:ciel", "p:brume")  # vers le haut : avant la cible
        self.assertEqual(self.titles(), ["Ciel", "Brume", "Aube"])
        L.move_project("p:aube", "p:ciel")
        self.assertEqual(self.titles(), ["Aube", "Ciel", "Brume"])
        (self.root / "Dune").mkdir()
        (self.root / "Dune" / "Dune.wav").write_bytes(fake_wav(1))
        self.assertEqual(self.titles(), ["Dune", "Aube", "Ciel", "Brume"])  # nouveau projet : en haut
        L.rename(next(i for i in L.scan_projects() if i.title == "Ciel"), "Cendre")
        self.assertEqual(self.titles(), ["Dune", "Aube", "Cendre", "Brume"])  # garde sa place
        self.assertEqual([p["t"] for p in L.library_index()["projects"]], ["Dune", "Aube", "Cendre", "Brume"])  # même ordre dans l'app web

    def test_lien_youtube_et_duree(self):
        mpc.save_state({**mpc.load_state(), "files": {"jNQXAC9IVRw": str((self.root / "Brume" / "Brume.wav").resolve())}})
        it = next(i for i in L.scan_projects() if i.title == "Brume")
        self.assertEqual((it.extra.get("yt"), it.extra.get("dur")), ("jNQXAC9IVRw", 3))
        self.assertNotIn("yt", next(i for i in L.scan_projects() if i.title == "Aube").extra)
        L.rename(it, "Brouillard")
        it = next(i for i in L.scan_projects() if i.title == "Brouillard")
        self.assertEqual(it.extra.get("yt"), "jNQXAC9IVRw")  # le lien suit le renommage
        p = next(x for x in L.library_index()["projects"] if x["t"] == "Brouillard")
        self.assertEqual((p["y"], p["du"]), ("jNQXAC9IVRw", 3))

    def test_plus_d_icones(self):
        self.assertGreaterEqual(len(L.ICONS), 50)
        self.assertEqual(len(set(L.ICONS)), len(L.ICONS))


class SonsDeFL(unittest.TestCase):
    """Comme sur la capture : enregistrements automatiques de FL et samples mis à part,
    pas pris pour l'instru ni pour une version."""

    def setUp(self):
        self.d = Path(tempfile.mkdtemp(prefix="mf-fl-"))
        mpc.P.set(self.d / "prog")
        self.root = self.d / "Projets FL"
        self.root.mkdir()
        mpc.save_config({"dossier": str(self.root), "devices": [], "flmake": {"on": False, "dossier": str(self.root)}})
        p = self.root / "Project Supernova"
        p.mkdir()
        (p / "Project Supernova.flp").write_bytes(fake_flp())
        for n in ("NSupernova 0.1", "NSupernova 0.2", "Basic 808 Clap", "Project Supernova_2026-09-20 14-12-20_ON YOUR SIDE",
                  "Project Supernova_2026-09-20 14-06-35_ON YOUR SIDE", "Supernova mix final"):
            (p / f"{n}.wav").write_bytes(fake_wav(1 if n == "Basic 808 Clap" else 4, rate=8000))
        (p / "Recorded").mkdir()
        (p / "Recorded" / "Vocal take.wav").write_bytes(fake_wav(1))

    def files(self):
        it = next(i for i in L.scan_projects() if i.title == "Project Supernova")
        return it, L.audio_files(it)

    def test_tri(self):
        it, files = self.files()
        self.assertIsNone(it.extra.get("instru"))  # pas de prod reçue : pas d'instru (le clap n'en est pas une)
        kinds = {f["name"]: f["kind"] for f in files}
        self.assertEqual(kinds["NSupernova 0.2"], "version")
        self.assertEqual(kinds["Supernova mix final"], "export")
        self.assertEqual(kinds["Project Supernova_2026-09-20 14-12-20_ON YOUR SIDE"], "fl")
        self.assertEqual(kinds["Vocal take"], "fl")  # dossier Recorded de FL
        self.assertEqual(kinds["Basic 808 Clap"], "fl")  # un sample de 1 s
        self.assertEqual([f["name"] for f in files if f.get("main")], ["NSupernova 0.2"])
        self.assertEqual([f["name"] for f in files][:3], ["NSupernova 0.1", "NSupernova 0.2", "Supernova mix final"])

    def test_sans_version_l_export_le_plus_recent(self):
        for n in ("NSupernova 0.1", "NSupernova 0.2"):
            (self.root / "Project Supernova" / f"{n}.wav").unlink()
        _, files = self.files()
        self.assertEqual([f["name"] for f in files if f.get("main")], ["Supernova mix final"])

    def test_prod_recue_reste_l_instru(self):
        p = self.root / "Haze [C# min, 150 BPM]"
        p.mkdir()
        (p / "Haze [C# min, 150 BPM].wav").write_bytes(fake_wav(1))
        (p / "Kick 01.wav").write_bytes(fake_wav(1))
        it = next(i for i in L.scan_projects() if i.title == "Haze")
        files = L.audio_files(it)
        self.assertEqual(it.extra.get("instru"), "Haze")
        self.assertEqual([f["name"] for f in files if f.get("main")], ["Haze [C# min, 150 BPM]"])


class LienYouTubeGarde(unittest.TestCase):
    """Le lien de la vidéo est gardé à la réception : dans le .wav et dans les réglages."""

    def setUp(self):
        self.d = Path(tempfile.mkdtemp(prefix="mf-lien-"))
        mpc.P.set(self.d / "prog")
        self.root = self.d / "Projets FL"
        self.root.mkdir()
        mpc.save_config({"dossier": str(self.root), "devices": [], "flmake": {"on": False, "dossier": str(self.root)}})

    def project(self, name):
        p = self.root / name
        p.mkdir()
        (p / f"{name}.wav").write_bytes(fake_wav(4, rate=8000))
        return p / f"{name}.wav"

    @unittest.skipUnless(mpc.tool_path("ffmpeg.exe"), "ffmpeg absent")
    def test_lien_dans_le_wav_suit_un_renommage_a_la_main(self):
        wav = self.project("Haze [C# min]")
        tagged = mpc.tag_wav_link(mpc.tool_path("ffmpeg.exe"), wav, self.d / "t.wav", "jNQXAC9IVRw", "Haze")
        self.assertTrue(tagged and mpc.is_wav(tagged))
        self.assertEqual(mpc.wav_link(tagged), "jNQXAC9IVRw")
        os.replace(tagged, wav)
        # renommé dans l'Explorateur Windows (pas dans le panneau) : le lien suit quand même
        os.replace(wav, wav.with_name("Brume.wav"))
        os.replace(wav.parent, self.root / "Brume")
        it = next(i for i in L.scan_projects() if i.title == "Brume")
        self.assertEqual(it.extra.get("yt"), "jNQXAC9IVRw")

    def test_lecture_wav_sans_lien(self):
        wav = self.project("Nuit")
        self.assertIsNone(mpc.wav_link(wav))
        self.assertIsNone(mpc.wav_link(self.d / "absent.wav"))
        (self.d / "faux.wav").write_bytes(b"RIFF\x00\x00\x00\x00WAVELIST\xff\xff\xff\x7f")
        self.assertIsNone(mpc.wav_link(self.d / "faux.wav"))

    def test_lien_garde_a_la_reception_et_au_renommage(self):
        self.project("Haze [C# min]")
        L.remember_link("p:haze [c# min]", "jNQXAC9IVRw")
        it = next(i for i in L.scan_projects() if i.title == "Haze")
        self.assertEqual(it.extra.get("yt"), "jNQXAC9IVRw")
        L.rename(it, "Brume")
        it = next(i for i in L.scan_projects() if i.title == "Brume")
        self.assertEqual(it.extra.get("yt"), "jNQXAC9IVRw")

    def test_liens_envoyes_par_le_telephone(self):
        self.project("Haze [C# min]")
        self.project("Nuit [F min]")
        it = next(i for i in L.scan_projects() if i.title == "Nuit")
        L.rename(it, "Lune")  # renommé dans le panneau avant que le téléphone envoie les liens
        n = L.remember_links({"jNQXAC9IVRw": "Haze [C# min].wav", "AAAAAAAAAA1": "Nuit [F min].wav",
                              "BBBBBBBBBB1": "inconnu.wav", "pas-un-id": "x.wav", "CCCCCCCCCC1": "pas un wav.mp3"})
        self.assertEqual(n, 2)
        got = {i.title: i.extra.get("yt") for i in L.scan_projects()}
        self.assertEqual(got, {"Haze": "jNQXAC9IVRw", "Lune": "AAAAAAAAAA1"})


class AppWebAJourEtVersions(unittest.TestCase):
    """Un changement fait dans le panneau part tout de suite vers l'app web ; une version
    reste « la suivante » même si le projet a changé de nom (Project Core 0.6 → Vertige 0.7)."""
    CODE = "melofinds-" + "d" * 32

    def setUp(self):
        self.d = Path(tempfile.mkdtemp(prefix="mf-ajour-"))
        mpc.P.set(self.d / "prog")
        self.root = self.d / "Projets FL"
        self.root.mkdir()
        mpc.save_config({"dossier": str(self.root), "devices": [{"id": "d1", "name": "Tel", "code": self.CODE, "cle": "b" * 64}],
                         "flmake": {"on": False, "dossier": str(self.root)}})
        p = self.root / "Project Core"
        p.mkdir()
        (p / "Project Core.flp").write_bytes(fake_flp())
        for n in ("Project Core 0.5", "Project Core 0.6"):
            (p / f"{n}.wav").write_bytes(fake_wav(4, rate=8000))

    def test_changement_dans_le_panneau_reveille_le_programme(self):
        it = next(i for i in L.scan_projects() if i.title == "Project Core")
        L.set_style(it, L.PALETTE[2], L.ICONS[3])
        self.assertTrue(mpc.P.kick.exists())
        mpc.P.kick.unlink()
        L.rename(it, "Vertige")
        self.assertTrue(mpc.P.kick.exists())
        # le programme en ligne se réveille et envoie la liste à tous les appareils, sans attendre
        sent = []
        with mock.patch.object(mpc, "ensure_tools", lambda *a: []), mock.patch.object(mpc, "update_ytdlp", lambda: None), \
                mock.patch.object(mpc, "reply", lambda c, m: True), polling(lambda c, s: []), \
                mock.patch.object(mpc, "publish_attachment", lambda c, data, fn, meta, timeout=60: sent.append(json.loads(data)) or True), \
                mock.patch.object(mpc, "resolve_install_dir", lambda: self.d / "prog"):
            W.worker(once=True)
        self.assertFalse(mpc.P.kick.exists())
        self.assertEqual([p["t"] for p in sent[-1]["projects"]], ["Vertige"])
        self.assertEqual(sent[-1]["projects"][0]["c"], L.PALETTE[2])

    def test_version_suivante_meme_avec_un_autre_nom(self):
        it = next(i for i in L.scan_projects() if i.title == "Project Core")
        L.rename(it, "Vertige")
        (self.root / "Vertige" / "Vertige 0.7.wav").write_bytes(fake_wav(4, rate=8000))
        it = next(i for i in L.scan_projects() if i.title == "Vertige")
        files = L.audio_files(it)
        self.assertEqual([f["label"] for f in files if f["kind"] == "version"], ["v0.5", "v0.6", "v0.7"])
        self.assertEqual([f["name"] for f in files if f.get("main")], ["Vertige 0.7"])
        # même sans renommer les anciennes versions (exportées sous l'ancien nom)
        (self.root / "Vertige" / "Vertige 0.6.wav").rename(self.root / "Vertige" / "Core old 0.6.wav")
        files = L.audio_files(next(i for i in L.scan_projects() if i.title == "Vertige"))
        self.assertEqual([f["name"] for f in files if f.get("main")], ["Vertige 0.7"])

    def test_envois_gardes_apres_un_redemarrage(self):
        st = mpc.load_state()
        r = W.Remote(st)
        r._note(15_000_000)
        r2 = W.Remote(st)  # programme redémarré (mise à jour) : il se souvient des 15 Mo envoyés
        self.assertFalse(r2._budget(1_000_000 + W.Remote.LIB_RESERVE))
        self.assertTrue(r2._budget(1_000_000))  # la liste et les sons demandés passent encore


class LicenceEtAnnulation(unittest.TestCase):
    """Le PC relit la licence avec la description complète, et saute les prods annulées dans l'app."""
    CODE = Reconnexion.CODE
    LUCKI = ("IMPORTANT: This beat is free for profit use on SOUNDCLOUD and YT ONLY. \n\n"
             "You MUST GIVE ME CREDIT either in the title or the credit section.\n \n"
             "⚠️A License Must Be Purchased To Use For Profit (Streaaming Services, SPOTIFY,APPLE MUSIC, DEEZER etc.)\n\nBPM 148 F# MIN")
    setUp = Reconnexion.setUp
    tearDown = Reconnexion.tearDown

    def test_free_for_profit_du_titre_corrige(self):
        t = '/FREE FOR PROFIT/ lucki type beat "city lights"'
        self.assertEqual(mpc.check_licence(t, self.LUCKI, "ffp")[0], "fnp")
        self.assertEqual(mpc.check_licence(t, self.LUCKI.split("\n\n")[-2], "ffp")[0], "fnp")  # la ligne « license must be purchased » seule
        self.assertEqual(mpc.check_licence(t, self.LUCKI, "unknown")[0], "fnp")
        self.assertEqual(mpc.build_name(t, "F# min", 148, "fnp"), "lucki type beat 'city lights' [F# min, 148 BPM] [F]")
        for d in ("This beat is free for profit ONLY on youtube and soundcloud.",
                  "Free for profit for Youtube or Soundcloud placement.",
                  "Free for profit and you can use the beat in youtube monetization only !",
                  "\"FREE FOR PROFIT\" only applies to YouTube and soundcloud.",
                  "This beat is NOT free for all plats. You can only use for profit on Soundcloud and YouTube.",
                  "Purchase a lease to distribute your music on platforms like Spotify and Apple Music.",
                  "Ce beat est GRATUIT pour un usage NON LUCRATIF",
                  "[BUY 2 GET 5 FREE]] Purchase: https://bsta.rs/1cvebj\nLease: $20\nKey: Abm\nBPM: 153\n[[FREE FOR USE ON SOUNDCLOUD AND YOUTUBE | TAG MY PROD {ORIN INC} IF YOU UPLOAD]]"):
            self.assertEqual(mpc.check_licence("[FREE FOR PROFIT] Type Beat", d, "ffp")[0], "fnp", d)

    def test_vraies_prods_2026(self):
        """38 vraies prods (test/fixtures/real-licenses-2026.json) : le PC garde le bon verdict."""
        cases = json.loads((Path(__file__).resolve().parent.parent / "test" / "fixtures" / "real-licenses-2026.json").read_text(encoding="utf-8"))
        for c in cases:
            self.assertEqual(mpc.check_licence(c["title"], c["desc"], c["cat"])[0], c["cat"], c["title"])

    def test_vrais_free_for_profit_gardes(self):
        for d in ("This beat is free for profit on all platforms! You must credit me in the title (prod. BEAN!)",
                  "FREE FOR PROFIT. Purchase a lease for the untagged WAV: bsta.rs/x",
                  "Free for profit on all platforms (Spotify, Apple Music, YouTube). Buy the exclusive rights here.",
                  "[FREE FOR PROFIT] - this means you can use it for profit or nonprofit purposes such as spotify, soundcloud, youtube, etc.",
                  "This beat is free to use on all platforms as long as you credit me but if you want to be 100% sure "
                  "that your song won't get taken down, or if your distributor requires a license for the beat then i recommend buying lease",
                  "Free for commercial and non-commercial use"):
            self.assertEqual(mpc.check_licence("[FREE FOR PROFIT] Type Beat", d, "ffp")[0], "ffp", d)
        # l'app n'avait pas pu lire la description : le PC la lit et confirme
        self.assertEqual(mpc.check_licence("[FREE FOR PROFIT] Type Beat", "FREE FOR PROFIT, just credit (prod. x)", "unknown")[0], "ffp")
        self.assertEqual(mpc.check_licence("Type Beat", "free for profit up to 5k streams", "unknown")[0], "unknown")
        self.assertEqual(mpc.check_licence("Type Beat", "", "ffp")[0], "ffp")  # rien à relire

    def test_corpus_de_vraies_descriptions(self):
        cases = json.loads((Path(__file__).parent.parent / "test" / "fixtures" / "real-licenses.json").read_text(encoding="utf-8"))
        for c in cases:
            got = mpc.check_licence(c["title"], c["desc"], "ffp")[0]
            if c["cat"] in ("ffp", "upto"):
                self.assertEqual(got, "ffp", c["title"])  # jamais déclassée à tort
        bad = [c["title"] for c in cases if c["cat"] in ("fnp", "paid") and mpc.check_licence(c["title"], c["desc"], "ffp")[0] != "fnp"]
        # seules restent les prods « [FREE] » sans restriction écrite (l'app les range déjà en Free)
        self.assertLessEqual(len(bad), 2, bad)

    def test_prod_annulee_sautee(self):
        e = lambda i, t, m: {"id": i, "time": t, "event": "message", "message": json.dumps(m)}
        now = int(time.time())
        events = [e("e1", now - 30, {"mf": 2, "n": "1" * 16, "v": "jNQXAC9IVRw", "t": "Prod A"}),
                  e("e2", now - 20, {"mf": 2, "n": "2" * 16, "v": "dQw4w9WgXcQ", "t": "Prod B"}),
                  e("e3", now - 10, {"mf": 2, "n": "3" * 16, "cancel": "jNQXAC9IVRw"})]
        got = []
        with polling(lambda c, s: events if s != "e3" else []), \
                mock.patch.object(mpc, "verify", lambda raw, key: json.loads(raw)), \
                mock.patch.object(mpc, "download", lambda vid, root, msg, out, prog, *a: (got.append(vid), (False, "test"))[1]):
            W.worker(once=True)
        self.assertEqual(got, ["dQw4w9WgXcQ"])  # A annulée, B téléchargée
        self.assertIn({"v": "jNQXAC9IVRw", "cancel": True}, self.replies)
        # renvoyée après l'annulation : elle repart
        events[:] = [e("e4", now + 5, {"mf": 2, "n": "4" * 16, "v": "jNQXAC9IVRw", "t": "Prod A"})]
        with polling(lambda c, s: events if s != "e4" else []), \
                mock.patch.object(mpc, "verify", lambda raw, key: json.loads(raw)), \
                mock.patch.object(mpc, "download", lambda vid, root, msg, out, prog, *a: (got.append(vid), (False, "test"))[1]):
            W.worker(once=True)
        self.assertEqual(got, ["dQw4w9WgXcQ", "jNQXAC9IVRw"])

    def test_annulation_et_horloges_decalees(self):
        """Annulée puis renvoyée : même si l'horloge du PC (ou de ntfy.sh) n'est pas à l'heure, le nouvel
        envoi part ; et une annulation d'un autre appareil ne bloque jamais cette prod."""
        e = lambda i, t, m: {"id": i, "time": t, "event": "message", "message": json.dumps(m)}
        now = int(time.time())
        ms = lambda t: int(t * 1000)
        # le téléphone annule (son horloge : now-100), puis renvoie (son horloge : now-40) ; ntfy.sh, lui,
        # date le renvoi AVANT l'annulation (horloges décalées)
        events = [e("e1", now - 10, {"mf": 2, "n": "a" * 16, "ts": ms(now - 100), "cancel": "jNQXAC9IVRw"}),
                  e("e2", now - 60, {"mf": 2, "n": "b" * 16, "ts": ms(now - 40), "v": "jNQXAC9IVRw", "t": "Prod A"})]
        got = []
        with polling(lambda c, s: events if s not in ("e1", "e2") else []), \
                mock.patch.object(mpc, "verify", lambda raw, key: json.loads(raw)), \
                mock.patch.object(mpc, "download", lambda vid, root, msg, out, prog, *a: (got.append(vid), (False, "test"))[1]):
            W.worker(once=True)
        self.assertEqual(got, ["jNQXAC9IVRw"])
        self.assertEqual(W.cancelled({"x:jNQXAC9IVRw": 50.0}, "y", "jNQXAC9IVRw", {"time": 10}, {"ts": 10_000}), False)  # autre appareil
        self.assertEqual(W.cancelled({"x:jNQXAC9IVRw": 50.0}, "x", "jNQXAC9IVRw", {"time": 10}, {"ts": 10_000}), True)

    def test_signature_fausse_signalee(self):
        """Clé différente (appareil relié ailleurs) : l'app est prévenue au lieu d'attendre pour toujours."""
        now = int(time.time())
        bad = {"id": "z1", "time": now - 5, "event": "message",
               "message": json.dumps({"p": json.dumps({"mf": 2, "n": "c" * 16, "ts": now * 1000, "v": "jNQXAC9IVRw"}), "s": "0" * 64})}
        with polling(lambda c, s: [bad] if s != "z1" else []):
            W.worker(once=True)
        err = [r for r in self.replies if r.get("v") == "jNQXAC9IVRw"]
        self.assertTrue(err and err[0]["ok"] is False and "relie" in err[0]["err"])

    def test_annulation_pendant_un_telechargement(self):
        e = lambda i, t, m: {"id": i, "time": t, "event": "message", "message": json.dumps(m)}
        now = int(time.time())
        first = [e("e1", now - 30, {"mf": 2, "n": "5" * 16, "v": "jNQXAC9IVRw", "t": "Prod A"}),
                 e("e2", now - 20, {"mf": 2, "n": "6" * 16, "v": "dQw4w9WgXcQ", "t": "Prod B"})]
        later = [e("e3", now - 5, {"mf": 2, "n": "7" * 16, "cancel": "dQw4w9WgXcQ"})]
        got = []
        clock = {"t": time.time()}

        def download(vid, root, msg, out, prog, *a):
            got.append(vid)
            clock["t"] += 60  # le téléchargement de A dure une minute
            return False, "test"
        with polling(lambda c, s: later if s == "e2" else first if s != "e3" else []), \
                mock.patch.object(mpc, "verify", lambda raw, key: json.loads(raw)), \
                mock.patch.object(mpc, "download", download), mock.patch.object(W.time, "time", lambda: clock["t"]):
            W.worker(once=True)
        self.assertEqual(got, ["jNQXAC9IVRw"])  # B annulée pendant le téléchargement de A


class FichierOccupe(unittest.TestCase):
    """Windows : config.json lu par un autre programme pendant qu'on le remplace (« accès refusé »)."""

    def setUp(self):
        self.d = Path(tempfile.mkdtemp(prefix="mf-occupe-"))
        mpc.P.set(self.d)

    def test_ecriture_reessayee(self):
        cfg = mpc.load_config()
        cfg["x"] = 1
        real = Path.replace
        n = {"fails": 0}

        def flaky(self_, target):
            if n["fails"] < 3:
                n["fails"] += 1
                raise PermissionError(5, "Access is denied")
            return real(self_, target)
        with mock.patch.object(Path, "replace", flaky), mock.patch.object(mpc.time, "sleep", lambda s: None):
            mpc.save_config(cfg)
        self.assertEqual(mpc.load_config()["x"], 1)
        self.assertEqual(list(self.d.glob("*.tmp")), [])

    def test_lecture_jamais_vide_par_erreur(self):
        cfg = mpc.load_config()
        cfg["devices"] = [{"id": "d1", "name": "Tel", "code": "melofinds-" + "a" * 32, "cle": "b" * 64}]
        mpc.save_config(cfg)
        real = Path.read_text
        n = {"fails": 0}

        def flaky(self_, *a, **k):
            if self_.name == "config.json" and n["fails"] < 2:
                n["fails"] += 1
                raise PermissionError(13, "Permission denied")
            return real(self_, *a, **k)
        with mock.patch.object(Path, "read_text", flaky), mock.patch.object(mpc.time, "sleep", lambda s: None):
            self.assertEqual(len(mpc.load_config()["devices"]), 1)


class IconesWindows(unittest.TestCase):
    """Nouveau logo : Windows relit ses icônes une fois par version (sinon l'ancien logo reste)."""

    def setUp(self):
        mpc.P.set(Path(tempfile.mkdtemp(prefix="mf-icones-")))

    def test_une_fois_par_version(self):
        calls = []
        with mock.patch.object(mpc, "WINDOWS", True), mock.patch.object(mpc.subprocess, "run", lambda a, **k: calls.append(a)), \
                mock.patch.object(Path, "exists", lambda self_: True if self_.name == "ie4uinit.exe" else Path.is_file(self_)):
            import ctypes
            if not hasattr(ctypes, "windll"):
                ctypes.windll = mock.Mock()
                self.addCleanup(delattr, ctypes, "windll")
            self.assertTrue(mpc.refresh_icons())
            self.assertFalse(mpc.refresh_icons())  # même version : rien
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0][1:], ["-show"])
        self.assertEqual(mpc.load_config()["icons_version"], mpc.VERSION)

    def test_rien_hors_windows(self):
        with mock.patch.object(mpc, "WINDOWS", False):
            self.assertFalse(mpc.refresh_icons())


class LimiteNtfy(unittest.TestCase):
    """ntfy.sh limite les requêtes et les envois par connexion internet : avec plusieurs
    appareils (téléphone, fenêtre Melofinds…), le PC ne doit pas la dépasser."""
    CODE = Reconnexion.CODE
    setUp = Reconnexion.setUp
    tearDown = Reconnexion.tearDown

    def test_une_seule_requete_pour_tous_les_appareils(self):
        cfg = mpc.load_config()
        cfg["devices"] += [{"id": f"d{i}", "name": f"App {i}", "code": "melofinds-" + str(i) * 32, "cle": "c" * 64} for i in (2, 3, 4)]
        mpc.save_config(cfg)
        now = int(time.time())
        calls, single = [], []
        msg = {"mf": 2, "n": "9" * 16, "ping": 1}

        def many(codes, since):
            calls.append((list(codes), since))
            return [{"id": "x1", "time": now, "event": "message", "topic": "melofinds-" + "3" * 32, "message": json.dumps(msg)}]
        with mock.patch.object(mpc, "poll_many", many), mock.patch.object(mpc, "poll", lambda c, s: single.append(c) or []), \
                mock.patch.object(mpc, "verify", lambda raw, key: json.loads(raw)):
            W.worker(once=True)
            W.worker(once=True)
        self.assertEqual(len(calls), 2)  # une requête par tour, quel que soit le nombre d'appareils
        self.assertEqual(len(calls[0][0]), 4)
        self.assertEqual(single, [])
        self.assertGreaterEqual(calls[1][1], now)  # le tour suivant repart du dernier envoi
        self.assertEqual(sum(1 for r in self.replies if r.get("pong") == "9" * 16), 1)  # traité une seule fois

    def test_site_dans_le_logiciel_sans_internet(self):
        """ntfy.sh refuse tout (limite) : la prod envoyée depuis le site du logiciel arrive quand même
        au programme en ligne (boîte locale), et sa réponse revient au site (boîte locale)."""
        import urllib.error
        msg = {"mf": 2, "n": "7" * 16, "ping": 1}
        mpc.inbox_put(self.CODE, json.dumps(msg))

        def many(codes, since):
            raise urllib.error.HTTPError("u", 429, "Too Many Requests", {}, None)
        real_reply = mpc.reply.__wrapped__ if hasattr(mpc.reply, "__wrapped__") else None
        self.patches[-1].stop()  # vraie fonction reply (elle écrit la boîte locale), réseau coupé
        try:
            with mock.patch.object(mpc, "poll_many", many), mock.patch.object(mpc, "http_post", lambda *a, **k: (_ for _ in ()).throw(urllib.error.HTTPError("u", 429, "x", {}, None))), \
                    mock.patch.object(mpc, "verify", lambda raw, key: json.loads(raw)), mock.patch.object(W, "_sleep", lambda s: None):
                W.worker(once=True)
        finally:
            self.patches[-1].start()
        out = mpc.outbox_take()
        pongs = [json.loads(o["message"]) for o in out if o["code"] == self.CODE]
        self.assertTrue(any(p.get("pong") == "7" * 16 for p in pongs))
        self.assertEqual(list(mpc.P.inbox.glob("*.json")), [])
        self.assertFalse(mpc.ntfy_room())  # ntfy.sh a dit « trop » : rien d'automatique pendant 10 min

    def test_boite_locale_protegee(self):
        with self.assertRaises(ValueError):
            mpc.inbox_put("pas-un-code", "x")
        with self.assertRaises(ValueError):
            mpc.inbox_put(self.CODE, "x" * 30_000)
        import mf_promo as PM
        with self.assertRaises(PM.PromoError):
            PM.Service().call("send", {"code": "melofinds-" + "f" * 32, "body": "{}"}, lambda *a: None)
        with mock.patch("mf_install.worker_running", lambda: True):
            self.assertEqual(PM.Service().call("send", {"code": self.CODE, "body": "{}"}, lambda *a: None), {"online": True, "starting": False})

    def test_budget_du_jour(self):
        mpc._ntfy.update(day="", n=0, blocked=0.0)
        for _ in range(mpc.NTFY_AUTO_MAX):
            mpc.ntfy_note()
        self.assertFalse(mpc.ntfy_room())  # automatique : stop
        self.assertTrue(mpc.ntfy_room(auto=False))  # l'essentiel passe toujours
        mpc._ntfy.update(day="")
        self.assertFalse(mpc.ntfy_room())  # relu du fichier (redémarrage)

    def test_reste_du_jour_dit_par_ntfy(self):
        """Ce qu'il reste vraiment à la connexion (téléphone compris) : l'automatique passe par
        ordre d'importance, le signe de vie en dernier recours."""
        mpc._ntfy.update(day="", n=0, blocked=0.0)
        acc = json.dumps({"limits": {"messages": 250}, "stats": {"messages": 220, "messages_remaining": 30}}).encode()
        with mock.patch.dict(mpc._quota, left=None, at=0.0, tried=0.0), mock.patch.object(mpc, "http_get", lambda url, timeout=40: acc), \
                mock.patch.dict(os.environ, MELOFINDS_QUOTA=""):
            self.assertEqual(mpc.ntfy_check(), 30)
            self.assertTrue(mpc.ntfy_room(keep=mpc.KEEP_ALIVE))
            self.assertTrue(mpc.ntfy_room(keep=mpc.KEEP_NEW))
            self.assertFalse(mpc.ntfy_room(keep=mpc.KEEP_LIB))
            self.assertFalse(mpc.ntfy_room(keep=mpc.KEEP_FILL))
            for _ in range(6):
                mpc.ntfy_note()
            self.assertFalse(mpc.ntfy_room(keep=mpc.KEEP_NEW))  # compté entre deux vérifications
            self.assertEqual(mpc.ntfy_check(), 24)  # pas redemandé avant 5 min
        with mock.patch.dict(mpc._quota, left=None, at=0.0, tried=0.0), \
                mock.patch.object(mpc, "http_get", lambda url, timeout=40: (_ for _ in ()).throw(OSError("pas de réseau"))), \
                mock.patch.dict(os.environ, MELOFINDS_QUOTA=""):
            self.assertIsNone(mpc.ntfy_check())
            self.assertTrue(mpc.ntfy_room())  # inconnu : compteur du PC

    def test_requete_multi_sujets(self):
        got = {}

        def http_get(url, timeout=40):
            got["url"] = url
            return (json.dumps({"event": "open"}) + "\n" + json.dumps({"event": "message", "time": 5, "topic": "t"}) + "\n").encode()
        with mock.patch.object(mpc, "http_get", http_get):
            ev = mpc.poll_many(["melofinds-" + "1" * 32, "melofinds-" + "2" * 32, "pas-un-code"], 1700000000)
        self.assertEqual(len(ev), 1)
        self.assertIn("/melofinds-" + "1" * 32 + ",melofinds-" + "2" * 32 + "/json?poll=1&since=1700000000", got["url"])
        self.assertNotIn("pas-un-code", got["url"])

    def test_limite_reconnue(self):
        import urllib.error
        self.assertTrue(mpc.limited(urllib.error.HTTPError("u", 429, "Too Many Requests", {}, None)))
        self.assertFalse(mpc.limited(urllib.error.URLError("timeout")))

    def test_signe_de_vie_seulement_aux_appareils_utilises(self):
        st = {"devices": {"a": {"last_seen": int(time.time()) - 3600}, "b": {"last_seen": int(time.time()) - 10 * 86400}}}
        self.assertTrue(W.recently_used(st, "a", 3 * 86400))
        self.assertFalse(W.recently_used(st, "b", 3 * 86400))
        self.assertFalse(W.recently_used(st, "c", 3 * 86400))
        self.assertFalse(W.recently_used(None, "a", 3 * 86400))


class Promo(unittest.TestCase):
    """Onglet Promo : paroles (Whisper) → sous-titres sans trou, vidéo, visuels, pont avec le site."""

    def setUp(self):
        import mf_promo as PM
        self.PM = PM
        self.d = Path(tempfile.mkdtemp(prefix="mf-promo-"))
        mpc.P.set(self.d)
        cfg = mpc.load_config()
        cfg["dossier"] = str(self.d / "Projets")
        cfg.setdefault("flmake", {})["dossier"] = str(self.d / "Projets")
        mpc.save_config(cfg)

    @staticmethod
    def tok(text, t_ms, dtw=None, to=None):
        return {"text": text, "offsets": {"from": t_ms, "to": to if to is not None else t_ms + 200}, "t_dtw": dtw if dtw is not None else -1}

    def test_mots_depuis_whisper(self):
        PM = self.PM
        data = {"transcription": [
            {"text": " Elle veut que j'la capte", "tokens": [self.tok("[_BEG_]", 0), self.tok(" Elle", 100, 12), self.tok(" veut", 400, 41),
                                                         self.tok(" que", 700, 70), self.tok(" j", 900, 92), self.tok("'la", 1000, 99),
                                                         self.tok(" capte", 1100, 112), self.tok("[_TT_60]", 1500)]},
            {"text": " Sous-titres réalisés par la communauté d'Amara.org", "tokens": [self.tok(" Sous", 5000), self.tok("-titres", 5200)]}]}
        w = PM.words_from_json(data)
        self.assertEqual([x["w"] for x in w], ["Elle", "veut", "que", "j'la", "capte"])  # « j » + « 'la » réunis, hallucination retirée
        self.assertAlmostEqual(w[0]["s"], 0.12)  # moment DTW (centièmes de seconde)
        self.assertTrue(all(a["s"] <= b["s"] for a, b in zip(w, w[1:])))
        self.assertTrue(all(x["e"] > x["s"] for x in w))

    def test_mots_retenus_pour_whisper(self):
        """Les mots corrigés à la main sont donnés à Whisper la fois d'après (consigne)."""
        PM = self.PM
        self.assertEqual(PM.lexicon(), [])
        heard = [{"w": "Elle"}, {"w": "veut"}, {"w": "la"}, {"w": "fer"}]
        new = PM.learn_words(heard, [{"t": "Elle veut la frappe"}, {"t": "Bu$hi m'a dit ça, 2024"}])
        self.assertEqual(new, ["frappe", "Bu", "hi", "m'a", "dit", "ça"])
        self.assertIn("frappe", PM.lexicon())
        self.assertNotIn("veut", PM.lexicon())  # bien entendu : pas retenu
        self.assertNotIn("2024", PM.lexicon())
        p = PM.prompt_for("Haze [C# min, 150 BPM]")
        self.assertTrue(p.startswith(PM.PROMPT))
        self.assertIn("Titre : Haze C# min, 150 BPM.", p)
        self.assertIn("frappe", p)
        PM.forget_word("frappe")
        self.assertNotIn("frappe", PM.lexicon())
        for i in range(PM.LEX_MAX + 20):
            PM.learn_words([], [{"t": f"mot{i}x"}])
        self.assertEqual(len(PM.lexicon()), PM.LEX_MAX)  # gardé court : les plus récents
        self.assertIn(f"mot{PM.LEX_MAX + 19}x", PM.lexicon())

    def test_images_png_decoupees(self):
        import io
        import struct
        import zlib

        def png(color):
            raw = b"\x00" + bytes(color)
            def ch(t, d):
                return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
            return (self.PM.PNG_SIG + ch(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0))
                    + ch(b"IDAT", zlib.compress(raw)) + ch(b"IEND", b""))
        a, b = png((255, 0, 0)), png((0, 0, 255))
        self.assertEqual(list(self.PM.png_frames(io.BytesIO(a + b + a[:20]))), [a, b])  # la dernière, coupée, est ignorée
        self.assertEqual(list(self.PM.png_frames(io.BytesIO(b"pas une image"))), [])

    def test_partie_du_visuel_qui_defile(self):
        """Moment, durée et vitesse choisis : le clip commence au bon endroit, dure ce qu'il faut et bouge."""
        PM = self.PM
        ff = mpc.tool_path("ffmpeg.exe")
        if not ff:
            self.skipTest("ffmpeg absent")
        import subprocess
        src = self.d / "visuel.mp4"
        subprocess.run([ff, "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=320x568:rate=30", "-t", "4",
                        "-pix_fmt", "yuv420p", str(src)], check=True, timeout=120)
        clip, length = PM.clip_visual(src, self.d / "part.mp4", 1.0, 2.0, 0.5, 108, 192, fps=15)
        self.assertAlmostEqual(length, 4.0, places=2)  # 2 s de vidéo à vitesse x0,5
        self.assertAlmostEqual(PM.media_duration(clip), 4.0, delta=0.15)
        clip2, length2 = PM.clip_visual(src, self.d / "fin.mp4", 3.5, None, 2.0, 108, 192, fps=15)
        self.assertAlmostEqual(length2, 0.25, places=2)  # jusqu'à la fin (0,5 s) à x2
        frames = []
        p = PM.preview_stream(clip, 1.0, fps=15)
        for png in PM.png_frames(p.stdout):
            frames.append(png)
            if len(frames) >= 8:
                break
        p.kill()
        self.assertEqual(len(frames), 8)
        self.assertGreater(len(set(frames)), 4)  # l'aperçu bouge
        with self.assertRaises(PM.PromoError):
            PM.clip_visual(self.d / "absent.mp4", self.d / "x.mp4")

    def test_deux_moteurs(self):
        PM = self.PM
        self.assertEqual(PM.QUALITY, "precise")
        self.assertEqual(PM.MODELS["precise"]["file"], "ggml-large-v3.bin")
        self.assertEqual(PM.MODELS["precise"]["dtw"], "large.v3")
        self.assertEqual(PM._quality("nimporte"), "precise")
        self.assertEqual(set(PM.DTW_SHIFTS), set(PM.MODELS))
        self.assertEqual(PM.DTW_SHIFTS["precise"], 0.0)  # mesuré : large-v3 complet n'est pas en retard
        self.assertTrue(0.5 <= PM.MODELS["precise"]["slow"] < 1)

    def test_accents_coupes_entre_jetons(self):
        PM = self.PM
        raw = '{"transcription":[{"text":" x","tokens":[{"text":" d\u00e9j","offsets":{"from":0,"to":100},"t_dtw":0},{"text":"\u00e0","offsets":{"from":100,"to":200},"t_dtw":10}]}]}'
        self.assertEqual(PM.words_from_json(json.loads(raw))[0]["w"], "déjà")
        q = {"transcription": [{"text": "x", "tokens": [self.tok(' "She', 0, 1), self.tok(" wants", 300, 30), self.tok(" breaks.\"", 600, 60)]}]}
        self.assertEqual([w["w"] for w in PM.words_from_json(q)], ["She", "wants", "breaks."])  # sans guillemets

    @staticmethod
    def flow(text, start, step, g):
        out, t = [], start
        for w in text.split():
            out.append({"w": w, "s": round(t, 2), "e": round(t + step, 2), "g": g})
            t += step * (1 + len(w) / 9)
        return out

    def test_decoupage_logique(self):
        PM = self.PM
        words = (self.flow("Elle veut que j'la capte lesgui avec les placements", 0.3, 0.17, 0)
                 + self.flow("j'envoie des prods tous les soirs, j'suis dans le studio", 3.2, 0.16, 1)
                 + self.flow("On m'a dit que j'allais rien faire de ma vie moi j'ai tout misé sur la musique", 9.0, 0.13, 2))
        court = PM.lines_from_words(words, "court")
        texts = [l["t"] for l in court]
        self.assertNotIn("placements j'envoie", " | ".join(texts))  # jamais deux phrases dans une ligne
        self.assertIn("tous les soirs", texts)  # la virgule coupe
        for l in court[:-1]:  # jamais une ligne qui finit par « que », « le », « j'la »…
            self.assertFalse(PM._glue(l["t"].split()[-1]), l["t"])
        durs = [l["e"] - l["s"] for l in court if l["e"] - l["s"] < 3]
        self.assertLess(max(durs) / min(durs), 4.5)  # pas 1 s d'un côté et 0,2 s de l'autre
        self.assertTrue(all(len(l["t"].split()) <= 5 for l in court))
        deux, phrase = PM.lines_from_words(words, "deux"), PM.lines_from_words(words, "phrase")
        self.assertGreater(len(deux), len(court))
        self.assertLess(len(phrase), len(court))
        self.assertTrue(PM._glue("j'la") and PM._glue("qu'") and not PM._glue("j'suis") and not PM._glue("capte"))

    def test_pas_de_ligne_flash_quand_ca_rappe_vite(self):
        PM = self.PM
        # débit très rapide (≈ 9 syllabes / s), un back entre parenthèses, une virgule : aucune ligne
        # ne doit passer en coup de vent ; on coupe sur la virgule et autour du back
        txt = "j'enchaîne les phrases vite vite personne me rattrape, j'ai la dalle depuis petit (ouais) on lâche rien on est là"
        ws, t = [], 0.5
        for w in txt.split():
            ws.append({"w": w, "s": round(t, 2), "e": round(t + 0.1, 2), "g": 0, "b": w == "(ouais)"})
            t += 0.07 + 0.012 * len(w)
        for mode in ("deux", "court", "phrase"):
            lines = PM.lines_from_words(ws, mode)
            self.assertTrue(all(l["e"] - l["s"] >= PM.FLASH_MIN - 0.01 for l in lines), (mode, [(l["t"], l["e"] - l["s"]) for l in lines]))
            for l in lines[:-1]:
                self.assertFalse(PM._glue(l["t"].split()[-1]), l["t"])
        court = [l["t"] for l in PM.lines_from_words(ws, "court")]
        self.assertTrue(any(t.endswith("rattrape") for t in court), court)  # la virgule coupe
        # un mot appuyé (tenu longtemps) : on coupe juste après lui plutôt qu'au milieu
        ws2 = [{"w": w, "s": s, "e": e, "g": 0} for w, s, e in
               [("j'suis", 0.0, 0.15), ("dans", 0.18, 0.3), ("le", 0.32, 0.4), ("bloc", 0.42, 1.2), ("avec", 1.25, 1.4),
                ("les", 1.42, 1.5), ("gars", 1.52, 1.7), ("du", 1.72, 1.8), ("quartier", 1.82, 2.2)]]
        self.assertEqual(PM.lines_from_words(ws2, "court")[0]["t"], "j'suis dans le bloc")

    def test_recalage_sur_la_voix_seule(self):
        import subprocess as sp
        if not shutil.which("ffmpeg"):
            self.skipTest("ffmpeg absent")
        PM = self.PM
        voix = self.d / "voix.wav"  # silence, puis la voix à 1,0 s et à 2,5 s
        sp.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=300:duration=4",
                "-af", "volume='if(between(t,1.0,1.8)+between(t,2.5,3.3),1,0)':eval=frame", str(voix)], check=True)
        lines = [{"t": "a", "s": 0.8, "e": 2.3}, {"t": "b", "s": 2.7, "e": 3.5}]  # Whisper un peu à côté
        out = PM.snap_to_voice(lines, voix, 0, 4)
        self.assertAlmostEqual(out[0]["s"], 1.0, delta=0.05)
        self.assertAlmostEqual(out[1]["s"], 2.5, delta=0.05)

    def test_lignes_sans_trou(self):
        PM = self.PM
        words = [{"w": w, "s": s, "e": s + 0.25} for w, s in
                 [("Elle", 0.1), ("veut", 0.35), ("que", 0.6), ("j'la", 0.8), ("capte", 1.0), ("lesgui", 1.3),
                  ("avec", 1.9), ("les", 2.1), ("placements,", 2.3), ("j'envoie", 5.5), ("des", 5.8)]]
        lines = PM.lines_from_words(words)
        self.assertGreaterEqual(len(lines), 3)
        self.assertTrue(all(len(l["t"]) <= 30 for l in lines))
        for a, b in zip(lines, lines[1:]):
            gap = b["s"] - a["e"]
            self.assertGreaterEqual(gap, -1e-9)
            # pas de trou entre deux phrases proches ; un vrai silence (3 s) laisse l'écran vide
            if b["s"] - a["s"] < 2.5:
                self.assertAlmostEqual(gap, 0, places=2)
        self.assertEqual(lines[0]["s"], 0.1)  # la 1re phrase arrive au moment exact du 1er mot
        self.assertNotIn(",", lines[-2]["t"][-1:])  # ponctuation de fin retirée
        self.assertLess(lines[-2]["e"], 5.5)  # long silence : la ligne part avant

    def test_lignes_corrigees_rangees(self):
        PM = self.PM
        out = PM.clean_lines([{"t": "b", "s": 2, "e": 9}, {"t": "a", "s": 0.5, "e": 3}, {"t": "", "s": 1, "e": 2}, {"t": "trop tard", "s": 40, "e": 41},
                              "x", {"t": "c", "s": "?", "e": 1}], dur=10)
        self.assertEqual([x["t"] for x in out], ["a", "b"])
        self.assertEqual(out[0]["e"], 2)  # coupé au début de la suivante
        self.assertEqual(out[1]["e"], 9)

    def test_sous_titres_ass(self):
        PM = self.PM
        ass = PM.make_ass([{"t": "Elle veut que {j'la} capte", "s": 0.1, "e": 1.25}], "impact", "bas")
        self.assertIn("PlayResX: 1080", ass)
        self.assertIn("Style: Promo,Anton,151,", ass)
        self.assertIn("Dialogue: 2,0:00:00.10,0:00:00.13,Promo", ass)  # pop : un peu plus gros à l'apparition
        self.assertIn(r"\fscx107", ass)
        self.assertIn("0:00:01.25,Promo", ass)
        self.assertIn("ELLE VEUT QUE", ass)  # majuscules, accolades neutralisées
        self.assertIn("(J'LA) CAPTE", ass)
        self.assertIn(",2,90,90,430,1", ass)  # en bas
        self.assertIn("j'envoie", PM.make_ass([{"t": "J'ENVOIE", "s": 0, "e": 1}], "pixel").split("\n")[-2])

    def test_bordure_du_texte(self):
        PM = self.PM
        L = [{"t": "Je roule la nuit", "s": 0, "e": 2}]
        style = lambda b: next(x for x in PM.make_ass(L, "impact", fx="aucune", kin={"bord": b}).splitlines() if x.startswith("Style:"))
        self.assertIn(",1,7,3,", style(None))  # par défaut : celle du style (Impact : 7)
        self.assertIn(",1,0,3,", style(0))  # aucune bordure
        self.assertIn(",1,17.5,3,", style(2.5))
        self.assertIn(",1,21,3,", style(99))  # au plus 3 fois
        self.assertEqual(PM.clean_kin({"bord": "1.1"})["bord"], 1.0)  # au quart près
        self.assertEqual(PM.clean_kin({"bord": "x"})["bord"], 1.0)
        geant = lambda b: [x for x in PM.make_ass(L, "impact", fx="aucune", kin={"layout": "empile", "bord": b}).splitlines() if x.startswith("Dialogue: 2")]
        self.assertTrue(all("\\3a&H80&" in x for x in geant(1)))  # comme avant
        self.assertTrue(all("\\bord0.0" in x for x in geant(0)))
        b1 = float(geant(1)[0].split("\\bord")[1].split("\\")[0])
        b2 = float(geant(2)[0].split("\\bord")[1].split("\\")[0])
        self.assertAlmostEqual(b2, b1 * 2, delta=0.11)
        self.assertTrue(all("\\3a&H4D&" in x for x in geant(2)))  # contour plus marqué (0,7)

    def test_description(self):
        PM = self.PM
        d = PM.description("LESGUI", ["rap", "#rapfr", "#spotify", "#rap", "#"], "@godhandusa")
        self.assertEqual(d, "LESGUI\n\n#rap #rapfr #spotify\n\nvisuel : @godhandusa")

    def test_liens_instagram(self):
        PM = self.PM
        self.assertEqual(PM.ig_shortcode("https://www.instagram.com/reel/C9xYz_12AbC/?igsh=abc"), "C9xYz_12AbC")
        self.assertEqual(PM.ig_shortcode("https://instagram.com/p/AbCdEf123/"), "AbCdEf123")
        self.assertEqual(PM.ig_shortcode("https://www.instagram.com/godhandusa/reel/AbCdEf123/"), "AbCdEf123")
        for bad in ("https://www.instagram.com/godhandusa/", "https://evil.com/reel/AbCdEf123/", "javascript:alert(1)",
                    "https://www.instagram.com/reel/AbCdEf123/ && calc"):
            self.assertIsNone(PM.ig_shortcode(bad), bad)
        with self.assertRaises(PM.PromoError):
            PM.ig_download("https://www.instagram.com/godhandusa/")

    def test_le_site_ne_donne_jamais_de_chemin(self):
        PM = self.PM
        song = self.d / "son.wav"
        song.write_bytes(fake_wav(2))
        svc = PM.Service(ask_file=lambda kind: str(song))
        got = svc.call("pick", {"kind": "audio"}, lambda *a: None)
        self.assertRegex(got["token"], r"^[a-f0-9]{24}$")
        self.assertEqual(svc.path_of(got["token"]), song)
        for bad in ("../../Windows/system32", str(song), "", None):
            with self.assertRaises(PM.PromoError):
                svc.path_of(bad)
        with self.assertRaises(PM.PromoError):  # un son n'est pas un visuel
            svc.call("render", {"audio": got["token"], "bg": got["token"], "lines": []}, lambda *a: None)
        with self.assertRaises(PM.PromoError):
            svc.call("rm -rf", {}, lambda *a: None)
        svc2 = PM.Service(ask_file=lambda kind: str(self.d / "x.exe"))
        with self.assertRaises(PM.PromoError):
            svc2.call("pick", {"kind": "audio"}, lambda *a: None)
        self.assertIsNone(PM.Service(ask_file=lambda kind: None).call("pick", {"kind": "video"}, lambda *a: None))

    def test_tous_les_projets_avec_leurs_versions(self):
        PM = self.PM
        import mf_library as L
        d = self.d / "Projets" / "LESGUI"
        d.mkdir(parents=True)
        mk = lambda n: (d / n).write_bytes(b"x") and (d / n)
        it = mock.Mock(title="LESGUI", key="F# min", bpm=140, extra={"color": "#e0703a"}, date=5, flp=True)
        files = [{"path": mk("LESGUI.wav"), "kind": "instru", "instru": True, "ver": None, "label": "", "name": "LESGUI", "ext": "wav", "mtime": 1},
                 {"path": mk("LESGUI 1.1.wav"), "kind": "version", "instru": False, "ver": (1, 1), "label": "v1.1", "name": "LESGUI 1.1", "ext": "wav", "mtime": 2},
                 {"path": mk("LESGUI 1.2.wav"), "kind": "version", "instru": False, "ver": (1, 2), "label": "v1.2", "name": "LESGUI 1.2", "ext": "wav", "mtime": 3, "latest": True},
                 {"path": mk("Master.wav"), "kind": "export", "instru": False, "ver": None, "label": "", "name": "Master", "ext": "wav", "mtime": 4},
                 {"path": mk("Audio Clip 3.wav"), "kind": "fl", "instru": False, "ver": None, "label": "", "name": "Audio Clip 3", "ext": "wav", "mtime": 9}]
        projs = [it] * 75  # plus de 60 projets : tous renvoyés
        with mock.patch.object(L, "scan_projects", lambda cfg: projs), mock.patch.object(L, "audio_files", lambda item, n: files):
            out = PM.Service().call("projects", {}, lambda *a: None)
        self.assertEqual(len(out), 75)
        labels = [f["label"] for f in out[0]["files"]]
        self.assertEqual(labels, ["v1.2", "v1.1", "Master", "Instru"])  # dernière version d'abord, instru en dernier, rien de FL
        self.assertTrue(out[0]["files"][0]["latest"] and out[0]["files"][0]["voice"])
        self.assertFalse(out[0]["files"][-1]["voice"])

    def test_page_promo_du_logiciel(self):
        import mf_promo_gui as PG
        self.assertEqual(PG.parse_time("1:02.5"), 62.5)
        self.assertEqual(PG.parse_time("3,2"), 3.2)
        self.assertIsNone(PG.parse_time("abc"))
        lines = PG.norm_lines([{"t": "b", "s": 2.0, "e": 2.5}, {"t": "a", "s": 0.5, "e": 1.0}, {"t": "c", "s": 9.0, "e": 9.1}], 10)
        self.assertEqual([x["t"] for x in lines], ["a", "b", "c"])
        self.assertEqual(lines[0]["e"], 2.0)  # pas de trou entre deux phrases proches
        self.assertEqual(lines[1]["e"], 2.5)  # vrai silence avant « c » : gardé
        self.assertEqual(PG.description("LESGUI", "#rap rapfr", "psxsht"), "LESGUI\n\n#rap #rapfr\n\nvisuel : @psxsht")

    def test_presets_enregistrer_et_enregistrer_sous(self):
        PM = self.PM
        data = {"audio": str(self.d / "LESGUI 1.2.wav"), "title": "LESGUI", "label": "v1.2", "voice": True, "start": 12.5, "dur": 20,
                "lines": [{"t": "elle veut que j'la capte", "s": 1.2, "e": 3.4, "wo": [0, 0.3, 0.6]}, {"t": "hors", "s": 30, "e": 40}],
                "words": [{"w": "elle", "s": 1.2, "e": 1.4, "g": 0}], "text": "elle veut", "style": "impact", "fx": "pop",
                "kin": {"layout": "nimporte", "ink": "noir"}, "pos": "bas", "scale": 1.3, "mode": "court", "quality": "rapide",
                "tags": "#rap", "bg": {"file": "godhandusa - AbC.mp4", "user": "godhandusa"}, "gen": None,
                "vis": {"start": 2.5, "len": 4, "speed": 1.5}}
        a = PM.preset_save("Clip LESGUI", data)
        self.assertRegex(a["id"], r"^[0-9a-f]{12}$")
        got = PM.presets()[0]["data"]
        self.assertEqual((got["start"], got["dur"], got["pos"], got["scale"], got["bg"]["file"], got["vis"]["speed"]), (12.5, 20, "bas", 1.3, "godhandusa - AbC.mp4", 1.5))
        self.assertEqual(got["lines"][0], {"t": "elle veut que j'la capte", "s": 1.2, "e": 3.4, "wo": [0, 0.3, 0.6]})  # le texte reste à sa place
        self.assertEqual(got["lines"][1]["s"], 20)  # jamais hors de l'extrait
        self.assertEqual(got["kin"]["layout"], "classique")  # valeur inconnue : défaut
        self.assertEqual(got["words"], [{"w": "elle", "s": 1.2, "e": 1.4, "g": 0}])
        # Enregistrer : met à jour le même preset
        b = PM.preset_save("Clip LESGUI", dict(data, pos="haut"), a["id"])
        self.assertEqual(b["id"], a["id"])
        self.assertEqual(len(PM.presets()), 1)
        self.assertEqual(PM.presets()[0]["data"]["pos"], "haut")
        # Enregistrer sous : une nouvelle version, l'ancienne reste ; même nom → (2)
        c = PM.preset_save("Clip LESGUI", dict(data, style="impact", gen={"style": "tunnel", "palette": "feu"}, bg=None))
        self.assertNotEqual(c["id"], a["id"])
        self.assertEqual(c["name"], "Clip LESGUI (2)")
        self.assertEqual([p["name"] for p in PM.presets()], ["Clip LESGUI (2)", "Clip LESGUI"])
        self.assertEqual(PM.presets()[0]["data"]["gen"], {"style": "tunnel", "palette": "feu"})
        self.assertEqual(PM.preset_rename(a["id"], "  Clip   final ")["name"], "Clip final")
        PM.preset_delete(c["id"])
        self.assertEqual([p["name"] for p in PM.presets()], ["Clip final"])
        # fichier touché à la main : rien de dangereux ne passe
        bad = PM.clean_preset({"audio": "C:/x/virus.exe", "bg": {"file": "../config.json"}, "scale": "nan", "lines": "x"})
        self.assertEqual((bad["audio"], bad["bg"], bad["scale"], bad["lines"]), ("", None, 1.0, []))

    def test_piste_voix_trouvee_dans_le_projet(self):
        PM = self.PM
        d = self.d / "Projets" / "LESGUI"
        (d / "Exports").mkdir(parents=True)
        for n in ("LESGUI 1.2.wav", "LESGUI instru.wav", "Exports/LESGUI voix.wav", "notes.txt"):
            (d / n).write_bytes(b"x")
        self.assertEqual(PM.find_vocal_stem(d / "LESGUI 1.2.wav").name, "LESGUI voix.wav")
        (d / "Exports" / "LESGUI voix.wav").unlink()
        self.assertIsNone(PM.find_vocal_stem(d / "LESGUI 1.2.wav"))

    def test_separation_de_la_voix(self):
        import mf_sep as S
        if not S.available():
            self.skipTest("numpy / onnxruntime absents")
        import numpy as np
        x = np.random.default_rng(1).standard_normal((2, S.HOP * (S.DIM_T - 1))).astype(np.float64)
        win = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(S.N_FFT) / S.N_FFT)
        y = S._istft(S._stft(x, win), win, x.shape[1])
        self.assertLess(float(np.max(np.abs(y - x))), 1e-6)  # STFT / inverse exactes (comme le modèle les attend)
        model = os.environ.get("MELOFINDS_SEP_MODEL", "")
        if not (model and Path(model).exists()):
            return
        import subprocess as sp
        mpc.P.tools.mkdir(parents=True, exist_ok=True)
        (mpc.P.tools / "sep").mkdir(exist_ok=True)
        shutil.copyfile(model, mpc.P.tools / "sep" / S.MODEL)
        mix = self.d / "mix.wav"  # une « voix » (voyelle) sur un kick : la voix séparée garde la voyelle, pas le kick
        sp.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "aevalsrc=0.5*sin(2*PI*220*t)*(1+0.5*sin(2*PI*660*t))*between(t\\,2\\,4):d=6",
                "-f", "lavfi", "-i", "aevalsrc=0.9*sin(2*PI*55*t)*exp(-10*mod(t\\,0.5)):d=6", "-filter_complex", "amix=2:normalize=0",
                "-ac", "2", "-ar", "44100", str(mix)], check=True)
        out = S.separate(mix, 0, 6, self.d / "voix.wav")
        self.assertTrue(out.exists() and out.stat().st_size > 100_000)

    def test_visuels_gardes_avec_le_compte(self):
        PM = self.PM
        d = PM.visuals_dir()
        d.mkdir(parents=True)
        (d / "godhandusa - AbC.mp4").write_bytes(b"x")
        PM._save_visual({"file": "godhandusa - AbC.mp4", "thumb": "", "user": "godhandusa", "url": "u", "code": "AbC", "at": 5})
        PM._save_visual({"file": "absent.mp4", "thumb": "", "user": "", "url": "", "code": "", "at": 9})
        self.assertEqual([v["user"] for v in PM.visuals()], ["godhandusa"])  # fichier absent : ignoré
        svc = PM.Service()
        vs = svc.call("visuals", {}, lambda *a: None)
        self.assertEqual(vs[0]["user"], "godhandusa")
        self.assertEqual(svc.path_of(vs[0]["token"]), d / "godhandusa - AbC.mp4")
        self.assertTrue(PM.remove_visual("godhandusa - AbC.mp4"))
        self.assertFalse((d / "godhandusa - AbC.mp4").exists())
        self.assertFalse(PM.remove_visual("../config.json"))

    def test_mode_3d_du_site(self):
        """Réglages → « Activer le mode 3D » : retenu même page fermée, et la page garde le dernier mot."""
        import mf_embed as E
        cfg, page = {}, {"on": False, "up": False}

        def ev(expr):
            if not page["up"]:
                raise OSError("page fermée")
            if "mfMode3d(true)" in expr:
                page["on"] = True
            elif "mfMode3d(false)" in expr:
                page["on"] = False
            return page["on"]
        p = E.Panel()
        with mock.patch.object(p, "_eval", ev), mock.patch.object(E.C, "load_config", lambda: dict(cfg)), \
                mock.patch.object(E.C, "save_config", lambda c: (cfg.clear(), cfg.update(c))):
            self.assertIs(p.mode3d_sync(1), False)  # 2D de base
            cfg.update(mode3d=True, mode3d_wait=True)  # activé, page fermée
            self.assertIs(p.mode3d_sync(1), True)
            self.assertTrue(cfg["mode3d_wait"])
            page["up"] = True  # la page s'ouvre : elle reçoit le choix
            self.assertIs(p.mode3d_sync(1), True)
            self.assertTrue(page["on"])
            self.assertNotIn("mode3d_wait", cfg)
            page["on"] = False  # coupé depuis la page : les Réglages suivent
            self.assertIs(p.mode3d_sync(1), False)
            self.assertFalse(cfg["mode3d"])
            with mock.patch.object(p, "_eval", lambda e: None):  # ancien site : rien ne casse
                self.assertIsNone(p.mode3d())

    def test_clavier_de_la_page(self):
        import mf_embed as E

        def go(k, now, front=True, inside=False, clicked=False, held=False, typing=False, menu=False):
            return k.step(now, front, inside, clicked, held, typing, menu)
        k = E.Keep()
        self.assertTrue(go(k, 1))  # le logiciel a pris le clavier : rendu à la page
        self.assertFalse(go(k, 2, inside=True))
        self.assertFalse(go(k, 3, typing=True))  # on écrit dans un champ du logiciel : on n'y touche pas
        self.assertTrue(go(k, 4, typing=True, clicked=True, held=True))  # clic dans la page
        self.assertFalse(go(k, 5, inside=True))
        self.assertFalse(go(k, 6, front=False))
        self.assertTrue(go(k, 7, typing=True))  # retour d'une autre appli : la page l'avait
        self.assertFalse(go(k, 8, front=False, clicked=True))  # clic direct depuis une autre appli
        self.assertTrue(go(k, 8.2, typing=True))
        k = E.Keep()
        go(k, 1, typing=True)
        go(k, 2, front=False)
        self.assertFalse(go(k, 3, typing=True))  # c'est le champ du logiciel qui l'avait
        self.assertFalse(go(k, 4, held=True))  # sélection ou bouton du logiciel en cours
        self.assertFalse(go(k, 5, menu=True))

    def test_morceaux_de_fichier(self):
        import mf_embed as E
        self.assertEqual(E.parse_range("bytes=0-", 10_000_000), (0, E.CHUNK - 1))
        self.assertEqual(E.parse_range("bytes=100-199", 1000), (100, 199))
        self.assertEqual(E.parse_range("bytes=-100", 1000), (900, 999))
        self.assertIsNone(E.parse_range("bytes=5000-", 1000))
        self.assertIsNone(E.parse_range("octets=1-2", 1000))

    @unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg absent")
    def test_video_finale(self):
        import subprocess as sp
        PM = self.PM
        bg, song = self.d / "bg.mp4", self.d / "son.wav"
        sp.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30", "-t", "2", str(bg)], check=True)
        sp.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=330:duration=10", str(song)], check=True)
        with mock.patch.object(PM, "ensure_fonts", lambda *a: PM.fonts_dir()):
            out = PM.render(bg, song, 2, 5, [{"t": "Elle veut que j'la capte", "s": 0.2, "e": 2}], self.d / "o" / "promo.mp4", "pixel")
        r = sp.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_name,width,height", "-of", "csv=p=0", str(out)],
                   capture_output=True, text=True)
        self.assertIn("h264,1080,1920", r.stdout)  # visuel en boucle, recadré en portrait
        self.assertIn("aac", r.stdout)
        dur = float(sp.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(out)],
                           capture_output=True, text=True).stdout)
        self.assertAlmostEqual(dur, 5, delta=0.2)


class DescriptionsPourLApp(unittest.TestCase):
    """L'app ne peut pas lire une description (YouTube la cache) : le PC la lit et la renvoie."""
    CODE = Reconnexion.CODE
    setUp = Reconnexion.setUp
    tearDown = Reconnexion.tearDown

    def page(self, desc):
        body = ('<html><script>var ytInitialPlayerResponse = {"videoDetails":{"videoId":"x","title":"t",'
                f'"shortDescription":{json.dumps(desc)},"isLive":false}}}};</script></html>').encode("utf-8")

        class Res:
            def __enter__(s): return s
            def __exit__(s, *a): return False
            def read(s, n=-1): return body
        return Res()

    def test_lecture_de_la_page(self):
        d = LicenceEtAnnulation.LUCKI
        with mock.patch.object(mpc.urllib.request, "urlopen", lambda req, timeout=15: self.page(d)):
            self.assertEqual(mpc.video_description("jNQXAC9IVRw"), d)  # retours à la ligne, ⚠️ et « " » gardés
            self.assertIsNone(mpc.video_description("pas un id"))
            got = mpc.video_descriptions(["jNQXAC9IVRw", "dQw4w9WgXcQ", "jNQXAC9IVRw", "../etc"])
        self.assertEqual(sorted(got), ["dQw4w9WgXcQ", "jNQXAC9IVRw"])

    def test_commande_desc(self):
        files = []
        r = W.Remote(mpc.load_state())
        with mock.patch.object(mpc, "video_descriptions", lambda ids: {i: "FREE FOR PROFIT" for i in ids if i != "dQw4w9WgXcQ"}), \
                mock.patch.object(mpc, "publish_attachment", lambda code, data, fn, meta, timeout=60: files.append((fn, meta, json.loads(data))) or True):
            # même avec « Écouter et gérer depuis l'app web » coupé : rien du PC n'est partagé
            r.command(self.CODE, {"cmd": "desc", "v": ["jNQXAC9IVRw", "dQw4w9WgXcQ", 5]}, {**mpc.load_config(), "remote": False})
        fn, meta, body = files[0]
        self.assertEqual((fn, meta), ("descriptions.json", {"desc": 1, "n": 1}))
        self.assertEqual(body, {"d": {"jNQXAC9IVRw": "FREE FOR PROFIT"}, "miss": ["dQw4w9WgXcQ"]})


class FakePlayer:
    ok = True

    def __init__(self):
        self.path, self.state, self.played, self.length, self.pos = None, None, [], 90_000, 0

    def position(self):
        return self.pos

    def seek(self, ms):
        self.pos = int(ms)

    def play(self, path):
        self.path, self.state = str(path), "playing"
        self.played.append(Path(path).name)
        return True

    def mode(self):
        return self.state if self.path else None

    def toggle(self):
        self.state = "paused" if self.state == "playing" else "playing"
        return self.state

    def stop(self):
        self.path, self.state = None, None


class EcouteSurLePC(unittest.TestCase):
    """Bouton PC de l'onglet Téléphone : prod téléchargée en .wav temporaire et jouée sur le PC."""
    CODE = "melofinds-" + "c" * 32
    WAV = b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 24

    def setUp(self):
        import mf_worker
        self.W = mf_worker
        self.dir = Path(tempfile.mkdtemp(prefix="mf-ecoute-"))
        self.replies = []
        self.gate = threading.Event()
        self.gate.set()

        def fetch(vid, folder):
            self.gate.wait(5)
            p = Path(folder) / f"{vid}.wav"
            p.write_bytes(self.WAV)
            return p, ""
        self.player = FakePlayer()
        png = self.dir / "art"
        self.l = mf_worker.Listen(self.dir, self.player, fetch, lambda code, body: self.replies.append(body["listen"]),
                                  art=lambda vid, folder: (None, (200, 70)))

    def tearDown(self):
        self.l.close()

    def wait_for(self, state, n=1):
        end = time.time() + 5
        while time.time() < end:
            if sum(1 for r in self.replies if r["s"] == state) >= n:
                return
            time.sleep(0.02)
        self.fail(f"pas de « {state} » : {self.replies}")

    def ask(self, vid, **kw):
        self.l.request(self.CODE, {"cmd": "listen", "v": vid, "t": "[FREE] Luther Type Beat", "ts": time.time() * 1000, **kw})

    def test_telecharge_puis_joue(self):
        self.ask("jNQXAC9IVRw")
        self.wait_for("playing")
        self.assertEqual(self.replies[0], {"v": "jNQXAC9IVRw", "s": "loading", "t": "Luther Type Beat"})
        self.assertEqual(self.player.played, ["jNQXAC9IVRw.wav"])
        self.l.request(self.CODE, {"cmd": "listen", "a": "toggle"})
        self.wait_for("paused")
        self.l.request(self.CODE, {"cmd": "listen", "a": "stop"})
        self.wait_for("stopped")
        self.assertIsNone(self.player.path)

    def test_seule_la_derniere_demande_compte(self):
        self.gate.clear()
        self.ask("jNQXAC9IVRw")
        self.ask("dQw4w9WgXcQ")
        self.gate.set()
        self.wait_for("playing")
        time.sleep(0.3)
        self.assertEqual(self.player.played, ["dQw4w9WgXcQ.wav"])

    def test_deja_telechargee_joue_tout_de_suite(self):
        (self.dir / "jNQXAC9IVRw.wav").write_bytes(self.WAV)
        self.gate.clear()  # pas de téléchargement : il resterait bloqué
        self.ask("jNQXAC9IVRw")
        self.wait_for("playing")
        self.assertNotIn("loading", [r["s"] for r in self.replies])

    def test_fin_du_son(self):
        self.ask("jNQXAC9IVRw")
        self.wait_for("playing")
        self.player.state = "stopped"
        self.wait_for("ended")

    def test_demande_trop_ancienne_ou_invalide_ignoree(self):
        self.ask("jNQXAC9IVRw", ts=time.time() * 1000 - 10 * 60_000)  # faite pendant que le PC était éteint
        self.ask("../../evil")
        time.sleep(0.3)
        self.assertEqual(self.replies, [])

    def test_fichiers_effaces(self):
        for v in ["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc", "ddddddddddd", "eeeeeeeeeee"]:
            (self.dir / f"{v}.wav").write_bytes(self.WAV)
            time.sleep(0.01)
        (self.dir / "autre.txt").write_text("pas à moi")
        (self.dir / "aaaaaaaaaaa.png").write_bytes(b"\x89PNG")
        l2 = self.W.Listen(self.dir, FakePlayer(), None, lambda *a: None, art=lambda v, f: (None, None))  # au démarrage : tout est effacé
        l2.close()
        self.assertEqual(sorted(p.name for p in self.dir.iterdir()), ["autre.txt"])

    def test_commande_listen_meme_si_gestion_coupee(self):
        r = self.W.Remote(mpc.load_state())
        r.listen = self.l
        r.command(self.CODE, {"cmd": "listen", "v": "jNQXAC9IVRw", "ts": time.time() * 1000}, {**mpc.load_config(), "remote": False})
        self.wait_for("playing")

    def test_barre_du_panneau(self):
        import mf_gui
        self.ask("jNQXAC9IVRw", tags=["F# min", "140 BPM", 5, "x" * 99], ch="geesyn", color={"h": 30, "s": 80})
        self.wait_for("playing")
        time.sleep(0.4)
        st = mf_gui.read_listen()
        self.assertEqual((st["v"], st["t"], st["ch"], st["s"], st["len"]), ("jNQXAC9IVRw", "Luther Type Beat", "geesyn", "playing", 90_000))
        self.assertEqual(st["tags"], ["F# min", "140 BPM", "x" * 24])
        self.assertEqual(st["color"], [30, 80])  # la couleur du téléphone, pas celle recalculée
        # boutons du panneau : pause (le téléphone est prévenu), avance, arrêt
        mf_gui.listen_command("toggle")
        self.wait_for("paused")
        self.assertEqual(mf_gui.read_listen()["s"], "paused")
        mf_gui.listen_command("seek", 45_000)
        time.sleep(0.6)
        self.assertEqual(self.player.pos, 45_000)
        self.assertEqual(mf_gui.read_listen()["pos"], 45_000)
        mf_gui.listen_command("stop")
        self.wait_for("stopped")
        self.assertIsNone(mf_gui.read_listen())

    def test_couleur_tiree_de_la_miniature(self):
        self.ask("jNQXAC9IVRw")
        self.wait_for("playing")
        time.sleep(0.4)
        import mf_gui
        self.assertEqual(mf_gui.read_listen()["color"], [200, 70])
        pal = mf_gui.listen_palette([200, 70])
        self.assertTrue(all(re.fullmatch(r"#[0-9a-f]{6}", c) for c in pal.values()))
        self.assertEqual(mf_gui.listen_palette(None), mf_gui.listen_palette([262, 60]))

    def test_lecture_du_fichier_refuse_le_bizarre(self):
        import mf_gui
        mpc.P.listen.write_text(json.dumps({"s": "playing", "at": time.time() - 120, "pos": 0, "len": 1}), encoding="utf-8")
        self.assertIsNone(mf_gui.read_listen())  # programme arrêté sans effacer : pas de barre fantôme
        mpc.P.listen.write_text(json.dumps({"s": "paused", "at": time.time(), "pos": 5, "len": 10, "img": "C:/Windows/evil.png"}), encoding="utf-8")
        self.assertEqual(mf_gui.read_listen()["img"], "")
        mpc.P.listen.write_text("pas du json", encoding="utf-8")
        self.assertIsNone(mf_gui.read_listen())
        mpc.P.listen.unlink()


class CouleurMiniature(unittest.TestCase):
    def test_teinte_dominante(self):
        import mf_worker
        red = bytes([220, 30, 30]) * 500
        h, s = mf_worker._hue_of(red)
        self.assertTrue(h < 10 or h > 350)
        self.assertIsNone(mf_worker._hue_of(bytes([128, 128, 128]) * 500))  # gris : pas de couleur


class FauxTunebat:
    """Page « Analyzer » locale : une vérification (rechargement) puis le champ de fichier ;
    le tableau donne la clé et le BPM du fichier reçu (et sa taille, pour vérifier qu'il est arrivé)."""
    PAGE = """<!doctype html><title>Analyzer</title><body>%s</body>"""
    CHECK = "<p>Verifying…</p><script>document.cookie='ok=1';setTimeout(()=>location.reload(),600)</script>"
    TOOL = """<input type=file id=f><table id=t><tr><th>File</th><th>Key</th><th>BPM</th><th>Camelot</th><th>Size</th></tr></table>
<script>document.getElementById('f').addEventListener('change',e=>{const x=e.target.files[0];setTimeout(()=>{
const tr=document.createElement('tr');tr.innerHTML='<td>'+x.name+'</td><td>F♯ Minor</td><td>140</td><td>11A</td><td>'+x.size+'</td>';
document.getElementById('t').appendChild(tr);},500)});</script>"""

    def __enter__(self):
        import http.server, socketserver
        page = self

        class H(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                body = (page.PAGE % (page.TOOL if "ok=1" in (self.headers.get("Cookie") or "") else page.CHECK)).encode()
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *a):
                pass
        self.srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), H)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.url = f"http://127.0.0.1:{self.srv.server_address[1]}/Analyzer"
        return self

    def __exit__(self, *a):
        self.srv.shutdown()
        self.srv.server_close()


class TunebatSurLePC(unittest.TestCase):
    def test_lecture_du_tableau(self):
        import mf_tunebat as T
        n = "Melofinds-abc.wav"
        self.assertEqual(T.parse_result({"row": "Melofinds-abc | F♯ Minor | 140 | 11A", "key": "F♯ Minor", "bpm": "140", "camelot": "11A"}, n),
                         {"key": "F# min", "bpm": 140, "camelot": "11A"})
        self.assertEqual(T.parse_result({"row": "Melofinds-abc.wav 3:05 Bb major 92.4"}, n), {"key": "Bb maj", "bpm": 92, "camelot": ""})
        self.assertIsNone(T.parse_result({"row": "Melofinds-abc | analyse…"}, n))  # pas encore de résultat
        self.assertIsNone(T.parse_result({"key": "C minor"}, n))  # la clé sans le BPM ne suffit pas

    def test_websocket_refuse_les_adresses_exterieures(self):
        import mf_tunebat as T
        with self.assertRaises(T.TunebatError):
            T.WS("ws://example.com:9222/devtools/page/x")

    def test_analyzer_dans_un_vrai_navigateur(self):
        import mf_tunebat as T
        browser = T.find_browser()
        if not browser:
            self.skipTest("ni Edge ni Chrome sur cette machine")
        wav = Path(tempfile.mkdtemp(prefix="mf-tb-")) / "x.wav"
        wav.write_bytes(b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 30)
        steps = []
        extra = ["--headless=new"] + ([] if mpc.WINDOWS else ["--no-sandbox"])
        with FauxTunebat() as fake:
            hit = T.analyze(wav, tag="jNQXAC9IVRw", progress=lambda s: steps.append(s), timeout=60, url=fake.url,
                            browser=browser, extra_args=extra)
        self.assertEqual(hit, {"key": "F# min", "bpm": 140, "camelot": "11A"})
        self.assertEqual(steps, ["open", "analyze"])

    def test_commande_tba_depuis_l_app(self):
        import mf_worker as W
        import mf_tunebat as T
        replies, done = [], threading.Event()
        WAV = b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 24

        def fetch(vid, folder):
            p = Path(folder) / f"{vid}.wav"
            p.write_bytes(WAV)
            return p, ""

        def analyze(path, tag, **kw):
            self.assertTrue(Path(path).exists())
            if tag == "dQw4w9WgXcQ":
                raise T.TunebatError("Tunebat n'a pas donné de résultat")
            return {"key": "F# min", "bpm": 140, "camelot": "11A"}

        def reply(code, body):
            replies.append(body["tba"])
            if "key" in body["tba"] or "err" in body["tba"]:
                if sum(1 for r in replies if "key" in r or "err" in r) == 2:
                    done.set()
        t = W.Tba(fetch, analyze, reply)
        cfg = mpc.load_config()
        now = time.time() * 1000
        t.request("c", {"cmd": "tba", "v": "jNQXAC9IVRw", "ts": now}, cfg)
        t.request("c", {"cmd": "tba", "v": "jNQXAC9IVRw", "ts": now}, cfg)  # en double : ignorée
        t.request("c", {"cmd": "tba", "v": "dQw4w9WgXcQ", "ts": now}, cfg)
        t.request("c", {"cmd": "tba", "v": "aaaaaaaaaaa", "ts": now - 10 * 60_000}, cfg)  # trop ancienne
        self.assertTrue(done.wait(5))
        self.assertIn({"v": "jNQXAC9IVRw", "key": "F# min", "bpm": 140, "camelot": "11A", "src": "tunebat"}, replies)
        self.assertIn({"v": "dQw4w9WgXcQ", "err": "Tunebat n'a pas donné de résultat"}, replies)
        self.assertEqual(sum(1 for r in replies if r.get("s") == "loading"), 2)
        self.assertFalse(any(r["v"] == "aaaaaaaaaaa" for r in replies))
        off = []
        W.Tba(fetch, analyze, lambda c, b: off.append(b["tba"])).request("c", {"v": "jNQXAC9IVRw"}, {**cfg, "tunebat_analyzer": False})
        self.assertIn("désactivé", off[0]["err"])

    def test_analyzer_pendant_le_telechargement(self):
        """Clé / BPM introuvables : le .wav passe par l'Analyzer avant d'être nommé."""
        import subprocess as sp
        root = Path(tempfile.mkdtemp(prefix="mf-dl-"))
        WAV = b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 24
        meta = {"title": "[FREE] Luther Type Beat - TREE", "description": "free for profit", "duration": 150}

        def stream(args, timeout, on_line):
            tmp = args[args.index("-P") + 1].split(":", 1)[1]
            (Path(tmp) / "audio.wav").write_bytes(WAV)
            return 0, []
        seen = []
        with mock.patch.object(mpc, "tool_path", lambda n: "/bin/true"), \
                mock.patch.object(mpc, "run_tool", lambda a, t: sp.CompletedProcess(a, 0, json.dumps(meta).encode(), b"")), \
                mock.patch.object(mpc, "tunebat_lookup", lambda *a, **k: None), \
                mock.patch.object(mpc, "stream_tool", stream), \
                mock.patch.object(mpc, "tag_wav_link", lambda *a: None):
            ok, name = mpc.download("jNQXAC9IVRw", root, {}, {}, lambda st, p: seen.append(st),
                                    lambda wav, vid, step: {"key": "F# min", "bpm": 140})
        self.assertTrue(ok, name)
        self.assertIn("tba", seen)
        self.assertEqual(name, "Luther Type Beat - TREE [(Finded) Key F# minor, 140 BPM] [FFP].wav")


class CheminsWindows(unittest.TestCase):
    """Windows refuse les chemins de plus de 260 caractères : « dossier/Nom/Nom.wav » doit tenir."""
    LONG = "playboi carti x wlr x f1lthy type beat - 'Homicide' (prod. cgkbeatz)"

    def test_nom_raccourci_sans_perdre_cle_bpm_licence(self):
        base = Path(tempfile.gettempdir()).resolve()
        for root in (base / "Melofinds" / "Projets", base.joinpath(*["Dossier long"] * 4)):
            n = mpc.build_name(self.LONG, "F# min", 140, "ffp", None, True, True, max_len=mpc.name_budget(root))
            self.assertLessEqual(len(str(root)) + 2 * (len(n) + 4) + 6, 250, n)  # même avec « (2) »
            self.assertTrue(n.endswith("[(Finded) Key F# minor, 140 BPM] [FFP]"), n)
            self.assertNotIn("(prod", n)
        n = mpc.build_name(self.LONG, "F# min", 140, "ffp", None, True, True, max_len=20)  # dossier très profond
        self.assertTrue(n.startswith("playboi") and n.endswith("[(Finded) Key F# minor, 140 BPM] [FFP]"), n)
        self.assertEqual(mpc.build_name("lucki type beat 'city lights'", "F# min", 148, "ffp", max_len=120),
                         "lucki type beat 'city lights' [F# min, 148 BPM] [FFP]")  # court : inchangé

    def test_titre_coupe_entre_deux_mots(self):
        self.assertEqual(mpc.shorten_title("lucki x summrs type beat 'city lights' (prod. x)", 40), "lucki x summrs type beat 'city lights'")
        self.assertEqual(mpc.shorten_title("lucki x summrs type beat city lights", 20), "lucki x summrs type")

    def test_deplacement_si_l_original_reste_bloque(self):
        d = Path(tempfile.mkdtemp(prefix="mf-mv-"))
        src, dst = d / "a.wav", d / "b" / "b.wav"
        src.write_bytes(b"RIFF" + b"\0" * 40)
        dst.parent.mkdir()

        def locked(a, b):  # copie faite, mais l'antivirus garde l'original
            Path(b).write_bytes(Path(a).read_bytes())
            raise PermissionError(32, "utilisé par un autre processus")
        with mock.patch.object(mpc.shutil, "move", locked):
            mpc.move_file(src, dst)  # pas d'erreur : la prod est bien arrivée
        self.assertTrue(dst.exists())
        with mock.patch.object(mpc.shutil, "move", lambda a, b: (_ for _ in ()).throw(PermissionError(5, "refusé"))):
            with self.assertRaises(PermissionError):
                mpc.move_file(src, d / "b" / "c.wav")  # rien de copié : vraie erreur

    def test_explication_des_erreurs(self):
        import mf_gui
        self.assertIn("Compte YouTube", mf_gui.error_help("ERROR: [youtube] jhdt: Sign in to confirm you're not a bot"))
        self.assertIn("trop long", mf_gui.error_help("erreur inattendue : [WinError 3] Le chemin d'accès spécifié est introuvable"))
        self.assertIn("bloqué", mf_gui.error_help("erreur inattendue : [WinError 32] Le processus ne peut pas accéder au fichier"))


class LicencePlateformes(unittest.TestCase):
    def test_meme_liste_que_l_app(self):
        """« Free for profit only soundcloud et youtube » : [F], jamais [FFP] (même liste que l'app web)."""
        fx = json.loads((Path(__file__).parent.parent / "test" / "fixtures" / "platform-only.json").read_text(encoding="utf-8"))
        for d in fx["restricted"]:
            self.assertEqual(mpc.check_licence("[FREE FOR PROFIT] Luther Type Beat", d + "\n\nprod by x", "ffp")[0], "fnp", d)
        for d in fx["free"]:
            self.assertEqual(mpc.check_licence("[FREE FOR PROFIT] Luther Type Beat", d + "\n\nprod by x", "ffp")[0], "ffp", d)


import subprocess as sp


class CompteYouTube(unittest.TestCase):
    """YouTube demande de se connecter : yt-dlp mis à jour, puis compte relié (cookies) relu."""

    def tearDown(self):
        import mf_ytlogin as Y
        Y.disconnect()

    def test_fichier_cookies(self):
        import mf_ytlogin as Y
        text, n = Y._netscape([
            {"domain": ".youtube.com", "name": "LOGIN_INFO", "value": "abc", "path": "/", "secure": True, "expires": 1999999999},
            {"domain": "accounts.google.com", "name": "SID", "value": "x", "path": "/", "secure": True, "expires": -1},
            {"domain": ".exemple.com", "name": "pub", "value": "x"},  # autre site : jamais gardé
            {"domain": ".youtube.com", "name": "bad", "value": "a\tb"},
        ])
        self.assertEqual(n, 2)
        self.assertIn(".youtube.com\tTRUE\t/\tTRUE\t1999999999\tLOGIN_INFO\tabc", text)
        self.assertIn("accounts.google.com\tFALSE\t/\tTRUE\t0\tSID\tx", text)
        self.assertNotIn("exemple", text)
        self.assertFalse(Y.connected())
        Y.cookies_file().write_text(text, encoding="utf-8")
        self.assertTrue(Y.connected())
        self.assertEqual(Y.ytdlp_args(), ["--cookies", str(Y.cookies_file())])
        Y.disconnect()
        self.assertFalse(Y.connected())
        self.assertEqual(Y.ytdlp_args(), [])

    def test_cookies_relus_dans_un_vrai_navigateur(self):
        import http.server, socketserver
        import mf_tunebat as T
        import mf_ytlogin as Y
        browser = T.find_browser()
        if not browser:
            self.skipTest("ni Edge ni Chrome sur cette machine")

        class H(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(200)
                self.send_header("Set-Cookie", "LOGIN_INFO=secret123; Max-Age=3600; Path=/")
                self.end_headers()
                self.wfile.write(b"ok")

            def log_message(self, *a):
                pass
        srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), H)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        extra = [] if mpc.WINDOWS else ["--no-sandbox"]
        try:
            # « connexion » : la page pose un cookie dans le profil Melofinds, puis la fenêtre est
            # fermée normalement (comme quand tu la fermes : le navigateur enregistre tout)
            Y.disconnect()
            Y.profile_dir().mkdir(parents=True, exist_ok=True)
            pf = Y.profile_dir() / "DevToolsActivePort"
            p = sp.Popen([browser, f"--user-data-dir={Y.profile_dir()}", "--remote-debugging-port=0", "--headless=new",
                          "--no-first-run", *extra, f"http://127.0.0.1:{srv.server_address[1]}/"], stdout=sp.DEVNULL, stderr=sp.DEVNULL)
            port, bpath = T._wait_port(pf, p)
            c = T.CDP(f"ws://127.0.0.1:{port}{bpath}")
            end = time.time() + 15  # la page a posé son cookie (machine lente : plus de 3 s)
            while time.time() < end and not any(k.get("name") == "LOGIN_INFO" for k in (c.call("Storage.getCookies") or {}).get("cookies") or []):
                time.sleep(0.3)
            c.ws.send(json.dumps({"id": 99, "method": "Browser.close"}))
            p.wait(20)
            c.close()
            time.sleep(1)
            ok = Y.export_cookies(browser, extra, domains=("127.0.0.1",))
        finally:
            srv.shutdown()
            srv.server_close()
        self.assertTrue(ok)
        self.assertIn("LOGIN_INFO\tsecret123", Y.cookies_file().read_text(encoding="utf-8"))

    def test_blocage_youtube_mise_a_jour_puis_message_clair(self):
        calls, updates = [], []
        bot = sp.CompletedProcess([], 1, b"", b"ERROR: [youtube] x: Sign in to confirm you're not a bot. Use --cookies")

        def run(args, timeout):
            calls.append(args)
            return bot
        with mock.patch.object(mpc, "tool_path", lambda n: "/bin/true"), mock.patch.object(mpc, "run_tool", run), \
                mock.patch.object(mpc, "update_ytdlp", lambda: updates.append(1)):
            mpc._last_bot_update[0] = 0
            ok, msg = mpc.download("jNQXAC9IVRw", tempfile.mkdtemp(), {}, {}, None)
        self.assertFalse(ok)
        self.assertEqual(len(calls), 2)  # réessayé une fois, après la mise à jour de yt-dlp
        self.assertEqual(updates, [1])
        self.assertIn("Compte YouTube", msg)

        class Auth:  # compte relié : cookies passés à yt-dlp et relus avant de réessayer
            refreshed = 0

            def connected(self):
                return True

            def ytdlp_args(self):
                return ["--cookies", "c.txt"]

            def refresh(self):
                Auth.refreshed += 1
                return True
        calls.clear()
        with mock.patch.object(mpc, "tool_path", lambda n: "/bin/true"), mock.patch.object(mpc, "run_tool", run):
            ok, msg = mpc.download("jNQXAC9IVRw", tempfile.mkdtemp(), {}, {}, None, None, Auth())
        self.assertEqual(Auth.refreshed, 1)
        self.assertTrue(all("--cookies" in a for a in calls))
        self.assertIn("malgré le compte relié", msg)

        class NoAccount:  # pas de compte : la fenêtre de connexion s'ouvre toute seule, puis ça reprend
            linked = False
            opened = 0

            def connected(self):
                return NoAccount.linked

            def ytdlp_args(self):
                return ["--cookies", "c.txt"] if NoAccount.linked else []

            def refresh(self):
                return True

            def connect(self):
                NoAccount.opened += 1
                NoAccount.linked = True
        meta = json.dumps({"title": "Prod", "duration": 60, "description": ""}).encode()

        def run2(args, timeout):
            calls.append(args)
            return sp.CompletedProcess(args, 0, meta, b"") if "--cookies" in args else bot
        calls.clear()
        mpc._last_login_prompt[0] = 0
        with mock.patch.object(mpc, "tool_path", lambda n: "/bin/true"), mock.patch.object(mpc, "run_tool", run2), \
                mock.patch.object(mpc, "stream_tool", lambda *a, **k: (1, ["ERROR: stop test"])):
            ok, msg = mpc.download("jNQXAC9IVRw", tempfile.mkdtemp(), {}, {}, None, None, NoAccount())
        self.assertEqual(NoAccount.opened, 1)  # la fenêtre s'est ouverte une fois
        self.assertIn("--cookies", calls[-1])  # puis les infos ont été relues avec le compte
        self.assertEqual(msg, "ERROR: stop test")  # (la suite du test s'arrête ici exprès)
        # une 2e prod juste après : pas de 2e fenêtre (au plus une toutes les 10 min)
        NoAccount.linked, calls[:] = False, []
        with mock.patch.object(mpc, "tool_path", lambda n: "/bin/true"), mock.patch.object(mpc, "run_tool", run), \
                mock.patch.object(mpc, "update_ytdlp", lambda: None):
            ok, msg = mpc.download("jNQXAC9IVRw", tempfile.mkdtemp(), {}, {}, None, None, NoAccount())
        self.assertFalse(ok)
        self.assertEqual(NoAccount.opened, 1)


class VerificationTunebat(unittest.TestCase):
    """Cloudflare refuse les fenêtres pilotées : pendant la vérification Melofinds ne touche pas
    la page ; si elle bloque, fenêtre normale (faite par toi), puis l'analyse reprend."""

    def setUp(self):
        import mf_tunebat as T
        self.T = T
        self.browser = T.find_browser()
        if not self.browser:
            self.skipTest("ni Edge ni Chrome sur cette machine")
        self.wav = Path(tempfile.mkdtemp(prefix="mf-tbv-")) / "x.wav"
        self.wav.write_bytes(b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 30)
        self.extra = ["--headless=new"] + ([] if mpc.WINDOWS else ["--no-sandbox"])
        self._grace = T.CHALLENGE_GRACE
        T.CHALLENGE_GRACE = 2

    def tearDown(self):
        if hasattr(self, "_grace"):
            self.T.CHALLENGE_GRACE = self._grace

    def run_with(self, allow, verifier=None):
        import http.server, socketserver
        state = {"verified": False}
        TOOL = FauxTunebat.TOOL

        class H(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                body = (f"<!doctype html><title>Analyzer</title><body>{TOOL}</body>" if state["verified"]
                        else "<!doctype html><title>Just a moment...</title><body>Verifying you are human</body>").encode()
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *a):
                pass
        srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), H)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{srv.server_address[1]}/Analyzer"
        steps, page_cdp = [], []
        real = self.T.CDP

        class Spy(real):
            def __init__(s, ws):
                if "/devtools/page/" in ws:
                    page_cdp.append(state["verified"])  # piloter la page : seulement une fois vérifiée
                super().__init__(ws)
        try:
            with mock.patch.object(self.T, "CDP", Spy):
                hit = self.T.analyze(self.wav, tag="jNQXAC9IVRw", progress=steps.append, timeout=40, url=url,
                                     browser=self.browser, extra_args=self.extra, allow_verify=allow,
                                     verifier=(lambda: state.update(verified=True)) if verifier else None)
            return hit, steps, page_cdp
        finally:
            srv.shutdown()
            srv.server_close()

    def test_sans_personne_message_clair(self):
        with self.assertRaises(self.T.TunebatError) as e:
            self.run_with(allow=False)
        self.assertIn("Vérifier Tunebat", str(e.exception))

    def test_verification_puis_analyse(self):
        hit, steps, page_cdp = self.run_with(allow=True, verifier=True)
        self.assertEqual(hit, {"key": "F# min", "bpm": 140, "camelot": "11A"})
        self.assertIn("verify", steps)
        self.assertTrue(page_cdp and all(page_cdp))  # jamais pilotée pendant la vérification


def _prod_wav(path, root=9, minor=True, bpm=140, secs=30):
    """Prod de test : accords dans une clé connue (i-iv-V-i) + kick / snare / hats à un BPM connu."""
    import math, random, struct, wave
    sr = 22050
    random.seed(1)
    n = sr * secs
    x = [0.0] * n
    prog = [[0, 3, 7], [5, 8, 12], [7, 11, 14], [0, 3, 7]] if minor else [[0, 4, 7], [5, 9, 12], [7, 11, 14], [0, 4, 7]]
    bar = 60 / bpm * 4
    f = lambda m: 440 * 2 ** ((m - 69) / 12)
    for i in range(n):
        t = i / sr
        ch = prog[int(t / bar) % 4]
        x[i] = 0.07 * (sum(math.sin(2 * math.pi * f(root + 60 + iv) * t) for iv in ch) + 0.7 * math.sin(2 * math.pi * f(root + 36 + ch[0]) * t))
    bl, k = 60 / bpm, 0
    while k * bl < secs:
        st = int(k * bl * sr)
        for j in range(int(sr * 0.2)):
            if st + j >= n:
                break
            t = j / sr
            x[st + j] += (0.9 * math.sin(2 * math.pi * (50 + 110 * math.exp(-t * 30)) * t) * math.exp(-t * 10) if k % 2 == 0
                          else 0.45 * (random.random() * 2 - 1) * math.exp(-t * 22))
        for h in (0.25, 0.5, 0.75):
            hs = int((k + h) * bl * sr)
            for j in range(int(sr * 0.03)):
                if hs + j < n:
                    x[hs + j] += 0.12 * (random.random() * 2 - 1) * math.exp(-j / sr * 140)
        k += 1
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(b"".join(struct.pack("<h", max(-32767, min(32767, int(v * 20000)))) for v in x))


class AnalyseSurLePC(unittest.TestCase):
    """Clé / BPM calculés sur le PC (Essentia), sans Tunebat.com ni vérification humaine."""

    def test_conversion_du_resultat(self):
        import mf_keybpm as K
        self.assertEqual(K.to_result({"key": "F#", "scale": "minor", "bpm": 70.2}), {"key": "F# min", "bpm": 140, "camelot": ""})
        self.assertEqual(K.to_result({"key": "Eb", "scale": "major", "bpm": 92.4}), {"key": "Eb maj", "bpm": 92, "camelot": ""})
        self.assertEqual(K.to_result({"key": "C", "scale": "minor", "bpm": 340}), {"key": "C min", "bpm": 170, "camelot": ""})
        for bad in ({"err": "boum"}, {"key": "", "scale": "", "bpm": 0}, None):
            with self.assertRaises(K.KeyBpmError):
                K.to_result(bad)

    def test_tunebat_d_abord_pc_en_secours(self):
        """Comme toi sur le site : Tunebat Analyzer avec le fichier d'abord ; le PC seulement si Tunebat bloque."""
        import mf_keybpm as K
        import mf_tunebat as T
        import mf_worker as W
        cfg = mpc.load_config()
        with mock.patch.object(K, "available", lambda *a: True), \
                mock.patch.object(K, "analyze", lambda *a, **k: self.fail("le PC ne doit pas passer avant Tunebat")), \
                mock.patch.object(T, "analyze", lambda *a, **k: {"key": "D min", "bpm": 147, "camelot": "7A"}):
            self.assertEqual(W.key_bpm("x.wav", "v", cfg), {"key": "D min", "bpm": 147, "camelot": "7A", "src": "tunebat"})

        def blocked(*a, **k):
            raise T.TunebatError("vérification robot")
        with mock.patch.object(K, "available", lambda *a: True), \
                mock.patch.object(K, "analyze", lambda wav, progress=None: {"key": "A min", "bpm": 140, "camelot": ""}), \
                mock.patch.object(T, "analyze", blocked):
            self.assertEqual(W.key_bpm("x.wav", "v", cfg)["src"], "essentia")
        with mock.patch.object(K, "available", lambda *a: True), \
                mock.patch.object(K, "analyze", lambda *a, **k: self.fail("analyse locale coupée dans les réglages")), \
                mock.patch.object(T, "analyze", blocked), self.assertRaises(T.TunebatError):
            W.key_bpm("x.wav", "v", {**cfg, "analyse_locale": False})

    def test_dans_un_vrai_navigateur(self):
        import mf_keybpm as K
        import mf_tunebat as T
        browser = T.find_browser()
        ess = os.environ.get("MELOFINDS_ESSENTIA") or str(mpc.P.tools)
        ffmpeg = mpc.tool_path("ffmpeg.exe")
        if not browser or not K.available(ess) or not ffmpeg:
            self.skipTest("navigateur, Essentia ou ffmpeg absent")
        d = Path(tempfile.mkdtemp(prefix="mf-kb-"))
        cases = [("am140.wav", 9, True, 140, "A min"), ("cmaj90.wav", 0, False, 90, "C maj"), ("bm145.wav", 11, True, 145, "B min")]
        for name, root, minor, bpm, key in cases:
            _prod_wav(d / name, root, minor, bpm)
            hit = K.analyze(d / name, browser=browser, folder=ess, ffmpeg=ffmpeg, extra_args=[] if mpc.WINDOWS else ["--no-sandbox"])
            self.assertEqual((hit["key"], hit["bpm"]), (key, bpm), name)


class RechercheDansLeLogiciel(unittest.TestCase):
    """Page Rechercher : le vrai site Melofinds rangé dans la fenêtre du logiciel."""

    def setUp(self):
        import mf_embed as E
        self.E = E
        cfg = mpc.load_config()
        cfg.pop("panel_paired", None)
        cfg.pop("pc_window", None)
        cfg["devices"] = [d for d in cfg["devices"] if d.get("name") != E.WW.DEVICE_NAME]
        mpc.save_config(cfg)

    def test_barre_de_titre_mesuree(self):
        E = self.E
        # 100 % : barre de titre de 32 px, pas de bord
        self.assertEqual(E.title_offset({"ow": 1000, "oh": 700, "iw": 1000, "ih": 668}, 1000), 32)
        # échelle différente entre le site et Tk : convertie par le rapport des largeurs
        self.assertEqual(E.title_offset({"ow": 800, "oh": 560, "iw": 800, "ih": 534}, 1000), 32)
        # mesures absurdes : rien de caché
        self.assertEqual(E.title_offset({}, 1000), 0)
        self.assertEqual(E.title_offset({"ow": 0, "oh": 1, "iw": 0, "ih": 1}, 1000), 0)
        self.assertLessEqual(E.title_offset({"ow": 1000, "oh": 5000, "iw": 1000, "ih": 10}, 1000), 120)
        # mesuré sur Windows (CI) : fenêtre 791x700, page 777x663 → barre 30 px, bords 7 px
        self.assertEqual(E.frame_sizes({"ow": 791, "oh": 700, "iw": 777, "ih": 663}, 791), (30, 7))

    def test_reliee_une_seule_fois(self):
        E = self.E
        with mock.patch.object(E.I, "go_online", lambda: None):
            u1 = E.start_url()
        self.assertRegex(u1, r"#pair=melofinds-[a-f0-9]{32}\.[a-f0-9]{64}&pcwin=1$")
        cfg = mpc.load_config()
        cfg["panel_paired"] = True
        mpc.save_config(cfg)
        self.assertNotIn("#pair=", E.start_url())
        self.assertEqual(sum(1 for d in mpc.load_config()["devices"] if d["name"] == E.WW.DEVICE_NAME), 1)

    def test_lancement(self):
        E = self.E
        a = E.launch_args("/x/msedge.exe", "https://kimany91.github.io/Melofinds/", 100, 80, 900, 600)
        self.assertIn(f"--user-data-dir={E.profile_dir()}", a)
        self.assertIn("--app=https://kimany91.github.io/Melofinds/", a)
        self.assertIn("--window-position=100,80", a)
        self.assertIn("--window-size=900,600", a)
        self.assertIn("--remote-debugging-port=0", a)

    def test_la_page_du_site_pas_une_page_cachee_d_edge(self):
        E = self.E
        import io
        lst = [{"type": "page", "url": "edge://shopping-sidebar/", "webSocketDebuggerUrl": "ws://127.0.0.1:1/devtools/page/A"},
               {"type": "service_worker", "url": "https://kimany91.github.io/Melofinds/sw.js", "webSocketDebuggerUrl": "ws://x/B"},
               {"type": "page", "url": "https://kimany91.github.io/Melofinds/#pair=x", "webSocketDebuggerUrl": "ws://127.0.0.1:1/devtools/page/C"}]
        with mock.patch.object(E.T, "local_get", lambda *a, **k: json.dumps(lst).encode()):
            self.assertTrue(E.site_page(1)["webSocketDebuggerUrl"].endswith("/C"))
        with mock.patch.object(E.T, "local_get", lambda *a, **k: json.dumps(lst[:1]).encode()), \
                mock.patch.object(E.time, "sleep", lambda s: None):
            with self.assertRaises(E.EmbedError) as e:
                E.site_page(1, seconds=0.01)
            self.assertIn("edge://shopping-sidebar", str(e.exception))

    def test_edge_reste_ouvert_ferme_avant(self):
        """Edge resté ouvert en arrière-plan sur le profil de la page : fermé (seulement lui)."""
        E = self.E
        calls = []

        def run(args, **k):
            calls.append(args)
            return sp.CompletedProcess(args, 0, b"1234\r\n5678\r\n" if args[0] == "powershell" else b"", b"")
        with mock.patch.object(E.T.C, "WINDOWS", True), mock.patch.object(E.T.subprocess, "run", run), \
                mock.patch.object(E.T.time, "sleep", lambda s: None):
            self.assertEqual(E.T.kill_profile(E.profile_dir()), 2)
        self.assertIn(str(E.profile_dir().resolve()), calls[0][-1])  # filtré sur NOTRE profil
        self.assertEqual([c[:3] for c in calls[1:]], [["taskkill", "/PID", "1234"], ["taskkill", "/PID", "5678"]])
        a = E.launch_args("/x/msedge.exe", "https://x/")
        self.assertIn("--disable-background-mode", a)  # Edge ne reste plus en arrière-plan
        self.assertEqual(sum(1 for x in a if x.startswith("--disable-features=")), 1)  # une seule (sinon la 1re est ignorée)

    def test_hors_windows_erreur_propre(self):
        E = self.E
        seen = []
        p = E.Panel(on_state=lambda st, d: seen.append(st))
        with mock.patch.object(E, "WINDOWS", False):
            p._start(0, (0, 0), (800, 600), "/x/msedge.exe", "https://x")
        self.assertEqual(p.state, "error")
        self.assertFalse(p.alive())


class FenetreMelofinds(unittest.TestCase):
    """Moteur de recherche dans l'app PC : fenêtre Melofinds reliée à ce PC, liens collés."""

    def setUp(self):
        import mf_webwin as WW
        self.WW = WW
        cfg = mpc.load_config()
        cfg.pop("pc_window", None)
        cfg["recent_searches"] = []
        cfg["devices"] = [d for d in cfg["devices"] if d.get("name") != WW.DEVICE_NAME]
        mpc.save_config(cfg)
        import shutil
        shutil.rmtree(WW.profile_dir(), ignore_errors=True)

    def test_premiere_fois_reliee_puis_plus(self):
        WW = self.WW
        calls = []
        with mock.patch.object(WW.I, "go_online", lambda: None):
            url = WW.open_search("prod à la Luther", browser="/x/msedge.exe", launch=lambda a, **k: calls.append(a))
        self.assertIn("?q=prod+%C3%A0+la+Luther", url)
        self.assertRegex(url, r"#pair=melofinds-[a-f0-9]{32}\.[a-f0-9]{64}&pcwin=1$")
        self.assertIn(f"--user-data-dir={WW.profile_dir()}", calls[0])
        self.assertTrue(any(a.startswith("--app=https://kimany91.github.io/Melofinds/") for a in calls[0]))
        cfg = mpc.load_config()
        self.assertEqual(sum(1 for d in cfg["devices"] if d["name"] == WW.DEVICE_NAME), 1)
        WW.profile_dir().mkdir(parents=True, exist_ok=True)  # le profil existe : déjà reliée
        with mock.patch.object(WW.I, "go_online", lambda: None):
            url2 = WW.open_search("https://youtu.be/dQw4w9WgXcQ", browser="/x/msedge.exe", launch=lambda a, **k: calls.append(a))
        self.assertNotIn("#pair=", url2)
        self.assertEqual(mpc.load_config()["recent_searches"][:2], ["https://youtu.be/dQw4w9WgXcQ", "prod à la Luther"])
        self.assertEqual(sum(1 for d in mpc.load_config()["devices"] if d["name"] == WW.DEVICE_NAME), 1)

    def test_lien_copie(self):
        WW = self.WW
        self.assertEqual(WW.link_in("regarde ça https://youtu.be/dQw4w9WgXcQ?si=x trop lourd"), "https://youtu.be/dQw4w9WgXcQ?si=x")
        self.assertEqual(WW.link_in("https://www.youtube.com/playlist?list=PL123"), "https://www.youtube.com/playlist?list=PL123")
        self.assertIsNone(WW.link_in("luther type beat"))
        self.assertIsNone(WW.link_in("https://soundcloud.com/x"))

    def test_recentes_sans_doublon(self):
        cfg = {"recent_searches": []}
        for q in ["a", "b", "A", "c\x00d"] + [str(i) for i in range(10)]:
            self.WW.remember(cfg, q)
        self.assertEqual(len(cfg["recent_searches"]), self.WW.RECENT_MAX)
        self.assertNotIn("b", cfg["recent_searches"][:1])
        self.assertTrue(all("\x00" not in x for x in cfg["recent_searches"]))


class DossierFourreTout(unittest.TestCase):
    """« FL STUDIO PROJECT » (toutes les chansons au même endroit) : une chanson = un projet."""

    def test_une_chanson_par_projet(self):
        import mf_library as L
        root = Path(tempfile.mkdtemp(prefix="mf-fl-"))
        fl = root / "FL STUDIO PROJECT"
        fl.mkdir()
        for n in ["AILES 0.1", "AILES 0.2", "AILES DE TITANE 0.2", "DANSE 0.1", "DANSE 0.2", "VERTIGE 0.8", "VERTIGE 0.7", "grele 0.1", "NSupernova 0.1"]:
            (fl / f"{n}.flp").write_bytes(b"FLhd")
        for n in ["AILES 0.2", "DANSE 0.1", "VERTIGE 0.8", "Basic 808 Clap"]:
            (fl / f"{n}.wav").write_bytes(b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 24)
        haze = root / "Haze [C# min, 150 BPM]"  # projet Melofinds normal : jamais découpé
        haze.mkdir()
        (haze / "Haze [C# min, 150 BPM].wav").write_bytes(b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 24)
        (haze / "Haze [C# min, 150 BPM].flp").write_bytes(b"FLhd")
        (haze / "Haze remix.flp").write_bytes(b"FLhd")
        cfg = {**mpc.load_config(), "flmake": {"dossier": str(root)}}
        items = L.scan_projects(cfg)
        names = sorted(i.name for i in items)
        self.assertEqual(names, sorted(["AILES", "AILES DE TITANE", "DANSE", "VERTIGE", "grele", "NSupernova", "Haze [C# min, 150 BPM]"]))
        vert = next(i for i in items if i.name == "VERTIGE")
        self.assertEqual(vert.flp.name, "VERTIGE 0.8.flp")  # la dernière version
        self.assertEqual(vert.extra["files"], 3)
        ailes = next(i for i in items if i.name == "AILES")
        self.assertEqual([f["name"] for f in L.audio_files(ailes)], ["AILES 0.2"])  # pas les sons d'AILES DE TITANE ni le clap
        with self.assertRaises(L.LibError):
            L.rename_plan(ailes, "Nouveau nom")  # rangé avec d'autres : on ne casse rien
        self.assertNotEqual(L.folder_sig(cfg), None)
        sig1 = L.folder_sig(cfg)
        time.sleep(1.1)
        (fl / "AILES 0.3.flp").write_bytes(b"FLhd")
        self.assertNotEqual(L.folder_sig(cfg), sig1)  # un nouveau fichier : la liste sera relue


import urllib.request
import urllib.error


class WifiDirect(unittest.TestCase):
    """Même Wi-Fi : le téléphone parle au programme du PC en direct (sans ntfy.sh ni sa limite)."""
    CODE = "melofinds-" + "c" * 32

    def setUp(self):
        import mf_lan
        self.L = mf_lan
        self.d = Path(tempfile.mkdtemp(prefix="mf-wifi-"))
        mpc.P.set(self.d)
        cfg = mpc.load_config()
        inst.add_device(cfg, f"{self.CODE}.{KEY}", "Téléphone")
        mpc.save_config(cfg)
        self.hub = mf_lan.start(port=0)
        self.base = f"http://127.0.0.1:{self.hub.port}"
        self.posted = []
        self.p = mock.patch.object(mpc, "http_post", lambda url, data, timeout=15: self.posted.append(url) or b"{}")
        self.p.start()

    def tearDown(self):
        self.p.stop()
        self.L.stop()
        mpc.LOCAL_CODES.discard(self.CODE)

    def get(self, path, timeout=10):
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        try:
            with opener.open(self.base + path, timeout=timeout) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    def post(self, path, body):
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        try:
            with opener.open(urllib.request.Request(self.base + path, data=body.encode()), timeout=10) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    def test_adresses_locales_seulement(self):
        P = self.L.private
        for ip in ("192.168.1.20", "10.0.0.3", "172.20.1.1", "127.0.0.1", "::ffff:192.168.0.2"):
            self.assertTrue(P(ip), ip)
        for ip in ("8.8.8.8", "172.32.0.1", "169.254.1.1", "0.0.0.0", "pas une ip"):
            self.assertFalse(P(ip), ip)

    def test_appareil_inconnu_refuse(self):
        st, _ = self.post("/mf/melofinds-" + "d" * 32 + "/send", "{}")
        self.assertEqual(st, 403)
        st, _ = self.get("/mf/pas-un-code/recv")
        self.assertEqual(st, 404)
        self.assertFalse(any(mpc.P.inbox.glob("*.json")) if mpc.P.inbox.exists() else False)

    def test_envoi_puis_reponse_en_direct(self):
        st, body = self.post(f"/mf/{self.CODE}/send", '{"signé":1}')
        self.assertEqual(st, 200)
        evs = mpc.inbox_take()
        self.assertEqual([(e["topic"], e["message"]) for e in evs], [(self.CODE, '{"signé":1}')])
        self.assertNotIn(self.CODE, mpc.LOCAL_CODES)  # pas le site du logiciel : pas de boîte de sortie
        self.assertTrue(mpc.lan_active(self.CODE))
        self.assertTrue(mpc.reply(self.CODE, {"pong": "1", "version": "x"}))
        self.assertTrue(mpc.publish_attachment(self.CODE, b"projets", "projets.json", {"lib": 1}))
        self.assertEqual(self.posted, [])  # rien par ntfy.sh
        st, raw = self.get(f"/mf/{self.CODE}/recv?since=0&wait=0")
        d = json.loads(raw)
        self.assertEqual(st, 200)
        msgs = [json.loads(e["message"]) for e in d["ev"]]
        self.assertEqual(msgs[0]["pong"], "1")
        self.assertIn("lan", msgs[0])  # le téléphone apprend les adresses du PC
        fid = d["ev"][1]["attachment"]["lan"]
        self.assertEqual(self.get(f"/mf/{self.CODE}/file/{fid}"), (200, b"projets"))
        self.assertEqual(self.get(f"/mf/{self.CODE}/file/{'0' * 24}")[0], 404)
        st, raw = self.get(f"/mf/{self.CODE}/recv?since={d['seq']}&wait=0")
        self.assertEqual(json.loads(raw)["ev"], [])

    def test_attente_reveillee_par_une_reponse(self):
        self.hub.seen[self.CODE] = time.time()
        threading.Timer(0.3, lambda: mpc.reply(self.CODE, {"v": "abc", "ok": True})).start()
        t = time.time()
        st, raw = self.get(f"/mf/{self.CODE}/recv?since=0&wait=10", timeout=15)
        self.assertLess(time.time() - t, 5)
        self.assertEqual(json.loads(json.loads(raw)["ev"][0]["message"])["v"], "abc")

    def test_telephone_parti_repli_ntfy(self):
        self.hub.seen[self.CODE] = time.time()
        mpc.reply(self.CODE, {"v": "abc", "ok": True})
        mpc.publish_attachment(self.CODE, b"son", "son.m4a", {"aud": "x"})
        self.assertEqual(self.posted, [])
        self.assertEqual(self.L.resend_unfetched(), 0)  # pas encore
        for e in self.hub.events[self.CODE]:
            e["_at"] -= 200
        self.hub.seen[self.CODE] = 0
        self.assertEqual(self.L.resend_unfetched(), 1)  # le message repart ; le son sera redemandé
        self.assertEqual(len(self.posted), 1)
        self.assertEqual(self.L.resend_unfetched(), 0)  # une seule fois
        self.assertFalse(mpc.lan_active(self.CODE))
        mpc.reply(self.CODE, {"v": "def"})
        self.assertEqual(len(self.posted), 2)  # plus relevé en direct : ntfy.sh

    def test_morceau_de_fichier_par_le_wifi(self):
        import mf_promo_remote as PR
        part = b"morceau" * 1000
        uid = "0123456789abcdef"
        good = PR.up_sig(KEY, uid, 0, 1, hashlib.sha256(part).hexdigest())
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

        def up(sig):
            try:
                with opener.open(urllib.request.Request(f"{self.base}/mf/{self.CODE}/up/{uid}/0/1/{sig}", data=part), timeout=10) as r:
                    return r.status
            except urllib.error.HTTPError as e:
                return e.code
        self.assertEqual(up("0" * 64), 403)
        self.assertEqual(up(good), 200)
        self.assertEqual((PR.up_dir() / uid / "000.part").read_bytes(), part)

    def test_qr_code_avec_adresses(self):
        url = mpc.pairing_url(self.CODE, KEY, ["192.168.1.20:47833"])
        self.assertTrue(url.endswith(f"#pair={self.CODE}.{KEY}&lan=192.168.1.20:47833"))
        self.assertTrue(mpc.pairing_url(self.CODE, KEY).endswith(f"#pair={self.CODE}.{KEY}"))



class PromoDepuisLeTelephone(unittest.TestCase):
    """Onglet Promo du site / de l'appli : le PC fait le travail, répond en direct ou par ntfy.sh."""
    CODE = "melofinds-" + "e" * 32

    def setUp(self):
        import mf_promo as PM
        import mf_promo_remote as PR
        self.PM, self.PR = PM, PR
        self.d = Path(tempfile.mkdtemp(prefix="mf-promo-tel-"))
        mpc.P.set(self.d)
        cfg = mpc.load_config()
        inst.add_device(cfg, f"{self.CODE}.{KEY}", "Téléphone")
        cfg["dossier"] = str(self.d / "Projets")
        mpc.save_config(cfg)
        self.replies, self.files = [], []
        self.p1 = mock.patch.object(mpc, "reply", lambda code, payload, timeout=15: self.replies.append(payload) or True)
        self.p2 = mock.patch.object(mpc, "publish_attachment", lambda code, data, name, meta, timeout=60: self.files.append((name, meta, data)) or True)
        self.p1.start()
        self.p2.start()

    def tearDown(self):
        self.p1.stop()
        self.p2.stop()

    def test_paroles_collees_alignees(self):
        PM = self.PM
        heard = [{"w": w, "s": i * 0.4, "e": i * 0.4 + 0.3} for i, w in enumerate("elle veut que j'la capte sous la lune on fais des billets".split())]
        text = "[Couplet]\nOuais ouais\nElle veut que j'la capte, sous la lune\nOn fait des billets, on compte jamais\nLe reste c'est pour plus tard"
        words, q = PM.align_text(heard, text)
        self.assertEqual([w["w"] for w in words], "Elle veut que j'la capte, sous la lune On fait des billets,".split())
        self.assertGreater(q, 0.9)
        self.assertEqual(words[8]["s"], 3.2)  # « On » : au moment où il est dit
        lines = PM.lines_from_words(words)
        self.assertFalse(any("lune On" in ln["t"] for ln in lines))  # une ligne de ton texte ne déborde jamais sur l'autre
        # un mot raté par Whisper : placé entre ses voisins
        heard2 = [w for w in heard if w["w"] != "sous"]
        words2, _ = PM.align_text(heard2, text)
        sous = next(w for w in words2 if w["w"] == "sous")
        self.assertTrue(1.9 <= sous["s"] <= 2.4)
        self.assertEqual(PM.align_text(heard, "rien à voir du tout avec ce morceau")[1] < 0.3, True)
        # bords mal compris (« Et » pour « elle ») : tes mots gardés
        h = [{"w": w, "s": 1 + i * 0.3, "e": 1.25 + i * 0.3} for i, w in enumerate("et veut que je reste avec elle tous les soirs qui vont me".split())]
        ws, _ = PM.align_text(h, "elle veut que je reste avec elle tous les soirs jusqu au matin\nle refrain après")
        self.assertEqual(ws[0]["w"], "elle")
        self.assertEqual([w["w"] for w in ws[-3:]], ["jusqu", "au", "matin"])
        self.assertNotIn("refrain", [w["w"] for w in ws])
        h2 = [{"w": w, "s": 1.3 + i * 0.3, "e": 1.55 + i * 0.3} for i, w in enumerate("veut que je reste avec".split())]
        ws2, _ = PM.align_text(h2, "elle veut que je reste avec\nautre chose")
        self.assertEqual(ws2[0]["w"], "elle")  # début de ligne pas entendu : gardé, juste avant
        self.assertTrue(0.9 <= ws2[0]["s"] < 1.3)
        h3 = [dict(w, s=w["s"] - 1.25, e=w["e"] - 1.25) for w in h2]
        self.assertEqual(PM.align_text(h3, "elle veut que je reste avec")[0][0]["w"], "veut")  # pas la place : extrait coupé

    def test_paroles_toujours_placees(self):
        """« Les paroles ne correspondent pas » n'arrive plus : mal entendues → réparties sur la voix."""
        PM = self.PM
        text = "J'suis dans la zone avec mes gars on fait des sous\nJ'compte les billets j'oublie pas d'où j'viens"
        heard = [{"w": w, "s": 3 + i * 0.6, "e": 3.4 + i * 0.6} for i, w in enumerate("yeah oh han musique merci".split())]
        words, info = PM.place_text(heard, text, 15)
        self.assertEqual(info["mode"], "reparti")
        self.assertEqual(len(words), 18)
        self.assertTrue(words[0]["s"] >= 3 and words[-1]["e"] <= 15)
        self.assertTrue(all(b["s"] >= a["s"] for a, b in zip(words, words[1:])))
        good = [{"w": w, "s": 1 + i * 0.3, "e": 1.25 + i * 0.3} for i, w in enumerate("je suis dans la zone avec mes gars on fait des sous".split())]
        self.assertEqual(PM.place_text(good, text, 15)[1]["mode"], "aligne")
        self.assertGreaterEqual(PM._sim("sa", "ca"), 0.6)  # « sa » / « ça »

    def test_commandes_autorisees_seulement(self):
        r = self.PR.PromoRemote()
        with self.assertRaises(self.PM.PromoError):
            r.handle(self.CODE, "a1b2c3d4", "pick", {})
        with self.assertRaises(self.PM.PromoError):
            r.handle(self.CODE, "a1b2c3d4", "reveal", {})
        r.handle(self.CODE, "a1b2c3d4", "hello", {})
        self.assertEqual(self.replies[-1]["pr"], "a1b2c3d4")
        self.assertTrue(self.replies[-1]["r"]["remote"])

    def test_que_fait_le_pc(self):
        """« Que fait le PC ? » (page du logiciel) : état, fin du journal ; « Débloquer » pose le signal."""
        svc = self.PM.Service()
        mpc.log("Téléchargement (Test) : prod test")
        mpc.P.progress.write_text(json.dumps({"t": "prod test", "stage": "download", "pct": 42}), encoding="utf-8")
        r = svc.call("status", {}, lambda *a: None)
        self.assertEqual(r["progress"]["stage"], "download")
        self.assertTrue(any("prod test" in x for x in r["log"]))
        self.assertTrue(svc.call("unblock", {}, lambda *a: None))
        self.assertTrue((mpc.P.base / "debloquer").exists())
        p = svc.call("pairwin", {}, lambda *a: None)
        self.assertTrue(any(d["code"] == p["code"] for d in mpc.load_config()["devices"]))

    def test_grosse_reponse_en_piece_jointe(self):
        r = self.PR.PromoRemote()
        r.answer(self.CODE, "a1b2c3d4", {"x": "y" * 5000})
        self.assertEqual(self.replies, [])
        name, meta, data = self.files[-1]
        self.assertEqual(meta, {"pr": "a1b2c3d4", "att": 1})
        self.assertEqual(json.loads(data)["r"]["x"], "y" * 5000)

    def test_fichier_du_telephone_signe(self):
        PR = self.PR
        data = (b"RIFF" + b"\0" * 4 + b"WAVE") * 1000
        uid, of = "0123456789abcdef", 2
        halves = [data[:7000], data[7000:]]
        for i, part in enumerate(halves):
            dg = hashlib.sha256(part).hexdigest()
            with self.assertRaises(ValueError):  # mauvaise signature
                PR.save_part(KEY, uid, i, of, "0" * 64, part)
            self.assertTrue(PR.save_part(KEY, uid, i, of, PR.up_sig(KEY, uid, i, of, dg), part))
        with mock.patch.object(PR, "_probe_kind", lambda p: "audio"):
            with self.assertRaises(self.PM.PromoError):
                PR.assemble(uid, of, "son.exe", "audio", wait=0)  # pas un son
            out = PR.assemble(uid, of, "Mon son.wav", "audio", wait=0)
        self.assertEqual(out.read_bytes(), data)
        self.assertEqual(out.suffix, ".wav")
        with mock.patch.object(PR, "_probe_kind", lambda p: None):
            for i, part in enumerate(halves):
                PR.save_part(KEY, "fedcba9876543210", i, of, PR.up_sig(KEY, "fedcba9876543210", i, of, hashlib.sha256(part).hexdigest()), part)
            with self.assertRaises(self.PM.PromoError):  # contenu pas lisible : refusé, effacé
                PR.assemble("fedcba9876543210", of, "faux.wav", "audio", wait=0)
        with self.assertRaises(self.PM.PromoError):  # morceau manquant
            PR.assemble("aaaaaaaaaaaaaaaa", 1, "x.wav", "audio", wait=0)

    def test_fichier_envoye_au_telephone_en_morceaux(self):
        PR = self.PR
        f = self.d / "promo.mp4"
        f.write_bytes(os.urandom(4_500_000))
        with mock.patch.object(mpc, "lan_active", lambda code: False):
            PR.PromoRemote().send_media(self.CODE, "a1b2c3d4", f)
        parts = [(m, d) for _, m, d in self.files if m.get("prf") == "a1b2c3d4"]
        self.assertEqual([m["i"] for m, _ in parts], [0, 1, 2])  # 1,9 Mo par morceau (ntfy.sh)
        self.assertEqual(b"".join(d for _, d in parts), f.read_bytes())
        self.assertEqual(self.replies[-1]["r"]["of"], 3)
        self.files.clear()
        with mock.patch.object(mpc, "lan_active", lambda code: True):
            PR.PromoRemote().send_media(self.CODE, "b1b2c3d4", f)
        self.assertEqual(len(self.files), 1)  # Wi-Fi : un seul gros morceau
        big = self.d / "gros.wav"
        big.write_bytes(b"\0" * 9_000_000)
        with mock.patch.object(mpc, "lan_active", lambda code: False), self.assertRaises(self.PM.PromoError):
            PR.PromoRemote().send_media(self.CODE, "c1b2c3d4", big)  # sans Wi-Fi : trop gros

    def test_le_programme_en_ligne_route_la_commande(self):
        r = W.Remote(mpc.load_state())
        got = []
        with mock.patch.object(self.PR.PromoRemote, "request", lambda self_, code, msg: got.append((code, msg["c"]))):
            r.command(self.CODE, {"cmd": "promo", "id": "a1b2c3d4", "c": "hello", "a": {}}, mpc.load_config())
        self.assertEqual(got, [(self.CODE, "hello")])


@unittest.skipUnless(importlib.util.find_spec("numpy"), "numpy absent")
class FondGenere(unittest.TestCase):
    """Fond Promo en formules (pas d'IA) : suit les basses et les coups du son, et reste identique au site."""

    def setUp(self):
        import numpy as np
        import mf_gen as G
        self.np, self.G = np, G
        sr, t = G.SR, np.arange(G.SR * 4) / G.SR
        kick = np.sin(2 * np.pi * 60 * t) * np.exp(-12 * np.mod(t, 0.5))  # un coup toutes les 0,5 s
        self.feats = G.features(0.6 * kick + 0.02 * np.sin(2 * np.pi * 3000 * t))

    def test_mesures_suivent_le_beat(self):
        f = self.feats
        self.assertEqual(len(f), 4 * self.G.FPS)
        coups = [i for i in range(1, len(f)) if f[i]["beat"] > 0.5 and f[i - 1]["beat"] <= 0.5]
        self.assertGreaterEqual(len(coups), 6)
        self.assertTrue(all(abs((b - a) / self.G.FPS - 0.5) < 0.07 for a, b in zip(coups, coups[1:])))
        self.assertTrue(all(b["phase"] > a["phase"] for a, b in zip(f, f[1:])))  # avance toujours
        self.assertTrue(all(0 <= x[k] <= 1 for x in f for k in ("b", "m", "h", "beat")))

    def test_images_bougent_et_tous_les_styles(self):
        G, np = self.G, self.np
        for style in G.STYLES:
            for pal in G.PALETTES:
                a = G.frame(style, pal, self.feats[10], 36, 64)
                self.assertEqual(a.shape, (64, 36, 3))
                self.assertEqual(a.dtype, np.uint8)
            b = G.frame(style, "neon", self.feats[70], 36, 64)
            self.assertGreater(np.abs(G.frame(style, "neon", self.feats[10], 36, 64).astype(int) - b).mean(), 1, style)
        coup = max(self.feats, key=lambda x: x["beat"])
        calme = min(self.feats, key=lambda x: x["b"] + x["beat"])
        self.assertGreater(G.frame("aurore", "feu", coup, 36, 64).mean(), G.frame("aurore", "feu", calme, 36, 64).mean())
        png = G.png(G.frame("tunnel", "ocean", self.feats[5], 20, 30))
        self.assertTrue(png.startswith(b"\x89PNG\r\n\x1a\n"))

    def test_fond_refuse_les_reglages_inconnus(self):
        import mf_promo as PM
        self.assertEqual(PM._gen_arg({"style": "tunnel", "palette": "feu"}), {"style": "tunnel", "palette": "feu"})
        for bad in ({"style": "../x", "palette": "feu"}, {"style": "tunnel", "palette": "rose"}, "tunnel", None):
            self.assertIsNone(PM._gen_arg(bad))


class ExtraitPrecis(unittest.TestCase):
    """Choix de l'extrait à la milliseconde : même calcul que le site (fixture), paroles décalées, forme d'onde."""

    def test_meme_calcul_que_le_site(self):
        import mf_trim as TR
        fx = json.loads((Path(__file__).resolve().parent.parent / "test" / "fixtures" / "trim.json").read_text(encoding="utf-8"))
        for c in fx["clamp"]:
            self.assertEqual(TR.clamp(*c["in"]), c["out"], c["in"])
        for t, txt in fx["fmt"]:
            self.assertEqual(TR.fmt(t), txt)

    def test_temps_ecrits(self):
        import mf_trim as TR
        self.assertEqual(TR.parse("1:23.046"), 83.046)
        self.assertEqual(TR.parse("1:23,5"), 83.5)
        self.assertEqual(TR.parse("83.046"), 83.046)
        self.assertIsNone(TR.parse("1:75"))
        self.assertIsNone(TR.parse("abc"))
        self.assertEqual(TR.parse(TR.fmt(12.345)), 12.345)
        self.assertEqual(TR.clamp(10, 10.2, 200, "end"), {"start": 10, "end": 11, "dur": 1})
        self.assertEqual(TR.clamp(29.8, 30, 200, "start"), {"start": 29, "end": 30, "dur": 1})

    def test_paroles_suivent_le_debut(self):
        import mf_trim as TR
        ls = [{"t": "a", "s": 0.2, "e": 1.5}, {"t": "b", "s": 1.5, "e": 4}, {"t": "c", "s": 9.5, "e": 10}]
        self.assertEqual(TR.shift_lines(ls, 1, 8), [{"t": "a", "s": 0, "e": 0.5}, {"t": "b", "s": 0.5, "e": 3}])
        self.assertEqual(TR.shift_lines(ls, -0.5, 10), [{"t": "a", "s": 0.7, "e": 2}, {"t": "b", "s": 2, "e": 4.5}])

    def test_pas_de_ligne_qui_flashe_au_cut(self):
        import mf_promo as PM
        import mf_trim as TR
        ls = [{"t": "a", "s": 0.2, "e": 2.3}, {"t": "b", "s": 2.3, "e": 3.4}, {"t": "c", "s": 3.4, "e": 4.5}]
        # fin à 3,6 s : « c » n'aurait que 0,2 s → retirée, « b » reste jusqu'au cut
        self.assertEqual(TR.shift_lines(ls, 0, 3.6, fit=True), [{"t": "a", "s": 0.2, "e": 2.3}, {"t": "b", "s": 2.3, "e": 3.6}])
        self.assertEqual(TR.shift_lines(ls, 2.0, 2.4, fit=True), [{"t": "b", "s": 0.3, "e": 1.4}, {"t": "c", "s": 1.4, "e": 2.4}])
        self.assertEqual(len(TR.fit_lines(ls, 4.0)), 3)
        self.assertEqual(PM.clean_lines(ls, 3.6), [{"t": "a", "s": 0.2, "e": 2.3}, {"t": "b", "s": 2.3, "e": 3.6}])  # au rendu aussi
        W = lambda t, s0: [{"w": w, "s": round(s0 + i * .22, 2), "e": round(s0 + i * .22 + .2, 2), "g": 0} for i, w in enumerate(t.split())]
        words = W("je roule la nuit dans la ville", .5) + W("personne me connait", 2.3) + W("mais demain ils sauront", 3.4)
        cut = PM.lines_from_words(words, "court", end=3.55)
        self.assertEqual([x["t"] for x in cut], ["je roule la nuit", "dans la ville", "personne me connait"])
        self.assertEqual(cut[-1]["e"], 3.55)

    def test_forme_d_onde(self):
        import array
        import mf_trim as TR
        sm = array.array("h", [0] * 800)
        sm[100], sm[700] = -16000, 8000
        self.assertEqual(TR.peaks(sm, 100, 0, 8, 4), [1, 0, 0, 0.5])
        self.assertEqual(TR.peaks(sm, 100, 1, 2, 2), [1, 0])


class TexteGeant(unittest.TestCase):
    """Texte géant adaptatif : même plan que le site (fixture), vidéo ASS, polices lues sans rien installer."""

    def setUp(self):
        import mf_kinetic as K
        import mf_promo as PM
        self.K, self.PM = K, PM

    def test_meme_plan_que_le_site(self):
        K = self.K
        fx = json.loads((Path(__file__).resolve().parent.parent / "test" / "fixtures" / "kinetic.json").read_text(encoding="utf-8"))
        meas = lambda w: round(0.42 * len(w) + 0.03 * (sum(map(ord, w)) % 7), 4)
        for c in fx["cases"]:
            p = K.plan(fx["lines"], "Anton", meas, c["layout"], c["pos"], 1.1, "upper", c["ink"], c["accent"], c["adapt"], fx["feats"])
            self.assertEqual(len(p), len(c["plan"]))
            for q, r in zip(p, c["plan"]):
                self.assertEqual(list(q["col"]), r["col"])
                for k in ("t0", "t1", "x", "y", "em", "dx", "split", "sc", "alpha", "w0", "w1"):
                    self.assertAlmostEqual(q[k], r[k], places=2)

    def test_marge_et_petite_taille_meme_plan_que_le_site(self):
        K = self.K
        root = Path(__file__).resolve().parent.parent / "test" / "fixtures"
        fx = json.loads((root / "kinetic.json").read_text(encoding="utf-8"))
        fm = json.loads((root / "kinetic-marge.json").read_text(encoding="utf-8"))
        meas = lambda w: round(0.42 * len(w) + 0.03 * (sum(map(ord, w)) % 7), 4)
        for c in fm["cases"]:
            p = K.plan(fx["lines"], "Anton", meas, c["layout"], c["pos"], c["scale"], "upper", "blanc", "aucune", False, None, marge=c["marge"])
            self.assertEqual(len(p), len(c["plan"]))
            for q, r in zip(p, c["plan"]):
                self.assertEqual(q["w"], r["w"])
                for k in ("t0", "t1", "x", "y", "em"):
                    self.assertAlmostEqual(q[k], r[k], places=2)
        self.assertEqual(self.PM.clean_kin({"marge": "0.42"})["marge"], 0.4)
        self.assertEqual(self.PM.clean_kin({"marge": 9})["marge"], 1.0)
        ass = self.PM.make_ass([{"t": "Je roule la nuit", "s": 0, "e": 2}], kin={"layout": "classique", "marge": 1})
        self.assertIn(",340,340,", ass)  # sous-titres : marge gauche / droite du style
        for pos, y in (("milhaut", 660), ("milbas", 1260)):  # milieu haut / bas : sous-titres placés au px
            ass = self.PM.make_ass([{"t": "Je roule la nuit", "s": 0, "e": 2}], pos=pos, fx="aucune", kin={"layout": "classique"})
            self.assertIn("{\\AN5\\POS(540,%d)}JE ROULE" % y, ass.upper())
        self.assertEqual(list(self.K.POS), ["haut", "milhaut", "centre", "milbas", "bas"])

    def test_animations_sur_le_texte_geant(self):
        PM = self.PM
        L = [{"t": "Je roule la nuit", "s": 0, "e": 2}]
        kin = {"layout": "empile"}
        ev = lambda fx: [x for x in PM.make_ass(L, style="impact", fx=fx, kin=kin).splitlines() if x.startswith("Dialogue")]
        plain = ev("aucune")
        self.assertFalse(any("\\blur" in x or "\\1a" in x for x in plain))
        self.assertTrue(any("\\blur" in x for x in ev("gothique")))  # mise au point : chaque mot sort du flou
        self.assertTrue(any("\\1a&H" in x for x in ev("fondu")))  # fondu : chaque mot arrive en fondu
        self.assertTrue(any("{\\alpha&HFF&}" in x for x in ev("arcade")))  # machine : lettre par lettre
        self.assertTrue(any("\\fscx1" in x for x in ev("choc")))  # choc : arrive plus gros
        self.assertGreater(len(ev("fondu")), len(plain))

    def test_deformations_comme_le_site(self):
        import mf_textfx as T
        fx = json.loads((Path(__file__).resolve().parent.parent / "test" / "fixtures" / "warp.json").read_text(encoding="utf-8"))
        self.assertEqual({c["warp"] for c in fx}, set(T.WARPS))
        for c in fx:
            for k, want in c["frames"]:
                self.assertEqual(json.loads(json.dumps(T.warp(c["warp"], k, c["seed"]))), want, (c["warp"], k))

    def test_deformations_dans_la_video(self):
        PM = self.PM
        L = [{"t": "Je roule la nuit", "s": 0, "e": 2}]
        plain = PM.make_ass(L, style="impact", fx="aucune")
        self.assertNotIn("\\clip", plain)
        sig = PM.make_ass(L, style="impact", fx="aucune", warp="signal")
        self.assertIn("\\alpha&H", sig)  # no signal : lignes de balayage à demi effacées
        enc = [x for x in PM.make_ass(L, style="impact", fx="aucune", warp="encre").splitlines() if "\\fscy1" in x and "\\fscy100" not in x]
        self.assertTrue(enc)  # l'encre coule (colonnes étirées vers le bas)
        geant = PM.make_ass(L, style="impact", fx="aucune", warp="signal", kin={"layout": "empile"})
        self.assertIn("\\1a&H", geant)  # aussi sur le texte géant
        for w in ("tranches", "onde", "pics", "vague", "coupure", "signal", "encre", "epines", "biais", "etire"):
            a = PM.make_ass(L, style="impact", fx="pop", warp=w)
            self.assertIn("\\clip(", a, w)  # le texte est découpé en morceaux
            ev = [x for x in a.splitlines() if x.startswith("Dialogue")]
            self.assertGreater(len(ev), 3, w)
            if w == "pics":
                self.assertTrue(re.search(r"\\fscy(1[5-9]\d|2\d\d)", a), w)  # vraies lettres étirées en pics
            if w == "vague":
                self.assertTrue(re.search(r"\\fscy12\d", a) and re.search(r"\\fscy[7-8]\d\\", a), w)  # grandit et rétrécit
        self.assertEqual(PM.clean_preset({"warp": "pics"})["warp"], "pics")
        self.assertEqual(PM.clean_preset({"warp": "../x"})["warp"], "aucune")

    def test_deformations_sur_le_texte_geant(self):
        PM, K = self.PM, self.K
        lines = [{"t": "Pour me consoler j'me", "s": 0.2, "e": 2.0, "wo": [0, 0.35, 0.6, 1.2]}, {"t": "vacances", "s": 2.0, "e": 3.0}]
        kin = {"layout": "empile", "ink": "blanc", "accent": "rouge"}
        self.assertNotIn("\\clip", PM.make_ass(lines, "impact", kin=kin))
        for w in ("tranches", "onde", "pics", "vague"):
            a = PM.make_ass(lines, "impact", kin=kin, warp=w)
            self.assertIn("\\clip(", a, w)
            ev = [x for x in a.splitlines() if x.startswith("Dialogue")]
            self.assertGreater(len(ev), 20, w)  # le texte bouge vraiment, image par image
            if w == "pics":
                self.assertTrue(re.search(r"\\fscy(1[5-9]\d|2\d\d)", a), w)
            if w == "vague":
                self.assertTrue(re.search(r"\\fscy12\d", a) and re.search(r"\\fscy[7-8]\d\\", a), w)
        # même calcul que le site : déformation de la ligne en cours, zone des mots affichés
        plan_ = K.plan(lines, "Anton", lambda w: len(w) * 0.5, "empile", "centre", 1.0, "upper", "blanc", "rouge", False, None)
        self.assertIsNone(K.warp_at(plan_, lines, "aucune", 1.0, "Anton"))
        self.assertIsNone(K.warp_at(plan_, lines, "pics", 5.0, "Anton"))  # rien à l'écran
        w, (x0, x1, y0, y1), ay = K.warp_at(plan_, lines, "pics", 1.0, "Anton")
        self.assertIn("cols", w)
        self.assertTrue(x0 < 100 and x1 > 1000 and y0 < ay < y1)

    def test_toutes_les_polices_mesurees(self):
        PM, K = self.PM, self.K
        self.assertGreaterEqual(len(PM.STYLES), 70)
        for k, v in PM.STYLES.items():
            self.assertIn(v["cat"], PM.STYLE_CATS, k)
            self.assertIn(v["font"], PM.FONT_EM, k)
            self.assertIn(v["font"], K.FONT_CAP, k)
            self.assertIn(v["font"], K.FONT_DESC, k)
            self.assertTrue(v["file"].endswith(".ttf") and "/" not in v["file"], k)
        for cat in PM.STYLE_CATS:
            self.assertGreaterEqual(sum(v["cat"] == cat for v in PM.STYLES.values()), 6, cat)
        self.assertEqual(len(set(PM.FONT_FILES.values())), len(PM.FONT_FILES))
        self.assertIn("Rubik+Glitch+Pop", PM.FONTS_CSS)

    def test_aucun_plan_qui_flashe(self):
        K = self.K
        words = "J'ENCHAÎNE LES PHRASES VITE VITE PERSONNE ME RATTRAPE".split()
        sh = K.shots(words, [round(i * 0.16, 2) for i in range(len(words))], 1.6, lambda ix: True)
        self.assertTrue(all(q["t1"] - q["t0"] >= K.SHOT_MIN - 1e-6 for q in sh), sh)
        self.assertEqual([j for q in sh for j in q["ix"]], list(range(len(words))))

    def test_ass_geant_couleurs_et_beats(self):
        PM = self.PM
        lines = [{"t": "Pour me consoler j'me", "s": 0.2, "e": 2.0, "wo": [0, 0.35, 0.6, 1.2]}, {"t": "vacances", "s": 2.0, "e": 3.0}]
        feats = [{"b": 0.5, "m": 0.3, "h": 0.2, "beat": max(0.0, 1 - (k % 15) / 6), "phase": 0} for k in range(100)]
        calm = PM.make_ass(lines, "impact", fx="aucune", kin={"layout": "empile", "ink": "blanc", "accent": "rouge"})
        ev = [x for x in calm.splitlines() if x.startswith("Dialogue")]
        self.assertEqual(len(ev), 5)  # un mot = un événement (rien ne bouge sans « Suit le son »)
        self.assertTrue(any("\\1c&H2014D6&" in x and "CONSOLER" in x for x in ev))  # le mot fort en rouge
        # « POUR » (0,35 s seul) aurait flashé : il reste dans le plan de « me consoler », chaque mot arrive à son moment
        self.assertEqual([x.split(",")[1] for x in ev[:4]], ["0:00:00.20", "0:00:00.55", "0:00:00.80", "0:00:01.40"])
        self.assertTrue(all(x.split(",")[2] == "0:00:02.00" for x in ev[:4]))
        live = PM.make_ass(lines, "impact", fx="aucune", kin={"layout": "mot", "ink": "noir", "accent": "aucune", "adapt": True}, feats=feats)
        lev = [x for x in live.splitlines() if x.startswith("Dialogue")]
        self.assertGreater(len(lev), 10)  # pulsation au rythme des coups
        self.assertTrue(all("\\1c&H0C0C0C&" in x for x in lev if x.startswith("Dialogue: 2")))  # jamais de flash de couleur
        self.assertNotIn("\\alpha", live)  # jamais de clignotement
        # sous-titres classiques en noir : contour blanc
        self.assertIn("Style: Promo,Anton,151,&H000C0C0C,&H00FFFFFF,&H00FFFFFF", PM.make_ass(lines, kin={"ink": "noir"}))

    def test_suit_le_son_sans_hasard(self):
        K = self.K
        fx = json.loads((Path(__file__).resolve().parent.parent / "test" / "fixtures" / "kinetic.json").read_text(encoding="utf-8"))
        self.assertEqual(K.hits(fx["feats"]), fx["hits"])
        self.assertEqual(K.hits([{"beat": 0.0}] * 50), [])  # pas de coup : rien ne bouge
        big = [h for h in fx["hits"] if h[2] == 2]
        self.assertTrue(all(b[0] - a[0] >= 45 for a, b in zip(big, big[1:])))  # gros coups espacés (1,5 s)

    def test_elisions_jamais_coupees(self):
        K, PM = self.K, self.PM
        self.assertEqual([w for w, _ in K.tokens("J' m'arrêterais pas qu' un soir")], ["J'm'arrêterais", "pas", "qu'un", "soir"])
        ass = PM.make_ass([{"t": "j' m'arrêterais là", "s": 0, "e": 2}], "impact", kin={"layout": "empile"})
        self.assertIn("J'M'ARRÊTERAIS", ass)
        self.assertIn("J'M'ARRÊTERAIS LÀ", PM.make_ass([{"t": "j' m'arrêterais là", "s": 0, "e": 2}], "impact", fx="aucune"))

    def test_back_pas_entendue_apres_la_phrase(self):
        sung = [("je", 1.0), ("fais", 1.25), ("des", 1.5), ("sons", 1.75), ("jusqu'au", 2.1), ("matin", 2.6), ("elle", 5.0), ("veut", 5.3),
                ("que", 5.6), ("je", 5.8), ("reste", 6.0), ("tous", 7.5), ("les", 7.8), ("soirs", 8.0)]
        heard = [{"w": w, "s": s, "e": s + 0.22, "g": 0} for w, s in sung]
        r = self.PM.place_text(heard, "Je fais des sons jusqu'au matin (au matin)\nElle veut que je reste (ouais)\nTous les soirs", 10)
        ws = r[0] if isinstance(r, tuple) else r["words"]
        at = {w["w"]: w["s"] for w in ws}
        self.assertEqual(at["(au"], 3.32)  # même moment que sur le téléphone (avant : collée à « matin »)
        self.assertEqual(at["(ouais)"], 6.54)
        self.assertEqual((at["Elle"], at["Tous"]), (5.0, 7.5))

    def test_reglages_inconnus_ignores(self):
        self.assertEqual(self.PM.clean_kin({"layout": "x", "ink": "rose", "accent": "<b>", "adapt": 1}),
                         {"layout": "classique", "ink": "blanc", "accent": "aucune", "adapt": True, "bord": 1.0, "marge": 0.0})
        self.assertEqual(self.PM.clean_kin(None)["layout"], "classique")

    def test_moments_des_mots_gardes(self):
        PM = self.PM
        ws = [{"w": w, "s": 1 + i * 0.3, "e": 1.2 + i * 0.3, "g": 0} for i, w in enumerate("je suis là ce soir".split())]
        lines = PM.lines_from_words(ws, "court")
        self.assertTrue(all(len(x["wo"]) == len(x["t"].split()) for x in lines))
        c = PM.clean_lines([{"t": "a b", "s": 1, "e": 2, "wo": [0, 0.4]}, {"t": "c d", "s": 2, "e": 3, "wo": [0]}])
        self.assertEqual(c[0]["wo"], [0, 0.4])
        self.assertNotIn("wo", c[1])  # pas le bon nombre de mots : réparti selon les syllabes

    def test_largeur_lue_dans_la_police(self):
        import struct
        K = self.K
        f = Path(tempfile.mkdtemp()) / "mini.ttf"
        # police minimale : head, hhea, hmtx, cmap (format 4 : A→1, B→2)
        upm = 1000
        head = b"\0" * 18 + struct.pack(">H", upm) + b"\0" * 34
        hhea = b"\0" * 34 + struct.pack(">H", 3)
        hmtx = struct.pack(">HhHhHh", 500, 0, 600, 0, 700, 0)
        seg = struct.pack(">16H", 4, 32, 0, 4, 4, 1, 0, 0x42, 0xFFFF, 0, 0x41, 0xFFFF, (1 - 0x41) & 0xFFFF, 1, 0, 0)
        cmap = struct.pack(">HHHHI", 0, 1, 3, 1, 12) + seg
        tabs = [(b"cmap", cmap), (b"head", head), (b"hhea", hhea), (b"hmtx", hmtx)]
        off = 12 + 16 * len(tabs)
        dirs, body = b"", b""
        for tag, data in tabs:
            dirs += struct.pack(">4sIII", tag, 0, off + len(body), len(data))
            body += data
        f.write_bytes(struct.pack(">IHHHH", 0x10000, len(tabs), 0, 0, 0) + dirs + body)
        m = K.measurer(f)
        self.assertAlmostEqual(m("AB"), 1.3)
        self.assertAlmostEqual(m("Z"), 0.5)  # lettre absente : glyphe vide
        self.assertAlmostEqual(K.measurer(Path("absente.ttf"))("abcd"), 2.2)  # sans police : estimation


class PolicesEtAnimations(unittest.TestCase):
    """Polices rap / graffiti / arcade / glitch / gothique / rock / futur + animations des paroles."""

    def setUp(self):
        import mf_promo as PM
        import mf_textfx as T
        self.PM, self.T = PM, T

    def test_polices_libres_toutes_telechargees_et_identiques_au_site(self):
        PM = self.PM
        self.assertGreaterEqual(len(PM.STYLES), 20)
        self.assertEqual({v["cat"] for v in PM.STYLES.values()}, set(PM.STYLE_CATS))
        for k, v in PM.STYLES.items():
            self.assertIn("family=" + v["font"].replace(" ", "+"), PM.FONTS_CSS, k)
            self.assertTrue(v["file"].endswith(".ttf") and "/" not in v["file"] and "\\" not in v["file"], k)
            self.assertEqual(v["size"], round(v["px"] * v["em"]), k)
        # le site (artifact/app.js) a la même liste : même police, même taille de lettres
        js = (Path(__file__).resolve().parent.parent / "artifact" / "app.js").read_text(encoding="utf-8")
        got = {k: v for k, v in re.findall(r"^  (\w+): \{ label: '[^']+', cat: '\w+', font: '([^']+)', weight: \d+, px: \d+,", js, re.M)}
        self.assertEqual(got, {k: v["font"] for k, v in PM.STYLES.items()})
        px = {k: int(v) for k, v in re.findall(r"^  (\w+): \{ label: '[^']+', cat: '\w+', font: '[^']+', weight: \d+, px: (\d+),", js, re.M)}
        self.assertEqual(px, {k: v["px"] for k, v in PM.STYLES.items()})

    def test_animations_en_sous_titres(self):
        PM, T = self.PM, self.T
        lines = [{"t": "Vert vert {vert}", "s": 0.5, "e": 2.5}, {"t": "on fait des sous", "s": 2.5, "e": 4.0}]
        for fx in T.FX:
            ass = PM.make_ass(lines, "glitch", "bas", 1.0, fx)
            ev = [ln for ln in ass.splitlines() if ln.startswith("Dialogue:")]
            self.assertTrue(ev, fx)
            self.assertFalse(any("{vert}" in e for e in ev), fx)  # accolades du texte jamais prises pour des balises
            ends = [e.split(",")[2] for e in ev]
            self.assertTrue(all(e <= "0:00:04.00" for e in ends), fx)
        arc = PM.make_ass(lines, "arcade", "centre", 1.0, "arcade")
        self.assertRegex(arc, r"V\{\\alpha&H[0-9A-F]{2}&\}E\{\\alpha&HFF&\}RT")  # machine : lettre par lettre, en fondu
        cas = PM.make_ass(lines, "impact", "centre", 1.0, "cascade")
        self.assertIn(r"VERT {\alpha&H", cas)  # mot à mot : le 2e mot arrive en fondu
        self.assertIn(r"{\alpha&HFF&} VERT", cas)
        g = PM.make_ass(lines, "impact", "centre", 1.0, "glitch")
        self.assertIn(r"\1c&H5A40EB&", g)  # dédoublement discret (couleurs adoucies)
        self.assertIn(r"\1c&HEBC840&", g)
        self.assertNotIn(r"\1c&H3C00FF&", g)
        z = [e for e in PM.make_ass([{"t": "J'compte les billets dans la caisse avant que le soleil se lève", "s": 0, "e": 2}],
                                    "impact", "centre", 1.0, "zoom").splitlines() if e.startswith("Dialogue: 2,")]
        self.assertTrue(all(r"\q2" in e and r"\N" in e for e in z))  # grossit sans changer de coupures (pas de saut)
        self.assertEqual(len({e.split("}", 1)[1] for e in z}), 1)
        self.assertNotIn(r"\q2", PM.make_ass(lines, "impact", "centre", 1.0, "fondu"))
        n = PM.make_ass(lines, "neon", "centre", 1.0, "neon")
        self.assertIn(r"\blur10", n)  # lueur douce
        self.assertIn("Style: Promo,Orbitron ExtraBold,", PM.make_ass(lines, "futur"))
        self.assertIn("Style: Promo,Anton,151,", PM.make_ass(lines, "impact", fx="aucune"))
        self.assertIn("Style: Promo,Anton,", PM.make_ass(lines, "inconnu", fx="inconnu"))

    def test_hasard_fixe(self):
        T = self.T
        self.assertEqual(T.seed_of("Vert vert vert é", 3), 3726022142)  # même nombre que le site (textfx.js)
        self.assertEqual([T.state("tremble", k, 2, 10, 7) for k in range(10)], [T.state("tremble", k, 2, 10, 7) for k in range(10)])

    def test_memes_animations_que_le_site(self):
        T = self.T
        fx = json.loads((Path(__file__).resolve().parent.parent / "test" / "fixtures" / "textfx.json").read_text(encoding="utf-8"))
        self.assertEqual({c["fx"] for c in fx}, set(T.FX))
        for c in fx:
            for k, want in enumerate(c["states"]):
                self.assertEqual(json.loads(json.dumps(T.state(c["fx"], k, c["d"], len(c["text"]), c["seed"], c["text"]))), want)


class ParolesBacksEtDebut(unittest.TestCase):
    """Le début n'est plus sauté, et les backs (écrites ou non dans ton texte) ne cassent rien."""

    def setUp(self):
        import mf_promo as PM
        self.PM = PM

    @staticmethod
    def heard(text, t0, step=0.35):
        return [{"w": w, "s": round(t0 + i * step, 2), "e": round(t0 + i * step + 0.28, 2), "g": 0} for i, w in enumerate(text.split())]

    def test_backs_entre_parentheses_gardees_titres_ignores(self):
        ws = self.PM.text_words("[Couplet 1]\n(Ouais, j'arrive)\n(x2)\n(Refrain)\nJ'compte les billets (billets)")
        self.assertEqual([w["w"] for w in ws], ["(Ouais,", "j'arrive)", "J'compte", "les", "billets", "(billets)"])
        self.assertEqual([bool(w["b"]) for w in ws], [True, True, False, False, False, True])

    def test_premiere_ligne_pas_entendue_mais_chantee_retrouvee(self):
        PM = self.PM
        text = "Je sors du bloc avec mes gars\nOn fait des sous on compte jamais\nLe reste c'est pour plus tard"
        heard = self.heard("on fait des sous on compte jamais le reste c'est pour plus tard", 3.0)
        voiced = [(1.1, 2.7)] + PM.voiced_from_words(heard)  # ta voix chante déjà la 1re ligne
        words, info = PM.place_text(heard, text, 10, voiced)
        self.assertEqual(info["mode"], "aligne")
        self.assertEqual([w["w"] for w in words[:7]], "Je sors du bloc avec mes gars".split())
        self.assertTrue(1.0 <= words[0]["s"] <= 1.6, words[0])
        self.assertTrue(words[6]["e"] <= 3.0)
        self.assertTrue(all(b["s"] >= a["s"] for a, b in zip(words, words[1:])))

    def test_back_pas_ecrite_au_debut_ne_fait_pas_entrer_la_ligne_d_avant(self):
        PM = self.PM
        text = "Ligne d'avant pas dans l'extrait\nOn fait des sous on compte jamais\nLe reste c'est pour plus tard"
        heard = self.heard("yeah yeah gang", 0.5) + self.heard("on fait des sous on compte jamais le reste c'est pour plus tard", 2.5)
        words, info = PM.place_text(heard, text, 10, PM.voiced_from_words(heard))
        self.assertEqual(words[0]["w"], "On")
        self.assertAlmostEqual(words[0]["s"], 2.5, delta=0.05)

    def test_back_ecrite_pas_entendue_affichee_entre_ses_voisins(self):
        PM = self.PM
        text = "On fait des sous (ouais ouais) on compte jamais\nLe reste c'est pour plus tard"
        heard = self.heard("on fait des sous", 1.0) + self.heard("on compte jamais le reste c'est pour plus tard", 3.0)
        words, _ = PM.place_text(heard, text, 10, PM.voiced_from_words(heard) + [(2.4, 2.9)])
        ws = [w["w"] for w in words]
        self.assertIn("(ouais", ws)
        b = words[ws.index("(ouais")]
        self.assertTrue(2.2 <= b["s"] <= 3.0, b)
        self.assertTrue(b.get("b"))

    def test_back_pas_ecrite_au_milieu_ne_decale_pas_la_suite(self):
        PM = self.PM
        text = "On fait des sous on compte jamais\nLe reste c'est pour plus tard"
        heard = self.heard("on fait des sous", 1.0) + self.heard("skrr skrr yeah", 2.4) + self.heard("on compte jamais le reste c'est pour plus tard", 3.6)
        words, _ = PM.place_text(heard, text, 12, PM.voiced_from_words(heard))
        self.assertEqual([w["w"] for w in words], text.split())
        on2 = words[4]
        self.assertAlmostEqual(on2["s"], 3.6, delta=0.05)

    def test_premier_mot_date_pendant_l_intro_recale_sur_la_voix(self):
        PM = self.PM
        heard = [{"w": "elle", "s": 0.0, "e": 0.3}, {"w": "veut", "s": 0.2, "e": 0.5}, {"w": "que", "s": 2.3, "e": 2.5}]
        out = PM.desilence(heard, [(1.8, 3.0)], 10)
        self.assertAlmostEqual(out[0]["s"], 1.8, delta=0.01)
        self.assertTrue(1.8 < out[1]["s"] < 2.3)
        self.assertEqual(out[2]["s"], 2.3)

    def test_reparti_seulement_quand_tu_chantes(self):
        PM = self.PM
        text = "un deux trois quatre\ncinq six sept huit"
        voiced = [(1.0, 2.0), (4.0, 5.0)]
        words, info = PM.place_text([], text, 8, voiced)
        self.assertEqual(info["mode"], "reparti")
        for w in words:
            self.assertTrue(1.0 <= w["s"] < 2.0 or 4.0 <= w["s"] < 5.0, w)
        self.assertGreaterEqual(words[4]["s"], 4.0)  # la 2e ligne attend que ta voix reprenne

    def test_moments_chantes_depuis_l_energie(self):
        env = [-10.0] * 100 + [40.0] * 50 + [-10.0] * 5 + [40.0] * 40 + [-10.0] * 100 + [40.0] * 3 + [-10.0] * 50
        v = self.PM.voiced_from_env(env)
        self.assertEqual(v, [(1.0, 1.95)])  # petit trou bouché, éclat de 30 ms ignoré


class MondeTroisD(unittest.TestCase):
    """Monde 3D : la vidéo filmée dans la page du logiciel arrive par morceaux et n'est gardée que si c'est une vraie vidéo."""

    def setUp(self):
        import base64
        import mf_promo as PM
        self.PM, self.b64 = PM, base64.b64encode
        self.root = Path(tempfile.mkdtemp())
        self.svc = PM.Service()
        self.cfg = {"dossier": str(self.root)}

    def tearDown(self):
        shutil.rmtree(self.root, ignore_errors=True)

    def send(self, uid, data, size=7):
        parts = [data[i:i + size] for i in range(0, len(data), size)]
        for i, p in enumerate(parts):
            self.svc.keep_part({"uid": uid, "i": i, "of": len(parts), "b64": self.b64(p).decode()})
        return len(parts)

    def test_webm_et_mp4_gardes_dans_promo_videos(self):
        webm = b"\x1a\x45\xdf\xa3" + bytes(range(60))
        of = self.send("a" * 16, webm)
        out = self.svc.keep_done({"uid": "a" * 16, "of": of, "title": "Ma prod / test"}, self.cfg)
        self.assertEqual(out.suffix, ".webm")
        self.assertEqual(out.parent, self.PM.videos_dir(self.cfg))
        self.assertEqual(out.read_bytes(), webm)
        mp4 = b"\x00\x00\x00\x18ftypmp42" + b"x" * 40
        of = self.send("b" * 16, mp4)
        self.assertEqual(self.svc.keep_done({"uid": "b" * 16, "of": of, "title": "x"}, self.cfg).suffix, ".mp4")

    def test_refuse_ce_qui_n_est_pas_une_video(self):
        of = self.send("c" * 16, b"MZ\x90\x00 programme" * 3)
        with self.assertRaises(self.PM.PromoError):
            self.svc.keep_done({"uid": "c" * 16, "of": of, "title": "x"}, self.cfg)
        self.assertFalse(self.PM.videos_dir(self.cfg).exists() and any(self.PM.videos_dir(self.cfg).iterdir()))

    def test_studio_dans_promo_le_monde_devient_un_visuel(self):
        webm = b"\x1a\x45\xdf\xa3" + bytes(range(80))
        of = self.send("f" * 16, webm)
        v = self.svc.keep_done({"uid": "f" * 16, "of": of, "title": "Monde 3D - Plage"}, self.cfg, as_visual=True)
        self.assertTrue(v["file"].startswith("Monde 3D - Plage") and v["file"].endswith(".webm"))
        self.assertEqual((self.PM.visuals_dir(self.cfg) / v["file"]).read_bytes(), webm)
        self.assertEqual(self.PM.visuals(self.cfg)[0]["file"], v["file"])
        self.assertFalse(self.PM.videos_dir(self.cfg).exists() and any(self.PM.videos_dir(self.cfg).iterdir()))
        of = self.send("9" * 16, b"MZ\x90\x00 programme" * 3)  # jamais autre chose qu'une vraie vidéo
        with self.assertRaises(self.PM.PromoError):
            self.svc.keep_done({"uid": "9" * 16, "of": of, "title": "x"}, self.cfg, as_visual=True)

    def test_studio_recoit_ton_projet_en_cours(self):
        son = self.root / "ma prod.wav"
        son.write_bytes(b"RIFF....WAVE")
        self.assertEqual(self.svc.call("w3d.ctx", {}, None), {"start": 0.0, "dur": 20.0})
        self.svc.w3d_ctx = {"audio": str(son), "start": 12.5, "dur": 18, "title": "Ma prod", "dur_total": 180}
        r = self.svc.call("w3d.ctx", {}, None)
        self.assertEqual((r["start"], r["dur"], r["audio"]["title"], r["audio"]["dur"]), (12.5, 18.0, "Ma prod", 180.0))
        self.assertEqual(self.svc.path_of(r["audio"]["token"]), son)
        self.svc.w3d_ctx = {"audio": str(self.root / "pas un son.exe")}  # jamais un autre fichier
        self.assertNotIn("audio", self.svc.call("w3d.ctx", {}, None))
        back = []
        self.svc.on_w3d_back = lambda: back.append(1)
        self.assertTrue(self.svc.call("w3d.back", {}, None))
        self.assertEqual(back, [1])

    def test_refuse_les_envois_bizarres(self):
        for bad in ({"uid": "../../etc", "i": 0, "of": 1, "b64": "AA=="}, {"uid": "d" * 16, "i": 3, "of": 2, "b64": "AA=="},
                    {"uid": "d" * 16, "i": 0, "of": 999, "b64": "AA=="}, {"uid": "d" * 16, "i": 0, "of": 1, "b64": "pas du base64 !"}):
            with self.assertRaises(self.PM.PromoError):
                self.svc.keep_part(bad)
        with self.assertRaises(self.PM.PromoError):  # morceau manquant
            self.svc.keep_part({"uid": "e" * 16, "i": 0, "of": 2, "b64": self.b64(b"\x1a\x45\xdf\xa3").decode()})
            self.svc.keep_done({"uid": "e" * 16, "of": 2, "title": "x"}, self.cfg)
        with self.assertRaises(self.PM.PromoError):
            self.svc.keep_done({"uid": "e" * 16, "of": 2, "title": "x"}, self.cfg)

    def test_pas_depuis_le_telephone(self):
        import mf_promo_remote as R
        self.assertNotIn("keep.part", R.ALLOWED)
        self.assertNotIn("keep.done", R.ALLOWED)


class TelechargementRepris(unittest.TestCase):
    """Un gros téléchargement coupé (mise à jour, PC éteint) reprend là où il s'est arrêté."""

    def serve(self, data, ranges=True):
        import http.server, threading
        seen = []

        class H(http.server.BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_GET(self):
                rg = self.headers.get("Range")
                seen.append(rg)
                m = re.fullmatch(r"bytes=(\d+)-", rg or "") if ranges else None
                start = int(m.group(1)) if m else 0
                if m and start >= len(data):
                    self.send_response(416)
                    self.end_headers()
                    return
                body = data[start:]
                self.send_response(206 if m else 200)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.shutdown)
        return f"http://127.0.0.1:{srv.server_address[1]}/m.bin", seen

    def test_reprise(self):
        data = os.urandom(300_000)
        url, seen = self.serve(data)
        d = Path(tempfile.mkdtemp())
        part = d / "m.bin.part"
        part.write_bytes(data[:123_456])  # coupé en route
        got = mpc.download_file(url, part, resume=True)
        self.assertEqual(seen, ["bytes=123456-"])
        self.assertEqual(part.read_bytes(), data)
        self.assertEqual(got, hashlib.sha256(data).hexdigest())
        # déjà complet : rien de plus
        self.assertEqual(mpc.download_file(url, part, resume=True), hashlib.sha256(data).hexdigest())
        self.assertEqual(part.read_bytes(), data)

    def test_serveur_sans_reprise(self):
        data = os.urandom(50_000)
        url, _ = self.serve(data, ranges=False)
        part = Path(tempfile.mkdtemp()) / "m.part"
        part.write_bytes(b"x" * 999)
        self.assertEqual(mpc.download_file(url, part, resume=True), hashlib.sha256(data).hexdigest())
        self.assertEqual(part.read_bytes(), data)

    def test_sans_reprise_par_defaut(self):
        data = os.urandom(20_000)
        url, seen = self.serve(data)
        f = Path(tempfile.mkdtemp()) / "f.bin"
        f.write_bytes(b"ancien")
        mpc.download_file(url, f)
        self.assertEqual(seen, [None])
        self.assertEqual(f.read_bytes(), data)

    def test_pas_de_mise_a_jour_pendant_un_gros_telechargement(self):
        self.assertFalse(mpc.is_busy())
        with mpc.busy("modèle de paroles"):
            self.assertTrue(mpc.is_busy())
        self.assertFalse(mpc.is_busy())
        mpc.P.busy.write_text("x")
        old = time.time() - 4 * 3600
        os.utime(mpc.P.busy, (old, old))  # marque d'un programme coupé : expirée
        self.assertFalse(mpc.is_busy())
        mpc.P.busy.unlink()


class EcouteSansPub(unittest.TestCase):
    """Écoute dans le logiciel : le lien du son vient de yt-dlp (pas du lecteur YouTube et ses pubs)."""

    def setUp(self):
        import mf_promo as PM
        self.PM = PM
        PM._YT_AUDIO.clear()

    def test_lien_du_son_par_ytdlp(self):
        import subprocess
        seen = []

        def fake(args, timeout):
            seen.append(args)
            return subprocess.CompletedProcess(args, 0, b"https://rr1---sn.googlevideo.com/videoplayback?itag=140&x=1\n", b"")
        with mock.patch.object(mpc, "tool_path", lambda n: "yt-dlp.exe"), mock.patch.object(mpc, "run_tool", fake):
            svc = self.PM.Service()
            r = svc.call("ytaudio", {"id": "dQw4w9WgXcQ"}, None)
            self.assertTrue(r["url"].startswith("https://rr1---sn.googlevideo.com/"))
            svc.call("ytaudio", {"id": "dQw4w9WgXcQ"}, None)  # gardé : yt-dlp n'est pas relancé
        self.assertEqual(len(seen), 1)
        self.assertIn("-g", seen[0])
        self.assertEqual(seen[0][-1], "https://www.youtube.com/watch?v=dQw4w9WgXcQ")

    def test_refuse_autre_chose_qu_une_video(self):
        for bad in ("", "../../x", "dQw4w9WgXcQ; rm", "a" * 40):
            with self.assertRaises(self.PM.PromoError):
                self.PM.yt_audio_url(bad)
            with self.assertRaises(self.PM.PromoError):
                self.PM.yt_audio_file(bad)

    def test_son_entier_en_cache(self):
        import subprocess
        d = Path(tempfile.mkdtemp(prefix="mf-ecoute-"))
        mpc.P.set(d)
        seen = []

        def fake(args, timeout):
            seen.append(args)
            out = Path(args[args.index("-o") + 1].replace("%(ext)s", "m4a"))
            out.write_bytes(b"\0\0\0\x18ftypM4A " + b"x" * 100)
            return subprocess.CompletedProcess(args, 0, b"", b"")
        with mock.patch.object(mpc, "tool_path", lambda n: "yt-dlp.exe"), mock.patch.object(mpc, "run_tool", fake):
            svc = self.PM.Service()
            r = svc.call("ytaudio.file", {"id": "dQw4w9WgXcQ"}, None)
            self.assertEqual(svc.path_of(r["token"]), d / "ecoute" / "dQw4w9WgXcQ.m4a")
            svc.call("ytaudio.file", {"id": "dQw4w9WgXcQ"}, None)  # déjà là : pas retéléchargé
        self.assertEqual(len(seen), 1)
        self.assertNotIn("-g", seen[0])

    def test_echec_clair(self):
        import subprocess
        with mock.patch.object(mpc, "tool_path", lambda n: "yt-dlp.exe"), \
                mock.patch.object(mpc, "run_tool", lambda a, t: subprocess.CompletedProcess(a, 1, b"", b"ERROR: Sign in")):
            with self.assertRaises(self.PM.PromoError):
                self.PM.yt_audio_url("dQw4w9WgXcQ")


class WhisperAccents(unittest.TestCase):
    def test_a_trema(self):
        import mf_promo as PM
        cases = {"çä": "ça", "ä": "à", "lä": "là", "déjä": "déjà", "jusqu'ä": "jusqu'à", "lä-bas": "là-bas",
                 "mä": "ma", "BÄTARD": "BATARD", "Je vais ä Paris, pärce que": "Je vais à Paris, parce que", "Noël naïf": "Noël naïf"}
        for a, b in cases.items():
            self.assertEqual(PM.fr_fix(a), b, a)
        data = {"transcription": [{"text": " çä", "tokens": [{"text": " ç", "offsets": {"from": 0, "to": 200}}, {"text": "ä", "offsets": {"from": 200, "to": 400}}]}]}
        self.assertEqual([w["w"] for w in PM.words_from_json(data)], ["ça"])
