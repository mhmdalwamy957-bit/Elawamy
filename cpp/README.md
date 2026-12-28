# ElaWamy Global Realtime (C++)

A C++20 WebSocket service for authenticated live-presence counts and WebRTC signaling. Existing Firebase Authentication, Firestore profiles, and persistent direct messages remain the source of truth for user accounts and message history.

## Render deployment

The repository-root \`render.yaml\` describes a Docker Web Service named \`elawamy-global-realtime\`, using the free compute plan and \`/health\` health check. Connect the \`mhmdalwamy957-bit/Elawamy\` repository in Render and deploy the Blueprint. The expected browser endpoint is \`wss://elawamy-global-realtime.onrender.com/ws\`; update \`window.ELAWAMY_REALTIME_WS_URL\` in the site if Render assigns a different hostname.

Required environment configuration:

- \`PORT\`: supplied by Render; defaults to \`10000\` locally.
- \`ELAWAMY_ALLOWED_ORIGINS\`: comma-separated allowed browser origins. Defaults to \`https://elawamy-8d7e9.web.app\`.
- \`ELAWAMY_ALLOW_NO_ORIGIN\`: optional \`true\` only for a trusted native client that cannot send an Origin header. Leave disabled for browser traffic.

The service verifies Firebase ID-token RS256 signatures against Google's Secure Token certificates and checks the project audience, issuer, subject, and time claims. It does not accept an unsigned/decoded token. Tokens and message payloads are never written to logs.

## WebSocket protocol

Connect to \`/ws\`, then authenticate as the first text frame:

\`\`\`json
{"type":"auth","token":"FIREBASE_ID_TOKEN"}
\`\`\`

After \`auth:ok\`, the client sends \`{"type":"ping"}\` every 25 seconds and may use:

- \`presence:get\` → \`presence:count\` (number of authenticated user IDs with a live socket; not a public user list).
- \`signal\` with \`to\`, and \`signal: { "kind": "offer|answer|ice|hangup", "payload": { ... } }\` for a signed-in peer. The server forwards it only to an authenticated active recipient.
- \`room:create\` → a cryptographically random 128-bit room ID.
- \`room:join\`, \`room:leave\`, and \`room:signal\` for ephemeral call-room membership and group WebRTC signaling. Room IDs are bearer invite codes; share them only with intended participants. Rooms are limited to 8 online members and are held in memory.

This service is a signaling and live-presence layer, not a media relay. Audio/video still requires a browser call UI, user-media permission, STUN, and a reliable TURN service for restrictive NAT/mobile networks. Room signaling does not itself create persistent group-chat history; group messages must remain in an authenticated database collection. The server does not store chat messages, locations, or profile data.

## Local build

\`\`\`sh
cmake -S cpp -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --parallel 2
PORT=10000 ./build/elawamy-realtime
curl http://127.0.0.1:10000/health
\`\`\`

Dependencies: C++20, Boost.System, Boost.JSON, and OpenSSL.
