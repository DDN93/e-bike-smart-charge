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
        self.empty_asset = None

    def open(self, url, timeout):
        self.urls.append(url)
        if self.empty_asset and url.endswith("/" + self.empty_asset):
            return AssetResponse(b"")
        return AssetResponse()


class FakeClient:
    def __init__(self):
        self.base = "http://192.168.33.1"
        self.opener = FakeOpener()
        self.calls = []
        self.fail_once = {}
        self.reply_once = {}
        self.corrupt_readback = None
        self.fail_after_apply = {}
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
        result = self._respond(method, params)
        if method in self.reply_once:
            return self.reply_once.pop(method)
        # A timeout can hide a write already applied by the plug.
        if method in self.fail_after_apply:
            raise self.fail_after_apply.pop(method)
        return result

    def _respond(self, method, params):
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
            was_on = self.status["output"]
            self.status["output"] = params["on"]
            return {"was_on": was_on}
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
            result = {"data": raw[params["offset"]:end].decode("utf-8"), "left": len(raw) - end}
            if self.corrupt_readback == "data":
                result["data"] = "!" + result["data"][1:]
            if self.corrupt_readback == "trailing" and end == len(raw):
                result["left"] += 1
            if self.corrupt_readback == "early" and params["offset"] == 0:
                result["left"] = 0
            return result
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
        self.code = "a" * 1023 + "🚲" + "b" * 1020 + "⚡" + "var x = 1;\n" * 400
        raw = self.code.encode("utf-8")
        (self.root / "dist" / "Ebike_Smart_Charge.js").write_bytes(raw)
        manifest = {"version": "test-controller", "files": {
            "dist/Ebike_Smart_Charge.js": {"bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest()}
        }}
        (self.root / "dist" / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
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

    def test_version_reads_the_package_without_a_network_client(self):
        with mock.patch.object(installer, "Client") as client, contextlib.redirect_stdout(io.StringIO()) as output:
            self.assertEqual(installer.main(["--version"]), 0)
        client.assert_not_called()
        version = (FILE.parents[1] / "VERSION").read_text(encoding="utf-8").strip()
        self.assertIn("E-bike Smart Charge installer " + version, output.getvalue())
        self.assertIn("Bundled controller test-controller", output.getvalue())
        self.assertEqual(list(self.root.iterdir()), [self.root / "dist"])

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

    def test_both_cli_modes_require_every_install_and_recovery_rpc(self):
        # Keep this inventory independent of the installer's own allowlist.
        discovery = ["Shelly.GetDeviceInfo", "Shelly.ListMethods"]
        required = ALL_METHODS.difference(discovery, {"Matter.GetConfig"})
        for missing in sorted(required):
            for mode in ("--check", "--install"):
                with self.subTest(missing=missing, mode=mode):
                    client = FakeClient()
                    client.methods.remove(missing)
                    with mock.patch.object(installer, "Client", return_value=client), \
                            mock.patch.object(installer, "install") as install:
                        rc = installer.main(["--host", "plug.invalid", mode])
                    self.assertEqual(rc, 1)
                    install.assert_not_called()
                    self.assertEqual([name for name, _ in client.calls], discovery)
                    self.assertEqual(client.opener.urls, [])
                    self.assertEqual(list(self.root.iterdir()), [self.root / "dist"])

    def test_preflight_names_all_missing_methods_in_order(self):
        client = FakeClient()
        missing = ["Script.List", "Script.SetConfig", "Script.Stop", "Switch.GetConfig", "Switch.Set"]
        client.methods = sorted(ALL_METHODS.difference(missing))
        with self.assertRaises(RuntimeError) as error:
            installer.check(client)
        self.assertIn(", ".join(missing), str(error.exception))
        self.assertEqual(len(client.calls), 2)

    def test_discovery_errors_abort_before_installation(self):
        for method in ("Shelly.GetDeviceInfo", "Shelly.ListMethods"):
            with self.subTest(method=method):
                client = FakeClient()
                client.fail_once[method] = TimeoutError("discovery error")
                with mock.patch.object(installer, "Client", return_value=client):
                    self.assertEqual(installer.main(["--host", "plug.invalid", "--install"]), 1)
                self.assertEqual(client.calls[-1], (method, {}))
                self.assertEqual(list(self.root.iterdir()), [self.root / "dist"])

    def test_invalid_method_inventory_fails_before_followup_rpcs(self):
        for methods in (None, "Script.List", dict.fromkeys(sorted(ALL_METHODS)), sorted(ALL_METHODS) + [None]):
            with self.subTest(methods=methods):
                client = FakeClient()
                client.methods = methods
                with self.assertRaisesRegex(RuntimeError, "Shelly.ListMethods"):
                    installer.check(client)
                self.assertEqual(len(client.calls), 2)

    def test_matter_query_is_optional_when_not_advertised(self):
        client = FakeClient()
        client.methods.remove("Matter.GetConfig")
        installer.check(client)
        self.assertNotIn("Matter.GetConfig", [name for name, _ in client.calls])

    def test_malformed_preflight_replies_stop_both_modes(self):
        replies = {
            "Shelly.GetDeviceInfo": [None, {"model": "S3PL-30110EU", "ver": 2}],
            "Matter.GetConfig": [None, {}, {"enable": 0}],
            "Switch.GetStatus": [None, {}, {"output": False, "aenergy": None, "apower": 0},
                                 {"output": 0, "aenergy": {"total": 0}, "apower": 0}],
            "Script.List": [None, {}, {"scripts": None}, {"scripts": [None]},
                            {"scripts": [{"id": True, "name": "other", "running": False}]},
                            {"scripts": [{"id": 2, "name": "other"}]},
                            {"scripts": [{"id": 2, "running": False}]}],
        }
        for method, values in replies.items():
            for value in values:
                for mode in ("--check", "--install"):
                    with self.subTest(method=method, reply=value, mode=mode):
                        client = FakeClient()
                        client.reply_once[method] = value
                        with mock.patch.object(installer, "Client", return_value=client):
                            self.assertEqual(installer.main([mode]), 1)
                        self.assertEqual(client.calls[-1][0], method)
                        self.assertFalse(any(m.endswith(".SetConfig") for m, _ in client.calls))
                        self.assertEqual(list(self.root.iterdir()), [self.root / "dist"])

    def test_unknown_model_and_old_firmware_fail_without_changes(self):
        for key, value in [("model", "SONOFF-S60"), ("model", "S3PL-00112EU"), ("ver", "2.1.99"), ("ver", "1.4.99")]:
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
        self.assertEqual([p for m, p in client.calls if m == "Switch.SetConfig"], [
            {"id": 0, "config": {
                "initial_state": "off", "auto_on": False, "auto_off": True,
                "auto_off_delay": 60, "autorecover_voltage_errors": False,
            }},
        ])
        self.assertEqual(client.native["initial_state"], "off")
        self.assertEqual(client.native["auto_off_delay"], 60)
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
        self.assertEqual(receipt["version"], (FILE.parents[1] / "VERSION").read_text(encoding="utf-8").strip())
        self.assertEqual(receipt["controller_version"], "test-controller")
        self.assertIs(receipt["code_readback_verified"], True)
        self.assertEqual(client.opener.urls, [client.base + "/script/7/" + part for part in (
            "ui", "style", "client?part=0", "client?part=1", "client?part=2", "client?part=3",
            "client?asset=icon180-v1", "client?asset=icon192-v1", "client?asset=manifest-v1",
        )])

    def test_full_english_package_on_a_simulated_plug(self):
        # The CLI exercises the actual packaged script. No sockets or real device.
        client = FakeClient()
        client.sid = 1
        for name in ("Ebike_Smart_Charge.js", "manifest.json"):
            (self.root / "dist" / name).write_bytes((FILE.parents[1] / "dist" / name).read_bytes())
        with mock.patch.object(installer, "Client", return_value=client):
            self.assertEqual(installer.main(["--host", "plug.invalid", "--install"]), 0)
        raw = client.uploaded.encode("utf-8")
        self.assertEqual(raw, (FILE.parents[1] / "dist" / "Ebike_Smart_Charge.js").read_bytes())
        manifest = json.loads((self.root / "dist" / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["files"]["dist/Ebike_Smart_Charge.js"],
                         {"bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest()})
        receipt = json.loads((self.root / "installation_receipt.json").read_text(encoding="utf-8"))
        self.assertEqual(receipt["controller_version"], manifest["version"])
        self.assertIs(receipt["code_readback_verified"], True)
        self.assertIn(("Script.Create", {"name": "E-bike Smart Charge"}), client.calls)
        self.assertEqual(sum(m == "Script.PutCode" for m, _ in client.calls), (len(raw) + 1023) // 1024)
        reads = [p for m, p in client.calls if m == "Script.GetCode"]
        self.assertEqual(len(reads), (len(raw) + 2047) // 2048)
        offset = 0
        for p in reads:
            self.assertEqual(p["offset"], offset)
            self.assertEqual(p["id"], 1)
            self.assertTrue(0 < p["len"] <= 2048)
            offset += p["len"]
        self.assertEqual(offset, len(raw))
        self.assertEqual(len(client.opener.urls), 9)
        self.assertFalse(any(m == "Switch.Set" or m == "Script.Delete" for m, _ in client.calls))
        self.assertEqual(client.calls[-1], ("Script.SetConfig", {"id": 1, "config": {"enable": True}}))

    def test_intermediate_upload_length_error_aborts_before_the_next_chunk(self):
        for reply in (None, {}, {"len": 1024}, {"len": "1023"}):
            with self.subTest(reply=reply):
                client = FakeClient()
                client.reply_once["Script.PutCode"] = reply
                with self.assertRaisesRegex(RuntimeError, "length"):
                    installer.install(client, client.info, [])
                # The first full character after 1023 bytes needs four bytes.
                self.assertEqual(client.uploaded, "a" * 1023)
                self.assertFalse(any(m in ("Script.GetCode", "Script.Start") for m, _ in client.calls))
                self.assertEqual(client.calls[-1], ("Script.Stop", {"id": 7}))

    def test_bad_readback_even_at_the_same_length_prevents_start(self):
        for fault in ("data", "early", "trailing"):
            with self.subTest(fault=fault):
                client = FakeClient()
                client.corrupt_readback = fault
                with self.assertRaisesRegex(RuntimeError, "readback"):
                    installer.install(client, client.info, [])
                self.assertNotIn("Script.Start", [m for m, _ in client.calls])
                if fault == "early":
                    self.assertEqual(sum(m == "Script.GetCode" for m, _ in client.calls), 1)
                self.assertEqual(client.calls[-3:], [
                    ("Switch.Set", {"id": 0, "on": False}),
                    ("Script.SetConfig", {"id": 7, "config": {"enable": False}}),
                    ("Script.Stop", {"id": 7}),
                ])
                self.assertFalse((self.root / "installation_receipt.json").exists())

    def test_invalid_or_reused_id_never_receives_script_commands(self):
        for invalid in (None, -1, 0, True, "2", 2):
            with self.subTest(invalid=invalid):
                client = FakeClient()
                client.sid = invalid
                with self.assertRaisesRegex(RuntimeError, "new script ID"):
                    installer.install(client, client.info, [{"id": 2, "name": "existing"}])
                self.assertEqual([m for m, _ in client.calls if m.startswith("Script.")], ["Script.Create"])
                self.assertEqual(client.calls[-1], ("Switch.Set", {"id": 0, "on": False}))
                self.assertFalse((self.root / "installation_receipt.json").exists())

    def test_missing_ui_part_or_icon_prevents_autostart(self):
        for asset in installer.UI_ASSETS:
            with self.subTest(asset=asset):
                client = FakeClient()
                client.opener.empty_asset = asset
                with self.assertRaisesRegex(RuntimeError, "UI asset"):
                    installer.install(client, client.info, [])
                self.assertEqual([p["config"]["enable"] for m, p in client.calls if m == "Script.SetConfig"],
                                 [False])
                self.assertFalse(client.running)
                self.assertFalse((self.root / "installation_receipt.json").exists())

    def test_keyboard_interrupt_during_first_write_requests_off(self):
        client = FakeClient()
        client.fail_after_apply["Switch.SetConfig"] = KeyboardInterrupt()
        with mock.patch.object(installer, "Client", return_value=client):
            self.assertEqual(installer.main(["--host", "plug.invalid", "--install"]), 130)
        self.assertEqual(client.calls[-1], ("Switch.Set", {"id": 0, "on": False}))
        self.assertNotIn("Script.Create", [m for m, _ in client.calls])

    def test_interrupted_autostart_attempts_all_recovery_steps_even_if_interrupted_again(self):
        client = FakeClient()
        client.fail_after_apply["Script.SetConfig"] = KeyboardInterrupt()
        client.fail_once["Switch.Set"] = KeyboardInterrupt()
        with mock.patch.object(installer, "Client", return_value=client), \
                contextlib.redirect_stderr(io.StringIO()) as errors:
            self.assertEqual(installer.main(["--install"]), 130)
        self.assertIn("Unconfirmed operations: Switch.Set", errors.getvalue())
        self.assertEqual(client.calls[-3:], [
            ("Switch.Set", {"id": 0, "on": False}),
            ("Script.SetConfig", {"id": 7, "config": {"enable": False}}),
            ("Script.Stop", {"id": 7}),
        ])
        self.assertFalse(client.running or client.enabled)
        self.assertFalse((self.root / "installation_receipt.json").exists())

    def test_unconfirmed_relay_or_invalid_config_blocks_all_writes(self):
        for method, response in (
            ("Switch.GetStatus", None), ("Switch.GetStatus", {}), ("Switch.GetStatus", {"output": 0}),
            ("Switch.GetConfig", None), ("Switch.GetConfig", {}), ("Switch.GetConfig", {"id": False}),
            ("Switch.GetConfig", {"id": 1}), ("Switch.GetConfig", {"id": "0"}),
        ):
            with self.subTest(method=method, response=response):
                client = FakeClient()
                client.reply_once[method] = response
                with self.assertRaises(RuntimeError):
                    installer.install(client, client.info, [])
                self.assertEqual(client.calls[-1][0], method)
                self.assertTrue(all(m in ("Switch.GetStatus", "Switch.GetConfig") for m, _ in client.calls))
                self.assertEqual(list(self.root.iterdir()), [self.root / "dist"])

    def test_invalid_startup_confirmation_never_enables_autostart(self):
        for method, reply in (
            ("Script.GetStatus", None), ("Script.GetStatus", {"running": "false"}),
            ("HTTP GET", None), ("HTTP GET", {"ready": "false", "relay": False}),
            ("HTTP GET", {"ready": True, "relay": 0}),
        ):
            with self.subTest(method=method, reply=reply):
                client = FakeClient()
                if method == "HTTP GET":
                    client.request = mock.Mock(return_value=reply)
                else:
                    client.reply_once[method] = reply
                with self.assertRaises(RuntimeError):
                    installer.install(client, client.info, [])
                self.assertEqual([p["config"]["enable"] for m, p in client.calls if m == "Script.SetConfig"],
                                 [False])
                self.assertFalse(client.running)
                self.assertFalse((self.root / "installation_receipt.json").exists())

    def test_changed_line_endings_and_empty_files_fail_before_backup(self):
        raw = self.code.encode("utf-8")
        for data in (raw.replace(b"\n", b"\r\n"), b""):
            client = FakeClient()
            (self.root / "dist" / "Ebike_Smart_Charge.js").write_bytes(data)
            if not data:
                # Empty files must fail even if the manifest happens to match.
                path = self.root / "dist" / "manifest.json"
                manifest = json.loads(path.read_text(encoding="utf-8"))
                manifest["files"][installer.SCRIPT_PATH] = {"bytes": 0, "sha256": hashlib.sha256(data).hexdigest()}
                path.write_text(json.dumps(manifest), encoding="utf-8")
            with self.assertRaisesRegex(RuntimeError, "integrity"):
                installer.install(client, client.info, [])
            self.assertEqual([m for m, _ in client.calls], ["Switch.GetStatus"])
            self.assertEqual(list(self.root.iterdir()), [self.root / "dist"])

    def test_tampered_release_is_rejected_before_configuration_changes(self):
        client=FakeClient()
        (self.root / "dist" / "Ebike_Smart_Charge.js").write_text("tampered",encoding="utf-8")
        with self.assertRaisesRegex(RuntimeError,"integrity"):
            installer.install(client,client.info,[])
        self.assertEqual([name for name,_ in client.calls],["Switch.GetStatus"])

    def test_config_read_error_does_not_trigger_cleanup_or_write_a_backup(self):
        client = FakeClient()
        client.fail_once["Switch.GetConfig"] = RuntimeError("config read rejected")
        with self.assertRaisesRegex(RuntimeError, "config read rejected"):
            installer.install(client, client.info, [])
        self.assertEqual([m for m, _ in client.calls], ["Switch.GetStatus", "Switch.GetConfig"])
        self.assertEqual(list(self.root.iterdir()), [self.root / "dist"])

    def test_backup_must_succeed_before_any_write_or_cleanup(self):
        client = FakeClient()
        with mock.patch.object(installer, "save_backup", side_effect=OSError("backup failed")):
            with self.assertRaisesRegex(OSError, "backup failed"):
                installer.install(client, client.info, [])
        self.assertEqual([m for m, _ in client.calls], ["Switch.GetStatus", "Switch.GetConfig"])

    def test_retries_do_not_replace_previous_backups(self):
        client = FakeClient()
        with mock.patch.object(installer.time, "strftime", return_value="20261213_100000"):
            for attempt in range(3):
                client.native["auto_off_delay"] = 100 + attempt
                client.fail_once["Switch.SetConfig"] = RuntimeError("write rejected")
                with self.assertRaisesRegex(RuntimeError, "write rejected"):
                    installer.install(client, client.info, [])
        backups = list(self.root.glob("shelly_config_backup*.json"))
        delays = [json.loads(p.read_text(encoding="utf-8"))["switch"]["auto_off_delay"] for p in backups]
        self.assertEqual(sorted(delays), [100, 101, 102])

    def test_check_locates_existing_id_and_install_leaves_it_alone(self):
        for option, expected in (("--check", 0), ("--install", 1)):
            with self.subTest(option=option):
                client = FakeClient()
                client.scripts = [{"id": 1, "name": "E-bike Smart Charge", "running": True}]
                with mock.patch.object(installer, "Client", return_value=client), \
                        contextlib.redirect_stdout(io.StringIO()) as output:
                    self.assertEqual(installer.main(["--host", "plug.invalid", option]), expected)
                self.assertIn("ID 1", output.getvalue())
                self.assertIn("docs/manual.html", output.getvalue())
                self.assertEqual([m for m, _ in client.calls], [
                    "Shelly.GetDeviceInfo", "Shelly.ListMethods", "Matter.GetConfig",
                    "Switch.GetStatus", "Script.List"])
                self.assertEqual(list(self.root.iterdir()), [self.root / "dist"])

    def test_first_write_rejected_or_reply_lost_only_requests_off(self):
        for applied in (False, True):
            with self.subTest(applied=applied):
                client = FakeClient()
                before = client.native.copy()
                existing = set(self.root.glob("shelly_config_backup*.json"))
                if applied:
                    error = TimeoutError("lost reply")
                    client.fail_after_apply["Switch.SetConfig"] = error
                else:
                    error = RuntimeError("write rejected")
                    client.fail_once["Switch.SetConfig"] = error
                with self.assertRaises(type(error)) as caught:
                    installer.install(client, client.info, [{"id": 2, "name": "unrelated"}])
                self.assertIs(caught.exception, error)
                self.assertEqual([m for m, _ in client.calls], [
                    "Switch.GetStatus", "Switch.GetConfig", "Switch.SetConfig", "Switch.Set"])
                self.assertEqual(client.calls[-1], ("Switch.Set", {"id": 0, "on": False}))
                self.assertEqual(client.native != before, applied)
                new_backups = set(self.root.glob("shelly_config_backup*.json")) - existing
                self.assertEqual(len(new_backups), 1)
                backup = json.loads(new_backups.pop().read_text(encoding="utf-8"))
                self.assertEqual(backup["switch"], before)
                self.assertFalse((self.root / "installation_receipt.json").exists())

    def test_failed_off_does_not_mask_first_write_error(self):
        client = FakeClient()
        client.fail_after_apply["Switch.SetConfig"] = TimeoutError("lost reply")
        client.fail_once["Switch.Set"] = RuntimeError("OFF rejected")
        with contextlib.redirect_stderr(io.StringIO()) as errors:
            with self.assertRaisesRegex(TimeoutError, "lost reply"):
                installer.install(client, client.info, [])
        self.assertIn("Cannot verify the final state", errors.getvalue())
        self.assertEqual(client.calls[-1], ("Switch.Set", {"id": 0, "on": False}))
        self.assertFalse(any(m.startswith("Script.") for m, _ in client.calls))
        self.assertFalse((self.root / "installation_receipt.json").exists())

    def test_unknown_script_id_never_targets_an_existing_script(self):
        client = FakeClient()
        client.fail_after_apply["Script.Create"] = TimeoutError("unknown script ID")
        with self.assertRaisesRegex(TimeoutError, "unknown script ID"):
            installer.install(client, client.info, [{"id": 2, "name": "unrelated"}])
        self.assertEqual(client.calls[-1], ("Switch.Set", {"id": 0, "on": False}))
        self.assertEqual([m for m, _ in client.calls if m.startswith("Script.")], ["Script.Create"])

    def test_lost_autostart_reply_disables_and_stops_only_new_script(self):
        client = FakeClient()
        client.fail_after_apply["Script.SetConfig"] = TimeoutError("autostart lost")
        with self.assertRaisesRegex(TimeoutError, "autostart lost"):
            installer.install(client, client.info, [{"id": 2, "name": "unrelated"}])
        self.assertEqual(client.calls[-4:], [
            ("Script.SetConfig", {"id": 7, "config": {"enable": True}}),
            ("Switch.Set", {"id": 0, "on": False}),
            ("Script.SetConfig", {"id": 7, "config": {"enable": False}}),
            ("Script.Stop", {"id": 7}),
        ])
        self.assertFalse(client.running)
        self.assertFalse(client.enabled)
        self.assertFalse((self.root / "installation_receipt.json").exists())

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

    def test_all_unconfirmed_operations_are_named_without_masking_original_error(self):
        client = FakeClient()
        original = RuntimeError("start rejected")
        client.fail_once["Script.Start"] = original
        for name in ("Switch.Set", "Script.SetConfig", "Script.Stop"):
            client.fail_once[name] = TimeoutError(name)
        with contextlib.redirect_stderr(io.StringIO()) as errors:
            with self.assertRaises(RuntimeError) as caught:
                installer.install(client, client.info, [])
        self.assertIs(caught.exception, original)
        self.assertIn("Unconfirmed operations: Switch.Set, Script.SetConfig, Script.Stop", errors.getvalue())
        self.assertFalse((self.root / "installation_receipt.json").exists())


if __name__ == "__main__":
    unittest.main(verbosity=2)
