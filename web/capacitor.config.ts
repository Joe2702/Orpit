import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.orbit.app',
  appName: 'Orpit',
  // Vite builds the web app into web/dist; Capacitor bundles that into the
  // native shell. Rebuild (npm run build) before `npx cap sync`.
  webDir: 'dist',
  backgroundColor: '#0c0c0f',
  ios: {
    // The page is one fixed screen whose parts scroll themselves; the web
    // view's own scrolling only let the whole app slide sideways.
    scrollEnabled: false,
  },
  plugins: {
    // Only what Orpit offers. This leaves Facebook's SDK, with its ad and
    // analytics code, out of Android; ios/scripts/no-facebook.mjs does iOS.
    SocialLogin: {
      providers: { google: true, apple: true, facebook: false, twitter: false },
    },
    SplashScreen: {
      launchShowDuration: 600,
      backgroundColor: '#0c0c0f',
      showSpinner: false,
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_orbit',
      iconColor: '#3d4ed8',
    },
  },
};

export default config;
