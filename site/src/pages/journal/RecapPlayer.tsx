import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { RecapStory } from '@core/screens/RecapStory';
import { dayKey } from '@core/lib/format';
import { api } from '../../api';
import { useData } from '../../store';
import { useFocusTrap } from '../../ui/kit';

/**
 * The phone's recap story, in a phone-shaped window over the page. The story
 * fills the screen with position: fixed, which a transformed parent
 * (.story-frame) turns into filling that window.
 */
export function RecapPlayer({ year, month, onClose }: { year: number; month: number; onClose: () => void }) {
  const state = useData();
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box);
  useEffect(() => {
    const root = document.documentElement;
    const was = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = was;
    };
  }, []);
  return createPortal(
    <>
      <div className="scrim story-scrim" onMouseDown={onClose} />
      <div ref={box} tabIndex={-1} className="story-frame">
        <RecapStory state={state} year={year} month={month} desktop count={(name) => void api.countUse(dayKey(), name).catch(() => {})} onClose={onClose} />
      </div>
    </>,
    document.body
  );
}
