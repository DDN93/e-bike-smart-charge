# E-bike Smart Charge

**Local charging targets, delayed starts and energy estimates for Shelly Plug M Gen3 EU.**

E-bike Smart Charge runs directly on a compatible Shelly plug. Choose a target, enter the battery percentage shown on your bike, and let the plug manage the session. A phone is only needed to set up or view a charge; the controller works without Internet or an open browser.

![E-bike Smart Charge icon](ui/assets/icon-192.png)

**Release candidate 1.0.0-rc.4 · Installer update**

Already using the dashboard? **No reinstall is needed.** The plug still shows 1.0.0-rc.2 because its controller is unchanged.

For new installations, rc.4 checks that the relay is off and the script ID is new, keeps a separate backup for each attempt and verifies every block of code. If you interrupt an installation with Ctrl+C after changes begin, it attempts to turn the relay off and reports any recovery steps it could not confirm.

The English public build has been tested in simulation. A preceding controller build was checked on Plug M Gen3 EU with firmware 2.2.0. Observe the first real charge.

## Start here

- [Live English website](https://ddn93.github.io/e-bike-smart-charge/) · [Online picture guide](https://ddn93.github.io/e-bike-smart-charge/quick-start.html) · [Interactive simulated demo](https://ddn93.github.io/e-bike-smart-charge/demo.html)
- [Download the complete 1.0.0-rc.4 ZIP](https://github.com/DDN93/e-bike-smart-charge/releases/download/v1.0.0-rc.4/e-bike-smart-charge-1.0.0-rc.4.zip) · [Release notes](https://github.com/DDN93/e-bike-smart-charge/releases/tag/v1.0.0-rc.4)
- [Picture guide](docs/quick-start.md): numbered screenshots and a short sequence for each operation.
- [User manual](docs/manual.md): installation, battery setup, daily use, direct Wi-Fi and updates.
- [Offline demo](preview.html): download the repository or release ZIP, then open this file in a browser. GitHub displays HTML source rather than running it.
- **Installable script:** [dist/Ebike_Smart_Charge.js](dist/Ebike_Smart_Charge.js).
- **Project website:** the GitHub Pages deployment contains an English introduction, manual and interactive simulated demo. The demo never controls a real plug.

<!-- repository-only -->
## Cola Bear 2.0 version archive

The [separate Cola Bear 2.0 archive](https://github.com/DDN93/e-bike-smart-charge/tree/main/variants/cola-bear-2.0) preserves the Italian Varstrom Smart Charge 1.4.0 application previously verified on a plug, including its original branding, local Home icons, source and a dedicated download ZIP. It also documents the 48 V / 20 Ah / 3 A reference setup and same-ID recovery procedure. The generic English release remains at the repository root; the dedicated archive is downloaded separately.

The [Cola Bear 2.0 ZIP](https://raw.githubusercontent.com/DDN93/e-bike-smart-charge/main/variants/cola-bear-2.0/Varstrom_Smart_Charge_Cola_Bear_2.0_v1.4.0.zip) now includes **Italian installer revision 2** for new or reset plugs. The 1.4.0 script remains unchanged. If it already works, no action is needed. The [Italian recovery guide](https://github.com/DDN93/e-bike-smart-charge/blob/main/variants/cola-bear-2.0/RIPRISTINO.md) explains how to preserve an existing script ID or set up a replacement plug.
<!-- /repository-only -->

## What it does

| Feature | Behaviour |
| --- | --- |
| Targets | Storage 50%, daily 80%, longer range 90%, custom 30–95%, full charge |
| Delayed start | Now, 30/60/90/120 minutes, or a whole custom delay of 1–240 minutes |
| Estimates | AC energy measured by the plug, estimated battery energy and dynamic time remaining |
| Calibration | Optional measured end percentage improves later partial-charge estimates |
| Restart | Relay starts off; interrupted or scheduled sessions do not resume automatically |
| Connectivity | Home LAN or direct connection to the protected Shelly Wi-Fi access point |

The plug does not read the battery BMS. Percentages are estimates; the charger and battery protections remain responsible for charging regulation. Full-charge mode uses the charger and a time limit, rather than a claimed measurement of 100% SOC.

## Compatibility

This first public release accepts **Shelly Plug M Gen3 EU, model `S3PL-30110EU`**, with **official stable firmware 2.2.0 or later**, scripting and power/energy metering available. Later firmware still needs validation. Matter must be disabled for scripting on this model; review existing Matter integrations before changing it. Other Shelly models are outside this release.

## Quick installation

Extract the complete ZIP. Use Python 3.9 or later. No third-party packages are needed. To check the installer and bundled controller versions offline, run `python tools/install.py --version`.

For a new installation, physically disconnect the charger and switch the relay off. Connect to the plug on your local network. Replace the direct Wi-Fi address below with the plug’s actual IP if you use a home network.

```sh
python tools/install.py --host 192.168.33.1 --check
```

Continue only if the check succeeds, the relay shows OFF and the plug has no existing E-bike Smart Charge script. If the check reports an existing ID, keep it and see [section 11 of the manual](docs/manual.md#11-update-while-keeping-your-settings).

```sh
python tools/install.py --host 192.168.33.1 --install
```

The installer asks for the existing local password if necessary, creates a new script, verifies code readback, checks all web resources and enables service startup. It does not start a charging session or configure Wi-Fi passwords.

Open the exact dashboard URL printed by the installer, then set the values from **your own** battery and charger labels. Initial values are examples and are not confirmed. See the [manual](docs/manual.md) for browser-only installation and same-ID updates.

## Build and test

Python 3.9+ and Node.js 22+; no npm or pip dependencies:

```sh
python tools/build.py
python tools/site.py
python tools/check.py
```

The build embeds gzip web resources and small local icons, keeps five HTTP endpoints and checks the 65,535-byte script budget. Tests cover the controller, UI, installer, icons and release integrity using simulated devices. The repository runs these checks and publishes the manual through GitHub Pages. `VERSION` identifies the package. `dist/manifest.json` identifies the bundled controller.

## Project files

`src/` contains the controller, `ui/` the device interface, `dist/` the installable script, `tools/` the build and installer, `tests/` the offline checks, and `docs/` the public site and manual.

No device credentials, private network configuration, full device-state exports or charging history belong in this repository. The bike-specific archive contains application code and a nonsecret reference profile only. Local installation backups and receipts are ignored by Git.

Maintainers can create a clean release ZIP with `python tools/package.py`. Enable GitHub Pages with **GitHub Actions** as the source to use the included website workflow. The website contains no real device connection settings.

Independent community project, not affiliated with Shelly or any bicycle manufacturer. Code and the original project icon are available under the [MIT license](LICENSE).
