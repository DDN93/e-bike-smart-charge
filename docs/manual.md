# E-bike Smart Charge — user manual

Package 1.0.0-rc.4 · English public release candidate

**Already using the dashboard?** You can keep using it. This update changes the installer on your computer. The controller on the plug and the demo still show 1.0.0-rc.2. No reinstall, reset or settings change is needed for this update.

Prefer pictures? Follow the [illustrated quick-start guide](quick-start.md), with numbered screenshots and short instructions.

## 1. What you need

- Shelly Plug M Gen3 EU, model `S3PL-30110EU`.
- Official stable firmware 2.2.0 or later, with Scripts available and power/energy readings working. Later firmware is not automatically considered tested.
- A compatible e-bike battery and its correct charger. The app switches AC power to that charger.
- A phone or computer connected to the same local network as the plug, or to its own Wi-Fi access point.

This release is limited to that exact plug model. Review existing automations, schedules, actions and other integrations that can switch its output before dedicating it to charging. The official device documentation says scripting is available when Matter is disabled. Review existing Matter integrations first; the installer does not disable Matter or reset the device.

## 2. Install on a new plug

Physically disconnect the charger from the Shelly and leave its relay off throughout installation and restart checks.

Download and extract the [complete 1.0.0-rc.4 ZIP](https://github.com/DDN93/e-bike-smart-charge/releases/download/v1.0.0-rc.4/e-bike-smart-charge-1.0.0-rc.4.zip). Keep the folder structure intact. Use Python 3.9 or later and open a terminal in the extracted folder.

### Check the versions offline

```sh
python tools/install.py --version
```

The installer should show **1.0.0-rc.4** and the bundled controller **1.0.0-rc.2**. This command reads the package on your computer without connecting to a plug.

### Check the plug

Connect to the plug’s Wi-Fi or your home network. The examples use the direct Wi-Fi address. On a home network, replace it in both commands with the plug’s IP address.

```sh
python tools/install.py --host 192.168.33.1 --check
```

This check reads the device without changing settings or creating a backup. It can report an ON relay.

- **Existing E-bike Smart Charge ID** — keep the ID and skip installation. If the dashboard works, you are done. See [section 11](#11-update-while-keeping-your-settings) for future controller updates.
- **Relay ON or unknown** — keep the charger disconnected, check the relay in the Shelly interface and repeat the check. Continue only when it shows OFF.
- **Missing commands or invalid data** — review the reported problem, permissions, firmware and Matter settings. Repeat the check before continuing.

Both `--check` and `--install` use `Shelly.ListMethods` to look for all 12 required operations, including `Script.List`, `Switch.GetConfig`, `Script.SetConfig`, `Switch.Set` and `Script.Stop`. They query `Matter.GetConfig` only when available. The compatibility check never sends a write to try out a command.

### Install the new script

Continue only after a successful check, with the relay OFF and no existing installation. Review other running scripts before dedicating the plug to the charger.

```sh
python tools/install.py --host 192.168.33.1 --install
```

1. The installer checks the file, the relay and the output configuration. It saves the previous output settings locally before making any change. Native power, current and voltage limits stay unchanged.
2. It creates a new script and rejects an invalid or previously listed ID. It verifies the size after each upload and reads back the complete file in blocks before starting the script.
3. It checks that the service is ready, the relay is off and all nine dashboard resources load. It then enables automatic startup and prints the dashboard address. Installation never starts a charge.

Keep the address and the local `installation_receipt.json`. It records the installer version (`version`), the bundled script version (`controller_version`) and `code_readback_verified`. Continue with the [restart check](#check-the-dashboard-and-restart) below. Skip the browser installation steps.

### If installation stops with an error

Keep the charger disconnected. The first backup is `shelly_config_backup.json`. Each retry that reaches the backup step creates a separate file with a timestamp and number. The installer prints the filename. A backup failure stops installation before any settings change.

A timeout can occur after the plug has applied a change. From the first `Switch.SetConfig` request onward, an error or Ctrl+C triggers an attempt to switch the relay off. Only a confirmed new script ID can be used to disable automatic startup and stop that script. The installer leaves the script available for inspection and does not restore the old settings automatically.

Check the relay, output settings and Scripts list in the Shelly interface before retrying. A new script may exist even if its ID was never received. If any recovery commands are listed as unconfirmed, check their outcome manually. Keep the charger disconnected until you have verified the state of the plug.

## 3. Install using the Shelly browser interface

Use this alternative only for a new plug if you have skipped the Python installer. Keep the charger disconnected and the relay off. Open the native Shelly web interface, then Scripts. Create a script named **E-bike Smart Charge**, paste the complete contents of `dist/Ebike_Smart_Charge.js`, save it and start it. Enable **Run on startup**. Note the assigned script ID.

### Check the dashboard and restart

Open `http://<plug-ip>/script/<script-id>/ui`, replacing both placeholders. There is no trailing slash after `ui`. A script with ID 7, for example, uses `/script/7/ui`.

The controller must show Ready and Plug off. Check that the script remains running without errors after the full page loads. Restart with the charger still disconnected, then check those states again. Do not reconnect the charger until these checks pass.

The file `preview.html` and the website demo are simulations. They are never installed as the Shelly controller.

## 4. Set up your battery and charger

Open Settings before your first charge. The initial values are unconfirmed examples. Replace them using your own labels.

| Field | Enter | Accepted range |
| --- | --- | --- |
| Nominal battery voltage | Battery nominal voltage, not charger maximum output voltage | 24–72 V |
| Battery capacity | Rated battery capacity | 5–60 Ah |
| Charger output current | Charger DC output current | 0.5–10 A |
| Estimated efficiency | Estimated AC-to-battery energy efficiency | 70–100% |
| Full-charge time limit | Maximum duration after charging actually starts | 1–12 hours |

The initial 90% efficiency is an estimate, not a measured value or a specification taken from a label. Check **I checked the battery and charger labels**, then Save settings. Changing physical label values clears their confirmation in the interface. Starting remains blocked until valid settings are saved and confirmed.

Full-charge defaults are an 8-hour maximum and low-power stopping disabled. Keep low-power stopping disabled until the actual charger behaviour has been observed. If used, its threshold is 1–20 W and its continuous hold time is 10–60 minutes; the controller also enforces its existing minimum full-charge duration.

## 5. Start or schedule a charge

Connect the correct charger and battery according to their manufacturer instructions. Read the current percentage on the bike immediately before preparing the session.

1. Open Charge and enter the fresh starting percentage.
2. Choose Storage 50%, Daily use 80%, Longer range 90%, Custom 30–95% or Full charge.
3. Choose Now or a delay of 30, 60, 90 or 120 minutes. Custom accepts whole minutes from 1 to 240.
4. Press Start charging or Schedule charging, as shown.

A target must exceed the starting percentage. The plug cannot discharge a battery to a lower storage target. While waiting, the relay stays off and the interface shows Starting in. Press Cancel start to cancel the schedule. The charging timer and energy baseline begin at actual switch-on, not when the schedule is created.

During charging, Stop charging requests switch-off. Wait until Plug off is confirmed. An unconfirmed command may have reached the plug: reconnect and read the state before repeating it.

The countdown continues on the plug if you close the browser or leave with the phone. A delay is a convenience; it does not measure battery temperature or certify that a battery is ready to charge.

## 6. Understand the estimates

For partial targets, the initial AC energy per percentage point is:

```text
k = nominal battery voltage × capacity in Ah / (100 × estimated efficiency)
target AC Wh = (target percentage − starting percentage) × k
estimated battery Wh added = measured AC Wh × session efficiency
```

The energy cutoff uses measured AC Wh. Estimated time initially uses nominal capacity/current, then follows observed charger power. The trend chart shows predicted finish-time change relative to the first recorded estimate. Its values can move as power changes; this does not change the fixed session target or native maximum timer.

The app does not read the BMS, cell voltages or battery temperature. The starting percentage is manually supplied. Capacity ageing, charger losses and percentage display accuracy affect estimates. Full-charge mode leaves charge regulation to the charger and uses a time limit; it does not claim to measure 100% SOC or perform balancing itself.

## 7. Improve an estimate after charging

After an eligible partial charge ends, the status card offers a field for the percentage actually shown on the bike. The session must have started, ended by target or manual stop, gained at least 20 percentage points and finish no higher than 90%. The measured energy and battery profile must also pass plausibility checks.

Enter the measured final percentage and use Save and improve estimate. The same session cannot be counted twice. Calibration is weighted across accepted sessions and is saved on the plug. Settings contains Reset initial estimate when calibration is present. Changing the battery profile resets its calibration.

## 8. Use the plug without a router

In the native Shelly interface, enable its access point and protect it with a strong password of your own. Keep any working router connection if you still need it. Wi-Fi setup and passwords are not changed by this project installer.

On the phone, connect to the Wi-Fi network named on your plug, normally `ShellyPlugMG3-XXXXXXXXXXXX`. Keep that connection if the phone reports no Internet. Open `http://192.168.33.1/script/<script-id>/ui`, replacing the script ID.

The service needs neither Internet nor network time to run a session. The phone must reconnect to the Shelly network before it can view or control a plug that is out of router range. A Home shortcut does not select Wi-Fi automatically.

## 9. Add the project icon to your phone Home screen

Open the actual local dashboard while connected to the plug, then add it to Home. On Android/Chrome, use the menu and Add to Home screen/Create shortcut. On iPhone/Safari, use Share and Add to Home Screen. Menu wording varies by browser version.

The local page supplies the project battery icon in both 180×180 and 192×192 sizes. If an old shortcut keeps another icon, remove that shortcut and recreate it. Android may retain a small browser badge. No app-store download is required.

Create the shortcut using the direct-access address if you will use it away from your router. A shortcut made with a home-LAN address will not automatically change to the direct-access address.

## 10. Power loss, shutdown and restart

The service is designed to start with the relay off. Keep native Auto ON disabled. The controller configures native automatic switch-off as a separate duration limit and uses a short idle timer outside sessions.

Power loss or service restart cancels a waiting or active session. Charging never resumes automatically. Compatible battery settings, calibration and the last session summary persist in the same script slot. Detailed chart points live in RAM and are lost after restart; the app does not invent a replacement chart.

When storing or unplugging the plug normally, first stop or cancel the session and confirm Plug off. Reconnecting AC power should start the service when Run on startup is enabled; it should not start a charging session.

## 11. Update while keeping your settings

Stop or cancel any session, confirm Plug off and physically disconnect the charger. Save a copy of the current code and relevant configuration first. Stop the existing script, replace its complete code with the new `dist/Ebike_Smart_Charge.js`, save and start it **in the same script ID**. Keep Run on startup enabled.

Do not delete the slot, create a duplicate or use the new-installation installer to update. Settings, calibration and summary are stored in that slot. Read release notes before changing versions: storage compatibility must be stated by the new release. This first public release provides no automatic migration from another product.

After updating, check Ready, Plug off, correct settings, no session and script running without errors. Load the whole interface, then perform a restart check before reconnecting the charger. To roll back, restore the saved code in the same slot if the release notes confirm storage compatibility.

## 12. Troubleshooting

| Symptom | Check |
| --- | --- |
| Scripts unavailable | Correct model, stable firmware and Matter configuration |
| Page not found | Current IP, correct script ID, running script and exact `/ui` path |
| Plug unreachable | Phone Wi-Fi, local routing and the browser page address |
| Start disabled | Fresh valid percentage, higher target, confirmed saved labels and Ready state |
| Stops for a time limit | Battery capacity/current settings and charger behaviour; the target may not have been reached |
| No load or load lost | Charger power and physical connections; do not keep restarting without checking |
| Switch-off not confirmed | Physically disconnect the charger and inspect the plug before retrying |
| Memory error after editing assets | Use the complete built release; do not paste uncompressed web resources into the controller |

## 13. Network and project limits

Use a protected Wi-Fi access point or a trusted local LAN. The dashboard uses local HTTP and a per-boot request token with origin checks; this is not an Internet-facing authentication service. Do not publish the device endpoint through router port forwarding. GitHub Pages hosts only documentation and a simulation, never the real controller.

The controller reacts to invalid measurements, detected plug errors, unexpected switch-on and abnormal load conditions, but software cannot guarantee physical disconnection after a welded relay or hardware failure. Use the correct charger and follow the battery, charger and plug manufacturer instructions. The project is not a replacement for their protections.

## 14. Validation status and sources

The public English release candidate is tested with simulated controller, browser DOM and installer environments. Its rendered demo is reviewed separately in a browser. A preceding build using the same charging algorithms was checked on a Plug M Gen3 EU with firmware 2.2.0. The English public binary and every possible battery/charger combination have not been independently hardware-certified. Observe the first real cycle.

- [Official Shelly Plug M Gen3 documentation](https://us.shelly.com/blogs/documentation/shelly-plug-m-gen3)
- [Official script HTTP endpoint documentation](https://shelly-api-docs.shelly.cloud/gen2/Scripts/APIs/HTTPServer/)
- [Official Shelly Script component documentation](https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/Script/)

Independent community project. The source and project icon use the MIT license.
