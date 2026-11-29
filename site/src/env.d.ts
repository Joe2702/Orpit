/// <reference types="vite/client" />

/** Which build this is, for crash reports (set in vite.config.ts). */
declare const __BUILD_ID__: string;

// Font packages are CSS only; @core/lib/skins imports them on demand.
declare module '@fontsource/*';
declare module '@fontsource-variable/*';
