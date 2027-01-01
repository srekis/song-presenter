import {effect, Injectable, InjectionToken, inject, signal, untracked} from '@angular/core';
import {AuthService} from './auth';
import {t} from './i18n/i18n';
import {Library} from './library';
import {isWriteRejection} from './shared/conflict';
import {DraftStore} from './shared/drafts';
import {parseInvite} from './shared/invite';
import {type PlaylistRef, parsePlaylistLink, playlistLink} from './shared/playlist-link';
import {SharedSession} from './shared/shared-session';
import {type RemoteMembership, type SharedStore, SharedStoreFactory, type Unsubscribe} from './shared/shared-store';
import {PlanError, planCreateLibrary, planJoin, type Role} from './shared/write-plans';

export const DraftStoreToken = new InjectionToken<DraftStore>('DRAFT_STORE', {
    providedIn: 'root',
    factory: () => new DraftStore(localStorage),
});

const ActiveKey = 'sp.activeLibrary';
const JoinKey = 'sp.joinCode';
const PlaylistLinkKey = 'sp.playlistLink';
const SignedInKey = 'sp.signedIn';

export interface LibraryRef {
    id: string;
    name: string;
    role: Role;
}

export interface JoinState {
    code: string;
    phase: 'needs-signin' | 'loading' | 'confirm' | 'joining' | 'error';
    libraryId?: string;
    expiresAtMs?: number | null;
    message?: string;
}

export interface PlaylistLinkState {
    ref: PlaylistRef;
    phase: 'needs-signin' | 'loading' | 'error';
    message?: string;
}

function newId(): string {
    return crypto.randomUUID();
}

function basePath(): string {
    return new URL(document.baseURI).pathname;
}

/** Owns the shared-library state: memberships, the active library choice, create and join flows. */
@Injectable({providedIn: 'root'})
export class Sharing {
    private readonly auth = inject(AuthService);
    private readonly library = inject(Library);
    private readonly storeFactory = inject(SharedStoreFactory);
    private readonly drafts = inject(DraftStoreToken);

    public readonly memberships = signal<Array<RemoteMembership>>([]);
    private readonly names = signal<Record<string, string>>({});
    public readonly libraries = signal<Array<LibraryRef>>([]);
    /** Chosen library id (persisted); null = local. */
    public readonly activeId = signal<string | null>(localStorage.getItem(ActiveKey));
    public readonly busy = signal(false);
    public readonly error = signal<string | null>(null);
    public readonly join = signal<JoinState | null>(null);
    public readonly sharingOpen = signal(false);
    /** Opening of a shared playlist link (`#/playlist/<library>/<playlist>`). */
    public readonly playlistOpen = signal<PlaylistLinkState | null>(null);
    private readonly membershipsReady = signal(false);

    private store?: Promise<SharedStore>;
    private membershipsLoaded = false;
    private readonly stops: Array<Unsubscribe> = [];
    private readonly nameStops = new Map<string, Unsubscribe>();
    private activeUid: string | null | undefined;

    public constructor() {
        effect(() => {
            const user = this.auth.user();
            const resolved = this.auth.resolved();
            untracked(() => this.onAuth(user?.uid ?? null, resolved));
        });
        // Continue opening a playlist link as auth, memberships and the library data become available.
        effect(() => {
            const state = this.playlistOpen();
            const session = this.library.session();
            this.auth.user();
            this.auth.resolved();
            this.membershipsReady();
            this.memberships();
            session?.loaded();
            session?.playlistsLoaded();
            session?.playlists();
            if (state) {
                untracked(() => this.advancePlaylistLink());
            }
        });
    }

    /** Call once at startup, after `auth.start()`. */
    public init(): void {
        if (this.activeId() && localStorage.getItem(SignedInKey) === '1') {
            this.library.connecting.set(true);
        }
        window.addEventListener('hashchange', () => this.readHash());
        this.readHash();
        const stored = sessionStorage.getItem(JoinKey);
        if (stored && !this.join()) {
            this.beginJoin(stored);
        }
        const storedLink = parsePlaylistLink(sessionStorage.getItem(PlaylistLinkKey) ?? '');
        if (storedLink && !(this.join() || this.playlistOpen())) {
            this.beginPlaylistLink(storedLink);
        }
    }

    public switchTo(id: string | null): void {
        this.activeId.set(id);
        if (id) {
            localStorage.setItem(ActiveKey, id);
        } else {
            localStorage.removeItem(ActiveKey);
        }
        this.reconcile();
    }

    public async createLibrary(name: string): Promise<void> {
        const user = this.auth.user();
        if (!user) {
            return;
        }
        await this.run(async () => {
            const store = await this.getStore();
            const libraryId = newId();
            await store.commit(planCreateLibrary({libraryId, name, uid: user.uid, displayName: user.displayName}));
            this.switchTo(libraryId);
        });
    }

    public async leave(): Promise<void> {
        const session = this.library.session();
        if (!session) {
            return;
        }
        await this.run(async () => {
            await session.leave();
            this.switchTo(null);
        });
    }

    public async uploadLocalSongs(ids: Array<string>): Promise<{uploaded: number; skipped: number} | null> {
        const session = this.library.session();
        if (!session) {
            return null;
        }
        const wanted = new Set(ids);
        let result: {uploaded: number; skipped: number} | null = null;
        await this.run(async () => {
            const {uploaded, skipped} = await session.uploadSongs(this.library.localUserSongs().filter((s) => wanted.has(s.id)));
            result = {uploaded, skipped};
        });
        return result;
    }

    // --- join flow -----------------------------------------------------------

    /** Starts joining by invite code (from `#/join/CODE`); kept across a sign-in redirect. */
    public beginJoin(code: string): void {
        sessionStorage.setItem(JoinKey, code);
        this.join.set({code, phase: 'loading'});
        this.advanceJoin();
    }

    public cancelJoin(): void {
        this.finishJoin();
    }

    public async confirmJoin(): Promise<void> {
        const state = this.join();
        const user = this.auth.user();
        if (state?.phase !== 'confirm' || !state.libraryId || !user) {
            return;
        }
        this.join.set({...state, phase: 'joining'});
        try {
            const store = await this.getStore();
            await store.commit(
                planJoin({
                    libraryId: state.libraryId,
                    uid: user.uid,
                    displayName: user.displayName,
                    inviteCode: state.code,
                }),
            );
            this.switchTo(state.libraryId);
            this.finishJoin();
        } catch (e) {
            const message = isWriteRejection(e) ? t('joinRejected') : t('joinFailed');
            this.join.set({...state, phase: 'error', message});
        }
    }

    private readHash(): void {
        const code = parseInvite(location.hash);
        if (code) {
            this.beginJoin(code);
            return;
        }
        if (/^#?\/?playlist\//.test(location.hash)) {
            const ref = parsePlaylistLink(location.hash);
            if (ref) {
                this.beginPlaylistLink(ref);
            } else {
                this.playlistOpen.set({ref: {libraryId: '', playlistId: ''}, phase: 'error', message: t('playlistLinkInvalid')});
                this.clearHash('playlist/');
            }
        }
    }

    private clearHash(marker: string): void {
        if (location.hash.includes(marker)) {
            history.replaceState(null, '', location.pathname + location.search);
        }
    }

    private finishJoin(): void {
        sessionStorage.removeItem(JoinKey);
        this.join.set(null);
        this.clearHash('join/');
    }

    // --- playlist links --------------------------------------------------------

    /** Link to the active playlist, or null when it cannot be opened by others (local library or not signed in). */
    public shareLink(playlistId: string): string | null {
        const libraryId = this.library.session()?.libraryId;
        if (!(libraryId && this.auth.user())) {
            return null;
        }
        return playlistLink(location.origin, basePath(), {libraryId, playlistId});
    }

    /** Opens a shared playlist: signs in if needed, switches to its library and selects it. */
    public beginPlaylistLink(ref: PlaylistRef): void {
        sessionStorage.setItem(PlaylistLinkKey, playlistLink('', '/', ref));
        this.clearHash('playlist/');
        this.playlistOpen.set({ref, phase: 'loading'});
    }

    public closePlaylistLink(): void {
        sessionStorage.removeItem(PlaylistLinkKey);
        this.playlistOpen.set(null);
        this.clearHash('playlist/');
    }

    private failPlaylistLink(state: PlaylistLinkState, message: string): void {
        sessionStorage.removeItem(PlaylistLinkKey);
        this.playlistOpen.set({ref: state.ref, phase: 'error', message});
    }

    private advancePlaylistLink(): void {
        const state = this.playlistOpen();
        if (!state || state.phase === 'error' || !this.auth.resolved()) {
            return;
        }
        if (!this.auth.user()) {
            if (state.phase !== 'needs-signin') {
                this.playlistOpen.set({ref: state.ref, phase: 'needs-signin'});
            }
            return;
        }
        if (state.phase === 'needs-signin') {
            this.playlistOpen.set({ref: state.ref, phase: 'loading'});
        }
        if (!this.membershipsReady()) {
            return;
        }
        const {libraryId, playlistId} = state.ref;
        if (!this.memberships().some((m) => m.libraryId === libraryId)) {
            return this.failPlaylistLink(state, t('playlistLinkNoAccess'));
        }
        if (this.activeId() !== libraryId) {
            this.switchTo(libraryId);
        }
        const session = this.library.session();
        if (session?.libraryId !== libraryId || !session.loaded() || !session.playlistsLoaded()) {
            return;
        }
        if (!session.playlists().some((p) => p.id === playlistId)) {
            return this.failPlaylistLink(state, t('playlistLinkMissing'));
        }
        this.library.query.set('');
        this.library.activePlaylistId.set(playlistId);
        if (session.following() && session.activeLeader() && !session.isLeader()) {
            session.setFollowing(false);
        }
        this.closePlaylistLink();
    }

    /** Moves the join flow forward depending on the sign-in state. */
    private advanceJoin(): void {
        const state = this.join();
        if (!state || (state.phase !== 'loading' && state.phase !== 'needs-signin')) {
            return;
        }
        if (!this.auth.resolved()) {
            return;
        }
        if (!this.auth.user()) {
            this.join.set({code: state.code, phase: 'needs-signin'});
            return;
        }
        this.join.set({code: state.code, phase: 'loading'});
        this.loadInvite(state.code).catch((e: unknown) => this.error.set(e instanceof Error ? e.message : String(e)));
    }

    private async loadInvite(code: string): Promise<void> {
        const fail = (message: string) => this.join.set({code, phase: 'error', message});
        try {
            const invite = await (await this.getStore()).getInvite(code);
            if (!invite) {
                return fail(t('inviteMissing'));
            }
            if (invite.expiresAtMs !== null && invite.expiresAtMs < Date.now()) {
                return fail(t('inviteExpired'));
            }
            if (this.memberships().some((m) => m.libraryId === invite.libraryId)) {
                this.switchTo(invite.libraryId);
                return this.finishJoin();
            }
            this.join.set({
                code,
                phase: 'confirm',
                libraryId: invite.libraryId,
                expiresAtMs: invite.expiresAtMs,
            });
        } catch (e) {
            fail(isWriteRejection(e) ? t('inviteForbidden') : t('inviteLoadFailed'));
        }
    }

    // --- auth, memberships, active library -------------------------------------

    private onAuth(uid: string | null, resolved: boolean): void {
        if (uid !== this.activeUid) {
            this.activeUid = uid;
            this.teardown();
            if (!uid) {
                if (this.library.session()) {
                    this.library.useSession(null);
                }
                this.libraries.set([]);
                this.memberships.set([]);
            } else {
                this.watchMemberships(uid);
            }
        }
        if (resolved) {
            if (!uid) {
                this.reconcile();
            }
            this.advanceJoin();
        }
    }

    private watchMemberships(uid: string): void {
        this.membershipsLoaded = false;
        this.membershipsReady.set(false);
        this.getStore().then(
            (store) => {
                if (this.activeUid !== uid) {
                    return;
                }
                this.stops.push(
                    store.watchMemberships(
                        uid,
                        (list) => {
                            this.membershipsLoaded = true;
                            this.membershipsReady.set(true);
                            this.memberships.set(list);
                            this.watchNames(store, list);
                            this.refreshLibraries();
                            this.reconcile();
                        },
                        () => this.library.connecting.set(false),
                    ),
                );
                this.advanceJoin();
            },
            () => this.library.connecting.set(false),
        );
    }

    private teardown(): void {
        for (const stop of this.stops.splice(0)) {
            stop();
        }
        for (const stop of this.nameStops.values()) {
            stop();
        }
        this.nameStops.clear();
        this.names.set({});
    }

    private watchNames(store: SharedStore, list: Array<RemoteMembership>): void {
        for (const m of list) {
            if (this.nameStops.has(m.libraryId)) {
                continue;
            }
            this.nameStops.set(
                m.libraryId,
                store.watchLibrary(
                    m.libraryId,
                    (name) => {
                        if (name) {
                            this.names.update((n) => ({...n, [m.libraryId]: name}));
                        }
                        this.refreshLibraries();
                    },
                    () => undefined,
                ),
            );
        }
    }

    private refreshLibraries(): void {
        const names = this.names();
        this.libraries.set(
            this.memberships()
                .map((m) => ({id: m.libraryId, name: names[m.libraryId] || m.name, role: m.role}))
                .sort((a, b) => a.name.localeCompare(b.name, 'cs')),
        );
    }

    /** Makes the connected library match the chosen one. */
    private reconcile(): void {
        const id = this.activeId();
        const user = this.auth.user();
        const current = this.library.session();
        if (!id) {
            if (current) {
                this.library.useSession(null);
            }
            this.library.connecting.set(false);
            return;
        }
        if (current?.libraryId === id) {
            return;
        }
        const ref = this.libraries().find((l) => l.id === id);
        if (!(ref && user)) {
            // Not (yet) known as a membership: stay local once memberships are known.
            if (this.membershipsLoaded || this.auth.resolved()) {
                if (current) {
                    this.library.useSession(null);
                }
                this.library.connecting.set(false);
            }
            return;
        }
        this.openSession(ref, user.uid, user.displayName).catch((e: unknown) => this.error.set(e instanceof Error ? e.message : String(e)));
    }

    private async openSession(ref: LibraryRef, uid: string, displayName: string): Promise<void> {
        const store = await this.getStore();
        if (this.activeId() !== ref.id || this.library.session()?.libraryId === ref.id) {
            return;
        }
        const session = new SharedSession({
            store,
            libraryId: ref.id,
            initialName: ref.name,
            uid,
            displayName,
            drafts: this.drafts,
            newId,
            location: () => ({origin: location.origin, base: basePath()}),
        });
        session.start();
        this.library.useSession(session);
    }

    private getStore(): Promise<SharedStore> {
        this.store ??= this.storeFactory();
        return this.store;
    }

    private async run(action: () => Promise<void>): Promise<void> {
        this.error.set(null);
        this.busy.set(true);
        try {
            await action();
        } catch (e) {
            let message = t('operationFailed');
            if (e instanceof PlanError) {
                message = e.message;
            } else if (isWriteRejection(e)) {
                message = t('actionForbidden');
            }
            this.error.set(message);
        } finally {
            this.busy.set(false);
        }
    }
}
