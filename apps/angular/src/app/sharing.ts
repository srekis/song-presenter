import { effect, inject, Injectable, InjectionToken, signal, untracked } from '@angular/core';
import { AuthService } from './auth';
import { Library } from './library';
import { parseInvite } from './shared/invite';
import { isWriteRejection } from './shared/conflict';
import { DraftStore } from './shared/drafts';
import { SharedSession } from './shared/shared-session';
import {
  RemoteMembership,
  SHARED_STORE_FACTORY,
  SharedStore,
  Unsubscribe,
} from './shared/shared-store';
import { PlanError, planCreateLibrary, planJoin, Role } from './shared/write-plans';

export const DRAFT_STORE = new InjectionToken<DraftStore>('DRAFT_STORE', {
  providedIn: 'root',
  factory: () => new DraftStore(localStorage),
});

const ACTIVE_KEY = 'sp.activeLibrary';
const JOIN_KEY = 'sp.joinCode';
const SIGNED_IN_KEY = 'sp.signedIn';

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

function newId(): string {
  return crypto.randomUUID();
}

function basePath(): string {
  return new URL(document.baseURI).pathname;
}

/** Owns the shared-library state: memberships, the active library choice, create and join flows. */
@Injectable({ providedIn: 'root' })
export class Sharing {
  private readonly auth = inject(AuthService);
  private readonly library = inject(Library);
  private readonly storeFactory = inject(SHARED_STORE_FACTORY);
  private readonly drafts = inject(DRAFT_STORE);

  readonly memberships = signal<RemoteMembership[]>([]);
  private readonly names = signal<Record<string, string>>({});
  readonly libraries = signal<LibraryRef[]>([]);
  /** Chosen library id (persisted); null = local. */
  readonly activeId = signal<string | null>(localStorage.getItem(ACTIVE_KEY));
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly join = signal<JoinState | null>(null);
  readonly sharingOpen = signal(false);

  private store?: Promise<SharedStore>;
  private membershipsLoaded = false;
  private stops: Unsubscribe[] = [];
  private nameStops = new Map<string, Unsubscribe>();
  private activeUid: string | null | undefined;

  constructor() {
    effect(() => {
      const user = this.auth.user();
      const resolved = this.auth.resolved();
      untracked(() => this.onAuth(user?.uid ?? null, resolved));
    });
  }

  /** Call once at startup, after `auth.start()`. */
  init(): void {
    if (this.activeId() && localStorage.getItem(SIGNED_IN_KEY) === '1') {
      this.library.connecting.set(true);
    }
    window.addEventListener('hashchange', () => this.readHash());
    this.readHash();
    const stored = sessionStorage.getItem(JOIN_KEY);
    if (stored && !this.join()) this.beginJoin(stored);
  }

  switchTo(id: string | null): void {
    this.activeId.set(id);
    if (id) localStorage.setItem(ACTIVE_KEY, id);
    else localStorage.removeItem(ACTIVE_KEY);
    this.reconcile();
  }

  async createLibrary(name: string): Promise<void> {
    const user = this.auth.user();
    if (!user) return;
    await this.run(async () => {
      const store = await this.getStore();
      const libraryId = newId();
      await store.commit(
        planCreateLibrary({ libraryId, name, uid: user.uid, displayName: user.displayName }),
      );
      this.switchTo(libraryId);
    });
  }

  async leave(): Promise<void> {
    const session = this.library.session();
    if (!session) return;
    await this.run(async () => {
      await session.leave();
      this.switchTo(null);
    });
  }

  async uploadLocalSongs(ids: string[]): Promise<{ uploaded: number; skipped: number } | null> {
    const session = this.library.session();
    if (!session) return null;
    const wanted = new Set(ids);
    let result: { uploaded: number; skipped: number } | null = null;
    await this.run(async () => {
      const { uploaded, skipped } = await session.uploadSongs(
        this.library.localUserSongs().filter((s) => wanted.has(s.id)),
      );
      result = { uploaded, skipped };
    });
    return result;
  }

  // --- join flow -----------------------------------------------------------

  /** Starts joining by invite code (from `#/join/CODE`); kept across a sign-in redirect. */
  beginJoin(code: string): void {
    sessionStorage.setItem(JOIN_KEY, code);
    this.join.set({ code, phase: 'loading' });
    this.advanceJoin();
  }

  cancelJoin(): void {
    this.finishJoin();
  }

  async confirmJoin(): Promise<void> {
    const state = this.join();
    const user = this.auth.user();
    if (state?.phase !== 'confirm' || !state.libraryId || !user) return;
    this.join.set({ ...state, phase: 'joining' });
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
      const message = isWriteRejection(e)
        ? 'Připojení se nezdařilo: pozvánka je neplatná nebo vypršela.'
        : 'Připojení se nezdařilo. Zkontrolujte připojení k internetu.';
      this.join.set({ ...state, phase: 'error', message });
    }
  }

  private readHash(): void {
    const code = parseInvite(location.hash);
    if (code) this.beginJoin(code);
  }

  private finishJoin(): void {
    sessionStorage.removeItem(JOIN_KEY);
    this.join.set(null);
    if (location.hash.includes('join/')) {
      history.replaceState(null, '', location.pathname + location.search);
    }
  }

  /** Moves the join flow forward depending on the sign-in state. */
  private advanceJoin(): void {
    const state = this.join();
    if (!state || (state.phase !== 'loading' && state.phase !== 'needs-signin')) return;
    if (!this.auth.resolved()) return;
    if (!this.auth.user()) {
      this.join.set({ code: state.code, phase: 'needs-signin' });
      return;
    }
    this.join.set({ code: state.code, phase: 'loading' });
    void this.loadInvite(state.code);
  }

  private async loadInvite(code: string): Promise<void> {
    const fail = (message: string) => this.join.set({ code, phase: 'error', message });
    try {
      const invite = await (await this.getStore()).getInvite(code);
      if (!invite) return fail('Pozvánka neexistuje nebo byla zrušena.');
      if (invite.expiresAtMs !== null && invite.expiresAtMs < Date.now()) {
        return fail('Pozvánka vypršela.');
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
      fail(
        isWriteRejection(e)
          ? 'Pozvánku nelze ověřit: nemáte oprávnění.'
          : 'Pozvánku se nepodařilo načíst. Zkontrolujte připojení k internetu.',
      );
    }
  }

  // --- auth, memberships, active library -------------------------------------

  private onAuth(uid: string | null, resolved: boolean): void {
    if (uid !== this.activeUid) {
      this.activeUid = uid;
      this.teardown();
      if (!uid) {
        if (this.library.session()) this.library.useSession(null);
        this.libraries.set([]);
        this.memberships.set([]);
      } else {
        this.watchMemberships(uid);
      }
    }
    if (resolved) {
      if (!uid) this.reconcile();
      this.advanceJoin();
    }
  }

  private watchMemberships(uid: string): void {
    this.membershipsLoaded = false;
    void this.getStore().then(
      (store) => {
        if (this.activeUid !== uid) return;
        this.stops.push(
          store.watchMemberships(
            uid,
            (list) => {
              this.membershipsLoaded = true;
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
    for (const stop of this.stops.splice(0)) stop();
    for (const stop of this.nameStops.values()) stop();
    this.nameStops.clear();
    this.names.set({});
  }

  private watchNames(store: SharedStore, list: RemoteMembership[]): void {
    for (const m of list) {
      if (this.nameStops.has(m.libraryId)) continue;
      this.nameStops.set(
        m.libraryId,
        store.watchLibrary(
          m.libraryId,
          (name) => {
            if (name) this.names.update((n) => ({ ...n, [m.libraryId]: name }));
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
        .map((m) => ({ id: m.libraryId, name: names[m.libraryId] || m.name, role: m.role }))
        .sort((a, b) => a.name.localeCompare(b.name, 'cs')),
    );
  }

  /** Makes the connected library match the chosen one. */
  private reconcile(): void {
    const id = this.activeId();
    const user = this.auth.user();
    const current = this.library.session();
    if (!id) {
      if (current) this.library.useSession(null);
      this.library.connecting.set(false);
      return;
    }
    if (current?.libraryId === id) return;
    const ref = this.libraries().find((l) => l.id === id);
    if (!ref || !user) {
      // Not (yet) known as a membership: stay local once memberships are known.
      if (this.membershipsLoaded || this.auth.resolved()) {
        if (current) this.library.useSession(null);
        this.library.connecting.set(false);
      }
      return;
    }
    void this.openSession(ref, user.uid, user.displayName);
  }

  private async openSession(ref: LibraryRef, uid: string, displayName: string): Promise<void> {
    const store = await this.getStore();
    if (this.activeId() !== ref.id || this.library.session()?.libraryId === ref.id) return;
    const session = new SharedSession({
      store,
      libraryId: ref.id,
      initialName: ref.name,
      uid,
      displayName,
      drafts: this.drafts,
      newId,
      location: () => ({ origin: location.origin, base: basePath() }),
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
      this.error.set(
        e instanceof PlanError
          ? e.message
          : isWriteRejection(e)
            ? 'Na tuto akci nemáte oprávnění.'
            : 'Operace se nezdařila. Zkontrolujte připojení k internetu.',
      );
    } finally {
      this.busy.set(false);
    }
  }
}
