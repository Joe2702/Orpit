// Features that are switched off in the app but kept whole underneath: their
// screens, data, server endpoints and tables stay, only the ways in are gone.
// Turning one back on is a one-word change here.
//
//   storyReports: the week, month and year story slides. They repeated the
//     week review with one bare number a slide. "Last 7 days" stays as the one
//     periodic summary.
//
// Matching strangers as accountability partners, which was here too, is gone:
// a partner is someone on the friends list now (screens/friends).
export const FLAGS = {
  storyReports: false,
} as const;
