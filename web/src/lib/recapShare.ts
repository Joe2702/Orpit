import { Capacitor, registerPlugin } from '@capacitor/core';
import { t } from '../i18n';

// Sending the monthly recap card somewhere.
//
// "Share to my story" opens Instagram's story composer on an iPhone with the
// card as its background, or Facebook's where there's no Instagram, through
// their story URL schemes (OrbitShare.swift). Both refuse a story from a build
// with no Facebook App ID (VITE_FB_APP_ID). Without one, on Android, and for
// "More", it's the phone's share sheet, where each app offers its own story or
// chat; on the web, the browser's share where it can share a file, otherwise a
// download.

/** 'save' only keeps the picture, on a computer. */
export type ShareTarget = 'story' | 'more' | 'save';
export type ShareResult = 'shared' | 'cancelled' | 'saved';

interface OrbitSharePlugin {
  installed(): Promise<Record<string, boolean>>;
  story(o: { app: 'instagram' | 'facebook'; image: string; appId: string }): Promise<{ opened: boolean }>;
}
const OrbitShare = registerPlugin<OrbitSharePlugin>('OrbitShare');
const FB_APP_ID = (import.meta.env.VITE_FB_APP_ID || '').trim();

/** Whether this browser can pass a picture on to another app. */
export const canShareFiles = (): boolean => {
  try {
    return !!navigator.canShare?.({ files: [new File([], 'a.png', { type: 'image/png' })] });
  } catch {
    return false;
  }
};

const cancelled = (e: unknown) => /cancel|abort/i.test(e instanceof Error ? `${e.name} ${e.message}` : String(e));

export async function shareRecap(target: ShareTarget, png: string, name: string): Promise<ShareResult> {
  const base64 = png.slice(png.indexOf(',') + 1);
  if (target === 'story' && FB_APP_ID && Capacitor.getPlatform() === 'ios') {
    for (const app of ['instagram', 'facebook'] as const) {
      try {
        if ((await OrbitShare.story({ app, image: base64, appId: FB_APP_ID })).opened) return 'shared';
      } catch {
        /* the app isn't there or said no: the next, then the sheet below */
      }
    }
  }
  if (Capacitor.isNativePlatform()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const { uri } = await Filesystem.writeFile({ path: name, data: base64, directory: Directory.Cache });
    try {
      const { Share } = await import('@capacitor/share');
      await Share.share({ title: t('My month in Orpit'), files: [uri], dialogTitle: t('Share your recap') });
      return 'shared';
    } catch (e) {
      if (cancelled(e)) return 'cancelled';
      throw e;
    }
  }
  const blob = await (await fetch(png)).blob();
  const file = new File([blob], name, { type: 'image/png' });
  if (target !== 'save' && typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: t('My month in Orpit') });
      return 'shared';
    } catch (e) {
      if (cancelled(e)) return 'cancelled';
      throw e;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'saved';
}
