/**
 * The colour of a money category's icon: a muted red for every expense
 * category and green for every income one, the built-in ones and those
 * people make. The colour saved with a category is kept (the website and
 * older apps read it) but no longer shown for its icon.
 */
export function catTone(kind: string | undefined): string {
  return kind === 'income' ? 'var(--cat-income, #23926a)' : 'var(--cat-expense, #b8615a)';
}
