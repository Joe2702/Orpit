// Demo build only (VITE_DEMO=1).
//
// A web preview of a branch can't sign in to the real server: the server only
// answers the app's own origins. So the demo carries a believable fourteen
// months of someone's data and a small stand-in for the server that lives in
// the page and answers the app's requests. Logging, checking off, editing and
// deleting all work; a reload starts the demo over. Nothing leaves the page.

// @ts-expect-error plain-JS demo data shared with the screenshot tour
import { state as seed } from '../../tools/richstate.mjs';
import type { AppState, Page } from './types';
import { t } from './i18n';
import { dayKey } from './lib/format';
import { cleanPage, isBlank, pageMeta } from './lib/pages';
import { entryOf, hasEntry, savedEntry } from './lib/journal';
import { fitnessRequest } from './lib/fitnessLocal';
import { tipsAfter } from './lib/tipRules';
import { pinnedFirst } from './lib/habitOrder';

/**
 * The demo as an iPhone would have it: the iPhone can't read bank messages,
 * so nothing that only they produce (imported entries, the review queue, a
 * balance "the bank said", linked senders). Hand-typed entries stay, without
 * their message flags. The App Store pictures are taken from this
 * (tools/store/shots.mjs sets orbit_demo_nosms), so they show what iOS does.
 */
export function withoutBankMessages(s: AppState): AppState {
  return {
    ...s,
    txns: s.txns
      .filter((x: any) => !x.auto && !x.smsKey)
      .map(({ sms, review, smsKey, pairKey, dupOf, ...x }: any) => x),
    accounts: s.accounts.map(({ smsBalance, smsBalanceTs, ...a }: any) => ({ ...a, smsLinks: [] })),
  };
}
const noSms = (() => {
  try {
    return localStorage.getItem('orbit_demo_nosms') === '1';
  } catch {
    return false; // not in a browser
  }
})();

let db: AppState = JSON.parse(JSON.stringify(seed));
if (noSms) db = withoutBankMessages(db);
// "#intro" on the demo's address starts it as a new account: the first-run
// tour, and the quick one after it.
try {
  if (typeof location !== 'undefined' && location.hash === '#intro') Object.assign(db.profile, { introDone: false, tourPhone: false, tourDesk: false, tipsSeen: [] });
} catch {
  /* not in a browser */
}
let nextId = 1;
const newId = () => `demo${nextId++}`;

// The evening reflection and Notes: a few weeks of reflections, most days
// written, and some pages, one with a line highlighted and one drawn on.
const pageDocs: Record<string, Page> = {};
{
  const ago = (n: number) => dayKey(Date.now() - n * 86_400_000);
  const lines: [number, number, string, string | null, string | null][] = [
    [1, 4, 'Long day, but the run felt easy', 'Ran 6k before work and still had legs for the stairs.', 'Lay out the running kit tonight so the morning starts itself.'],
    [2, 5, 'Got the report out', 'Two hours with the phone in another room.', 'Start with the hardest task before checking messages.'],
    [4, 4, 'Slow start, strong finish', null, null],
    [5, 2, 'Too much coffee, not enough water', null, 'A glass of water before each coffee.'],
    [6, 5, 'Family lunch, good talk with Dad', 'We talked for an hour without looking at a screen.', null],
    [8, 2, 'Skipped the gym, felt it', null, 'Pack the gym bag the night before.'],
    [9, 3, 'Quiet, steady day', null, null],
    [11, 4, 'Finished the book', 'The last fifty pages in one sitting.', 'Pick the next one before bed so there is no gap.'],
    [12, 1, 'Overspent on takeaway', null, 'Cook twice this week.'],
    [15, 5, 'Best sleep in weeks', null, 'Phone out of the bedroom again.'],
  ];
  db.reflections = lines.map(([n, mood, summary, good, body]) => ({ day: ago(n), mood, summary, good, body, ts: Date.now() - n * 86_400_000 }));
  const put = (n: number, p: Partial<Page>) => (pageDocs[ago(n)] = cleanPage(ago(n), p, Date.now() - n * 86_400_000));
  put(1, {
    body: 'Morning pages\n\nRan 6k before work and the legs held up. Lunch with Sara: she wants to start the 30-day walking challenge too.\n\nTo remember: book the dentist, call the bank about the card.',
    typeface: 'hand', size: 'lg', ink: 'indigo',
    strokes: [
      { t: 'hl', c: 'amber', w: 44, p: [40, 484, 660, 484] },
      { t: 'pen', c: 'coral', w: 6, p: [60, 1150, 200, 1160, 360, 1150, 520, 1165] },
    ],
  });
  put(3, { body: 'Ideas for the weekend: the coast, or finally sort the balcony plants.', typeface: 'serif', paper: 'teal' });
  put(9, { body: 'Notes from the talk on habits: make it obvious, make it easy. Two minutes counts.', typeface: 'sans' });
  put(35, { body: 'A long walk by the Nile, then koshary. Wrote down three things I want from next month: more sleep, fewer takeaways, one new book.', typeface: 'serif', paper: 'amber' });
  db.pages = Object.values(pageDocs).map(pageMeta).sort((a, b) => (a.day < b.day ? 1 : -1));
  // Two months of steps from the phone, for the recap, if the sample has none.
  if (!db.steps?.length) {
    db.steps = Array.from({ length: 60 }, (_, i) => {
      const n = 60 - i;
      const count = Math.round(6200 + 3800 * Math.sin(n * 1.7) * Math.cos(n * 0.6) + (n % 7 === 5 ? 3500 : 0));
      return { day: ago(n), count: Math.max(1800, count), source: 'Apple Health' };
    });
  }
}

// URL segment → the state list it edits.
const LISTS: Record<string, keyof AppState> = {
  nights: 'nights',
  txns: 'txns',
  habits: 'habits',
  counters: 'counters',
  milestones: 'milestones',
  accounts: 'accounts',
  budgets: 'budgets',
  goals: 'goals',
  recurring: 'recurring',
  fcats: 'fcats',
  categories: 'wCats',
  'todo-lists': 'todoLists',
  todos: 'todos',
};

const PARTNER = { eligible: true, dob: '2001-12-12', gender: null, want: 'any', queued: false, recent: null, partner: null };

function shapeTxn(b: any) {
  const amt = Math.abs(Number(b.amount) || 0);
  const toAccId = b.toAccId || null;
  const adjust = !toAccId && !!b.adjust;
  const income = !toAccId && !adjust && !!b.income;
  const refund = !toAccId && !adjust && !income && !!b.refund;
  return {
    name: String(b.name || b.cat || 'Payment'),
    cat: toAccId ? 'Transfer' : adjust ? 'Adjustment' : String(b.cat || 'Other'),
    amount: adjust ? Number(b.amount) || 0 : income || refund ? amt : -amt,
    income,
    accId: b.accId || null,
    toAccId,
    adjust,
    note: b.note ?? null,
    photo: false,
    // Edited by hand: no longer a guess.
    review: false,
    auto: false,
  };
}

function handle(method: string, path: string, body: any): { status: number; json: unknown } {
  const ok = (json: unknown = db) => ({ status: 200, json });
  const parts = path.split('/').filter(Boolean); // e.g. ['habits', '3', 'toggle']

  if (path === '/health') return ok({ ok: true, schema: true });
  if (path === '/state' || path === '/export') return ok();
  if (path.startsWith('/partner')) return ok(PARTNER);
  if (path.startsWith('/auth/')) return ok({ token: 'demo', state: db });
  if (path.startsWith('/push/')) return ok({ ok: true, sent: 0, key: '' });
  const daily = path.match(/^\/(reflections|pages)\/(\d{4}-\d{2}-\d{2})$/);
  if (daily) {
    const [, kind, d] = daily;
    if (kind === 'reflections') {
      const e = savedEntry(entryOf(body));
      const rest = (db.reflections || []).filter((r) => r.day !== d);
      db = { ...db, reflections: method === 'PUT' && hasEntry(e) ? [{ day: d, ...e, ts: Date.now() }, ...rest].sort((a, b) => (a.day < b.day ? 1 : -1)) : rest };
      return ok();
    }
    if (method === 'GET') return pageDocs[d] ? ok(pageDocs[d]) : { status: 404, json: { error: 'No page for that day' } };
    if (method === 'PUT') {
      const p = cleanPage(d, body);
      if (isBlank(p)) delete pageDocs[d];
      else pageDocs[d] = p;
    } else if (method === 'DELETE') delete pageDocs[d];
    db = { ...db, pages: Object.values(pageDocs).map(pageMeta).sort((a, b) => (a.day < b.day ? 1 : -1)) };
    return ok();
  }

  if (path === '/me' && method === 'PATCH') {
    db = { ...db, profile: { ...db.profile, ...body, ...tipsAfter(db.profile, body) } };
    return ok();
  }
  const fit = fitnessRequest(db, method, path, body, Date.now(), newId);
  if (fit) {
    if (fit.error) return { status: 400, json: { error: fit.error } };
    db = { ...db, ...fit.patch };
    return ok(fit.json ? (fit.patch ? { ...(fit.json as object), state: db } : fit.json) : db);
  }
  if (path === '/habits/order' && method === 'PATCH') {
    const ids: string[] = body.ids || [];
    db = { ...db, habits: pinnedFirst([...db.habits].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))) };
    return ok();
  }
  if (parts[0] === 'habits' && parts[2] === 'toggle') {
    const day = String(body.day);
    const has = db.checkins.some((c) => c.habitId === parts[1] && c.day === day);
    db = {
      ...db,
      checkins: has ? db.checkins.filter((c) => !(c.habitId === parts[1] && c.day === day)) : [...db.checkins, { habitId: parts[1], day }],
    };
    return ok();
  }
  // To-do lists.
  if (path === '/todo-lists/order' || path === '/todos/order') {
    const ids: string[] = body.ids || [];
    if (parts[0] === 'todos') db = { ...db, todos: db.todos.map((x) => (ids.includes(x.id) ? { ...x, sort: ids.indexOf(x.id) } : x)) };
    else db = { ...db, todoLists: [...db.todoLists].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)) };
    return ok();
  }
  if (parts[0] === 'todos' && parts[2] === 'done') {
    const done = body.done !== false;
    db = { ...db, todos: db.todos.map((x) => (x.id === parts[1] ? { ...x, doneTs: done ? x.doneTs ?? Date.now() : null } : x)) };
    return ok();
  }
  if (parts[0] === 'todo-lists' && parts[2] === 'done' && method === 'DELETE') {
    db = { ...db, todos: db.todos.filter((x) => !(x.listId === parts[1] && x.doneTs != null)) };
    return ok();
  }
  if (parts[0] === 'todo-lists' && method === 'DELETE' && parts[1]) {
    db = { ...db, todos: db.todos.filter((x) => x.listId !== parts[1]) };
  }
  if (path === '/todos' && method === 'POST') {
    const sort = Math.max(-1, ...db.todos.filter((x) => x.listId === body.listId).map((x) => x.sort)) + 1;
    db = { ...db, todos: [...db.todos, { id: newId(), listId: String(body.listId), title: String(body.title), note: body.note ?? null, due: body.due ?? null, doneTs: null, sort, ts: Date.now() }] };
    return ok();
  }
  if (parts[0] === 'todos' && method === 'PATCH' && parts[1] && body.listId) {
    const cur = db.todos.find((x) => x.id === parts[1]);
    if (cur && cur.listId !== body.listId) body = { ...body, sort: 1e6 };
  }

  if (parts[0] === 'counters' && parts[2] === 'log') {
    db = { ...db, countLogs: [...db.countLogs, { id: newId(), counterId: parts[1], amount: Number(body.amount) || 0, ts: body.ts ? Number(body.ts) : Date.now() }] };
    return ok();
  }

  // The bank-message side of Finances.
  if (path === '/fx') return ok({ base: 'EGP', rates: { USD: 48.5, EUR: 52.4, GBP: 61.6, SAR: 12.9, AED: 13.2 }, at: Date.now() });
  if (path === '/txns/reviewed') {
    const ids: string[] = body.ids || [];
    db = { ...db, txns: db.txns.map((t) => (ids.includes(t.id) ? { ...t, review: false } : t)) };
    return ok();
  }
  if (path === '/txns/recat') {
    const ids: string[] = body.ids || [];
    db = { ...db, txns: db.txns.map((t) => (ids.includes(t.id) ? { ...t, cat: String(body.cat), review: false, auto: false } : t)) };
    return ok();
  }
  // Bank payments, as simply as a demo needs: into the account they name, or the first.
  if (path === '/txns/sms' && method === 'POST') {
    for (const it of (body.items || []) as any[]) {
      if (it.dupOf || db.txns.some((x) => x.smsKey === it.key)) continue;
      const acc = db.accounts.find((a) => (a.smsLinks || []).some((l) => l.sender.toLowerCase() === String(it.link?.sender).toLowerCase())) ?? db.accounts[0];
      db = { ...db, txns: [{ id: newId(), name: it.name, cat: it.cat, amount: it.income || it.refund ? it.amount : -it.amount, income: !!it.income, accId: acc?.id ?? null, toAccId: null, adjust: false, note: it.note ?? null, photo: false, ts: it.ts, sms: true, smsKey: it.key, review: !!it.review } as any, ...db.txns] };
    }
    return ok();
  }
  if (parts[0] === 'txns' && parts[2] === 'same') {
    const row = db.txns.find((t) => t.id === parts[1]);
    const typed = row?.dupOf ? db.txns.find((t) => t.id === row.dupOf) : undefined;
    db = {
      ...db,
      txns: db.txns
        .filter((t) => !(body.same && typed && t.id === typed.id))
        .map((t) =>
          t.id === parts[1]
            ? {
                ...t,
                cat: body.same && typed && typed.cat !== 'Other' ? typed.cat : t.cat,
                note: t.note ?? (body.same ? typed?.note ?? null : null),
                dupOf: null,
                review: false,
                auto: false,
              }
            : t
        ),
    };
    return ok();
  }
  if (parts[0] === 'txns' && parts[2] === 'pair') {
    const pair = db.txns.filter((t) => t.id === parts[1] || t.id === String(body.with));
    const out = pair.find((t) => t.amount < 0);
    const into = pair.find((t) => t.amount > 0);
    if (out && into) {
      db = {
        ...db,
        txns: db.txns
          .filter((t) => t.id !== into.id)
          .map((t) =>
            t.id === out.id
              ? { ...t, name: 'Transfer', cat: 'Transfer', amount: -Math.abs(into.amount), toAccId: into.accId, review: false, auto: false, pairKey: null }
              : t
          ),
      };
    }
    return ok();
  }
  if (parts[0] === 'accounts' && parts[2] === 'merge') {
    const from = parts[1];
    const into = String(body.into);
    const src = db.accounts.find((a) => a.id === from);
    db = {
      ...db,
      txns: db.txns
        .filter((t) => !((t.accId === from && t.toAccId === into) || (t.accId === into && t.toAccId === from)))
        .map((t) => ({ ...t, accId: t.accId === from ? into : t.accId, toAccId: t.toAccId === from ? into : t.toAccId })),
      accounts: db.accounts
        .filter((a) => a.id !== from)
        .map((a) => (a.id === into ? { ...a, opening: a.opening + (src?.opening || 0), smsLinks: [...(a.smsLinks || []), ...(src?.smsLinks || [])] } : a)),
    };
    return ok();
  }
  if (parts[0] === 'accounts' && parts[2] === 'unlink') {
    db = {
      ...db,
      accounts: db.accounts.map((a) =>
        a.id === parts[1] ? { ...a, smsLinks: (a.smsLinks || []).filter((l) => !(l.sender === body.sender && (l.card || null) === (body.card || null))) } : a
      ),
    };
    return ok();
  }
  if (parts[0] === 'accounts' && method === 'PATCH' && body.balanceNow != null) {
    db = { ...db, accounts: db.accounts.map((a) => (a.id === parts[1] ? { ...a, smsBalance: Number(body.balanceNow), smsBalanceTs: Date.now() } : a)) };
  }

  const key = LISTS[parts[0]];
  if (key) {
    const list = (db[key] as unknown as { id: string }[]) || [];
    const shape = (b: any) => (key === 'txns' ? shapeTxn(b) : b);
    if (method === 'POST' && parts.length === 1) {
      const row = { locked: false, paused: false, archived: false, ...shape(body), id: newId(), ts: body.ts ? Number(body.ts) : Date.now() };
      db = { ...db, [key]: [...list, row] };
      return ok();
    }
    if (method === 'PATCH' && parts[1]) {
      db = { ...db, [key]: list.map((r) => (r.id === parts[1] ? { ...r, ...shape(body), id: r.id } : r)) };
      return ok();
    }
    if (method === 'DELETE' && parts[1]) {
      db = { ...db, [key]: list.filter((r) => r.id !== parts[1]) };
      if (key === 'habits') db = { ...db, checkins: db.checkins.filter((c) => c.habitId !== parts[1]) };
      if (key === 'counters') db = { ...db, countLogs: db.countLogs.filter((l) => l.counterId !== parts[1]) };
      return ok();
    }
  }
  // Anything else (feedback, imports, password changes) succeeds and changes
  // nothing, which is all a demo needs from it.
  return ok();
}

export function installDemo(): void {
  try {
    localStorage.setItem('orbit_token', 'demo');
    localStorage.setItem('orbit_reminder_onboarded', '1');
    localStorage.removeItem('orbit_state_cache');
    localStorage.removeItem('orbit_offline_queue');
    // The bank messages the demo's imported entries were "read" from. On a
    // phone these are the real texts, kept on the device.
    // The iPhone demo has none.
    const H = 3600_000;
    const now = Date.now();
    if (noSms) localStorage.removeItem('orbit_sms_texts');
    else localStorage.setItem(
      'orbit_sms_texts',
      JSON.stringify({
        sx1: { sender: 'CIB', ts: now - 5 * H, body: 'Your CIB debit card ending with 1234 was charged for EGP 300.00 at XYZ TRADING CO. Available balance EGP 47,085.50' },
        sx2: { sender: 'VF-Cash', ts: now - 26 * H, body: 'تم استلام مبلغ 500.00 جنيه من 01012345678. رصيدك الحالي 800.00 جنيه' },
        sx3: { sender: 'CIB', ts: now - 30 * H, body: 'Your CIB credit card ending 4444 was charged USD 9.99 at NETFLIX.COM. Available limit EGP 39,515.48' },
        sx4: { sender: 'CIB', ts: now - 50 * H, body: 'Refund of EGP 200.00 from AMAZON EG credited to your card 1234.' },
        sx5: {
          sender: 'CIB',
          ts: now - 72 * H,
          body: 'You have sent EGP 2,000.00 via InstaPay to 010****5678. Available balance EGP 44,120.00',
          more: [{ sender: 'VF-Cash', ts: now - 72 * H + 60_000, body: 'تم استلام مبلغ 2000.00 جنيه عن طريق انستاباي. رصيدك الحالي 2300.00 جنيه' }],
        },
        sx6: { sender: 'CIB', ts: now - 3 * H, body: 'Your CIB debit card ending with 1234 was charged for EGP 265.00 at EL NOUR PHARMACY NASR CITY. Available balance EGP 46,820.50' },
        sx7: { sender: 'CIB', ts: now - 26 * H - 20 * 60_000, body: 'You have sent EGP 500.00 via InstaPay to 010****9999. Available balance EGP 46,600.00' },
        sx8: { sender: 'CIB', ts: now - 7 * H, body: 'Your CIB debit card ending with 1234 was charged for EGP 450.00 at CARREFOUR MAADI. Available balance EGP 47,385.50' },
      })
    );
  } catch {
    /* storage blocked: the app still boots, it just asks to sign in */
  }

  const real = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const at = url.indexOf('/api/');
    if (at < 0) return real(input, init);
    const path = url.slice(at + 4).split('?')[0];
    const method = (init?.method || 'GET').toUpperCase();
    let body: any = {};
    try {
      body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
    } catch {
      body = {};
    }
    // A short, real-feeling delay, so loading states show the way they would.
    await new Promise((r) => setTimeout(r, 120));
    const res = handle(method, path, body);
    return new Response(JSON.stringify(res.json), { status: res.status, headers: { 'Content-Type': 'application/json' } });
  };

  // Say plainly that this is a demo, once, and get out of the way.
  const tag = document.createElement('div');
  tag.textContent = t('Demo account · changes reset when you reload');
  tag.setAttribute('role', 'status');
  Object.assign(tag.style, {
    position: 'fixed',
    left: '50%',
    top: 'calc(env(safe-area-inset-top, 0px) + 10px)',
    transform: 'translateX(-50%)',
    zIndex: '1000',
    padding: '8px 12px',
    borderRadius: 'var(--r-pill)',
    background: 'rgba(19,19,23,.88)',
    color: '#f0f0f3',
    font: '600 var(--t-cap)/1.2 system-ui, sans-serif',
    whiteSpace: 'nowrap',
    pointerEvents: 'none',
    transition: 'opacity .4s',
  } as CSSStyleDeclaration);
  document.body.appendChild(tag);
  setTimeout(() => (tag.style.opacity = '0'), 5000);
  setTimeout(() => tag.remove(), 5600);
}
