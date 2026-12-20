import type { ExeInspectionResult, ExeRunnerEngine } from './exeInspector';

export interface SavedExeEntry {
  id: string;
  title: string;
  fileName: string;
  sizeBytes: number;
  addedAt: number;
  lastPlayedAt: number | null;
  runner: ExeRunnerEngine;
  args: string;
  inspection: ExeInspectionResult;
  blob: Blob;
}

const DB_NAME = 'studymath_exe_library_v1';
const STORE_NAME = 'exe_files';

function openExeDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open EXE library database'));
  });
}

export async function listSavedExeEntries(): Promise<SavedExeEntry[]> {
  try {
    const db = await openExeDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as SavedExeEntry[]) || [];
        items.sort((a, b) => b.addedAt - a.addedAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveExeEntry(entry: SavedExeEntry): Promise<boolean> {
  try {
    const db = await openExeDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(entry);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    return true;
  } catch {
    return false;
  }
}

export async function deleteExeEntry(id: string): Promise<void> {
  try {
    const db = await openExeDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore
  }
}
