# Changelog

## 1.0.0-rc.4 · 13 December 2026

Use the rc.4 ZIP for new installations. Existing users can keep their installed dashboard. The controller, interface, electrical protection settings and saved data formats are unchanged from 1.0.0-rc.2.

- `--version` shows both versions offline. `--check` reports an existing E-bike Smart Charge ID and points to the same-ID update guide.
- Installation stops if the relay state, output configuration or script list cannot be confirmed. A missing, invalid or reused script ID cannot receive uploads or cleanup commands.
- Each attempt keeps its own backup, even when several attempts happen within one second.
- The installer checks the original file bytes, every upload count and every block read back before startup. The receipt records successful code verification.
- Ctrl+C during installation triggers the same recovery attempts as an error. The installer names any unconfirmed commands and keeps the original error visible.
- Offline tests now exercise the full packaged script, malformed replies, interrupted installations and missing dashboard resources.

## 1.0.0-rc.3 · 13 December 2026

This update is for new installations. If your dashboard already works, keep the installed script and your settings. The controller and dashboard are byte-for-byte identical to 1.0.0-rc.2.

- Both installer commands check for all 12 required operations after device discovery. The installer lists missing operations before writing to the plug.
- A rejected first configuration write or a lost reply now triggers an attempt to switch the relay off. The installer only disables startup and stops a script when it has received the new script ID.
- The manual explains how to inspect an incomplete installation. The local receipt records the installer and controller versions separately.
- Offline tests cover missing operations, a malformed list, backup errors and lost replies. No charging behaviour, electrical protection limits or saved data formats changed.

This installer has been superseded by rc.4. Earlier packages remain available for reference.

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
