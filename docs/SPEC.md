TeleCast

Turning Distance into Togetherness.

Project Feature Specification — Version 1.0


# Project Overview

TeleCast is a private watch-together platform that lets friends watch movies and web series remotely, synchronize playback, share screens, and communicate in real time. Hosts can create rooms for two or five people.


# 1. User Entry and Nickname

- No sign-up, login, email address, or phone number is required.
- On the first visit, users enter a nickname.
- Save the nickname in the browser using localStorage and automatically load it on later visits.
- Allow users to edit their nickname.
- If browser data is cleared or another browser/device is used, ask the user to enter a nickname again.
- Use a separate random participant/session identifier; do not treat the nickname as authentication.

# 2. Home Page

- Display the TeleCast name and tagline: “Turning Distance into Togetherness.”
- Show a welcome message using the saved nickname.
- Provide clear Create Room and Join Room actions.
- Allow users to enter a room code and edit their nickname.
- Use a responsive interface that works on desktop and mobile browsers.

# 3. Create Room

- Generate a unique room ID when a user creates a room.
- Let the host choose a room size of two or five people before creation.
- Enforce the selected room size on the server when participants join.
- Automatically add the creator to the room.
- Generate a shareable invitation link and a short room code.
- Provide a copy-link action and allow sharing through the device's available share options.
- Show the participants currently in the room.
- Allow the room creator to close the room.
- Expire rooms after they become empty or inactive for a configured period.

# 4. Join Room

- Allow joining through an invitation link or room code.
- Use the locally saved nickname, or ask for one if none is saved.
- Show a useful error for invalid, expired, or unavailable rooms.
- Notify participants when someone joins or leaves.
- Support reconnecting to an active room after a temporary network interruption.

# 5. YouTube Integration

- Allow a participant to paste a supported YouTube video URL.
- Load the video using the YouTube IFrame Player API.
- Show the video within the TeleCast room.
- Support individual videos first; playlist support can be considered later.
- Allow any participant to select or change the video.
- Handle unavailable, private, age-restricted, or embedding-disabled videos with a clear message.

# 6. Two-Way Playback Controls

- All participants can play, pause, resume, seek forward, and seek backward.
- All participants can select or change the current video.
- Broadcast playback commands and playback position to the room in real time.
- Use a shared playback state and prevent synchronization events from triggering feedback loops.
- Apply a clear conflict rule when commands happen at nearly the same time, such as accepting the latest valid command.
- Periodically compare playback positions and correct meaningful drift.
- Keep each participant's volume and mute settings local to their own device.

# 7. Screen Sharing

- Allow any participant to start and stop screen sharing.
- Offer browser-supported choices such as a browser tab, application window, or entire screen.
- Show the shared screen to every other participant using WebRTC.
- Display a clear sharing status and notify the room when sharing starts or stops.
- Handle permission denial, browser limitations, and unexpected sharing termination.
- Support shared-tab audio where the browser and selected source allow it.
- Note that DRM-protected streaming services may block capture or show a black screen; screen sharing is not a workaround for those restrictions.

# 8. Live Text Chat

- Provide real-time text messages inside the room.
- Display the sender's nickname and message time.
- Support basic emoji and automatic scrolling to recent messages.
- Show join and leave notifications and an unread-message indicator where practical.
- Keep chat room-scoped and clear temporary chat data when the room expires.

# 9. Voice Chat

- Allow participants to communicate using real-time audio over WebRTC.
- Provide microphone mute and unmute controls.
- Show microphone and connection status.
- Handle microphone permission requests and audio reconnection.
- Make voice chat optional so users can watch without enabling a microphone.

# 10. Room and Participant Controls

- Show the participant list and each participant's nickname.
- Give all participants equal playback-control permissions by default.
- Show who is currently sharing a screen.
- Allow the room creator to close the room and optionally transfer room ownership.
- Support the room capacity selected by the host, up to five participants.

# 11. Interface and Reliability

- Use a clean, dark, cinematic visual theme.
- Make the interface responsive across common desktop and mobile screen sizes.
- Provide loading states, connection indicators, and clear error messages.
- Add copy-room-code and copy-invitation-link actions.
- Consider keyboard shortcuts for common playback actions.
- Test reconnection, simultaneous playback commands, browser permissions, and different network conditions.

# 12. Future Streaming Platform Integrations

- YouTube is the initial integration target because it offers an embeddable player API.
- Investigate Netflix, JioHotstar, and Crunchyroll integrations separately.
- Do not assume these services allow third-party embedding or remote playback control; their APIs, terms, DRM, and browser restrictions must be checked.
- A companion browser extension may be investigated where permitted and technically feasible.
- Each viewer should use their own authorized access. TeleCast will not host, copy, or redistribute copyrighted movies or series.

# Suggested Technology Stack


| Layer | Suggested Technology |
| --- |--- |
| Frontend | React + Vite |
| Styling | Tailwind CSS |
| Backend | Node.js + Express |
| Real-time events | Socket.IO |
| YouTube player | YouTube IFrame Player API |
| Screen and voice communication | WebRTC |
| Nickname persistence | Browser localStorage |
| Room state | Server memory initially; Redis later if needed |
| Deployment | Vercel for frontend; a suitable Node.js host for backend |


# Recommended Development Order

1. Project setup, visual foundation, nickname entry, and browser persistence.
2. Room creation, room joining, invitation links, room codes, and participant presence.
3. YouTube player integration and two-way playback synchronization.
4. WebRTC screen sharing.
5. Real-time text chat.
6. Optional WebRTC voice chat.
7. Reliability improvements, responsive polish, and browser testing.
8. Research and add other streaming-platform integrations only where supported.

# Initial MVP Scope

The recommended first release should focus on nickname entry without accounts, private room creation and joining, YouTube playback, two-way synchronized controls, and screen sharing. Chat and voice can follow after the core watch-together experience is stable. The project should remain lightweight and inexpensive to operate.

TeleCast — Turning Distance into Togetherness.
