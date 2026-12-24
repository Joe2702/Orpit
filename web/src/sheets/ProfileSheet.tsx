import React, { useRef, useState } from 'react';
import { useUnsaved } from '../lib/unsaved';
import { useStore } from '../store';
import { api } from '../api';
import { Avatar, Pressable } from '../ui';
import { t } from '../i18n';

// Shrink whatever the user picks down to a small square so it stores/loads fast.
function fileToAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(t('Could not read image')));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error(t('That file is not an image')));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error(t('Image not supported')));
        // Cover-crop to a centered square.
        const min = Math.min(img.width, img.height);
        const sx = (img.width - min) / 2;
        const sy = (img.height - min) / 2;
        ctx.drawImage(img, sx, sy, min, min, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

export function ProfileSheet() {
  const { state, closeSheet, mutate, showToast, haptic, guest } = useStore();
  const [name, setName] = useState(state!.profile.name);
  const [email, setEmail] = useState(state!.profile.email);
  const [avatar, setAvatar] = useState<string | null>(state!.profile.avatar);
  const [busy, setBusy] = useState(false);
  useUnsaved([name, email, avatar]);
  const fileRef = useRef<HTMLInputElement>(null);
  // The address is how they sign in and get back in: it can change, never go blank.
  const newEmail = email.trim().toLowerCase();
  const emailOk = guest || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(newEmail);
  const canSave = !!name.trim() && emailOk;

  const pickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-picking the same file
    if (!file) return;
    try {
      setBusy(true);
      const data = await fileToAvatar(file);
      setAvatar(data);
      haptic();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('Could not use that image'));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!canSave) return;
    haptic();
    await mutate(
      () => api.updateMe({ name: name.trim(), avatar, ...(!guest && newEmail !== state!.profile.email ? { email: newEmail } : {}) }),
      t('Profile updated')
    );
    closeSheet();
  };

  const input: React.CSSProperties = {
    width: '100%',
    height: 52,
    borderRadius: 'calc(var(--r-md) * var(--sq))',
    border: '1px solid var(--border)',
    background: 'var(--bg)',
    padding: '0 16px',
    fontSize: 'var(--t-sub)',
    color: 'var(--text)',
    outline: 'none',
    marginBottom: 16,
  };

  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', margin: '8px 0 20px' }}>{t('Edit profile')}</div>

      <input ref={fileRef} type="file" accept="image/*" onChange={pickPhoto} style={{ display: 'none' }} />
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: 24 }}>
        <Pressable aria-label={t('Change photo')} style={{ position: 'relative' }} onClick={() => !busy && fileRef.current?.click()}>
          <Avatar name={name} src={avatar} size={84} />
          <div style={{ position: 'absolute', insetInlineEnd: -2, bottom: -2, width: 30, height: 30, borderRadius: '50%', background: 'var(--indigo)', border: '3px solid var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
            <svg width="15" height="15" style={{ fill: 'none', stroke: 'var(--on-accent)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
              <path d="M2 5.5h2.2l1-1.5h3.6l1 1.5H13v6.5H2Z" />
              <circle cx="7.5" cy="8.3" r="2.1" />
            </svg>
          </div>
        </Pressable>
        <Pressable
          onClick={() => !busy && fileRef.current?.click()}
          style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--indigo)', marginTop: 12, cursor: 'pointer' }}
        >
          {busy ? t('Processing…') : avatar ? t('Change photo') : t('Add a photo')}
        </Pressable>
        {avatar && !busy && (
          <Pressable onClick={() => setAvatar(null)} style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginTop: 8, cursor: 'pointer' }}>
            {t('Remove photo')}
          </Pressable>
        )}
      </div>

      <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('Name')}</div>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('Your name')} style={guest ? { ...input, marginBottom: 24 } : input} />
      {/* On this phone only, there's no account for an email to belong to yet. */}
      {!guest && (
        <>
          <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('Email')}</div>
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t('you@example.com')} style={{ ...input, marginBottom: 24 }} />
        </>
      )}
      <Pressable block
        onClick={save}
        style={{ background: canSave ? 'var(--indigo)' : 'color-mix(in srgb,var(--indigo) 40%,var(--surface))', color: 'var(--on-accent)', height: 54, borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 700, cursor: canSave ? 'pointer' : 'default', letterSpacing: '-.01em' }}
      >
        {t('Save profile')}
      </Pressable>
    </div>
  );
}
