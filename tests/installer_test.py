"""Offline installer tests with a simulated Shelly client. No network access."""
import contextlib
import importlib.util
import io
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock

FILE = Path(__file__).resolve().parents[1] / "tools" / "install.py"
SPEC = importlib.util.spec_from_file_location("esc_installer", FILE)
installer = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(installer)

ALL_METHODS = {
    "Shelly.GetDeviceInfo", "Shelly.ListMethods", "Matter.GetConfig",
    "Switch.GetStatus", "Switch.GetConfig", "Switch.SetConfig", "Switch.Set",
    "Script.Create", "Script.List", "Script.PutCode", "Script.GetCode", "Script.Start",
    "Script.GetStatus", "Script.SetConfig", "Script.Stop",
}


class AssetResponse:
    status = 200

    def __init__(self, content=b"local asset"):
        self.content = content

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def read(self):
        return self.content


class FakeOpener:
    def __init__(self):
        self.urls = []

    def open(self, url, timeout):
        self.urls.append(url)
        return AssetResponse()


class FakeClient:
    def __init__(self):
        self.base = "http://192.168.33.1"
        self.opener = FakeOpener()
        self.calls = []
        self.fail_once = {}
        self.info = {"model": "S3PL-30110EU", "ver": "2.2.0", "auth_en": False}
        self.methods = sorted(ALL_METHODS)
        self.matter = False
        self.status = {"output": False, "aenergy": {"total": 1100.0}, "apower": 0}
        self.native = {
            "id": 0, "initial_state": "restore_last", "auto_on": True,
            "auto_off": False, "auto_off_delay": 300,
            "autorecover_voltage_errors": True,
            "power_limit": 2500, "current_limit": 12,
            "voltage_limit": 260, "undervoltage_limit": 190,
        }
        self.scripts = []
        self.uploaded = ""
        self.sid = 7
        self.running = False
        self.enabled = False
        self.auth_count = 0
        self.api = {"ready": True, "state": "idle", "relay": False}

    def authenticate(self):
        self.auth_count += 1

    def rpc(self, method, params=None):
        params = {} if params is None else params
        self.calls.append((method, json.loads(json.dumps(params))))
        if method in self.fail_once:
            raise self.fail_once.pop(method)
        if method == "Shelly.GetDeviceInfo":
            return dict(self.info)
        if method == "Shelly.ListMethods":
            return {"methods": self.methods}
        if method == "Matter.GetConfig":
            return {"enable": self.matter}
        if method == "Switch.GetStatus":
            return self.status.copy()
        if method == "Switch.GetConfig":
            return self.native.copy()
        if method == "Switch.SetConfig":
            self.native.update(params["config"])
            return None
        if method == "Switch.Set":
            self.status["output"] = params["on"]
            return {"was_on": not params["on"]}
        if method == "Script.List":
            return {"scripts": self.scripts}
        if method == "Script.Create":
            return {"id": self.sid}
        if method == "Script.PutCode":
            self.uploaded = self.uploaded + params["code"] if params["append"] else params["code"]
            return {"len": len(self.uploaded.encode("utf-8"))}
        if method == "Script.Start":
            self.running = True
            return None
        if method == "Script.GetCode":
            raw = self.uploaded.encode("utf-8")
            end = min(params["offset"]+params["len"],len(raw))
            return {"data":raw[params["offset"]:end].decode("utf-8"),"left":len(raw)-end}
        if method == "Script.GetStatus":
            return {"running": self.running, "errors": [], "mem_used": 1000, "mem_peak": 1200, "mem_free": 42000}
        if method == "Script.SetConfig":
            self.enabled = params["config"]["enable"]
            return None
        if method == "Script.Stop":
            self.running = False
            return None
        raise AssertionError("Unexpected RPC " + method)

    def request(self, path):
        self.calls.append(("HTTP GET", {"path": path}))
        return dict(self.api)


class InstallerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        (self.root / "dist").mkdir()
        self.code = "/* UTF-8 fixture: è, ⚡, 🚲 */\n" + "var x = 1;\n" * 400
        (self.root / "dist" / "Ebike_Smart_Charge.js").write_text(self.code, encoding="utf-8")
        raw=self.code.encode("utf-8")
        (self.root / "dist" / "manifest.json").write_text(json.dumps({"files":{"dist/Ebike_Smart_Charge.js":{"bytes":len(raw),"sha256":hashlib.sha256(raw).hexdigest()}}}),encoding="utf-8")
        self.patch_root = mock.patch.object(installer, "ROOT", self.root)
        self.patch_root.start()
        self.addCleanup(self.patch_root.stop)
        self.patch_sleep = mock.patch.object(installer.time, "sleep")
        self.patch_sleep.start()
        self.addCleanup(self.patch_sleep.stop)
        self.stdout = contextlib.redirect_stdout(io.StringIO())
        self.stderr = contextlib.redirect_stderr(io.StringIO())
        self.stdout.__enter__()
        self.stderr.__enter__()
        self.addCleanup(self.stdout.__exit__, None, None, None)
        self.addCleanup(self.stderr.__exit__, None, None, None)

    def test_utf8_chunks_are_at_most_1024_bytes_and_lossless(self):
        for text in ["", "a" * 1024, "a" * 1023 + "è⚡🚲" * 600, "🚲" * 1000]:
            pieces = list(installer.utf8_chunks(text))
            self.assertEqual("".join(pieces), text)
            self.assertTrue(all(0 < len(p.encode("utf-8")) <= 1024 for p in pieces))
            for p in pieces:
                self.assertEqual(p.encode("utf-8").decode("utf-8"), p)

    def test_version_tuple_numeric_order(self):
        self.assertEqual(installer.version_tuple("1.5.0"), (1, 5, 0))
        self.assertEqual(installer.version_tuple("2.0.1-beta2"), (2, 0, 1))
        self.assertGreater(installer.version_tuple("1.10.0"), installer.version_tuple("1.9.9"))
        for bad in [None, "", "old", "1.5"]:
            self.assertEqual(installer.version_tuple(bad), (0, 0, 0))

    def test_check_is_read_only_even_when_relay_is_on(self):
        client = FakeClient()
        client.status["output"] = True
        before = client.native.copy()
        installer.check(client)
        self.assertTrue(client.status["output"])
        self.assertEqual(client.native, before)
        self.assertTrue(all(name in {
            "Shelly.GetDeviceInfo", "Shelly.ListMethods", "Matter.GetConfig", "Switch.GetStatus", "Script.List"
        } for name, _ in client.calls))
        self.assertFalse((self.root / "shelly_config_backup.json").exists())

    def test_unknown_model_and_old_firmware_fail_without_changes(self):
        for key, value in [("model", "SONOFF-S60"), ("ver", "1.4.99")]:
            client = FakeClient()
            client.info[key] = value
            with self.assertRaises(RuntimeError):
                installer.check(client)
            self.assertEqual([name for name, _ in client.calls], ["Shelly.GetDeviceInfo"])

    def test_matter_enabled_stops_check_and_authentication_stays_local(self):
        client = FakeClient()
        client.info["auth_en"] = True
        client.matter = True
        with self.assertRaisesRegex(RuntimeError, "Matter"):
            installer.check(client)
        self.assertEqual(client.auth_count, 1)
        self.assertFalse(any(name.endswith("SetConfig") for name, _ in client.calls))

    def test_existing_named_script_or_running_script_is_never_overwritten(self):
        for scripts in [
            [{"id": 2, "name": installer.NAME, "running": False}],
            [{"id": 3, "name": "existing-user-script", "running": True}],
        ]:
            client = FakeClient()
            with self.assertRaises(RuntimeError):
                installer.install(client, client.info, scripts)
            self.assertEqual(client.calls, [])
            self.assertFalse((self.root / "shelly_config_backup.json").exists())

    def test_relay_on_prevents_installation(self):
        client = FakeClient()
        client.status["output"] = True
        with self.assertRaisesRegex(RuntimeError, "Switch the plug off"):
            installer.install(client, client.info, [])
        self.assertEqual([name for name, _ in client.calls], ["Switch.GetStatus"])

    def test_install_uploads_exact_utf8_preserves_native_protections_and_never_charges(self):
        client = FakeClient()
        before = client.native.copy()
        installer.install(client, client.info, [])
        self.assertEqual(client.uploaded, self.code)
        chunks = [params for name, params in client.calls if name == "Script.PutCode"]
        self.assertGreater(len(chunks), 1)
        self.assertFalse(chunks[0]["append"])
        self.assertTrue(all(piece["append"] for piece in chunks[1:]))
        self.assertTrue(all(len(piece["code"].encode("utf-8")) <= 1024 for piece in chunks))
        for setting in ("power_limit", "current_limit", "voltage_limit", "undervoltage_limit"):
            self.assertEqual(client.native[setting], before[setting])
        self.assertEqual(client.native["initial_state"], "off")
        self.assertFalse(client.native["auto_on"])
        self.assertTrue(client.native["auto_off"])
        self.assertFalse(client.native["autorecover_voltage_errors"])
        self.assertFalse(any(name == "Switch.Set" and params.get("on") for name, params in client.calls))
        self.assertTrue(client.enabled)
        self.assertTrue(client.running)
        backup = json.loads((self.root / "shelly_config_backup.json").read_text())
        self.assertEqual(backup["switch"], before)
        receipt = json.loads((self.root / "installation_receipt.json").read_text())
        self.assertEqual(receipt["dashboard"], "http://192.168.33.1/script/7/ui")
        self.assertEqual(len(client.opener.urls), 9)

    def test_tampered_release_is_rejected_before_configuration_changes(self):
        client=FakeClient()
        (self.root / "dist" / "Ebike_Smart_Charge.js").write_text("tampered",encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError,"integrity"):
            installer.install(client,client.info,[])
        self.assertEqual([name for name,_ in client.calls],["Switch.GetStatus"])

    def test_readback_failure_prevents_start_and_disables_new_script(self):
        client=FakeClient()
        client.fail_once["Script.GetCode"]=RuntimeError("readback rejected")
        with self.assertRaisesRegex(RuntimeError,"readback rejected"):
            installer.install(client,client.info,[])
        self.assertFalse(any(name=="Script.Start" for name,_ in client.calls))
        self.assertIn(("Script.SetConfig",{"id":7,"config":{"enable":False}}),client.calls)

    def test_failed_install_switches_off_disables_and_stops_only_new_script(self):
        client = FakeClient()
        client.fail_once["Script.Start"] = RuntimeError("start rejected")
        with self.assertRaisesRegex(RuntimeError, "start rejected"):
            installer.install(client, client.info, [])
        self.assertIn(("Switch.Set", {"id": 0, "on": False}), client.calls)
        self.assertIn(("Script.SetConfig", {"id": 7, "config": {"enable": False}}), client.calls)
        self.assertIn(("Script.Stop", {"id": 7}), client.calls)
        self.assertFalse((self.root / "installation_receipt.json").exists())
        self.assertFalse(any(name == "Script.Delete" for name, _ in client.calls))

    def test_cleanup_still_disables_script_if_switch_off_rpc_fails(self):
        client = FakeClient()
        client.fail_once["Script.Start"] = RuntimeError("start rejected")
        client.fail_once["Switch.Set"] = RuntimeError("OFF RPC rejected")
        with self.assertRaisesRegex(RuntimeError, "start rejected"):
            installer.install(client, client.info, [])
        cleanup = [(name, params) for name, params in client.calls
                   if name in {"Switch.Set", "Script.SetConfig", "Script.Stop"}]
        self.assertIn(("Script.SetConfig", {"id": 7, "config": {"enable": False}}), cleanup)
        self.assertIn(("Script.Stop", {"id": 7}), cleanup)


if __name__ == "__main__":
    unittest.main(verbosity=2)
