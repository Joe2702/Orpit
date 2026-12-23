// Tappable things are real buttons now (Pressable in ui.tsx), which answer
// Enter and Space by themselves. A few are still <div>s marked role="button":
// rows that hold another control (a button can't contain one), the drag
// handle, the full-screen receipt, and the rows that are only sometimes
// tappable. These need telling, so a keyboard, switch-access or
// TalkBack-with-keyboard user can press them too.
export function installKeyActivation(doc: Document = document): void {
  doc.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target as HTMLElement | null;
    if (!el || el.tagName === 'BUTTON' || el.tagName === 'A' || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return;
    const role = el.getAttribute('role');
    if (role !== 'button' && role !== 'switch') return;
    if (el.getAttribute('aria-disabled') === 'true') return;
    e.preventDefault(); // Space would otherwise scroll the page
    el.click();
  });
}

/**
 * Where a key moves the choice in a group of `n` options (Segmented, ui.tsx),
 * from `at` (-1: nothing chosen yet). Right is forward in English and back in
 * Arabic; Up and Down don't mirror. Wraps at both ends. null: not a key the
 * group answers.
 */
export function rovingNext(key: string, at: number, n: number, rtl: boolean): number | null {
  if (n <= 0) return null;
  if (key === 'Home') return 0;
  if (key === 'End') return n - 1;
  const steps: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
  let step = steps[key];
  if (!step) return null;
  if (rtl && (key === 'ArrowRight' || key === 'ArrowLeft')) step = -step;
  const from = at < 0 ? 0 : at;
  return (((from + step) % n) + n) % n;
}
