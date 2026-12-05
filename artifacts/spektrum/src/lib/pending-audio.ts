// Local recovery only: no audio leaves the device before the rights checkbox
// and explicit Upload action. Keys isolate accounts and chapters.
const DATABASE = "spektrum-pending-audio";
const STORE = "files";
const MAX_AGE = 24 * 60 * 60 * 1000;
type SavedAudio = { file: Blob; name: string; modified: number; savedAt: number };
let queue: Promise<unknown> = Promise.resolve();

function transact<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("Local audio recovery unavailable")); return; }
    const open = indexedDB.open(DATABASE, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(new Error("Local audio recovery blocked"));
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onabort = tx.onerror = () => { db.close(); reject(tx.error ?? request.error); };
    };
  });
}

// Preserve call order even if an upload or cancellation finishes while a large
// file is still being written to the browser's disk-backed store.
function serial<T>(action: () => Promise<T>): Promise<T> {
  const next = queue.then(action);
  queue = next.catch(() => {});
  return next;
}

export function savePendingAudio(key: string, file: File): Promise<unknown> {
  return serial(() => transact("readwrite", store => store.put({
    file, name: file.name, modified: file.lastModified, savedAt: Date.now(),
  } satisfies SavedAudio, key)));
}

export function clearPendingAudio(key: string): Promise<unknown> {
  return serial(() => transact("readwrite", store => store.delete(key)));
}

export function restorePendingAudio(key: string): Promise<File | null> {
  return serial(async () => {
    const saved = await transact<SavedAudio | undefined>("readonly", store => store.get(key));
    if (!saved) return null;
    if (Date.now() - saved.savedAt > MAX_AGE) {
      await transact("readwrite", store => store.delete(key));
      return null;
    }
    return new File([saved.file], saved.name, { type: saved.file.type, lastModified: saved.modified });
  });
}
