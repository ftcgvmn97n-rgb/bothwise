// Where things are kept: chats in IndexedDB, keys and choices in this browser's own storage. Nothing is uploaded.

const done = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

let opened;
function database() {
  opened ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('bothwise', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('chats', { keyPath: 'id' });
    r.onsuccess = () => { r.result.onclose = () => { opened = null; }; resolve(r.result); };
    r.onerror = () => { opened = null; reject(r.error); };
  });
  return opened;
}
/** Browsers sometimes drop the connection, for example on a phone in the background, so it is opened again once. */
async function transaction(mode) {
  try { return (await database()).transaction('chats', mode); } catch { opened = null; }
  return (await database()).transaction('chats', mode);
}

/** Resolves only once the browser has really saved the change. */
async function write(work) {
  const tx = await transaction('readwrite');
  const finished = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
  work(tx.objectStore('chats'));
  await finished;
  channel.postMessage('changed');
}

const channel = new BroadcastChannel('bothwise');
export const onOtherTab = handler => { channel.onmessage = handler; };

export const chats = {
  all: async () => done((await transaction('readonly')).objectStore('chats').getAll()),
  add: chat => write(s => s.add(chat)),
  remove: id => write(s => s.delete(id)),
  /** Reads and writes in one step, so two open tabs can't overwrite each other's turns. A deleted chat stays deleted.
   *  Resolves to false when the chat isn't there. */
  async change(id, edit) {
    let found = false;
    await write(s => {
      const r = s.get(id);
      r.onsuccess = () => { if (r.result) { found = true; edit(r.result); s.put(r.result); } };
    });
    return found;
  },
};

export const keys = {
  get: id => localStorage.getItem('key.' + id) ?? sessionStorage.getItem('key.' + id),
  /** Not remembered: the browser forgets it when this tab or app is closed. */
  set(id, key, remember) {
    keys.remove(id);
    (remember ? localStorage : sessionStorage).setItem('key.' + id, key);
  },
  remembered: id => localStorage.getItem('key.' + id) !== null,
  remove(id) { localStorage.removeItem('key.' + id); sessionStorage.removeItem('key.' + id); },
};

export function loadSettings(defaults) {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem('settings')) }; } catch { return { ...defaults }; }
}
export const saveSettings = s => localStorage.setItem('settings', JSON.stringify(s));
