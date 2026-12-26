# Phone and desktop app probes

Run these after the adapter's own journeys. The adapter's driver, device and reset commands win over the ones here.

## Drive it without fooling yourself

Most false findings on an app come from the driver.

- **Read the screen as text first**: the accessibility tree (`maestro hierarchy`, `adb shell uiautomator dump`, or the simulator tool's own inspect call). Tap by test id or accessibility label. A coordinate tap that misses does nothing and reports success, which looks like a broken button.
- **Labels are often joined.** A list row can expose one label such as "Milk, 2 left, 40". Read the tree before you say that a text is missing.
- **Start a scroll on empty content**, away from text fields, sliders and the screen edges. The field or the system takes a swipe that starts there.
- **Wait for the screen to settle.** Right after a transition, the tree still holds the old positions. A screenshot taken before remote images load shows a "missing image" that is not missing.
- **Install the build you are testing**, and check it is the one on screen. For a dev build, check which bundler it talks to: another checkout's bundler serves other code.
- **Claim the device.** Use the adapter's device, or one you started, and pass its id on every command (`adb -s <id>`, `maestro --device <id>`). If another session may be driving it and you cannot start your own, stop and report that. Before you change a setting, write its current value to the evidence folder.

## Drivers

Use the project's own first. Otherwise use what is installed; do not install one.

| App | Driver |
| --- | --- |
| Android, iOS simulator | Maestro (`maestro test <flow>`, `maestro hierarchy`), or the host's own simulator tool |
| Android only | `adb shell input`, `adb exec-out screencap -p`, `adb logcat` |
| Electron | start the app with `--remote-debugging-port=<port>`, then `agent-browser connect <port>` (`agent-browser skills get electron`) |
| Other desktop apps | the project's UI-test driver, or the host's desktop-control tool with the user's permission |

A desktop UI opened in a normal browser with its native bridge mocked is a layout check. It proves nothing about files, windows, menus or processes.

## Phone probes

- **Interruptions.** Halfway through a form: go to the home screen and return, lock and unlock, open another app from the switcher and return, rotate. The typed values, the scroll position and the screen survive.
- **Process death.** The system kills apps in the background, and the user expects to return to the same place. On Android: send the app to the background, run `adb shell am kill <package>`, open it from the recent apps list. `am kill` does nothing while the app is on screen, so go home first. A crash, a blank screen or lost input is a finding.
- **Back.** The system back gesture leaves each screen one step at a time, closes a sheet or dialog before the screen under it, and never drops typed data without a warning.
- **Permissions.** Refuse each permission, then use the feature: the app explains, and the rest still works. Then revoke one that was granted (`adb shell pm revoke <package> <permission>`, `xcrun simctl privacy <device> revoke <service> <bundle id>`).
- **Network.** Turn it off (`adb shell cmd connectivity airplane-mode enable`) before a load, and again in the middle of a save. The screen says what happened, keeps the input, recovers when the network returns, and does not save twice. A local backend reached through `adb reverse` can stay reachable in airplane mode, so stop the backend instead.
- **Keyboard.** On every form: the focused field and the submit button stay visible above the keyboard, and the keyboard type fits the field.
- **Small screen with large text.** Android: `adb shell wm size 720x1280`, `adb shell settings put system font_scale 1.3`. iOS: the smallest simulator, and `xcrun simctl ui <device> content_size accessibility-large`. No text is cut, no button is unreachable.
- **Dark and light**: `adb shell cmd uimode night yes`, `xcrun simctl ui <device> appearance dark`. No text disappears into its background.
- **Double tap** each button that creates, pays or sends. One result.
- **Accounts.** Sign out and in as another role: nothing of the first account is left on screen. Clearing the app's data (`adb shell pm clear <package>`) also removes its permissions, settings and local data, so run it only on the adapter's test device.
- **Deep links and notifications** open the right screen from a cold start, from the background, and signed out.

## Desktop probes

- **Windows.** Close and reopen, resize to the minimum, move to a second screen, quit with unsaved work. Closing the window and quitting the app each do what the platform expects.
- **Second instance.** Start the app twice. It focuses the first, or both work without damaging shared files.
- **Keyboard and menus.** Each menu item works, and its shortcut matches. Copy, paste, undo and select all work in every text field.
- **Files.** Open a missing, a read-only and a damaged file. An error says which file and what to do, and the original stays whole.
- **Sleep and network loss** in the middle of a job: it resumes or says that it stopped.
- **After an update or a crash**, settings and data are still there.

## Before you finish

Put back the value you recorded for every setting you changed, and read it back: size, density, `font_scale`, airplane mode, night mode, rotation, content size, and each permission. Use `wm size reset` and `wm density reset` only when there was no override before. A device left at a wrong size breaks the next session's run.
