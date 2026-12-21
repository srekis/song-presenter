import {TestBed} from '@angular/core/testing';
import {parseSpt, transposeSong} from '@song-presenter/core';
import {SongLines} from './song-lines';

/** Synthetic song with the same structure as the owner's real songs. */
const ownerFormat =
    '{title: TRA LA LA}\n' +
    '{subtitle: TEST BAND}\n' +
    '\n' +
    '{c:V1}\n' +
    '[EM]LA LA, [C]TRA LI LO[G]LÁ[D/F#], \n' +
    'BLA BLA BLA TRA LA LA\n' +
    'MUM MUM MUM LA LI LO\n' +
    'TRA LA LA LA LI LO\n' +
    '\n' +
    '{c:V2}\n' +
    'LI LO LA LA LA LI LO\n' +
    'TRA TRA TRA LA LA LA\n' +
    'MUM LI LO LA LA LI LO\n' +
    'BLA BLA BLA LA LA LA\n' +
    '\n' +
    '{c:chorus}\n' +
    'TRA LA[G]LA, LI [D/F#]LO LA LI [Em]LO\n' +
    'LA LI [C]LO LA LI LO[G]\n' +
    'MUM MUM [D/F#]LA LA LA [Em]LI LO[C]\n' +
    'TRA LA LA LA LI LO LA\n' +
    'BLA BLA BLA LA LA LA\n' +
    'TRA LA LA LI LO LA LI LO\n' +
    '\n' +
    '{c:bridge}\n' +
    '|: LA LA [G]TRA TRA, [D/F#]LI LO LA LI LO [Em]MUM MUM[C]\n' +
    'LI LO LA LI LO LA [G]MUM, [D/F#]BLA BLA[Em]BLA\n' +
    'TRA LA LI LO LA [D]LA LA LA LA[G] :|\n' +
    '\n' +
    '{c:chorus - solo / acapela }\n' +
    'TRA LA LA...\n' +
    '\n' +
    '{c:chorus - všichni}\n' +
    'TRA LA LA...\n';

async function render(source: string, transpose = 0): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(SongLines);
    fixture.componentRef.setInput('song', transposeSong(parseSpt(source, 'Test'), transpose));
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
}

describe('SongLines', () => {
    it('stacks each chord above the text that follows it', async () => {
        const el = await render('toto j[D]e text [C]kde jsou [Em]akordy');
        const segments = [...el.querySelectorAll('.segment')].map((s) => [
            s.querySelector('.chord')?.textContent,
            s.querySelector('.text')?.textContent,
        ]);
        expect(segments).toEqual([
            ['', 'toto j'],
            ['D', 'e text '],
            ['C', 'kde jsou '],
            ['Em', 'akordy'],
        ]);
    });

    it('renders one block per line, including an empty spacer for blank lines', async () => {
        const el = await render('[G]one\n\n[Am]three');
        const lines = el.querySelectorAll('.line');
        expect(lines).toHaveLength(3);
        expect(lines[1]?.querySelectorAll('.chord')[0]?.textContent).toBe('');
        expect(lines[2]?.querySelector('.chord')?.textContent).toBe('Am');
    });

    it('keeps a chord without text (instrumental) as its own segment', async () => {
        const el = await render('[F#m7]');
        expect(el.querySelector('.chord')?.textContent).toBe('F#m7');
        expect(el.querySelector('.text')?.textContent?.trim()).toBe('');
    });

    it('renders comment lines as section headings and hides other directives', async () => {
        const el = await render('{title: T}\n{c:V1}\n[G]a\n{x_custom: 5}\n{comment: chorus - solo / acapela}\nb');
        expect([...el.querySelectorAll('h3.section')].map((h) => h.textContent)).toEqual(['V1', 'chorus - solo / acapela']);
        expect(el.querySelectorAll('.line')).toHaveLength(2);
        expect(el.textContent).not.toContain('x_custom');
    });

    it('renders the owner example with its 6 section headings and transposes [EM]', async () => {
        const el = await render(ownerFormat);
        expect([...el.querySelectorAll('h3.section')].map((h) => h.textContent)).toEqual([
            'V1',
            'V2',
            'chorus',
            'bridge',
            'chorus - solo / acapela',
            'chorus - všichni',
        ]);
        expect(el.querySelector('.chord')?.textContent).toBe('EM');

        const up = await render(ownerFormat, 2);
        expect(up.querySelector('.chord')?.textContent).toBe('F#m');
    });

    it('groups each heading with its lyrics lines into one block', async () => {
        const el = await render('[C]intro\n{c:Sloka}\n[G]one\n[D]two\n{c:Refrén}\n[Am]three');
        const blocks = [...el.querySelectorAll('.block')].map((b) => [
            b.querySelector('.section')?.textContent ?? null,
            b.querySelectorAll('.line').length,
        ]);
        expect(blocks).toEqual([
            [null, 1],
            ['Sloka', 2],
            ['Refrén', 1],
        ]);
    });

    it('renders web addresses and {link:} directives as links opening in a new tab', async () => {
        const el = await render(
            '{c:V1}\n[C]ahoj\nhttps://www.youtube.com/watch?v=Xy7Qw2\n{link: https://youtu.be/Lm4Rt9}\nprosím http://a.example/p.',
        );
        const links = [...el.querySelectorAll('a')];
        expect(links.map((a) => a.getAttribute('href'))).toEqual([
            'https://www.youtube.com/watch?v=Xy7Qw2',
            'https://youtu.be/Lm4Rt9',
            'http://a.example/p',
        ]);
        expect(links.every((a) => a.target === '_blank' && a.rel.includes('noopener'))).toBe(true);
    });
});
