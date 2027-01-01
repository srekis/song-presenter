/** A song as shown in the UI (demo songs and user songs merged). */
export interface SongEntry {
    id: string;
    /** Derived from the source (`{title:}`). */
    title: string;
    /** Derived from the source (`{subtitle:}`). */
    subtitle?: string;
    /** Raw `.spt` source. */
    source: string;
    /** True when the song ships with the app (possibly overridden by the user). */
    demo: boolean;
}

/** A song record persisted in IndexedDB: a user song, a demo override or a hidden-demo tombstone. */
export interface StoredSong {
    id: string;
    /** Cached title, re-derived on every save; used as fallback when the source has no `{title:}`. */
    title: string;
    source: string;
    hidden?: boolean;
}

export interface Playlist {
    id: string;
    name: string;
    songIds: Array<string>;
}
