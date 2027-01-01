import {TestBed} from '@angular/core/testing';
import {describe, expect, it, vi} from 'vitest';
import {Sharing} from '../sharing';
import {OpenPlaylistDialog} from './open-playlist-dialog';

async function mount() {
    const beginPlaylistLink = vi.fn();
    TestBed.configureTestingModule({providers: [{provide: Sharing, useValue: {beginPlaylistLink}}]});
    const fixture = TestBed.createComponent(OpenPlaylistDialog);
    let closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const type = async (value: string) => {
        const field = el.querySelector('input') as HTMLInputElement;
        field.value = value;
        field.dispatchEvent(new Event('input'));
        await fixture.whenStable();
    };
    const submit = async () => {
        (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit', {cancelable: true}));
        await fixture.whenStable();
    };
    return {el, type, submit, beginPlaylistLink, closedCount: () => closed};
}

describe('OpenPlaylistDialog', () => {
    it('opens the playlist from a pasted full link and closes', async () => {
        const {type, submit, beginPlaylistLink, closedCount} = await mount();
        await type('  https://song-presenter.web.app/#/playlist/Lib7_x/pl-42  ');
        await submit();
        expect(beginPlaylistLink).toHaveBeenCalledWith({libraryId: 'Lib7_x', playlistId: 'pl-42'});
        expect(closedCount()).toBe(1);
    });

    it('accepts just the hash part of a link', async () => {
        const {type, submit, beginPlaylistLink} = await mount();
        await type('#/playlist/K93/Q18');
        await submit();
        expect(beginPlaylistLink).toHaveBeenCalledWith({libraryId: 'K93', playlistId: 'Q18'});
    });

    it('shows an error and stays open for an invalid link', async () => {
        const {el, type, submit, beginPlaylistLink, closedCount} = await mount();
        await type('https://example.com/nothing');
        await submit();
        expect(beginPlaylistLink).not.toHaveBeenCalled();
        expect(closedCount()).toBe(0);
        expect(el.querySelector('[role="alert"]')).not.toBeNull();
    });

    it('disables opening while the field is empty', async () => {
        const {el, type} = await mount();
        const button = el.querySelector('button[type="submit"]') as HTMLButtonElement;
        expect(button.disabled).toBe(true);
        await type('x');
        expect(button.disabled).toBe(false);
    });
});
