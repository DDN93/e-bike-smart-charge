#!/usr/bin/env python3
"""Installatore locale, Python 3.9+, senza dipendenze esterne.

python tools/install.py --host 192.168.33.1 --check
python tools/install.py --host 192.168.33.1 --install

Non cerca dispositivi e non avvia una ricarica. Crea uno script nuovo;
non sovrascrive script esistenti. Password richiesta interattivamente.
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
    methods = set(client.rpc("Shelly.ListMethods").get("methods", []))
    needed = {"Script.Create", "Script.PutCode", "Script.Start", "Script.GetStatus", "Switch.GetStatus", "Switch.SetConfig"}
    if not needed.issubset(methods):
        raise RuntimeError("API di scripting incomplete. Disabilita Matter e verifica il firmware.")
    if "Matter.GetConfig" in methods and client.rpc("Matter.GetConfig").get("enable"):
        raise RuntimeError("Matter e' attivo. Disabilitalo nell'interfaccia Shelly, riavvia se richiesto, poi riprova.")
    status = client.rpc("Switch.GetStatus", {"id": 0})
    if "aenergy" not in status or "total" not in status["aenergy"] or "apower" not in status:
        raise RuntimeError("Misure di potenza/energia non disponibili.")
    scripts = client.rpc("Script.List").get("scripts", [])
    print("Dispositivo:", info.get("model"), "— firmware", info.get("ver"))
    print("Relè:", "ACCESO" if status.get("output") else "SPENTO")
    print("Script presenti:", len(scripts), "— il programma non li sovrascrive.")
    return info, scripts


def install(client, info, scripts):
    if any(s.get("name") == NAME for s in scripts):
        raise RuntimeError("Varstrom Smart Charge e' gia' presente. Usa la pagina esistente; per aggiornare segui la guida.")
    if any(s.get("running") for s in scripts):
        raise RuntimeError("Sono attivi altri script. Fermali dopo averne verificato la funzione prima di dedicare la presa al caricabatterie.")
    if client.rpc("Switch.GetStatus", {"id": 0}).get("output"):
        raise RuntimeError("Spegni la presa e scollega il caricabatterie prima dell'installazione.")
    source = ROOT / "dist" / "Varstrom_Smart_Charge.js"
    code = source.read_text(encoding="utf-8")
    native = client.rpc("Switch.GetConfig", {"id": 0})
    backup = ROOT / "backup_configurazione_shelly.json"
    if backup.exists():
        backup = ROOT / ("backup_configurazione_shelly_" + time.strftime("%Y%m%d_%H%M%S") + ".json")
    backup.write_text(json.dumps({"device": {"model":info["model"],"ver":info.get("ver")},
        "switch":native}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    safe = {"initial_state":"off","auto_on":False,"auto_off":True,"auto_off_delay":60}
    if "autorecover_voltage_errors" in native:
        safe["autorecover_voltage_errors"] = False
    client.rpc("Switch.SetConfig", {"id":0,"config":safe})
    sid = None
    try:
        sid = client.rpc("Script.Create", {"name":NAME})["id"]
        print("Caricamento codice nello script", sid, "...")
        for i, piece in enumerate(utf8_chunks(code)):
            result = client.rpc("Script.PutCode", {"id":sid,"code":piece,"append":i > 0})
        if result.get("len") != len(code.encode("utf-8")):
            raise RuntimeError("La lunghezza del codice caricato non corrisponde al file.")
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
        for asset in ("ui", "style", "client"):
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
            "mem_peak":diag.get("mem_peak"),"mem_free":diag.get("mem_free"),"version":"1.4.0"}
        (ROOT / "installazione_riuscita.json").write_text(json.dumps(receipt,indent=2)+"\n",encoding="utf-8")
        print("Installazione completata. Nessuna ricarica avviata.")
        print("Apri:",url)
        print("Memoria script:", {k:receipt[k] for k in ("mem_used","mem_peak","mem_free")})
        print("Impostazioni: verifica le etichette della batteria e del caricabatterie prima di abilitare Avvia.")
    except Exception:
        # Il nuovo script resta disponibile per diagnosi; mai cancellare uno script preesistente.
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
            print("Non e' stato possibile verificare lo stato finale: lascia scollegato il caricabatterie.",file=sys.stderr)
        if sid is not None:
            print("Installazione non completata. Script creato per diagnosi, ID:",sid,file=sys.stderr)
        raise


def main(argv=None):
    p = argparse.ArgumentParser(description="Installa Varstrom Smart Charge sulla presa collegata alla rete locale.")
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
    except (OSError,ValueError,RuntimeError,KeyError) as exc:
        print("ERRORE:",str(exc),file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
