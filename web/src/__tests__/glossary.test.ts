import { describe, it, expect } from 'vitest';
import { AR } from '../i18n/ar';

// The app's words for its own parts, so every screen says the same thing:
//   Habits, Workouts, Sleep, Money, To-do and Counters name the areas.
//   An item in a to-do list is a "task" (like Microsoft To Do).
//   A "transaction" is any expense, income or transfer.
// Not "training" (it's Workouts) and not "Finances" (it's Money). Every phrase
// the app shows has an entry in the Arabic dictionary, so its English keys are
// the full list of what a person can read.

describe('glossary', () => {
  it('names the areas the same way everywhere', () => {
    const off = Object.keys(AR).filter((k) => /\b(finances|training)\b/i.test(k));
    expect(off).toEqual([]);
  });
});
