# Fire TV Tab Caster (Chrome Extension)

This project lets you cast a Chrome tab (audio + video) to a Fire TV Stick using:

- A Chrome extension (tab capture + sender)
- A local signaling server (WebSocket + static pages)
- A receiver page opened in Fire TV Silk browser

## What this does

- Mirrors a Chrome tab to Fire TV in near real time over your local network
- Sends tab audio when Chrome allows capture for that tab
- Uses WebRTC (peer-to-peer media) with a lightweight signaling server

## What this does not do

- It cannot bypass DRM-protected streams (Netflix, Prime Video, etc.)
- It is not native Google Cast for Fire TV
- Both devices should be on the same Wi-Fi network

## Project structure

- `extension/` - unpacked MV3 Chrome extension
- `server/` - signaling server and receiver web app

## Setup

1. Install dependencies:

```bash
cd server
npm install
```

2. Start signaling server:

```bash
npm start
```

3. Load extension in Chrome:

- Open `chrome://extensions`
- Enable **Developer mode**
- Click **Load unpacked**
- Select the `extension/` folder from this repo

4. On Fire TV Silk browser, open:

```text
http://<YOUR_COMPUTER_IP>:8787/receiver.html?room=<ROOM_ID>
```

You can copy this URL from the extension popup.

5. In Chrome:

- Open the tab you want to mirror
- Click extension icon
- Set signaling URL (example: `ws://<YOUR_COMPUTER_IP>:8787/ws`)
- Click **Start Cast Session**
- Keep the source tab open while casting

## Troubleshooting

- If Fire TV does not connect, verify both devices are on same network and that your firewall allows port `8787`.
- If video is black for protected content, that is expected for DRM streams.
- If no audio, the tab may not expose capturable audio or may be muted.
