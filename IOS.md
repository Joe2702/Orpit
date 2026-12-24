# Orpit on your iPhone

The iOS app lives in `web/ios`. It is the same React app as Android, inside
Capacitor 8, plus a few native parts written in Swift:

- **Widgets:** Today (today's habits, tap one to tick it off), Safe to spend,
  and a Lock Screen widget for habits. Light and dark, English and Arabic.
- **Siri and Shortcuts:** Log expense, Check off habit, Add to-do, Start a
  workout. All but the last work without opening Orpit. What you say waits on
  the phone, and Orpit adds it the next time it opens or comes back to the
  front.
- **The workout going on** on the Lock Screen and in the Dynamic Island: the
  set to do now with a Done button, or the rest counting down.
- **Apple Watch:** today's habits to tick off, and the workout going on.
- **Control Center buttons** (iOS 18), **quick choices** when you hold the
  icon, a **menu** when you hold an item in a list, and Orpit's habits, tasks,
  notes and payments in **iPhone search**.
- **Focus:** a Focus can hide sections of Orpit (Settings → Focus → yours →
  Add Filter → Orpit).
- **Bank and Apple Pay payments** by themselves, through Apple's Shortcuts app.
- **Apple Health:** steps, sleep and workouts, read only.
- **App lock** with Face ID, Touch ID or your passcode, and text that follows
  the iPhone's Text Size setting.

There is no bank SMS on iPhone, because Apple doesn't let apps read messages.
Money offers the quick ways to log by hand instead: the composer, the Log
expense shortcut and the Safe to spend widget.

Signing in with Apple, Google or email and using Orpit as a guest work the
same as on Android.

You need a Mac with Xcode 16 or later (this was built with Xcode 27.2), Node
on your PATH (the same one you use for `npm`), and an iPhone on iOS 17 or
later. The app is for iPhone, in portrait, like the Android app.

---

## 1. Get the project ready (Terminal, once per change)

```bash
cd web
npm install                 # first time only
VITE_API_BASE=https://<your-backend> npm run build   # the web app, into web/dist
npx cap sync ios            # copies it into the iOS app and lists the plugins
```

`VITE_API_BASE` is your server's address, the same one the Android build uses
(MOBILE.md). Without it the app can never reach the server: it stays on
"waking up", and no sign-in works. For Google sign-in on the iPhone, add
`VITE_GOOGLE_CLIENT_ID=… VITE_GOOGLE_IOS_CLIENT_ID=…` to the same line (see the
end of step 8).

Run the same build line and `npx cap sync ios` again after every change to the
web code. `npx cap sync ios` never touches the Xcode project file.

You only run `node ios/scripts/setup-ios.mjs` after adding or removing a
Swift or `.strings` file under `web/ios/App`, or if the project file ever gets
damaged. It writes `App.xcodeproj` again from Capacitor's template, with the
widget extension and Orpit's settings, then runs `npx cap sync ios`. Running it
twice gives the same result. It keeps your team and `ORPIT_BUNDLE_ID` (step
3); anything else you changed by hand in the project's settings is put back,
so make such changes in the script instead.

## 2. Open it in Xcode

```bash
cd web
npx cap open ios            # or open web/ios/App/App.xcodeproj
```

The first time, Xcode downloads the Swift packages (Capacitor, Google
Sign-In and a few others) from GitHub. Wait until the "Fetching…" or
"Resolving…" status at the top has finished. If Xcode asks to download the iOS
platform or support for your iPhone's iOS version, accept: it can't build for
the phone without it.

## 3. Choose your team and turn on the capabilities

In Xcode, click the blue **App** project at the top of the left sidebar.

1. Select the **App** target, then open **Signing & Capabilities**.
   - Tick **Automatically manage signing**.
   - **Team:** choose yours. If it isn't listed, use Xcode → Settings →
     Accounts → **+** → Apple ID to sign in.
2. Do the same for the **OrpitWidgets** and **OrpitWatch** targets, with the
   same team.
3. The capabilities are already in the project, in
   `App/App.entitlements` and `OrpitWidgets/OrpitWidgets.entitlements`.
   Check that each one shows up under Signing & Capabilities without a red
   error:
   - **App target:** App Groups (`group.com.orbit.app`), HealthKit and Sign
     in with Apple.
   - **OrpitWidgets target:** App Groups (`group.com.orbit.app`). Its box
     must be ticked here as well.

   Xcode registers the App ID, the widget's ID and the App Group with Apple
   the first time it signs.

**If Xcode says "com.orbit.app" or the App Group isn't available,** another
developer already registered that identifier. Choose your own, for example
`com.yourname.orpit`, and change it in one place:

- Select the blue **App** project (not a target), open **Build Settings**,
  search for **ORPIT_BUNDLE_ID** and set it.

The app's id, the widget's id (yours plus `.widgets`), the watch app's (yours
plus `.watchkitapp`) and the App Group
(`group.` plus yours) all follow that setting, in the entitlements and in both
Info.plists (the Swift code reads the group from there). Change it there, not
in a target's Bundle Identifier box, or the App Group stops matching. Then
tick the new App Group in both targets. Don't change `appId` in
`capacitor.config.ts`: Android uses it.

Two more places need the new id, or sign-in fails with "wrong audience":

- **Sign in with Apple:** add it to the server's `APPLE_CLIENT_IDS`
  (APPLE_SIGNIN.md, "3) Tell the server"), next to or instead of
  `com.orbit.app`.
- **Google on the iPhone:** the iOS OAuth client in Google Cloud must have the
  new id as its bundle id (APPLE_SIGNIN.md, "4) Build the apps with it").

If you see "Automatic signing failed" or a provisioning error, click **Try
Again**. Xcode creates the profiles on the first try that reaches Apple.

## 4. Run it on your iPhone

1. Connect the iPhone with a cable, unlock it and tap **Trust**.
2. On the iPhone, turn on **Settings → Privacy & Security → Developer Mode**
   and restart when it asks. The option only appears after the iPhone has
   been connected to Xcode once.
3. In Xcode's toolbar, choose the **App** scheme and your iPhone as the
   destination, then press **Run** (⌘R).
4. The first time, the iPhone may say the developer isn't trusted. Open
   **Settings → General → VPN & Device Management**, tap your Apple ID and
   choose **Trust**, then run again.

Orpit opens on the welcome screen. It asks for notifications, Health, the
camera and Face ID only when you first use the feature that needs them.

## 5. Add the widgets

Open Orpit once first, so the widgets have something to show. They update
whenever Orpit changes something, and at midnight.

- **Home Screen:** touch and hold an empty spot, tap **+** at the top (iOS 17)
  or **Edit** → **Add Widget** (iOS 18 and later), search for **Orpit**, then choose **Today** (small or medium) or
  **Safe to spend** (small or medium) and tap **Add Widget**.
- **Lock Screen:** touch and hold the Lock Screen, tap **Customize** → **Lock
  Screen** → the widget area under the clock → **Orpit** → **Habits**. It comes
  as a ring, a line, or a line above the clock.

Tap a habit's circle in the Today widget to tick it off. The tick shows at
once, and Orpit records it the next time it opens. Tapping anywhere else opens
Orpit on Habits. The medium Safe to spend widget has a button that opens the
expense composer.

## 6. Use Siri and Shortcuts

There's nothing to set up. Once Orpit has been opened once, you can say:

- "Log an expense in Orpit". Siri asks how much, and you can add a category
  and a note in the Shortcuts app.
- "Check off Read in Orpit", using one of your habits' names, or "Check off a
  habit in Orpit".
- "Add a task in Orpit". Siri asks what the task is, and adds it to your first
  to-do list.

In Arabic, with Siri set to Arabic: «سجّل مصروفًا في Orpit»، «أنجز عادة في
Orpit»، «أضف مهمة في Orpit».

The same three actions are in the **Shortcuts** app under Orpit. On an iPhone
with an Action button (iPhone 15 Pro and later) you can put Log expense on it
(Settings → Action Button → Shortcut), or in Control Center. Entries made by
Siri land in Orpit the next time it opens, including in guest mode. Each one
waits on the phone until Orpit has added it, and is sent with its own id, so
an entry isn't lost and isn't added twice even if Orpit is closed halfway
through. (One rare case remains: in guest mode, a task added from Siri can
appear twice if Orpit is killed at exactly that moment.)

Siri, Shortcuts and the widgets' check-off all need the App Group (step 3):
that's where they leave what you did for Orpit. If it's missing, Siri says
"Orpit couldn't save that" rather than pretending. There's no **Siri**
capability to add: App Intents work without it.

Signing out empties what's waiting and resets the widgets to "Open Orpit".

## 7. Apple Health

In Orpit, go to **You → Health app → Connect**, turn on Steps, Sleep and
Workouts, and tap **Allow**. Orpit reads steps for the Steps habit, and nights
and workouts from your iPhone, Apple Watch, Oura, Garmin and other apps. It
never writes to Health.

To change what Orpit can read later, open the **Health** app, tap your picture,
then **Apps → Orpit**. Health never tells an app what it was refused, so
Orpit can't tell you.

## The Apple Watch app

It's built into the iPhone app and comes with it: on the iPhone, open the
**Watch** app and install Orpit from the list, if it isn't there already. Open
Orpit on the iPhone once, and the watch shows today's habits. While a workout
is going it opens on that instead: tick a set, add 15 seconds of rest or skip
it. What's done with the iPhone out of reach is handed over when it's near.

Xcode builds it without anything extra. To try it in a simulator, download one
first (Xcode → Settings → Components → watchOS).

**To leave it out of a build** (a team that can't sign it): select the **App**
target, and take OrpitWatch out of **Build Phases** → Target Dependencies and
Embed Watch Content. `setup-ios.mjs` puts it back.

## Bank payments, by themselves

iOS lets no app read texts, so Orpit brings a ready-made automation for
Apple's Shortcuts app (iOS 27 and later): Money → Automatic bank payments →
**Add to my iPhone**, then switch on its four automations. It passes on texts
with EGP, جنيه or مبلغ in them, and alerts from the banks' apps listed in
`web/src/lib/egyptBanks.json`.

**Apple Pay payments**, just below it, is the same for what's paid with the
iPhone: one automation, on any card in Wallet, that passes on the amount, the
shop and the card. A bank's text about the same payment is counted once.

The files, `web/public/orpit-bank-payments.shortcut` and
`web/public/orpit-apple-pay.shortcut`, name the app by its bundle id. **After
changing the bundle id or the list of banks, make them again** on a Mac signed
in to iCloud (Apple signs them), from `web/`:

```
ORPIT_BUNDLE_ID=com.example.orpit node ios/scripts/bank-shortcut.mjs
```

`setup-ios.mjs` says so when the two don't match. Anyone who added the old one
has to add the new one.

## 8. What needs a paid Apple Developer account ($99 a year)

| | Free Apple ID ("Personal Team") | Apple Developer Program |
|---|---|---|
| Run on your own iPhone | Yes, but the app stops opening after **7 days** until you run it from Xcode again | Yes, for a year |
| Widgets, App Groups, Siri and Shortcuts, Apple Health | Should work, but not confirmed. If signing complains, see "If a free team refuses a capability" below. | Yes |
| **Sign in with Apple** | **No.** Remove the capability from the App target (select it and press Delete) so the app can be signed. Sign in with email or Google, or use Orpit as a guest. | Yes |
| TestFlight, the App Store, giving the app to anyone else | No | Yes |

With a free team, Apple also limits you to 3 apps on the device and 10 new
identifiers a week. If signing fails with a free team, the message names the
capability it can't use.

**If a free team refuses a capability:** remove it in Signing & Capabilities
(select it and press Delete) and run again.

- **App Groups** (remove it from both targets): the app runs, but the widgets
  only say "Open Orpit to set this up", their check-off does nothing, and
  Siri answers "Orpit couldn't save that". Everything else works.
- **HealthKit:** the app runs, but connecting to Health in You → Health app fails.

Add them back once you have the paid account.

For Sign in with Apple on the server and the web, see
[APPLE_SIGNIN.md](APPLE_SIGNIN.md). For Google on the iPhone, see that file's
section "4) Build the apps with it" (an iOS OAuth client and its reversed
client id as a URL scheme).

## Notes

- **Notifications:** iOS asks with its own wording when Orpit first schedules
  a reminder. Apple has no setting for an app's own text here, unlike the
  camera, photos, Health and Face ID prompts, which are in `Info.plist` with
  Arabic in `App/ar.lproj/InfoPlist.strings`.
- **Not in this version:** StandBy layouts, FinanceKit (Apple Card) and App
  Store submission. The privacy manifest is in
  `App/PrivacyInfo.xcprivacy`; the privacy answers in App Store Connect must
  say the same.
- **No Facebook SDK:** the sign-in plugin would bring it in, so every
  `npm install` takes it out (`ios/scripts/no-facebook.mjs`).
- **Where things are:**
  - `web/ios/App/App/Plugins/`: the local plugins, each with a note at the top:
    among them OrbitLock (Face ID), OrbitSheet (Apple's sheets), OrbitMenu (the
    menu on an item), OrbitLive (the workout outside the app), OrbitPhone
    (links, quick choices, search, Focus) and OrbitWidgets (the widgets' data
    and the Siri queue).
  - `web/ios/App/Shared/`: the App Group store, the widget's check-off intent
    and what Siri can pick (habits, categories), used by both the app and the
    widgets.
  - `web/ios/App/OrpitWidgets/`: the widgets, the Lock Screen workout and the
    Control Center buttons.
  - `web/ios/App/OrpitWatch/`: the watch app. `App/WatchLink.swift` is the
    iPhone's end of the line to it.
  - `web/ios/App/App/SiriIntents.swift` and `AppShortcuts.swift`: the Siri and
    Shortcuts actions and their phrases, with Arabic in
    `App/ar.lproj/AppShortcuts.strings`.
  - `web/src/lib/widgetQueue.ts`: how the app applies what was ticked or
    said, once.
- **Android is unchanged.** `npx cap sync ios` touches only `web/ios`.
