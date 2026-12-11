import { tk } from '../i18n';

// The app's themes ("skins"). Each one changes the whole look, not just a
// colour: the page behind everything, the typefaces, how round the corners
// are, and how a habit is ticked. The colours and fonts are in skins.css (the
// phone) and site/src/styles/skins.css (the website); this is the list, which
// ones are always light or always dark, and the fonts each one needs.
//
// The choice is saved on the account (profile.skin), so the phone and the
// website look the same. The server keeps its own copy of the ids.

export type SkinId = 'classic' | 'terminal' | 'kawaii' | 'notebook' | 'calm' | 'chalk';

export interface Skin {
  id: SkinId;
  name: string;
  blurb: string;
  /** Always light or always dark; null follows the Appearance setting. */
  mode: 'light' | 'dark' | null;
  /** How a habit's tick is drawn. */
  check: 'circle' | 'brackets' | 'heart' | 'hand';
  /** Finished habits are crossed out, as on paper. */
  strike?: boolean;
}

export const SKINS: readonly Skin[] = [
  { id: 'classic', name: tk('Classic'), blurb: tk('Orpit as it has always looked.'), mode: null, check: 'circle' },
  { id: 'terminal', name: tk('Terminal'), blurb: tk('For people who live in a code editor.'), mode: 'dark', check: 'brackets' },
  { id: 'kawaii', name: tk('Kawaii'), blurb: tk('Pastel, puffy and a little bit silly.'), mode: 'light', check: 'heart' },
  { id: 'notebook', name: tk('Notebook'), blurb: tk('A paper planner you fill in by hand.'), mode: 'light', check: 'hand', strike: true },
  { id: 'calm', name: tk('Calm'), blurb: tk('Slow, soft and low on pressure.'), mode: 'light', check: 'circle' },
  { id: 'chalk', name: tk('Chalkboard'), blurb: tk('Back to the classroom, in a good way.'), mode: 'dark', check: 'hand', strike: true },
];

/** The skin for a saved id; anything unknown (or an older server) is Classic. */
export const skinOf = (id?: string | null): Skin => SKINS.find((s) => s.id === id) || SKINS[0];

/** Where the phone keeps the last theme it showed (see App.tsx). */
export const SKIN_KEY = 'orbit_skin';

/** The last theme this device showed, for when the account doesn't say. */
export function lastSkin(): string | null {
  try {
    return localStorage.getItem(SKIN_KEY);
  } catch {
    return null;
  }
}

/** Light or dark for a skin, given the person's Appearance setting. */
export const modeFor = (skin: Skin, pref: 'light' | 'dark'): 'light' | 'dark' => skin.mode ?? pref;

// The fonts are bundled with the app, so they work offline, but each skin's
// are only fetched once someone uses it (or opens the theme picker).
const FONTS: Record<SkinId, () => Promise<unknown>> = {
  classic: () => Promise.resolve(),
  terminal: () =>
    Promise.all([
      import('@fontsource-variable/jetbrains-mono'),
      import('@fontsource/ibm-plex-sans-arabic/arabic-400.css'),
      import('@fontsource/ibm-plex-sans-arabic/arabic-600.css'),
      // The Latin of each Arabic display face: in Arabic a display line is
      // drawn in one face, a Latin name included (skins.css --font-display-ar).
      import('@fontsource/ibm-plex-sans-arabic/latin-400.css'),
      import('@fontsource/ibm-plex-sans-arabic/latin-600.css'),
    ]),
  kawaii: () => Promise.all([import('@fontsource-variable/quicksand'), import('@fontsource-variable/fredoka'), import('@fontsource-variable/baloo-bhaijaan-2')]),
  notebook: () =>
    Promise.all([
      import('@fontsource-variable/caveat'),
      import('@fontsource/kalam/latin-400.css'),
      import('@fontsource/kalam/latin-700.css'),
      import('@fontsource/aref-ruqaa/arabic-400.css'),
      import('@fontsource/aref-ruqaa/arabic-700.css'),
      import('@fontsource/aref-ruqaa/latin-400.css'),
      import('@fontsource/aref-ruqaa/latin-700.css'),
    ]),
  calm: () =>
    Promise.all([
      import('@fontsource-variable/fraunces'),
      import('@fontsource-variable/nunito'),
      import('@fontsource/amiri/arabic-400.css'),
      import('@fontsource/amiri/arabic-700.css'),
      import('@fontsource/amiri/latin-400.css'),
      import('@fontsource/amiri/latin-700.css'),
    ]),
  chalk: () =>
    Promise.all([
      import('@fontsource/cabin-sketch/latin-400.css'),
      import('@fontsource/cabin-sketch/latin-700.css'),
      import('@fontsource/patrick-hand/latin-400.css'),
      import('@fontsource-variable/marhey'),
    ]),
};
const fetched = new Set<SkinId>();

/** Start loading a skin's fonts. Until they arrive, the fallbacks in the font stacks show. */
export function loadSkinFonts(id: SkinId): void {
  if (fetched.has(id)) return;
  fetched.add(id);
  FONTS[id]().catch(() => fetched.delete(id));
}
