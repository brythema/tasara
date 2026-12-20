import { getApps, initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

/* Central Firebase Admin initialisation for TASARA.

   Deployment credentials (Vercel functions):
   - FIREBASE_SERVICE_ACCOUNT_JSON — the full service-account JSON as one
     server-only environment variable; never shipped to the browser or Git.
   - FIREBASE_PROJECT_ID — the expected project ID, set explicitly so a
     misconfigured environment fails loudly instead of writing to the wrong
     project.

   Local development:
   - GOOGLE_APPLICATION_CREDENTIALS / applicationDefault() ADC, or the same
     two variables above in a gitignored .env.local.
   - Against the Firebase emulators, set FIRESTORE_EMULATOR_HOST and
     FIREBASE_AUTH_EMULATOR_HOST; the Admin SDK honours both automatically.

   Warm instances are reused: initializeApp() runs only when no app exists.
   Nothing in this module logs or returns the credential material. */
function resolveServiceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw || !raw.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is set but is not valid JSON.');
  }
}

export function resolveProjectId({ serviceAccount } = {}) {
  return (
    process.env.FIREBASE_PROJECT_ID ||
    (serviceAccount && serviceAccount.project_id) ||
    undefined
  );
}

export function initializeTasaraAdmin({ serviceAccount, projectId } = {}) {
  if (getApps().length) return getApps()[0];

  const resolved = serviceAccount || resolveServiceAccount();
  const credential = resolved ? cert(resolved) : applicationDefault();
  const explicitProjectId = projectId || resolveProjectId({ serviceAccount: resolved });

  return initializeApp({
    credential,
    ...(explicitProjectId ? { projectId: explicitProjectId } : {})
  });
}

export function getAdminServices(options = {}) {
  const app = initializeTasaraAdmin(options);
  return Object.freeze({
    app,
    auth: getAuth(app),
    db: getFirestore(app)
  });
}

export { FieldValue };
