# Varstrom Smart Charge — Cola Bear 2.0 archive

**The Italian application previously installed and verified on a Shelly Plug M Gen3 EU for a Varstrom Cola Bear 2.0.** This archive is separate from the generic English E-bike Smart Charge release at the repository root.

- [Download the complete Cola Bear 2.0 ZIP](https://github.com/DDN93/e-bike-smart-charge/raw/refs/heads/main/variants/cola-bear-2.0/Varstrom_Smart_Charge_Cola_Bear_2.0_v1.4.0.zip)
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

Use the same script slot when recovering an existing compatible installation. Deleting the slot can lose its stored settings, calibration and last-session summary. See [RIPRISTINO.md](RIPRISTINO.md) before uploading anything.

Wi-Fi credentials, SSID, administrative credentials, device MAC/serial identifiers, home-LAN address, live request tokens, charging history and persistent calibration are excluded. This is an application-code archive with a nonsecret reference profile, not a complete device-state backup.

## Offline verification

```sh
python tools/check_archive.py
```

The check verifies the archived code hash, all file checksums and the complete ZIP when present. It never contacts or changes a plug.

To rebuild from source, use `python tools/build.py`. The archived `dist/Varstrom_Smart_Charge.js` is the authoritative exact installed copy; gzip output can vary with Python/zlib versions. The local rebuild used for this archive was compared against that installed copy.

This is an unofficial community configuration. See [NOTICE.md](NOTICE.md) for the retained third-party logo provenance and the [MIT license](LICENSE) for project software.
