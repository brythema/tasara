/* Single Vercel Function for the administrator API.
   Individual route implementations remain in api/_handlers so Vercel does
   not count them as separate functions. This dispatcher deliberately does
   not duplicate authentication, rate limiting, method checks or error
   handling: it forwards the original request/response to the existing route
   handler for the selected action. */

import adminAllocations from '../../_handlers/admin-allocations.js';
import adminAudit from '../../_handlers/admin-audit.js';
import adminBlockAccount from '../../_handlers/admin-block-account.js';
import adminIncreaseSupply from '../../_handlers/admin-increase-supply.js';
import adminReverse from '../../_handlers/admin-reverse.js';
import adminSellerDecision from '../../_handlers/admin-seller-decision.js';
import adminSupply from '../../_handlers/admin-supply.js';
import adminTransactions from '../../_handlers/admin-transactions.js';
import adminWalletLookup from '../../_handlers/admin-wallet-lookup.js';
import adminWalletStatus from '../../_handlers/admin-wallet-status.js';
import { newRequestId, sendJson } from '../../_lib/http.js';

export const ADMIN_ACTIONS = Object.freeze({
  'allocations': adminAllocations,
  'audit': adminAudit,
  'block-account': adminBlockAccount,
  'increase-supply': adminIncreaseSupply,
  'reverse': adminReverse,
  'seller-decision': adminSellerDecision,
  'supply': adminSupply,
  'transactions': adminTransactions,
  'wallet-lookup': adminWalletLookup,
  'wallet-status': adminWalletStatus
});

function getAction(req) {
  // The path is authoritative. This supports both the rewritten dispatcher
  // path and a platform request object that still exposes the legacy path;
  // it also prevents a query-string `action` from overriding the URL route.
  try {
    const pathname = new URL(req?.url || '/', 'http://localhost').pathname;
    const match = pathname.match(/^\/api\/v1\/admin\/([^/]+)\/?$/);
    if (match) return decodeURIComponent(match[1]);

    const legacyMatch = pathname.match(/^\/api\/v1\/admin-([a-z-]+)\/?$/);
    if (legacyMatch) return legacyMatch[1];
  } catch {
    // Fall through to route metadata if a platform supplies an unusual URL.
  }

  // Dynamic route metadata and query parameters are intentionally ignored.
  // Only a recognised pathname may select an administrator handler.
  return '';
}

export function createAdminDispatcher(routes = ADMIN_ACTIONS) {
  return async function dispatchAdminRequest(req, res) {
    const action = getAction(req);
    const route = Object.prototype.hasOwnProperty.call(routes, action) ? routes[action] : null;

    if (typeof route !== 'function') {
      const requestId = newRequestId();
      sendJson(res, 404, {
        error: {
          code: 'NOT_FOUND',
          message: 'The requested administrator action does not exist.',
          requestId
        }
      }, { requestId });
      return;
    }

    // Each handler owns its admin check, method check, validation and error contract.
    return route(req, res);
  };
}

export default createAdminDispatcher();
