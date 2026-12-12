// Offline-first synchronized watch party server: zero media transfer, control & sync signals only.
const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { WebSocketServer, WebSocket } = require("ws");

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

// 32-character alphabet excluding ambiguous characters (0, O, 1, I)
const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_CODE_LENGTH = 6;
const MAX_DEVICES_PER_ROOM = 2;

const RATE_LIMIT_MAX_FAILURES = 5;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;

const RECONNECT_GRACE_MS = 30 * 1000;
const GC_INTERVAL_MS = 5 * 60 * 1000;
const ROOM_INACTIVITY_TTL_MS = 60 * 60 * 1000;
const HEARTBEAT_INTERVAL_MS = 5 * 1000;
const WS_KEEPALIVE_INTERVAL_MS = 25 * 1000;
const DEFAULT_LEAD_TIME_MS = 300;
const MAX_LEAD_TIME_MS = 2000;

const rooms = new Map(); // code -> room
const failedJoinAttempts = new Map(); // ip -> number[] timestamps

const DIST_DIR = path.join(__dirname, "client", "dist");

const MIME_TYPES = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "application/javascript; charset=utf-8"],
  [".mjs", "application/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".ico", "image/x-icon"],
  [".woff2", "font/woff2"],
]);

function newToken() {
  return crypto.randomBytes(16).toString("hex");
}

function generateRoomCode() {
  let code;
  do {
    const bytes = crypto.randomBytes(ROOM_CODE_LENGTH);
    let out = "";
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      // ROOM_ALPHABET.length === 32, so (bytes[i] & 31) is uniformly distributed
      out += ROOM_ALPHABET[bytes[i] & 31];
    }
    code = out;
  } while (rooms.has(code));
  return code;
}

function getClientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  let raw = Array.isArray(fwd) ? fwd[0] : (fwd || "").split(",")[0];
  raw = (raw || req.socket.remoteAddress || "unknown").trim();
  return raw.startsWith("::ffff:") ? raw.slice(7) : raw;
}

function pruneTimestamps(list, now) {
  return list.filter(ts => now - ts < RATE_LIMIT_WINDOW_MS);
}

function isRateLimited(ip, now = Date.now()) {
  const recent = pruneTimestamps(failedJoinAttempts.get(ip) || [], now);
  if (recent.length === 0) {
    failedJoinAttempts.delete(ip);
    return false;
  }
  failedJoinAttempts.set(ip, recent);
  return recent.length >= RATE_LIMIT_MAX_FAILURES;
}

function recordFailedJoin(ip, now = Date.now()) {
  const recent = pruneTimestamps(failedJoinAttempts.get(ip) || [], now);
  recent.push(now);
  failedJoinAttempts.set(ip, recent);
}

function createSlot(role, ws) {
  return {
    role,
    token: newToken(),
    ws,
    fileHash: null,
    rtt: 0,
    offset: 0,
    reconnectTimer: null,
  };
}

function isWsOpen(ws) {
  return !!ws && ws.readyState === WebSocket.OPEN;
}

function getConnectedSlots(room) {
  const slots = [];
  if (room.host && isWsOpen(room.host.ws)) slots.push(room.host);
  if (room.guest && isWsOpen(room.guest.ws)) slots.push(room.guest);
  return slots;
}

function getOccupiedCount(room) {
  let count = 0;
  if (room.host && (isWsOpen(room.host.ws) || room.host.reconnectTimer)) count++;
  if (room.guest && (isWsOpen(room.guest.ws) || room.guest.reconnectTimer)) count++;
  return count;
}

function currentRoomPosition(room, now = Date.now()) {
  if (!room.playing) return room.basePosition;
  if (now <= room.execTime) return room.basePosition;
  return room.basePosition + (now - room.execTime) / 1000;
}

function allReady(room) {
  if (!room.host || !room.guest) return false;
  if (!isWsOpen(room.host.ws) || !isWsOpen(room.guest.ws)) return false;
  return !!room.host.fileHash && room.host.fileHash === room.guest.fileHash;
}

function computeLeadTime(room) {
  const rtts = getConnectedSlots(room).map(s => s.rtt || 0);
  const maxRtt = rtts.length ? Math.max(...rtts) : 0;
  if (maxRtt <= 180) return DEFAULT_LEAD_TIME_MS;
  return Math.min(MAX_LEAD_TIME_MS, Math.round(maxRtt * 1.2 + 80));
}

function roomSnapshot(room, now = Date.now()) {
  return {
    code: room.code,
    playing: room.playing,
    position: currentRoomPosition(room, now),
    execTime: room.execTime,
    serverTime: now,
    seq: room.seq,
    connectedCount: getConnectedSlots(room).length,
    occupiedCount: getOccupiedCount(room),
    maxDevices: MAX_DEVICES_PER_ROOM,
    ready: allReady(room),
    files: {
      host: room.host ? room.host.fileHash : null,
      guest: room.guest ? room.guest.fileHash : null,
    },
    reconnectingRole:
      room.host && !isWsOpen(room.host.ws) && room.host.reconnectTimer
        ? "host"
        : room.guest && !isWsOpen(room.guest.ws) && room.guest.reconnectTimer
          ? "guest"
          : null,
  };
}

function sendJson(ws, payload) {
  if (isWsOpen(ws)) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoom(room, payload) {
  const serialized = JSON.stringify(payload);
  for (const slot of getConnectedSlots(room)) {
    slot.ws.send(serialized);
  }
}

function broadcastRoomState(room) {
  broadcastRoom(room, { type: "room_state", state: roomSnapshot(room) });
}

function attachClient(ws, room, slot) {
  detachClient(ws, { silent: true });
  if (slot.reconnectTimer) {
    clearTimeout(slot.reconnectTimer);
    slot.reconnectTimer = null;
  }
  slot.ws = ws;
  ws.roomCode = room.code;
  ws.role = slot.role;
  ws.token = slot.token;
  if (Number.isFinite(ws.latestRtt)) slot.rtt = ws.latestRtt;
  if (Number.isFinite(ws.latestOffset)) slot.offset = ws.latestOffset;
  room.lastActiveAt = Date.now();
}

function destroyRoom(room, reason) {
  if (room.host?.reconnectTimer) clearTimeout(room.host.reconnectTimer);
  if (room.guest?.reconnectTimer) clearTimeout(room.guest.reconnectTimer);
  for (const slot of getConnectedSlots(room)) {
    if (reason) {
      sendJson(slot.ws, { type: "error", code: "ROOM_EXPIRED", message: reason });
    }
    slot.ws.roomCode = null;
    slot.ws.role = null;
    slot.ws.token = null;
    slot.ws.close(1000, reason || "Room closed");
  }
  rooms.delete(room.code);
}

function handleSlotTimeout(room, timedOutRole) {
  if (!rooms.has(room.code)) return;

  if (timedOutRole === "guest") {
    if (room.guest) {
      room.guest.reconnectTimer = null;
      if (!isWsOpen(room.guest.ws)) room.guest = null;
    }
  } else if (timedOutRole === "host") {
    if (room.host) {
      room.host.reconnectTimer = null;
      if (!isWsOpen(room.host.ws)) {
        if (room.guest && isWsOpen(room.guest.ws)) {
          // Promote connected guest to host so the room remains usable
          room.host = room.guest;
          room.host.role = "host";
          room.guest = null;
          if (room.host.ws) {
            room.host.ws.role = "host";
            sendJson(room.host.ws, {
              type: "role_updated",
              role: "host",
              token: room.host.token,
            });
          }
        } else {
          room.host = null;
        }
      }
    }
  }

  if (getOccupiedCount(room) === 0) {
    rooms.delete(room.code);
    return;
  }

  broadcastRoom(room, {
    type: "peer_status",
    status: "left",
    role: timedOutRole,
    message: "Friend did not reconnect within 30 seconds.",
  });
  broadcastRoomState(room);
}

function detachClient(ws, { silent = false } = {}) {
  const code = ws.roomCode;
  if (!code) return;
  const room = rooms.get(code);
  const role = ws.role;
  ws.roomCode = null;
  ws.role = null;
  ws.token = null;

  if (!room) return;
  const slot = role === "host" ? room.host : role === "guest" ? room.guest : null;
  if (!slot || slot.ws !== ws) return;

  slot.ws = null;
  if (silent) return;

  const now = Date.now();
  const pausedPos = Math.max(0, currentRoomPosition(room, now));
  const wasPlaying = room.playing;
  room.playing = false;
  room.basePosition = pausedPos;
  room.execTime = now;
  room.lastActiveAt = now;
  if (wasPlaying) room.seq += 1;

  if (slot.reconnectTimer) clearTimeout(slot.reconnectTimer);
  slot.reconnectTimer = setTimeout(() => handleSlotTimeout(room, slot.role), RECONNECT_GRACE_MS);

  const peer = getConnectedSlots(room)[0];
  if (peer) {
    if (wasPlaying) {
      sendJson(peer.ws, {
        type: "scheduled_command",
        seq: room.seq,
        action: "pause",
        playing: false,
        position: pausedPos,
        execTime: now,
        serverTime: now,
        leadTime: 0,
        reason: "peer_disconnected",
      });
    }
    sendJson(peer.ws, {
      type: "peer_status",
      status: "reconnecting",
      role: slot.role,
      graceSeconds: RECONNECT_GRACE_MS / 1000,
      message: "Friend disconnected. Waiting 30s to reconnect...",
    });
    broadcastRoomState(room);
  }
}

function handleCreateRoom(ws) {
  const code = generateRoomCode();
  const now = Date.now();
  const hostSlot = createSlot("host", ws);
  const room = {
    code,
    host: hostSlot,
    guest: null,
    playing: false,
    basePosition: 0,
    execTime: now,
    seq: 0,
    createdAt: now,
    lastActiveAt: now,
  };
  rooms.set(code, room);
  attachClient(ws, room, hostSlot);

  sendJson(ws, {
    type: "room_joined",
    code: room.code,
    token: hostSlot.token,
    role: "host",
    reconnected: false,
    state: roomSnapshot(room, now),
  });
}

function handleJoinRoom(ws, msg) {
  const ip = ws.clientIp;
  const now = Date.now();

  if (isRateLimited(ip, now)) {
    return sendJson(ws, {
      type: "error",
      code: "RATE_LIMITED",
      message: "Too many failed join attempts. Please wait 60 seconds and try again.",
    });
  }

  const code = String(msg.code || "").trim().toUpperCase();
  const room = rooms.get(code);
  if (!room) {
    recordFailedJoin(ip, now);
    return sendJson(ws, {
      type: "error",
      code: "ROOM_NOT_FOUND",
      message: "Room not found. Check the 6-character room code.",
    });
  }

  const providedToken = typeof msg.token === "string" && msg.token ? msg.token : null;

  // Allow reconnect into an existing slot within the 30-second window
  if (providedToken) {
    const matchingSlot =
      room.host && room.host.token === providedToken
        ? room.host
        : room.guest && room.guest.token === providedToken
          ? room.guest
          : null;

    if (matchingSlot) {
      const wasReconnecting = !isWsOpen(matchingSlot.ws);
      if (!wasReconnecting && matchingSlot.ws !== ws) {
        // Replace stale/duplicate socket for the same token cleanly
        detachClient(matchingSlot.ws, { silent: true });
      }
      attachClient(ws, room, matchingSlot);
      sendJson(ws, {
        type: "room_joined",
        code: room.code,
        token: matchingSlot.token,
        role: matchingSlot.role,
        reconnected: true,
        state: roomSnapshot(room, now),
      });
      const peer = getConnectedSlots(room).find(s => s !== matchingSlot);
      if (peer && wasReconnecting) {
        sendJson(peer.ws, {
          type: "peer_status",
          status: "reconnected",
          role: matchingSlot.role,
          message: "Friend reconnected!",
        });
      }
      return broadcastRoomState(room);
    }

    if (msg.reconnect) {
      recordFailedJoin(ip, now);
      return sendJson(ws, {
        type: "error",
        code: "RECONNECT_EXPIRED",
        message: "Reconnect session expired. Rejoin with the room code.",
      });
    }
  }

  // Enforce strict 2-device cap
  if (getOccupiedCount(room) >= MAX_DEVICES_PER_ROOM) {
    recordFailedJoin(ip, now);
    return sendJson(ws, {
      type: "error",
      code: "ROOM_FULL",
      message: "Room is full (maximum 2 devices allowed).",
    });
  }

  // Assign vacant slot (normally guest; or host if host slot is empty)
  let slot;
  if (!room.guest) {
    slot = createSlot("guest", ws);
    room.guest = slot;
  } else if (!room.host) {
    slot = createSlot("host", ws);
    room.host = slot;
  } else {
    recordFailedJoin(ip, now);
    return sendJson(ws, {
      type: "error",
      code: "ROOM_FULL",
      message: "Room is full (maximum 2 devices allowed).",
    });
  }

  attachClient(ws, room, slot);
  sendJson(ws, {
    type: "room_joined",
    code: room.code,
    token: slot.token,
    role: slot.role,
    reconnected: false,
    state: roomSnapshot(room, now),
  });
  broadcastRoomState(room);
}

function getClientContext(ws) {
  if (!ws.roomCode) return null;
  const room = rooms.get(ws.roomCode);
  if (!room) return null;
  const slot = ws.role === "host" ? room.host : ws.role === "guest" ? room.guest : null;
  if (!slot || slot.ws !== ws) return null;
  return { room, slot };
}

function handleFileHash(ws, msg) {
  const ctx = getClientContext(ws);
  if (!ctx) {
    return sendJson(ws, { type: "error", code: "NOT_IN_ROOM", message: "Not connected to a room." });
  }
  const hash = String(msg.hash || "").toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(hash)) {
    return sendJson(ws, { type: "error", code: "INVALID_HASH", message: "Invalid SHA-256 file fingerprint." });
  }

  const now = Date.now();
  const { room, slot } = ctx;
  slot.fileHash = hash;
  room.playing = false;
  room.basePosition = 0;
  room.execTime = now;
  room.seq += 1;
  room.lastActiveAt = now;

  broadcastRoom(room, {
    type: "scheduled_command",
    seq: room.seq,
    action: "pause",
    playing: false,
    position: 0,
    execTime: now,
    serverTime: now,
    leadTime: 0,
    reason: "file_changed",
  });
  broadcastRoomState(room);
}

function handleControl(ws, msg) {
  const ctx = getClientContext(ws);
  if (!ctx) {
    return sendJson(ws, { type: "error", code: "NOT_IN_ROOM", message: "Not connected to a room." });
  }

  const { room, slot } = ctx;
  if (!allReady(room)) {
    return sendJson(ws, {
      type: "error",
      code: "NOT_READY",
      message: "Both devices must connect and verify matching video files first.",
    });
  }

  const action = msg.action;
  const pos = Number(msg.position);
  if (!["play", "pause", "seek"].includes(action) || !Number.isFinite(pos) || pos < 0) {
    return sendJson(ws, { type: "error", code: "BAD_COMMAND", message: "Invalid playback command." });
  }

  const now = Date.now();
  const leadTime = computeLeadTime(room);
  const execTime = now + leadTime;

  let nextPlaying = room.playing;
  if (action === "play") nextPlaying = true;
  else if (action === "pause") nextPlaying = false;
  else if (typeof msg.playing === "boolean") nextPlaying = msg.playing;

  room.seq += 1;
  room.playing = nextPlaying;
  room.basePosition = pos;
  room.execTime = execTime;
  room.lastActiveAt = now;

  broadcastRoom(room, {
    type: "scheduled_command",
    seq: room.seq,
    action,
    playing: room.playing,
    position: room.basePosition,
    execTime,
    serverTime: now,
    leadTime,
    actor: slot.role,
  });
}

function handleHeartbeat(ws, msg) {
  const ctx = getClientContext(ws);
  if (!ctx) return;
  ctx.room.lastActiveAt = Date.now();
  if (Number.isFinite(msg.position)) {
    ctx.slot.lastReportedPos = msg.position;
  }
}

function handleRttReport(ws, msg) {
  if (Number.isFinite(msg.rtt) && msg.rtt >= 0 && msg.rtt < 30000) {
    ws.latestRtt = msg.rtt;
  }
  if (Number.isFinite(msg.offset)) {
    ws.latestOffset = msg.offset;
  }
  const ctx = getClientContext(ws);
  if (!ctx) return;
  if (Number.isFinite(ws.latestRtt)) ctx.slot.rtt = ws.latestRtt;
  if (Number.isFinite(ws.latestOffset)) ctx.slot.offset = ws.latestOffset;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://local");

  if (req.method === "GET" && url.pathname === "/health") {
    const body = JSON.stringify({
      ok: true,
      uptime: Math.round(process.uptime()),
      rooms: rooms.size,
      timestamp: Date.now(),
    });
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    return res.end(body);
  }

  if (req.method === "GET" || req.method === "HEAD") {
    const reqPath = url.pathname === "/" ? "/index.html" : url.pathname;
    const filePath = path.resolve(DIST_DIR, "." + reqPath);
    if (filePath.startsWith(DIST_DIR + path.sep)) {
      return fs.stat(filePath, (err, stat) => {
        if (err || !stat.isFile()) {
          res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
          return res.end(JSON.stringify({ error: "Not found" }));
        }
        const ext = path.extname(filePath).toLowerCase();
        const contentType =
          reqPath === "/manifest.json"
            ? "application/manifest+json; charset=utf-8"
            : MIME_TYPES.get(ext) || "application/octet-stream";
        const isNoCache = reqPath === "/index.html" || reqPath === "/sw.js";
        const cacheControl = isNoCache
          ? "no-cache"
          : reqPath.startsWith("/assets/")
            ? "public, max-age=31536000, immutable"
            : "public, max-age=3600";

        res.writeHead(200, {
          "Content-Type": contentType,
          "Content-Length": stat.size,
          "Cache-Control": cacheControl,
        });
        if (req.method === "HEAD") return res.end();
        return fs.createReadStream(filePath).pipe(res);
      });
    }
  }

  res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ error: "Not found" }));
});

const wss = new WebSocketServer({
  server,
  maxPayload: 16 * 1024, // 16 KB max: control & hash metadata only, zero media transfer
});

wss.on("connection", (ws, req) => {
  ws.isAlive = true;
  ws.clientIp = getClientIp(req);

  ws.on("pong", () => {
    ws.isAlive = true;
  });

  ws.on("message", raw => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return sendJson(ws, { type: "error", code: "BAD_JSON", message: "Malformed JSON message." });
    }
    if (!msg || typeof msg.type !== "string") return;

    switch (msg.type) {
      case "clock_ping":
        return sendJson(ws, {
          type: "clock_pong",
          t0: msg.t0,
          seq: msg.seq,
          serverTime: Date.now(),
        });
      case "rtt_report":
        return handleRttReport(ws, msg);
      case "create_room":
        return handleCreateRoom(ws);
      case "join_room":
        return handleJoinRoom(ws, msg);
      case "file_hash":
        return handleFileHash(ws, msg);
      case "control":
        return handleControl(ws, msg);
      case "heartbeat":
        return handleHeartbeat(ws, msg);
      case "leave_room":
        detachClient(ws);
        return;
      default:
        return sendJson(ws, { type: "error", code: "UNKNOWN_TYPE", message: `Unknown message type: ${msg.type}` });
    }
  });

  ws.on("close", () => detachClient(ws));
  ws.on("error", () => detachClient(ws));
});

// Authoritative playback sync heartbeat every 5 seconds
const syncHeartbeatTimer = setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (!room.playing || !allReady(room) || now < room.execTime) continue;
    broadcastRoom(room, {
      type: "sync_heartbeat",
      seq: room.seq,
      playing: true,
      position: currentRoomPosition(room, now),
      serverTime: now,
    });
  }
}, HEARTBEAT_INTERVAL_MS);

// WebSocket keepalive check
const wsKeepAliveTimer = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, WS_KEEPALIVE_INTERVAL_MS);

// Room & rate-limit garbage collection sweep every 5 minutes
const gcTimer = setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    const empty = getOccupiedCount(room) === 0;
    const expired = now - room.lastActiveAt > ROOM_INACTIVITY_TTL_MS;
    if (empty) {
      destroyRoom(room);
    } else if (expired) {
      destroyRoom(room, "Room expired after 60 minutes of inactivity.");
    }
  }
  for (const [ip, list] of failedJoinAttempts.entries()) {
    const active = pruneTimestamps(list, now);
    if (active.length === 0) failedJoinAttempts.delete(ip);
    else failedJoinAttempts.set(ip, active);
  }
}, GC_INTERVAL_MS);

for (const t of [syncHeartbeatTimer, wsKeepAliveTimer, gcTimer]) {
  t.unref();
}

server.listen(PORT, HOST, () => {
  console.log(`Watch Party server listening on http://${HOST}:${PORT}`);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const iface of list || []) {
      if (iface.family === "IPv4" && !iface.internal) {
        console.log(`  http://${iface.address}:${PORT}`);
      }
    }
  }
  console.log(`  http://localhost:${PORT}  (local)`);
});
