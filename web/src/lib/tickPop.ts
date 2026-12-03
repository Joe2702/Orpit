import React from 'react';

/**
 * Counts the times `done` turns on after the first render: 0 until the person
 * ticks, then 1, 2… so a tick's pop plays once for each tick and never when a
 * finished habit is merely shown. Used by the phone's HabitCheck and the
 * website's Check.
 */
export function useTickPop(done: boolean): number {
  const [n, setN] = React.useState(0);
  const was = React.useRef(done);
  React.useEffect(() => {
    if (done && !was.current) setN((x) => x + 1);
    was.current = done;
  }, [done]);
  return n;
}
