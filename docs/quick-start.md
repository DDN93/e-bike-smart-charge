# E-bike Smart Charge — picture guide

**One step at a time. Follow the yellow numbers on each screen.**

These are real screenshots of the English browser demo, with a vector annotation layer. All measurements and sessions are simulated. The example uses a generic 36 V, 10 Ah battery and 2 A charger; enter the values from your own labels. The Simulation banner is absent on a real plug.

Read the [full manual](manual.md) for compatibility, installation and the limits of battery-percentage estimates. Screens can be enlarged by opening the image. No phone app needs to be installed.

## 0. Prepare and install

**Already installed?** The rc.4 update is for the computer installer. Your dashboard can keep showing rc.2. Skip to step 1 if you are setting up an existing controller.

![Installation overview — illustrated sequence](screenshots/00-install.svg)

1. Disconnect the charger physically and switch the relay off.
2. Use the [rc.4 installer](manual.md#2-install-on-a-new-plug) or follow the [browser installation](manual.md#3-install-using-the-shelly-browser-interface) shown above. Choose one method. Keep the script ID and dashboard address. If an E-bike Smart Charge script already exists, skip installation.
3. Check that Run on startup is enabled. Keep native Auto ON disabled.
4. Open the dashboard, confirm Ready and Plug off, then perform the [disconnected restart check](manual.md#check-the-dashboard-and-restart).

## 1. Set up the battery and charger

![Step 1 — battery settings with six numbered controls](screenshots/01-settings.svg)

1. Enter the nominal battery voltage.
2. Enter battery capacity in Ah.
3. Enter charger DC output current in A.
4. Review estimated efficiency. The initial 90% is only an estimate.
5. Confirm that you checked the physical labels.
6. Save settings.

Do not copy the screenshot values unless they actually match your equipment. Charger maximum output voltage is not the nominal battery voltage.

## 2. Choose a target and start time

![Step 2 — four controls for planning a charge](screenshots/02-plan.svg)

1. Enter the current percentage shown on the bike.
2. Select a mode. Daily use targets an estimated 80%.
3. Select Now or a delay. The example uses 1 hour.
4. Press Schedule charging for a delay, or Start charging for Now.

Connect the charger and battery according to their manufacturer instructions before starting a real session. The target must be higher than the starting percentage.

## 3. Check or cancel the wait

![Step 3 — plug off, remaining delay and Cancel start](screenshots/03-waiting.svg)

1. Plug off confirms the charger has not been powered during the wait.
2. Starting in shows the remaining delay. Here, 15 simulated minutes have passed.
3. Cancel start cancels the schedule before charging starts.

The countdown continues on the plug if the phone leaves or the page closes. Power loss or restart cancels the schedule instead of resuming it later.

## 4. Read the charging status

![Step 4 — five points to read during charging](screenshots/04-charging.svg)

1. Plug on means the output is supplying the charger.
2. This battery percentage is estimated, not read from the BMS.
3. Energy added is estimated from measured AC energy and session efficiency.
4. Estimated time remaining changes with observed charger power.
5. Stop charging requests an immediate stop. Wait for Plug off to be confirmed.

This example shows a separate simulated session starting immediately. It does not show the delayed session turning on by itself after cancellation.

## 5. Improve the next estimate

![Step 5 — enter a measured final percentage after a completed partial charge](screenshots/05-calibration.svg)

1. Confirm Plug off after the session ends.
2. Enter the final percentage actually shown on the bike, within the displayed valid range.
3. Press Save and improve estimate.

The form appears only for eligible partial sessions. It requires at least 20 percentage points of gain and a final reading no higher than 90%, plus valid energy and battery-profile checks. Never invent a percentage to match the estimate.

## 6. Check that the reading was saved

![Step 6 — saved-reading confirmation](screenshots/06-saved.svg)

1. The confirmation shows the recorded percentage and that the estimate was updated. The same session cannot be counted twice.

Settings, calibration and the last summary are kept in the script slot. Detailed charts are stored in RAM and disappear after a restart.

## 7. Connect directly in the garage

![Direct Wi-Fi and Home shortcut — illustrated sequence](screenshots/07-direct-wifi.svg)

1. Join the protected Wi-Fi access point named on your Shelly.
2. Keep the connection when the phone reports no Internet.
3. Open `http://192.168.33.1/script/<script-id>/ui`, using your own script ID.
4. Add that page to the Home screen from Chrome or Safari. The project battery icon is supplied locally.

The shortcut opens the page; it does not select Wi-Fi or start charging. For router-based access, use the actual LAN address instead. See the [full manual](manual.md) for installation, updates and troubleshooting.
