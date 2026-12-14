// Persistent IndexedDB store-and-forward outbox for offline messages & reactions.
const DB_NAME = "watchparty_outbox_v1";
const STORE_NAME = "outbox";
const DB_VERSION = 1;

export interface OutboxMessagePayload {
  id: string;
  senderUid: string;
  type: "text" | "theatre_invite";
  text: string;
  theatreCode?: string;
  replyTo?: { msgId: string; senderName: string; text: string } | null;
  clientCreatedAt: number;
}

export interface OutboxMessageItem {
  id: string;
  kind: "message";
  ownerUid: string;
  chatId: string;
  peerUid: string;
  payload: OutboxMessagePayload;
  clientCreatedAt: number;
  status: "pending" | "failed";
  errorMessage?: string;
}

export interface OutboxReactionItem {
  id: string; // deterministic: `${chatId}_${msgId}_${uid}`
  kind: "reaction";
  ownerUid: string;
  chatId: string;
  msgId: string;
  uid: string;
  emoji: string | null;
  clientCreatedAt: number;
  status: "pending" | "failed";
  errorMessage?: string;
}

export type OutboxItem = OutboxMessageItem | OutboxReactionItem;

function openOutboxDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("ownerUid", "ownerUid", { unique: false });
        store.createIndex("chatId", "chatId", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Failed to open outbox DB"));
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T> | void
): Promise<T> {
  const db = await openOutboxDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    const store = tx.objectStore(STORE_NAME);
    const req = fn(store);
    let result: T;
    if (req) {
      req.onsuccess = () => {
        result = req.result;
      };
    }
    tx.oncomplete = () => {
      db.close();
      resolve(result);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error("Outbox transaction failed"));
    };
  });
}

function notifyOutboxChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("watchparty-outbox-changed"));
  }
}

export async function enqueueOutboxItem(item: OutboxItem): Promise<void> {
  await withStore("readwrite", store => store.put(item));
  notifyOutboxChanged();
}

export async function getOutboxItems(ownerUid: string, chatId?: string): Promise<OutboxItem[]> {
  try {
    const all = await withStore<OutboxItem[]>("readonly", store => store.getAll());
    return (all || [])
      .filter(item => item.ownerUid === ownerUid && (!chatId || item.chatId === chatId))
      .sort((a, b) => a.clientCreatedAt - b.clientCreatedAt);
  } catch {
    return [];
  }
}

export async function getOutboxCounts(ownerUid: string): Promise<{ pending: number; failed: number }> {
  const items = await getOutboxItems(ownerUid);
  let pending = 0;
  let failed = 0;
  for (const item of items) {
    if (item.status === "failed") failed++;
    else pending++;
  }
  return { pending, failed };
}

export async function markOutboxFailed(id: string, errorMessage: string): Promise<void> {
  const item = await withStore<OutboxItem | undefined>("readonly", store => store.get(id));
  if (!item) return;
  await withStore("readwrite", store =>
    store.put({ ...item, status: "failed", errorMessage })
  );
  notifyOutboxChanged();
}

export async function resetOutboxForRetry(id: string): Promise<void> {
  const item = await withStore<OutboxItem | undefined>("readonly", store => store.get(id));
  if (!item) return;
  await withStore("readwrite", store =>
    store.put({ ...item, status: "pending", errorMessage: undefined })
  );
  notifyOutboxChanged();
}

export async function removeOutboxItem(id: string): Promise<void> {
  try {
    await withStore("readwrite", store => store.delete(id));
    notifyOutboxChanged();
  } catch {
    // ignore
  }
}

export async function clearOutbox(): Promise<void> {
  try {
    await withStore("readwrite", store => store.clear());
    notifyOutboxChanged();
  } catch {
    // ignore
  }
}
