import type { CustomExercise, Workout, WorkoutSet } from '../types';
import { findExercise, normName, type Equipment, type ExKind, type Muscle } from './exercises';
import { distSaved, MILE, round, toKg } from './training';

// Reading the file Hevy or Strong exports, so years of training come along.
// Both are CSV with a line a set; they differ in their columns, their dates
// and in how they name an exercise. Everything is worked out on the phone and
// only the workouts themselves are sent.

/** CSV rows, with quoted fields, doubled quotes and line breaks inside quotes. */
export function parseCsv(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') (cell += '"'), i++;
        else quoted = false;
      } else cell += c;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) row.push(cell), (cell = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "2024-05-01 18:03:22", "1 May 2024, 18:03", "May 1, 2024, 6:03 PM": the time on the phone it was exported from. */
export function readDate(raw: string): number | null {
  const s = raw.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (m) {
    const at = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 12), +(m[5] || 0), +(m[6] || 0)).getTime();
    return Number.isFinite(at) ? at : null;
  }
  m = /^(?:(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?|([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})),?\s+(\d{4}),?\s*(?:at\s*)?(?:(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?)?/.exec(s);
  if (!m) return null;
  const mo = MONTHS.indexOf((m[2] || m[3]).toLowerCase());
  if (mo < 0) return null;
  let h = +(m[6] || 12);
  if (m[8]) h = (h % 12) + (/p/i.test(m[8]) ? 12 : 0);
  const at = new Date(+m[5], mo, +(m[1] || m[4]), h, +(m[7] || 0)).getTime();
  return Number.isFinite(at) ? at : null;
}

/** "1h 12m", "45m", "3600" or "01:12:00", in minutes. */
export function readDuration(raw: string): number {
  const s = raw.trim();
  if (!s) return 0;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(+s / 60);
  const clock = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (clock) return clock[3] ? +clock[1] * 60 + +clock[2] : +clock[1];
  const part = (u: string) => +(new RegExp(`(\\d+)\\s*${u}`, 'i').exec(s)?.[1] || 0);
  return Math.round(part('d') * 1440 + part('h') * 60 + part('m') + part('s') / 60);
}

const n = (v: string | undefined): number => {
  const s = (v || '').trim();
  if (!s) return 0;
  // A comma is the decimal point in half of Europe's exports.
  const x = Number(/^\d+,\d+$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, ''));
  return Number.isFinite(x) && x > 0 ? x : 0;
};

// Hevy and Strong put the equipment in brackets, and call a few things their own way.
const SAME: Record<string, string> = {
  'squat barbell': 'squat', 'full squat': 'squat', 'bench press barbell': 'bench', 'bench press cable': 'fly-cable', 'deadlift barbell': 'deadlift', 'strict military press barbell': 'ohp', 'overhead press barbell': 'ohp', 'standing military press barbell': 'ohp',
  'seated shoulder press machine': 'shoulder-press-machine', 'shoulder press dumbbell': 'shoulder-press-db', 'seated overhead press dumbbell': 'shoulder-press-db', 'overhead press dumbbell': 'shoulder-press-db', 'lat pulldown cable': 'pulldown', 'lat pulldown machine': 'pulldown', 'lat pulldown wide grip cable': 'pulldown',
  'lat pulldown close grip cable': 'pulldown-close', 'seated cable row v grip cable': 'row-cable', 'seated row cable': 'row-cable', 'seated cable row bar grip': 'row-cable', 'seated row machine': 'row-machine', 'bent over row barbell': 'row-bb', 'dumbbell row': 'row-db', 'bent over one arm row dumbbell': 'row-db', 'bent over row dumbbell': 'row-db', 'pendlay row barbell': 'row-pendlay', 't bar row': 'row-tbar',
  'bicep curl barbell': 'curl-bb', 'bicep curl dumbbell': 'curl-db', 'bicep curl cable': 'curl-cable', 'bicep curl machine': 'curl-machine', 'ez bar biceps curl': 'curl-ez', 'hammer curl dumbbell': 'curl-hammer', 'hammer curl cable': 'curl-hammer', 'preacher curl barbell': 'curl-preacher', 'preacher curl dumbbell': 'curl-preacher', 'preacher curl machine': 'curl-preacher', 'incline curl dumbbell': 'curl-incline', 'seated incline curl dumbbell': 'curl-incline', 'concentration curl dumbbell': 'curl-concentration',
  'triceps pushdown': 'pushdown', 'triceps pushdown cable straight bar': 'pushdown', 'triceps rope pushdown': 'pushdown-rope', 'overhead triceps extension cable': 'overhead-ext-cable', 'triceps extension dumbbell': 'overhead-ext-db', 'triceps extension cable': 'overhead-ext-cable', 'triceps extension machine': 'triceps-machine', 'skullcrusher barbell': 'skullcrusher', 'skullcrusher dumbbell': 'skullcrusher', 'triceps dip': 'dip', 'chest dip': 'dip', 'triceps dip assisted': 'dip-assisted', 'chest dip assisted': 'dip-assisted',
  'chest fly dumbbell': 'fly-db', 'chest fly machine': 'pec-deck', 'butterfly pec deck': 'pec-deck', 'cable fly crossovers': 'fly-cable', 'cable crossover': 'fly-cable', 'iso lateral chest press machine': 'chest-press', 'chest press machine': 'chest-press', 'incline chest press machine': 'chest-press-incline',
  'lateral raise dumbbell': 'lateral-raise', 'lateral raise cable': 'lateral-raise-cable', 'lateral raise machine': 'lateral-raise-machine', 'rear delt reverse fly dumbbell': 'rear-delt-fly', 'reverse fly dumbbell': 'rear-delt-fly', 'rear delt reverse fly machine': 'rear-delt-machine', 'reverse fly machine': 'rear-delt-machine', 'face pull cable': 'face-pull', 'shrug dumbbell': 'shrug-db', 'shrug barbell': 'shrug-bb',
  'leg extension machine': 'leg-extension', 'lying leg curl machine': 'leg-curl-lying', 'seated leg curl machine': 'leg-curl-seated', 'leg press machine': 'leg-press', 'leg press horizontal machine': 'leg-press', 'romanian deadlift barbell': 'rdl', 'romanian deadlift dumbbell': 'rdl-db', 'hip thrust barbell': 'hip-thrust', 'hip thrust machine': 'hip-thrust-machine', 'hip abduction machine': 'hip-abduction', 'hip adduction machine': 'hip-adduction', 'bulgarian split squat': 'split-squat', 'lunge dumbbell': 'lunge', 'lunge barbell': 'lunge-bb', 'walking lunge dumbbell': 'lunge-walking', 'goblet squat': 'squat-goblet', 'goblet squat kettlebell': 'squat-goblet', 'front squat barbell': 'squat-front', 'hack squat machine': 'squat-hack', 'hack squat': 'squat-hack',
  'standing calf raise machine': 'calf-standing', 'standing calf raise': 'calf-standing', 'seated calf raise': 'calf-seated', 'seated calf raise plate loaded': 'calf-seated', 'calf press machine': 'calf-press', 'calf extension machine': 'calf-press', 'pull up': 'pullup', 'pull up assisted': 'pullup-assisted', 'pull up weighted': 'pullup', 'chin up': 'chinup', 'chin up weighted': 'chinup', 'push up': 'pushup', 'back extension hyperextension': 'back-extension', 'hanging leg raise': 'leg-raise-hanging', 'crunch machine': 'crunch-machine', 'cable crunch': 'crunch-cable', 'russian twist weighted': 'russian-twist', 'running': 'run', 'running treadmill': 'treadmill', 'treadmill': 'treadmill', 'walking': 'walk', 'cycling': 'cycle', 'cycling indoor': 'bike', 'stationary bike': 'bike', 'rowing machine': 'row-erg', 'stair machine floors': 'stairs', 'elliptical trainer': 'elliptical',
};

const EQUIP: [RegExp, Equipment][] = [[/barbell|bar\b|smith/i, 'barbell'], [/dumbbell/i, 'dumbbell'], [/cable|rope/i, 'cable'], [/machine|plate|sled/i, 'machine'], [/kettlebell/i, 'kettlebell'], [/band/i, 'band'], [/bodyweight|weighted|assisted/i, 'bodyweight']];
// Whole words, first match wins: "chin" is also in "machine", and a leg curl isn't a biceps one.
const MUSCLE: [RegExp, Muscle][] = [
  [/\b(leg|knee) raise/i, 'abs'], [/\b(calf|calves)\b/i, 'calves'], [/\bleg curl|hamstring|\bnordic|\bromanian|\bdeadlift/i, 'hamstrings'], [/\bwrist|\bforearm|\bgrip/i, 'forearms'], [/\bcurl/i, 'biceps'], [/\btricep|\bpush ?down|\bskull/i, 'triceps'], [/\badduct/i, 'adductors'], [/\bglute|\bhip\b|\babduct/i, 'glutes'], [/\bsquat|\blunge|\bleg\b|\bquad/i, 'quads'],
  [/\brear delt|\breverse fly/i, 'shoulders'], [/\bchest|\bbench|\bfly|\bflye|\bpec\b|\bpush.?up/i, 'chest'], [/\bshoulder|\bdelt|\braise|\boverhead|\bmilitary/i, 'shoulders'], [/\bpull.?down|\bpull.?up|\bchin\b|\bchin.?up|\blats?\b/i, 'lats'], [/\brows?\b|\bback\b/i, 'upperback'], [/\bshrug|\btraps?\b/i, 'traps'], [/\bcrunch|\bplank|\babs?\b|\bcore\b|\bsit.?up|\btwist/i, 'abs'], [/\brun|\bwalk|\bbike|\bcycl|\bswim|\bcardio|\belliptic/i, 'cardio'],
];

/** Match a name from another app to the library: whole, then without what's in the brackets when that's only equipment. */
export function matchName(name: string, custom?: CustomExercise[]): { id: string } | null {
  const e = findExercise({ ex: name }, custom);
  if (e) return { id: e.id };
  const id = SAME[normName(name)];
  return id ? { id } : null;
}

function newExercise(name: string, sets: WorkoutSet[]): CustomExercise {
  let h = 7;
  for (const c of normName(name)) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  const kind: ExKind = sets.some((s) => s.m) ? 'cardio' : sets.some((s) => s.reps) ? (sets.some((s) => s.weight) ? 'weight' : 'body') : 'time';
  return {
    // The same name always gives the same id, so importing twice makes one exercise.
    id: `i_${h.toString(36)}_${normName(name).replace(/[^a-z0-9]+/g, '-').slice(0, 20) || 'x'}`,
    name: name.trim().slice(0, 60), muscle: kind === 'cardio' ? 'cardio' : MUSCLE.find(([re]) => re.test(name))?.[1] ?? 'abs', also: [], equip: EQUIP.find(([re]) => re.test(name))?.[1] ?? (kind === 'body' || kind === 'cardio' ? 'bodyweight' : 'other'), kind, note: null,
  };
}

export type ImportRow = Pick<Workout, 'name' | 'dur' | 'ts' | 'note' | 'dist'> & { sets: WorkoutSet[] | null; catId: null };
export interface Imported {
  from: 'Hevy' | 'Strong';
  workouts: ImportRow[];
  /** Exercises that weren't in the library, to be added as the person's own. */
  exercises: CustomExercise[];
}

/**
 * Read an export. `fallback` is the units for a Strong file, which in older
 * versions doesn't say which its weights are in. Null when it's some other file.
 */
export function readExport(text: string, fallback: { unit: 'kg' | 'lb'; dist: 'km' | 'mi' }, custom?: CustomExercise[]): Imported | null {
  const clean = text.replace(/^\ufeff/, '');
  const first = clean.slice(0, clean.search(/[\r\n]/) < 0 ? undefined : clean.search(/[\r\n]/));
  const sep = first.split(';').length > first.split(',').length ? ';' : ',';
  const rows = parseCsv(clean, sep);
  if (rows.length < 2) return null;
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const at = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const hevy = at('exercise_title') >= 0 && at('start_time') >= 0;
  const strong = at('exercise name') >= 0 && at('date') >= 0;
  if (!hevy && !strong) return null;

  const col = hevy
    ? { date: at('start_time'), end: at('end_time'), title: at('title'), ex: at('exercise_title'), reps: at('reps'), kg: at('weight_kg'), lb: at('weight_lbs', 'weight_lb'), w: -1, km: at('distance_km'), mi: at('distance_miles', 'distance_mi'), d: -1, m: -1, secs: at('duration_seconds'), kind: at('set_type'), ss: at('superset_id'), exNote: at('exercise_notes'), note: at('description'), rpe: at('rpe'), dur: -1, wu: -1, du: -1 }
    : { date: at('date'), end: -1, title: at('workout name'), ex: at('exercise name'), reps: at('reps'), kg: at('weight (kg)'), lb: at('weight (lbs)', 'weight (lb)'), w: at('weight'), km: at('distance (km)'), mi: at('distance (miles)', 'distance (mi)'), d: at('distance'), m: at('distance (meters)', 'distance (m)'), secs: at('seconds'), kind: at('set order'), ss: -1, exNote: at('notes'), note: at('workout notes'), rpe: at('rpe'), dur: at('duration', 'workout duration', 'duration (sec)'), wu: at('weight unit'), du: at('distance unit') };
  const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');

  const found = new Map<string, ImportRow & { blocks: { ex: string; ss: string; sets: WorkoutSet[] }[] }>();
  for (const r of rows.slice(1)) {
    const ts = readDate(get(r, col.date));
    const ex = get(r, col.ex).slice(0, 60);
    if (ts == null || !ex) continue;
    const title = get(r, col.title);
    const key = `${ts}|${title}`;
    let w = found.get(key);
    if (!w) {
      const end = col.end >= 0 ? readDate(get(r, col.end)) : null;
      const dur = end != null && end > ts ? Math.round((end - ts) / 60_000) : readDuration(get(r, col.dur));
      w = { name: title.slice(0, 80) || 'Workout', dur: Math.min(1440, Math.max(0, dur)), ts, note: get(r, col.note).slice(0, 500) || null, dist: null, sets: null, catId: null, blocks: [] };
      found.set(key, w);
    }
    const order = get(r, col.kind).toLowerCase();
    // Strong writes its rest timer and notes as lines of their own.
    if (/rest|note/.test(order)) continue;
    const unit = col.kg >= 0 && get(r, col.kg) ? 'kg' : col.lb >= 0 && get(r, col.lb) ? 'lb' : /lb/i.test(get(r, col.wu)) ? 'lb' : /kg/i.test(get(r, col.wu)) ? 'kg' : fallback.unit;
    const heavy = n(get(r, col.kg)) || n(get(r, col.lb)) || n(get(r, col.w));
    const far = n(get(r, col.m)) || (n(get(r, col.km)) ? n(get(r, col.km)) * 1000 : n(get(r, col.mi)) ? n(get(r, col.mi)) * MILE : n(get(r, col.d)) * (/mi/i.test(get(r, col.du)) || (!get(r, col.du) && fallback.dist === 'mi') ? MILE : 1000));
    const secs = Math.round(n(get(r, col.secs)));
    const reps = Math.min(1000, Math.round(n(get(r, col.reps))));
    if (!reps && !secs && !far) continue;
    const k = /^w|warm/.test(order) ? 'w' : /^d|drop/.test(order) ? 'd' : /^f|fail/.test(order) ? 'f' : undefined;
    const rpe = n(get(r, col.rpe));
    const ss = get(r, col.ss);
    const last = w.blocks[w.blocks.length - 1];
    const block = last && last.ex === ex && last.ss === ss ? last : (w.blocks.push({ ex, ss, sets: [] }), w.blocks[w.blocks.length - 1]);
    const note = get(r, col.exNote).slice(0, 300);
    block.sets.push({ ex, reps, weight: heavy ? round(toKg(heavy, unit), 4) : null, ...(k ? { k } : {}), ...(secs ? { s: secs } : {}), ...(far ? { m: Math.round(far) } : {}), ...(rpe >= 1 && rpe <= 10 ? { rpe } : {}), ...(note && !block.sets.length ? { note } : {}) });
  }

  // Name every exercise by the library's id, or make it one of the person's own.
  const all = new Map<string, WorkoutSet[]>();
  for (const w of found.values()) for (const b of w.blocks) all.set(b.ex, [...(all.get(b.ex) || []), ...b.sets]);
  const exercises: CustomExercise[] = [];
  const ids = new Map<string, string>();
  for (const [name, sets] of all) {
    const hit = matchName(name, custom);
    if (hit) ids.set(name, hit.id);
    else {
      const e = newExercise(name, sets);
      ids.set(name, e.id);
      if (!exercises.some((x) => x.id === e.id)) exercises.push(e);
    }
  }
  const workouts = [...found.values()]
    .filter((w) => w.blocks.length || w.dur)
    .map(({ blocks, ...w }) => {
      const groups = new Map<string, number>();
      const sets = blocks.flatMap((b, i) => {
        if (b.ss && !groups.has(b.ss)) groups.set(b.ss, groups.size + 1);
        return b.sets.map((s) => ({ ...s, id: ids.get(b.ex)!, b: i, ...(b.ss ? { ss: groups.get(b.ss)! } : {}) }));
      });
      const far = sets.reduce((a, s) => a + (s.m || 0), 0);
      return { ...w, sets: sets.length ? sets.slice(0, 300) : null, dist: distSaved(far || null) };
    })
    .sort((a, b) => a.ts - b.ts);
  return workouts.length ? { from: hevy ? 'Hevy' : 'Strong', workouts, exercises } : null;
}
