import * as THREE from "three";
import { LOWER, MIDDLE, STAGE_SHIFT, STAGE_TARGET, UPPER, rowAt } from "../world/layout.js";

// Viewing stations derived from the real tier layout: mid-height seats on the first-base side, facing the stage.
function viewStations() {
  const face = (x, y, z, label) => {
    const distance = Math.hypot(x - STAGE_TARGET.x, z - STAGE_TARGET.z);
    return { x, y, z, label, yaw: Math.atan2(x - STAGE_TARGET.x, z - STAGE_TARGET.z), pitch: Math.atan2(9 - (y + 1.68), distance) };
  };
  // First-base side, bearing 125 degrees from centre field.
  const seat = (tier, j, label) => {
    const a = 35 * Math.PI / 180;
    const row = rowAt(tier, a, j);
    const r = (row.r0 + row.r1) / 2;
    return face(Math.cos(a) * r, row.y, Math.sin(a) * r, label);
  };
  return {
    floor: face(18, .04, 20 + STAGE_SHIFT, "場地中央"),
    lower: seat(LOWER, 8, "下層內野看台"),
    lounge: seat(MIDDLE, 8, "中層看台"),
    upper: seat(UPPER, 6, "上層看台")
  };
}
import { collidesAt } from "../world/colliders.js";

const controlledCodes = new Set([
  "KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
  "Space", "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight", "KeyC", "KeyE"
]);
// The touch run button is held; keyboard Shift toggles, so the button gets its own code.
const actionCodes = { run: "TouchRun", crouch: "ControlLeft", jump: "Space", climb: "KeyE" };

// Movement tuning, in the range of common first-person games but at human scale.
const MOVE = {
  walk: 3.4, run: 6.2, crouch: 1.6,      // m/s
  groundAccel: 11, groundStop: 14, airAccel: 2.2,  // damping rates (1/s)
  jumpSpeed: 6.3,                        // about 1.1 m high
  gravity: 18,
  stepUp: .38, stepDown: .7,             // walk up/down without leaving the ground
  airLand: .3,                           // a falling jump still lands on a lip this far above the feet
  coyote: .12, jumpBuffer: .14,          // seconds of grace for late / early jump presses
  viewSmoothing: 14,                     // how fast the eye follows step changes (1/s)
  standEye: 1.68, crouchEye: 1.08
};

// Standard Gamepad mapping (Xbox / PlayStation layout).
const PAD = { jump: 0, crouch: 1, climb: 2, fixedCamera: 3, previous: 4, next: 5, sprint: 10 };

const SETTINGS_KEY = "dome-controls";
export const DEFAULT_SETTINGS = { mouseSensitivity: 1, padSensitivity: 1, invertY: false };
function loadSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function axisValue(value) {
  const deadZone = .16;
  if (!Number.isFinite(value) || Math.abs(value) < deadZone) return 0;
  return Math.sign(value) * (Math.abs(value) - deadZone) / (1 - deadZone);
}

function buttonDown(gamepad, index) {
  const button = gamepad?.buttons?.[index];
  return Boolean(button && (button.pressed || button.value > .55));
}

export class Walker {
  constructor(camera, canvas, walkables, colliders = [], climbables = []) {
    this.camera = camera;
    this.canvas = canvas;
    this.walkables = walkables;
    this.colliders = colliders;
    this.climbables = climbables;
    this.keys = new Set();
    this.yaw = 0;
    this.pitch = .24;
    this.feetY = .04;
    this.eyeHeight = 1.68;
    this.verticalVelocity = 0;
    this.grounded = true;
    this.active = false;
    this.inputPaused = false;
    this.fixedCamera = false;
    this.locked = false;
    this.crouching = false;
    this.crouchToggled = false;
    this.sprintToggled = false;
    this.runToggled = false;
    this.jumpRequested = false;
    this.jumpBuffer = 0;
    this.coyote = 0;
    this.velocityX = 0;
    this.velocityZ = 0;
    this.viewFeetY = this.feetY;
    this.settings = loadSettings();
    this.padPrevious = [];
    this.climbing = null;
    this.bobPhase = 0;
    this.bobOffset = 0;
    this.gamepadId = null;
    this.onLockChange = () => {};
    this.onGamepadChange = () => {};
    this.onGamepadStart = () => {};
    this.onFixedCameraChange = () => {};
    this.onRunToggle = () => {};
    this.onFixedCameraToggle = () => {};
    this.onFixedViewCycle = () => {};
    this.drag = null;
    this.raycaster = new THREE.Raycaster();
    this.down = new THREE.Vector3(0, -1, 0);
    this.forwardVector = new THREE.Vector3();
    this.candidate = new THREE.Vector3();
    this.tempNormalMatrix = new THREE.Matrix3();
    this.camera.rotation.order = "YXZ";
    this.applyCamera();

    window.addEventListener("keydown", event => {
      if (controlledCodes.has(event.code)) {
        event.preventDefault();
        if (this.fixedCamera || this.inputPaused) return;
        if (event.code === "Space" && !this.keys.has("Space")) this.jumpRequested = true;
        if (event.code === "KeyC" && !event.repeat) this.crouchToggled = !this.crouchToggled;
        if ((event.code === "ShiftLeft" || event.code === "ShiftRight") && !event.repeat) {
          this.runToggled = !this.runToggled;
          this.onRunToggle(this.runToggled);
        }
        this.keys.add(event.code);
      }
    });
    window.addEventListener("keyup", event => this.keys.delete(event.code));
    window.addEventListener("blur", () => {
      this.keys.clear();
      this.jumpRequested = false;
      if (this.climbing) this.detachFromWall();
    });
    window.addEventListener("gamepadconnected", event => {
      this.gamepadId = event.gamepad.id;
      this.onGamepadChange(event.gamepad);
    });
    window.addEventListener("gamepaddisconnected", event => {
      if (event.gamepad.id === this.gamepadId) {
        this.gamepadId = null;
        this.onGamepadChange(null);
      }
    });
    document.addEventListener("pointerlockchange", () => {
      this.locked = document.pointerLockElement === this.canvas;
      this.onLockChange(this.locked);
    });
    document.addEventListener("mousemove", event => {
      if (this.active && this.locked && !this.fixedCamera) this.look(event.movementX, event.movementY);
    });
    this.canvas.addEventListener("pointerdown", event => {
      if (!this.active || this.inputPaused || this.fixedCamera || (event.pointerType === "mouse" && this.locked)) return;
      this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      this.canvas.setPointerCapture(event.pointerId);
    });
    this.canvas.addEventListener("pointermove", event => {
      if (this.locked || !this.drag || this.drag.id !== event.pointerId) return;
      this.look(this.drag.x - event.clientX, this.drag.y - event.clientY);
      this.drag.x = event.clientX;
      this.drag.y = event.clientY;
    });
    this.canvas.addEventListener("pointerup", () => { this.drag = null; });
    this.canvas.addEventListener("pointercancel", () => { this.drag = null; });
    this.canvas.addEventListener("click", () => {
      if (this.active && !this.inputPaused && !this.fixedCamera && !this.locked && matchMedia("(pointer:fine)").matches) this.lockPointer();
    });

    for (const button of document.querySelectorAll("[data-move]")) {
      const code = ({ forward: "KeyW", back: "KeyS", left: "KeyA", right: "KeyD" })[button.dataset.move];
      this.bindHoldButton(button, code);
    }
    for (const button of document.querySelectorAll("[data-action]")) {
      const code = actionCodes[button.dataset.action];
      this.bindHoldButton(button, code);
    }
  }

  bindHoldButton(button, code) {
    const down = event => {
      event.preventDefault();
      if (this.fixedCamera || this.inputPaused) return;
      if (code === "Space" && !this.keys.has(code)) this.jumpRequested = true;
      this.keys.add(code);
    };
    const up = event => {
      event.preventDefault();
      this.keys.delete(code);
    };
    button.addEventListener("pointerdown", down);
    button.addEventListener("pointerup", up);
    button.addEventListener("pointercancel", up);
    button.addEventListener("pointerleave", up);
  }

  lockPointer() {
    if (!this.canvas.requestPointerLock) return;
    try {
      const request = this.canvas.requestPointerLock();
      if (request && typeof request.catch === "function") request.catch(() => {});
    } catch {
      // Drag look remains available when pointer lock is blocked by the host.
    }
  }

  activate() {
    this.active = true;
    this.lockPointer();
  }

  deactivate() {
    this.active = false;
    this.setFixedCamera(false);
    this.keys.clear();
    if (this.climbing) this.detachFromWall();
    if (this.locked) document.exitPointerLock();
  }

  setFixedCamera(enabled) {
    const fixed = Boolean(enabled);
    if (fixed === this.fixedCamera) return;
    this.fixedCamera = fixed;
    this.keys.clear();
    this.jumpRequested = false;
    this.drag = null;
    if (fixed) {
      this.verticalVelocity = 0;
      this.bobOffset = 0;
      this.crouching = this.crouchToggled = this.sprintToggled = false;
      this.velocityX = this.velocityZ = 0;
      if (this.locked) document.exitPointerLock();
    }
    this.onFixedCameraChange(fixed);
  }

  look(dx, dy) {
    if (this.fixedCamera || this.inputPaused) return;
    const sensitivity = .00225 * this.settings.mouseSensitivity;
    this.yaw -= dx * sensitivity;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sensitivity * (this.settings.invertY ? -1 : 1), -1.08, 1.18);
    this.applyCamera();
  }

  setSettings(changes) {
    this.settings = { ...this.settings, ...changes };
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch { /* private mode */ }
  }

  applyCamera() {
    this.camera.rotation.set(this.pitch, this.yaw, 0, "YXZ");
    // The eye follows a smoothed floor height so stairs read as a slope, not a series of jolts.
    this.camera.position.y = this.viewFeetY + this.eyeHeight;
  }

  teleport(view) {
    const locations = viewStations();
    const target = locations[view];
    if (!target) return null;
    this.camera.position.set(target.x, target.y + 1.68, target.z);
    this.feetY = this.viewFeetY = target.y;
    this.eyeHeight = MOVE.standEye;
    this.bobOffset = 0;
    this.verticalVelocity = this.velocityX = this.velocityZ = 0;
    this.grounded = true;
    this.crouching = this.crouchToggled = this.sprintToggled = false;
    this.climbing = null;
    this.yaw = target.yaw;
    this.pitch = target.pitch;
    this.applyCamera();
    return target.label;
  }

  readGamepad(delta) {
    if (!navigator.getGamepads) return null;
    let pad = null;
    for (const candidate of navigator.getGamepads()) {
      if (candidate && candidate.connected) { pad = candidate; break; }
    }
    if (!pad) {
      if (this.gamepadId) {
        this.gamepadId = null;
        this.padPrevious = [];
        this.onGamepadChange(null);
      }
      return null;
    }
    if (pad.id !== this.gamepadId) {
      this.gamepadId = pad.id;
      this.onGamepadChange(pad);
    }
    const standard = pad.mapping === "standard";
    const held = index => standard && buttonDown(pad, index);
    const pressed = index => held(index) && !this.padPrevious[index];
    const playing = this.active && !this.inputPaused;

    if (pressed(PAD.jump)) {
      if (!this.active) this.onGamepadStart();
      else if (playing && !this.fixedCamera) this.jumpRequested = true;
    }
    if (pressed(PAD.fixedCamera) && playing) this.onFixedCameraToggle();
    if (this.fixedCamera && playing) {
      if (pressed(PAD.previous)) this.onFixedViewCycle(-1);
      if (pressed(PAD.next)) this.onFixedViewCycle(1);
    }
    const walking = playing && !this.fixedCamera;
    if (walking && pressed(PAD.crouch)) this.crouchToggled = !this.crouchToggled;
    if (walking && pressed(PAD.sprint)) {
      this.sprintToggled = !this.sprintToggled;
      if (this.sprintToggled) this.crouchToggled = false;
    }
    this.padPrevious = pad.buttons.map((_, index) => held(index));

    const axes = pad.axes || [];
    if (walking && axes.length > 3) {
      // Squared response: fine aim near the centre, full turn speed at the rim.
      const curve = value => { const v = axisValue(value); return Math.sign(v) * v * v; };
      const sensitivity = this.settings.padSensitivity;
      this.yaw -= curve(axes[2]) * 2.6 * sensitivity * delta;
      this.pitch = THREE.MathUtils.clamp(this.pitch - curve(axes[3]) * 1.9 * sensitivity * (this.settings.invertY ? -1 : 1) * delta, -1.08, 1.18);
      this.applyCamera();
    }
    return {
      forward: axes.length > 1 ? -axisValue(axes[1]) : 0,
      side: axes.length > 0 ? axisValue(axes[0]) : 0,
      climb: held(PAD.climb)
    };
  }

  findFloor(x, z, feetY, rise = .38, drop = .58) {
    this.candidate.set(x, feetY + rise, z);
    this.raycaster.set(this.candidate, this.down);
    this.raycaster.far = rise + drop;
    const hits = this.raycaster.intersectObjects(this.walkables, false);
    let best = null;
    for (const hit of hits) {
      if (hit.point.y > feetY + rise || hit.point.y < feetY - drop) continue;
      if (!best || hit.point.y > best.point.y) best = hit;
    }
    return best;
  }

  findClimbable() {
    if (!this.climbables.length) return null;
    this.forwardVector.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
    this.candidate.set(this.camera.position.x, this.feetY + Math.min(this.eyeHeight * .72, 1.25), this.camera.position.z);
    this.raycaster.set(this.candidate, this.forwardVector);
    this.raycaster.far = 1.45;
    const hits = this.raycaster.intersectObjects(this.climbables, false);
    for (const hit of hits) {
      if (hit.object.userData.climbable && hit.face) return hit;
    }
    return null;
  }

  attachToWall(hit) {
    this.tempNormalMatrix.getNormalMatrix(hit.object.matrixWorld);
    const normal = hit.face.normal.clone().applyMatrix3(this.tempNormalMatrix).normalize();
    normal.y = 0;
    if (normal.lengthSq() < .2) return false;
    normal.normalize();
    if (normal.dot(this.forwardVector) > 0) normal.negate();
    const tangent = new THREE.Vector3(-normal.z, 0, normal.x);
    const offsetX = this.camera.position.x - hit.point.x;
    const offsetZ = this.camera.position.z - hit.point.z;
    const sideOffset = offsetX * tangent.x + offsetZ * tangent.z;
    const bounds = hit.object.userData.climbBounds || { minY: 0, maxY: 20, halfWidth: 1 };
    this.eyeHeight = 1.68;
    this.crouching = false;
    this.bobOffset = 0;
    this.climbing = {
      object: hit.object,
      point: hit.point.clone(),
      normal,
      tangent,
      normalDistance: Math.max(.36, offsetX * normal.x + offsetZ * normal.z),
      sideOffset,
      bounds
    };
    this.verticalVelocity = 0;
    this.grounded = false;
    return true;
  }

  detachFromWall(jump = false) {
    if (this.climbing && jump) {
      this.camera.position.x += this.climbing.normal.x * .38;
      this.camera.position.z += this.climbing.normal.z * .38;
      this.verticalVelocity = 6.6;
    } else {
      this.verticalVelocity = 0;
    }
    this.climbing = null;
    this.grounded = false;
  }

  updateClimbing(delta, forward, side, jumpPressed) {
    const state = this.climbing;
    if (jumpPressed) {
      this.detachFromWall(true);
      return;
    }
    const minFeet = state.bounds.minY;
    const maxFeet = state.bounds.maxY - this.eyeHeight;
    this.feetY = this.viewFeetY = THREE.MathUtils.clamp(this.feetY + forward * 2.5 * delta, minFeet, maxFeet);
    const sideLimit = Math.max(0, (state.bounds.halfWidth || 1) - .24);
    state.sideOffset = THREE.MathUtils.clamp(state.sideOffset + side * 1.7 * delta, -sideLimit, sideLimit);
    this.camera.position.x = state.point.x + state.normal.x * state.normalDistance + state.tangent.x * state.sideOffset;
    this.camera.position.z = state.point.z + state.normal.z * state.normalDistance + state.tangent.z * state.sideOffset;
    this.verticalVelocity = 0;
    this.bobOffset = 0;
    this.applyCamera();

    if ((this.feetY >= maxFeet - .001 && forward > 0) || (this.feetY <= minFeet + .001 && forward < 0)) {
      const landing = this.findFloor(this.camera.position.x, this.camera.position.z, this.feetY, .35, .75);
      if (landing) {
        this.feetY = this.viewFeetY = landing.point.y;
        this.grounded = true;
        this.verticalVelocity = 0;
        this.climbing = null;
        this.applyCamera();
      }
    }
  }

  update(delta) {
    const dt = Math.min(delta, .05);
    if (!this.active) {
      this.readGamepad(dt);
      return;
    }
    const pad = this.readGamepad(dt);
    if (this.inputPaused || this.fixedCamera) {
      this.keys.clear();
      this.jumpRequested = false;
      this.velocityX = this.velocityZ = 0;
      return;
    }
    const keys = this.keys;
    const keyForward = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
    const keySide = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
    let forward = THREE.MathUtils.clamp(keyForward + (pad?.forward || 0), -1, 1);
    let side = THREE.MathUtils.clamp(keySide + (pad?.side || 0), -1, 1);
    const inputLength = Math.hypot(forward, side);
    if (inputLength > 1) { forward /= inputLength; side /= inputLength; }
    if (this.jumpRequested) this.jumpBuffer = MOVE.jumpBuffer;
    const jumpPressed = this.jumpRequested;
    this.jumpRequested = false;
    const climbHeld = keys.has("KeyE") || Boolean(pad?.climb);

    // Crouch: Ctrl held, or toggled with C / gamepad B. Run: Shift toggles run / walk and stays until pressed again;
    // gamepad L3 toggles a sprint that ends when the stick rests; the touch button is held.
    const crouchHeld = keys.has("ControlLeft") || keys.has("ControlRight") || this.crouchToggled;
    if (inputLength < .1) this.sprintToggled = false;
    const sprintHeld = (this.runToggled || this.sprintToggled || keys.has("TouchRun")) && forward > .3;

    // Stand up only where there is head room.
    const wantEye = crouchHeld ? MOVE.crouchEye : MOVE.standEye;
    const nextEyeHeight = THREE.MathUtils.damp(this.eyeHeight, wantEye, 15, dt);
    const headBlocked = nextEyeHeight > this.eyeHeight && collidesAt(this.camera.position.x, this.camera.position.z, this.feetY, nextEyeHeight + .12, .29, this.colliders);
    if (!headBlocked) this.eyeHeight = nextEyeHeight;
    this.crouching = this.eyeHeight < MOVE.standEye - .2;
    const running = sprintHeld && !this.crouching;

    if (this.climbing) {
      if (!climbHeld) this.detachFromWall(false);
      else {
        this.updateClimbing(dt, forward, side, jumpPressed);
        return;
      }
    } else if (climbHeld) {
      const hit = this.findClimbable();
      if (hit && this.attachToWall(hit)) {
        this.updateClimbing(dt, forward, side, jumpPressed);
        return;
      }
    }

    // Horizontal velocity eases toward the stick / keys direction; little control in the air.
    const speed = this.crouching ? MOVE.crouch : running ? MOVE.run : MOVE.walk;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const targetX = (-sin * forward + cos * side) * speed;
    const targetZ = (-cos * forward - sin * side) * speed;
    const rate = !this.grounded ? MOVE.airAccel : inputLength > .02 ? MOVE.groundAccel : MOVE.groundStop;
    this.velocityX = THREE.MathUtils.damp(this.velocityX, targetX, rate, dt);
    this.velocityZ = THREE.MathUtils.damp(this.velocityZ, targetZ, rate, dt);

    // Jump with a short buffer (pressed just before landing) and coyote time (just after leaving an edge).
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    this.coyote = this.grounded ? MOVE.coyote : Math.max(0, this.coyote - dt);
    let jumped = false;
    if (this.jumpBuffer > 0 && this.coyote > 0 && !headBlocked) {
      this.verticalVelocity = MOVE.jumpSpeed;
      this.grounded = false;
      this.jumpBuffer = this.coyote = 0;
      jumped = true;
    }
    const wasGrounded = this.grounded;
    if (!this.grounded) this.verticalVelocity -= MOVE.gravity * dt;
    let nextFeetY = this.feetY + this.verticalVelocity * dt;
    const bodyHeight = this.eyeHeight + .12;
    const x = this.camera.position.x, z = this.camera.position.z;
    if (this.verticalVelocity > 0 && collidesAt(x, z, nextFeetY, bodyHeight, .29, this.colliders)) {
      nextFeetY = this.feetY;
      this.verticalVelocity = 0;
    }

    // Move, sliding along whatever blocks one axis. A walkable surface between step height and head height
    // (a row or deck too high to step onto) is a wall too, so the walker never slips in under it.
    const stepLimit = wasGrounded && !jumped ? MOVE.stepUp : MOVE.airLand;
    const tooHigh = (px, pz) => this.findFloor(px, pz, nextFeetY + bodyHeight, 0, bodyHeight - stepLimit) !== null;
    // Already under such a surface (after a teleport, say): let the walker move out rather than pin it in place.
    const underSurface = tooHigh(x, z);
    const blocked = (px, pz) => collidesAt(px, pz, nextFeetY, bodyHeight, .29, this.colliders) || (!underSurface && tooHigh(px, pz));
    let nextX = x + this.velocityX * dt;
    let nextZ = z + this.velocityZ * dt;
    if ((nextX !== x || nextZ !== z) && blocked(nextX, nextZ)) {
      if (!blocked(nextX, z)) { nextZ = z; this.velocityZ = 0; }
      else if (!blocked(x, nextZ)) { nextX = x; this.velocityX = 0; }
      else { nextX = x; nextZ = z; this.velocityX = this.velocityZ = 0; }
    }

    // Ground: on the ground, follow steps up to stepUp and down to stepDown; past that, walk off and fall.
    let floor = null;
    if (this.verticalVelocity <= 0) {
      floor = wasGrounded && !jumped
        ? this.findFloor(nextX, nextZ, nextFeetY, MOVE.stepUp, MOVE.stepDown)
        : this.findFloor(nextX, nextZ, nextFeetY, MOVE.airLand, Math.max(.65, -this.verticalVelocity * dt + .28));
    }
    if (floor && floor.point.y <= nextFeetY + (wasGrounded ? MOVE.stepUp : MOVE.airLand)) {
      nextFeetY = floor.point.y;
      this.verticalVelocity = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }
    if (nextFeetY < -30) {
      this.teleport("floor");
      return;
    }
    this.camera.position.x = nextX;
    this.camera.position.z = nextZ;
    this.feetY = nextFeetY;
    // Grounded height changes (steps) are smoothed; jumps and falls are followed exactly.
    if (this.grounded && wasGrounded && Math.abs(this.feetY - this.viewFeetY) < 1.2) {
      this.viewFeetY = THREE.MathUtils.damp(this.viewFeetY, this.feetY, MOVE.viewSmoothing, dt);
    } else {
      this.viewFeetY = this.feetY;
    }
    this.applyCamera();

    const moving = Math.hypot(this.velocityX, this.velocityZ);
    if (this.grounded && moving > .3) {
      const cadence = running ? 12.4 : this.crouching ? 5.3 : 8.3;
      const amplitude = (running ? .05 : this.crouching ? .014 : .024) * Math.min(1, moving / speed);
      this.bobPhase += dt * cadence;
      this.bobOffset = THREE.MathUtils.damp(this.bobOffset, Math.sin(this.bobPhase) * amplitude, 13, dt);
    } else {
      this.bobOffset = THREE.MathUtils.damp(this.bobOffset, 0, 12, dt);
    }
    this.camera.position.y += this.bobOffset;
  }
}
