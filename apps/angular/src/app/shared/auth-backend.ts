import { InjectionToken } from '@angular/core';

export interface AuthUser {
  uid: string;
  displayName: string;
  photoURL: string | null;
}

/** Thin interface over Firebase Auth; tests use a fake. */
export abstract class AuthBackend {
  /** Resolves a pending redirect sign-in and reports auth state changes. */
  abstract init(
    onUser: (user: AuthUser | null) => void,
    onError: (e: unknown) => void,
  ): Promise<void>;
  /** Google sign-in with a popup, falling back to a redirect (then the page reloads). */
  abstract signIn(): Promise<void>;
  abstract signOut(): Promise<void>;
}

export const AUTH_BACKEND_FACTORY = new InjectionToken<() => Promise<AuthBackend>>(
  'AUTH_BACKEND_FACTORY',
  {
    providedIn: 'root',
    factory: () => async () => (await import('./firebase-auth')).createFirebaseAuth(),
  },
);
