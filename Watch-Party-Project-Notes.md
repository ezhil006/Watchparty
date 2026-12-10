# Offline-first synchronized watch party: project notes

Last updated: 10 December 2026

This file records the idea, how it changed, what has been built, what has only been planned, and the steps to finish it. Anything marked "not tested" is an estimate or a plan, not a measured result.

---

## 1. The idea in one paragraph

Two people each hold the **same movie file on their own phone**. The movie is never streamed between them. Only tiny messages (play, pause, skip, "what time is it?") travel over whatever connection exists, so the film plays without network buffering and both people watch the same moment together.

---

## 2. Requirements as they became clear

| # | Requirement | Where it came from |
|---|---|---|
| 1 | Two users watch together, in sync | The watch-party idea |
| 2 | Pause, play, forward and backward affect both devices | The control requirement |
| 3 | The movie must not depend on any network, so no buffering | "Both users already have the file locally" |
| 4 | Only the control signals need a medium to travel over | Same message |
| 5 | Works when the two users are on separate mobile networks | The two-network scenario |
| 6 | Low latency, with no visible lag | The "scheduled commands" discussion |
| 7 | Both devices must be sure they hold the exact same movie | The file identity discussion |
| 8 | Delivered as a PWA (installable web app) | Latest decision |

---

## 3. How the idea evolved (decision log)

| Step | Question | Answer and decision |
|---|---|---|
| 1 | Can two phones video-call with no network, using an "offline fetch" app? | Not with offline fetch alone. A call needs some physical path. Direct links (Wi-Fi Direct, a phone hotspot with mobile data off) can carry it. |
| 2 | Can we drop the network provider entirely? | The provider (SIM, router) can go, but a **medium** must still carry the signal. Options: direct radio, cable, light, directional antennas. |
| 3 | Switch to a watch party: upload a 2 GB movie to a central platform and stream it to both | Feasible. **Sync the controls, not the video.** Both devices play the movie and exchange small messages. |
| 4 | Architecture diagram v1 | Sync service, media service, movie storage, two devices, optional video chat. |
| 5 | Flow: host creates room code, guest joins, host uploads, both play in sync | Built as **version 1** (see section 6). |
| 6 | The movie must not need any network | Changed to **version 2**: each device plays its own copy, and nothing is uploaded. |
| 7 | How do two phones on separate mobile networks connect? | Both connect out to an **online meeting point** (server). A server relay is simpler than direct phone-to-phone. |
| 8 | Will sync survive a 1 kbps connection? | Mostly, with delays of several seconds. Not tested. Improvements listed in section 5. |
| 9 | Low latency with no visible lag | Use **scheduled commands on a shared clock**. A real "no visible lag" cannot be promised on every network. |
| 10 | How does the system know both files are the same? | A fingerprint check. Currently size plus three sampled pieces. Planned upgrade to SHA-256. |
| 11 | Build as a PWA | Needs HTTPS. The laptop-over-hotspot setup does not fit a PWA. Online version first. |

---

## 4. Target design (planned)

### 4.1 Architecture

```
                 +---------------------------------------+
                 |        Sync server (nearby region)    |
                 |  +--------------+  +----------------+ |
                 |  | Clock service|  | Command order  | |
                 |  +--------------+  +----------------+ |
                 +------^------------------------^-------+
                        |  commands, clock checks |
        +---------------+-----+            +------+---------------+
        | Phone A             |  direct    | Phone B              |
        |  Local movie file   |<- - - - - >|  Local movie file    |
        |  Player + scheduler |  (optional)|  Player + scheduler  |
        |  Shared clock       |            |  Shared clock        |
        +---------------------+            +----------------------+
```

The movie never leaves either phone. Only short messages travel.

### 4.2 The five ideas behind it

1. **Match the watches.** Each phone asks the server for the time several times and keeps the difference, so both agree on what "9:00:00.50" means.
2. **Plan the moment.** A command says "pause at clock time T", where T is a fraction of a second ahead. Both phones wait until T, then act together.
3. **Act together.** If the message arrives before T, both act at the same instant.
4. **Correct small gaps.** A phone slightly behind plays about 5% faster for a few seconds. A phone more than a second off jumps to the right spot.
5. **One order for everyone.** If both people press at once, the server numbers the commands and both phones obey the same one. The later one wins.

### 4.3 Example: Asha (Delhi) and Ravi (Chennai)

| Clock time | What happens |
|---|---|
| 9:00:00.00 | Asha taps pause |
| 9:00:00.10 | The server receives it and says "both pause at 9:00:00.50" |
| 9:00:00.20 | Both phones have the instruction and wait |
| 9:00:00.50 | Both pause on the same scene |

If Ravi's signal is weak and the instruction reaches him two seconds late, his phone steps back to the scene where Asha paused. He sees a small jump, and they end up together.

### 4.4 Targets (goals to measure, not results)

- Phones within about 100 ms of each other on good mobile data.
- A response within about half a second of a tap.
- On a very weak or dropping connection, visible lag cannot be avoided. The realistic goal is that both phones agree again within a few seconds.

---

## 5. Network scenarios

| Situation | What works |
|---|---|
| Both phones on one phone's hotspot, mobile data off | Version 2 should work with a laptop as the server. |
| Wi-Fi router with no internet | Should work, unless the router stops devices from seeing each other. |
| Ethernet cable or USB tethering | Should work once both have a local address. |
| Bluetooth tethering | Control messages are tiny, so it may work. Not tested. |
| Two users on separate mobile networks | Needs an online server. Both connect out to it. |
| About 1 kbps | Estimates: a 3-second position update is about 200 bytes (1.5 to 2 seconds), a button press 400 to 600 bytes (3 to 5 seconds). A pause could take 5 to 7 seconds to reach the other phone. Not tested. |

Changes that would help on very weak connections:

1. Use WebSocket instead of web requests, so a command is about 100 bytes.
2. Act immediately on your own phone, then tell the other.
3. Send position updates every 10 seconds instead of 3.
4. Schedule play ("start at 6:55:03") a few seconds ahead.

---

## 6. What has actually been built

### 6.1 Files

| Package | Contents | Purpose |
|---|---|---|
| `watchparty.zip` (version 1) | `server.js`, `index.html` | Host uploads the movie and the server streams it to both. |
| `watchparty-local.zip` (version 2) | `server.js`, `index.html` | Each device plays its own copy. Only control signals travel. |

Both use plain Node.js with no packages to install. Run with `node server.js` and open the printed address on each device.

### 6.2 Modifications from version 1 to version 2

| Area | Version 1 | Version 2 |
|---|---|---|
| Movie | Host uploads up to 2 GB, server streams it with range requests | Removed. Each person picks their own local copy. |
| Server endpoints | `PUT /api/upload`, `GET /video` | Both removed. |
| File check | None | New `POST /api/file` registers a fingerprint. |
| Fingerprint | None | File size plus a hash of three 64 KB pieces (start, middle, end). |
| Ready state | Ready when a video existed | Ready only when at least two devices are connected and all report the same fingerprint. |
| Control commands | Always accepted | Refused with a 409 error until both devices are ready. |
| Disconnects | Room kept playing | Server pauses the room when any device drops. The dropped device also pauses itself. |
| File selection | Host only | Everyone picks their own copy. |
| Playback source | Server URL | A local file URL inside the browser. |
| Buffering | Depends on the network | None over the network. |

### 6.3 How version 2 works (step by step)

1. A laptop runs `node server.js`. It passes messages and never holds the movie.
2. Both devices join the same hotspot or router and open the laptop's address.
3. The host taps **Create room** and gets a 6-digit code. The guest enters it.
4. Each person picks the movie file stored on their own device.
5. Each device computes a fingerprint and sends it to the server.
6. If both fingerprints match, the screen shows **Both ready**.
7. A button press sends a small message, for example `{ "playing": false, "position": 750 }`.
8. The server sends the new state to both devices, stamped with the server's time.
9. Each device works out where the movie should be, allowing for travel time, and moves there.
10. Every 3 seconds the server sends the current position. A device off by under a second changes speed by 5%. A device off by more than a second jumps.

### 6.4 How messages travel

- **Device to server:** a normal web request (`POST`) with the room code and a secret token.
- **Server to devices:** each device keeps one connection open (Server-Sent Events) and the server pushes updates down it.
- **Clock matching:** on joining, each device asks `/api/time` and records the difference from its own clock.
- **Simultaneous presses:** the command that reaches the server last wins.

Note: an earlier diagram and code sample used WebSocket (Socket.IO). The built app uses Server-Sent Events instead because it needs no extra packages.

### 6.5 Version 2 endpoints

| Endpoint | Purpose |
|---|---|
| `GET /` | The web page |
| `GET /api/time` | Server time, for clock matching |
| `POST /api/create` | Creates a room and returns its code and a host token |
| `POST /api/join` | Joins a room by code and returns a guest token |
| `GET /api/events` | Long-lived connection that pushes state to each device |
| `POST /api/file` | Registers a device's file fingerprint and resets the room to paused at 0 |
| `POST /api/control` | Play, pause or seek, refused until both devices are ready |

### 6.6 What was tested

Tested on one machine with two simulated browser devices and a one-minute test clip:

- Play, pause, forward 10 seconds and back 10 seconds stayed within a few hundredths of a second between devices.
- With only one device holding the file, controls were refused.
- After both loaded the file, the room became ready.
- The largest message body sent during playback was 46 bytes.
- A guest leaving paused the host.
- In version 1, a wrong token was refused with a 403 error.

**Not tested:** a 2 GB file, real phones, a real hotspot, Bluetooth tethering, separate mobile networks, slow or dropping connections.

---

## 7. Checking that both files are the same

### 7.1 Current method (built)

The fingerprint is the file size plus a hash of 64 KB samples from the start, middle and end. It catches different versions, incomplete copies and different films.

Limits:

- Two files with the same size and identical sampled spots, but differences elsewhere, would match. This is unlikely by accident.
- The hash used is not a security-grade one.
- The screen cannot tell "the other device hasn't loaded yet" from "the other device has a different file".

### 7.2 Planned upgrade: SHA-256

SHA-256 turns a whole file into a fixed 64-character code. Same file gives the same code, and a tiny change gives a completely different code. It covers every byte.

Plan:

1. Read the file in pieces of about 16 to 64 MB so a 2 GB file does not fill memory.
2. Feed each piece into a running hash, with a progress bar.
3. Send only the final 64-character code to the server.
4. Show a clear message such as "Your file is different from your friend's" when codes differ.
5. Run the check in a background worker and remember the result.

Catches:

- The browser's built-in SHA-256 cannot handle a file that size in one step. Use a small library that hashes piece by piece, or hash each piece and then hash the list of piece codes.
- The built-in version works only on secure (HTTPS) pages.
- An estimate of 10 to 30 seconds for a 2 GB file has not been measured. Older phones may take longer.

---

## 8. PWA plan

A PWA is a website installed to the home screen. One codebase would serve Android, iPhone and laptops.

### 8.1 What it adds

- Install from the browser with no app store.
- The app screens open with no internet, from saved files. Syncing still needs a connection.
- Plays directly from the phone's storage.
- Can ask the phone to keep the screen on during the film.

### 8.2 What changes

| Topic | Effect |
|---|---|
| HTTPS | Required to install. Plain `http://` local addresses cannot be installed. |
| Hotspot with laptop server | A secure page cannot talk to a plain `http` laptop, so this mode does not fit a PWA. A no-internet mode would need a direct phone-to-phone link. Not tested. |
| SHA-256 | Works properly on HTTPS. |
| iPhone | Needs a recent iOS (16.4 or later) to install. Playback and syncing pause when the screen locks or you switch apps. |
| Video format | iPhones play MP4 (H.264 and AAC) but not WebM or MKV. Use MP4. |
| First play | Phones require a tap before video plays. |

---

## 9. Known gaps in the current build

- No limit of two people per room.
- Room codes can be guessed. There is no protection against repeated tries.
- Rooms are never cleaned up.
- Plain HTTP only. No HTTPS.
- Commands are applied when they arrive. The scheduled-moment method is not built yet.
- No shared-clock refinement. The clock offset is measured once, with one request.
- Uses web requests plus Server-Sent Events, not WebSocket.
- No direct phone-to-phone link.
- Not a PWA yet.
- Any dropped connection pauses the room, including a page reload.

---

## 10. Build process from here

Each step has a "done when" check.

| Step | Work | Done when |
|---|---|---|
| 1 | Move the server online with HTTPS. Add room protection (two-person limit, code-guess limits, cleanup of old rooms). | Two phones on different mobile networks can join one room. |
| 2 | Switch to WebSocket. Add repeated clock checks, command numbering and scheduled commands with a lead time that adapts to the connection. | A simulated 100 to 300 ms delay keeps the two players aligned. |
| 3 | Add SHA-256 checking with progress and a clear mismatch message. | Two identical copies match. A file changed by one byte does not. |
| 4 | Wrap as a PWA: install file, saved app screens, icon, keep-screen-on. | It installs on an Android phone and an iPhone and opens with no signal. |
| 5 | Measure with real phones and a real 2 GB movie. | Gap between phones and response delay recorded against the section 4.4 targets. |
| 6 | Test on weak networks (very slow and dropping connections). | Phones agree again within a few seconds after a drop. |
| 7 | Optional: direct phone-to-phone link (WebRTC) for lower delay, and a no-internet mode. | A measured delay improvement, or a decision to skip it. |

---

## 11. Glossary

| Term | Plain meaning |
|---|---|
| Server | A computer that passes messages between the two phones |
| Room code | The 6-digit number that links the two devices |
| Fingerprint or hash | A short code made from a file, used to compare files without sending them |
| SHA-256 | A standard way of making a very reliable 64-character fingerprint |
| Drift | When one phone slowly gets ahead of or behind the other |
| Latency | The delay between pressing a button and something happening |
| PWA | A website you can install and open like an app |
| HTTPS | The secure form of a web address |
| WebSocket / Server-Sent Events | Ways of keeping a connection open so the server can push messages |
| WebRTC | A way for two devices to connect directly, often used for video calls |
