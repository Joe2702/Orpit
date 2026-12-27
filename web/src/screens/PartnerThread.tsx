import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { api } from '../api';
import { BackButton, Pressable } from '../ui';
import { getLive, putLive } from '../lib/live';
import { TRACKER, firstName, type News } from '../lib/friends';
import type { PartnerState } from '../types';
import { t } from '../i18n';
import { Bubble, Composer, Face, Failed, Talk, Waiting, card, small, usePartner } from './friends/parts';

// The conversation with an accountability partner.
//
// Notes about a tracker and the chat are one thread, because they're one
// conversation: "you missed two days" and "how's it going" arrive in the order
// they were said, with the tracker as a tag on the ones that have one. Opening
// it from a tracker starts the next note about that tracker.

/** Read again this often while it's open, so an answer turns up by itself. */
const EVERY = 15_000;

export function PartnerThread() {
  const { back, screenData, showToast } = useStore();
  const { data: st, error, reload } = usePartner(EVERY);
  const [to, setTo] = useState<string | null>(typeof screenData?.module === 'string' ? screenData.module : null);
  const end = useRef<HTMLDivElement>(null);
  const p = st?.partner;
  const count = p?.notes.length ?? 0;
  const unread = p?.unread ?? 0;

  // Read once it has been in front of someone, so the badges go.
  useEffect(() => {
    if (!unread) return;
    api
      .markPartnerSeen()
      .then(() => {
        const s = getLive<PartnerState>('partner');
        if (s?.partner) putLive('partner', { ...s, partner: { ...s.partner, unread: 0 } });
        const n = getLive<News>('news');
        if (n) putLive('news', { ...n, messages: 0 });
      })
      .catch(() => {});
  }, [unread, count]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [count]);

  const about: (string | null)[] = p ? [...(p.chat.open ? [null] : []), ...p.cards.filter((c) => c.level >= 3).map((c) => c.module)] : [];
  const at = about.includes(to) ? to : about[0] ?? null;
  const label = (m: string) => (TRACKER[m as keyof typeof TRACKER] ? t(TRACKER[m as keyof typeof TRACKER].label) : m);
  const send = async (body: string) => {
    try {
      await api.sendPartnerNote({ module: at, body });
      await reload();
      return true;
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Could not send'));
      return false;
    }
  };

  return (
    <div style={{ padding: '8px 20px 0', animation: 'fadeIn .35s ease', display: 'flex', flexDirection: 'column', flex: 1 }}>
      <div style={{ position: 'sticky', top: 0, zIndex: 3, display: 'flex', alignItems: 'center', gap: 12, margin: '0 -20px 8px', padding: '4px 20px 8px', background: 'var(--bg)' }}>
        <div aria-hidden style={{ position: 'absolute', insetInline: 0, bottom: '100%', height: 'env(safe-area-inset-top)', background: 'var(--bg)' }} />
        <BackButton onClick={back} />
        {p && <Face who={p} size={36} />}
        <div dir="auto" className="own-line" style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)' }}>{p ? firstName(p.name) : t('Messages')}</div>
      </div>

      <div style={{ flex: 1 }}>
        {!st ? (
          error ? <Failed why={error} again={reload} /> : <Waiting />
        ) : !p ? (
          <div style={{ ...card, ...small, padding: 20, textAlign: 'center' }}>{t('You don’t have a partner right now.')}</div>
        ) : count ? (
          <Talk list={p.notes} draw={(n) => <Bubble body={n.body} mine={n.mine} ts={n.ts} tag={n.module ? label(n.module) : undefined} />} />
        ) : (
          <div style={{ ...card, ...small, padding: 20, textAlign: 'center' }}>{t('Nothing here yet. A short, specific note lands better than a general one: “you’ve missed two days of workouts” beats “keep going”.')}</div>
        )}
        <div ref={end} style={{ height: 1 }} />
      </div>

      {p && (
        // Down over the home bar's strip too, or the messages show through under it.
        <div style={{ position: 'sticky', bottom: 0, zIndex: 2, margin: '8px -20px calc(-1 * env(safe-area-inset-bottom))', padding: '8px 20px calc(12px + env(safe-area-inset-bottom))', background: 'var(--bg)' }}>
          {!about.length ? (
            <div style={{ ...card, ...small, padding: 16 }}>{t('You can’t send anything yet. {name} needs to open a tracker for comments, or you both need to turn on chat.', { name: firstName(p.name) })}</div>
          ) : (
            <>
              {/* What it's about, shown always: a note that quietly attached
                  itself to the wrong tracker is a confusing kind of wrong. */}
              {about.length > 1 && (
                <div role="radiogroup" aria-label={t('About')} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                  {about.map((a) => (
                    <Pressable key={a ?? 'chat'} role="radio" aria-checked={a === at} onClick={() => setTo(a)} className="press96 hit" style={{ minHeight: 32, padding: '4px 12px', borderRadius: 'var(--r-pill)', cursor: 'pointer', fontSize: 'var(--t-foot)', fontWeight: 600, border: `1px solid ${a === at ? 'var(--indigo)' : 'var(--border)'}`, color: a === at ? 'var(--indigo)' : 'var(--text2)', background: a === at ? 'color-mix(in srgb, var(--indigo) 10%, var(--surface))' : 'var(--surface)' }}>
                      {a === null ? t('Chat') : label(a)}
                    </Pressable>
                  ))}
                </div>
              )}
              <Composer placeholder={at === null ? t('Message…') : t('Note about {module}…', { module: label(at) })} send={send} />
            </>
          )}
        </div>
      )}
    </div>
  );
}
