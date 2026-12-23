import React, { useState } from 'react';
import { barSizes, fromKg, myBar, parseNum, plain, plates, round, unitName } from '../../lib/gym';
import { useGym } from '../../lib/useGym';
import { chip, Pressable } from '../../ui';
import { num, t } from '../../i18n';
import { FieldLabel, INPUT } from './bits';

// What goes on each side of the bar. The plates are drawn to scale by weight,
// as they'd look from the front, so it can be read at a glance across a gym.

const PLATE_COLOR: Record<string, string> = { 25: 'rose', 20: 'indigo', 15: 'amber', 10: 'emerald', 5: 'text2', 2.5: 'text3', 1.25: 'text3', 45: 'indigo', 35: 'amber' };

export function PlateView({ start }: { start?: number }) {
  const { f } = useGym();
  const bars = barSizes(f.unit);
  const [bar, setBar] = useState(myBar(f));
  const [raw, setRaw] = useState(start ? String(fromKg(start, f.unit)) : f.unit === 'lb' ? '135' : '60');
  const total = parseNum(raw) ?? 0;
  const { side, left } = plates(total, bar, f.unit);
  const most = f.unit === 'lb' ? 45 : 25;
  return (
    <div style={{ marginTop: 16 }}>
      <FieldLabel htmlFor="plate-total">{t('Weight on the bar, {unit}', { unit: unitName(f.unit) })}</FieldLabel>
      <input id="plate-total" value={raw} onChange={(e) => setRaw(e.target.value)} onFocus={(e) => e.target.select()} inputMode="decimal" maxLength={7} style={{ ...INPUT, fontWeight: 600 }} />
      <div style={{ height: 16 }} />
      <FieldLabel>{t('The bar')}</FieldLabel>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {bars.map((b) => (
          <Pressable key={b} aria-pressed={b === bar} onClick={() => setBar(b)} style={chip(b === bar, 'var(--indigo)')}>{plain(b)} {unitName(f.unit)}</Pressable>
        ))}
      </div>
      <div aria-hidden dir="ltr" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 112, marginTop: 16, gap: 2 }}>
        <span style={{ width: 40, height: 8, borderRadius: 2, background: 'var(--text3)' }} />
        <span style={{ width: 8, height: 24, borderRadius: 2, background: 'var(--text3)' }} />
        {side.map((p, i) => (
          <span key={i} style={{ width: p >= 10 ? 16 : 12, height: 36 + Math.round((p / most) * 72), borderRadius: 4, background: `var(--${PLATE_COLOR[p] || 'text3'})` }} />
        ))}
        <span style={{ width: 32, height: 8, borderRadius: 2, background: 'var(--text3)' }} />
      </div>
      <div role="status" style={{ textAlign: 'center', marginTop: 8 }}>
        <div style={{ fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--text)' }}>
          {total < bar ? t('That’s less than the bar') : side.length ? <>{t('Each side')}: <bdi>{grouped(side)}</bdi></> : t('Just the bar')}
        </div>
        {total >= bar && left > 0 && <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 4 }}>{t('Closest with usual plates: {weight}', { weight: `${plain(round(total - left, 2))} ${unitName(f.unit)}` })}</div>}
      </div>
    </div>
  );
}

/** "20 × 2 + 5" for two twenties and a five. */
const grouped = (side: number[]): string =>
  [...new Set(side)].map((p) => {
    const n = side.filter((x) => x === p).length;
    return n > 1 ? `${plain(p)} × ${num(n)}` : plain(p);
  }).join(' + ');
