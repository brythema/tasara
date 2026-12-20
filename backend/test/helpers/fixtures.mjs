import { initialiseEconomy } from '../../src/server/economy/supply-service.mjs';
import { newWalletDoc } from '../../src/server/economy/store.mjs';

let uuidCounter = 0;
export function newKey() {
  uuidCounter += 1;
  return `00000000-0000-4000-8000-${String(uuidCounter).padStart(12, '0')}`;
}

const stamp = () => new Date('2026-12-01T00:00:00Z');

/* Seeds a profile the way registration does: the user and role records, plus an empty wallet for
   buyers and sellers (administrators share the treasury instead). */
export async function seedMember(db, { uid, role, accountNumber, name, sellerStatus = 'approved' }) {
  const base = { name, email: `${uid}@example.test`, accountNumber, createdAt: stamp() };
  await db.collection('users').doc(uid).set({ ...base, role });
  if (role === 'buyer') await db.collection('buyers').doc(uid).set(base);
  if (role === 'seller') await db.collection('sellers').doc(uid).set({ ...base, status: sellerStatus, businessName: `${name} Ltd`, governmentIdPath: '' });
  if (role !== 'admin') await db.collection('wallets').doc(uid).set(newWalletDoc({ ownerUid: uid, accountNumber }));
}

/* A set-up economy (10,000 Omni in the treasury) with one admin, two buyers and one approved seller. */
export async function buildEconomy(db) {
  const people = {
    admin: { uid: 'admin_uid_001', role: 'admin', accountNumber: 'AADMIN01', name: 'Ada Admin' },
    buyer: { uid: 'buyer_uid_001', role: 'buyer', accountNumber: 'BBUYER01', name: 'Bola Buyer' },
    buyer2: { uid: 'buyer_uid_002', role: 'buyer', accountNumber: 'BBUYER02', name: 'Chidi Buyer' },
    seller: { uid: 'seller_uid_001', role: 'seller', accountNumber: 'SSELLER1', name: 'Sade Seller' }
  };
  for (const person of Object.values(people)) await seedMember(db, person);
  await initialiseEconomy({ db });
  return people;
}
