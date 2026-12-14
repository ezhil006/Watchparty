import { initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  OAuthProvider,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import {
  clearIndexedDbPersistence,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  type Firestore,
} from "firebase/firestore";

// Your web app's Firebase configuration (reads from .env via Vite, with watchparty-1f7d1 fallbacks)
const firebaseConfig = {
  apiKey:
    import.meta.env.VITE_FIREBASE_API_KEY ||
    "AIzaSyBDt-YKFXUFC6yJirfQOFY8WxhMguAMwiI",
  authDomain:
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ||
    "watchparty-1f7d1.firebaseapp.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "watchparty-1f7d1",
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ||
    "watchparty-1f7d1.firebasestorage.app",
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "958669757031",
  appId:
    import.meta.env.VITE_FIREBASE_APP_ID ||
    "1:958669757031:web:876bedbed412c187f9d2c2",
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || "G-MDWKJH2XWS",
};

// Initialize Firebase
export const app = initializeApp(firebaseConfig);

// Initialize Firebase Authentication
export const auth = getAuth(app);

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;

function initPersistentDb(): Firestore {
  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
      experimentalForceLongPolling: true,
    });
  } catch {
    return getFirestore(app);
  }
}

export let db: Firestore = initPersistentDb();

export const googleProvider = new GoogleAuthProvider();
export const appleProvider = new OAuthProvider("apple.com");

export interface AppUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
  provider: "Google" | "Apple" | "Email";
}

export function mapFirebaseUser(fbUser: User): AppUser {
  const providerId = fbUser.providerData[0]?.providerId || "password";
  const provider: AppUser["provider"] =
    providerId === "google.com"
      ? "Google"
      : providerId === "apple.com"
        ? "Apple"
        : "Email";
  const email = fbUser.email || "user@watchparty.local";
  const fallbackName = email.split("@")[0] || "Viewer";
  return {
    uid: fbUser.uid,
    email,
    displayName: fbUser.displayName?.trim() || fallbackName,
    photoURL: fbUser.photoURL || null,
    provider,
  };
}

export async function updateUserDisplayName(displayName: string): Promise<void> {
  if (auth.currentUser) {
    await updateProfile(auth.currentUser, { displayName });
  }
}

export async function clearLocalFirestoreCache(): Promise<void> {
  try {
    await terminate(db);
    await clearIndexedDbPersistence(db);
  } catch {
    // Ignore if another tab currently holds the IndexedDB lock
  } finally {
    db = initPersistentDb();
  }
}

export async function logout(): Promise<void> {
  await signOut(auth);
  await clearLocalFirestoreCache();
}

export function isFirebaseConfigured() {
  return (
    Boolean(firebaseConfig.apiKey) &&
    firebaseConfig.apiKey !== "YOUR_API_KEY" &&
    Boolean(firebaseConfig.appId) &&
    firebaseConfig.appId !== "YOUR_APP_ID"
  );
}
