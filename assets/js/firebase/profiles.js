import { doc, onSnapshot } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';
import { COLLECTIONS } from './constants.js';

export function observeSeller({ db, uid }, callback, onError) {
  return onSnapshot(
    doc(db, COLLECTIONS.SELLERS, uid),
    snapshot => callback(snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null),
    error => onError?.(error)
  );
}
