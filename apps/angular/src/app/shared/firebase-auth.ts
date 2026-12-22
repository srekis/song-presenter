import {
    type Auth,
    GoogleAuthProvider,
    getAuth,
    getRedirectResult,
    onAuthStateChanged,
    signInWithPopup,
    signInWithRedirect,
    signOut,
    type User,
} from 'firebase/auth';
import {t} from '../i18n/i18n';
import {AuthBackend, type AuthUser} from './auth-backend';
import {firebaseApp} from './firebase-app';

const RedirectFallbackCodes = new Set([
    'auth/popup-blocked',
    'auth/operation-not-supported-in-this-environment',
    'auth/web-storage-unsupported',
]);

/** True for installed PWAs (including iOS home-screen apps), where popups are blocked or cannot return a result. */
export function isInstalledStandalone(): boolean {
    if (typeof navigator !== 'undefined' && (navigator as {standalone?: boolean}).standalone === true) {
        return true;
    }
    const matches = (query: string) => globalThis.matchMedia?.(query)?.matches === true;
    return matches('(display-mode: standalone)') || matches('(display-mode: fullscreen)');
}

/** Installed apps go straight to redirect; normal browser tabs try popup and fall back to redirect. */
export async function signInGoogle(auth: Auth, provider: GoogleAuthProvider): Promise<void> {
    if (isInstalledStandalone()) {
        await signInWithRedirect(auth, provider);
        return;
    }
    try {
        await signInWithPopup(auth, provider);
    } catch (e) {
        const code = (e as {code?: string}).code ?? '';
        if (!RedirectFallbackCodes.has(code)) {
            throw e;
        }
        await signInWithRedirect(auth, provider);
    }
}

function toUser(user: User): AuthUser {
    return {
        uid: user.uid,
        displayName: user.displayName || user.email || t('userFallback'),
        photoURL: user.photoURL,
    };
}

/** Real Firebase Auth backend. Compiled and linted but not unit tested. */
class FirebaseAuthBackend extends AuthBackend {
    private readonly auth: Auth = getAuth(firebaseApp());

    public override async init(onUser: (user: AuthUser | null) => void, onError: (e: unknown) => void): Promise<void> {
        onAuthStateChanged(this.auth, (user) => onUser(user ? toUser(user) : null), onError);
        try {
            await getRedirectResult(this.auth);
        } catch (e) {
            onError(e);
        }
    }

    public override async signIn(): Promise<void> {
        await signInGoogle(this.auth, new GoogleAuthProvider());
    }

    public override signOut(): Promise<void> {
        return signOut(this.auth);
    }
}

let backend: AuthBackend | undefined;

export function createFirebaseAuth(): AuthBackend {
    backend ??= new FirebaseAuthBackend();
    return backend;
}
