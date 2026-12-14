import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  getDocsFromCache,
  increment,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Timestamp,
  type Unsubscribe,
} from "firebase/firestore";
import { auth, db, FIREBASE_PROJECT_ID, type AppUser } from "@/lib/firebase";
import {
  enqueueOutboxItem,
  getOutboxItems,
  markOutboxFailed,
  removeOutboxItem,
  resetOutboxForRetry,
  type OutboxMessagePayload,
} from "@/lib/outboxQueue";

export const INVITE_TTL_MS = 24 * 60 * 60 * 1000;
export const QUICK_REACTIONS = ["❤️", "😂", "😮", "😢", "🔥"] as const;

export interface InviteDoc {
  token: string;
  creatorUid: string;
  creatorName: string;
  creatorPhoto: string | null;
  status: "pending" | "accepted" | "declined";
  acceptedByUid?: string;
  declinedByUid?: string;
  createdAt: number;
  expiresAt: number;
}

export interface ConnectionDoc {
  peerUid: string;
  displayName: string;
  photoURL: string | null;
  chatId: string;
  lastMessageText: string;
  lastMessageAt: number;
  unreadCount: number;
  connectedAt: number;
}

export interface ChatMessage {
  id: string;
  senderUid: string;
  type: "text" | "theatre_invite";
  text: string;
  theatreCode?: string;
  replyTo?: { msgId: string; senderName: string; text: string } | null;
  reactions?: Record<string, string>;
  deleted?: boolean;
  clientCreatedAt: number;
  serverCreatedAt?: number;
  status: "pending" | "sent" | "read" | "failed";
  errorMessage?: string;
}

export type InviteResolution =
  | { state: "valid"; invite: InviteDoc }
  | { state: "already_connected"; invite: InviteDoc; chatId: string; peerUid: string }
  | { state: "expired"; invite: InviteDoc }
  | { state: "declined"; invite: InviteDoc }
  | { state: "already_used"; invite: InviteDoc }
  | { state: "self"; invite: InviteDoc }
  | { state: "not_found" };

export function getChatId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join("_");
}

function toMillis(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (val && typeof (val as Timestamp).toMillis === "function") {
    return (val as Timestamp).toMillis();
  }
  return Date.now();
}

export function generateClientId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function generateInviteToken(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => alphabet[b % alphabet.length]).join("");
}

async function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  let timerId: number | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timerId = window.setTimeout(() => reject(new Error(timeoutMessage)), ms);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timerId !== undefined) window.clearTimeout(timerId);
  }
}

function getFirestoreRestInvitesBase(): string {
  return `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/invites`;
}

type FirestoreRestValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
  nullValue?: null;
};

function readRestString(field?: FirestoreRestValue): string | null {
  if (!field || "nullValue" in field) return null;
  return typeof field.stringValue === "string" ? field.stringValue : null;
}

function readRestMillis(field?: FirestoreRestValue): number | null {
  if (!field || "nullValue" in field) return null;
  if (field.integerValue !== undefined) {
    const parsed = Number(field.integerValue);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof field.doubleValue === "number" && Number.isFinite(field.doubleValue)) {
    return field.doubleValue;
  }
  if (typeof field.timestampValue === "string") {
    const parsed = Date.parse(field.timestampValue);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export interface CreatedInviteResult {
  token: string;
  url: string;
  inviteUrl: string;
}

export async function createInviteLink(user: AppUser): Promise<CreatedInviteResult> {
  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) {
    throw new Error("Sign in with Firebase Auth first before creating an invite link.");
  }

  const token = generateInviteToken();
  const now = Date.now();
  const expiresAt = now + INVITE_TTL_MS;
  const inviteUrl = `${window.location.origin}/?invite=${token}`;

  let res: Response;
  try {
    res = await fetch(`${getFirestoreRestInvitesBase()}?documentId=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        fields: {
          token: { stringValue: token },
          creatorUid: { stringValue: user.uid },
          creatorName: { stringValue: user.displayName },
          creatorPhoto: user.photoURL
            ? { stringValue: user.photoURL }
            : { nullValue: null },
          status: { stringValue: "pending" },
          createdAtMs: { integerValue: String(now) },
          expiresAt: { integerValue: String(expiresAt) },
        },
      }),
      signal: AbortSignal.timeout(10000),
    });
  } catch (err: any) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      throw new Error("Timed out saving invite to Firestore. Check your connection and try again.");
    }
    throw new Error(err?.message || "Network error creating invite link.");
  }

  if (!res.ok) {
    let errMsg = "";
    try {
      const errBody = await res.json();
      errMsg = errBody?.error?.message || "";
    } catch {
      // ignore parse failure
    }
    if (res.status === 403) {
      throw new Error(
        "Firestore permission denied. Publish firestore.rules in Firebase Console → Firestore Database → Rules."
      );
    }
    if (res.status === 404) {
      throw new Error(
        `Cloud Firestore database not found for ${FIREBASE_PROJECT_ID}. Enable Firestore Database in Firebase Console.`
      );
    }
    throw new Error(errMsg || `Failed to save invite (HTTP ${res.status}).`);
  }

  return {
    token,
    url: inviteUrl,
    inviteUrl,
  };
}

export async function fetchInviteByToken(token: string): Promise<InviteDoc | null> {
  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) {
    throw new Error("Sign in with Firebase Auth first to inspect this invite link.");
  }

  let res: Response;
  try {
    res = await fetch(`${getFirestoreRestInvitesBase()}/${encodeURIComponent(token)}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      signal: AbortSignal.timeout(10000),
    });
  } catch (err: any) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      throw new Error("Timed out reaching Firestore to verify invite. Check your connection and try again.");
    }
    throw new Error(err?.message || "Unable to reach Firestore server. Check your internet connection.");
  }

  if (res.status === 404) {
    return null;
  }

  if (!res.ok) {
    if (res.status === 403) {
      throw new Error(
        "Permission denied reading invite. Verify firestore.rules are published in Firebase Console."
      );
    }
    let errMsg = "";
    try {
      const errBody = await res.json();
      errMsg = errBody?.error?.message || "";
    } catch {
      // ignore
    }
    throw new Error(errMsg || `Failed to verify invite (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as { fields?: Record<string, FirestoreRestValue> };
  const fields = data.fields;
  if (!fields) return null;

  const creatorUid = readRestString(fields.creatorUid);
  if (!creatorUid) return null;

  const createdAt =
    readRestMillis(fields.createdAtMs) ??
    readRestMillis(fields.createdAt) ??
    Date.now();
  const expiresAt = readRestMillis(fields.expiresAt) ?? createdAt + INVITE_TTL_MS;
  const rawStatus = readRestString(fields.status);
  const status: InviteDoc["status"] =
    rawStatus === "accepted" || rawStatus === "declined" ? rawStatus : "pending";

  return {
    token: readRestString(fields.token) || token,
    creatorUid,
    creatorName: readRestString(fields.creatorName) || "Friend",
    creatorPhoto: readRestString(fields.creatorPhoto),
    status,
    acceptedByUid: readRestString(fields.acceptedByUid) || undefined,
    declinedByUid: readRestString(fields.declinedByUid) || undefined,
    createdAt,
    expiresAt,
  };
}

export async function resolveInviteToken(token: string, currentUid: string): Promise<InviteResolution> {
  const invite = await fetchInviteByToken(token);
  if (!invite) return { state: "not_found" };

  if (invite.status === "accepted") {
    if (invite.creatorUid === currentUid && invite.acceptedByUid) {
      return {
        state: "already_connected",
        invite,
        peerUid: invite.acceptedByUid,
        chatId: getChatId(currentUid, invite.acceptedByUid),
      };
    }
    if (invite.acceptedByUid === currentUid) {
      return {
        state: "already_connected",
        invite,
        peerUid: invite.creatorUid,
        chatId: getChatId(currentUid, invite.creatorUid),
      };
    }
    return { state: "already_used", invite };
  }

  if (invite.status === "declined") {
    return { state: "declined", invite };
  }

  if (Date.now() > invite.expiresAt) {
    return { state: "expired", invite };
  }

  if (invite.creatorUid === currentUid) {
    return { state: "self", invite };
  }

  // Also check if users are already connected from an earlier invite
  try {
    const existingConn = await withTimeout(
      getDoc(doc(db, "users", currentUid, "connections", invite.creatorUid)),
      5000,
      "Connection check timed out"
    );
    if (existingConn.exists()) {
      return {
        state: "already_connected",
        invite,
        peerUid: invite.creatorUid,
        chatId: getChatId(currentUid, invite.creatorUid),
      };
    }
  } catch {
    // Proceed with pending invite state if cache/server check fails transiently
  }

  return { state: "valid", invite };
}

export async function acceptInvite(
  invite: InviteDoc,
  currentUser: AppUser,
  onChatOpened?: (chatId: string, connection: ConnectionDoc) => void
): Promise<ConnectionDoc> {
  const now = Date.now();
  const chatId = getChatId(currentUser.uid, invite.creatorUid);
  const batch = writeBatch(db);

  batch.set(
    doc(db, "chats", chatId),
    {
      participants: [currentUser.uid, invite.creatorUid].sort(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  const myConn: ConnectionDoc = {
    peerUid: invite.creatorUid,
    displayName: invite.creatorName,
    photoURL: invite.creatorPhoto,
    chatId,
    lastMessageText: "Connected! Say hello.",
    lastMessageAt: now,
    unreadCount: 0,
    connectedAt: now,
  };

  const peerConn: ConnectionDoc = {
    peerUid: currentUser.uid,
    displayName: currentUser.displayName,
    photoURL: currentUser.photoURL,
    chatId,
    lastMessageText: "Connected! Say hello.",
    lastMessageAt: now,
    unreadCount: 0,
    connectedAt: now,
  };

  batch.set(doc(db, "users", currentUser.uid, "connections", invite.creatorUid), myConn, {
    merge: true,
  });
  batch.set(doc(db, "users", invite.creatorUid, "connections", currentUser.uid), peerConn, {
    merge: true,
  });

  batch.update(doc(db, "invites", invite.token), {
    status: "accepted",
    acceptedByUid: currentUser.uid,
  });

  await withTimeout(
    batch.commit(),
    12000,
    "Timed out saving connection to Firestore. Check your connection and try again."
  );

  onChatOpened?.(chatId, myConn);
  return myConn;
}

export async function declineInvite(token: string, currentUid: string): Promise<void> {
  await withTimeout(
    updateDoc(doc(db, "invites", token), {
      status: "declined",
      declinedByUid: currentUid,
    }),
    8000,
    "Decline request timed out."
  );
}

export function subscribeConnections(
  uid: string,
  onChange: (connections: ConnectionDoc[]) => void
): Unsubscribe {
  const q = query(collection(db, "users", uid, "connections"), orderBy("lastMessageAt", "desc"));
  return onSnapshot(q, snap => {
    const list: ConnectionDoc[] = snap.docs.map(d => {
      const data = d.data();
      return {
        peerUid: data.peerUid || d.id,
        displayName: data.displayName || "Friend",
        photoURL: data.photoURL || null,
        chatId: data.chatId || getChatId(uid, d.id),
        lastMessageText: data.lastMessageText || "",
        lastMessageAt: toMillis(data.lastMessageAt),
        unreadCount: typeof data.unreadCount === "number" ? data.unreadCount : 0,
        connectedAt: toMillis(data.connectedAt),
      };
    });
    onChange(list);
  });
}

export function subscribeMessages(
  chatId: string,
  onChange: (messages: ChatMessage[]) => void
): Unsubscribe {
  const q = query(collection(db, "chats", chatId, "messages"), orderBy("clientCreatedAt", "asc"));
  return onSnapshot(q, snap => {
    const list: ChatMessage[] = snap.docs.map(d => {
      const data = d.data();
      return {
        id: data.id || d.id,
        senderUid: data.senderUid,
        type: data.type === "theatre_invite" ? "theatre_invite" : "text",
        text: data.text || "",
        theatreCode: data.theatreCode,
        replyTo: data.replyTo || null,
        reactions: data.reactions || {},
        deleted: Boolean(data.deleted),
        clientCreatedAt: toMillis(data.clientCreatedAt),
        serverCreatedAt: data.serverCreatedAt ? toMillis(data.serverCreatedAt) : undefined,
        status: data.status || "sent",
      };
    });
    onChange(list);
  });
}

let activeFlushPromise: Promise<void> | null = null;

function isPermanentFirestoreError(err: any): boolean {
  const code = String(err?.code || "");
  return code === "permission-denied" || code === "invalid-argument" || code === "unauthenticated";
}

export async function flushOutbox(uid: string): Promise<void> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  if (activeFlushPromise) return activeFlushPromise;

  activeFlushPromise = (async () => {
    try {
      const items = await getOutboxItems(uid);
      for (const item of items) {
        if (item.status === "failed") continue;
        if (typeof navigator !== "undefined" && !navigator.onLine) break;

        if (item.kind === "message") {
          try {
            const { chatId, peerUid, payload } = item;
            await setDoc(
              doc(db, "chats", chatId),
              {
                participants: [uid, peerUid].sort(),
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            );

            await setDoc(doc(db, "chats", chatId, "messages", payload.id), {
              ...payload,
              serverCreatedAt: serverTimestamp(),
              status: "sent",
            });

            const preview =
              payload.type === "theatre_invite"
                ? `Theatre Invite • ${payload.theatreCode}`
                : payload.text;

            const batch = writeBatch(db);
            batch.set(
              doc(db, "users", uid, "connections", peerUid),
              {
                peerUid,
                chatId,
                lastMessageText: preview,
                lastMessageAt: payload.clientCreatedAt,
                unreadCount: 0,
              },
              { merge: true }
            );
            batch.set(
              doc(db, "users", peerUid, "connections", uid),
              {
                peerUid: uid,
                chatId,
                lastMessageText: preview,
                lastMessageAt: payload.clientCreatedAt,
                unreadCount: increment(1),
              },
              { merge: true }
            );
            await batch.commit();
            await removeOutboxItem(item.id);
          } catch (err: any) {
            if (isPermanentFirestoreError(err)) {
              await markOutboxFailed(item.id, err?.message || "Failed to send message.");
            }
          }
        } else if (item.kind === "reaction") {
          try {
            await updateDoc(doc(db, "chats", item.chatId, "messages", item.msgId), {
              [`reactions.${item.uid}`]: item.emoji ?? deleteField(),
            });
            await removeOutboxItem(item.id);
          } catch (err: any) {
            if (isPermanentFirestoreError(err)) {
              await markOutboxFailed(item.id, err?.message || "Failed to sync reaction.");
            }
          }
        }
      }
    } finally {
      activeFlushPromise = null;
    }
  })();

  return activeFlushPromise;
}

export async function sendMessageWithOutbox(params: {
  user: AppUser;
  peerUid: string;
  chatId: string;
  type: "text" | "theatre_invite";
  text: string;
  theatreCode?: string;
  replyTo?: { msgId: string; senderName: string; text: string } | null;
}): Promise<string> {
  const id = generateClientId();
  const clientCreatedAt = Date.now();
  const payload: OutboxMessagePayload = {
    id,
    senderUid: params.user.uid,
    type: params.type,
    text: params.text,
    ...(params.theatreCode ? { theatreCode: params.theatreCode } : {}),
    ...(params.replyTo ? { replyTo: params.replyTo } : {}),
    clientCreatedAt,
  };

  await enqueueOutboxItem({
    id,
    kind: "message",
    ownerUid: params.user.uid,
    chatId: params.chatId,
    peerUid: params.peerUid,
    payload,
    clientCreatedAt,
    status: "pending",
  });

  void flushOutbox(params.user.uid);
  return id;
}

export async function toggleReactionWithOutbox(params: {
  userUid: string;
  chatId: string;
  msgId: string;
  emoji: string;
  currentReactions?: Record<string, string>;
}): Promise<void> {
  const existing = params.currentReactions?.[params.userUid];
  const nextEmoji = existing === params.emoji ? null : params.emoji;
  await enqueueOutboxItem({
    id: `${params.chatId}_${params.msgId}_${params.userUid}`,
    kind: "reaction",
    ownerUid: params.userUid,
    chatId: params.chatId,
    msgId: params.msgId,
    uid: params.userUid,
    emoji: nextEmoji,
    clientCreatedAt: Date.now(),
    status: "pending",
  });
  void flushOutbox(params.userUid);
}

export async function retryOutboxMessage(uid: string, id: string): Promise<void> {
  await resetOutboxForRetry(id);
  await flushOutbox(uid);
}

export async function discardOutboxMessage(id: string): Promise<void> {
  await removeOutboxItem(id);
}

export async function markMessagesAsRead(
  currentUid: string,
  peerUid: string,
  chatId: string,
  messages: ChatMessage[]
): Promise<void> {
  const unreadIncoming = messages.filter(
    m => m.senderUid !== currentUid && m.status !== "read" && m.status !== "pending" && !m.deleted
  );
  if (unreadIncoming.length === 0) return;

  const batch = writeBatch(db);
  for (const m of unreadIncoming.slice(-40)) {
    batch.update(doc(db, "chats", chatId, "messages", m.id), { status: "read" });
  }
  batch.set(
    doc(db, "users", currentUid, "connections", peerUid),
    { unreadCount: 0 },
    { merge: true }
  );
  await batch.commit().catch(() => {});
}

export async function unsendMessage(params: {
  currentUid: string;
  peerUid: string;
  chatId: string;
  msgId: string;
  isLatest: boolean;
}): Promise<void> {
  await updateDoc(doc(db, "chats", params.chatId, "messages", params.msgId), {
    deleted: true,
    text: "Message unsent",
    reactions: {},
  });

  if (params.isLatest) {
    const batch = writeBatch(db);
    batch.set(
      doc(db, "users", params.currentUid, "connections", params.peerUid),
      { lastMessageText: "Message unsent" },
      { merge: true }
    );
    batch.set(
      doc(db, "users", params.peerUid, "connections", params.currentUid),
      { lastMessageText: "Message unsent" },
      { merge: true }
    );
    await batch.commit().catch(() => {});
  }
}

export async function readCachedMessagesCount(uid: string, connections: ConnectionDoc[]): Promise<number> {
  let total = 0;
  for (const conn of connections) {
    try {
      const q = query(collection(db, "chats", conn.chatId, "messages"));
      const snap = await getDocsFromCache(q);
      total += snap.size;
    } catch {
      // ignore cache miss
    }
  }
  return total;
}

export async function downloadChatBackupJson(uid: string, connections: ConnectionDoc[]): Promise<number> {
  const conversations: Array<{ connection: ConnectionDoc; messages: unknown[] }> = [];
  let totalMessages = 0;

  for (const conn of connections) {
    const q = query(
      collection(db, "chats", conn.chatId, "messages"),
      orderBy("clientCreatedAt", "asc")
    );
    let snap;
    try {
      snap = await getDocsFromCache(q);
      if (snap.empty && navigator.onLine) snap = await getDocs(q);
    } catch {
      snap = await getDocs(q);
    }
    const msgs = snap.docs.map(d => d.data());
    totalMessages += msgs.length;
    conversations.push({ connection: conn, messages: msgs });
  }

  const outbox = await getOutboxItems(uid);
  const backup = {
    exportedAt: new Date().toISOString(),
    uid,
    conversations,
    pendingOutbox: outbox,
  };

  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `watchparty-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return totalMessages;
}
