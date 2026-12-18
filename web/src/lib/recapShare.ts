import { Capacitor, registerPlugin } from '@capacitor/core';
import { t } from '../i18n';

// Sending the monthly recap card somewhere.
//
// On an iPhone, Instagram and Facebook open their story composer with the
// card as its background, through their story URL schemes (OrbitShare.swift),
// when the build has a Facebook App ID to send them (VITE_FB_APP_ID): both
// refuse a story without one. Snapchat and WhatsApp have no scheme that takes
// a picture, and without an App ID neither do the other two, so those go
// through the share sheet, where each app offers its own story or chat. On
// Android it's the share sheet for all of them; on the web, the browser's
// share where it can share a file, otherwise a download.

export type ShareTarget = 'instagram' | 'snapchat' | 'facebook' | 'whatsapp' | 'more';
export type ShareResult = 'shared' | 'cancelled' | 'saved';

interface OrbitSharePlugin {
  installed(): Promise<Record<string, boolean>>;
  story(o: { app: 'instagram' | 'facebook'; image: string; appId: string }): Promise<{ opened: boolean }>;
}
const OrbitShare = registerPlugin<OrbitSharePlugin>('OrbitShare');
const FB_APP_ID = (import.meta.env.VITE_FB_APP_ID || '').trim();

/** Whether a target opens its own story composer here, rather than the share sheet. */
export const directStory = (target: ShareTarget): boolean =>
  !!FB_APP_ID && Capacitor.getPlatform() === 'ios' && (target === 'instagram' || target === 'facebook');

const cancelled = (e: unknown) => /cancel|abort/i.test(e instanceof Error ? `${e.name} ${e.message}` : String(e));

export async function shareRecap(target: ShareTarget, png: string, name: string): Promise<ShareResult> {
  const base64 = png.slice(png.indexOf(',') + 1);
  if (directStory(target)) {
    try {
      const r = await OrbitShare.story({ app: target as 'instagram' | 'facebook', image: base64, appId: FB_APP_ID });
      if (r.opened) return 'shared';
    } catch {
      /* the app isn't there or said no: the sheet below */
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
  if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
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
