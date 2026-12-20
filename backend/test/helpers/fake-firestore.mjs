/* Minimal in-memory Firestore (Admin SDK shape) for unit-testing the economy
   services without an emulator or network.

   WHAT IT MODELS (and enforces, because real Firestore does):
     - collection/doc refs, get/set(merge)/update/create/delete
     - where(==, >), orderBy (field or documentId, asc/desc), limit, startAfter
     - transactions: ALL reads must come before ANY write (else it throws, like
       Firestore), create() on an existing doc fails, a thrown error discards
       every buffered write, read-only transactions reject writes.
     - serverTimestamp()/delete() sentinels.

   WHAT IT DOES NOT MODEL: true concurrency. Transactions are serialised
   through a mutex, so it proves business logic and invariants — NOT contention
   behaviour. Run the same flows against the Firestore emulator in CI before
   trusting concurrency claims (see backend/docs/testing.md). */

import { FieldPath, Timestamp } from 'firebase-admin/firestore';

const isSentinel = (value, name) => Boolean(value && value.constructor && value.constructor.name === name);
const isDocIdField = field => typeof field === 'object' && field !== null && typeof field.isEqual === 'function' && field.isEqual(FieldPath.documentId());

function clone(value) {
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Timestamp || value instanceof Date) return value;
  if (Array.isArray(value)) return value.map(clone);
  const out = {};
  for (const [key, inner] of Object.entries(value)) out[key] = clone(inner);
  return out;
}

function resolveWrite(data, existing = {}) {
  const out = { ...existing };
  for (const [key, value] of Object.entries(data)) {
    if (isSentinel(value, 'ServerTimestampTransform')) out[key] = Timestamp.now();
    else if (isSentinel(value, 'DeleteTransform')) delete out[key];
    else if (isSentinel(value, 'NumericIncrementTransform')) throw new Error('FieldValue.increment is not supported by the fake');
    else out[key] = clone(value);
  }
  return out;
}

function comparable(value) {
  if (value && typeof value.toMillis === 'function') return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return value;
}
function compare(a, b) {
  const x = comparable(a);
  const y = comparable(b);
  if (x === y) return 0;
  return x < y ? -1 : 1;
}

class Snapshot {
  constructor(ref, data) { this.ref = ref; this.id = ref.id; this._data = data; this.exists = data !== undefined; }
  data() { return this._data === undefined ? undefined : clone(this._data); }
}

class QuerySnapshot {
  constructor(docs) { this.docs = docs; this.size = docs.length; this.empty = docs.length === 0; }
  forEach(fn) { this.docs.forEach(fn); }
}

class DocRef {
  constructor(db, collection, id) { this.db = db; this.collection = collection; this.id = id; this.path = `${collection}/${id}`; }
  async get() { return this.db._snapshot(this); }
  async set(data, options = {}) { this.db._applyWrite({ type: 'set', ref: this, data, merge: Boolean(options.merge) }); }
  async update(data) { this.db._applyWrite({ type: 'update', ref: this, data }); }
  async create(data) { this.db._applyWrite({ type: 'create', ref: this, data }); }
  async delete() { this.db._applyWrite({ type: 'delete', ref: this }); }
}

class Query {
  constructor(db, collection, spec = {}) {
    this.db = db;
    this.collection = collection;
    this.spec = { filters: [], orders: [], limit: null, cursor: null, ...spec };
  }
  _with(patch) { return new Query(this.db, this.collection, { ...this.spec, ...patch }); }
  where(field, op, value) { return this._with({ filters: [...this.spec.filters, { field, op, value }] }); }
  orderBy(field, direction = 'asc') { return this._with({ orders: [...this.spec.orders, { field, direction }] }); }
  limit(n) { return this._with({ limit: n }); }
  startAfter(...values) { return this._with({ cursor: values }); }
  async get() { return this.db._runQuery(this); }
}

class CollectionRef extends Query {
  constructor(db, name) { super(db, name); this.id = name; }
  doc(id) { return new DocRef(this.db, this.collection, id || this.db._autoId()); }
  async add(data) { const ref = this.doc(); await ref.create(data); return ref; }
}

class Transaction {
  constructor(db, readOnly) { this.db = db; this.readOnly = readOnly; this.writes = []; }
  async get(target) {
    if (this.writes.length) throw new Error('Firestore transactions require all reads to be executed before all writes.');
    return target instanceof DocRef ? this.db._snapshot(target) : this.db._runQuery(target);
  }
  _buffer(write) {
    if (this.readOnly) throw new Error('Read-only transactions cannot write.');
    this.writes.push(write);
    return this;
  }
  set(ref, data, options = {}) { return this._buffer({ type: 'set', ref, data, merge: Boolean(options.merge) }); }
  update(ref, data) { return this._buffer({ type: 'update', ref, data }); }
  create(ref, data) { return this._buffer({ type: 'create', ref, data }); }
  delete(ref) { return this._buffer({ type: 'delete', ref }); }
}

export class FakeFirestore {
  constructor() { this.data = new Map(); this._lock = Promise.resolve(); this._counter = 0; }

  collection(name) { return new CollectionRef(this, name); }
  _autoId() { this._counter += 1; return `auto${String(this._counter).padStart(8, '0')}`; }
  _coll(name) { if (!this.data.has(name)) this.data.set(name, new Map()); return this.data.get(name); }
  _snapshot(ref) { return new Snapshot(ref, this._coll(ref.collection).get(ref.id)); }

  _applyWrite({ type, ref, data, merge }) {
    const coll = this._coll(ref.collection);
    const existing = coll.get(ref.id);
    if (type === 'create') {
      if (existing !== undefined) { const e = new Error(`ALREADY_EXISTS: ${ref.path}`); e.code = 6; throw e; }
      coll.set(ref.id, resolveWrite(data));
    } else if (type === 'set') {
      coll.set(ref.id, merge && existing ? resolveWrite(data, existing) : resolveWrite(data));
    } else if (type === 'update') {
      if (existing === undefined) { const e = new Error(`NOT_FOUND: ${ref.path}`); e.code = 5; throw e; }
      coll.set(ref.id, resolveWrite(data, existing));
    } else if (type === 'delete') {
      coll.delete(ref.id);
    }
  }

  _runQuery(query) {
    const { filters, orders, limit, cursor } = query.spec;
    let docs = [...this._coll(query.collection).entries()].map(([id, value]) => ({ id, value }));
    for (const { field, op, value } of filters) {
      docs = docs.filter(doc => {
        const actual = isDocIdField(field) ? doc.id : doc.value[field];
        if (op === '==') return compare(actual, value) === 0;
        if (op === '>') return actual !== undefined && compare(actual, value) > 0;
        if (op === 'array-contains') return Array.isArray(actual) && actual.includes(value);
        throw new Error(`Unsupported operator in fake: ${op}`);
      });
    }
    // Firestore appends an implicit __name__ ordering in the last order's direction.
    const effective = orders.length ? [...orders] : [];
    const lastDirection = effective.length ? effective[effective.length - 1].direction : 'asc';
    if (!effective.some(order => isDocIdField(order.field))) effective.push({ field: FieldPath.documentId(), direction: lastDirection });
    const valueOf = (doc, field) => (isDocIdField(field) ? doc.id : doc.value[field]);
    docs.sort((a, b) => {
      for (const { field, direction } of effective) {
        const c = compare(valueOf(a, field), valueOf(b, field));
        if (c !== 0) return direction === 'desc' ? -c : c;
      }
      return 0;
    });
    if (cursor) {
      // A snapshot cursor stands for the values it holds in each ordered field.
      const anchor = cursor.length === 1 && cursor[0] instanceof Snapshot ? cursor[0] : null;
      const values = anchor ? effective.map(({ field }) => (isDocIdField(field) ? anchor.id : anchor._data[field])) : cursor;
      docs = docs.filter(doc => {
        for (let i = 0; i < values.length && i < effective.length; i += 1) {
          const { field, direction } = effective[i];
          const c = compare(valueOf(doc, field), values[i]);
          if (c !== 0) return direction === 'desc' ? c < 0 : c > 0;
        }
        return false;
      });
    }
    if (limit !== null) docs = docs.slice(0, limit);
    return new QuerySnapshot(docs.map(doc => new Snapshot(new DocRef(this, query.collection, doc.id), doc.value)));
  }

  async runTransaction(fn, options = {}) {
    const run = async () => {
      const transaction = new Transaction(this, Boolean(options.readOnly));
      const result = await fn(transaction);
      // Commit atomically: remember every touched document and roll ALL of them
      // back if any single write fails (e.g. create() on an existing doc).
      const before = transaction.writes.map(({ ref }) => {
        const existing = this._coll(ref.collection).get(ref.id);
        return { ref, existing: existing === undefined ? undefined : clone(existing) };
      });
      try {
        for (const write of transaction.writes) this._applyWrite(write);
      } catch (error) {
        for (const { ref, existing } of before.reverse()) {
          if (existing === undefined) this._coll(ref.collection).delete(ref.id);
          else this._coll(ref.collection).set(ref.id, existing);
        }
        throw error;
      }
      return result;
    };
    // Serialise: a stand-in for Firestore's isolation (see header caveat).
    const next = this._lock.then(run, run);
    this._lock = next.catch(() => {});
    return next;
  }
}

export function createFakeDb() { return new FakeFirestore(); }
