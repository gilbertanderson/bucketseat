# BucketSeat

**Step into any seat before you book it.** A WebXR App for finding live movie theater, concert, and live-theater seat availability and previewing seats in first-person 3D, VR, and Mixed Reality across desktop, mobile, PC VR, and Meta Quest.

**Try it:** [gilbertanderson.com/bucketseat](https://gilbertanderson.com/bucketseat/)

![BucketSeat: a 3D concert hall with seats colored by price, and the booking panel](https://gilbertanderson.com/bucketseat/screenshot.jpg)

![Walkthrough: best available, stepping into the seat, switching broadcast feeds, holding the seats, demo checkout and ticket](docs/walkthrough.gif)

Pick a seat in a 3D venue, step into it to see your exact view, and watch a live broadcast on the big screen while you decide. There are three venues: Larkspur Hall for concerts, Caprock Arena for basketball (with courtside floor seats and a center-hung scoreboard), and Pecan Grove Stadium for football (a lower bowl, sideline upper decks and end-zone video boards). Everything is fictional: the venues, the five events, and the checkout, which takes no payment and issues a ticket marked as a demo.

## What it does

- **2,612 seats in 12 sections** across orchestra, mezzanine and balcony, generated from a seeded script so every build is identical.
- **Step into a seat.** On desktop the camera glides to seated eye height; in VR the view fades and you're sitting there, at true scale.
- **Sightline score from 0 to 100,** built from distance to the performers, how far off center the seat is, neck tilt, and how much of the stage and screen is blocked by speaker stacks, the balcony rail or the balcony overhang. Each score comes with a one-line reason.
- **Live broadcast view.** Virtual cameras inside the hall render the show live: Wide, Close-up, Crowd and Your section. No video files, no stream rights, no cross-origin problems.
- **Best available** finds side-by-side seats for groups of 2 to 6.
- **Compare** up to 3 pinned seats by flipping between their views.
- **Holds with a 10-minute countdown,** then a demo checkout and ticket.
- **Hide UI** tucks every panel away so the hall fills the screen, on desktop, phone and in VR.
- **Stage audio** synthesized in the browser and placed on the stage with positional audio. It starts only when you turn sound on.

## Controls

| Mode | How |
| --- | --- |
| Desktop | Drag to orbit, scroll to zoom, click a seat. In a seat, drag or use the arrow keys to look around. |
| Phone | Turn or tilt the device to look around from the selected seat; drag still works as a fallback. The booking panel becomes a bottom sheet. |
| PC VR | Point and pull the trigger. In the lounge, drag the model or use the right thumbstick to turn it; the panel on your left runs the booking. |
| Hide UI | To see the whole hall, press **H** or **Hide UI** on desktop, or tap **Hide UI** on a phone. **Show UI**, H or Escape brings the panels back. In VR, press **B** or **Y**, or use **Hide panels**. |

PC VR runs in Chrome or Edge on Windows through the active OpenXR runtime (SteamVR, Quest Link or Air Link, Virtual Desktop). Controller and hand models are hosted with the app: at build time, `scripts/copy-xr-profiles.mjs` copies the official WebXR input profiles for Valve Index, HTC Vive, Windows Mixed Reality, Oculus and Meta Quest Touch, Pico 4 and generic hands from npm, so nothing loads from a CDN.

## Run it

```bash
npm install
npm run dev      # development server, with a headset emulator on localhost
npm test         # scoring, seat picking and venue tests
npm run build    # type-check and production build
```

Add `?test` to the URL to expose a small `window.__sightline` hook that scripts use to pick seats and step in; `scripts/screenshot.mjs` uses it to capture the screenshot above in CI.

## Stack

React, TypeScript and Vite; React Three Fiber and drei for the 3D scene; @react-three/xr for WebXR sessions, controllers, hands and moving the viewer into a seat; Zustand for state; Vitest and Playwright for tests and the screenshot. Fonts are self-hosted. Seats are one instanced mesh, and the broadcast is a single render target shared by every screen.

## Design brief

A cinema ticketing surface: clear and exact, never pushy. Light browse pages use cool gray and white cards; seat maps and the 3D hall use charcoal. Scarlet marks primary actions. Okabe-Ito price colors stay distinct for color-blind visitors. Inter is the UI typeface. 44 px touch targets, visible focus, and reduced motion respected throughout.

## License

MIT
