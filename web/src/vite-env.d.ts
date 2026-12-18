/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  /** Google's iOS OAuth client, for native Google sign-in on iPhone. */
  readonly VITE_GOOGLE_IOS_CLIENT_ID?: string;
  /** Sign in with Apple's Services ID and return address, for the web (APPLE_SIGNIN.md). iOS needs neither. */
  readonly VITE_APPLE_CLIENT_ID?: string;
  readonly VITE_APPLE_REDIRECT_URL?: string;
  /** The server callback Android's Apple sign-in returns through; not built yet, so Apple stays off on Android. */
  readonly VITE_APPLE_ANDROID_REDIRECT_URL?: string;
  // Absolute backend URL for native (Capacitor) builds; empty on the web.
  readonly VITE_API_BASE?: string;
  /** Set only for screenshot-tour builds; exposes a navigation handle. */
  readonly VITE_TOUR?: string;
  /** Set only for the web demo build; swaps the server for an in-page stand-in. */
  readonly VITE_DEMO?: string;
  /** Meta's App ID, which Instagram and Facebook stories want from the sharing app (lib/recapShare.ts). Without it the recap goes through the share sheet. */
  readonly VITE_FB_APP_ID?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// Injected by vite.config.ts at build time.
declare const __BUILD_ID__: string;
declare const __BUILT_AT__: string;

// Font packages are CSS only; lib/skins.ts imports them on demand.
declare module '@fontsource/*';
declare module '@fontsource-variable/*';
