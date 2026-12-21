// Receipts are stored as base64 data URLs. The client already downscales and
// re-encodes to JPEG before upload; this is the backstop so one oversized image
// can't bloat a shared free-tier database.
export const MAX_PHOTO_BYTES = 400_000;

export function cleanPhoto(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.startsWith('data:image/')) return null;
  if (raw.length > MAX_PHOTO_BYTES) return null;
  return raw;
}
