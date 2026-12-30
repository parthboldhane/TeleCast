# TeleCast

Turning Distance into Togetherness.

TeleCast is a watch-together app. The current foundation includes nickname entry, in-memory rooms, room codes and invitation links, participant presence, reconnect handling, and shared YouTube playback.

## Requirements

- Node.js 22 or newer
- npm

## Install

From the project root, install the frontend and separate server dependencies:

```bash
npm install
npm --prefix server install
```

## Run locally

Start the frontend and server in separate terminals from the project root.

Terminal 1:

```bash
npm run dev
```

Terminal 2:

```bash
npm run server:dev
```

Open the Vite URL, normally `http://localhost:5173`. The room server listens on `http://localhost:3001` by default.

## Server configuration

Set these environment variables before starting the server:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3001` | HTTP and Socket.IO server port |
| `CORS_ORIGINS` | `http://localhost:5173` | Comma-separated allowed frontend origins |
| `ROOM_CAPACITY` | `2` | Maximum participants per room |
| `ROOM_EMPTY_TTL_MS` | `1800000` | How long an empty room remains joinable |
| `ROOM_RECONNECT_GRACE_MS` | `15000` | Reconnect window before a disconnected participant is removed |

Room state is held in server memory and is cleared when the server restarts. Keep the server running while participants use rooms.

The frontend can use another server URL through `VITE_SERVER_URL`; its default is `http://localhost:3001`.

## YouTube playback

Either room participant can paste a YouTube watch, `youtu.be`, Shorts, or embed URL. The server validates the URL and video ID, then stores the shared play, pause, and seek state in memory. The YouTube IFrame Player API loads the video in each participant's browser. Volume and mute are local to each browser. Some videos disable embedding, and browsers may block automatic playback; the room shows an error or a **Click to sync** button in those cases.

## Checks

```bash
npm run build
npm run lint
npm test
```

The tests connect separate Socket.IO clients and cover room creation, joining, capacity, reconnection, host-only closure, empty-room expiry, YouTube URL parsing, playback commands, member-only access, and late-join state.
