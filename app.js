(() => {
  const $ = id => document.getElementById(id);

  // Elements
  const connDot = $("connDot");
  const syncStats = $("syncStats");
  const lobbyEl = $("lobby");
  const roomEl = $("room");
  const createBtn = $("createBtn");
  const joinBtn = $("joinBtn");
  const codeIn = $("codeIn");
  const lobbyStatus = $("lobbyStatus");

  const roomCodeEl = $("roomCode");
  const peopleBadge = $("peopleBadge");
  const copyBtn = $("copyBtn");
  const leaveBtn = $("leaveBtn");

  const fileInput = $("fileInput");
  const fileNameEl = $("fileName");
  const hashProgressWrap = $("hashProgressWrap");
  const hashLabel = $("hashLabel");
  const hashPercent = $("hashPercent");
  const hashBar = $("hashBar");
  const verifyBanner = $("verifyBanner");

  const video = $("video");
  const tapPlayOverlay = $("tapPlayOverlay");
  const tapPlayBtn = $("tapPlayBtn");
  const seekEl = $("seek");
  const backBtn = $("backBtn");
  const playBtn = $("playBtn");
  const fwdBtn = $("fwdBtn");
  const fullBtn = $("fullBtn");
  const timeDisplay = $("timeDisplay");
  const roomStatus = $("roomStatus");

  // Constants
  const CLOCK_SAMPLE_COUNT = 8;
  const CLOCK_RESYNC_MS = 30 * 1000;
  const HEARTBEAT_SEND_MS = 5 * 1000;
  const UI_TICK_MS = 250;

  // State
  let ws = null;
  let wsReconnectDelay = 700;
  let wsReconnectTimer = null;
  let clockResyncTimer = null;

  let session = null; // { code, token, role }
  let roomState = null;
  let pendingAction = null;

  let clockOffset = 0; // serverTime - clientTime
  let currentRtt = 0;
  let clockSynced = false;
  let syncRunId = 0;
  let activeSyncSamples = [];

  let lastAppliedSeq = 0;
  let pendingCmdTimer = null;
  let timeline = { playing: false, position: 0, execTime: 0, seq: 0 };

  let mediaLoaded = false;
  let myFileHash = null;
  let isHashing = false;
  let hashJobId = 0;
  let hashWorker = null;
  let draggingSeek = false;
  let wakeLock = null;

  // Helpers
  const sharedNow = () => Date.now() + clockOffset;

  function clampPos(sec) {
    if (!Number.isFinite(sec) || sec < 0) return 0;
    if (Number.isFinite(video.duration) && video.duration > 0) {
      return Math.min(sec, video.duration);
    }
    return sec;
  }

  function formatTime(sec) {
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

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function median(sorted) {
    const mid = Math.floor(sorted.length / 2);
    if (sorted.length % 2 === 0) return (sorted[mid - 1] + sorted[mid]) / 2;
    return sorted[mid];
  }

  function setStatus(msg, isError = false) {
    const target = session ? roomStatus : lobbyStatus;
    target.textContent = msg || "";
    target.classList.toggle("error", !!isError);
  }

  function updateSyncPill() {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      connDot.className = "dot offline";
      syncStats.textContent = session ? "Reconnecting..." : "Disconnected";
      return;
    }
    if (!clockSynced) {
      connDot.className = "dot warn";
      syncStats.textContent = "Syncing clock...";
      return;
    }
    const rttMs = Math.round(currentRtt);
    const offMs = Math.round(clockOffset);
    const sign = offMs >= 0 ? "+" : "";
    connDot.className = rttMs > 400 ? "dot warn" : "dot online";
    syncStats.textContent = `RTT: ${rttMs} ms · Offset: ${sign}${offMs} ms`;
  }

  function sendWs(payload) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(payload));
    return true;
  }

  // Screen Wake Lock
  async function requestWakeLock() {
    if (!("wakeLock" in navigator) || wakeLock) return;
    try {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => {
        wakeLock = null;
      });
    } catch {
      wakeLock = null;
    }
  }

  async function releaseWakeLock() {
    if (!wakeLock) return;
    try {
      await wakeLock.release();
    } catch {
      // ignore
    } finally {
      wakeLock = null;
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && timeline.playing && roomState && roomState.ready) {
      requestWakeLock();
    }
  });

  // 8-Sample Trimmed Clock Sync (discard highest/lowest RTT outliers, median offset)
  function startClockSync() {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    syncRunId++;
    activeSyncSamples = [];
    sendClockPing(syncRunId, 0);
  }

  function sendClockPing(runId, seq) {
    if (runId !== syncRunId || !ws || ws.readyState !== WebSocket.OPEN) return;
    sendWs({ type: "clock_ping", t0: Date.now(), seq });
  }

  function handleClockPong(msg) {
    const t1 = Date.now();
    if (!Number.isFinite(msg.t0) || !Number.isFinite(msg.serverTime)) return;
    const rtt = Math.max(0, t1 - msg.t0);
    const offset = msg.serverTime - (msg.t0 + t1) / 2;
    activeSyncSamples.push({ rtt, offset });

    if (activeSyncSamples.length < CLOCK_SAMPLE_COUNT) {
      sendClockPing(syncRunId, activeSyncSamples.length);
      return;
    }

    // Discard highest & lowest RTT outliers (leaves 6 samples)
    const byRtt = [...activeSyncSamples].sort((a, b) => a.rtt - b.rtt);
    const trimmed = byRtt.length >= 4 ? byRtt.slice(1, -1) : byRtt;

    const rtts = trimmed.map(s => s.rtt).sort((a, b) => a - b);
    const offsets = trimmed.map(s => s.offset).sort((a, b) => a - b);

    currentRtt = median(rtts);
    clockOffset = median(offsets);
    clockSynced = true;
    updateSyncPill();
    sendWs({ type: "rtt_report", rtt: currentRtt, offset: clockOffset });
  }

  // UI & Controls Gate
  function updateVerificationUI() {
    verifyBanner.className = "verify-banner";
    const peerRole = session && session.role === "host" ? "guest" : "host";
    const peerHash = roomState && roomState.files ? roomState.files[peerRole] : null;

    if (isHashing) {
      verifyBanner.textContent = "Computing SHA-256 fingerprint...";
      return;
    }

    if (!myFileHash) {
      verifyBanner.textContent = "Select your local video file to verify it matches your friend's copy.";
      return;
    }

    if (!roomState || !peerHash) {
      verifyBanner.classList.add("waiting");
      verifyBanner.textContent = "Waiting for friend to select file...";
      return;
    }

    if (peerHash !== myFileHash) {
      verifyBanner.classList.add("mismatch");
      verifyBanner.textContent = "File mismatch: Your video file does not match your friend's copy.";
      return;
    }

    if (roomState.connectedCount < 2) {
      verifyBanner.classList.add("waiting");
      verifyBanner.textContent = "Waiting for friend to reconnect...";
      return;
    }

    verifyBanner.classList.add("verified");
    verifyBanner.textContent = "Both files verified — Ready to watch.";
  }

  function updateControlsGate() {
    const ready = !!(roomState && roomState.ready && mediaLoaded && !isHashing);
    playBtn.disabled = !ready;
    backBtn.disabled = !ready;
    fwdBtn.disabled = !ready;
    seekEl.disabled = !ready;
    playBtn.textContent = timeline.playing ? "Pause" : "Play";
  }

  function updateRoomMetaUI() {
    if (!session || !roomState) return;
    roomCodeEl.textContent = session.code;
    if (roomState.reconnectingRole) {
      peopleBadge.textContent = `${roomState.connectedCount} / ${roomState.maxDevices} connected · Friend reconnecting`;
    } else {
      peopleBadge.textContent = `${roomState.connectedCount} / ${roomState.maxDevices} connected`;
    }
    updateVerificationUI();
    updateControlsGate();
  }

  // Scheduled Playback & Drift Correction
  function clearPendingCommand() {
    if (pendingCmdTimer) {
      clearTimeout(pendingCmdTimer);
      pendingCmdTimer = null;
    }
  }

  function applyTimelineState(cmd, isImmediateSnapshot = false) {
    if (cmd.seq < lastAppliedSeq) return;
    if (!isImmediateSnapshot && cmd.seq === lastAppliedSeq) return;
    lastAppliedSeq = cmd.seq;

    clearPendingCommand();
    const execTime = Number.isFinite(cmd.execTime) ? cmd.execTime : cmd.serverTime || sharedNow();
    timeline = {
      playing: !!cmd.playing,
      position: Number.isFinite(cmd.position) ? cmd.position : 0,
      execTime,
      seq: cmd.seq,
    };
    updateControlsGate();

    const execute = () => {
      pendingCmdTimer = null;
      if (!mediaLoaded || video.readyState < 1) return;

      const lateSec = timeline.playing ? Math.max(0, (sharedNow() - timeline.execTime) / 1000) : 0;
      const targetPos = clampPos(timeline.position + lateSec);
      video.playbackRate = 1.0;

      if (Math.abs(video.currentTime - targetPos) > (timeline.playing ? 0.15 : 0.05)) {
        video.currentTime = targetPos;
      }

      if (timeline.playing) {
        if (!video.ended) {
          video.play().then(() => {
            tapPlayOverlay.hidden = true;
          }).catch(() => {
            tapPlayOverlay.hidden = false;
            setStatus("Tap the video overlay to allow playback on this browser.");
          });
        }
        requestWakeLock();
      } else {
        if (!video.paused) video.pause();
        tapPlayOverlay.hidden = true;
        releaseWakeLock();
      }
      updateControlsGate();
    };

    const delay = isImmediateSnapshot ? 0 : timeline.execTime - sharedNow();
    if (delay > 5) {
      pendingCmdTimer = setTimeout(execute, delay);
    } else {
      execute();
    }
  }

  function correctDrift() {
    if (!timeline.playing || pendingCmdTimer || !roomState || !roomState.ready) return;
    if (!mediaLoaded || video.readyState < 2 || video.seeking || video.ended) return;

    const elapsed = Math.max(0, (sharedNow() - timeline.execTime) / 1000);
    const expectedPos = clampPos(timeline.position + elapsed);
    const driftMs = (expectedPos - video.currentTime) * 1000;
    const absDrift = Math.abs(driftMs);

    if (absDrift > 1000) {
      video.currentTime = expectedPos;
      video.playbackRate = 1.0;
    } else if (absDrift >= 100) {
      video.playbackRate = driftMs > 0 ? 1.05 : 0.95;
    } else if (absDrift <= 50 && video.playbackRate !== 1.0) {
      video.playbackRate = 1.0;
    }

    if (video.paused) {
      video.play().then(() => {
        tapPlayOverlay.hidden = true;
      }).catch(() => {
        tapPlayOverlay.hidden = false;
      });
    }
  }

  // WebSocket Lifecycle
  function connectWebSocket() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    ws = new WebSocket(`${proto}//${location.host}`);
    updateSyncPill();

    ws.onopen = () => {
      wsReconnectDelay = 700;
      clockSynced = false;
      updateSyncPill();
      startClockSync();

      if (clockResyncTimer) clearInterval(clockResyncTimer);
      clockResyncTimer = setInterval(startClockSync, CLOCK_RESYNC_MS);

      if (session) {
        sendWs({
          type: "join_room",
          code: session.code,
          token: session.token,
          reconnect: true,
        });
      } else if (pendingAction) {
        const action = pendingAction;
        pendingAction = null;
        sendWs(action);
      }
    };

    ws.onmessage = event => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== "string") return;

      switch (msg.type) {
        case "clock_pong":
          return handleClockPong(msg);

        case "room_joined":
          session = { code: msg.code, token: msg.token, role: msg.role };
          roomState = msg.state;
          lastAppliedSeq = 0;
          lobbyEl.hidden = true;
          roomEl.hidden = false;
          setStatus(
            msg.reconnected
              ? "Reconnected to room."
              : msg.role === "host"
                ? "Room created. Share the code and select your video file."
                : "Joined room. Select your video file."
          );
          updateRoomMetaUI();
          if (clockSynced) {
            sendWs({ type: "rtt_report", rtt: currentRtt, offset: clockOffset });
          }
          if (msg.reconnected && myFileHash && roomState.files[session.role] !== myFileHash) {
            sendWs({ type: "file_hash", hash: myFileHash });
          }
          if (roomState) {
            applyTimelineState({
              seq: roomState.seq,
              playing: roomState.playing,
              position: roomState.position,
              execTime: roomState.serverTime,
              serverTime: roomState.serverTime,
            }, true);
          }
          return;

        case "role_updated":
          if (session) {
            session.role = msg.role;
            session.token = msg.token;
            setStatus("You are now the room host.");
            updateRoomMetaUI();
          }
          return;

        case "room_state":
          roomState = msg.state;
          updateRoomMetaUI();
          if (roomState && !roomState.playing && timeline.playing) {
            applyTimelineState({
              seq: roomState.seq,
              playing: false,
              position: roomState.position,
              execTime: roomState.serverTime,
              serverTime: roomState.serverTime,
            }, true);
          }
          return;

        case "scheduled_command":
          return applyTimelineState(msg, false);

        case "sync_heartbeat":
          if (msg.seq >= lastAppliedSeq && timeline.playing && !pendingCmdTimer) {
            timeline.position = msg.position;
            timeline.execTime = msg.serverTime;
            correctDrift();
          }
          return;

        case "peer_status":
          setStatus(msg.message, msg.status === "reconnecting");
          return;

        case "error":
          setStatus(msg.message || "Server error.", true);
          if (msg.code === "RECONNECT_EXPIRED" || msg.code === "ROOM_EXPIRED") {
            resetToLobby(msg.message);
          }
          return;
      }
    };

    ws.onclose = () => {
      if (clockResyncTimer) {
        clearInterval(clockResyncTimer);
        clockResyncTimer = null;
      }
      clearPendingCommand();
      if (!video.paused) video.pause();
      timeline.playing = false;
      releaseWakeLock();
      updateSyncPill();
      updateControlsGate();

      if (session) {
        setStatus("Connection lost. Attempting to reconnect...", true);
      }

      if (wsReconnectTimer) clearTimeout(wsReconnectTimer);
      wsReconnectTimer = setTimeout(() => {
        wsReconnectTimer = null;
        wsReconnectDelay = Math.min(5000, Math.round(wsReconnectDelay * 1.5));
        connectWebSocket();
      }, wsReconnectDelay);
    };
  }

  function resetToLobby(notice) {
    clearPendingCommand();
    releaseWakeLock();
    if (hashWorker) {
      hashWorker.postMessage({ type: "cancel" });
    }
    if (video.src) {
      URL.revokeObjectURL(video.src);
      video.removeAttribute("src");
      video.load();
    }
    session = null;
    roomState = null;
    mediaLoaded = false;
    myFileHash = null;
    isHashing = false;
    lastAppliedSeq = 0;
    timeline = { playing: false, position: 0, execTime: 0, seq: 0 };

    fileInput.value = "";
    fileNameEl.textContent = "No file selected";
    hashProgressWrap.hidden = true;
    tapPlayOverlay.hidden = true;
    seekEl.value = 0;
    seekEl.max = 0;
    timeDisplay.textContent = "0:00 / 0:00";

    roomEl.hidden = true;
    lobbyEl.hidden = false;
    updateControlsGate();
    if (notice) setStatus(notice, true);
  }

  // Lobby Handlers
  function dispatchOrQueue(payload) {
    if (sendWs(payload)) return;
    pendingAction = payload;
    connectWebSocket();
    setStatus("Connecting to server...");
  }

  createBtn.onclick = () => {
    setStatus("");
    dispatchOrQueue({ type: "create_room" });
  };

  function submitJoin() {
    const code = codeIn.value.trim().toUpperCase();
    if (!code) {
      setStatus("Enter a 6-character room code.", true);
      codeIn.focus();
      return;
    }
    setStatus("");
    dispatchOrQueue({ type: "join_room", code });
  }

  joinBtn.onclick = submitJoin;
  codeIn.addEventListener("input", () => {
    codeIn.value = codeIn.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  });
  codeIn.addEventListener("keydown", e => {
    if (e.key === "Enter") submitJoin();
  });

  copyBtn.onclick = async () => {
    if (!session) return;
    try {
      await navigator.clipboard.writeText(session.code);
      const prev = copyBtn.textContent;
      copyBtn.textContent = "Copied!";
      setTimeout(() => { copyBtn.textContent = prev; }, 1400);
    } catch {
      setStatus(`Room code: ${session.code}`);
    }
  };

  leaveBtn.onclick = () => {
    sendWs({ type: "leave_room" });
    resetToLobby("Left the room.");
  };

  // File Selection & Web Worker Chunked SHA-256
  function ensureHashWorker() {
    if (hashWorker) return hashWorker;
    hashWorker = new Worker("/hash-worker.js");
    hashWorker.onmessage = event => {
      const msg = event.data || {};
      if (msg.jobId !== hashJobId) return;

      if (msg.type === "progress") {
        hashProgressWrap.hidden = false;
        hashLabel.textContent = "Verifying SHA-256 fingerprint...";
        hashPercent.textContent = `${msg.percent}%`;
        hashBar.style.width = `${msg.percent}%`;
      } else if (msg.type === "done") {
        isHashing = false;
        myFileHash = msg.hash;
        hashLabel.textContent = `SHA-256 verified (${msg.durationMs} ms)`;
        hashPercent.textContent = "100%";
        hashBar.style.width = "100%";
        sendWs({ type: "file_hash", hash: msg.hash });
        updateVerificationUI();
        updateControlsGate();
      } else if (msg.type === "error") {
        isHashing = false;
        myFileHash = null;
        hashProgressWrap.hidden = true;
        setStatus(msg.message || "Failed to hash file.", true);
        updateVerificationUI();
        updateControlsGate();
      }
    };
    return hashWorker;
  }

  fileInput.onchange = () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;

    mediaLoaded = false;
    myFileHash = null;
    isHashing = true;
    hashJobId++;

    if (video.src) URL.revokeObjectURL(video.src);
    video.playbackRate = 1.0;
    video.src = URL.createObjectURL(file); // Local playback only, zero upload

    fileNameEl.textContent = `${file.name} (${formatBytes(file.size)})`;
    hashProgressWrap.hidden = false;
    hashLabel.textContent = "Verifying SHA-256 fingerprint...";
    hashPercent.textContent = "0%";
    hashBar.style.width = "0%";
    setStatus("");
    updateVerificationUI();
    updateControlsGate();

    ensureHashWorker().postMessage({ type: "hash", file, jobId: hashJobId });
  };

  video.onloadedmetadata = () => {
    mediaLoaded = true;
    seekEl.max = Number.isFinite(video.duration) ? video.duration : 0;
    timeDisplay.textContent = `${formatTime(video.currentTime)} / ${formatTime(video.duration)}`;
    updateControlsGate();
  };

  video.onerror = () => {
    mediaLoaded = false;
    updateControlsGate();
    setStatus("This browser cannot play the selected file format. Try MP4 (H.264 + AAC) or WebM.", true);
  };

  // Playback Controls
  function sendControl(action, position) {
    if (!roomState || !roomState.ready || !mediaLoaded || isHashing) {
      setStatus("Both devices must connect and verify matching video files first.", true);
      return;
    }
    const pos = clampPos(position);
    sendWs({ type: "control", action, position: pos, playing: timeline.playing });
  }

  playBtn.onclick = () => {
    const wantPlay = !timeline.playing;
    if (wantPlay && mediaLoaded && roomState && roomState.ready) {
      // Prime autoplay permission within the direct tap gesture without advancing ahead of T_exec
      video.play().then(() => {
        if (pendingCmdTimer || !timeline.playing) video.pause();
      }).catch(() => {});
    }
    const pos = video.ended ? 0 : video.currentTime;
    sendControl(wantPlay ? "play" : "pause", pos);
  };

  backBtn.onclick = () => sendControl("seek", video.currentTime - 10);
  fwdBtn.onclick = () => sendControl("seek", video.currentTime + 10);

  seekEl.oninput = () => {
    draggingSeek = true;
  };
  seekEl.onchange = () => {
    draggingSeek = false;
    sendControl("seek", Number(seekEl.value));
  };

  tapPlayBtn.onclick = () => {
    video.play().then(() => {
      tapPlayOverlay.hidden = true;
      correctDrift();
    }).catch(() => {});
  };

  fullBtn.onclick = () => {
    if (video.requestFullscreen) video.requestFullscreen().catch(() => {});
    else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
  };

  // Periodic loops: drift check + UI progress + client position heartbeat
  setInterval(() => {
    if (mediaLoaded) {
      correctDrift();
      if (!draggingSeek) seekEl.value = video.currentTime;
      if (Number.isFinite(video.duration)) {
        timeDisplay.textContent = `${formatTime(video.currentTime)} / ${formatTime(video.duration)}`;
      }
    }
  }, UI_TICK_MS);

  setInterval(() => {
    if (session && timeline.playing && roomState && roomState.ready && mediaLoaded) {
      sendWs({
        type: "heartbeat",
        position: video.currentTime,
        playing: !video.paused,
      });
    }
  }, HEARTBEAT_SEND_MS);

  // Pre-fill room code from ?room=XXXXXX if present
  const urlParams = new URLSearchParams(location.search);
  const initialRoom = (urlParams.get("room") || "").trim().toUpperCase();
  if (initialRoom.length === 6) {
    codeIn.value = initialRoom;
  }

  // Register Service Worker
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }

  connectWebSocket();
})();
