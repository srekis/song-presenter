import { computed, inject, Injectable, signal } from '@angular/core';
import { AUTH_BACKEND_FACTORY, AuthBackend, AuthUser } from './shared/auth-backend';

const SIGNED_IN_KEY = 'sp.signedIn';
const REDIRECT_KEY = 'sp.authRedirect';

function authErrorMessage(e: unknown): string {
  const code = (e as { code?: string } | null)?.code ?? '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return '';
  if (code === 'auth/network-request-failed')
    return 'Přihlášení selhalo: není připojení k internetu.';
  if (code === 'auth/unauthorized-domain')
    return 'Přihlášení selhalo: tato doména není povolená ve Firebase.';
  return 'Přihlášení se nezdařilo.';
}

/**
 * Optional Google sign-in. Firebase is loaded lazily: only when the user signs in, or when a
 * previous session (or a redirect in progress) says it is needed.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly factory = inject(AUTH_BACKEND_FACTORY);
  private backend?: Promise<AuthBackend>;

  readonly user = signal<AuthUser | null>(null);
  /** False until the auth state is known (only relevant when a previous sign-in is restored). */
  readonly resolved = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly signedIn = computed(() => this.user() !== null);

  /** Call once at startup; loads Firebase only when a previous session or redirect exists. */
  start(): void {
    const needed =
      localStorage.getItem(SIGNED_IN_KEY) === '1' || sessionStorage.getItem(REDIRECT_KEY) === '1';
    if (needed) void this.ensureBackend();
    else this.resolved.set(true);
  }

  async signIn(): Promise<void> {
    this.error.set(null);
    this.busy.set(true);
    try {
      const backend = await this.ensureBackend();
      sessionStorage.setItem(REDIRECT_KEY, '1'); // survives a redirect to the Google page
      await backend.signIn();
      sessionStorage.removeItem(REDIRECT_KEY);
    } catch (e) {
      sessionStorage.removeItem(REDIRECT_KEY);
      this.error.set(authErrorMessage(e) || null);
    } finally {
      this.busy.set(false);
    }
  }

  async signOut(): Promise<void> {
    const backend = await this.ensureBackend();
    await backend.signOut();
  }

  private ensureBackend(): Promise<AuthBackend> {
    this.backend ??= this.factory()
      .then(async (backend) => {
        await backend.init(
          (user) => {
            this.user.set(user);
            this.resolved.set(true);
            sessionStorage.removeItem(REDIRECT_KEY);
            if (user) localStorage.setItem(SIGNED_IN_KEY, '1');
            else localStorage.removeItem(SIGNED_IN_KEY);
          },
          (e) => this.error.set(authErrorMessage(e) || null),
        );
        return backend;
      })
      .catch((e: unknown) => {
        this.resolved.set(true);
        this.error.set('Nepodařilo se načíst přihlášení (jste offline?).');
        this.backend = undefined;
        throw e;
      });
    return this.backend;
  }
}
