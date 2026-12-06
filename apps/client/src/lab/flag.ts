/**
 * The Polish Lab exists only in development (`npm run dev`, then /?lab) or in builds made with
 * VITE_POLISH_LAB=1 (used by the automated tests). The production GitHub Pages build has it
 * compiled out entirely. It never talks to a server: it drives a local, fake room.
 */
export const LAB_ENABLED: boolean = import.meta.env.DEV || import.meta.env.VITE_POLISH_LAB === '1';

export const wantsLab = () => LAB_ENABLED && typeof location !== 'undefined' && new URLSearchParams(location.search).has('lab');
