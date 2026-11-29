function access(mode, action) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('fieldnotes-local-audio', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('pending', { keyPath: 'id' });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('pending', mode);
      const result = action(tx.objectStore('pending'));
      tx.oncomplete = () => { db.close(); resolve(result.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
      tx.onerror = () => reject(tx.error);
    };
  });
}

export const rememberAudio = item => access('readwrite', store => store.put(item));
export const forgetAudio = id => access('readwrite', store => store.delete(id));
export const recoverAudio = () => access('readonly', store => store.getAll());
