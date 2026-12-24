import React from 'react';
import { HabitCheck, useSkin } from './HabitCheck';
import { dueLabel } from './lib/todos';
import { useTodoActions } from './lib/todoActions';
import type { Todo } from './types';
import { t } from './i18n';
import { Pressable } from './ui';
import { Hold } from './HoldMenu';
import { useItemMenus } from './lib/itemMenus';

/** One task: a tick box, the title, and when it's due. Tapping the words opens it. */
export function TodoRow({
  x,
  color = 'indigo',
  list,
  onOpen,
  border = true,
}: {
  x: Todo;
  color?: string;
  /** Shown under the title when the row is outside its own list. */
  list?: { name: string; color: string };
  onOpen?: () => void;
  border?: boolean;
}) {
  const skin = useSkin();
  const { toggle } = useTodoActions();
  const menus = useItemMenus();
  const done = x.doneTs != null;
  const due = x.due && !done ? dueLabel(x.due) : null;
  const dueColor = due?.kind === 'late' ? 'var(--danger)' : due?.kind === 'today' ? 'var(--indigo)' : 'var(--text2)';
  const meta: React.ReactNode[] = [];
  if (list)
    meta.push(
      <span key="l" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        <span style={{ width: 7, height: 7, borderRadius: '50%', background: `var(--${list.color})`, flex: 'none' }} />
        {list.name}
      </span>
    );
  if (due) meta.push(<span key="d" style={{ color: dueColor, fontWeight: due.kind === 'late' || due.kind === 'today' ? 600 : 400 }}>{due.kind === 'late' ? t('Late · {when}', { when: due.text }) : due.text}</span>);
  if (x.note) meta.push(<span key="n" dir="auto" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{x.note.split('\n')[0]}</span>);

  return (
    <Hold items={() => menus.todo(x, () => onOpen?.())}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, borderBottom: border ? '1px solid var(--hairline)' : 'none', background: 'var(--surface)' }}>
      <Pressable
        role="checkbox"
        aria-checked={done}
        aria-label={x.title}
        onClick={() => toggle(x)}
        className="press92"
        style={{ width: 52, alignSelf: 'stretch', flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
      >
        {/* The theme's own tick where it has one; otherwise a circle in the list's colour. */}
        {skin.check === 'circle' ? (
          <span
            style={{
              width: 24,
              height: 24,
              borderRadius: '50%',
              border: `1.5px solid ${done ? `var(--${color})` : 'var(--text3)'}`,
              background: done ? `var(--${color})` : 'transparent',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'background .2s, border-color .2s',
            }}
          >
            {done && (
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden style={{ fill: 'none', stroke: 'var(--on-accent)', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
                <path d="M2.5 6.2l2.3 2.3 4.7-5" />
              </svg>
            )}
          </span>
        ) : (
          <HabitCheck done={done} />
        )}
      </Pressable>
      <div
        role={onOpen ? 'button' : undefined}
        tabIndex={onOpen ? 0 : undefined}
        onClick={onOpen}
        style={{ flex: 1, minWidth: 0, padding: '12px 0', paddingInlineEnd: 16, cursor: onOpen ? 'pointer' : 'default' }}
      >
        <div
          style={{
            fontSize: 'var(--t-body)',
            fontWeight: 400,
            color: done ? 'var(--text3)' : 'var(--text)',
            textDecoration: done ? 'line-through' : 'none',
            lineHeight: 1.35,
            overflowWrap: 'anywhere',
          }}
        >
          {x.title}
        </div>
        {meta.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 2, minWidth: 0 }}>
            {meta.map((m, i) => (
              <React.Fragment key={i}>
                {i > 0 && <span aria-hidden>·</span>}
                {m}
              </React.Fragment>
            ))}
          </div>
        )}
      </div>
    </div>
    </Hold>
  );
}
