import {computed, Injectable, inject, signal} from '@angular/core';
import {t} from './i18n/i18n';
import {type AuthBackend, AuthBackendFactory, type AuthUser} from './shared/auth-backend';

const SignedInKey = 'sp.signedIn';
const RedirectKey = 'sp.authRedirect';

/** Sign-in windows are blocked in installed PWAs (especially iOS home-screen apps). */
const BlockedWindowCodes = new Set([
    'auth/popup-blocked',
    'auth/operation-not-supported-in-this-environment',
    'auth/web-storage-unsupported',
    'auth/no-auth-event',
]);

/** Appends the Firebase error code (or error name) so failures can be diagnosed on devices without a debugger. */
function authErrorMessage(e: unknown): string {
    const base = baseAuthErrorMessage(e);
    if (!base) {
        return '';
    }
    const detail = (e as {code?: string; name?: string} | null)?.code ?? (e as {name?: string} | null)?.name;
    return detail ? `${base} [${detail}]` : base;
}

function baseAuthErrorMessage(e: unknown): string {
    const code = (e as {code?: string} | null)?.code ?? '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return '';
    }
    if (code === 'auth/network-request-failed') {
        return t('authOffline');
    }
    if (code === 'auth/unauthorized-domain') {
        return t('authDomain');
    }
    if (BlockedWindowCodes.has(code)) {
        return t('authStandalone');
    }
    return t('authFailed');
}

/**
 * Optional Google sign-in. Firebase is loaded lazily: only when the user signs in, or when a
 * previous session (or a redirect in progress) says it is needed.
 */
@Injectable({providedIn: 'root'})
export class AuthService {
    private readonly factory = inject(AuthBackendFactory);
    private backend?: Promise<AuthBackend>;

    public readonly user = signal<AuthUser | null>(null);
    /** False until the auth state is known (only relevant when a previous sign-in is restored). */
    public readonly resolved = signal(false);
    public readonly busy = signal(false);
    public readonly error = signal<string | null>(null);
    public readonly signedIn = computed(() => this.user() !== null);

    /** Call once at startup; loads Firebase only when a previous session or redirect exists. */
    public start(): void {
        const needed = localStorage.getItem(SignedInKey) === '1' || sessionStorage.getItem(RedirectKey) === '1';
        if (needed) {
            this.ensureBackend().catch((e: unknown) => {
                this.error.set(authErrorMessage(e) || null);
                this.resolved.set(true);
            });
        } else {
            this.resolved.set(true);
        }
    }

    public async signIn(): Promise<void> {
        this.error.set(null);
        this.busy.set(true);
        try {
            const backend = await this.ensureBackend();
            sessionStorage.setItem(RedirectKey, '1'); // survives a redirect to the Google page
            await backend.signIn();
            sessionStorage.removeItem(RedirectKey);
        } catch (e) {
            sessionStorage.removeItem(RedirectKey);
            this.error.set(authErrorMessage(e) || null);
        } finally {
            this.busy.set(false);
        }
    }

    public async signOut(): Promise<void> {
        const backend = await this.ensureBackend();
        await backend.signOut();
    }

    private ensureBackend(): Promise<AuthBackend> {
        const returningFromRedirect = sessionStorage.getItem(RedirectKey) === '1';
        this.backend ??= this.factory()
            .then(async (backend) => {
                await backend.init(
                    (user) => {
                        this.user.set(user);
                        this.resolved.set(true);
                        sessionStorage.removeItem(RedirectKey);
                        if (user) {
                            localStorage.setItem(SignedInKey, '1');
                        } else {
                            localStorage.removeItem(SignedInKey);
                        }
                    },
                    (e) => this.error.set(authErrorMessage(e) || null),
                );
                if (returningFromRedirect && this.user() === null && this.error() === null) {
                    this.error.set(t('authRedirectLost'));
                }
                return backend;
            })
            .catch((e: unknown) => {
                this.resolved.set(true);
                this.error.set(t('authRestoreFailed'));
                this.backend = undefined;
                throw e;
            });
        return this.backend;
    }
}
