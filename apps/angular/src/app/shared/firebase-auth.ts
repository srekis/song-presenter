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
        const provider = new GoogleAuthProvider();
        try {
            await signInWithPopup(this.auth, provider);
        } catch (e) {
            const code = (e as {code?: string}).code ?? '';
            if (!RedirectFallbackCodes.has(code)) {
                throw e;
            }
            await signInWithRedirect(this.auth, provider);
        }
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
