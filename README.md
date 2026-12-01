# TextLink

A small, static, peer-to-peer text sharing website. Send links, notes and code between two browsers using a reliable, ordered WebRTC DataChannel. There is no application backend, signaling service, account, analytics, external asset or build step.

## Deploy to GitHub Pages

1. Create a GitHub repository and upload the **contents of this folder** (including `index.html` and `.nojekyll`) into its root.
2. Open **Settings → Pages**. Under **Build and deployment**, select **Deploy from a branch**.
3. Choose `main` (or your default branch) and `/ (root)`, then **Save**.
4. Open the HTTPS Pages URL shown in Settings, usually `https://USERNAME.github.io/REPOSITORY/`.

All links are relative and work in a project-site subdirectory. No npm install, build, API keys or environment variables are needed. If the site is already public, do not put private data into the repository.

## Use

- Open the website on both devices. Prefer the same Wi-Fi or LAN.
- Device A: select **Create a session**, then copy its offer code to Device B.
- Device B: select **Join a session**, paste A's offer, choose **Generate answer**, and send the answer code back to A.
- Device A: paste B's answer, select **Connect**, and wait for both pages to display **Connected**.
- Both devices can now send text. Use the Copy button on any message. Ctrl/Command + Enter also sends a message.
- Exchange connection codes through an existing trusted channel (for example, a messenger). Codes are not short room PINs and cannot be resolved by the hosting server.

## Privacy and limitations

- By default the browser uses no STUN or TURN servers. Same-network direct connections are the primary use case. Some Wi-Fi networks isolate clients or block local WebRTC.
- For separate networks, both devices may enable **Try connecting across networks** before starting. This opts into a public Google STUN service (`stun:stun.l.google.com:19302`), which can see their network address. STUN discovers addresses; it does not carry messages. Direct connectivity is not guaranteed, especially under restrictive NAT/firewalls. There is no TURN relay or automatic peer discovery.
- WebRTC encrypts data in transit. Connection codes include SDP/ICE information and certificate fingerprints and are not identity-verified by a server. Share them only with the intended peer using a trusted channel; do not post them publicly.
- The page needs to stay open on both devices. Messages are in browser memory; reloading or resetting clears the history. Clearing messages affects this browser only, not the peer or clipboard. There are no cookies or persistent chat storage in this application. The hosting provider can still log ordinary page requests.
- Each message is capped at 1 MiB of UTF-8. The app splits it into binary chunks, uses backpressure and acknowledges delivery. The interface retains at most 50 messages or 4 MiB of text, whichever limit is reached first. Older messages are removed from the view.
- No QR scanner, file transfers, automatic clipboard reading, offline PWA cache, group sessions or TURN fallback. Clipboard actions depend on browser permissions; ordinary selection/copy/paste is the fallback. This app is designed for modern browsers over HTTPS.

## Local development

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000/` in two browser windows. The localhost origin is typically treated as secure by browsers. Use HTTPS for deployment or testing on a different device.

## Validation status

The source passed JavaScript syntax checks. Chromium rendered the desktop, mobile-width and dark interfaces. Automated tests using an in-memory mock transport covered code exchange, invalid codes, two-way Unicode messages, delivery receipts, an exact 1 MiB message, concurrent transfers, limits and reset. Native Chromium generated a WebRTC offer, but the managed environment blocked local network access and provided no ICE candidates; a real network transfer has not yet been verified. Test with two physical devices after deploying.
