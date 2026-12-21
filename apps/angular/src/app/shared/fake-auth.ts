import {AuthBackend, type AuthUser} from './auth-backend';

/** Fake auth backend for tests: the test decides who is signed in. */
export class FakeAuthBackend extends AuthBackend {
    private onUser?: (user: AuthUser | null) => void;
    public signInCalls = 0;
    public signInUser: AuthUser | null = null;

    public override init(onUser: (user: AuthUser | null) => void): Promise<void> {
        this.onUser = onUser;
        return Promise.resolve();
    }

    /** Simulates Firebase reporting the auth state (restored session, sign-in, sign-out). */
    public emit(user: AuthUser | null): void {
        this.onUser?.(user);
    }

    public override signIn(): Promise<void> {
        this.signInCalls++;
        this.emit(this.signInUser);
        return Promise.resolve();
    }

    public override signOut(): Promise<void> {
        this.emit(null);
        return Promise.resolve();
    }
}
