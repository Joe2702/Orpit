import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate, useParams } from 'react-router-dom';
import { useStore, useData } from '../store';
import { SKINS, loadSkinFonts } from '@core/lib/skins';
import { api, setToken } from '../api';
import { fetchBackup, importBackup, readBackupFile, receiptFiles } from '@core/lib/backupFile';
import { CODES, POPULAR, currencyName } from '@core/lib/currencies';
import { buildExportZip, exportName } from '@core/lib/exportFiles';
import { dayKey } from '@core/lib/format';
import type { Area } from '@core/lib/areas';
import { getDigits, setDigits } from '@core/i18n';
import { tipsAfter, tipsHad } from '@core/lib/tipRules';
import { date, t, tk, tn, getLang, setLangPref } from '../i18n';
import { Avatar, Button, Dialog, Field, FormFoot, Seg, Switch } from '../ui/kit';
import { Icon, type IconName } from '../ui/Icon';
import { saveCsv, type ExportKind } from '../lib/exports';
import { switchToPhone } from '../layout/nav';

// Settings in sections down the side, the way desktop apps do it. The same
// page, trimmed, is the first thing a new account sees on the website.

// tk puts a phrase under the Arabic check. Without it, one missing its Arabic
// showed in English and no test said so.
const MODULES: [string, string, string, IconName, Area][] = [
  ['habits', 'Habits', tk('Things you want to do most days'), 'habits', 'habits'],
  ['workouts', 'Workouts', tk('Runs, gym sessions, matches'), 'fitness', 'workouts'],
  ['sleep', 'Sleep', tk('When you went to bed and woke up'), 'sleep', 'sleep'],
  ['finances', 'Money', tk('Spending, accounts, budgets and bills'), 'money', 'money'],
  ['todos', 'Tasks', tk('To-do lists with due dates'), 'tasks', 'todo'],
  ['counters', 'Counters', tk('Pages read, glasses of water, reps'), 'counter', 'counters'],
];
const ALL = MODULES.map((m) => m[0]);

const SECTIONS: [string, string, IconName][] = [
  ['profile', 'Profile', 'user'],
  ['appearance', 'Appearance', 'palette'],
  ['region', tk('Language and currency'), 'globe'],
  ['trackers', 'What you track', 'toggles'],
  ['security', tk('Password and sign-in'), 'lock'],
  ['data', tk('Your data'), 'database'],
];

export function Settings({ setup }: { setup?: boolean }) {
  const { section = 'profile' } = useParams();
  if (setup) return <Setup />;
  return (
    <div className="page narrow">
      <div className="page-head">
        <div>
          <h1 className="page-title">{t('Settings')}</h1>
          <div className="page-sub">{t('These follow your account, on the website and on your phone.')}</div>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '230px minmax(0, 1fr)', gap: 32, alignItems: 'start' }}>
        <nav className="settings-nav" style={{ position: 'sticky', top: 80, display: 'grid', gap: 2 }}>
          {SECTIONS.map(([k, label, icon]) => (
            <NavLink key={k} to={`/settings/${k}`} className={() => (section === k ? 'active' : '')}>
              <Icon name={icon} size={16} />
              {t(label)}
            </NavLink>
          ))}
        </nav>
        <div className="card" style={{ padding: '8px 24px 8px' }}>
          {section === 'appearance' ? <Appearance /> : section === 'region' ? <Region /> : section === 'trackers' ? <Trackers /> : section === 'security' ? <Security /> : section === 'data' ? <Data /> : <Profile />}
        </div>
      </div>
    </div>
  );
}

const Row = ({ title, sub, children }: { title: string; sub?: React.ReactNode; children?: React.ReactNode }) => (
  <div className="setting-row">
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontWeight: 600 }}>{title}</div>
      {sub && <div className="faint" style={{ fontSize: 14, marginTop: 2 }}>{sub}</div>}
    </div>
    {children && <div style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 8 }}>{children}</div>}
  </div>
);

function useProfile() {
  const { mutate } = useStore();
  return (patch: Partial<ReturnType<typeof useData>['profile']>, done?: string) => mutate((st) => ({ ...st, profile: { ...st.profile, ...patch } }), () => api.updateMe(patch), done);
}

function Profile() {
  const s = useData();
  const save = useProfile();
  const { mutate, toast } = useStore();
  const [name, setName] = useState(s.profile.name);
  const [email, setEmail] = useState(s.profile.email);
  const file = useRef<HTMLInputElement>(null);
  /** On again starts them afresh: every page has its tips to give once more. */
  const tips = (on: boolean) => {
    tipsHad.clear();
    mutate((st) => ({ ...st, profile: { ...st.profile, ...tipsAfter(st.profile, { tipsOn: on }) } }), () => api.updateMe({ tipsOn: on }), on ? t('Each page will show its tips again') : undefined);
  };
  const pick = (f: File) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      const n = 256;
      const k = Math.max(n / img.width, n / img.height);
      c.width = n;
      c.height = n;
      c.getContext('2d')!.drawImage(img, (n - img.width * k) / 2, (n - img.height * k) / 2, img.width * k, img.height * k);
      save({ avatar: c.toDataURL('image/jpeg', 0.85) }, t('Photo updated'));
      URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(f);
  };
  return (
    <>
      <Row title={t('Photo')} sub={t('Shown in the corner, and to your friends if you have any.')}>
        <Avatar name={s.profile.name} src={s.profile.avatar} size={44} />
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
        <Button size="sm" onClick={() => file.current?.click()}>{t('Upload')}</Button>
        {s.profile.avatar && <Button size="sm" kind="ghost" onClick={() => save({ avatar: null }, t('Photo removed'))}>{t('Remove')}</Button>}
      </Row>
      <form className="setting-row" onSubmit={(e) => (e.preventDefault(), name.trim() && save({ name: name.trim() }, t('Saved')))} style={{ alignItems: 'flex-end' }}>
        <Field label={t('Name')} style={{ flex: 1 }}>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Button type="submit" disabled={name.trim() === s.profile.name || !name.trim()}>{t('Save')}</Button>
      </form>
      <form className="setting-row" onSubmit={(e) => (e.preventDefault(), email.trim() && save({ email: email.trim() }, t('Saved')))} style={{ alignItems: 'flex-end' }}>
        <Field label={t('Email')} style={{ flex: 1 }} hint={s.profile.emailVerified ? t('Confirmed') : t('Not confirmed yet. Confirming makes password resets reliable.')}>
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        {!s.profile.emailVerified && (
          <Button kind="ghost" onClick={() => mutate(null, async () => (await api.sendVerify(), api.state()), t('Check your inbox for the link'))}>
            {t('Send link')}
          </Button>
        )}
        <Button type="submit" disabled={email.trim() === s.profile.email}>{t('Save')}</Button>
      </form>
      <Row title={t('Member since')}>
        <span className="muted">{s.profile.createdAt ? date(s.profile.createdAt, { year: 'numeric', month: 'long', day: 'numeric' }) : '—'}</span>
      </Row>
      <Row title={t('Page tips')} sub={t('A quick pointer the first time you open a page')}>
        <Switch on={s.profile.tipsOn !== false} onChange={tips} label={t('Page tips')} />
      </Row>
      <Row title={t('Phone layout')} sub={t('Prefer the phone app’s layout on this computer? You can switch back from its menu.')}>
        <Button size="sm" icon="phone" onClick={() => (toast(t('Switching…')), switchToPhone())}>{t('Use the phone layout')}</Button>
      </Row>
    </>
  );
}

function Appearance() {
  const s = useData();
  const save = useProfile();
  const { skin } = useStore();
  // Every card is drawn in its own theme, so fetch all their fonts.
  useEffect(() => {
    SKINS.forEach((x) => loadSkinFonts(x.id));
  }, []);
  return (
    <>
      <Row title={t('Theme')} sub={t('Changes the whole look: the page, the type, the corners and how habits are ticked. Your phone follows too.')} />
      <div role="radiogroup" aria-label={t('Theme')} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 12, margin: '0 0 24px' }}>
        {SKINS.map((x) => {
          const on = x.id === skin.id;
          return (
            <button key={x.id} type="button" role="radio" aria-checked={on} className="skin-card" data-skin={x.id} onClick={() => !on && save({ skin: x.id }, t('Saved'))}>
              <span className="skin-sample">
                <span className="skin-aa">Aa</span>
                <span className="skin-dot" />
              </span>
              <span className="skin-name">{t(x.name)}</span>
              <span className="skin-blurb">{t(x.blurb)}</span>
              <span className="skin-mode">{x.mode === 'dark' ? t('Always dark') : x.mode === 'light' ? t('Always light') : t('Light or dark')}</span>
            </button>
          );
        })}
      </div>
      <Row title={t('Appearance')} sub={skin.mode ? undefined : t('System follows your computer’s setting.')}>
        {skin.mode ? (
          <span className="muted">{skin.mode === 'dark' ? t('{name} is always dark.', { name: t(skin.name) }) : t('{name} is always light.', { name: t(skin.name) })}</span>
        ) : (
          <Seg value={s.profile.theme} onChange={(v) => save({ theme: v })} options={[['system', t('System')], ['light', t('Light')], ['dark', t('Dark')]]} />
        )}
      </Row>
    </>
  );
}

function Region() {
  const s = useData();
  const save = useProfile();
  const ar = getLang() === 'ar';
  const codes = [...POPULAR, ...CODES.filter((c: string) => !POPULAR.includes(c))];
  return (
    <>
      <Row title={t('Language')} sub={t('For this browser. The page reloads to switch.')}>
        <select className="select" style={{ width: 200 }} value={getLang()} onChange={(e) => setLangPref(e.target.value as 'en' | 'ar')}>
          <option value="en">English</option>
          <option value="ar">العربية</option>
        </select>
      </Row>
      {ar && (
        <Row title={t('Digits')}>
          <Seg value={getDigits()} onChange={setDigits} options={[['latn', '123'], ['arab', '١٢٣']]} />
        </Row>
      )}
      <Row title={t('Currency')} sub={t('What amounts are shown in. Changing it doesn’t convert anything.')}>
        <select className="select" style={{ width: 280 }} value={s.profile.currency} onChange={(e) => save({ currency: e.target.value }, t('Saved'))}>
          {codes.map((c) => (
            <option key={c} value={c}>
              {c} · {currencyName(c, ar ? 'ar' : 'en')}
            </option>
          ))}
        </select>
      </Row>
    </>
  );
}

function ModuleToggles({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
      {MODULES.map(([k, label, sub, icon, area]) => {
        const on = value.includes(k);
        const flip = () => {
          const next = on ? value.filter((x) => x !== k) : [...value, k];
          if (next.length) onChange(next);
        };
        return (
          <div key={k} className="card" role="checkbox" aria-checked={on} tabIndex={0} onClick={flip} onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && (e.preventDefault(), flip())} style={{ padding: '16px 16px', display: 'flex', gap: 12, alignItems: 'center', cursor: 'pointer', borderColor: on ? 'var(--accent-line)' : undefined, background: on ? 'color-mix(in srgb, var(--accent) 6%, var(--panel))' : undefined }}>
            <span style={{ width: 34, height: 34, borderRadius: 9, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: on ? `color-mix(in srgb, var(--area-${area}) 14%, transparent)` : 'var(--panel-2)', color: on ? `var(--area-${area})` : 'var(--text-3)' }}>
              <Icon name={icon} size={17} />
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontWeight: 600 }}>{t(label)}</span>
              <span className="faint" style={{ fontSize: 12 }}>{t(sub)}</span>
            </span>
            <Switch on={on} onChange={flip} label={t(label)} />
          </div>
        );
      })}
    </div>
  );
}

function Trackers() {
  const s = useData();
  const save = useProfile();
  const value = s.profile.modules || ALL;
  return (
    <div style={{ padding: '16px 0' }}>
      <div className="muted" style={{ marginBottom: 16 }}>{t('Turn off what you don’t use: it leaves the menus and the overview. Nothing is deleted.')}</div>
      <ModuleToggles value={value} onChange={(v) => save({ modules: v.length === ALL.length ? null : v })} />
    </div>
  );
}

function Security() {
  const { toast } = useStore();
  const [pw, setPw] = useState(false);
  // Someone who signs in with Google or Apple has no password until they set one.
  const has = useData().profile.hasPassword !== false;
  return (
    <>
      <Row title={t('Password')} sub={has ? t('A new password signs out every other browser and phone.') : t('You sign in with Google or Apple. Set a password to sign in with your email too.')}>
        <Button size="sm" onClick={() => setPw(true)}>{has ? t('Change password') : t('Set a password')}</Button>
      </Row>
      <Row title={t('Other devices')} sub={t('Signs out every other browser and phone. This one stays signed in.')}>
        <Button
          size="sm"
          onClick={async () => {
            try {
              const r = await api.signOutOthers();
              setToken(r.token);
              toast(t('Signed out everywhere else'));
            } catch (e) {
              toast(e instanceof Error ? e.message : t('That didn’t work'), { bad: true });
            }
          }}
        >
          {t('Sign out other devices')}
        </Button>
      </Row>
      {pw && <PasswordDialog onClose={() => setPw(false)} />}
    </>
  );
}

function PasswordDialog({ onClose }: { onClose: () => void }) {
  const { toast, replace } = useStore();
  const s = useData();
  const has = s.profile.hasPassword !== false;
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      title={has ? t('Change password') : t('Set a password')}
      onClose={onClose}
      onSubmit={async () => {
        setBusy(true);
        try {
          const r = await api.changePassword(cur, next);
          // The old sign-in stopped working with the old password; this one is new.
          if (r.token) setToken(r.token);
          if (!has) replace({ ...s, profile: { ...s.profile, hasPassword: true } });
          toast(has ? t('Password changed') : t('Password saved'));
          onClose();
        } catch (e) {
          setErr(e instanceof Error ? e.message : t('That didn’t work'));
        }
        setBusy(false);
      }}
      footer={<FormFoot onCancel={onClose} busy={busy} saveLabel={has ? t('Change password') : t('Save')} />}
    >
      <div style={{ display: 'grid', gap: 16 }}>
        {has && (
          <Field label={t('Current password')}>
            <input className="input" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} required />
          </Field>
        )}
        <Field label={t('New password')} hint={t('At least 8 characters.')}>
          <input className="input" type="password" autoComplete="new-password" minLength={8} value={next} onChange={(e) => setNext(e.target.value)} required />
        </Field>
        {err && <div style={{ color: 'var(--bad)', fontSize: 14 }}>{err}</div>}
      </div>
    </Dialog>
  );
}

function Data() {
  const s = useData();
  const { toast, replace, signOut } = useStore();
  const file = useRef<HTMLInputElement>(null);
  const [del, setDel] = useState(false);
  const [saving, setSaving] = useState(false);
  // The same zip the phone app saves (web/src/lib/backupFile.ts).
  const everything = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const { all, receipts } = await fetchBackup(api);
      const zip = buildExportZip(all, { wCats: s.wCats, habits: s.habits }, Date.now(), receiptFiles(receipts, all.txns || [], dayKey));
      const url = URL.createObjectURL(new Blob([zip as BlobPart], { type: 'application/zip' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = exportName();
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch {
      toast(t('Couldn’t get your whole history, so nothing was saved. Check your connection and try again.'), { bad: true });
    }
    setSaving(false);
  };
  const csv = (k: ExportKind) => saveCsv(k, s, toast);
  const restore = async (f: File) => {
    try {
      const r = await importBackup(readBackupFile(new Uint8Array(await f.arrayBuffer())), api.importData);
      replace(r.state);
      const said = r.added ? t('Added {n} entries', { n: r.added }) : t('Nothing new to import');
      toast(r.failed ? `${said} · ${tn(r.failed, '{n} entry couldn’t be read', '{n} entries couldn’t be read')}` : said, { bad: r.failed > 0 });
    } catch (e) {
      toast(e instanceof Error ? e.message : t('That file couldn’t be read'), { bad: true });
    }
  };
  return (
    <>
      <Row title={t('Download everything')} sub={t('Your whole history in one zip: spreadsheets, receipts, and a file Orpit can bring back.')}>
        <Button size="sm" icon="download" onClick={everything} disabled={saving}>{saving ? t('Getting your history…') : t('Download')}</Button>
      </Row>
      <Row title={t('Spreadsheets')} sub={t('Open in Excel, Numbers or Google Sheets.')}>
        <Button size="sm" onClick={() => csv('txns')}>{t('Transactions')}</Button>
        <Button size="sm" onClick={() => csv('workouts')}>{t('Workouts')}</Button>
        <Button size="sm" onClick={() => csv('sets')}>{t('Workout sets')}</Button>
        <Button size="sm" onClick={() => csv('sleep')}>{t('Sleep')}</Button>
        <Button size="sm" onClick={() => csv('habits')}>{t('Habits')}</Button>
      </Row>
      <Row title={t('Bring back an export')} sub={t('Adds what’s missing from an Orpit export. Never deletes anything.')}>
        <input ref={file} type="file" accept="application/json,.json,application/zip,.zip" hidden onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = ''; // so the same file can be chosen again
          if (f) void restore(f);
        }} />
        <Button size="sm" icon="upload" onClick={() => file.current?.click()}>{t('Choose file')}</Button>
      </Row>
      <Row title={t('Delete your account')} sub={t('Everything goes, on every device, for good. Download it first if you want to keep it.')}>
        <Button size="sm" kind="danger" onClick={() => setDel(true)}>{t('Delete account')}</Button>
      </Row>
      {del && <DeleteDialog onClose={() => setDel(false)} done={signOut} />}
    </>
  );
}

function DeleteDialog({ onClose, done }: { onClose: () => void; done: () => void }) {
  // With no password on the account there's none to ask for; the button alone confirms.
  const has = useData().profile.hasPassword !== false;
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  return (
    <Dialog
      title={t('Delete your account?')}
      onClose={onClose}
      onSubmit={async () => {
        try {
          await api.deleteMe(pw);
          done();
        } catch (e) {
          setErr(e instanceof Error ? e.message : t('That didn’t work'));
        }
      }}
      footer={
        <>
          <span className="spacer" />
          <Button kind="ghost" onClick={onClose}>{t('Cancel')}</Button>
          <Button kind="danger solid" type="submit">{t('Delete everything')}</Button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 16 }}>
        <div className="muted">{t('Your habits, workouts, sleep, money and tasks are deleted from Orpit’s server. This can’t be undone.')}</div>
        {has && (
          <Field label={t('Your password, to confirm')}>
            <input className="input" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required />
          </Field>
        )}
        {err && <div style={{ color: 'var(--bad)', fontSize: 14 }}>{err}</div>}
      </div>
    </Dialog>
  );
}

function Setup() {
  const s = useData();
  const { mutate } = useStore();
  const nav = useNavigate();
  const [mods, setMods] = useState<string[]>(s.profile.modules || ALL);
  const [currency, setCurrency] = useState(s.profile.currency || 'EGP');
  const ar = getLang() === 'ar';
  const codes = [...POPULAR, ...CODES.filter((c: string) => !POPULAR.includes(c))];
  const go = async () => {
    const patch = { modules: mods.length === ALL.length ? null : mods, currency };
    await mutate((st) => ({ ...st, profile: { ...st.profile, ...patch } }), () => api.updateMe(patch));
    nav('/', { replace: true });
  };
  return (
    <div className="page" style={{ maxWidth: 760 }}>
      <div style={{ textAlign: 'center', margin: '24px 0 32px' }}>
        <h1 className="page-title" style={{ fontSize: 28 }}>{s.profile.name.trim() ? t('Welcome to Orpit, {name}', { name: s.profile.name.trim().split(/\s+/)[0] }) : t('Welcome to Orpit')}</h1>
        <div className="page-sub" style={{ fontSize: 16 }}>{t('Two quick choices and you’re in. Both can be changed later in Settings.')}</div>
      </div>
      <div className="label" style={{ marginBottom: 8 }}>{t('What do you want to keep track of?')}</div>
      <ModuleToggles value={mods} onChange={setMods} />
      <div className="label" style={{ margin: '24px 0 8px' }}>{t('Your currency')}</div>
      <select className="select" style={{ maxWidth: 320 }} value={currency} onChange={(e) => setCurrency(e.target.value)}>
        {codes.map((c) => (
          <option key={c} value={c}>
            {c} · {currencyName(c, ar ? 'ar' : 'en')}
          </option>
        ))}
      </select>
      <div className="row" style={{ marginTop: 32, justifyContent: 'flex-end' }}>
        <Button kind="primary" onClick={go} style={{ height: 40, padding: '0 24px' }}>
          {t('Start using Orpit')}
        </Button>
      </div>
    </div>
  );
}
