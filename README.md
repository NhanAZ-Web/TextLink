# TextLink

Share text directly between two browsers using a reliable, ordered WebRTC DataChannel. Send notes, links and code without an account or a message server. The app has no backend, signaling service, analytics, external assets or build step.

The interface uses only black, white and shades of gray. It follows the system light or dark appearance and adapts to smaller screens.

## Deploy to GitHub Pages

1. Create a GitHub repository. Upload the contents of this folder, including `index.html` and `.nojekyll`, to the repository root.
2. Open **Settings**, then **Pages**. Under **Build and deployment**, select **Deploy from a branch**.
3. Choose `main` or your default branch. Select `/ (root)` and save.
4. Open the HTTPS Pages URL shown in Settings. It usually looks like `https://USERNAME.github.io/REPOSITORY/`.

All asset paths are relative and work in a project site subdirectory. No npm install, build, API keys or environment variables are needed. Do not commit private data to a public repository.

## Connect and share

1. Open the site on both devices. Prefer the same Wi-Fi or LAN.
2. On device A, select **Create a session**. Copy the offer code and share it with device B.
3. On device B, select **Join a session** and paste the offer. Select **Generate answer** and share the answer code with device A.
4. On device A, paste the answer and select **Connect**. Wait until both devices display "Connected".
5. Send text from either device. Use **Copy** on any message. Press Ctrl + Enter or Command + Enter to send with the keyboard.

Exchange connection codes through a trusted channel, such as a private messenger. The codes are not short room PINs. The hosting server cannot resolve them.

Select **Clear** to remove messages from the current browser. Select **Reset** to close the connection and clear the session.

## Privacy and limitations

### Network connection

By default, TextLink uses no STUN or TURN servers. Direct connections on the same network are the primary use case. Some Wi-Fi networks isolate devices or block WebRTC.

For separate networks, enable **Try connecting across networks** on both devices before creating or joining a session. This uses the public Google STUN service at `stun:stun.l.google.com:19302`. STUN can see your network address but does not carry messages. Direct connections are not guaranteed, especially behind restrictive NAT or firewalls. There is no TURN relay or automatic peer discovery.

### Privacy

WebRTC encrypts data in transit. Connection codes contain SDP and ICE information as well as certificate fingerprints. A server does not verify the identity of the other device. Share codes only with the intended peer through a trusted channel. Do not publish them.

Keep both pages open. Messages exist in browser memory only. Reloading or resetting clears the history. Clearing messages affects the current browser, not the other device or the clipboard. The app uses no cookies or persistent chat storage. The hosting provider can still log ordinary page requests.

### Limits

Each message is limited to 1 MiB of UTF-8 text. TextLink splits messages into binary chunks, uses backpressure and acknowledges delivery. The interface keeps at most 50 messages or 4 MiB of text, whichever limit comes first. Older messages are removed from the view.

The app does not provide QR scanning, file transfers, automatic clipboard reading, offline PWA caching, group sessions or TURN fallback. Copy and paste buttons depend on browser permissions. Manual selection, copying and pasting are available as a fallback. Use a modern browser over HTTPS.

## Local development

Serve the project directory with Python.

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000/` in two browser windows. Browsers normally treat localhost as a secure origin. Use HTTPS when deploying the site or testing from another device.

## Validation

The redesigned source passed JavaScript syntax checks. Chromium rendered the light and dark interfaces at widths of 320, 390, 768 and 1440 pixels. The initial and join views had no horizontal page overflow at these widths.

Browser tests with a simulated transport covered offer and answer exchange, invalid codes, clipboard actions, two-way Unicode messages, safe text rendering, the keyboard shortcut, delivery receipts, concurrent transfers, the 1 MiB message limit, both history limits, clearing, reset, reconnection and invalid protocol data. The tests also checked the optional STUN configuration. The simulated transport does not verify actual network connectivity or real clipboard permissions.

Native Chromium generated an offer but found no ICE candidates in the restricted test environment. Local HTTP navigation was also blocked, so browser checks loaded the source directly. A real device-to-device transfer and a live GitHub Pages deployment have not been verified. After deploying, test with two physical devices on the same network and then with optional STUN if needed.
