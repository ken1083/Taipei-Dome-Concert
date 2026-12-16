import * as THREE from "three";
import { EYE, STATIONS, stageAreaAt, stationById } from "../world/stations.js";

// Fixed-station viewer: the view turns 360 degrees everywhere; only on the stage can it also move.
// Look follows the finger or mouse like a first-person game: drag right to look right, drag up to look up.
const LOOK = .0034;          // radians per dragged pixel at sensitivity 1
const KEY_LOOK = 1.7;        // radians per second for arrow keys
const PAD_LOOK = 2.4;
const WALK = 3.2;            // m/s on stage
const RUN = 6.5;
const JUMP_SPEED = 4.2;      // m/s up: about a 0.9 m hop
const GRAVITY = 9.8;
const FLY = 3.5;             // m/s up or down on the stage
const MAX_LIFT = 18;         // m above the deck: keeps the eye under the 25 m lighting rig
const STICK_RADIUS = 56;     // px the touch knob can travel
const PAD = { start: 0, previous: 4, next: 5, down: 6, up: 7, zoom: 11 };
const MAX_ZOOM = 4;          // binocular-style zoom; 4x from the upper tier brings the main screen to about lower-tier size
const MOVE_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ShiftLeft", "ShiftRight", "KeyR", "KeyC"]);
const LOOK_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

export const DEFAULT_SETTINGS = { lookSensitivity: 1, invertY: false };

const deadZone = value => {
  if (!Number.isFinite(value) || Math.abs(value) < .16) return 0;
  return Math.sign(value) * (Math.abs(value) - .16) / .84;
};
const buttonDown = (pad, index) => Boolean(pad?.buttons?.[index] && (pad.buttons[index].pressed || pad.buttons[index].value > .55));

export class Viewer {
  constructor(camera, canvas) {
    this.camera = camera;
    this.canvas = canvas;
    this.camera.rotation.order = "YXZ";
    this.settings = { ...DEFAULT_SETTINGS };
    this.active = false;
    this._paused = false;
    this.keys = new Set();
    this.drag = null;
    this.hop = 0;          // height above the feet while jumping
    this.hopSpeed = 0;
    this.lift = 0;         // stage only: height flown above the deck (it hovers; no gravity)
    this.stick = null;     // { id, x, y, forward, side } while a thumb holds the stage stick
    this.padPrevious = [];
    this.gamepadId = null;
    this.onGamepadChange = () => {};
    this.onGamepadStart = () => {};
    this.onCycle = () => {};
    this.onPadButton = () => false; // ui.js: true when it used the press (menus, D-pad hotkeys, media); then the viewer ignores it
    this.zoom = 1;
    this.onZoom = () => {};
    this.goTo("stage");

    const stickElement = document.querySelector("#touch-stick");
    const knob = stickElement?.querySelector(".touch-stick-knob");
    const blocked = () => !this.active || this.inputPaused;
    const editing = target => target instanceof HTMLElement && target.matches("input, textarea, select, [contenteditable='true']");

    window.addEventListener("keydown", event => {
      if (blocked() || editing(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
      if (MOVE_KEYS.has(event.code) || LOOK_KEYS.has(event.code)) {
        event.preventDefault();
        this.keys.add(event.code);
      } else if (event.code === "KeyJ") {
        if (!event.repeat) this.jump(); // Space is play/pause (media.js)
      } else if ((event.code === "KeyQ" || event.code === "KeyE") && !event.repeat) {
        this.onCycle(event.code === "KeyE" ? 1 : -1);
      }
    });
    window.addEventListener("keyup", event => this.keys.delete(event.code));
    window.addEventListener("blur", () => this.keys.clear());

    // On the stage a thumb landing on the left part of the screen grabs a floating stick; anything else looks.
    const inStickZone = x => this.station.id === "stage" && x < innerWidth * (innerHeight > innerWidth ? .5 : .4);
    const setKnob = (dx, dy) => {
      const length = Math.hypot(dx, dy);
      const scale = length > STICK_RADIUS ? STICK_RADIUS / length : 1;
      knob.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`;
      this.stick.forward = -dy * scale / STICK_RADIUS;
      this.stick.side = dx * scale / STICK_RADIUS;
    };
    const releaseStick = () => {
      this.stick = null;
      knob.style.transform = stickElement.style.left = stickElement.style.top = "";
      stickElement.classList.remove("active");
    };
    // Mouse: click locks the pointer like a PC game, so the turn never stops at the screen edge and
    // the cursor cannot drift onto panels while looking. Esc (browser) releases it.
    const locked = () => document.pointerLockElement === canvas;
    document.addEventListener("mousemove", event => { if (locked() && !blocked()) this.look(event.movementX, event.movementY); });
    // Zoom: mouse wheel (trackpad pinch arrives as a wheel too), two looking fingers, or the right stick click.
    canvas.addEventListener("wheel", event => {
      if (blocked()) return;
      event.preventDefault();
      this.setZoom(this.zoom * Math.exp(-event.deltaY * .0015));
    }, { passive: false });
    const fingers = new Map(); // looking touches (not the stick thumb): two of them pinch
    const spread = () => { const [a, b] = fingers.values(); return Math.hypot(a.x - b.x, a.y - b.y); };
    let pinchFrom = 0;
    canvas.addEventListener("pointerdown", event => {
      if (blocked() || event.pointerType !== "touch" || (!this.stick && inStickZone(event.clientX))) return;
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (fingers.size === 2) { this.drag = null; pinchFrom = spread(); }
    });
    canvas.addEventListener("pointermove", event => {
      const finger = fingers.get(event.pointerId);
      if (!finger) return;
      finger.x = event.clientX;
      finger.y = event.clientY;
      if (fingers.size !== 2) return;
      const now = spread();
      if (pinchFrom > 0) this.setZoom(this.zoom * now / pinchFrom);
      pinchFrom = now;
    });
    for (const type of ["pointerup", "pointercancel"]) canvas.addEventListener(type, event => fingers.delete(event.pointerId));
    canvas.addEventListener("pointerdown", event => {
      if (blocked() || locked() || fingers.size > 1) return;
      if (event.pointerType === "touch" && !this.stick && stickElement && inStickZone(event.clientX)) {
        this.stick = { id: event.pointerId, x: event.clientX, y: event.clientY, forward: 0, side: 0 };
        stickElement.style.left = `${event.clientX}px`;
        stickElement.style.top = `${event.clientY}px`;
        stickElement.classList.add("active");
      } else if (!this.drag) {
        this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      } else return;
      canvas.setPointerCapture(event.pointerId);
      event.preventDefault();
      // Lock after capturing (capture throws once locked). Where the lock is refused, the drag still looks.
      if (event.pointerType === "mouse" && canvas.requestPointerLock) canvas.requestPointerLock()?.catch?.(() => {});
    });
    canvas.addEventListener("pointermove", event => {
      if (this.stick?.id === event.pointerId) setKnob(event.clientX - this.stick.x, event.clientY - this.stick.y);
      else if (this.drag?.id === event.pointerId && !locked() && fingers.size < 2) {
        this.look(event.clientX - this.drag.x, event.clientY - this.drag.y);
        this.drag.x = event.clientX;
        this.drag.y = event.clientY;
      }
    });
    const end = event => {
      if (this.stick?.id === event.pointerId) releaseStick();
      if (this.drag?.id === event.pointerId) this.drag = null;
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener("lostpointercapture", end); // never leave a drag (and its capture) stuck

    window.addEventListener("gamepadconnected", event => { this.gamepadId = event.gamepad.id; this.onGamepadChange(event.gamepad); });
    window.addEventListener("gamepaddisconnected", event => {
      if (event.gamepad.id !== this.gamepadId) return;
      this.gamepadId = null;
      this.onGamepadChange(null);
    });
  }

  get stations() { return STATIONS; }

  // Jump to a station and face its default direction; returns the station's label.
  goTo(id) {
    const station = stationById(id);
    if (!station) return null;
    this.station = station;
    this.position = new THREE.Vector3(station.x, station.y, station.z);
    this.feetY = station.y;
    this.yaw = station.yaw;
    this.pitch = station.pitch;
    this.hop = this.hopSpeed = this.lift = 0;
    this.keys.clear();
    this.setZoom(1); // a new seat starts at the normal view
    this.apply();
    return station.label;
  }

  look(dx, dy) {
    if (this.inputPaused) return;
    const k = LOOK * this.settings.lookSensitivity / this.zoom; // zoomed in, the same drag turns less
    this.yaw -= dx * k;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * k * (this.settings.invertY ? -1 : 1), -1.2, 1.3);
    this.apply();
  }

  // Panels pause input; hand the cursor back so they can be clicked.
  get inputPaused() { return this._paused; }
  set inputPaused(value) {
    this._paused = value;
    if (value) this.releasePointer();
  }

  releasePointer() { if (document.pointerLockElement === this.canvas) document.exitPointerLock(); }

  // Every station can hop in place, as fans do; only the stage also moves.
  jump() {
    if (!this.active || this.inputPaused || this.hop > 0) return;
    this.hopSpeed = JUMP_SPEED;
  }

  setZoom(value) {
    const zoom = THREE.MathUtils.clamp(value, 1, MAX_ZOOM);
    if (zoom === this.zoom) return;
    this.zoom = zoom;
    this.onZoom(zoom);
  }

  setSettings(changes) { this.settings = { ...this.settings, ...changes }; }

  activate() { this.active = true; }
  deactivate() { this.active = false; this.keys.clear(); this.drag = null; this.releasePointer(); }

  apply() {
    this.camera.position.set(this.position.x, this.feetY + EYE + this.lift + this.hop, this.position.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0, "YXZ");
  }

  update(delta) {
    const pad = this.readGamepad();
    if (!this.active || this.inputPaused) return;
    const key = code => (this.keys.has(code) ? 1 : 0);
    const turn = (key("ArrowRight") - key("ArrowLeft")) * KEY_LOOK + (pad ? pad.lookX * PAD_LOOK : 0);
    const tilt = (key("ArrowDown") - key("ArrowUp")) * KEY_LOOK + (pad ? pad.lookY * PAD_LOOK : 0);
    if (turn || tilt) this.look(turn * delta / LOOK, tilt * delta / LOOK);
    if (this.hopSpeed || this.hop > 0) {
      this.hopSpeed -= GRAVITY * delta;
      this.hop = Math.max(0, this.hop + this.hopSpeed * delta);
      if (this.hop === 0) this.hopSpeed = 0;
      this.apply();
    }
    if (this.station.id !== "stage") return;
    const analogForward = (this.stick?.forward || 0) + (pad?.forward || 0);
    const analogSide = (this.stick?.side || 0) + (pad?.side || 0);
    let forward = key("KeyW") - key("KeyS") + analogForward;
    let side = key("KeyD") - key("KeyA") + analogSide;
    // Fly: R / C (left hand stays on WASD, right on the mouse), the triggers or the touch arrows.
    // The stage outline still bounds it sideways.
    const climb = key("KeyR") - key("KeyC") + (pad ? pad.up - pad.down : 0);
    if (climb) this.lift = Math.max(0, Math.min(MAX_LIFT, this.lift + climb * FLY * delta));
    const length = Math.hypot(forward, side);
    // Shift, or a stick pushed all the way, runs.
    const speed = key("ShiftLeft") || key("ShiftRight") || Math.hypot(analogForward, analogSide) > .95 ? RUN : WALK;
    if (length > 1) { forward /= length; side /= length; }
    if (length > .01) {
      const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
      const dx = (-sin * forward + cos * side) * speed * delta;
      const dz = (-cos * forward - sin * side) * speed * delta;
      const { x, z } = this.position;
      // Slide along the stage edge: try the full step, then each axis alone.
      if (stageAreaAt(x + dx, z + dz)) this.position.set(x + dx, 0, z + dz);
      else if (stageAreaAt(x + dx, z)) this.position.x = x + dx;
      else if (stageAreaAt(x, z + dz)) this.position.z = z + dz;
    }
    // Ease the eye between the 2.2 m deck and the 1.6 m runway instead of stepping.
    const target = stageAreaAt(this.position.x, this.position.z)?.y ?? this.feetY;
    this.feetY += (target - this.feetY) * Math.min(1, delta * 6);
    this.apply();
  }

  readGamepad() {
    if (!navigator.getGamepads) return null;
    const pad = [...navigator.getGamepads()].find(candidate => candidate?.connected && candidate.mapping === "standard");
    if (!pad) return null;
    const pressed = index => buttonDown(pad, index) && !this.padPrevious[index];
    const axes = pad.axes.slice(0, 4).map(deadZone);
    const startPressed = pressed(PAD.start) && !this.active; // A enters from the intro; it should not also jump
    if (startPressed) this.onGamepadStart();
    else if (this.active) {
      for (let index = 0; index < pad.buttons.length; index++) {
        if (!pressed(index) || this.onPadButton(index) || this.inputPaused) continue;
        if (index === PAD.start) this.jump();
        else if (index === PAD.previous || index === PAD.next) this.onCycle(index === PAD.next ? 1 : -1);
        else if (index === PAD.zoom) this.setZoom(this.zoom > 1 ? 1 : 3);
      }
    }
    this.padPrevious = pad.buttons.map((_, index) => buttonDown(pad, index));
    if (this.padPrevious.some(Boolean) || axes.some(Boolean)) this.onGamepadInput?.();
    const curve = value => Math.sign(value) * value * value;
    const trigger = index => (pad.buttons[index]?.value > .1 ? pad.buttons[index].value : 0);
    return { side: axes[0], forward: -axes[1], lookX: curve(axes[2]), lookY: curve(axes[3]), up: trigger(PAD.up), down: trigger(PAD.down) }; // look() applies sensitivity and invert
  }
}
