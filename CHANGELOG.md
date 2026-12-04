# Changelog

## 1.0.0-rc.2

Public English release candidate.

- Complete download now includes the standalone offline preview.
- Picture-guide links open rendered HTML documentation online.
- Distribution checks cover required installer, preview and manual files.

The initial rc.1 download is superseded by this complete package.

- Neutral E-bike Smart Charge name, bike-independent interface and original battery icon.
- Fully English interface, controller messages, installer and user manual.
- Local web interface, partial charging targets, full mode, delayed start, dynamic ETA and optional calibration.
- Compact gzip assets loaded in small responses; five HTTP endpoints and a checked script upload budget.
- Installation integrity checks, complete device code readback and all UI asset requests before enabling startup.
- Static introduction, manual and simulated demo prepared for GitHub Pages.
- Firmware floor 2.2.0; this release accepts only Shelly Plug M Gen3 EU `S3PL-30110EU`.
- New installations require explicit confirmation of battery and charger label values.

Charging algorithms and compatible storage field formats are retained from the preceding controller implementation. The new name, version and token prefix do not migrate or locate an existing script automatically. Use the same-ID update procedure only when deliberately updating a compatible installation, with a backup.

Validation is described in the user manual and test report. The public English binary has not replaced the existing private installation.
