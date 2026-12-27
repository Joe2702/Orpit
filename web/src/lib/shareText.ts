import { Capacitor } from '@capacitor/core';

/**
 * Pass some words on (an invite): the phone's share sheet, the browser's where
 * it has one, else copied. Says which, or 'cancelled' when it was closed.
 */
export async function shareText(text: string, title: string): Promise<'shared' | 'copied' | 'cancelled'> {
  const closed = (e: unknown) => /cancel|abort/i.test(e instanceof Error ? `${e.name} ${e.message}` : String(e));
  try {
    if (Capacitor.isNativePlatform()) {
      const { Share } = await import('@capacitor/share');
      await Share.share({ title, text, dialogTitle: title });
      return 'shared';
    }
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ text });
      return 'shared';
    }
  } catch (e) {
    if (closed(e)) return 'cancelled';
  }
  await copyText(text);
  return 'copied';
}

export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // The iPhone app's page isn't one the clipboard opens to: the older way.
    const a = document.createElement('textarea');
    a.value = text;
    a.style.cssText = 'position:fixed;opacity:0';
    document.body.append(a);
    a.select();
    document.execCommand('copy');
    a.remove();
  }
}
