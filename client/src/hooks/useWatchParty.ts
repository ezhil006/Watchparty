import { useCallback, useEffect, useRef, useState } from "react";

const CLOCK_SAMPLE_COUNT = 8;
const CLOCK_RESYNC_MS = 30 * 1000;
const HEARTBEAT_SEND_MS = 5 * 1000;
const UI_TICK_MS = 250;

export interface RoomState {
  code: string;
  playing: boolean;
  position: number;
  execTime: number;
  serverTime: number;
  seq: number;
  connectedCount: number;
  occupiedCount: number;
  maxDevices: number;
  ready: boolean;
  files: { host: string | null; guest: string | null };
  reconnectingRole: "host" | "guest" | null;
}

export interface SessionInfo {
  code: string;
  token: string;
  role: "host" | "guest";
}

export type VerifyStatus = "idle" | "hashing" | "waiting" | "mismatch" | "verified";

function median(sorted: number[]) {
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) return (sorted[mid - 1] + sorted[mid]) / 2;
  return sorted[mid];
}

export function formatTime(sec: number) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const s = Math.floor(sec);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function useWatchParty(videoRef: React.RefObject<HTMLVideoElement | null>) {
  const [wsConnected, setWsConnected] = useState(false);
  const [clockSynced, setClockSynced] = useState(false);
  const [rttMs, setRttMs] = useState(0);
  const [offsetMs, setOffsetMs] = useState(0);

  const [session, setSession] = useState<SessionInfo | null>(null);
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ text: string; isError: boolean }>({
    text: "",
    isError: false,
  });

  const [fileName, setFileName] = useState("No file selected");
  const [mediaLoaded, setMediaLoaded] = useState(false);
  const [myFileHash, setMyFileHash] = useState<string | null>(null);
  const [isHashing, setIsHashing] = useState(false);
  const [isRoomPending, setIsRoomPending] = useState(false);
  const [hashPercent, setHashPercent] = useState(0);
  const [hashLabel, setHashLabel] = useState("Verifying SHA-256 fingerprint...");
  const [showProgress, setShowProgress] = useState(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [showTapOverlay, setShowTapOverlay] = useState(false);

  // Mutable refs for real-time sync loops without stale closures
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectDelayRef = useRef(700);
  const reconnectTimerRef = useRef<number | null>(null);
  const clockResyncTimerRef = useRef<number | null>(null);
  const pendingCmdTimerRef = useRef<number | null>(null);

  const sessionRef = useRef<SessionInfo | null>(null);
  const roomStateRef = useRef<RoomState | null>(null);
  const pendingActionRef = useRef<Record<string, unknown> | null>(null);

  const clockOffsetRef = useRef(0);
  const currentRttRef = useRef(0);
  const clockSyncedRef = useRef(false);
  const syncRunIdRef = useRef(0);
  const syncSamplesRef = useRef<Array<{ rtt: number; offset: number }>>([]);

  const lastAppliedSeqRef = useRef(0);
  const timelineRef = useRef({ playing: false, position: 0, execTime: 0, seq: 0 });
  const mediaLoadedRef = useRef(false);
  const myFileHashRef = useRef<string | null>(null);
  const draggingSeekRef = useRef(false);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const hashWorkerRef = useRef<Worker | null>(null);
  const hashJobIdRef = useRef(0);

  const sharedNow = () => Date.now() + clockOffsetRef.current;

  const clampPos = useCallback(
    (sec: number) => {
      if (!Number.isFinite(sec) || sec < 0) return 0;
      const v = videoRef.current;
      if (v && Number.isFinite(v.duration) && v.duration > 0) {
        return Math.min(sec, v.duration);
      }
      return sec;
    },
    [videoRef]
  );

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(payload));
    return true;
  }, []);

  const requestWakeLock = useCallback(async () => {
    if (!("wakeLock" in navigator) || wakeLockRef.current) return;
    try {
      const sentinel = await navigator.wakeLock.request("screen");
      wakeLockRef.current = sentinel;
      sentinel.addEventListener("release", () => {
        if (wakeLockRef.current === sentinel) wakeLockRef.current = null;
      });
    } catch {
      wakeLockRef.current = null;
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    const sentinel = wakeLockRef.current;
    if (!sentinel) return;
    wakeLockRef.current = null;
    try {
      await sentinel.release();
    } catch {
      // ignore
    }
  }, []);

  const clearPendingCommand = useCallback(() => {
    if (pendingCmdTimerRef.current !== null) {
      window.clearTimeout(pendingCmdTimerRef.current);
      pendingCmdTimerRef.current = null;
    }
  }, []);

  const correctDrift = useCallback(() => {
    const v = videoRef.current;
    const tl = timelineRef.current;
    const rs = roomStateRef.current;
    if (!v || !tl.playing || pendingCmdTimerRef.current !== null || !rs?.ready) return;
    if (!mediaLoadedRef.current || v.readyState < 2 || v.seeking || v.ended) return;

    const elapsed = Math.max(0, (sharedNow() - tl.execTime) / 1000);
    const expectedPos = clampPos(tl.position + elapsed);
    const driftMs = (expectedPos - v.currentTime) * 1000;
    const absDrift = Math.abs(driftMs);

    if (absDrift > 1000) {
      v.currentTime = expectedPos;
      v.playbackRate = 1.0;
    } else if (absDrift >= 100) {
      v.playbackRate = driftMs > 0 ? 1.05 : 0.95;
    } else if (absDrift <= 50 && v.playbackRate !== 1.0) {
      v.playbackRate = 1.0;
    }

    if (v.paused) {
      v.play()
        .then(() => setShowTapOverlay(false))
        .catch(() => setShowTapOverlay(true));
    }
  }, [clampPos, videoRef]);

  const applyTimelineState = useCallback(
    (cmd: { seq: number; playing: boolean; position: number; execTime?: number; serverTime?: number }, immediate = false) => {
      if (cmd.seq < lastAppliedSeqRef.current) return;
      if (!immediate && cmd.seq === lastAppliedSeqRef.current) return;
      lastAppliedSeqRef.current = cmd.seq;

      clearPendingCommand();
      const execTime = Number.isFinite(cmd.execTime) ? cmd.execTime! : cmd.serverTime || sharedNow();
      timelineRef.current = {
        playing: !!cmd.playing,
        position: Number.isFinite(cmd.position) ? cmd.position : 0,
        execTime,
        seq: cmd.seq,
      };
      setIsPlaying(!!cmd.playing);

      const execute = () => {
        pendingCmdTimerRef.current = null;
        const v = videoRef.current;
        const tl = timelineRef.current;
        if (!v || !mediaLoadedRef.current || v.readyState < 1) return;

        const lateSec = tl.playing ? Math.max(0, (sharedNow() - tl.execTime) / 1000) : 0;
        const targetPos = clampPos(tl.position + lateSec);
        v.playbackRate = 1.0;

        if (Math.abs(v.currentTime - targetPos) > (tl.playing ? 0.15 : 0.05)) {
          v.currentTime = targetPos;
        }

        if (tl.playing) {
          if (!v.ended) {
            v.play()
              .then(() => setShowTapOverlay(false))
              .catch(() => {
                setShowTapOverlay(true);
                setStatusMessage({
                  text: "Tap the video overlay to allow playback on this browser.",
                  isError: false,
                });
              });
          }
          requestWakeLock();
        } else {
          if (!v.paused) v.pause();
          setShowTapOverlay(false);
          releaseWakeLock();
        }
      };

      const delay = immediate ? 0 : execTime - sharedNow();
      if (delay > 5) {
        pendingCmdTimerRef.current = window.setTimeout(execute, delay);
      } else {
        execute();
      }
    },
    [clampPos, clearPendingCommand, releaseWakeLock, requestWakeLock, videoRef]
  );

  const startClockSync = useCallback(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    syncRunIdRef.current += 1;
    syncSamplesRef.current = [];
    sendWs({ type: "clock_ping", t0: Date.now(), seq: 0 });
  }, [sendWs]);

  const resetToLobby = useCallback(
    (notice?: string) => {
      clearPendingCommand();
      releaseWakeLock();
      hashWorkerRef.current?.postMessage({ type: "cancel" });

      const v = videoRef.current;
      if (v && v.src) {
        URL.revokeObjectURL(v.src);
        v.removeAttribute("src");
        v.load();
      }

      sessionRef.current = null;
      roomStateRef.current = null;
      mediaLoadedRef.current = false;
      myFileHashRef.current = null;
      lastAppliedSeqRef.current = 0;
      timelineRef.current = { playing: false, position: 0, execTime: 0, seq: 0 };

      setSession(null);
      setRoomState(null);
      setMediaLoaded(false);
      setMyFileHash(null);
      setIsHashing(false);
      setIsRoomPending(false);
      setShowProgress(false);
      setHashPercent(0);
      setFileName("No file selected");
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      setShowTapOverlay(false);
      if (notice) setStatusMessage({ text: notice, isError: true });
    },
    [clearPendingCommand, releaseWakeLock, videoRef]
  );

  const connectWebSocket = useCallback(() => {
    const existing = wsRef.current;
    if (existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      reconnectDelayRef.current = 700;
      clockSyncedRef.current = false;
      setWsConnected(true);
      setClockSynced(false);
      startClockSync();

      if (clockResyncTimerRef.current !== null) window.clearInterval(clockResyncTimerRef.current);
      clockResyncTimerRef.current = window.setInterval(startClockSync, CLOCK_RESYNC_MS);

      if (sessionRef.current) {
        sendWs({
          type: "join_room",
          code: sessionRef.current.code,
          token: sessionRef.current.token,
          reconnect: true,
        });
      } else if (pendingActionRef.current) {
        const action = pendingActionRef.current;
        pendingActionRef.current = null;
        sendWs(action);
      }
    };

    ws.onmessage = event => {
      let msg: any;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== "string") return;

      switch (msg.type) {
        case "clock_pong": {
          const t1 = Date.now();
          if (!Number.isFinite(msg.t0) || !Number.isFinite(msg.serverTime)) return;
          const rtt = Math.max(0, t1 - msg.t0);
          const offset = msg.serverTime - (msg.t0 + t1) / 2;
          syncSamplesRef.current.push({ rtt, offset });

          if (syncSamplesRef.current.length < CLOCK_SAMPLE_COUNT) {
            sendWs({ type: "clock_ping", t0: Date.now(), seq: syncSamplesRef.current.length });
            return;
          }

          const byRtt = [...syncSamplesRef.current].sort((a, b) => a.rtt - b.rtt);
          const trimmed = byRtt.length >= 4 ? byRtt.slice(1, -1) : byRtt;
          const medRtt = median(trimmed.map(s => s.rtt).sort((a, b) => a - b));
          const medOffset = median(trimmed.map(s => s.offset).sort((a, b) => a - b));

          currentRttRef.current = medRtt;
          clockOffsetRef.current = medOffset;
          clockSyncedRef.current = true;
          setRttMs(Math.round(medRtt));
          setOffsetMs(Math.round(medOffset));
          setClockSynced(true);
          sendWs({ type: "rtt_report", rtt: medRtt, offset: medOffset });
          return;
        }

        case "room_joined": {
          const nextSession: SessionInfo = { code: msg.code, token: msg.token, role: msg.role };
          sessionRef.current = nextSession;
          roomStateRef.current = msg.state;
          lastAppliedSeqRef.current = 0;
          setSession(nextSession);
          setRoomState(msg.state);
          setIsRoomPending(false);
          setStatusMessage({
            text: msg.reconnected
              ? "Reconnected to room."
              : msg.role === "host"
                ? "Room created. Share the code and select your video file."
                : "Joined room. Select your video file.",
            isError: false,
          });
          if (clockSyncedRef.current) {
            sendWs({ type: "rtt_report", rtt: currentRttRef.current, offset: clockOffsetRef.current });
          }
          if (msg.reconnected && myFileHashRef.current && msg.state?.files?.[nextSession.role] !== myFileHashRef.current) {
            sendWs({ type: "file_hash", hash: myFileHashRef.current });
          }
          if (msg.state) {
            applyTimelineState(
              {
                seq: msg.state.seq,
                playing: msg.state.playing,
                position: msg.state.position,
                execTime: msg.state.serverTime,
                serverTime: msg.state.serverTime,
              },
              true
            );
          }
          return;
        }

        case "role_updated": {
          if (sessionRef.current) {
            const updated: SessionInfo = { ...sessionRef.current, role: msg.role, token: msg.token };
            sessionRef.current = updated;
            setSession(updated);
            setStatusMessage({ text: "You are now the room host.", isError: false });
          }
          return;
        }

        case "room_state": {
          roomStateRef.current = msg.state;
          setRoomState(msg.state);
          if (msg.state && !msg.state.playing && timelineRef.current.playing) {
            applyTimelineState(
              {
                seq: msg.state.seq,
                playing: false,
                position: msg.state.position,
                execTime: msg.state.serverTime,
                serverTime: msg.state.serverTime,
              },
              true
            );
          }
          return;
        }

        case "scheduled_command":
          applyTimelineState(msg, false);
          return;

        case "sync_heartbeat":
          if (msg.seq >= lastAppliedSeqRef.current && timelineRef.current.playing && pendingCmdTimerRef.current === null) {
            timelineRef.current.position = msg.position;
            timelineRef.current.execTime = msg.serverTime;
            correctDrift();
          }
          return;

        case "peer_status":
          setStatusMessage({ text: msg.message, isError: msg.status === "reconnecting" });
          return;

        case "error":
          setIsRoomPending(false);
          setStatusMessage({ text: msg.message || "Server error.", isError: true });
          if (msg.code === "RECONNECT_EXPIRED" || msg.code === "ROOM_EXPIRED") {
            resetToLobby(msg.message);
          }
          return;
      }
    };

    ws.onclose = () => {
      if (clockResyncTimerRef.current !== null) {
        window.clearInterval(clockResyncTimerRef.current);
        clockResyncTimerRef.current = null;
      }
      clearPendingCommand();
      const v = videoRef.current;
      if (v && !v.paused) v.pause();
      timelineRef.current.playing = false;
      setIsPlaying(false);
      setWsConnected(false);
      setClockSynced(false);
      releaseWakeLock();

      if (sessionRef.current) {
        setStatusMessage({ text: "Connection lost. Attempting to reconnect...", isError: true });
      }

      if (reconnectTimerRef.current !== null) window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = window.setTimeout(() => {
        reconnectTimerRef.current = null;
        reconnectDelayRef.current = Math.min(5000, Math.round(reconnectDelayRef.current * 1.5));
        connectWebSocket();
      }, reconnectDelayRef.current);
    };
  }, [applyTimelineState, clearPendingCommand, correctDrift, releaseWakeLock, resetToLobby, sendWs, startClockSync, videoRef]);

  useEffect(() => {
    connectWebSocket();

    const onVisibility = () => {
      if (document.visibilityState === "visible" && timelineRef.current.playing && roomStateRef.current?.ready) {
        requestWakeLock();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    const uiTick = window.setInterval(() => {
      const v = videoRef.current;
      if (v && mediaLoadedRef.current) {
        correctDrift();
        if (!draggingSeekRef.current) setCurrentTime(v.currentTime);
        if (Number.isFinite(v.duration)) setDuration(v.duration);
      }
    }, UI_TICK_MS);

    const hbTick = window.setInterval(() => {
      const v = videoRef.current;
      if (v && sessionRef.current && timelineRef.current.playing && roomStateRef.current?.ready && mediaLoadedRef.current) {
        sendWs({ type: "heartbeat", position: v.currentTime, playing: !v.paused });
      }
    }, HEARTBEAT_SEND_MS);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(uiTick);
      window.clearInterval(hbTick);
      if (clockResyncTimerRef.current !== null) window.clearInterval(clockResyncTimerRef.current);
      if (reconnectTimerRef.current !== null) window.clearTimeout(reconnectTimerRef.current);
      clearPendingCommand();
      releaseWakeLock();
      hashWorkerRef.current?.terminate();
      wsRef.current?.close();
    };
  }, [clearPendingCommand, connectWebSocket, correctDrift, releaseWakeLock, requestWakeLock, sendWs, videoRef]);

  const dispatchOrQueue = useCallback(
    (payload: Record<string, unknown>) => {
      if (sendWs(payload)) return;
      pendingActionRef.current = payload;
      connectWebSocket();
      setStatusMessage({ text: "Connecting to server...", isError: false });
    },
    [connectWebSocket, sendWs]
  );

  const createRoom = useCallback(() => {
    setIsRoomPending(true);
    setStatusMessage({ text: "", isError: false });
    dispatchOrQueue({ type: "create_room" });
  }, [dispatchOrQueue]);

  const joinRoom = useCallback(
    (rawCode: string) => {
      const code = rawCode.trim().toUpperCase();
      if (!code) {
        setStatusMessage({ text: "Enter a 6-character room code.", isError: true });
        return false;
      }
      setIsRoomPending(true);
      setStatusMessage({ text: "", isError: false });
      dispatchOrQueue({ type: "join_room", code });
      return true;
    },
    [dispatchOrQueue]
  );

  const leaveRoom = useCallback(() => {
    sendWs({ type: "leave_room" });
    resetToLobby("Left the room.");
  }, [resetToLobby, sendWs]);

  const selectFile = useCallback(
    (file: File | null) => {
      if (!file) return;
      const v = videoRef.current;
      mediaLoadedRef.current = false;
      myFileHashRef.current = null;
      hashJobIdRef.current += 1;
      const jobId = hashJobIdRef.current;

      setMediaLoaded(false);
      setMyFileHash(null);
      setIsHashing(true);
      setShowProgress(true);
      setHashLabel("Verifying SHA-256 fingerprint...");
      setHashPercent(0);
      setFileName(`${file.name} (${formatBytes(file.size)})`);
      setStatusMessage({ text: "", isError: false });

      if (v) {
        if (v.src) URL.revokeObjectURL(v.src);
        v.playbackRate = 1.0;
        v.src = URL.createObjectURL(file); // Local playback only, zero upload
      }

      if (!hashWorkerRef.current) {
        const worker = new Worker("/hash-worker.js");
        worker.onmessage = event => {
          const msg = event.data || {};
          if (msg.jobId !== hashJobIdRef.current) return;
          if (msg.type === "progress") {
            setShowProgress(true);
            setHashLabel("Verifying SHA-256 fingerprint...");
            setHashPercent(msg.percent);
          } else if (msg.type === "done") {
            myFileHashRef.current = msg.hash;
            setIsHashing(false);
            setMyFileHash(msg.hash);
            setHashLabel(`SHA-256 verified (${msg.durationMs} ms)`);
            setHashPercent(100);
            sendWs({ type: "file_hash", hash: msg.hash });
          } else if (msg.type === "error") {
            myFileHashRef.current = null;
            setIsHashing(false);
            setMyFileHash(null);
            setShowProgress(false);
            setStatusMessage({ text: msg.message || "Failed to hash file.", isError: true });
          }
        };
        hashWorkerRef.current = worker;
      }

      hashWorkerRef.current.postMessage({ type: "hash", file, jobId });
    },
    [sendWs, videoRef]
  );

  const onVideoLoadedMetadata = useCallback(() => {
    const v = videoRef.current;
    mediaLoadedRef.current = true;
    setMediaLoaded(true);
    if (v) {
      setDuration(Number.isFinite(v.duration) ? v.duration : 0);
      setCurrentTime(v.currentTime);
    }
  }, [videoRef]);

  const onVideoError = useCallback(() => {
    mediaLoadedRef.current = false;
    setMediaLoaded(false);
    setStatusMessage({
      text: "This browser cannot play the selected file format. Try MP4 (H.264 + AAC) or WebM.",
      isError: true,
    });
  }, []);

  const sendControl = useCallback(
    (action: "play" | "pause" | "seek", position: number) => {
      if (!roomStateRef.current?.ready || !mediaLoadedRef.current || isHashing) {
        setStatusMessage({
          text: "Both devices must connect and verify matching video files first.",
          isError: true,
        });
        return;
      }
      sendWs({
        type: "control",
        action,
        position: clampPos(position),
        playing: timelineRef.current.playing,
      });
    },
    [clampPos, isHashing, sendWs]
  );

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    const wantPlay = !timelineRef.current.playing;
    if (wantPlay && v && mediaLoadedRef.current && roomStateRef.current?.ready) {
      v.play()
        .then(() => {
          if (pendingCmdTimerRef.current !== null || !timelineRef.current.playing) v.pause();
        })
        .catch(() => {});
    }
    const pos = v ? (v.ended ? 0 : v.currentTime) : 0;
    sendControl(wantPlay ? "play" : "pause", pos);
  }, [sendControl, videoRef]);

  const seekBy = useCallback(
    (deltaSec: number) => {
      const v = videoRef.current;
      sendControl("seek", (v ? v.currentTime : 0) + deltaSec);
    },
    [sendControl, videoRef]
  );

  const seekTo = useCallback(
    (pos: number) => {
      draggingSeekRef.current = false;
      sendControl("seek", pos);
    },
    [sendControl]
  );

  const setDraggingSeek = useCallback((dragging: boolean, value?: number) => {
    draggingSeekRef.current = dragging;
    if (typeof value === "number") setCurrentTime(value);
  }, []);

  const unlockTapPlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    v.play()
      .then(() => {
        setShowTapOverlay(false);
        correctDrift();
      })
      .catch(() => {});
  }, [correctDrift, videoRef]);

  // Derived verification state
  const peerRole = session?.role === "host" ? "guest" : "host";
  const peerHash = roomState?.files?.[peerRole] ?? null;

  let verifyStatus: VerifyStatus = "idle";
  let verifyText = "Select your local video file to verify it matches your friend's copy.";
  if (isHashing) {
    verifyStatus = "hashing";
    verifyText = "Computing SHA-256 fingerprint...";
  } else if (myFileHash) {
    if (!roomState || !peerHash) {
      verifyStatus = "waiting";
      verifyText = "Waiting for friend to select file...";
    } else if (peerHash !== myFileHash) {
      verifyStatus = "mismatch";
      verifyText = "File mismatch: Your video file does not match your friend's copy.";
    } else if (roomState.connectedCount < 2) {
      verifyStatus = "waiting";
      verifyText = "Waiting for friend to reconnect...";
    } else {
      verifyStatus = "verified";
      verifyText = "Both files verified — Ready to watch.";
    }
  }

  const controlsUnlocked = !!(roomState?.ready && mediaLoaded && !isHashing);

  return {
    wsConnected,
    clockSynced,
    rttMs,
    offsetMs,
    session,
    roomState,
    statusMessage,
    fileName,
    isHashing,
    isRoomPending,
    showProgress,
    hashLabel,
    hashPercent,
    verifyStatus,
    verifyText,
    controlsUnlocked,
    isPlaying,
    currentTime,
    duration,
    showTapOverlay,
    createRoom,
    joinRoom,
    leaveRoom,
    selectFile,
    onVideoLoadedMetadata,
    onVideoError,
    togglePlay,
    seekBy,
    seekTo,
    setDraggingSeek,
    unlockTapPlay,
  };
}
