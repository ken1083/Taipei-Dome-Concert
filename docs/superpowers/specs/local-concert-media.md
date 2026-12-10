# Local Concert Media Spec

## Intent

Let a visitor play their own audio and video inside the Taipei Dome fan experience, with the video shown on the modeled stage screens. Media stays in the browser and is never uploaded by this feature.

## Goals

- Load multiple local audio files into a temporary playlist with play, pause, seek, previous, next, loop, and separate volume controls.
- Load one local video and display it on all stage screens, the main screen only, or the side screens.
- Keep an optional selected audio track synchronized with video play, pause, and seeking.
- Provide stage-positioned audio, adjustable arena reverb, and audio-reactive stage lights.
- Load optional user-provided WebVTT captions and show them accessibly over the scene.
- Show useful loading, unsupported-format, and playback error messages.
- Explain that selected files are local-only and are cleared when removed or the page is refreshed.

## Non-goals

- Uploading, streaming, or cloud-storing visitor media.
- Saving media files or object URLs across refreshes.
- Bundling Mayday recordings or video assets.
- Requiring Blender, npm packages, or a new server endpoint.
- Independent clocks for each physical LED screen; one video timeline is routed to a selected screen group.

## Design Decisions

- Use the browser's native file picker and temporary object URLs.
- Keep one reusable audio element for the playlist and one video element for the stage. A selected audio track can be the synchronized video soundtrack; otherwise the video uses its own audio.
- Use separate video textures per physical screen so each screen can crop the same source to its own aspect ratio.
- Route media through the existing Web Audio context when supported. If spatial audio is unavailable, native media playback remains available.
- Default video routing is all screens. Clear and replace actions revoke local object URLs and restore static stage graphics.
- Browser-decoded formats define actual compatibility; the UI gives a friendly error instead of promising a fixed codec list.

## Constraints

- Keep the existing no-build, no-new-dependency Three.js project.
- Do not upload user media or persist it to local storage.
- Keep the stage view usable on desktop and mobile.

