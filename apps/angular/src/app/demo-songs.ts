import { InjectionToken } from '@angular/core';
import skakalPes from '../../../../samples/skakal-pes.spt';
import { SongEntry } from './models';
import { toEntry } from './song-utils';

/** The shared samples/*.spt files, inlined at build time (loader "text" in angular.json). */
const SAMPLES: Record<string, string> = {
  'skakal-pes': skakalPes,
};

export const DEMO_SONGS = new InjectionToken<SongEntry[]>('DEMO_SONGS', {
  providedIn: 'root',
  factory: () =>
    Object.entries(SAMPLES).map(([slug, source]) => toEntry(`demo:${slug}`, source, true)),
});
