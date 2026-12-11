import { Capacitor } from '@capacitor/core';

// On the phone the export zip is written to the app's cache so the share sheet
// can read it. It holds the whole history, money included, so it isn't left
// there: removed when sharing is cancelled or fails, swept before the next
// export, and swept on sign-out (which account deletion goes through). Not
// removed right after a successful share: Android's share resolves once a
// target is picked, before Gmail or Drive has read the file.
// Kept apart from dataActions.ts so the store can call it without a cycle.

/** The names exportName() makes (lib/exportFiles.ts). */
export const isExportFile = (name: string): boolean => /^Orpit export .*\.zip$/.test(name);

/** Delete one export from the cache. Never throws. */
export async function removeExport(name: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    await Filesystem.deleteFile({ path: name, directory: Directory.Cache });
  } catch {
    /* already gone, or the plugin isn't there */
  }
}

/** Delete every export left in the cache, except `keep`. Never throws. */
export async function sweepExports(keep?: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const { files } = await Filesystem.readdir({ path: '', directory: Directory.Cache });
    await Promise.all(
      files
        .filter((f) => isExportFile(f.name) && f.name !== keep)
        .map((f) => Filesystem.deleteFile({ path: f.name, directory: Directory.Cache }).catch(() => {}))
    );
  } catch {
    /* nothing to sweep, or the plugin isn't there */
  }
}
