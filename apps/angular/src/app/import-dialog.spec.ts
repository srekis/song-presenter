import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DEMO_SONGS } from './demo-songs';
import { ImportDialog } from './import-dialog';
import { Library } from './library';
import { MemoryStorage } from './memory-storage';
import { DraftStore } from './shared/drafts';
import { FakeSharedStore } from './shared/fake-store';
import { SharedSession } from './shared/shared-session';
import { SongStorage } from './storage';

const song = (title: string, body = '[C]řádek') =>
  new File([`{title: ${title}}\n${body}`], `${title}.pro`);

function setup(files: File[], opts: { shared?: boolean } = {}) {
  const storage = new MemoryStorage();
  TestBed.configureTestingModule({
    providers: [
      { provide: SongStorage, useValue: storage },
      { provide: DEMO_SONGS, useValue: [] },
    ],
  });
  const library = TestBed.inject(Library);
  const store = new FakeSharedStore();
  if (opts.shared) {
    store.docs.set('libraries/L/members/me', { role: 'editor', displayName: 'Já' });
    let n = 0;
    const session = new SharedSession({
      store,
      libraryId: 'L',
      initialName: 'Kapela',
      uid: 'me',
      displayName: 'Já',
      drafts: new DraftStore(localStorage),
      newId: () => `s${++n}`,
      location: () => ({ origin: 'https://x.test', base: '/' }),
    });
    session.start();
    library.useSession(session);
  }
  const fixture: ComponentFixture<ImportDialog> = TestBed.createComponent(ImportDialog);
  fixture.componentRef.setInput('files', files);
  const closed = vi.fn();
  fixture.componentInstance.closed.subscribe(closed);
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, library, store, storage, el, closed };
}

const text = (el: HTMLElement, sel: string) =>
  el.querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim();
const button = (el: HTMLElement, label: string) =>
  [...el.querySelectorAll('button')].find((b) =>
    b.textContent?.trim().startsWith(label),
  ) as HTMLButtonElement;
const rows = (el: HTMLElement) => [...el.querySelectorAll('li.row')];
const boxes = (el: HTMLElement) => [
  ...el.querySelectorAll<HTMLInputElement>('input[type=checkbox]'),
];

beforeEach(() => localStorage.clear());
afterEach(() => TestBed.resetTestingModule());

describe('ImportDialog', () => {
  it('shows the report, selects the suitable files by default and summarises counts', async () => {
    const { fixture, el } = setup([
      song('Alfa'),
      song('Beta', 'bez akordů'),
      new File(['x'], 'seznam.lst'),
      new File(['{title: Gama}\n[C]a'], 'Template gama.pro'),
    ]);
    await fixture.whenStable();
    expect(text(el, '.summary')).toBe(
      'Vybráno 2 z 4 souborů · 1 v pořádku · 2 s varováním · 1 chyb',
    );
    expect(boxes(el).map((b) => b.checked)).toEqual([true, true, false, false]);
    expect(boxes(el).map((b) => b.disabled)).toEqual([false, false, true, false]);
    expect(text(el, 'li.row.error')).toContain('Nepodporováno');
    expect(button(el, 'Importovat vybrané').textContent?.trim()).toBe('Importovat vybrané (2)');
  });

  it('filters rows by status', async () => {
    const { fixture, el } = setup([
      song('Alfa'),
      song('Beta', 'bez akordů'),
      new File(['x'], 'a.lst'),
    ]);
    await fixture.whenStable();
    button(el, 'Varování').click();
    await fixture.whenStable();
    expect(rows(el).map((r) => r.querySelector('.title')?.textContent)).toEqual(['Beta']);
    button(el, 'Chyby').click();
    await fixture.whenStable();
    expect(rows(el)).toHaveLength(1);
    button(el, 'Vše').click();
    await fixture.whenStable();
    expect(rows(el)).toHaveLength(3);
    expect(button(el, 'Vše').getAttribute('aria-pressed')).toBe('true');
  });

  it('toggles single rows, clears the selection and selects all suitable again', async () => {
    const { fixture, el } = setup([song('Alfa'), song('Beta'), new File(['x'], 'a.lst')]);
    await fixture.whenStable();
    boxes(el)[0]?.click();
    await fixture.whenStable();
    expect(text(el, '.summary')).toContain('Vybráno 1 z 3');
    button(el, 'Zrušit výběr').click();
    await fixture.whenStable();
    expect(text(el, '.summary')).toContain('Vybráno 0 z 3');
    expect(button(el, 'Importovat vybrané').disabled).toBe(true);
    button(el, 'Označit vše vhodné').click();
    await fixture.whenStable();
    expect(text(el, '.summary')).toContain('Vybráno 2 z 3');
  });

  it('imports only the selected songs into the local library and shows the result', async () => {
    const { fixture, el, library, closed } = setup([song('Alfa'), song('Cyril'), song('Beta')]);
    await fixture.whenStable();
    boxes(el)[1]?.click();
    await fixture.whenStable();
    button(el, 'Importovat vybrané').click();
    await fixture.whenStable();
    expect(text(el, '[role=status]')).toBe('Importováno 2, přeskočeno 0, chyby 0');
    expect(library.songs().map((s) => s.title)).toEqual(['Alfa', 'Beta']);
    button(el, 'Zavřít').click();
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('stores the normalised source with the file-name title', async () => {
    const { fixture, el, library } = setup([new File(['\uFEFF[C]dlouhá\r\nnoc'], 'Noc.spt')]);
    await fixture.whenStable();
    button(el, 'Importovat vybrané').click();
    await fixture.whenStable();
    expect(library.songs()[0]).toMatchObject({
      title: 'Noc',
      source: '{title: Noc}\n[C]dlouhá\nnoc',
    });
    expect(library.selected()?.title).toBe('Noc');
  });

  it('marks songs that already exist in the target library and leaves them unselected', async () => {
    const { fixture, library, el } = setup([song('Alfa'), song('Beta')]);
    await library.addSong('{title: alfa}\n[C]x');
    await fixture.whenStable();
    expect(boxes(el).map((b) => b.checked)).toEqual([false, true]);
    expect(text(el, 'li.row')).toContain('Píseň se stejným názvem už existuje');
  });

  it('reports failures of single songs and keeps the others', async () => {
    const { fixture, el, library, storage } = setup([song('Dobra'), song('Zla')]);
    const put = storage.put.bind(storage);
    vi.spyOn(storage, 'put').mockImplementation((s, v) =>
      (v as { title?: string }).title === 'Zla' ? Promise.reject(new Error('plno')) : put(s, v),
    );
    await fixture.whenStable();
    button(el, 'Importovat vybrané').click();
    await fixture.whenStable();
    expect(text(el, '[role=status]')).toBe('Importováno 1, přeskočeno 0, chyby 1');
    expect(text(el, '.failures')).toContain('Zla.pro');
    expect(library.songs().some((s) => s.title === 'Dobra')).toBe(true);
  });

  it('uploads to a shared library in chunks of 200 and reports a failing chunk', async () => {
    const files = Array.from({ length: 450 }, (_, i) => song(`Píseň č. ${i + 1000}`, `[C]t${i}`));
    const { fixture, el, store } = setup(files, { shared: true });
    await fixture.whenStable();
    const before = store.commits.length;
    const commit = store.commit.bind(store);
    let call = 0;
    vi.spyOn(store, 'commit').mockImplementation((ops) =>
      ++call === 2 ? Promise.reject(new Error('quota')) : commit(ops),
    );
    button(el, 'Importovat vybrané').click();
    await fixture.whenStable();
    expect(call).toBe(3);
    expect(store.commits.length - before).toBe(2);
    expect(text(el, '[role=status]')).toBe('Importováno 250, přeskočeno 0, chyby 200');
    expect(el.querySelectorAll('.failures li')).toHaveLength(200);
    expect(text(el, '.failures li')).toContain('Píseň č. 1200.pro');
    expect(text(el, '.failures li')).toContain('quota');
  });

  it('shows skipped songs that the shared library already holds', async () => {
    const { fixture, el, library } = setup([song('Alfa', '[C]x')], { shared: true });
    library.session()?.addSong('{title: Alfa}\n[C]x');
    await fixture.whenStable();
    // Same title is only a warning; the user may still import, and exact copies are skipped upstream.
    boxes(el)[0]?.click();
    await fixture.whenStable();
    expect(boxes(el)[0]?.checked).toBe(true);
    button(el, 'Importovat vybrané').click();
    await fixture.whenStable();
    expect(text(el, '[role=status]')).toBe('Importováno 0, přeskočeno 1, chyby 0');
  });

  it('closes on Cancel and Escape', async () => {
    const { fixture, el, closed } = setup([song('Alfa')]);
    await fixture.whenStable();
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Zrušit')?.click();
    el.querySelector('.modal')?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(closed).toHaveBeenCalledTimes(2);
  });
});
