// CSV files from the web app. The table itself (quoting, the byte-order mark
// Excel needs for Arabic, dates) is the phone app's, shared through @core so
// the website's downloads and the app's export zip read the same.

export { csvDate, csvField, toCsv, type Cell } from '@core/lib/csv';

/** Hands the file to the browser as a download. Websites only: the phone app has no downloads folder to put it in. */
export function downloadCsv(name: string, csv: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
