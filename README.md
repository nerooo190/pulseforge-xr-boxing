# PulseForge XR Boxing

A browser-based rhythm boxing prototype with WebXR support, local song analysis, playlists, party play and four training modes.

## Run locally

```powershell
npm install
npm run dev
```

Open the shown local URL. A WebXR-compatible browser and headset are required for immersive VR; mouse, keyboard and touch controls work everywhere else.

WebXR requires a secure context in production (HTTPS). `localhost` is accepted for local headset/browser testing.

## Controls

- Click/tap a lit target, or press `1`–`6` / `A S D J K L`
- `Space`: hit the currently active target
- `P` or `Escape`: pause/resume
- `F`: fullscreen
- In VR, punch targets with either motion controller

Uploaded tracks are decoded and analyzed locally; they are never sent to a server. Drag tracks in the setlist to reorder a playlist.
