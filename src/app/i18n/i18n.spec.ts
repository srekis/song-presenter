import {TestBed} from '@angular/core/testing';
import {DemoSongs} from '../demo-songs';
import {LanguageSwitcher} from '../language-switcher/language-switcher';
import {LibraryBar} from '../library-bar/library-bar';
import {MemoryStorage} from '../memory-storage';
import {syncLabelOf} from '../shared/conflict';
import {SongStorage} from '../storage';
import {cs, type MessageKey} from './cs';
import {en} from './en';
import {detectLanguage, Languages, language, locale, setLanguage, t} from './i18n';

const StorageKey = 'song-presenter.language';
const keys = Object.keys(cs) as Array<MessageKey>;
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const originalLanguages = navigator.languages;

afterEach(() => {
    setLanguage('cs');
    Object.defineProperty(navigator, 'languages', {value: originalLanguages, configurable: true});
});

describe('dictionaries', () => {
    it('translate every Czech message with the same placeholders', () => {
        expect(Object.keys(en).sort()).toEqual([...keys].sort());
        for (const key of keys) {
            expect(placeholders(en[key]), key).toEqual(placeholders(cs[key]));
        }
    });

    it('keep the Czech texts of the messages', () => {
        setLanguage('cs');
        expect(t('localLibrary')).toBe('Místní knihovna');
        expect(t('newSongSource')).toBe('{title: Nová píseň}\n\n{c:Sloka}\n');
    });
});

describe('language', () => {
    it('switches texts at once and remembers the choice', () => {
        expect(language()).toBe('cs');
        setLanguage('en');
        expect(t('localLibrary')).toBe('Local library');
        expect(syncLabelOf('offline')).toBe('Waiting for connection');
        expect(localStorage.getItem(StorageKey)).toBe('en');
        expect(document.documentElement.lang).toBe('en');
        expect(locale()).toBe('en-GB');
    });

    it('fills the placeholders from the parameters', () => {
        expect(t('deletePlaylistConfirm', {name: 'Mše'})).toBe('Smazat playlist „Mše“?');
        expect(t('issueControlChars', {n: 2})).toBe('Odstraněny řídicí znaky (2)');
    });

    it('starts with the stored choice, else the first browser language that is supported', () => {
        /** Pretends the browser prefers exactly these languages. */
        const browser = (languages: Array<string>) => Object.defineProperty(navigator, 'languages', {value: languages, configurable: true});
        localStorage.clear();
        browser(['cs-CZ', 'en-US']);
        expect(detectLanguage()).toBe('cs');
        browser(['sk-SK']);
        expect(detectLanguage()).toBe('cs');
        browser(['de-DE', 'en-GB']);
        expect(detectLanguage()).toBe('en');
        browser(['de-DE']);
        expect(detectLanguage()).toBe('en');
        localStorage.setItem(StorageKey, 'en');
        browser(['cs-CZ']);
        expect(detectLanguage()).toBe('en');
        localStorage.setItem(StorageKey, 'xx');
        expect(detectLanguage()).toBe('cs');
    });
});

describe('LanguageSwitcher', () => {
    it('names every language in itself and switches on change', async () => {
        setLanguage('en');
        const fixture = TestBed.createComponent(LanguageSwitcher);
        await fixture.whenStable();
        const select = fixture.nativeElement.querySelector('select') as HTMLSelectElement;
        expect([...select.options].map((option) => option.textContent)).toEqual(Languages.map((l) => l.label));
        expect(select.getAttribute('aria-label')).toBe('Language');
        expect(select.value).toBe('en');

        select.value = 'cs';
        select.dispatchEvent(new Event('change'));
        await fixture.whenStable();
        expect(language()).toBe('cs');
        expect(select.getAttribute('aria-label')).toBe('Jazyk');
    });
});

describe('components', () => {
    it('show their texts in the language chosen after they were rendered', async () => {
        setLanguage('en');
        TestBed.configureTestingModule({
            providers: [
                {provide: SongStorage, useValue: new MemoryStorage()},
                {provide: DemoSongs, useValue: []},
            ],
        });
        const fixture = TestBed.createComponent(LibraryBar);
        await fixture.whenStable();
        const el = fixture.nativeElement as HTMLElement;
        expect(el.textContent).toContain('Sign in with Google');

        setLanguage('cs');
        await fixture.whenStable();
        expect(el.textContent).toContain('Přihlásit se přes Google');
        expect(el.textContent).not.toContain('Sign in');
    });
});
