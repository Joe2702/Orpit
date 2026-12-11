import { Capacitor } from '@capacitor/core';
import { t } from '../i18n';

// Sign in with Apple, through @capgo/capacitor-social-login (the plugin that
// already does native Google). On iOS it's the system sheet and needs no
// settings here; on the web it's Apple's own JS, which needs a Services ID and
// the return address registered with it. Android goes through Apple's web page
// too, which hands back to the app only through a server callback that isn't
// built yet (APPLE_SIGNIN.md), so it has its own address to set and stays
// hidden until then. The token goes to POST /auth/apple.

export interface AppleConfig {
  /** The Services ID (web and Android). Not used on iOS, where the app's bundle id is the client. */
  clientId: string;
  /** Where Apple returns to on the web: the site's own address. */
  webRedirect: string;
  /** The server callback that hands Android its token. */
  androidRedirect: string;
}

const CONFIG: AppleConfig = {
  clientId: import.meta.env.VITE_APPLE_CLIENT_ID || '',
  webRedirect: import.meta.env.VITE_APPLE_REDIRECT_URL || '',
  androidRedirect: import.meta.env.VITE_APPLE_ANDROID_REDIRECT_URL || '',
};

/** Where Apple sends the person back to here; '' on iOS, which needs none. */
export function appleRedirect(platform: string = Capacitor.getPlatform(), c: AppleConfig = CONFIG): string {
  return platform === 'ios' ? '' : platform === 'android' ? c.androidRedirect : c.webRedirect;
}

/** Whether to offer Sign in with Apple here: always on an iPhone, elsewhere only once it's set up. */
export function appleAvailable(platform: string = Capacitor.getPlatform(), c: AppleConfig = CONFIG): boolean {
  if (platform === 'ios') return true;
  return !!c.clientId && !!appleRedirect(platform, c);
}

let initialized = false;

/**
 * Run Sign in with Apple. Resolves to the identity token for the server and
 * the name, which Apple shares only the first time someone signs in.
 */
export async function appleSignIn(): Promise<{ idToken: string; name: string }> {
  const { SocialLogin } = await import('@capgo/capacitor-social-login');
  if (!initialized) {
    // iOS needs no redirect (an empty one stops the plugin adding its own).
    await SocialLogin.initialize({ apple: { clientId: CONFIG.clientId || undefined, redirectUrl: appleRedirect() } });
    initialized = true;
  }
  const res = await SocialLogin.login({ provider: 'apple', options: { scopes: ['name', 'email'] } });
  const r = res.result as { idToken?: string | null; profile?: { givenName?: string | null; familyName?: string | null } } | undefined;
  if (!r?.idToken) throw new Error(t('Apple did not return a token'));
  const name = [r.profile?.givenName, r.profile?.familyName].filter(Boolean).join(' ').trim();
  return { idToken: r.idToken, name };
}

/** Which sign-in comes first: the phone's own (Apple on an iPhone, Google on Android). */
export function providerOrder(platform: string = Capacitor.getPlatform()): ('apple' | 'google')[] {
  return platform === 'ios' ? ['apple', 'google'] : ['google', 'apple'];
}

/** A person closing the sheet isn't an error worth a message. */
export const cancelled = (msg: string) => /cancel|closed|dismiss|1001/i.test(msg);
