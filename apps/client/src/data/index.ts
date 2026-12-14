import { createLocalDataLayer } from './repositories';
import { LocalStorageStore } from './storage';

/**
 * The app's data layer. Demo build: a local document per browser (see save.ts). Swapping to a server
 * implementation later means providing another `DataLayer` here — the UI does not change.
 */
export const data = createLocalDataLayer(new LocalStorageStore());
export type { DataLayer } from './repositories';
