import {signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {Library} from '../library';
import type {SongEntry} from '../models';
import type {SharedSession} from '../shared/shared-session';
import {SongEditor} from './song-editor';

const entry: SongEntry = {
    id: 'u1',
    title: 'Původní',
    source: '{title: Původní}\n{c:V1}\n[G]ahoj',
    demo: false,
};

async function mount() {
    const fixture = TestBed.createComponent(SongEditor);
    fixture.componentRef.setInput('song', entry);
    const saved: Array<string> = [];
    fixture.componentInstance.save.subscribe((s) => saved.push(s));
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const area = el.querySelector('textarea') as HTMLTextAreaElement;
    const type = async (value: string) => {
        area.value = value;
        area.dispatchEvent(new Event('input'));
        await fixture.whenStable();
    };
    return {el, type, saved};
}

describe('SongEditor', () => {
    it('has no separate title input and edits the whole source with a live preview', async () => {
        const {el, type} = await mount();
        expect(el.querySelector('input')).toBeNull();
        expect((el.querySelector('textarea') as HTMLTextAreaElement).value).toBe(entry.source);
        await type('{c:Refrén}\n[Am]nový text');
        expect(el.querySelector('h3.section')?.textContent).toBe('Refrén');
        expect(el.querySelector('.preview .chord')?.textContent).toBe('Am');
    });

    it('emits the edited source on save and flags unsaved changes', async () => {
        const {el, type, saved} = await mount();
        expect(el.querySelector('.hint')).toBeNull();
        await type('{title: Jiný název}\n[D]x');
        expect(el.querySelector('.hint')).not.toBeNull();
        (el.querySelector('button.primary') as HTMLButtonElement).click();
        expect(saved).toEqual(['{title: Jiný název}\n[D]x']);
    });

    it('saves the draft once per edit without looping on the session state', async () => {
        const editing = signal<string | null>(null);
        let calls = 0;
        const session = {
            beginEdit: () => editing.set(''),
            endEdit: () => undefined,
            remoteAhead: () => false,
            loaded: () => false,
            entries: () => [],
            playlists: () => [],
            libraryId: 'L',
            setDraft: (_id: string, text: string) => {
                calls++;
                const current = editing(); // tracked read, as in the real session
                editing.set(current === text ? `${current}!` : text);
            },
        } as unknown as SharedSession;
        TestBed.inject(Library).session.set(session);
        const {type} = await mount();
        await type('{title: X}\n[C]a');
        await type('{title: X}\n[C]ab');
        expect(calls).toBe(2);
    });
});
