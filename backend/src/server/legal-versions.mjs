/* SINGLE server-side source of truth for the published legal-document versions.

   The same three strings must also appear in two places that cannot import
   this module:
     - backend/firestore.rules            (hasCurrentLegalAcceptance)
     - assets/js/firebase/auth.js         (browser redirect gate)
   `npm run check` fails if any of the three copies disagrees with this file,
   so a policy bump cannot ship half-applied (which would lock every member
   out of their own data). To publish a new version: edit this file, then
   update the other two to match and deploy rules + app together. */
export const CURRENT_TERMS_VERSION = '2026-12-10';
export const CURRENT_PRIVACY_VERSION = '2026-12-07';
export const CURRENT_OMNI_POLICY_VERSION = '2026-12-10';
