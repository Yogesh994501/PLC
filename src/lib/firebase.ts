import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import firebaseConfigJson from '../../firebase-applet-config.json';

const metaEnv =
  typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : undefined;

const firebaseConfig = {
  ...firebaseConfigJson,
  ...(metaEnv?.VITE_FIREBASE_API_KEY ? { apiKey: metaEnv.VITE_FIREBASE_API_KEY } : {}),
  ...(metaEnv?.VITE_FIREBASE_AUTH_DOMAIN ? { authDomain: metaEnv.VITE_FIREBASE_AUTH_DOMAIN } : {}),
  ...(metaEnv?.VITE_FIREBASE_PROJECT_ID ? { projectId: metaEnv.VITE_FIREBASE_PROJECT_ID } : {}),
  ...(metaEnv?.VITE_FIREBASE_STORAGE_BUCKET
    ? { storageBucket: metaEnv.VITE_FIREBASE_STORAGE_BUCKET }
    : {}),
  ...(metaEnv?.VITE_FIREBASE_MESSAGING_SENDER_ID
    ? { messagingSenderId: metaEnv.VITE_FIREBASE_MESSAGING_SENDER_ID }
    : {}),
  ...(metaEnv?.VITE_FIREBASE_APP_ID ? { appId: metaEnv.VITE_FIREBASE_APP_ID } : {}),
};

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
