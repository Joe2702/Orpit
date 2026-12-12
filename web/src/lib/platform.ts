import { Capacitor } from '@capacitor/core';

// Which phone app this is. Capacitor.isNativePlatform() is true on both; what
// only one of them can do (bank SMS on Android; HealthKit, Siri and the
// interactive widgets on iOS) has to ask which.

export type Platform = 'ios' | 'android' | 'web';

export function platform(): Platform {
  const p = Capacitor.getPlatform();
  return p === 'ios' || p === 'android' ? p : 'web';
}

export const isIOS = (): boolean => platform() === 'ios';
export const isAndroid = (): boolean => platform() === 'android';
