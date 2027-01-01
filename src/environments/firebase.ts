/**
 * Public Firebase web config (not a secret; access is protected by the Firestore security rules).
 * `authDomain` equals the Firebase Hosting domain the app is served from (same origin keeps the iOS PWA
 * sign-in redirect result from being lost, see ADR 0004).
 */
export const firebaseConfig = {
    apiKey: 'AIzaSyCrwUh2QPUhRw0hw7kiFAE_EwyG44Ucsk4',
    authDomain: 'song-presenter.web.app',
    projectId: 'song-presenter',
    storageBucket: 'song-presenter.firebasestorage.app',
    messagingSenderId: '904920665692',
    appId: '1:904920665692:web:b1ba1fe8d18c8a6d636099',
};
