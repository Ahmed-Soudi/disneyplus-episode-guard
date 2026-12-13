# Disney+ Episode Guard v1.6.1

An experimental, unofficial Chrome/Chromium extension addressing Disney+ switching to another episode while the current episode is playing, even when profile **Autoplay** is disabled.

## Why v1.6 changed strategy

A v1.5 diagnostic report (December 11, 2026) recorded:

- `timeline-reset` at 47.5 seconds, resetting the video clock to 0;
- within approximately 0.6 seconds, `route-changed` with `watchToWatch: true` and `manual: false`;
- zero scripted Next Episode clicks or popup dismissals blocked; and
- `d: null` (the video did not expose a finite duration).

Thus the v1.5 popup guard cannot stop this form of transition, and a countdown based on duration cannot be relied on. Earlier attempts to cancel History API calls also made the player Back button unresponsive.

## v1.6.1 safety update

Reports showed Disney+ repeatedly jumping ahead after the extension restored the same episode during its credits. This version **turns automatic recovery off by default, including for existing installs that had it enabled** (a new explicit opt-in is required). With recovery explicitly re-enabled, the limit is one attempt per episode within ten minutes. This prevents continuous replay at the credits, but **does not stop Disney+ autoplay**. Leave recovery off if that is happening. Monitoring and the independent Exit Player button remain available.

## Behavior

- **Experimental automatic route recovery (off by default):** after an unsolicited watch-to-watch route change while there was recent video playback and no `ended` event, when explicitly enabled, the extension attempts to return to the previous episode with a normal full-page `location.replace`. It then requests a seek to ~12 seconds before the last recorded playback position.
- **No cancellation** of Disney+'s `history.pushState`, `history.replaceState`, video source setters, Back/Exit controls, popup clicks, rewind, or keyboard events.
- **Independent Exit Player** button appears throughout playback, not just near the end, because the HTML video duration may be Infinity/unknown.
- **Manual episode selection** through a recognizable Next Episode or episode-list control is respected. The popup also offers **Allow next switch for 15 seconds** for UI variants that aren't recognized.
- **Loop safety:** a maximum of one recovery attempt for a particular episode within ten minutes. If the app repeats the switch, recovery stops rather than cycling indefinitely.
- **Diagnostics** of playback events and route classification are stored locally in Chrome, with no full video URLs, account data, protected media or streaming requests.

### Important limitations

This is **recovery after an automatic transition**, not a guarantee that Disney+ never initiates one. A brief reload is expected, and restoring the playhead depends on Disney+'s seekable stream/player. If the service uses the same route for multiple episodes, if a video is replaced without a route change, or if the player refuses to seek, this version may still fail. The fix has not been verified against a signed-in live Disney+ player. The simulated regression checks are not a substitute for that verification.

The extension intentionally does not intercept DRM, network requests, license sessions, or protected media, and does not download or record video. It is not affiliated with Disney.

## Install / update

If the source is installed through Git, update the existing folder with:

```cmd
cd /d "C:\Users\memo2\Downloads\disneyplus-episode-guard" && git fetch origin main && git reset --hard origin/main && git clean -fd && git status
```

**Warning:** The command deletes untracked files and discards uncommitted changes. Use it only when that is what you want.

For a fresh installation: download the ZIP, extract it, visit `chrome://extensions`, enable Developer Mode, and select **Load unpacked**. Reload the extension and refresh Disney+ when updating.

## Development

```bash
node --check page-guard.js
node --check bridge.js
node --check popup.js
node tests/guard.test.cjs
```

MIT licensed. The repository does not collect telemetry.
