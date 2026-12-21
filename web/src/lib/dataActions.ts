import { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useStore } from '../store';
import { api } from '../api';
import { fetchBackup, receiptFiles } from './backupFile';
import { buildExportZip, exportName, fileSize } from './exportFiles';
import { dayKey } from './format';
import { toBase64 } from './zip';
import { removeExport, sweepExports } from './exportCache';
import { t } from '../i18n';

// "Export data" and "Delete my account", from Settings and from Privacy: one
// flow each, so both places behave and word things the same way.

export type ExportStep = 'fetch' | 'build' | 'save';

/** What the row says while the export is under way. */
export const exportStepLabel = (s: ExportStep): string =>
  s === 'fetch' ? t('Getting your history…') : s === 'build' ? t('Building the file…') : t('Saving…');

/** Each way it can fail, said plainly: where it stopped, and what to try. */
class ExportError extends Error {}

/**
 * The export: the full history from the server, a dated zip of the JSON and a
 * spreadsheet per area, then the share sheet on the phone (Files, Drive,
 * email…) or a download on the web, like Apple Health's "Export All Health
 * Data". A blob link does nothing in Android's WebView, which is why the old
 * export often said "Export unavailable here".
 */
export function useExportData() {
  const { state, showToast } = useStore();
  const [step, setStep] = useState<ExportStep | null>(null);

  const run = async () => {
    if (step || !state) return;
    try {
      setStep('fetch');
      // Fetched from the server rather than assembled from state: the client
      // only holds a rolling window, so building the file locally would quietly
      // drop everything older.
      let got: Awaited<ReturnType<typeof fetchBackup>>;
      try {
        got = await fetchBackup(api);
      } catch {
        throw new ExportError(t('Couldn’t get your whole history, so nothing was saved. Check your connection and try again.'));
      }

      setStep('build');
      // Give the row a frame to say so before the (synchronous) zip work.
      await new Promise((r) => setTimeout(r, 0));
      const now = Date.now();
      const name = exportName(now);
      let zip: Uint8Array;
      try {
        zip = buildExportZip(got.all, { wCats: state.wCats, habits: state.habits }, now, receiptFiles(got.receipts, got.all.txns || [], dayKey));
      } catch {
        throw new ExportError(t('Couldn’t build the export file. Try again.'));
      }

      setStep('save');
      const size = fileSize(zip.length);
      if (Capacitor.isNativePlatform()) {
        // Into the app's cache, which the share sheet can read (the
        // FileProvider's cache-path) and Android may clear later.
        // Earlier exports still in the cache go first (lib/exportCache.ts).
        await sweepExports(name);
        let uri: string;
        try {
          const { Filesystem, Directory } = await import('@capacitor/filesystem');
          uri = (await Filesystem.writeFile({ path: name, data: toBase64(zip), directory: Directory.Cache })).uri;
        } catch {
          // Said neutrally: a full disk and a missing plugin fail the same way.
          throw new ExportError(t('Couldn’t save the file on this phone. Try again.'));
        }
        try {
          const { Share } = await import('@capacitor/share');
          await Share.share({ title: name, files: [uri], dialogTitle: t('Export data') });
        } catch (e) {
          // Nothing was shared, so the copy of the history goes at once.
          await removeExport(name);
          // Closing the share sheet without picking anything isn't a failure.
          if (/cancel/i.test(e instanceof Error ? e.message : String(e))) return;
          throw new ExportError(t('Couldn’t open the share sheet. Try again.'));
        }
        showToast(t('Export ready · {size}', { size }));
      } else {
        const url = URL.createObjectURL(new Blob([zip as BlobPart], { type: 'application/zip' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast(t('Saved {name} · {size}', { name, size }));
      }
    } catch (e) {
      showToast(e instanceof ExportError ? e.message : t('Couldn’t build the export file. Try again.'));
    } finally {
      setStep(null);
    }
  };

  return { run, step };
}

/**
 * Permanently delete the account (app-store requirement, and the honest
 * counterpart to "your data is yours"). Two confirmations and the password (if
 * the account has one), then sign out.
 */
export function useDeleteAccount() {
  const { state, confirm, askPassword, showToast, signOut } = useStore();
  return async () => {
    const ok = await confirm({
      title: t('Delete your account?'),
      message: t('Your account and everything in it will be permanently removed. This cannot be undone.'),
      confirmLabel: t('Delete account'),
    });
    if (!ok) return;
    const sure = await confirm({
      title: t('This is permanent'),
      message: t('Export your data first if you want to keep a copy. Continue?'),
      confirmLabel: t('Delete forever'),
    });
    if (!sure) return;
    // Final gate: prove it's really you. A phone left unlocked on a table
    // shouldn't be two taps away from erasing the account. Someone who signs in
    // with Google or Apple has no password to give, so the two questions above
    // are all there is to ask.
    if (state?.profile.hasPassword === false) {
      try {
        await api.deleteMyAccount('');
      } catch (e) {
        showToast(e instanceof Error ? e.message : t('Could not delete the account'));
        return;
      }
    } else {
      const done = await askPassword({
        title: t('Enter your password'),
        message: t('Confirm your password to permanently delete this account.'),
        confirmLabel: t('Delete account'),
        ask: 'current',
        danger: true,
        submit: ({ current }) => api.deleteMyAccount(current),
      });
      if (!done) return;
    }
    showToast(t('Account deleted'));
    signOut();
  };
}
