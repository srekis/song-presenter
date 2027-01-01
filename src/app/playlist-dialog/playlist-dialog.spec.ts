import {TestBed} from '@angular/core/testing';
import {DemoSongs} from '../demo-songs';
import {Library} from '../library';
import {MemoryStorage} from '../memory-storage';
import type {SongEntry} from '../models';
import {SongStorage} from '../storage';
import {PlaylistDialog} from './playlist-dialog';

const Demos: Array<SongEntry> = [
    {id: 'demo:a', title: 'Alfa píseň', source: '[C]a', demo: true},
    {id: 'demo:b', title: 'Beta chvála', source: '[G]b', demo: true},
    {id: 'demo:c', title: 'Gama hymna', source: '[D]c', demo: true},
];

async function mount(editId?: string, seed?: {name: string; songIds: Array<string>}) {
    TestBed.configureTestingModule({
        providers: [
            {provide: SongStorage, useValue: new MemoryStorage()},
            {provide: DemoSongs, useValue: Demos},
        ],
    });
    const library = TestBed.inject(Library);
    await library.load();
    const seededId = seed ? await library.createPlaylistWithSongs(seed.name, seed.songIds) : null;
    const fixture = TestBed.createComponent(PlaylistDialog);
    if (editId || seededId) {
        fixture.componentRef.setInput('playlistId', editId ?? seededId);
    }
    let closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const input = async (selector: string, value: string) => {
        const field = el.querySelector(selector) as HTMLInputElement;
        field.value = value;
        field.dispatchEvent(new Event('input'));
        await fixture.whenStable();
    };
    const checkbox = async (title: string) => {
        const label = [...el.querySelectorAll('.pick-list label')].find((l) => l.textContent?.includes(title));
        (label as HTMLElement).querySelector('input')?.click();
        await fixture.whenStable();
    };
    const submit = async () => {
        (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit', {cancelable: true}));
        await fixture.whenStable();
    };
    return {el, library, input, checkbox, submit, fixture, closedCount: () => closed};
}

describe('PlaylistDialog', () => {
    it('creates a playlist with the ticked songs, keeping selections across searches, and activates it', async () => {
        const {el, library, input, checkbox, submit, closedCount} = await mount();
        await input('input[aria-label="Název playlistu"]', 'Nedělní');
        await checkbox('Gama');
        await input('input[type="search"]', 'alf');
        expect(el.querySelectorAll('.pick-list li')).toHaveLength(1);
        await checkbox('Alfa');
        expect(el.querySelector('[role="status"]')?.textContent).toContain('Vybráno 2 z 3');
        await submit();
        const playlist = library.playlists().find((p) => p.name === 'Nedělní');
        expect(playlist?.songIds).toEqual(['demo:a', 'demo:c']);
        expect(library.activePlaylistId()).toBe(playlist?.id);
        expect(closedCount()).toBe(1);
    });

    it('edits an existing playlist: prefilled, saves rename, removals and appended additions', async () => {
        const {el, library, input, checkbox, submit, closedCount} = await mount(undefined, {name: 'Večer', songIds: ['demo:c', 'demo:a']});
        expect((el.querySelector('input[aria-label="Název playlistu"]') as HTMLInputElement).value).toBe('Večer');
        expect(el.querySelector('[role="status"]')?.textContent).toContain('Vybráno 2 z 3');
        expect(el.querySelector('button.primary')?.textContent?.trim()).toBe('Uložit');
        await input('input[aria-label="Název playlistu"]', 'Ráno');
        await checkbox('Alfa');
        await checkbox('Beta');
        await submit();
        const playlist = library.playlists()[0];
        expect(playlist).toMatchObject({name: 'Ráno', songIds: ['demo:c', 'demo:b']});
        expect(library.playlists()).toHaveLength(1);
        expect(closedCount()).toBe(1);
    });

    it('does not create a playlist without a name', async () => {
        const {el, library, checkbox, submit, closedCount} = await mount();
        await checkbox('Beta');
        expect((el.querySelector('button.primary') as HTMLButtonElement).disabled).toBe(true);
        await submit();
        expect(library.playlists()).toEqual([]);
        expect(closedCount()).toBe(0);
    });
});
