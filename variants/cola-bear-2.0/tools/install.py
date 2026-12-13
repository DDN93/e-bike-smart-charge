#!/usr/bin/env python3
"""Installatore locale per Cola Bear 2.0, revisione 2, Python 3.9+.

python tools/install.py --host 192.168.33.1 --check
python tools/install.py --host 192.168.33.1 --install

Per una nuova installazione. Se lo script esiste già, leggi RIPRISTINO.md.
Non cerca dispositivi e non avvia ricariche. Password richiesta nel terminale.
"""
import argparse
import getpass
import hashlib
import json
from pathlib import Path
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
MODELS = {"S3PL-30110EU", "S3PL-00112EU"}
NAME = "Varstrom Smart Charge"
INSTALLER_REVISION = 2
INSTALLER_LABEL = f"{NAME} 1.4.0 — Cola Bear 2.0 — installatore revisione {INSTALLER_REVISION}"
SCRIPT_PATH = "dist/Varstrom_Smart_Charge.js"

# Shelly.GetDeviceInfo e Shelly.ListMethods sono già state eseguite.
# L'elenco include anche le operazioni necessarie in caso di errore.
REQUIRED_METHODS = frozenset({
    "Switch.GetStatus", "Switch.GetConfig", "Switch.SetConfig", "Switch.Set",
    "Script.List", "Script.Create", "Script.PutCode", "Script.GetCode",
    "Script.Start", "Script.GetStatus", "Script.SetConfig", "Script.Stop",
})
UI_ASSETS = (
    "ui", "style", "client?part=0", "client?part=1", "client?part=2", "client?part=3",
    "client?asset=icon180-v1", "client?asset=icon192-v1", "client?asset=manifest-v1",
)


class SHA256Digest(urllib.request.HTTPDigestAuthHandler):
    """Compatibilita' SHA-256 per urllib anche in Python 3.9-3.13."""

    def get_algorithm_impls(self, algorithm):
        if algorithm.upper() in ("SHA-256", "SHA256"):
            def h(value):
                return hashlib.sha256(value.encode("utf-8")).hexdigest()
            return h, lambda s, d: h(s + ":" + d)
        return super().get_algorithm_impls(algorithm)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError("Reindirizzamento rifiutato: verifica l'indirizzo della presa.")


class Client:
    def __init__(self, host):
        candidate = host if "://" in host else "http://" + host
        parts = urllib.parse.urlsplit(candidate)
        if parts.scheme not in ("http", "https") or not parts.hostname or parts.path not in ("", "/") or parts.query or parts.fragment or parts.username or parts.password:
            raise ValueError("Indirizzo non valido: usa l'IP della presa senza percorsi o credenziali.")
        self.base = urllib.parse.urlunsplit((parts.scheme, parts.netloc, "", "", ""))
        self.passwords = urllib.request.HTTPPasswordMgrWithDefaultRealm()
        self.opener = urllib.request.build_opener(
            urllib.request.ProxyHandler({}), NoRedirect(), SHA256Digest(self.passwords))

    def authenticate(self):
        secret = getpass.getpass("Password locale Shelly (utente admin): ")
        self.passwords.add_password(None, self.base, "admin", secret)

    def request(self, path, data=None):
        payload = None if data is None else json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        req = urllib.request.Request(self.base + path, data=payload,
              headers={"Content-Type": "application/json", "Accept": "application/json"})
        with self.opener.open(req, timeout=12) as res:
            return json.loads(res.read().decode("utf-8"))

    def rpc(self, method, params=None):
        result = self.request("/rpc/" + method, {} if params is None else params)
        if isinstance(result, dict) and ("error" in result or ("code" in result and "message" in result)):
            raise RuntimeError("RPC " + method + ": " + str(result.get("error", result)))
        return result


def utf8_chunks(text, limit=1024):
    """Blocchi <=1024 byte senza spezzare un carattere UTF-8."""
    chunk, size = [], 0
    for char in text:
        width = len(char.encode("utf-8"))
        if size + width > limit:
            yield "".join(chunk)
            chunk, size = [], 0
        chunk.append(char)
        size += width
    if chunk:
        yield "".join(chunk)


def version_tuple(version):
    match = re.match(r"^(\d+)\.(\d+)\.(\d+)", version or "")
    return tuple(map(int, match.groups())) if match else (0, 0, 0)


def check(client):
    info = client.rpc("Shelly.GetDeviceInfo")
    if info.get("model") not in MODELS:
        raise RuntimeError("Modello non supportato: " + str(info.get("model")) + ". Servono M Gen3 o S Gen3 EU.")
    if version_tuple(info.get("ver")) < (1, 5, 0):
        raise RuntimeError("Firmware almeno 1.5.0 necessario. Aggiorna alla versione stabile disponibile nell'interfaccia Shelly.")
    if info.get("auth_en"):
        client.authenticate()
    listing = client.rpc("Shelly.ListMethods")
    methods = listing.get("methods") if isinstance(listing, dict) else None
    if not isinstance(methods, list) or not all(isinstance(m, str) for m in methods):
        raise RuntimeError("Risposta di Shelly.ListMethods non valida. Serve un elenco di nomi RPC.")
    missing = sorted(REQUIRED_METHODS.difference(methods))
    if missing:
        raise RuntimeError("Metodi RPC mancanti: " + ", ".join(missing)
                           + ". Controlla autorizzazioni, Matter e firmware nella pagina Shelly.")
    if "Matter.GetConfig" in methods and client.rpc("Matter.GetConfig").get("enable"):
        raise RuntimeError("Matter e' attivo. Disabilitalo nell'interfaccia Shelly, riavvia se richiesto, poi riprova.")
    status = client.rpc("Switch.GetStatus", {"id": 0})
    if not isinstance(status, dict) or type(status.get("output")) is not bool:
        raise RuntimeError("Impossibile leggere lo stato del relè.")
    if not isinstance(status.get("aenergy"), dict) or "total" not in status["aenergy"] or "apower" not in status:
        raise RuntimeError("Misure di potenza/energia non disponibili.")
    listing = client.rpc("Script.List")
    scripts = listing.get("scripts") if isinstance(listing, dict) else None
    if not isinstance(scripts, list) or not all(isinstance(s, dict) and type(s.get("id")) is int for s in scripts):
        raise RuntimeError("Risposta di Script.List non valida. Verifica gli script esistenti.")
    print(INSTALLER_LABEL)
    print("Dispositivo:", info.get("model"), "— firmware", info.get("ver"))
    print("Relè:", "ACCESO" if status.get("output") else "SPENTO")
    print("Script presenti:", len(scripts), "— il programma non li sovrascrive.")
    for script in scripts:
        if script.get("name") == NAME:
            print(f"{NAME} è già presente con ID {script['id']}. Per il ripristino segui RIPRISTINO.md.")
    return info, scripts


def load_code():
    """Esamina il file locale prima di qualsiasi modifica alla presa."""
    raw = (ROOT / SCRIPT_PATH).read_bytes()
    manifest = json.loads((ROOT / "dist" / "manifest.json").read_text(encoding="utf-8"))
    expected = manifest["files"][SCRIPT_PATH]
    if (not raw or len(raw) >= 65535 or len(raw) != expected["bytes"]
            or hashlib.sha256(raw).hexdigest() != expected["sha256"]):
        raise RuntimeError("Integrità dello script non confermata. Estrai di nuovo lo ZIP Cola Bear 2.0.")
    return raw.decode("utf-8")


def save_backup(info, native):
    """Conserva anche i backup precedenti se due tentativi avvengono nello stesso secondo."""
    data = {"device": {"model": info["model"], "ver": info.get("ver")}, "switch": native}
    stem = "backup_configurazione_shelly"
    stamp = time.strftime("%Y%m%d_%H%M%S")
    attempt = 0
    while True:
        suffix = "" if not attempt else f"_{stamp}_{attempt}"
        path = ROOT / f"{stem}{suffix}.json"
        try:
            with path.open("x", encoding="utf-8") as file:
                json.dump(data, file, ensure_ascii=False, indent=2)
                file.write("\n")
            return path
        except FileExistsError:
            attempt += 1


def upload_and_verify(client, sid, code):
    """Verifica i byte riletti prima dell'avvio, senza spezzare caratteri UTF-8."""
    size = 0
    for i, piece in enumerate(utf8_chunks(code)):
        size += len(piece.encode("utf-8"))
        result = client.rpc("Script.PutCode", {"id": sid, "code": piece, "append": i > 0})
        if not isinstance(result, dict) or result.get("len") != size:
            raise RuntimeError("La lunghezza del codice caricato non corrisponde al file.")
    offset = 0
    for piece in utf8_chunks(code, 2048):
        length = len(piece.encode("utf-8"))
        part = client.rpc("Script.GetCode", {"id": sid, "offset": offset, "len": length})
        offset += length
        if not isinstance(part, dict) or part.get("data") != piece or part.get("left") != size - offset:
            raise RuntimeError("Il codice riletto dalla presa non corrisponde al file. Avvio annullato.")


def install(client, info, scripts):
    if any(s.get("name") == NAME for s in scripts):
        raise RuntimeError("Varstrom Smart Charge e' gia' presente. Usa la pagina esistente; per aggiornare segui la guida.")
    if any(s.get("running") for s in scripts):
        raise RuntimeError("Sono attivi altri script. Fermali dopo averne verificato la funzione prima di dedicare la presa al caricabatterie.")
    status = client.rpc("Switch.GetStatus", {"id": 0})
    if not isinstance(status, dict) or status.get("output") is not False:
        raise RuntimeError("Spegni la presa e scollega il caricabatterie prima dell'installazione.")
    code = load_code()
    native = client.rpc("Switch.GetConfig", {"id": 0})
    if not isinstance(native, dict) or type(native.get("id")) is not int or native["id"] != 0:
        raise RuntimeError("Configurazione dell'uscita 0 non disponibile. Installazione annullata.")
    backup = save_backup(info, native)
    print("Configurazione precedente salvata in", backup.name)
    safe = {"initial_state":"off","auto_on":False,"auto_off":True,"auto_off_delay":60}
    if "autorecover_voltage_errors" in native:
        safe["autorecover_voltage_errors"] = False
    sid = None
    try:
        # La risposta può andare persa anche dopo aver applicato la modifica.
        client.rpc("Switch.SetConfig", {"id":0,"config":safe})
        created = client.rpc("Script.Create", {"name": NAME})
        new_id = created.get("id") if isinstance(created, dict) else None
        if type(new_id) is not int or new_id <= 0 or any(s.get("id") == new_id for s in scripts):
            raise RuntimeError("Script.Create non ha restituito un nuovo ID valido.")
        sid = new_id
        print("Caricamento codice nello script", sid, "...")
        upload_and_verify(client, sid, code)
        client.rpc("Script.Start", {"id":sid})
        endpoint = "/script/" + str(sid) + "/api"
        current = None
        for _ in range(16):
            time.sleep(0.5)
            script_status = client.rpc("Script.GetStatus", {"id":sid})
            if not script_status.get("running") or script_status.get("errors"):
                raise RuntimeError("Lo script non e' in esecuzione: " + str(script_status.get("errors")))
            current = client.request(endpoint)
            if current.get("state") == "fault":
                raise RuntimeError(current.get("message", "Errore all'avvio"))
            if current.get("ready"):
                break
        if not current or not current.get("ready") or current.get("relay") is not False:
            raise RuntimeError("Servizio non pronto o OFF non confermato.")
        # Scarica ciascuna risorsa e controlla che lo script rimanga attivo sotto il carico della UI.
        for asset in UI_ASSETS:
            with client.opener.open(client.base+"/script/"+str(sid)+"/"+asset, timeout=12) as r:
                if r.status != 200 or not r.read():
                    raise RuntimeError("Risorsa grafica non disponibile: " + asset)
        diag = client.rpc("Script.GetStatus", {"id":sid})
        if not diag.get("running") or diag.get("errors"):
            raise RuntimeError("Errore runtime durante il caricamento dell'interfaccia.")
        client.rpc("Script.SetConfig", {"id":sid,"config":{"enable":True}})
        url = client.base+"/script/"+str(sid)+"/ui"
        receipt = {"model":info["model"],"firmware":info.get("ver"),"script_id":sid,
            "dashboard":url,"running":diag.get("running"),"mem_used":diag.get("mem_used"),
            "mem_peak":diag.get("mem_peak"),"mem_free":diag.get("mem_free"),"version":"1.4.0",
            "installer_revision":INSTALLER_REVISION,"code_readback_verified":True}
        (ROOT / "installazione_riuscita.json").write_text(json.dumps(receipt,indent=2)+"\n",encoding="utf-8")
        print("Installazione completata. Nessuna ricarica avviata.")
        print("Apri:",url)
        print("Memoria script:", {k:receipt[k] for k in ("mem_used","mem_peak","mem_free")})
        print("Impostazioni: verifica le etichette della batteria e del caricabatterie prima di abilitare Avvia.")
    except (Exception, KeyboardInterrupt):
        # Intervenire solo su un ID nuovo confermato. Nessuno script viene eliminato.
        failures = []
        cleanup = [("Switch.Set", {"id":0,"on":False})]
        if sid is not None:
            cleanup += [("Script.SetConfig", {"id":sid,"config":{"enable":False}}),
                        ("Script.Stop", {"id":sid})]
        for method, params in cleanup:
            try:
                client.rpc(method, params)
            except Exception:
                failures.append(method)
        if failures:
            print("Stato finale non verificato. Lascia scollegato il caricabatterie. "
                  "Operazioni non confermate: " + ", ".join(failures), file=sys.stderr)
        if sid is not None:
            print("Installazione non completata. Script creato per diagnosi, ID:",sid,file=sys.stderr)
        else:
            print("Nessun nuovo ID confermato. Le impostazioni potrebbero essere cambiate. "
                  "Controlla la presa con il caricabatterie scollegato.", file=sys.stderr)
        raise


def main(argv=None):
    p = argparse.ArgumentParser(description="Installa Varstrom Smart Charge sulla presa collegata alla rete locale.")
    p.add_argument("--version", action="version", version=INSTALLER_LABEL)
    p.add_argument("--host",default="192.168.33.1",help="IP della presa (default 192.168.33.1)")
    group = p.add_mutually_exclusive_group(required=True)
    group.add_argument("--check",action="store_true",help="Verifica compatibilita' senza modificare la presa")
    group.add_argument("--install",action="store_true",help="Crea il programma e abilita l'avvio del servizio")
    args = p.parse_args(argv)
    try:
        client = Client(args.host)
        info, scripts = check(client)
        if args.install:
            install(client,info,scripts)
        else:
            print("Verifica completata. Nessuna configurazione modificata.")
        return 0
    except KeyboardInterrupt:
        print("Operazione interrotta. Verifica lo stato della presa prima di riprovare.", file=sys.stderr)
        return 130
    except (OSError,ValueError,RuntimeError,KeyError) as exc:
        print("ERRORE:",str(exc),file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
