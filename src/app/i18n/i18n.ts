import {signal} from '@angular/core';
import {cs, type MessageKey, type Messages} from './cs';
import {en} from './en';

/** Languages the UI is available in, each named in itself so that it can be found whatever the active one is. */
export const Languages = [
    {code: 'cs', label: 'Čeština', locale: 'cs-CZ'},
    {code: 'en', label: 'English', locale: 'en-GB'},
] as const;

export type Language = (typeof Languages)[number]['code'];

const Dictionaries: Record<Language, Messages> = {cs, en};
const StorageKey = 'song-presenter.language';
/** Used when the browser prefers none of the supported languages. */
const FallbackLanguage: Language = 'en';

/** The browser globals this module needs, typed structurally: it is also loaded where the DOM library is not (rules tests). */
const browser = globalThis as unknown as {
    localStorage?: {getItem(key: string): string | null; setItem(key: string, value: string): void};
    navigator?: {languages?: ReadonlyArray<string>; language: string};
    document?: {documentElement: {lang: string}};
};

export function isLanguage(value: unknown): value is Language {
    return Languages.some((option) => option.code === value);
}

/** The stored choice, else the first preferred browser language that is supported (Slovak counts as Czech). */
export function detectLanguage(): Language {
    try {
        const stored = browser.localStorage?.getItem(StorageKey);
        if (isLanguage(stored)) {
            return stored;
        }
    } catch {
        // Storage can be unavailable (private mode): decide from the browser languages instead.
    }
    const navigator = browser.navigator;
    const preferred = navigator ? [...(navigator.languages ?? []), navigator.language] : [];
    for (const tag of preferred) {
        switch (tag.toLowerCase().split('-')[0]) {
            case 'cs':
            case 'sk':
                return 'cs';
            case 'en':
                return 'en';
            default:
                break;
        }
    }
    return FallbackLanguage;
}

/** The active language. `t` reads it, so templates, computeds and effects that show text update when it changes. */
export const language = signal<Language>(detectLanguage());

export function setLanguage(code: Language): void {
    language.set(code);
    try {
        browser.localStorage?.setItem(StorageKey, code);
    } catch {
        // Storage can be unavailable (private mode); the choice then lasts for the session only.
    }
    if (browser.document) {
        browser.document.documentElement.lang = code;
    }
}

/** BCP 47 tag of the active language, for formatting dates and the like. */
export function locale(): string {
    return Languages.find((option) => option.code === language())?.locale ?? FallbackLanguage;
}

/** Text of `key` in the active language; `{name}` placeholders take their values from `params`. */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
    const text = Dictionaries[language()][key];
    if (!params) {
        return text;
    }
    return text.replace(/\{(\w+)\}/g, (placeholder, name: string) => (name in params ? String(params[name]) : placeholder));
}
