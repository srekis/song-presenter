import {TestBed} from '@angular/core/testing';
import {AuthService} from './auth';
import {t} from './i18n/i18n';
import {AuthBackend, AuthBackendFactory} from './shared/auth-backend';

class FailingBackend extends AuthBackend {
    public constructor(private readonly failure: unknown) {
        super();
    }

    public override async init(): Promise<void> {
        // No auth state to restore in this failing test backend.
    }
    public override async signIn(): Promise<void> {
        throw this.failure;
    }
    public override async signOut(): Promise<void> {
        // Sign-out is never reached in these tests.
    }
}

async function signInError(code: string): Promise<string | null> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [{provide: AuthBackendFactory, useValue: () => Promise.resolve(new FailingBackend({code}))}],
    });
    const auth = TestBed.inject(AuthService);
    await auth.signIn();
    return auth.error();
}

describe('AuthService', () => {
    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
    });

    it('explains blocked sign-in windows in installed apps', async () => {
        expect(await signInError('auth/popup-blocked')).toBe(`${t('authStandalone')} [auth/popup-blocked]`);
    });

    it('keeps specific messages for offline and unauthorized-domain errors', async () => {
        expect(await signInError('auth/network-request-failed')).toBe(`${t('authOffline')} [auth/network-request-failed]`);
        expect(await signInError('auth/unauthorized-domain')).toBe(`${t('authDomain')} [auth/unauthorized-domain]`);
    });
});
