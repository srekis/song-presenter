import {computed, signal, type WritableSignal} from '@angular/core';
import {t} from '../i18n/i18n';
import type {Playlist, SongEntry} from '../models';
import {defaultTitle, describeSong, toEntry} from '../song-utils';
import {dedupeForUpload, UploadChunk} from './chunk';
import {isConflict, isWriteRejection, type SyncState, syncState} from './conflict';
import {classifyDraft, type DraftStore} from './drafts';
import {generateInviteCode, inviteExpiry, inviteLink} from './invite';
import type {RemoteMember, RemotePlaylist, RemoteRevision, RemoteSession, RemoteSong, SharedStore, Unsubscribe} from './shared-store';
import {
    PlanError,
    planCreateInvite,
    planCreatePlaylist,
    planCreateSong,
    planLeadSession,
    planRemoveMember,
    planRevokeInvite,
    planStopSession,
    planUpdatePlaylist,
    planUpdateSession,
    planUpdateSong,
    planUpload,
    type Role,
    type WriteOp,
} from './write-plans';

export interface ConflictState {
    songId: string;
    title: string;
    /** The user's text. */
    mine: string;
    /** The latest remote version of the song. */
    theirs: RemoteSong;
    baseVersion: number;
    origin: 'save' | 'live' | 'recovered';
}

export interface CreatedInvite {
    code: string;
    link: string;
    expiresAtMs: number;
}

export interface SessionDeps {
    store: SharedStore;
    libraryId: string;
    initialName: string;
    uid: string;
    displayName: string;
    drafts: DraftStore;
    newId: () => string;
    /** Origin and base path used to build invite links. */
    location: () => {origin: string; base: string};
    now?: () => number;
    /** How long an upload batch may wait for the server before it is reported as queued. */
    ackTimeoutMs?: number;
}

/** Without a server acknowledgement Firestore keeps the write queued; do not make the user wait forever. */
export const DefaultAckTimeoutMs = 15000;

function messageOf(error: unknown): string {
    if (error instanceof PlanError) {
        return error.message;
    }
    const code = (error as {code?: string} | null)?.code ?? '';
    if (code.includes('permission-denied')) {
        return t('actionForbidden');
    }
    if (code.includes('unavailable')) {
        return t('noConnection');
    }
    return t('operationFailedShort');
}

function uploadMessageOf(error: unknown): string {
    const code = (error as {code?: string} | null)?.code ?? '';
    if (code.includes('permission-denied')) {
        return t('uploadForbidden');
    }
    if (code.includes('unavailable')) {
        return messageOf(error);
    }
    return error instanceof Error && error.message ? error.message : messageOf(error);
}

/** State and operations of the active shared library: realtime data, saves, conflicts, members. */
export class SharedSession {
    public readonly libraryId: string;
    public readonly uid: string;
    public readonly name: WritableSignal<string>;
    public readonly loaded = signal(false);
    /** The first playlists snapshot has arrived. */
    public readonly playlistsLoaded = signal(false);
    public readonly fromCache = signal(false);
    public readonly members = signal<Array<RemoteMember>>([]);
    public readonly conflict = signal<ConflictState | null>(null);
    /** Drafts found at startup that were never acknowledged by the server. */
    public readonly recovered = signal<Array<ConflictState>>([]);
    public readonly error = signal<string | null>(null);
    public readonly invites = signal<Array<CreatedInvite>>([]);

    private readonly remoteSongs = signal<Array<RemoteSong>>([]);
    private readonly remotePlaylists = signal<Array<RemotePlaylist>>([]);
    private readonly editing = signal<{songId: string; base: number; draft: string} | null>(null);
    private readonly stops: Array<Unsubscribe> = [];
    private recoveryStarted = false;
    private cleanupStarted = false;
    private hasStartedLeading = false;
    private stopped = false;

    // --- live presentation session -------------------------------------------
    /** Each leader publishes into their own session document (id = uid), so multiple people can present at once. */
    public readonly liveSessions = signal<Array<RemoteSession>>([]);
    /** Local preference: follow an active leader. */
    public readonly following = signal(true);
    /** Which leader uid to follow when several are active (null = any/first). */
    public readonly followedLeaderUid = signal<string | null>(null);
    public readonly leading = signal(false);
    /** Last transpose published/seen for the live session (per song). */
    public readonly liveTranspose = signal(0);

    public readonly entries = computed<Array<SongEntry>>(() =>
        this.remoteSongs()
            .filter((s) => !s.deleted)
            .map((s) => toEntry(s.id, s.source, false, s.title))
            .sort((a, b) => a.title.localeCompare(b.title, 'cs')),
    );
    /** Soft-deleted songs. */
    public readonly trash = computed(() =>
        this.remoteSongs()
            .filter((s) => s.deleted)
            .map((s) => ({...s, title: s.title || defaultTitle()}))
            .sort((a, b) => a.title.localeCompare(b.title, 'cs')),
    );
    public readonly playlists = computed<Array<Playlist>>(() =>
        this.remotePlaylists()
            .filter((p) => !p.deleted)
            .map((p) => ({id: p.id, name: p.name, songIds: p.songIds}))
            .sort((a, b) => a.name.localeCompare(b.name, 'cs')),
    );
    public readonly role = computed<Role | null>(() => this.members().find((m) => m.uid === this.uid)?.role ?? null);
    public readonly isOwner = computed(() => this.role() === 'owner');
    public readonly isLeader = computed(() => this.leading());
    /** Active leaders, one per leader uid (including self when presenting). Legacy `main` and duplicate docs are ignored. */
    public readonly activeLeaders = computed(() => {
        const byLeader = new Map<string, RemoteSession>();
        for (const s of this.liveSessions()) {
            // ADR 0007: session document id equals the leader uid; ignore legacy `main` and malformed docs.
            if (!(s.active && s.leaderUid) || s.id !== s.leaderUid) {
                continue;
            }
            const previous = byLeader.get(s.leaderUid);
            if (!previous || (s.updatedAtMs ?? 0) > (previous.updatedAtMs ?? 0)) {
                byLeader.set(s.leaderUid, s);
            }
        }
        return [...byLeader.values()];
    });
    /** The leader currently followed (or the only/first active leader, preferring others over self). */
    public readonly activeLeader = computed<RemoteSession | null>(() => {
        const leaders = this.activeLeaders();
        if (leaders.length === 0) {
            return null;
        }
        const wanted = this.followedLeaderUid();
        if (wanted) {
            const found = leaders.find((s) => s.leaderUid === wanted);
            if (found) {
                return found;
            }
        }
        const other = leaders.find((s) => s.leaderUid !== this.uid);
        return other ?? leaders[0] ?? null;
    });
    /** Overall indicator over all songs. */
    public readonly sync = computed<SyncState>(() => {
        const pending = this.remoteSongs().some((s) => s.pending);
        return syncState({pending, fromCache: this.fromCache()});
    });
    /** The song being edited has a newer remote version than the one the edit started from. */
    public readonly remoteAhead = computed(() => {
        const e = this.editing();
        const song = e && this.remoteSongs().find((s) => s.id === e.songId);
        return !!e && !!song && isConflict(e.base, song.version);
    });

    public constructor(private readonly deps: SessionDeps) {
        this.libraryId = deps.libraryId;
        this.uid = deps.uid;
        this.name = signal(deps.initialName);
    }

    public start(): void {
        const {store, libraryId} = this.deps;
        const onError = (e: unknown) => this.error.set(messageOf(e));
        this.stops.push(
            store.watchLibrary(libraryId, (n) => n && this.name.set(n), onError),
            store.watchMembers(libraryId, (m) => this.members.set(m), onError),
            store.watchPlaylists(
                libraryId,
                (p) => {
                    this.remotePlaylists.set(p);
                    this.playlistsLoaded.set(true);
                },
                onError,
            ),
            store.watchSongs(
                libraryId,
                (songs, fromCache) => {
                    if (this.stopped) {
                        return;
                    }
                    this.remoteSongs.set(songs);
                    this.fromCache.set(fromCache);
                    this.loaded.set(true);
                    this.checkLiveConflict();
                    this.recoverDrafts().catch(onError);
                },
                onError,
            ),
            store.watchSessions(
                libraryId,
                (sessions) => {
                    if (this.stopped) {
                        return;
                    }
                    this.liveSessions.set(sessions);
                    const mine = sessions.find((s) => s.id === this.uid && s.leaderUid === this.uid && s.active);
                    this.leading.set(!!mine);
                    if (!this.cleanupStarted) {
                        this.cleanupStarted = true;
                        this.clearStaleSessions(sessions).catch(() => undefined);
                    }
                },
                onError,
            ),
        );
    }

    public stop(): void {
        this.stopped = true;
        for (const stop of this.stops.splice(0)) {
            stop();
        }
    }

    // --- live session --------------------------------------------------------

    public beginLeading(songId: string | null, playlistId: string | null, transpose: number): void {
        this.hasStartedLeading = true;
        this.leading.set(true);
        this.following.set(false);
        this.liveTranspose.set(transpose);
        this.fire(() =>
            planLeadSession({
                libraryId: this.libraryId,
                sessionId: this.uid,
                uid: this.uid,
                displayName: this.deps.displayName,
                state: {songId, playlistId, transpose},
            }),
        );
    }

    public publishLive(songId: string | null, playlistId: string | null, transpose: number): void {
        if (!this.leading()) {
            return;
        }
        this.liveTranspose.set(transpose);
        this.fire(() =>
            planUpdateSession({
                libraryId: this.libraryId,
                sessionId: this.uid,
                uid: this.uid,
                displayName: this.deps.displayName,
                state: {songId, playlistId, transpose},
            }),
        );
    }

    public stopLeading(): void {
        this.hasStartedLeading = false;
        this.leading.set(false);
        this.fire(() => planStopSession({libraryId: this.libraryId, sessionId: this.uid}));
    }

    /**
     * Best-effort startup cleanup: deactivates invalid legacy session documents (`main`, id != leaderUid)
     * and the user's own leftover session from a previous run. Valid active sessions of other members
     * are left alone so a newly opened device can still join an ongoing presentation. Rules only let a
     * user stop their own session or, for the owner, an abandoned one; denied writes are ignored.
     */
    private async clearStaleSessions(sessions: Array<RemoteSession>): Promise<void> {
        const stale = sessions.filter((s) => s.active && (s.id !== s.leaderUid || (s.leaderUid === this.uid && !this.hasStartedLeading)));
        await Promise.all(
            stale.map((s) => this.deps.store.commit(planStopSession({libraryId: this.libraryId, sessionId: s.id})).catch(() => undefined)),
        );
    }

    public setFollowing(value: boolean): void {
        this.following.set(value);
        if (value) {
            if (this.leading()) {
                this.stopLeading();
            }
        } else {
            this.followedLeaderUid.set(null);
        }
    }

    /** Follow a specific active leader (or clear with null). Stops own presenting when following someone else. */
    public followLeader(uid: string | null): void {
        this.followedLeaderUid.set(uid);
        if (uid) {
            if (this.leading()) {
                this.stopLeading();
            }
            this.following.set(true);
        } else {
            this.following.set(false);
        }
    }

    public songSync(id: string): SyncState {
        const song = this.remoteSongs().find((s) => s.id === id);
        return syncState({pending: !!song?.pending, fromCache: this.fromCache()});
    }

    public memberName(uid: string): string {
        return this.members().find((m) => m.uid === uid)?.displayName || t('unknownUser');
    }

    // --- songs ---------------------------------------------------------------

    /** Creates a song (version 1) and returns its id without waiting for the server. */
    public addSong(source: string, fallbackTitle = ''): string {
        const id = this.deps.newId();
        this.fire(() =>
            planCreateSong({
                libraryId: this.libraryId,
                id,
                source,
                uid: this.uid,
                fallbackTitle,
            }),
        );
        return id;
    }

    public beginEdit(songId: string): void {
        const song = this.remoteSongs().find((s) => s.id === songId);
        this.editing.set(song ? {songId, base: song.version, draft: song.source} : null);
    }

    public endEdit(songId: string): void {
        if (this.editing()?.songId === songId) {
            this.editing.set(null);
        }
    }

    /** Records the text being typed; kept in storage as a safety net. */
    public setDraft(songId: string, source: string): void {
        const e = this.editing();
        if (e?.songId !== songId) {
            return;
        }
        this.editing.set({...e, draft: source});
        this.deps.drafts.save({
            libraryId: this.libraryId,
            songId,
            source,
            baseVersion: e.base,
            submitted: false,
        });
    }

    public discardDraft(songId: string): void {
        this.deps.drafts.clear(this.libraryId, songId);
    }

    /**
     * Saves edited text on top of the version the edit started from. Opens the conflict dialog
     * instead of writing when the remote song moved on. Does not wait for the server.
     */
    public saveSong(id: string, source: string): void {
        const remote = this.remoteSongs().find((s) => s.id === id);
        if (!remote) {
            return;
        }
        const e = this.editing();
        const base = e?.songId === id ? e.base : remote.version;
        if (isConflict(base, remote.version)) {
            if (remote.source !== source) {
                this.openConflict(remote, source, base, 'save');
            } else {
                this.discardDraft(id);
            }
            return;
        }
        if (remote.source === source && !remote.deleted) {
            this.discardDraft(id);
            return;
        }
        this.write(remote, source, base);
    }

    /** Soft delete: a new version with `deleted: true`. */
    public deleteSong(id: string): void {
        this.setDeleted(id, true);
    }

    public restoreSong(id: string): void {
        this.setDeleted(id, false);
    }

    public async revisions(songId: string): Promise<Array<RemoteRevision>> {
        return this.deps.store.getRevisions(this.libraryId, songId);
    }

    private setDeleted(id: string, deleted: boolean): void {
        const remote = this.remoteSongs().find((s) => s.id === id);
        if (!remote) {
            return;
        }
        this.fire(() =>
            planUpdateSong({
                libraryId: this.libraryId,
                id,
                source: remote.source,
                baseVersion: remote.version,
                uid: this.uid,
                deleted,
                fallbackTitle: remote.title,
            }),
        );
    }

    private write(remote: RemoteSong, source: string, base: number): void {
        const {drafts, store} = this.deps;
        const id = remote.id;
        drafts.save({
            libraryId: this.libraryId,
            songId: id,
            source,
            baseVersion: base,
            submitted: true,
        });
        let ops: Array<WriteOp>;
        try {
            ops = planUpdateSong({
                libraryId: this.libraryId,
                id,
                source,
                baseVersion: base,
                uid: this.uid,
                fallbackTitle: remote.title,
            });
        } catch (e) {
            this.error.set(messageOf(e));
            return;
        }
        store.commit(ops).then(
            () => {
                if (drafts.load(this.libraryId, id)?.source === source) {
                    drafts.clear(this.libraryId, id);
                }
            },
            (e: unknown) => {
                this.onSaveRejected(id, source, base, e).catch((err: unknown) => this.error.set(messageOf(err)));
            },
        );
    }

    private async onSaveRejected(id: string, source: string, base: number, error: unknown): Promise<void> {
        if (isWriteRejection(error)) {
            const latest =
                (await this.deps.store.getSongFromServer(this.libraryId, id).catch(() => null)) ??
                this.remoteSongs().find((s) => s.id === id);
            if (latest && isConflict(base, latest.version)) {
                this.openConflict(latest, source, base, 'save');
                return;
            }
        }
        this.error.set(t('songSaveFailed', {reason: messageOf(error)}));
    }

    private openConflict(theirs: RemoteSong, mine: string, baseVersion: number, origin: ConflictState['origin']): void {
        this.conflict.set({
            songId: theirs.id,
            title: theirs.title || defaultTitle(),
            mine,
            theirs,
            baseVersion,
            origin,
        });
    }

    private checkLiveConflict(): void {
        const e = this.editing();
        if (!e || this.conflict()) {
            return;
        }
        const song = this.remoteSongs().find((s) => s.id === e.songId);
        if (song && !song.pending && song.updatedBy !== this.uid && isConflict(e.base, song.version) && song.source !== e.draft) {
            this.openConflict(song, e.draft, e.base, 'live');
        }
    }

    // --- conflicts and recovery ----------------------------------------------

    /** Opens the conflict dialog for a recovered draft. */
    public openRecovered(songId: string): void {
        const found = this.recovered().find((c) => c.songId === songId);
        if (found) {
            this.conflict.set(found);
        }
    }

    /** "Keep mine": saves my text on top of the latest remote version. */
    public keepMine(): void {
        const c = this.conflict();
        if (!c) {
            return;
        }
        const latest = this.remoteSongs().find((s) => s.id === c.songId) ?? c.theirs;
        this.finishConflict(c.songId);
        if (this.editing()?.songId === c.songId) {
            this.editing.update((e) => e && {...e, base: latest.version, draft: c.mine});
        }
        this.write(latest, c.mine, latest.version);
    }

    /** "Take theirs": discards my text. */
    public takeTheirs(): void {
        const c = this.conflict();
        if (!c) {
            return;
        }
        this.discardDraft(c.songId);
        this.finishConflict(c.songId);
    }

    /** Closes the dialog but keeps the draft (e.g. to decide later). */
    public dismissConflict(): void {
        this.conflict.set(null);
    }

    private finishConflict(songId: string): void {
        this.conflict.set(null);
        this.recovered.update((list) => list.filter((c) => c.songId !== songId));
    }

    /** After pending writes are flushed, drafts that differ from the server become conflicts to resolve. */
    private async recoverDrafts(): Promise<void> {
        if (this.recoveryStarted) {
            return;
        }
        this.recoveryStarted = true;
        try {
            await this.deps.store.waitForPendingWrites();
        } catch {
            return;
        }
        if (this.stopped) {
            return;
        }
        const found: Array<ConflictState> = [];
        for (const draft of this.deps.drafts.list(this.libraryId)) {
            const remote = this.remoteSongs().find((s) => s.id === draft.songId);
            if (classifyDraft(draft, remote) !== 'recover' || !remote) {
                this.deps.drafts.clear(this.libraryId, draft.songId);
                continue;
            }
            found.push({
                songId: draft.songId,
                title: remote.title || defaultTitle(),
                mine: draft.source,
                theirs: remote,
                baseVersion: draft.baseVersion,
                origin: 'recovered',
            });
        }
        this.recovered.set(found);
    }

    // --- playlists -----------------------------------------------------------

    public createPlaylist(name: string, songIds: Array<string> = []): string | null {
        const id = this.deps.newId();
        const ok = this.fire(() => planCreatePlaylist({libraryId: this.libraryId, id, name, uid: this.uid, songIds}));
        return ok ? id : null;
    }

    public savePlaylist(next: Playlist): void {
        const remote = this.remotePlaylists().find((p) => p.id === next.id);
        if (!remote) {
            return;
        }
        this.fire(() =>
            planUpdatePlaylist({
                libraryId: this.libraryId,
                id: next.id,
                name: next.name,
                songIds: next.songIds,
                baseVersion: remote.version,
                uid: this.uid,
            }),
        );
    }

    public deletePlaylist(id: string): void {
        const remote = this.remotePlaylists().find((p) => p.id === id);
        if (!remote) {
            return;
        }
        this.fire(() =>
            planUpdatePlaylist({
                libraryId: this.libraryId,
                id,
                name: remote.name,
                songIds: remote.songIds,
                baseVersion: remote.version,
                uid: this.uid,
                deleted: true,
            }),
        );
    }

    // --- upload, invites, members --------------------------------------------

    /**
     * Uploads local songs, skipping exact duplicates (same title and source). `ids` is aligned with
     * the input: the id of the new song, or of the identical song that already existed.
     */
    public async uploadSongs(
        songs: Array<{title: string; source: string}>,
    ): Promise<{uploaded: number; skipped: number; queued: number; ids: Array<string>}> {
        const candidates = songs.map((s) => ({
            source: s.source,
            title: describeSong(s.source, s.title).title,
        }));
        const existing = this.remoteSongs();
        const fresh = dedupeForUpload(candidates, existing);
        const idOf = new Map<string, string>();
        const keyOf = (s: {title: string; source: string}) => `${s.title}\u0000${s.source}`;
        for (const s of existing) {
            idOf.set(keyOf(s), s.id);
        }
        const freshIds = fresh.map((s) => {
            const id = this.deps.newId();
            idOf.set(keyOf(s), id);
            return id;
        });
        const batches = planUpload({
            libraryId: this.libraryId,
            uid: this.uid,
            songs: fresh.map((s, i) => ({
                id: freshIds[i] as string,
                source: s.source,
                fallbackTitle: s.title,
            })),
            chunkSize: UploadChunk,
        });
        let queued = 0;
        for (const [i, batch] of batches.entries()) {
            let acknowledged: boolean;
            try {
                acknowledged = await this.commitWithin(batch);
            } catch (e) {
                throw new Error(uploadMessageOf(e), {cause: e});
            }
            if (!acknowledged) {
                queued += Math.min(UploadChunk, fresh.length - i * UploadChunk);
            }
        }
        return {
            uploaded: fresh.length,
            skipped: songs.length - fresh.length,
            queued,
            ids: candidates.map((c) => idOf.get(keyOf(c)) as string),
        };
    }

    /**
     * Commits a batch and waits for the server; resolves false when there is no acknowledgement in
     * time (offline: the write stays queued, a late rejection is reported through `error`).
     */
    private async commitWithin(ops: Array<WriteOp>): Promise<boolean> {
        const commit = this.deps.store.commit(ops);
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<false>((resolve) => {
            timer = setTimeout(() => resolve(false), this.deps.ackTimeoutMs ?? DefaultAckTimeoutMs);
        });
        try {
            const acknowledged = await Promise.race([commit.then(() => true as const), timeout]);
            if (!acknowledged) {
                commit.catch((e: unknown) => this.error.set(t('importFailed', {reason: uploadMessageOf(e)})));
            }
            return acknowledged;
        } finally {
            clearTimeout(timer);
        }
    }

    public async createInvite(): Promise<CreatedInvite> {
        const code = generateInviteCode();
        const expiresAtMs = inviteExpiry((this.deps.now ?? Date.now)());
        await this.deps.store.commit(planCreateInvite({code, libraryId: this.libraryId, uid: this.uid, expiresAtMs}));
        const {origin, base} = this.deps.location();
        const invite = {code, link: inviteLink(origin, base, code), expiresAtMs};
        this.invites.update((list) => [...list, invite]);
        return invite;
    }

    public async revokeInvite(code: string): Promise<void> {
        await this.deps.store.commit(planRevokeInvite(code));
        this.invites.update((list) => list.filter((i) => i.code !== code));
    }

    /** Owner removes a member. */
    public async removeMember(uid: string): Promise<void> {
        await this.deps.store.commit(planRemoveMember(this.libraryId, uid));
    }

    /** The current user leaves the library. */
    public async leave(): Promise<void> {
        await this.deps.store.commit(planRemoveMember(this.libraryId, this.uid));
    }

    // --- internals -----------------------------------------------------------

    /** Plans and sends a write without waiting for the server; failures set `error`. */
    private fire(plan: () => Array<WriteOp>): boolean {
        let ops: Array<WriteOp>;
        try {
            ops = plan();
        } catch (e) {
            this.error.set(messageOf(e));
            return false;
        }
        this.deps.store.commit(ops).catch((e: unknown) => this.error.set(messageOf(e)));
        return true;
    }
}
