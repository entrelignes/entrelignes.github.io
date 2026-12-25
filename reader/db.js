const DB_NAME = 'avreader';
const DB_VERSION = 3;
const BLOB_BATCH_SIZE = 40;
const SAFE_ID_RE = /^[a-zA-Z0-9._-]{1,128}$/;
let dbPromise = null;

export function isValidBookId(id) {
  return typeof id === 'string' && SAFE_ID_RE.test(id);
}

export function isValidAudioKey(key) {
  return typeof key === 'string' && SAFE_ID_RE.test(key);
}

export function isQuotaExceededError(err) {
  if (!err || typeof err !== 'object') return false;
  if (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED') {
    return true;
  }
  if (err.code === 22 || err.code === 1014) return true;
  return false;
}

function openDb() {
  if (dbPromise) return dbPromise;
  let pending;
  const resetIfCurrent = () => {
    if (dbPromise === pending) dbPromise = null;
  };
  pending = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      resetIfCurrent();
      reject(new Error('IndexedDB is not available in this browser.'));
      return;
    }
    let request;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      resetIfCurrent();
      reject(err);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('books')) {
        db.createObjectStore('books', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('audio')) {
        const store = db.createObjectStore('audio', { keyPath: 'id' });
        store.createIndex('bookId', 'bookId', { unique: false });
      }
      if (!db.objectStoreNames.contains('images')) {
        const store = db.createObjectStore('images', { keyPath: 'id' });
        store.createIndex('bookId', 'bookId', { unique: false });
      }
      if (!db.objectStoreNames.contains('bookmarks')) {
        db.createObjectStore('bookmarks', { keyPath: 'bookId' });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => {
        resetIfCurrent();
      };
      db.onversionchange = () => {
        resetIfCurrent();
        try {
          db.close();
        } catch {
          // Ignore close errors if WebKit already closed the connection.
        }
      };
      resolve(db);
    };
    request.onerror = () => {
      resetIfCurrent();
      reject(request.error || new Error('Failed to open database.'));
    };
    request.onblocked = () => {
      resetIfCurrent();
      reject(new Error('Database open was blocked by another tab.'));
    };
  });
  dbPromise = pending;
  return pending;
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted.'));
  });
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
  });
}

function toAudioBlob(value) {
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    return value.type === 'audio/mpeg' ? value : new Blob([value], { type: 'audio/mpeg' });
  }
  return new Blob([value], { type: 'audio/mpeg' });
}

function utf8Length(text) {
  return new TextEncoder().encode(text).length;
}

function imageMimeFor(file) {
  const ext = String(file).split('.').pop().toLowerCase();
  if (ext === 'png') return 'image/png';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'webp') return 'image/webp';
  return 'image/jpeg';
}

function toImageBlob(value, file) {
  const type = imageMimeFor(file);
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    return value.type === type ? value : new Blob([value], { type });
  }
  return new Blob([value], { type });
}

async function listKeysForBook(db, storeName, bookId) {
  const tx = db.transaction(storeName, 'readonly');
  const index = tx.objectStore(storeName).index('bookId');
  const keys = await requestResult(index.getAllKeys(IDBKeyRange.only(bookId)));
  return Array.isArray(keys) ? keys : [];
}

async function putRecordsInBatches(db, storeName, records, writtenKeys) {
  for (let i = 0; i < records.length; i += BLOB_BATCH_SIZE) {
    const batch = records.slice(i, i + BLOB_BATCH_SIZE);
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const record of batch) {
      store.put(record);
    }
    await transactionDone(tx);
    for (const record of batch) {
      writtenKeys.push(record.id);
    }
  }
}

async function deleteKeysInBatches(db, storeName, keys) {
  for (let i = 0; i < keys.length; i += BLOB_BATCH_SIZE) {
    const batch = keys.slice(i, i + BLOB_BATCH_SIZE);
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const key of batch) {
      store.delete(key);
    }
    await transactionDone(tx);
  }
}

export async function saveBook(manifest, project, audioMap, notes, imageMap) {
  const id = project && project.id !== undefined ? project.id : null;
  if (!isValidBookId(id)) {
    throw new Error('Invalid book ID.');
  }
  const db = await openDb();
  const audioRecords = [];
  let audioBytes = 0;
  if (audioMap) {
    const iterator = audioMap instanceof Map ? audioMap.entries() : Object.entries(audioMap);
    for (const [key, value] of iterator) {
      if (value == null) continue;
      if (!isValidAudioKey(key)) {
        throw new Error('Invalid audio key.');
      }
      const blob = toAudioBlob(value);
      audioBytes += blob.size;
      audioRecords.push({ id: `${id}:${key}`, bookId: id, key: String(key), blob });
    }
  }
  const imageRecords = [];
  const imageFiles = [];
  let imageBytes = 0;
  if (imageMap) {
    const iterator = imageMap instanceof Map ? imageMap.entries() : Object.entries(imageMap);
    for (const [file, value] of iterator) {
      if (value == null) continue;
      const blob = toImageBlob(value, file);
      imageBytes += blob.size;
      imageFiles.push(String(file));
      imageRecords.push({ id: `${id}:${file}`, bookId: id, file: String(file), blob });
    }
  }
  const document = project && project.document ? project.document : {};
  const safeNotes = {};
  if (notes && typeof notes === 'object') {
    for (const [lang, text] of Object.entries(notes)) {
      if (typeof text === 'string' && text) safeNotes[lang] = text;
    }
  }
  const sizeBytes =
    audioBytes +
    imageBytes +
    utf8Length(JSON.stringify(manifest || {})) +
    utf8Length(JSON.stringify(project || {})) +
    utf8Length(JSON.stringify(safeNotes));

  const book = {
    id,
    title: (manifest && manifest.title) || document.title || '',
    author: (manifest && manifest.author) || document.author || '',
    language: (manifest && manifest.language) || document.language || '',
    translatedLangs:
      manifest && Array.isArray(manifest.translatedLangs) ? manifest.translatedLangs : [],
    manifest,
    project,
    notes: safeNotes,
    imageFiles,
    addedAt: new Date().toISOString(),
    sizeBytes,
  };

  const existingBook = await getBook(id);
  const existingAudioKeys = await listKeysForBook(db, 'audio', id);
  const existingImageKeys = await listKeysForBook(db, 'images', id);
  const existingAudioSet = new Set(existingAudioKeys);
  const existingImageSet = new Set(existingImageKeys);
  const newAudioSet = new Set(audioRecords.map((r) => r.id));
  const newImageSet = new Set(imageRecords.map((r) => r.id));

  const writtenAudioKeys = [];
  const writtenImageKeys = [];

  try {
    // Delete obsolete keys that are not in the replacement set first so re-imports free space.
    const staleAudioKeys = existingAudioKeys.filter((key) => !newAudioSet.has(key));
    const staleImageKeys = existingImageKeys.filter((key) => !newImageSet.has(key));
    if (staleAudioKeys.length > 0) {
      await deleteKeysInBatches(db, 'audio', staleAudioKeys);
    }
    if (staleImageKeys.length > 0) {
      await deleteKeysInBatches(db, 'images', staleImageKeys);
    }

    await putRecordsInBatches(db, 'audio', audioRecords, writtenAudioKeys);
    await putRecordsInBatches(db, 'images', imageRecords, writtenImageKeys);

    const bookTx = db.transaction('books', 'readwrite');
    bookTx.objectStore('books').put(book);
    await transactionDone(bookTx);
  } catch (err) {
    // Clean up any partial records written before failure.
    try {
      const cleanupDb = await openDb();
      const audioToRemove = existingBook
        ? writtenAudioKeys.filter((key) => !existingAudioSet.has(key))
        : writtenAudioKeys;
      const imagesToRemove = existingBook
        ? writtenImageKeys.filter((key) => !existingImageSet.has(key))
        : writtenImageKeys;
      if (audioToRemove.length > 0) {
        await deleteKeysInBatches(cleanupDb, 'audio', audioToRemove);
      }
      if (imagesToRemove.length > 0) {
        await deleteKeysInBatches(cleanupDb, 'images', imagesToRemove);
      }
    } catch {
      // Best-effort cleanup only.
    }
    throw err;
  }
}

export async function listBooks() {
  const db = await openDb();
  const tx = db.transaction('books', 'readonly');
  const books = await requestResult(tx.objectStore('books').getAll());
  books.sort((a, b) => {
    const ta = Date.parse(a.addedAt) || 0;
    const tb = Date.parse(b.addedAt) || 0;
    return tb - ta;
  });
  return books;
}

export async function getBook(id) {
  const db = await openDb();
  const tx = db.transaction('books', 'readonly');
  const book = await requestResult(tx.objectStore('books').get(id));
  return book || null;
}

export async function getAudioBlob(bookId, key) {
  const db = await openDb();
  const tx = db.transaction('audio', 'readonly');
  const record = await requestResult(tx.objectStore('audio').get(`${bookId}:${key}`));
  return record && record.blob ? record.blob : null;
}

export async function getImageBlob(bookId, file) {
  const db = await openDb();
  const tx = db.transaction('images', 'readonly');
  const record = await requestResult(tx.objectStore('images').get(`${bookId}:${file}`));
  return record && record.blob ? record.blob : null;
}

export async function getBookBookmarks(bookId) {
  const db = await openDb();
  if (!db.objectStoreNames.contains('bookmarks')) return null;
  const tx = db.transaction('bookmarks', 'readonly');
  const record = await requestResult(tx.objectStore('bookmarks').get(bookId));
  return record && Array.isArray(record.bookmarks) ? record.bookmarks : null;
}

export async function saveBookBookmarks(bookId, bookmarks) {
  const db = await openDb();
  if (!db.objectStoreNames.contains('bookmarks')) return;
  const tx = db.transaction('bookmarks', 'readwrite');
  tx.objectStore('bookmarks').put({
    bookId,
    bookmarks: Array.isArray(bookmarks) ? bookmarks : [],
  });
  await transactionDone(tx);
}

export async function requestPersistentStorage(storage, getFlag, setFlag) {
  if (getFlag()) return true;
  if (!storage || typeof storage.persist !== 'function') return false;
  try {
    const granted = await storage.persist();
    if (granted === true) {
      setFlag('1');
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function deleteBook(id) {
  const db = await openDb();
  const audioKeys = await listKeysForBook(db, 'audio', id);
  const imageKeys = await listKeysForBook(db, 'images', id);

  const storesToDelete = db.objectStoreNames.contains('bookmarks')
    ? ['books', 'bookmarks']
    : ['books'];
  const bookTx = db.transaction(storesToDelete, 'readwrite');
  bookTx.objectStore('books').delete(id);
  if (storesToDelete.includes('bookmarks')) {
    bookTx.objectStore('bookmarks').delete(id);
  }
  await transactionDone(bookTx);

  if (audioKeys.length > 0) {
    await deleteKeysInBatches(db, 'audio', audioKeys);
  }
  if (imageKeys.length > 0) {
    await deleteKeysInBatches(db, 'images', imageKeys);
  }
}

export function createBlobLruCache(maxEntries = 20) {
  const cap = Math.max(1, maxEntries);
  const map = new Map();
  return {
    get size() {
      return map.size;
    },
    has(key) {
      return map.has(key);
    },
    get(key) {
      if (!map.has(key)) return undefined;
      const value = map.get(key);
      map.delete(key);
      map.set(key, value);
      return value;
    },
    set(key, value) {
      map.delete(key);
      map.set(key, value);
      while (map.size > cap) {
        const oldest = map.keys().next().value;
        if (oldest === undefined) break;
        map.delete(oldest);
      }
    },
    clear() {
      map.clear();
    },
  };
}

export function releaseImageCache(imageUrls, imagePromises, revokeUrl) {
  if (imageUrls) {
    for (const url of imageUrls.values()) {
      try {
        revokeUrl(url);
      } catch {
        // ignore
      }
    }
    imageUrls.clear();
  }
  if (imagePromises) {
    imagePromises.clear();
  }
}

export function loadImageUrlCached({
  file,
  imageUrls,
  imagePromises,
  fetchBlob,
  isActive,
  createUrl,
}) {
  const cached = imageUrls.get(file);
  if (cached) return Promise.resolve(cached);
  let promise = imagePromises.get(file);
  if (!promise) {
    promise = Promise.resolve()
      .then(() => fetchBlob())
      .then((blob) => {
        if (!blob || !isActive()) {
          if (imagePromises.get(file) === promise) imagePromises.delete(file);
          return null;
        }
        const url = createUrl(blob);
        imageUrls.set(file, url);
        return url;
      })
      .catch(() => {
        if (imagePromises.get(file) === promise) imagePromises.delete(file);
        return null;
      });
    imagePromises.set(file, promise);
  }
  return promise;
}
