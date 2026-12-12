# Turning on Sign in with Apple

The code for "Sign in with Apple" is done, in the app and on the server. Until
you set it up:

- the **server** starts as usual and answers `POST /api/auth/apple` with
  **503 "Apple sign-in is not configured"**;
- the **iPhone app** shows the button (Apple requires it next to Google), and a
  tap says "Sign in with Apple isn't ready yet. Use email for now.";
- the **web app** and **Android** don't show it at all.

Nothing else changes: email and Google keep working exactly as before.

## The facts you'll need

- **iOS bundle id:** `com.orbit.app` (the `appId` in `web/capacitor.config.ts`)
- **Your Apple Team ID:** developer.apple.com → Account → Membership details
- **The web app's address:** the page people open Orpit at, for example
  `https://orbit-x3z7.onrender.com/`

## 1) The iPhone app (Apple Developer + Xcode)

1. **developer.apple.com → Certificates, Identifiers & Profiles → Identifiers**
   → open the App ID `com.orbit.app` (create it if it isn't there) → tick
   **Sign In with Apple** → Save. Regenerate the provisioning profile if Xcode
   asks.
2. The iOS project (`web/ios`) already has the Sign in with Apple
   entitlement (`ios/App/App/App.entitlements`). In Xcode (`cd web && npx cap
   open ios`) → target **App** → **Signing & Capabilities**, choose your team,
   and Xcode turns it on for the App ID (IOS.md, step 3). The plugin needs
   nothing else on iOS.
3. Add Apple's data to `ios/App/App/PrivacyInfo.xcprivacy` (the plugin's
   README asks for this): name and email address, linked to the user, for app
   functionality.

4. **Let Orpit's emails reach Hide My Email addresses.** Apple's relay drops
   mail from senders it doesn't know, so without this, people who hid their
   address get no verification, password-reset or delete-account emails (the
   web's account deletion works by email). **Certificates, Identifiers &
   Profiles → Services → Sign in with Apple for Email Communication →
   Configure → +**: add the domain the server sends from (the domain of
   `MAIL_FROM`) and the `MAIL_FROM` address itself. The domain must pass SPF,
   and DKIM, as Brevo's domain authentication sets up; Apple shows a green
   tick when it does.

The iPhone app's token is made for `com.orbit.app`, so that is the first id
the server must accept (step 3).

## 2) The web app (a Services ID)

Only needed if you want the button on the web app too.

1. **Identifiers → + → Services IDs** → description "Orpit Web", identifier
   for example `com.orbit.app.web` → Continue → Register.
2. Open it → tick **Sign In with Apple** → **Configure**:
   - **Primary App ID:** `com.orbit.app`
   - **Domains and Subdomains:** the web app's host, e.g. `orbit-x3z7.onrender.com`
   - **Return URLs:** the web app's exact address, e.g. `https://orbit-x3z7.onrender.com/`
   - If Apple asks you to verify the domain, put the file it gives you at
     `web/public/.well-known/apple-developer-domain-association.txt` and deploy.
3. Save, then Continue → Save.

## 3) Tell the server (Render → Environment)

| Variable | Value |
| --- | --- |
| `APPLE_CLIENT_IDS` | `com.orbit.app` and, if you did step 2, the Services ID, comma separated: `com.orbit.app,com.orbit.app.web` |

Save (Render redeploys). The server then checks every Apple token itself:
signed by one of Apple's keys (fetched from `https://appleid.apple.com/auth/keys`
and kept), issued by `https://appleid.apple.com`, made for one of these ids, and
not expired. It needs no private key for that, and no new package.

Check it: `curl -s -X POST https://<server>/api/auth/apple -H 'content-type: application/json' -d '{}'`
answers **400 "Missing Apple credential"** once it's on (503 before).

(`APPLE_JWKS_URL` exists only so the tests can serve their own keys, and is
ignored unless `NODE_ENV=test`. Leave it unset.)

## 4) Build the apps with it

- **iPhone:** nothing to add for Apple. For Google on the iPhone as well, create
  an **iOS** OAuth client in the same Google Cloud project as
  `GOOGLE_SIGNIN.md` (bundle id `com.orbit.app`), build with
  `VITE_GOOGLE_IOS_CLIENT_ID=<that client id>` next to `VITE_GOOGLE_CLIENT_ID`,
  and add its **reversed client id** as a URL scheme in Xcode (target App →
  Info → URL Types). Without it the iPhone shows Apple and email only.
- **Web app:** build with
  - `VITE_APPLE_CLIENT_ID` = the Services ID from step 2
  - `VITE_APPLE_REDIRECT_URL` = the Return URL from step 2, character for character
- **Android:** leave Apple off for now (don't set
  `VITE_APPLE_ANDROID_REDIRECT_URL`). On Android the plugin goes through Apple's
  web page, which posts back to a server callback that swaps Apple's code for
  the token and hands it to the app. That callback isn't built yet; it needs a
  Sign in with Apple **key** (below). Google is first on Android anyway.

## The key (keep it for later)

**Keys → +** → tick **Sign in with Apple** → Configure → Primary App ID
`com.orbit.app` → Register → **download the `.p8` once** and keep it with its
Key ID somewhere safe. Nothing uses it today. Two follow-ups will:

- the Android callback above;
- revoking Apple's tokens when someone deletes an account that signed up with
  Apple, which App Review expects (`POST https://appleid.apple.com/auth/revoke`,
  signed with this key).

## What the server does with an Apple sign-in

1. Finds the account by `users.apple_id` (Apple's stable id for the person).
2. Otherwise, if Apple marks the email as verified, links the account that
   already has that email (so someone who signed up with a password or Google
   lands in the same account). Two exceptions:
   - an account already linked to a different Apple ID is never moved (409);
   - if that account's email was never confirmed, someone else may have
     registered the address first, so its password and sessions are cut off
     as it's linked. The owner can set a password again by resetting it.
3. Otherwise creates a new account and seeds it like any other (only with an
   email Apple vouches for).

Hide My Email addresses (`…@privaterelay.appleid.com`) are real, verified
inboxes and are treated like any other email, used exactly as Apple gives them
(they reach the person only once step 1.4 is done). Apple sends the person's name to
the app only on the very first sign-in; the app passes it along, and the server
fills it in if the account has none yet.

## Not done yet: a nonce

Apple can bind each token to one sign-in attempt: the app passes a random
`nonce` to `SocialLogin.login`, Apple puts its SHA-256 in the token, and the
server compares the two. Without it, a stolen token could be replayed until it
expires (minutes). Worth adding with the follow-ups above; it needs the app to
send the raw nonce alongside the token and `verifyAppleToken` to check it.

## Passkeys

Not in this batch. They would sit above Apple and Google on the Sign in screen
(`web/src/screens/Signin.tsx`) and get their own pair of WebAuthn endpoints
beside `/api/auth/apple`, through a Capacitor passkey plugin.
