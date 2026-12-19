import React from 'react';

// On its own, apart from ui.tsx, so what the website shares (StoryShell.tsx,
// screens/RecapStory.tsx) can use it without the phone app's store.

/**
 * A real <button> that looks exactly like the <div> it replaces (the reset is
 * .pressable in theme.css). It answers Enter and Space itself and reads as a
 * button without a role. A button shrink-wraps where a div fills its line:
 * `block` gives it the full width, for one sitting in ordinary block flow;
 * `inline` keeps a text link inline. A button can't hold another control
 * (a button, a link, an input), so a row with one inside stays a div.
 */
export const Pressable = React.forwardRef<
  HTMLButtonElement,
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type'> & { block?: boolean; inline?: boolean }
>(function Pressable({ block, inline, className, ...rest }, ref) {
  const cls = ['pressable', block && 'block', inline && 'inline', className].filter(Boolean).join(' ');
  return <button ref={ref} type="button" className={cls} {...rest} />;
});
