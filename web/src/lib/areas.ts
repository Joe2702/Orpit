// Each area of the app has one colour (theme.css --area-*), used for its
// charts, icons and progress marks, so Workouts looks like Workouts wherever it
// appears. The accent (--indigo) stays for controls, links and selection.

export const AREAS = ['habits', 'workouts', 'sleep', 'money', 'todo', 'counters'] as const;
export type Area = (typeof AREAS)[number];

/** The colour key for an area, as the charts take it (`var(--area-sleep)`). */
export const areaKey = (a: Area): string => `area-${a}`;
