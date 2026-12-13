# Varstrom Smart Charge — Cola Bear 2.0 archive

**The Italian application previously installed and verified on a Shelly Plug M Gen3 EU for a Varstrom Cola Bear 2.0.** This archive is separate from the generic English E-bike Smart Charge release at the repository root.

**13 December 2026 · Installer revision 2.** The computer installer now checks all required operations, verifies the script after upload and attempts switch-off even if the first write fails. A working plug needs no update. Its original 1.4.0 script is unchanged.

- [Download the complete Cola Bear 2.0 ZIP with installer revision 2](https://raw.githubusercontent.com/DDN93/e-bike-smart-charge/main/variants/cola-bear-2.0/Varstrom_Smart_Charge_Cola_Bear_2.0_v1.4.0.zip)
- [ZIP checksum](https://raw.githubusercontent.com/DDN93/e-bike-smart-charge/main/variants/cola-bear-2.0/Varstrom_Smart_Charge_Cola_Bear_2.0_v1.4.0.zip.sha256) · [Italian installer](tools/install.py)
- [Italian recovery instructions](RIPRISTINO.md)
- [Exact installable script](dist/Varstrom_Smart_Charge.js)
- [Battery and charger reference profile](profile.json)
- [Archive provenance](provenance.json)

The installable script is **56,900 bytes**, version **1.4.0**, with gzip web resources and local Home-screen icons. Its SHA256 is:

```text
9ac6cd8872ecdbdea1be86f99712977445424a2800401650e3767b262d973f6a
```

It is byte-for-byte identical to the script read back from the plug during the completed installation. At the time this archive was prepared, a fresh connection to the plug was unavailable; the owner confirmed that the installed script had not changed. The previously verified device was a Shelly Plug M Gen3 EU `S3PL-30110EU`, firmware 2.2.0, using script ID 1.

## Cola Bear 2.0 reference profile

| Item | Verified setup value |
| --- | --- |
| Battery | 48 V nominal, 20 Ah, 960 Wh; model FP4820R0BC |
| Charger | 54.6 V maximum DC output, 3 A; model FY1695463000 |
| App battery-voltage field | 48 V |
| Initial efficiency | 90%, estimated rather than measured |
| Full-charge time limit | 8 hours |
| Low-power stopping | Disabled |

These are reference values from the original setup, not an export of current live storage. They are not applied automatically. Check the physical labels again if the battery or charger is replaced. Matching the bike name alone does not establish that another battery/charger combination has these specifications.

## Contents and recovery

The ZIP contains the exact device script, readable source, Italian UI, original Home icons, standalone simulated preview, build tools, offline tests and recovery instructions. The script retains its original name and the `COLA BEAR 2.0` heading. The source and built script were preserved; no charging algorithms were changed for this archive.

**Existing installation** — Keep the same script ID when recovering an existing compatible installation. Deleting it can lose stored settings, calibration and the last session summary. See section 3A in [RIPRISTINO.md](RIPRISTINO.md).

**New or reset plug** — Follow section 3B in [RIPRISTINO.md](RIPRISTINO.md) with the charger physically disconnected. The installer creates a new script and refuses to overwrite an existing one. Section 3C covers interrupted installations.

Wi-Fi credentials, SSID, administrative credentials, device MAC/serial identifiers, home-LAN address, live request tokens, charging history and persistent calibration are excluded. This is an application-code archive with a nonsecret reference profile, not a complete device-state backup.

## Offline verification

```sh
python tools/install.py --version
python tools/check_archive.py
```

The first command identifies revision 2, even though the archive filename still says 1.4.0. The second verifies the archived code hash, all file checksums and the ZIP when present. Both commands are offline.

To rebuild from source, use `python tools/build.py`. The archived `dist/Varstrom_Smart_Charge.js` is the authoritative exact installed copy; gzip output can vary with Python/zlib versions. The local rebuild used for this archive was compared against that installed copy.

This is an unofficial community configuration. See [NOTICE.md](NOTICE.md) for the retained third-party logo provenance and the [MIT license](LICENSE) for project software.
