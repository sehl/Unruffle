const APP_ID = 'unruffle';
const SCHEMA_VERSION = 1;
const STORE = 'myCards';
export const MAX_ACTION = 80;
export const MAX_SAY = 200;

let dbPromise;
function openDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(`${APP_ID}-db`, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => {
      // iOS can drop the connection while the app is in the background.
      request.result.onclose = () => { dbPromise = undefined; };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  }).catch((error) => { dbPromise = undefined; throw error; });
  return dbPromise;
}

async function run(mode, work) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = work(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const listCards = () => run('readonly', (store) => store.getAll());
export const deleteCard = (id) => run('readwrite', (store) => store.delete(id));
// One transaction, so either every card is stored or none is.
export const putCards = (cards) => run('readwrite', (store) => { cards.forEach((card) => store.put(card)); });

export function makeBackup(cards) {
  return { app: APP_ID, schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString(), myCards: cards };
}

// Returns clean cards, or throws an Error with a message for the parent.
export function readBackup(text, content) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('This file is not an Unruffle backup.'); }
  if (data?.app !== APP_ID) throw new Error('This file is not an Unruffle backup.');
  if (!Number.isInteger(data.schemaVersion) || data.schemaVersion < 1 || !Array.isArray(data.myCards)) {
    throw new Error('This backup is damaged.');
  }
  if (data.schemaVersion > SCHEMA_VERSION) {
    throw new Error('This backup comes from a newer version of Unruffle. Close and reopen the app, then try again.');
  }
  return data.myCards.map((card, i) => cleanCard(card, i + 1, content));
}

function cleanCard(card, number, content) {
  const damaged = () => new Error(`Card ${number} in this backup is damaged.`);
  if (!card || typeof card !== 'object') throw damaged();
  if (typeof card.id !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(card.id)) throw damaged();
  const { action, say = '' } = card;
  if (typeof action !== 'string' || !action.trim() || action.length > MAX_ACTION) throw damaged();
  if (typeof say !== 'string' || say.length > MAX_SAY) throw damaged();
  const clean = { id: card.id.toLowerCase(), action, say };
  for (const list of ['behaviors', 'ages', 'traits']) {
    const tags = card[list];
    if (!Array.isArray(tags) || !tags.length) throw damaged();
    if (!tags.every((tag) => content[list].some((known) => known.id === tag))) {
      throw new Error(`Card ${number} has a tag this version of Unruffle does not know. Close and reopen the app, then try again.`);
    }
    clean[list] = [...new Set(tags)];
  }
  for (const field of ['createdAt', 'updatedAt']) {
    const time = typeof card[field] === 'string' ? Date.parse(card[field]) : NaN;
    if (Number.isNaN(time)) throw damaged();
    clean[field] = new Date(time).toISOString();
  }
  return clean;
}

// Compares by id. A card is only replaced by a more recently updated copy.
export function planImport(incoming, existing) {
  const current = new Map(existing.map((card) => [card.id, card]));
  const newest = new Map();
  for (const card of incoming) {
    const rival = newest.get(card.id) ?? current.get(card.id);
    if (!rival || card.updatedAt > rival.updatedAt) newest.set(card.id, card);
  }
  const cards = [...newest.values()];
  const changed = cards.filter((card) => current.has(card.id)).length;
  return { cards, added: cards.length - changed, changed };
}

// Must be called directly from a tap, or the share sheet is refused.
export async function exportCards(cards) {
  const backup = makeBackup(cards);
  const name = `unruffle-backup-${backup.exportedAt.slice(0, 10)}.json`;
  const file = new File([JSON.stringify(backup, null, 2)], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return; // The parent closed the share sheet.
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
