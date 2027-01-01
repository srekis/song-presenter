import {InjectionToken} from '@angular/core';

export interface AuthUser {
    uid: string;
    displayName: string;
    photoURL: string | null;
}

/** Thin interface over Firebase Auth; tests use a fake. */
export abstract class AuthBackend {
    /** Resolves a pending redirect sign-in and reports auth state changes. */
    public abstract init(onUser: (user: AuthUser | null) => void, onError: (e: unknown) => void): Promise<void>;
    /** Google sign-in: redirect in installed PWAs, otherwise popup with redirect fallback. */
    public abstract signIn(): Promise<void>;
    public abstract signOut(): Promise<void>;
}

export const AuthBackendFactory = new InjectionToken<() => Promise<AuthBackend>>('AuthBackendFactory', {
    providedIn: 'root',
    factory: () => async () => (await import('./firebase-auth')).createFirebaseAuth(),
});
