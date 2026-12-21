import {InjectionToken} from '@angular/core';
import skakalPes from '../../../../samples/skakal-pes.spt';
import type {SongEntry} from './models';
import {toEntry} from './song-utils';

/** The shared samples/*.spt files, inlined at build time (loader "text" in angular.json). */
const Samples: Record<string, string> = {
    'skakal-pes': skakalPes,
};

export const DemoSongs = new InjectionToken<Array<SongEntry>>('DemoSongs', {
    providedIn: 'root',
    factory: () => Object.entries(Samples).map(([slug, source]) => toEntry(`demo:${slug}`, source, true)),
});
