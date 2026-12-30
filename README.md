# TeleCast

Turning Distance into Togetherness.

TeleCast is a watch-together app with nickname entry, in-memory rooms, invitation links, participant presence, shared YouTube playback, and WebRTC screen sharing.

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
| `NODE_VERSION` | `22` in `render.yaml` | Node.js version used by Render |
| `TURN_URLS` | empty | Optional comma-separated TURN server URLs for WebRTC screen sharing |
| `TURN_USERNAME` | empty | Optional TURN username |
| `TURN_CREDENTIAL` | empty | Optional TURN credential; keep it only in backend environment settings |

Room state is held in server memory and is cleared when the server restarts. Keep the server running while participants use rooms.

The frontend variable is `VITE_SERVER_URL`: it defaults to `http://localhost:3001` in development and must be set to the Render backend URL in production.

`TURN_URLS`, `TURN_USERNAME`, and `TURN_CREDENTIAL` are read only by the backend. A public STUN server is used by default. Set all three TURN variables in Render if the peers need a TURN relay; browser peers receive the values through an authenticated room request. Do not put TURN credentials in Vercel variables or commit real credentials.

## Deploy

1. Create a Render Web Service from this repository using the included `render.yaml` blueprint. It builds and starts the Node server from `server/`, binds to `0.0.0.0`, and checks `/health`.
2. In Render, set `CORS_ORIGINS` to the exact Vercel frontend origin, such as `https://telecast-your-name.vercel.app`. Add any custom frontend origin as a comma-separated value. Do not include a trailing slash.
3. Create a Vercel project from the same repository. Set `VITE_SERVER_URL` to the Render service URL, such as `https://telecast-server.onrender.com`, then deploy. Vite embeds this value during the frontend build, so redeploy Vercel after changing it.
4. Redeploy the Render service after changing CORS settings. Invitation links are built from the frontend origin currently open in the browser, so copied room links use the deployed Vercel domain.

Render's free service may take about a minute to wake. If the first room request arrives while it is starting, TeleCast displays a startup message and keeps retrying the socket connection automatically.

For local development, copy `.env.example` to `.env` if you want to set `VITE_SERVER_URL` explicitly. Copy `server/.env.example` to `server/.env` for backend settings. The server does not load `.env` files itself; export those variables in your shell or use a local environment loader.

## YouTube playback

Either room participant can paste a YouTube watch, `youtu.be`, Shorts, or embed URL. The server validates the URL and video ID, then stores the shared play, pause, and seek state in memory. The YouTube IFrame Player API loads the video in each participant's browser. Volume and mute are local to each browser. Some videos disable embedding, and browsers may block automatic playback; the room shows an error or a **Click to sync** button in those cases.

## Screen sharing

Either room member can start or stop the room's one active screen share. The browser picker can share a tab, window, or display; tab/system audio is requested where the browser supports it. The sharer's local preview is muted. Video and audio travel peer-to-peer with WebRTC; Socket.IO carries room state and signaling only. YouTube playback pauses for everyone when a share starts. Leaving, refreshing, stopping from the browser picker, or losing the sharer's connection clears the share. A returning viewer negotiates a fresh peer connection.

Screen capture requires a secure browser context (localhost or HTTPS) and is unsupported by many mobile browsers. A STUN server is configured by default; TURN is optional and must be configured through the backend variables above for networks that block direct peer connections. Free Render instances may sleep, and a Render restart clears in-memory rooms and active shares.

## Live reactions

Room members can send the nine live emoji reactions from the room panel. Reaction events are relayed through Socket.IO and are not saved in room state. Reactions float beside the YouTube player or over the screen-share video, including its fullscreen view. The animation and shake effects respect the browser's reduced-motion setting.

The bundled animation files in `src/assets/reactions/` are Noto Animated Emoji by Google, licensed under [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). Source: [Google Fonts Noto Animated Emoji](https://googlefonts.github.io/noto-emoji-animation/). The app includes this attribution in the reaction panel.

## Checks

```bash
npm run build
npm run lint
npm test
```

The tests connect separate Socket.IO clients and cover room creation, joining, capacity, reconnection, host-only closure, health checks, empty-room expiry, YouTube URL parsing, playback commands, member-only access, late-join state, screen-share ownership, signaling permissions, share cleanup, and room reaction validation, permissions, and rate limiting.
