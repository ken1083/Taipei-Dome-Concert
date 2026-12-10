// Touch controls in the style of mobile shooters: a floating stick wherever the thumb lands on the left part of the
// screen, drag-to-look on the rest, and an action cluster (jump, crouch, run lock, contextual climb) bottom right.

const STICK_RADIUS = 56;   // px the knob can travel
const RUN_PUSH = .92;      // pushing the stick to the rim runs, as in CoD Mobile
const LOOK_SPEED = 1.25;   // drag pixels -> walker.look units

export function setupTouchControls(walker, canvas) {
  const stick = document.querySelector("#touch-stick");
  const knob = stick.querySelector(".touch-stick-knob");
  const climb = document.querySelector('[data-touch="climb"]');
  const crouch = document.querySelector('[data-touch="crouch"]');
  const run = document.querySelector('[data-touch="run"]');
  let move = null;
  let look = null;

  const blocked = () => !walker.active || walker.inputPaused || walker.fixedCamera;
  // The stick zone is the left 40% in landscape, the left half in portrait (thumbs sit lower and closer).
  const inStickZone = x => x < innerWidth * (innerHeight > innerWidth ? .5 : .4);

  const setStick = (dx, dy) => {
    const length = Math.hypot(dx, dy);
    const scale = length > STICK_RADIUS ? STICK_RADIUS / length : 1;
    const x = dx * scale, y = dy * scale;
    knob.style.transform = `translate(${x}px, ${y}px)`;
    const amount = Math.min(1, length / STICK_RADIUS);
    walker.touchMove = { forward: -y / STICK_RADIUS, side: x / STICK_RADIUS, run: amount >= RUN_PUSH };
    stick.classList.toggle("running", amount >= RUN_PUSH);
  };
  const releaseStick = () => {
    move = null;
    walker.touchMove = null;
    knob.style.transform = "";
    stick.style.left = stick.style.top = "";
    stick.classList.remove("active", "running");
  };

  canvas.addEventListener("pointerdown", event => {
    if (event.pointerType !== "touch" || blocked()) return;
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    if (!move && inStickZone(event.clientX)) {
      move = { id: event.pointerId, x: event.clientX, y: event.clientY };
      stick.style.left = `${event.clientX}px`;
      stick.style.top = `${event.clientY}px`;
      stick.classList.add("active");
      setStick(0, 0);
    } else if (!look) {
      look = { id: event.pointerId, x: event.clientX, y: event.clientY };
    }
  });
  canvas.addEventListener("pointermove", event => {
    if (move && event.pointerId === move.id) setStick(event.clientX - move.x, event.clientY - move.y);
    if (look && event.pointerId === look.id) {
      walker.look((look.x - event.clientX) * LOOK_SPEED, (look.y - event.clientY) * LOOK_SPEED);
      look.x = event.clientX;
      look.y = event.clientY;
    }
  });
  const end = event => {
    if (move && event.pointerId === move.id) releaseStick();
    if (look && event.pointerId === look.id) look = null;
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);

  // Action buttons: jump taps, crouch and run toggle, climb is held.
  for (const button of document.querySelectorAll("[data-touch]")) {
    button.addEventListener("contextmenu", event => event.preventDefault());
    button.addEventListener("pointerdown", event => {
      event.preventDefault();
      if (blocked()) return;
      button.setPointerCapture(event.pointerId);
      button.classList.add("pressed");
      const action = button.dataset.touch;
      if (action === "jump") walker.jumpRequested = true;
      if (action === "crouch") walker.crouchToggled = !walker.crouchToggled;
      if (action === "run") walker.runToggled = !walker.runToggled;
      if (action === "climb") walker.keys.add("KeyE");
    });
    const up = () => {
      button.classList.remove("pressed");
      if (button.dataset.touch === "climb") walker.keys.delete("KeyE");
    };
    button.addEventListener("pointerup", up);
    button.addEventListener("pointercancel", up);
  }

  // Keep toggle buttons and the contextual climb button in step with the walker, a few times a second.
  window.setInterval(() => {
    crouch.setAttribute("aria-pressed", String(walker.crouchToggled));
    run.setAttribute("aria-pressed", String(walker.runToggled));
    climb.classList.toggle("available", Boolean(walker.climbing) || walker.nearClimbable());
    if (blocked() && move) releaseStick();
  }, 150);
}
