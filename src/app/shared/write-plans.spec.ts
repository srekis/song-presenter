import {
    PlanError,
    planCreateInvite,
    planCreateLibrary,
    planCreatePlaylist,
    planCreateSong,
    planJoin,
    planLeadSession,
    planRemoveMember,
    planRevokeInvite,
    planStopSession,
    planUpdatePlaylist,
    planUpdateSong,
    planUpload,
    ServerTimestamp,
    type WriteOp,
} from './write-plans';

const paths = (ops: Array<WriteOp>) => ops.map((o) => `${o.type} ${o.path}`);
const data = (op: WriteOp | undefined) => (op?.type === 'set' ? op.data : undefined);

describe('write plans', () => {
    it('creates a library with owner membership and mirror in one batch', () => {
        const ops = planCreateLibrary({
            libraryId: 'L9',
            name: '  Kapela  ',
            uid: 'u1',
            displayName: 'Pepa',
        });
        expect(paths(ops)).toEqual(['set libraries/L9', 'set libraries/L9/members/u1', 'set users/u1/memberships/L9']);
        expect(data(ops[0])).toEqual({name: 'Kapela', ownerUid: 'u1', createdAt: ServerTimestamp});
        expect(data(ops[1])).toEqual({
            role: 'owner',
            displayName: 'Pepa',
            joinedAt: ServerTimestamp,
        });
        expect(data(ops[2])).toEqual({libraryId: 'L9', name: 'Kapela', role: 'owner'});
    });

    it('joins as editor with the invite code and a placeholder mirror name', () => {
        const ops = planJoin({libraryId: 'L9', uid: 'u2', displayName: 'Jana', inviteCode: 'CODE'});
        expect(paths(ops)).toEqual(['set libraries/L9/members/u2', 'set users/u2/memberships/L9']);
        expect(data(ops[0])).toMatchObject({role: 'editor', inviteCode: 'CODE', displayName: 'Jana'});
        expect(data(ops[1])).toEqual({libraryId: 'L9', name: 'Sdílená knihovna', role: 'editor'});
    });

    it('creates a song as version 1 with revision 1 and title derived from the source', () => {
        const ops = planCreateSong({
            libraryId: 'L1',
            id: 's5',
            uid: 'u1',
            source: '{title: Ave}\n{subtitle: Schubert}\n[C]a',
        });
        expect(paths(ops)).toEqual(['set libraries/L1/songs/s5', 'set libraries/L1/songs/s5/revisions/1']);
        expect(data(ops[0])).toEqual({
            source: '{title: Ave}\n{subtitle: Schubert}\n[C]a',
            title: 'Ave',
            subtitle: 'Schubert',
            version: 1,
            updatedAt: ServerTimestamp,
            updatedBy: 'u1',
            deleted: false,
        });
        expect(data(ops[1])).toEqual({
            source: '{title: Ave}\n{subtitle: Schubert}\n[C]a',
            version: 1,
            updatedAt: ServerTimestamp,
            updatedBy: 'u1',
        });
    });

    it('updates on top of the base version with a revision whose id is the new version', () => {
        const ops = planUpdateSong({
            libraryId: 'L1',
            id: 's5',
            uid: 'u3',
            source: '{title: B}',
            baseVersion: 6,
        });
        expect(paths(ops)).toEqual(['set libraries/L1/songs/s5', 'set libraries/L1/songs/s5/revisions/7']);
        expect(data(ops[0])).toMatchObject({version: 7, deleted: false, title: 'B', updatedBy: 'u3'});
        expect(data(ops[1])).toMatchObject({version: 7});
    });

    it('soft deletes as a new version', () => {
        const ops = planUpdateSong({
            libraryId: 'L1',
            id: 's5',
            uid: 'u1',
            source: 'x',
            baseVersion: 2,
            deleted: true,
        });
        expect(data(ops[0])).toMatchObject({version: 3, deleted: true});
    });

    it('creates, updates and soft deletes playlists without revisions', () => {
        const create = planCreatePlaylist({libraryId: 'L1', id: 'p1', name: ' Mše ', uid: 'u1'});
        expect(paths(create)).toEqual(['set libraries/L1/playlists/p1']);
        expect(data(create[0])).toMatchObject({name: 'Mše', songIds: [], version: 1, deleted: false});
        const withSongs = planCreatePlaylist({
            libraryId: 'L1',
            id: 'p2',
            name: 'Sada',
            uid: 'u1',
            songIds: ['x', 'y', 'z'],
        });
        expect(data(withSongs[0])).toMatchObject({songIds: ['x', 'y', 'z'], version: 1});
        const update = planUpdatePlaylist({
            libraryId: 'L1',
            id: 'p1',
            name: 'Mše',
            songIds: ['a', 'b'],
            baseVersion: 4,
            uid: 'u1',
        });
        expect(data(update[0])).toMatchObject({songIds: ['a', 'b'], version: 5, deleted: false});
        const del = planUpdatePlaylist({
            libraryId: 'L1',
            id: 'p1',
            name: 'Mše',
            songIds: [],
            baseVersion: 5,
            uid: 'u1',
            deleted: true,
        });
        expect(data(del[0])).toMatchObject({version: 6, deleted: true});
    });

    it('plans invite creation (with expiry timestamp) and revocation', () => {
        const [create] = planCreateInvite({
            code: 'C0DE',
            libraryId: 'L1',
            uid: 'u1',
            expiresAtMs: 123_456,
        });
        expect(create).toEqual({
            type: 'set',
            path: 'invites/C0DE',
            data: {libraryId: 'L1', createdBy: 'u1', expiresAt: {$timestamp: 123_456}},
        });
        expect(planRevokeInvite('C0DE')).toEqual([{type: 'delete', path: 'invites/C0DE'}]);
    });

    it('removes a member together with their mirror', () => {
        expect(paths(planRemoveMember('L1', 'u7'))).toEqual(['delete libraries/L1/members/u7', 'delete users/u7/memberships/L1']);
    });

    it('plans a live session lead/update and stop', () => {
        const lead = planLeadSession({
            libraryId: 'L1',
            sessionId: 'main',
            uid: 'u1',
            displayName: 'Pepa',
            state: {songId: 's1', playlistId: 'p1', transpose: 2},
        });
        expect(paths(lead)).toEqual(['set libraries/L1/sessions/main']);
        expect(data(lead[0])).toMatchObject({
            leaderUid: 'u1',
            leaderName: 'Pepa',
            songId: 's1',
            playlistId: 'p1',
            transpose: 2,
            active: true,
            updatedAt: ServerTimestamp,
        });

        const stop = planStopSession({libraryId: 'L1', sessionId: 'main'});
        expect(data(stop[0])).toMatchObject({active: false, songId: null, leaderUid: ''});
    });

    it('splits an upload into batches of at most chunkSize songs (2 writes each)', () => {
        const songs = Array.from({length: 5}, (_, i) => ({id: `s${i}`, source: `{title: P${i}}`}));
        const batches = planUpload({libraryId: 'L1', uid: 'u1', songs, chunkSize: 2});
        expect(batches.map((b) => b.length)).toEqual([4, 4, 2]);
        expect(batches[2]?.[0]?.path).toBe('libraries/L1/songs/s4');
    });

    it('rejects oversized sources, blank names and too long playlists', () => {
        expect(() => planCreateSong({libraryId: 'L', id: 's', uid: 'u', source: 'x'.repeat(100_001)})).toThrow(PlanError);
        expect(() => planCreateLibrary({libraryId: 'L', name: '  ', uid: 'u', displayName: 'n'})).toThrow(PlanError);
        expect(() =>
            planUpdatePlaylist({
                libraryId: 'L',
                id: 'p',
                name: 'n',
                songIds: Array.from({length: 501}, (_, i) => `${i}`),
                baseVersion: 1,
                uid: 'u',
            }),
        ).toThrow(PlanError);
    });

    it('truncates long titles and names to the rule limits', () => {
        const ops = planCreateSong({
            libraryId: 'L',
            id: 's',
            uid: 'u',
            source: `{title: ${'T'.repeat(250)}}`,
        });
        expect(data(ops[0])?.['title']).toHaveLength(200);
        const lib = planCreateLibrary({
            libraryId: 'L',
            name: 'N'.repeat(130),
            uid: 'u',
            displayName: 'D'.repeat(130),
        });
        expect(data(lib[0])?.['name']).toHaveLength(100);
        expect(data(lib[1])?.['displayName']).toHaveLength(100);
    });
});
