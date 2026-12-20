import {
  collection,
  documentId,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  startAfter
} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';
import { COLLECTIONS, SELLER_STATUSES } from './constants.js';

const REGISTER_PAGE_SIZE = 100;
const registerQuery = (db, name, pageSize, cursor = null) => {
  const constraints = [
    orderBy('createdAt', 'desc'),
    orderBy(documentId(), 'desc'),
    ...(cursor ? [startAfter(cursor)] : []),
    limit(pageSize + 1)
  ];
  return query(collection(db, name), ...constraints);
};

function pageFromSnapshot(snapshot, pageSize) {
  const pageDocs = snapshot.docs.slice(0, pageSize);
  return {
    records: pageDocs.map(item => ({ id: item.id, ...item.data() })),
    cursor: pageDocs.length ? pageDocs[pageDocs.length - 1] : null,
    hasMore: snapshot.docs.length > pageSize
  };
}

function observeRegister({ db, collectionName, pageSize }, callback, onError) {
  let initialSnapshot = true;
  return onSnapshot(registerQuery(db, collectionName, pageSize), snapshot => {
    const page = pageFromSnapshot(snapshot, pageSize);
    callback(page.records, {
      initial: initialSnapshot,
      cursor: page.cursor,
      hasMore: page.hasMore
    });
    initialSnapshot = false;
  }, error => onError?.(error));
}

export function observeBuyers({ db, pageSize = REGISTER_PAGE_SIZE }, callback, onError) {
  return observeRegister({ db, collectionName: COLLECTIONS.BUYERS, pageSize }, callback, onError);
}

export function observeSellers({ db, pageSize = REGISTER_PAGE_SIZE }, callback, onError) {
  return observeRegister({ db, collectionName: COLLECTIONS.SELLERS, pageSize }, callback, onError);
}

async function loadRegisterPage({ db, collectionName, cursor, pageSize = REGISTER_PAGE_SIZE }) {
  if (!cursor) return { records: [], cursor: null, hasMore: false };
  const snapshot = await getDocs(registerQuery(db, collectionName, pageSize, cursor));
  return pageFromSnapshot(snapshot, pageSize);
}

export function loadMoreBuyers({ db, cursor, pageSize = REGISTER_PAGE_SIZE }) {
  return loadRegisterPage({ db, collectionName: COLLECTIONS.BUYERS, cursor, pageSize });
}

export function loadMoreSellers({ db, cursor, pageSize = REGISTER_PAGE_SIZE }) {
  return loadRegisterPage({ db, collectionName: COLLECTIONS.SELLERS, cursor, pageSize });
}

/** Seller decisions must pass through the server-authorised admin route. This
 * route updates status, writes the audit record and queues the email atomically. */
export async function decideSeller({ auth, uid, status, reviewerUid, reviewNote = '' }) {
  if (![SELLER_STATUSES.APPROVED, SELLER_STATUSES.REJECTED].includes(status)) throw new Error('Invalid seller decision.');
  const user = auth?.currentUser;
  if (!user || !reviewerUid || user.uid !== reviewerUid) throw new Error('Administrator identity is missing. Please sign in again.');
  const token = await user.getIdToken();
  const response = await fetch('/api/v1/admin-seller-decision', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ uid, status, reviewNote: String(reviewNote).trim() })
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error?.message || 'The seller decision could not be saved.');
  return payload;
}
