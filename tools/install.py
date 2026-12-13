#!/usr/bin/env python3
"""Local installer, Python 3.9+, no external dependencies.

python tools/install.py --version
python tools/install.py --host 192.168.33.1 --check
python tools/install.py --host 192.168.33.1 --install

Does not discover devices or start charging. Creates a new script;
never overwrites existing scripts. Requests authentication interactively.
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
MODELS = {"S3PL-30110EU"}
NAME = "E-bike Smart Charge"
INSTALLER_VERSION = "1.0.0-rc.4"
INSTALLER_LABEL = f"{NAME} installer {INSTALLER_VERSION}"
SCRIPT_PATH = "dist/Ebike_Smart_Charge.js"

# Shelly.GetDeviceInfo and Shelly.ListMethods have already succeeded by the
# time this inventory is checked. Include the RPCs needed for cleanup, too.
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
    """SHA-256 Digest support for urllib, including Python 3.9-3.13."""

    def get_algorithm_impls(self, algorithm):
        if algorithm.upper() in ("SHA-256", "SHA256"):
            def h(value):
                return hashlib.sha256(value.encode("utf-8")).hexdigest()
            return h, lambda s, d: h(s + ":" + d)
        return super().get_algorithm_impls(algorithm)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError("Redirect refused: check the plug address.")


class Client:
    def __init__(self, host):
        candidate = host if "://" in host else "http://" + host
        parts = urllib.parse.urlsplit(candidate)
        if parts.scheme not in ("http", "https") or not parts.hostname or parts.path not in ("", "/") or parts.query or parts.fragment or parts.username or parts.password:
            raise ValueError("Invalid address: use the plug IP without paths or credentials.")
        self.base = urllib.parse.urlunsplit((parts.scheme, parts.netloc, "", "", ""))
        self.passwords = urllib.request.HTTPPasswordMgrWithDefaultRealm()
        self.opener = urllib.request.build_opener(
            urllib.request.ProxyHandler({}), NoRedirect(), SHA256Digest(self.passwords))

    def authenticate(self):
        secret = getpass.getpass("Local Shelly password (admin user): ")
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
    """Split at UTF-8 character boundaries within the requested byte limit."""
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
    if not isinstance(info, dict) or not isinstance(info.get("model"), str) or not isinstance(info.get("ver"), str):
        raise RuntimeError("Cannot confirm the device model and firmware.")
    if info.get("model") not in MODELS:
        raise RuntimeError("Unsupported model: " + str(info.get("model")) + ". Shelly Plug M Gen3 EU is required.")
    if version_tuple(info.get("ver")) < (2, 2, 0):
        raise RuntimeError("Firmware 2.2.0 or later is required. Install an official stable release using the Shelly interface.")
    if info.get("auth_en"):
        client.authenticate()
    listing = client.rpc("Shelly.ListMethods")
    methods = listing.get("methods") if isinstance(listing, dict) else None
    if not isinstance(methods, list) or not all(isinstance(m, str) for m in methods):
        raise RuntimeError("Invalid response from Shelly.ListMethods. Expected a list of RPC names.")
    missing = sorted(REQUIRED_METHODS.difference(methods))
    if missing:
        raise RuntimeError("Missing required RPC methods: " + ", ".join(missing)
                           + ". Check permissions, Matter and firmware in the Shelly interface.")
    if "Matter.GetConfig" in methods:
        matter = client.rpc("Matter.GetConfig")
        if not isinstance(matter, dict) or type(matter.get("enable")) is not bool:
            raise RuntimeError("Cannot confirm the Matter configuration.")
        if matter["enable"]:
            raise RuntimeError("Matter is enabled. Review existing integrations before disabling it in the Shelly interface, then restart if required.")
    status = client.rpc("Switch.GetStatus", {"id": 0})
    if not isinstance(status, dict) or type(status.get("output")) is not bool:
        raise RuntimeError("Cannot confirm the relay state.")
    if not isinstance(status.get("aenergy"), dict) or "total" not in status["aenergy"] or "apower" not in status:
        raise RuntimeError("Power or energy measurements unavailable.")
    listing = client.rpc("Script.List")
    scripts = listing.get("scripts") if isinstance(listing, dict) else None
    if not isinstance(scripts, list) or not all(
        isinstance(s, dict) and type(s.get("id")) is int and s["id"] > 0
        and isinstance(s.get("name"), str) and type(s.get("running")) is bool
        for s in scripts
    ):
        raise RuntimeError("Invalid response from Script.List. Check the existing scripts.")
    print(INSTALLER_LABEL)
    print("Device:", info.get("model"), "— firmware", info.get("ver"))
    print("Relay:", "ON" if status.get("output") else "OFF")
    print("Existing scripts:", len(scripts), "— existing scripts will not be overwritten.")
    for script in scripts:
        if script["name"] == NAME:
            print(f"{NAME} already exists with ID {script['id']}. Keep this ID. See docs/manual.html, section 11.")
    return info, scripts


def load_manifest():
    manifest = json.loads((ROOT / "dist" / "manifest.json").read_text(encoding="utf-8"))
    if not isinstance(manifest, dict) or not isinstance(manifest.get("version"), str):
        raise RuntimeError("Invalid release manifest. Extract the complete release again.")
    return manifest


def load_code():
    """Verify the exact file bytes before making changes to the plug."""
    raw = (ROOT / SCRIPT_PATH).read_bytes()
    manifest = load_manifest()
    files = manifest.get("files")
    expected = files.get(SCRIPT_PATH) if isinstance(files, dict) else None
    if (not raw or len(raw) >= 65535 or not isinstance(expected, dict)
            or len(raw) != expected.get("bytes") or hashlib.sha256(raw).hexdigest() != expected.get("sha256")):
        raise RuntimeError("Script integrity check failed. Download the complete release again.")
    return raw.decode("utf-8"), manifest["version"]


def save_backup(info, native):
    """Reserve a new file even when several attempts happen in the same second."""
    data = {"device": {"model": info["model"], "ver": info.get("ver")}, "switch": native}
    stamp = time.strftime("%Y%m%d_%H%M%S")
    attempt = 0
    while True:
        suffix = "" if not attempt else f"_{stamp}_{attempt}"
        path = ROOT / f"shelly_config_backup{suffix}.json"
        try:
            with path.open("x", encoding="utf-8") as file:
                json.dump(data, file, ensure_ascii=False, indent=2)
                file.write("\n")
            return path
        except FileExistsError:
            attempt += 1


def upload_and_verify(client, sid, code):
    """Check each cumulative byte count, then read back the entire script before startup."""
    size = 0
    for i, piece in enumerate(utf8_chunks(code)):
        size += len(piece.encode("utf-8"))
        result = client.rpc("Script.PutCode", {"id": sid, "code": piece, "append": i > 0})
        if not isinstance(result, dict) or type(result.get("len")) is not int or result["len"] != size:
            raise RuntimeError("Uploaded code length does not match the file.")
    offset = 0
    for piece in utf8_chunks(code, 2048):
        length = len(piece.encode("utf-8"))
        part = client.rpc("Script.GetCode", {"id": sid, "offset": offset, "len": length})
        offset += length
        if (not isinstance(part, dict) or part.get("data") != piece
                or type(part.get("left")) is not int or part["left"] != size - offset):
            raise RuntimeError("Device code readback does not match the release. Startup cancelled.")


def install(client, info, scripts):
    if any(s.get("name") == NAME for s in scripts):
        raise RuntimeError("E-bike Smart Charge is already installed. Use the existing page. See docs/manual.html, section 11 for updates.")
    if any(s.get("running") for s in scripts):
        raise RuntimeError("Other scripts are running. Review their purpose before dedicating this plug to the charger.")
    status = client.rpc("Switch.GetStatus", {"id": 0})
    if not isinstance(status, dict) or status.get("output") is not False:
        raise RuntimeError("Switch the plug off and physically disconnect the charger before installation.")
    code, controller_version = load_code()
    native = client.rpc("Switch.GetConfig", {"id": 0})
    if not isinstance(native, dict) or type(native.get("id")) is not int or native["id"] != 0:
        raise RuntimeError("Cannot confirm the configuration of output 0. Installation cancelled.")
    backup = save_backup(info, native)
    print("Previous output settings saved in", backup.name)
    safe = {"initial_state":"off","auto_on":False,"auto_off":True,"auto_off_delay":60}
    if "autorecover_voltage_errors" in native:
        safe["autorecover_voltage_errors"] = False
    sid = None
    try:
        # A dropped response does not imply the first write was rejected.
        client.rpc("Switch.SetConfig", {"id":0,"config":safe})
        created = client.rpc("Script.Create", {"name": NAME})
        new_id = created.get("id") if isinstance(created, dict) else None
        if type(new_id) is not int or new_id <= 0 or any(s.get("id") == new_id for s in scripts):
            raise RuntimeError("Script.Create did not return a valid new script ID.")
        sid = new_id
        print("Uploading code to script", sid, "...")
        upload_and_verify(client, sid, code)
        client.rpc("Script.Start", {"id":sid})
        endpoint = "/script/" + str(sid) + "/api"
        current = None
        for _ in range(16):
            time.sleep(0.5)
            script_status = client.rpc("Script.GetStatus", {"id":sid})
            if not isinstance(script_status, dict):
                raise RuntimeError("Cannot confirm the script status.")
            if script_status.get("running") is not True or script_status.get("errors"):
                raise RuntimeError("Script not running: " + str(script_status.get("errors")))
            current = client.request(endpoint)
            if not isinstance(current, dict):
                raise RuntimeError("Invalid response from the dashboard.")
            if current.get("state") == "fault":
                raise RuntimeError(current.get("message", "Startup error"))
            if current.get("ready") is True:
                break
        if not current or current.get("ready") is not True or current.get("relay") is not False:
            raise RuntimeError("Service not ready or OFF not confirmed.")
        # Exercise every resource, then check the runtime under a complete UI load.
        for asset in UI_ASSETS:
            with client.opener.open(client.base+"/script/"+str(sid)+"/"+asset, timeout=12) as r:
                if r.status != 200 or not r.read():
                    raise RuntimeError("UI asset unavailable: " + asset)
        diag = client.rpc("Script.GetStatus", {"id":sid})
        if not isinstance(diag, dict) or diag.get("running") is not True or diag.get("errors"):
            raise RuntimeError("Runtime error while loading the interface.")
        client.rpc("Script.SetConfig", {"id":sid,"config":{"enable":True}})
        url = client.base+"/script/"+str(sid)+"/ui"
        receipt = {"model":info["model"],"firmware":info.get("ver"),"script_id":sid,
            "dashboard":url,"running":diag.get("running"),"mem_used":diag.get("mem_used"),
            "mem_peak":diag.get("mem_peak"),"mem_free":diag.get("mem_free"),
            "version":INSTALLER_VERSION,"controller_version":controller_version,
            "code_readback_verified":True}
        (ROOT / "installation_receipt.json").write_text(json.dumps(receipt,indent=2)+"\n",encoding="utf-8")
        print("Installation complete. No charging session started.")
        print("Open:",url)
        print("Script memory:", {k:receipt[k] for k in ("mem_used","mem_peak","mem_free")})
        print("Settings: check battery and charger labels before enabling charging.")
    except (Exception, KeyboardInterrupt):
        # Preserve the new script for diagnostics; never delete existing scripts.
        failures = []
        cleanup = [("Switch.Set", {"id":0,"on":False})]
        if sid is not None:
            cleanup += [("Script.SetConfig", {"id":sid,"config":{"enable":False}}),
                        ("Script.Stop", {"id":sid})]
        for method, params in cleanup:
            try:
                client.rpc(method, params)
            except (Exception, KeyboardInterrupt):
                failures.append(method)
        if failures:
            print("Cannot verify the final state. Leave the charger disconnected. "
                  "Unconfirmed operations: " + ", ".join(failures), file=sys.stderr)
        if sid is not None:
            print("Installation incomplete. Script kept for diagnostics, ID:",sid,file=sys.stderr)
        else:
            print("No new script ID confirmed. Output settings may have changed. "
                  "Inspect the plug with the charger disconnected.", file=sys.stderr)
        raise


def main(argv=None):
    p = argparse.ArgumentParser(description="Install E-bike Smart Charge on a plug on the local network.")
    p.add_argument("--host",default="192.168.33.1",help="Plug IP address (default 192.168.33.1)")
    group = p.add_mutually_exclusive_group(required=True)
    group.add_argument("--version", action="store_true", help="Show installer and bundled controller versions offline")
    group.add_argument("--check",action="store_true",help="Check compatibility without changing the plug")
    group.add_argument("--install",action="store_true",help="Create the script and enable service startup")
    args = p.parse_args(argv)
    try:
        if args.version:
            print(INSTALLER_LABEL)
            print("Bundled controller", load_manifest()["version"])
            return 0
        client = Client(args.host)
        info, scripts = check(client)
        if args.install:
            install(client,info,scripts)
        else:
            print("Check complete. No configuration changed.")
        return 0
    except KeyboardInterrupt:
        print("Interrupted. Check the plug before retrying.", file=sys.stderr)
        return 130
    except (OSError,ValueError,RuntimeError,KeyError) as exc:
        print("ERROR:",str(exc),file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
