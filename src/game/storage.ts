import type { MetaProgress } from "./types";

const DB_NAME = "rift-warden";
const STORE = "meta";
const KEY = "progress";
const LS_FALLBACK = "rift-warden-meta";

export function defaultMeta(): MetaProgress {
  return {
    gold: 0,
    upgrades: {},
    bestTime: 0,
    bestKills: 0,
    runs: 0,
    victories: 0,
    difficulty: "normal",
    character: "mage",
    coOp: false,
  };
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadMeta(): Promise<MetaProgress> {
  try {
    const db = await openDb();
    const data = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly").objectStore(STORE).get(KEY);
      tx.onsuccess = () => resolve(tx.result);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    if (data && typeof data === "object") {
      return { ...defaultMeta(), ...(data as MetaProgress) };
    }
    return loadLocalFallback();
  } catch {
    return loadLocalFallback();
  }
}

export async function saveMeta(meta: MetaProgress): Promise<void> {
  try {
    localStorage.setItem(LS_FALLBACK, JSON.stringify(meta));
  } catch {
    /* 忽略配额错误 */
  }
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite").objectStore(STORE).put(meta, KEY);
      tx.onsuccess = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    /* IndexedDB 不可用时已落 localStorage */
  }
}

function loadLocalFallback(): MetaProgress {
  try {
    const raw = localStorage.getItem(LS_FALLBACK);
    if (raw) return { ...defaultMeta(), ...JSON.parse(raw) };
  } catch {
    /* 数据损坏则重置 */
  }
  return defaultMeta();
}
