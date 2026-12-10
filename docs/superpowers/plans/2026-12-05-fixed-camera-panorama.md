# Fixed Camera Panorama Implementation Plan

**Goal:** Add a locked, switchable 180-degree horizontal panorama mode while preserving free roam.

**Design:** [fixed-camera-panorama.md](../specs/fixed-camera-panorama.md)

## Tasks

### 1. Lock and restore walker input

- [x] Add an explicit fixed-camera state that blocks movement and look input from keyboard, pointer, touch, and gamepad.
- [x] Release pointer lock and clear held actions when entering; restore free input when leaving.

### 2. Render the panoramic view

- [x] Add overlapping side views and blend them into the 180-degree panorama.
- [x] Use the selected preset's position and orientation and render at the display refresh rate.
- [x] Preserve the normal perspective renderer outside fixed mode.

### 3. Add the fixed-camera controls

- [x] Add a HUD toggle with clear active state and a 180-degree panorama label.
- [x] Keep the existing four view presets available while fixed; hide mobile movement controls in the mode.
- [x] Restore the selected station to free roam when the mode is disabled.

### 4. Review

- [x] Check syntax and inspect desktop/mobile interaction in the browser.
- [x] Do not add or run an automated test suite.

Desktop and mobile previews showed the full-width panorama with no shader/runtime console errors. Switching a station kept fixed mode active; V exited back to free roam. The mobile viewport had no horizontal overflow, hid movement controls while fixed, and showed a landscape-orientation hint in portrait mode.
