// TASARA Firebase web configuration.
// The values live in firebase-config.json (same folder) and are fetched at
// runtime, keeping configuration data out of application code.
// Firebase web config values are identifiers, not service-account secrets —
// access control is enforced by Firestore security rules and the project's
// authorized domains. Government-ID documents use private Vercel Blob storage.
let config = {};

try {
  const response = await fetch(new URL('./firebase-config.json', import.meta.url));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  config = await response.json();
} catch (error) {
  console.warn('Firebase web configuration could not be loaded:', error.message);
}

export const firebaseConfig = Object.freeze(config);

export const BUYER_TELEGRAM_URL = 'https://t.me/+M-99MJ2dLwk3Yjg0';
export const SELLER_TELEGRAM_URL = 'https://t.me/+_2-rJSa02_kyNGJk';

const REQUIRED_KEYS = ['apiKey', 'authDomain', 'projectId', 'messagingSenderId', 'appId'];

export function isFirebaseConfigured() {
  return REQUIRED_KEYS.every(key => {
    const value = firebaseConfig[key];
    return typeof value === 'string' && value.trim() && !value.includes('YOUR_FIREBASE_');
  });
}
