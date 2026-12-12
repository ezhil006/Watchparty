// Web Worker: hardware-accelerated chunked SHA-256 hashing in 32 MB slices.
// Keeps peak memory around 32 MB even for 2 GB+ video files.

const CHUNK_SIZE = 32 * 1024 * 1024; // 32 MB
let activeJobId = 0;

// Compact pure-JS SHA-256 fallback for non-secure LAN contexts where crypto.subtle is unavailable
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Fallback(buffer) {
  const bytes = new Uint8Array(buffer);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const W = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) outView.setUint32(i * 4, H[i], false);
  return out;
}

async function digestSha256(buffer) {
  if (self.crypto && self.crypto.subtle) {
    const digest = await self.crypto.subtle.digest("SHA-256", buffer);
    return new Uint8Array(digest);
  }
  return sha256Fallback(buffer);
}

function toHex(bytes) {
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

self.onmessage = async event => {
  const { type, file, jobId } = event.data || {};
  if (type === "cancel") {
    activeJobId++;
    return;
  }
  if (type !== "hash" || !file) return;

  const myJobId = jobId || ++activeJobId;
  activeJobId = myJobId;

  if (file.size === 0) {
    self.postMessage({ type: "error", jobId: myJobId, message: "Selected file is empty (0 bytes)." });
    return;
  }

  const startedAt = performance.now();
  try {
    const totalBytes = file.size;
    const totalChunks = Math.ceil(totalBytes / CHUNK_SIZE);
    // Combine 8-byte file length + 32-byte SHA-256 digest per slice
    const summaryBuffer = new Uint8Array(8 + totalChunks * 32);
    const summaryView = new DataView(summaryBuffer.buffer);
    summaryView.setBigUint64(0, BigInt(totalBytes), false);

    self.postMessage({ type: "progress", jobId: myJobId, percent: 0, processedBytes: 0, totalBytes });

    let chunkIndex = 0;
    for (let offset = 0; offset < totalBytes; offset += CHUNK_SIZE) {
      if (myJobId !== activeJobId) return; // superseded by newer file selection

      const end = Math.min(offset + CHUNK_SIZE, totalBytes);
      const sliceBuffer = await file.slice(offset, end).arrayBuffer();
      if (myJobId !== activeJobId) return;

      const chunkDigest = await digestSha256(sliceBuffer);
      summaryBuffer.set(chunkDigest, 8 + chunkIndex * 32);
      chunkIndex++;

      const percent = Math.min(99, Math.round((end / totalBytes) * 100));
      self.postMessage({
        type: "progress",
        jobId: myJobId,
        percent,
        processedBytes: end,
        totalBytes,
      });
    }

    if (myJobId !== activeJobId) return;
    const finalDigest = await digestSha256(summaryBuffer.buffer);
    const hash = toHex(finalDigest);

    self.postMessage({ type: "progress", jobId: myJobId, percent: 100, processedBytes: totalBytes, totalBytes });
    self.postMessage({
      type: "done",
      jobId: myJobId,
      hash,
      fileSize: totalBytes,
      durationMs: Math.round(performance.now() - startedAt),
    });
  } catch (err) {
    if (myJobId !== activeJobId) return;
    self.postMessage({
      type: "error",
      jobId: myJobId,
      message: err && err.message ? err.message : "Failed to hash file.",
    });
  }
};
