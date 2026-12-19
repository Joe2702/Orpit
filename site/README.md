# Orpit on a computer

The desktop website: its own design, layout and pages, built for a big screen,
a mouse and a keyboard. Phones keep the phone app (`web/`), which is also what
the Android app bundles.

- **Pages:** Overview, Habits (and Counters), Fitness (Workouts and Sleep),
  Money (Overview, Transactions, Accounts, Budgets, Goals, Bills, Categories),
  Tasks, Journal (Notes, Get better tomorrow, Monthly recap), Insights,
  Settings, and sign-in/sign-up/password reset.
- **Desktop interactions:** real page addresses, a command menu (Ctrl/⌘ K),
  keyboard shortcuts (`?` lists them), side panels for details, dialogs for
  forms, tables with sorting, bulk actions and CSV export.
- **Shared with the phone app:** the arithmetic (balances, streaks, safe to
  spend, dates, money formatting) and the Arabic for words both apps use, imported
  from `web/src` as `@core/...`. Three things are shared as drawn, so they look
  and behave the same on both: the logo, the paper of a Notes page
  (`web/src/Paper.tsx`) and the monthly recap's story
  (`web/src/screens/RecapStory.tsx`). Those three take what they need as props and
  must not import the phone app's store.
- **Arabic:** the website's own phrases are in `src/i18n-ar.ts`; `npm test`
  fails if any phrase is missing.

## Which app a visitor gets

The server (`server/src/view.ts`) sends computers this site and phones the phone
app. Either can switch: "Use the phone layout" here, "Desktop site" there. The
choice is the `orbit_view` cookie. The site's files are served from `/d/`.

## Commands

```
npm install          # needs web/ installed too, for @core
npm run dev          # http://localhost:5174, API proxied to :4000
npm run build        # type check + build to dist/
npm test
VITE_DEMO=1 npx vite build --outDir dist-demo --base ./   # self-contained demo
```

`VITE_GOOGLE_CLIENT_ID` (the same one the phone build uses) shows the Google
sign-in button.
