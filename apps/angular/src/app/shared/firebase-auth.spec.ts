import type {Auth, GoogleAuthProvider} from 'firebase/auth';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {isInstalledStandalone, signInGoogle} from './firebase-auth';

const popup = vi.hoisted(() => vi.fn());
const redirect = vi.hoisted(() => vi.fn());

vi.mock('firebase/auth', () => ({
    GoogleAuthProvider: class {},
    getAuth: vi.fn(),
    getRedirectResult: vi.fn(),
    onAuthStateChanged: vi.fn(),
    signInWithPopup: popup,
    signInWithRedirect: redirect,
    signOut: vi.fn(),
}));

const auth = {} as Auth;
const provider = {} as GoogleAuthProvider;

const stubMatchMedia = (matchingQuery: string | null) => {
    globalThis.matchMedia = ((query: string) => ({matches: query === matchingQuery})) as unknown as typeof matchMedia;
};

describe('signInGoogle', () => {
    let standalone: boolean | undefined;
    let hadMatchMedia: boolean;
    let matchMedia: typeof globalThis.matchMedia;

    beforeEach(() => {
        popup.mockReset();
        redirect.mockReset();
        standalone = (navigator as {standalone?: boolean}).standalone;
        hadMatchMedia = 'matchMedia' in globalThis;
        matchMedia = globalThis.matchMedia;
        (navigator as {standalone?: boolean}).standalone = undefined;
        Reflect.deleteProperty(globalThis, 'matchMedia');
    });

    afterEach(() => {
        (navigator as {standalone?: boolean}).standalone = standalone;
        if (hadMatchMedia) {
            globalThis.matchMedia = matchMedia;
        } else {
            Reflect.deleteProperty(globalThis, 'matchMedia');
        }
    });

    it('uses a popup in a normal browser tab', async () => {
        popup.mockResolvedValue(undefined);
        await signInGoogle(auth, provider);
        expect(popup).toHaveBeenCalledWith(auth, provider);
        expect(redirect).not.toHaveBeenCalled();
    });

    it('falls back to redirect when the popup is blocked', async () => {
        popup.mockRejectedValue({code: 'auth/popup-blocked'});
        redirect.mockResolvedValue(undefined);
        await signInGoogle(auth, provider);
        expect(redirect).toHaveBeenCalledWith(auth, provider);
    });

    it('rethrows other popup errors', async () => {
        popup.mockRejectedValue({code: 'auth/unauthorized-domain'});
        await expect(signInGoogle(auth, provider)).rejects.toMatchObject({code: 'auth/unauthorized-domain'});
        expect(redirect).not.toHaveBeenCalled();
    });

    it('tries the popup first in an installed PWA', async () => {
        (navigator as {standalone?: boolean}).standalone = true;
        expect(isInstalledStandalone()).toBe(true);
        popup.mockResolvedValue(undefined);
        await signInGoogle(auth, provider);
        expect(popup).toHaveBeenCalledWith(auth, provider);
        expect(redirect).not.toHaveBeenCalled();
    });

    it('falls back to redirect in an installed PWA when the popup is unsupported', async () => {
        (navigator as {standalone?: boolean}).standalone = true;
        popup.mockRejectedValue({code: 'auth/operation-not-supported-in-this-environment'});
        redirect.mockResolvedValue(undefined);
        await signInGoogle(auth, provider);
        expect(redirect).toHaveBeenCalledWith(auth, provider);
    });

    it('detects standalone and fullscreen display modes', () => {
        stubMatchMedia('(display-mode: standalone)');
        expect(isInstalledStandalone()).toBe(true);
        stubMatchMedia('(display-mode: fullscreen)');
        expect(isInstalledStandalone()).toBe(true);
        stubMatchMedia(null);
        expect(isInstalledStandalone()).toBe(false);
    });
});
