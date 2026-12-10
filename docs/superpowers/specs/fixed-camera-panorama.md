# Fixed Camera Panorama Design

## Intent

Add an optional fixed-camera viewing mode for visitors who want to watch the concert scene without walking or turning the camera.

## Goals

- Keep the existing four viewing stations and make each one selectable as a fixed camera preset.
- Lock translation and rotation while the mode is active; preset selection remains available.
- Show a 180-degree horizontal panorama with an 82-degree vertical view.
- Preserve the current 68-degree free-roam camera and restore it when fixed mode is turned off.
- Keep keyboard, touch, and controller movement from changing the fixed view.

## Non-goals

- No camera movement, zoom, or manual look controls while fixed mode is active.
- No replacement of the existing free-roam controls or stations.
- No external panorama assets or dependencies.

## Approach

Render two slightly overlapping perspective views centered 45 degrees to either side of the selected heading. A full-screen shader samples both views by ray angle and blends across the overlap, producing a continuous 180-degree horizontal panorama. Derive each camera's vertical field from its half-screen aspect ratio so the rendered views keep their correct proportions, then sample the center 82-degree vertical range into the panorama. This uses two scene renders per display frame instead of a six-face cube capture, while avoiding the edge stretch of a single near-180 rectilinear lens.

## Interaction

- A fixed-camera toggle in the roaming HUD enters or leaves the mode.
- The existing four station buttons switch the fixed camera location while the mode remains active.
- Entering the mode releases pointer lock, clears held movement, and prevents keyboard, touch, mouse-look, and controller axes from changing the view.
- V or gamepad Y toggles the mode; gamepad LB / RB cycles stations while fixed.
- Opening the guide or media drawer does not unlock the fixed camera.

## Constraints

- Keep the existing Three.js 0.187 setup and no-build workflow.
- Keep the panorama limited to the fixed view; free roam continues to render with the original perspective camera.
- The panoramic mode renders two views per display frame, so it costs more GPU work than free roam.
