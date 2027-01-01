import {type FirebaseApp, getApp, getApps, initializeApp} from 'firebase/app';
import {firebaseConfig} from '../../environments/firebase';

/** Initializes the Firebase app once; imported only from lazily loaded modules. */
export function firebaseApp(): FirebaseApp {
    return getApps().length ? getApp() : initializeApp(firebaseConfig);
}
