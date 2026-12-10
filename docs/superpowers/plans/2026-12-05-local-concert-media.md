# Local Concert Media Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Play user-selected local audio and video inside the Taipei Dome scene, with honest errors and local-only handling.

**Architecture:** Add a media panel and a focused `src/media.js` controller. Keep scene screen assignment in `stage.js`, audio routing and ambiance in `audio.js`, and wire the player through `main.js` and `ui.js`.

**Tech Stack:** Existing vanilla JavaScript, Three.js, HTML media elements, File API, object URLs, and Web Audio API; no new packages.

**Spec:** [local-concert-media.md](../specs/local-concert-media.md)

## Global Constraints

- Read local media in the browser; never upload it.
- Revoke temporary object URLs when media is cleared, replaced, or the page is left.
- Keep the project dependency-free and usable without Blender.
- Make unsupported media and playback failures visible in the UI.

## Review Focus

- Unsupported or empty files leave the player in a recoverable state.
- Clearing or replacing a file releases the old object URL and restores the stage's original screen material.
- Browser restrictions on audio autoplay are handled through a user playback gesture.
- Synced video/audio seek and pause together; independent audio and video do not unexpectedly double-play.
- Mobile controls remain reachable while the media drawer is open.

---

### Task 1: Stage video surfaces

**Files:** Modify `src/world/stage.js`.

- [x] Return screen-routing methods for all, main, or side screens.
- [x] Use one VideoTexture per target mesh, crop to screen aspect, and restore/dispose materials when cleared.
- [x] Expose an audio-reactive stage update method for beam and fixture intensity.

### Task 2: Audio routing

**Files:** Modify `src/audio.js` and `src/main.js`.

- [x] Preserve the existing environment-sound toggle while separating ambience, music, and video gain.
- [x] Add optional positional media sources, adjustable reverb, camera listener updates, and a lightweight audio-energy value.
- [x] Route the energy value to stage lights and crowd light sticks in the render loop.

### Task 3: Local media player

**Files:** Create `src/media.js`; modify `index.html`, `src/main.js`, and `src/ui.js`.

- [x] Add an accessible media drawer with audio/video tabs, file pickers, playlist, transport controls, volume, screen target, and clear actions.
- [x] Manage local audio/video through temporary object URLs and preserve useful UI state for loading, ready, buffering, and errors.
- [x] Synchronize an optional playlist track to video play, pause, and seeking.

### Task 4: Captions, privacy, and responsive styling

**Files:** Modify `index.html`, `src/media.js`, and `src/styles.css`.

- [x] Load WebVTT captions locally and render cue text over the scene without interpreting it as HTML.
- [x] State local-only handling and clear media on refresh/leave; revoke URLs on clear and pagehide.
- [x] Add focus management, Escape close, motion-reduction behavior, and a mobile bottom-sheet layout.

### Task 5: Integration review

**Files:** Review `src/main.js`, `src/audio.js`, `src/media.js`, `src/world/stage.js`, `src/ui.js`, `index.html`, and `src/styles.css`.

- [x] Inspect desktop and mobile layouts, keyboard open/close, screen routing controls, captions, local-only copy, and browser console in the browser.
- [x] Do not add or run an automated test suite for this task.

Manual browser review and JavaScript syntax checks passed. Actual codec playback still depends on the visitor's browser and selected local files.

