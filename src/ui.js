import { paintRange, icon } from "./media.js";

export function setupUI(walker, audio) {
  const $ = selector => document.querySelector(selector);
  const intro = $("#intro");
  const hud = $("#hud");
  const touchUI = $("#touch-ui");
  const hudToggle = $("#hud-toggle");
  const canvas = $("#scene");
  const notice = $("#notice");
  const soundButton = $("#sound");
  const helpToggle = $("#help-toggle");
  const helpLayer = $("#help-layer");
  const helpPanel = $("#help-panel");
  const helpClose = $("#help-close");
  const padStatus = $("#pad-status");
  let noticeTimer = 0;

  // Safari pinch-zooms the page even on a no-zoom viewport; the scene owns every gesture.
  for (const type of ["gesturestart", "gesturechange"]) document.addEventListener(type, event => event.preventDefault());

  // Seat map: stage at the top, the rock zone and three tiers fanning out below, one focusable segment per station.
  const ZONE_KEYS = ["l", "cl", "c", "cr", "r"];
  const RINGS = [["rock", 62, 132, ZONE_KEYS], ["lower", 144, 196, ZONE_KEYS], ["middle", 206, 256, ZONE_KEYS], ["upper", 266, 318, ZONE_KEYS]];
  const point = (r, degrees) => {
    const a = degrees * Math.PI / 180;
    return `${(280 + r * Math.cos(a)).toFixed(1)} ${(30 + r * Math.sin(a)).toFixed(1)}`;
  };
  const badgeAt = { stage: ["338", "8"] }; // where each station's 1-5 hotkey badge sits on the map
  let seats = '<g class="seat seat-stage" role="button" tabindex="0" data-station="stage" aria-label="舞台上"><rect x="220" y="6" width="120" height="30" rx="6"></rect><text class="seat-stage-label" x="280" y="21">主舞台</text></g>';
  for (const [group, r0, r1, keys] of RINGS) {
    const step = 116 / keys.length;
    keys.forEach((key, i) => {
      // i = 0 is the seats' own left (facing the stage at the top), so it is drawn on the left: the larger angle.
      const end = 148 - i * step - 1.4, start = 148 - (i + 1) * step + 1.4;
      const station = walker.stations.find(item => item.id === `${group}-${key}`);
      const [tier, zone] = station.label.split(" · ");
      const [x, y] = point((r0 + r1) / 2, (start + end) / 2).split(" ");
      badgeAt[station.id] = point(r1 - 10, end - 3).split(" ");
      seats += `<g class="seat" role="button" tabindex="0" data-station="${station.id}" aria-label="${station.label}"><path d="M${point(r1, start)} A${r1} ${r1} 0 0 1 ${point(r1, end)} L${point(r0, end)} A${r0} ${r0} 0 0 0 ${point(r0, start)}Z"></path>${i === keys.length >> 1 ? `<text class="mid${group === "rock" ? " rock" : ""}" x="${x}" y="${y}">${tier}<tspan class="zone"> ${zone}</tspan></text>` : `<text class="zone" x="${x}" y="${y}">${zone}</text>`}</g>`;
    });
  }
  // Cinema is a destination like the others: it seats you at 搖滾區 · 中, so it sits just in front of that block.
  seats += '<line class="seat-cinema-link" x1="280" y1="62" x2="280" y2="92"></line><g class="seat seat-cinema js-cinema" data-cinema role="button" tabindex="0" id="seat-cinema" aria-label="觀影模式（T）"><rect x="238" y="40" width="84" height="22" rx="11"></rect><text x="280" y="51.5">觀影模式</text></g>';
  seats += '<g class="seat-badges no-touch" id="seat-badges" aria-hidden="true"></g>';
  $("#seat-map").innerHTML = seats;
  // Phones (portrait): the map is too small to tap, so it only shows where you are; these rows do the picking.
  const ROW_NOTES = { rock: "站在人群裡，離舞台最近", lower: "正對舞台，視野完整", middle: "整片螢光棒都在眼前", upper: "最高處，俯瞰全場" };
  $(".seat-side").insertAdjacentHTML("beforeend", '<div class="seat-list">' +
    '<div class="seat-list-top"><button type="button" class="seat-pick" data-station="stage">主舞台</button><button type="button" class="seat-pick seat-pick-cinema js-cinema" data-cinema>觀影模式</button></div>' +
    '<p class="seat-list-note">觀影模式：坐到搖滾區 · 中，主螢幕佔滿畫面；左、右是斜看舞台</p>' +
    RINGS.map(([group]) => {
      const tier = walker.stations.find(item => item.id === `${group}-c`).label.split(" · ")[0];
      return `<div class="seat-row"><span><strong>${tier}</strong> · ${ROW_NOTES[group]}</span><div>${ZONE_KEYS.map(key => {
        const station = walker.stations.find(item => item.id === `${group}-${key}`);
        return `<button type="button" class="seat-pick" data-station="${station.id}" aria-label="${station.label}">${station.label.split(" · ")[1]}</button>`;
      }).join("")}</div></div>`;
    }).join("") + '</div>');
  const SEAT_NOTES = { cinema: "坐到搖滾區 · 中，主螢幕佔滿畫面，介面全部隱藏", stage: "可在舞台、延伸台和 B 舞台走動", 'rock-c': "混音台後方，正對主螢幕", rock: "離舞台最近，站在人群裡", lower: "正對舞台，視野完整", middle: "高一點，整片螢光棒都在眼前", upper: "最高處，俯瞰全場" };
  const showSeatCard = (station, preview) => {
    $("#seat-card-label").textContent = preview ? "點一下前往" : "你現在的位置";
    $("#seat-name").textContent = station.label;
    $("#seat-desc").textContent = (SEAT_NOTES[station.id] ?? SEAT_NOTES[station.group]) + (/-[lr]$/.test(station.id) ? "，斜看舞台" : "");
    $(".seat-card").classList.toggle("preview", preview);
  };

  // Location chip + seat-map dialog. Esc or L toggles it; the close button, the backdrop or the scene closes it.
  const setHudOpen = open => {
    hud.classList.toggle("open", open);
    hudToggle.setAttribute("aria-expanded", String(open));
    if (open) {
      walker.releasePointer();
      // Keyboard picking: focus the current station; arrows move, Enter picks (see the drawer keydown below).
      requestAnimationFrame(() => document.querySelector("[data-station].active")?.focus());
    } else if (hud.contains(document.activeElement)) {
      document.activeElement.blur();
    }
  };
  hud.addEventListener("keydown", event => {
    // Map segments are SVG, which has no native button behaviour: Enter and Space pick them.
    if ((event.key === "Enter" || event.key === " ") && event.target.matches?.(".seat")) {
      event.preventDefault();
      event.stopPropagation();
      event.target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      return;
    }
    const items = [...document.querySelectorAll("#seat-map .seat")];
    const index = items.indexOf(document.activeElement);
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (index < 0 || !step) return;
    event.preventDefault();
    event.stopPropagation(); // the arrows would also turn the view
    items[(index + step + items.length) % items.length].focus();
  });
  hudToggle.addEventListener("click", () => setHudOpen(!hud.classList.contains("open")));
  $("#hud-close").addEventListener("click", () => setHudOpen(false));
  hud.addEventListener("click", event => { if (event.target === hud) setHudOpen(false); }); // the backdrop is hud::before
  canvas.addEventListener("pointerdown", () => { if (hud.classList.contains("open")) setHudOpen(false); });

  const showNotice = message => {
    notice.textContent = message;
    notice.classList.add("show");
    window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => notice.classList.remove("show"), 2100);
  };

  // Stations: one picker in the drawer; Q / E and LB / RB step through them in order.
  const stationButtons = [...document.querySelectorAll("[data-station]")];
  const markStation = id => {
    for (const button of stationButtons) {
      button.classList.toggle("active", button.dataset.station === id);
      button.setAttribute("aria-pressed", String(button.dataset.station === id));
    }
    showSeatCard(walker.station, false);
  };
  const goTo = id => {
    const label = walker.goTo(id);
    if (!label) return;
    $("#location").textContent = label;
    markStation(id);
    document.body.classList.toggle("on-stage", id === "stage");
  };
  markStation(walker.station.id);
  for (const button of stationButtons) {
    // Hover or focus previews the spot in the card; leaving shows the current spot again.
    const preview = () => {
      const station = walker.stations.find(item => item.id === button.dataset.station);
      showSeatCard(station, station.id !== walker.station.id);
    };
    button.addEventListener("pointerenter", preview);
    button.addEventListener("focus", preview);
    for (const type of ["pointerleave", "blur"]) button.addEventListener(type, () => showSeatCard(walker.station, false));
    button.addEventListener("click", () => {
      goTo(button.dataset.station);
      setHudOpen(false);
      if (button.dataset.station === "stage" && document.body.dataset.input === "touch") showNotice("左側按住拖動可在舞台上走動");
    });
  }
  const previewCinema = () => showSeatCard({ id: "cinema", label: "觀影模式" }, true);
  for (const cinemaSeat of document.querySelectorAll(".js-cinema")) {
    cinemaSeat.addEventListener("pointerenter", previewCinema);
    cinemaSeat.addEventListener("focus", previewCinema);
    for (const type of ["pointerleave", "blur"]) cinemaSeat.addEventListener(type, () => showSeatCard(walker.station, false));
    cinemaSeat.addEventListener("click", () => setHudOpen(false)); // media.js enters cinema ([data-cinema])
  }
  // Number keys 1-5 jump to five chosen stations; the picks live beside the seat map (this tab only), badged on it.
  const stationHotkeys = ["stage", "rock-c", "lower-c", "middle-c", "upper-c"];
  const PAD_ARROWS = ["↑", "→", "↓", "←"]; // D-pad up / right / down / left = hotkeys 1-4
  const drawBadges = () => {
    $("#seat-badges").innerHTML = stationHotkeys.map((id, index) => {
      const [x, y] = badgeAt[id];
      // Keyboard shows the number; the gamepad's D-pad reaches the first four (↑ → ↓ ←), so the fifth has no badge there.
      const arrow = PAD_ARROWS[index];
      return `<g class="${arrow ? "" : "kbm-only"}"><circle cx="${x}" cy="${y}" r="9"></circle><text class="kbm-only" x="${x}" y="${y}">${index + 1}</text>${arrow ? `<text class="pad-only" x="${x}" y="${y}">${arrow}</text>` : ""}</g>`;
    }).join("");
  };
  stationHotkeys.forEach((id, index) => {
    const select = document.createElement("select");
    select.className = "setting-select";
    select.setAttribute("aria-label", `快捷鍵 ${index + 1}`);
    for (const station of walker.stations) select.add(new Option(station.label, station.id, false, station.id === id));
    select.addEventListener("change", () => { stationHotkeys[index] = select.value; drawBadges(); });
    const label = document.createElement("label");
    const key = document.createElement("kbd");
    key.innerHTML = `<span class="kbm-only">${index + 1}</span>${PAD_ARROWS[index] ? `<span class="pad-only">${PAD_ARROWS[index]}</span>` : ""}`;
    label.append(key, select);
    $("#station-hotkeys").append(label);
  });
  drawBadges();

  // Hide every overlay and keep only the scene; U, the drawer button or the top-right corner button brings it back.
  // Modes (設定 → 介面顯示): show, hide, or auto = hidden until the cursor moves, hidden again after 2.5 s still.
  const uiMode = $("#ui-mode");
  let idleTimer = 0;
  const setUiHidden = hidden => document.body.classList.toggle("ui-hidden", hidden);
  const setUiMode = mode => {
    uiMode.value = mode;
    document.body.classList.toggle("ui-auto", mode === "auto");
    setUiHidden(mode !== "show");
    if (mode === "show") return;
    setHudOpen(false);
    if (mode === "hide") showNotice(document.body.dataset.input === "kbm" ? "已隱藏介面，按 U 或移到右上角顯示" : "已隱藏介面，點右上角顯示");
  };
  uiMode.addEventListener("change", () => setUiMode(uiMode.value));
  $("#hide-ui").addEventListener("click", () => setUiMode("hide"));
  $("#ui-reveal").addEventListener("click", () => setUiMode("show"));
  window.addEventListener("pointermove", event => {
    // Mouse-look (pointer locked) moves the view, not the cursor: it does not wake the UI.
    if (uiMode.value !== "auto" || document.pointerLockElement) return;
    setUiHidden(false);
    window.clearTimeout(idleTimer);
    // Stays up while the cursor rests on the UI or the picker is open; hides once it is back on the scene and still.
    if (event.target === canvas) idleTimer = window.setTimeout(() => { if (uiMode.value === "auto" && !hud.classList.contains("open")) setUiHidden(true); }, 2500);
  });

  walker.onCycle = direction => {
    const ids = walker.stations.map(station => station.id);
    const next = ids[(ids.indexOf(walker.station.id) + direction + ids.length) % ids.length];
    goTo(next);
    showNotice(walker.station.label);
  };

  const setHelpOpen = open => {
    helpLayer.classList.toggle("open", open);
    helpLayer.setAttribute("aria-hidden", String(!open));
    helpToggle.setAttribute("aria-expanded", String(open));
    helpToggle.setAttribute("aria-label", open ? "關閉設定" : "打開設定（O）");
    document.body.classList.toggle("help-open", open);
    walker.inputPaused = open;
    if (open) {
      walker.keys.clear();
      helpClose.focus();
    } else {
      helpToggle.focus();
    }
  };

  // Prompts follow the last input device, as console/PC games do: keyboard+mouse, gamepad or touch.
  const setInput = mode => { if (document.body.dataset.input !== mode) document.body.dataset.input = mode; };
  setInput(matchMedia("(pointer:coarse)").matches ? "touch" : "kbm");
  window.addEventListener("keydown", event => { if (event.isTrusted) setInput("kbm"); }, true); // the gamepad sends synthetic keys
  window.addEventListener("pointerdown", event => setInput(event.pointerType === "touch" || event.pointerType === "pen" ? "touch" : "kbm"), true);
  window.addEventListener("mousemove", event => { if (Math.abs(event.movementX) + Math.abs(event.movementY) > 6) setInput("kbm"); }, true);
  walker.onGamepadInput = () => setInput("pad");
  const inputTab = () => ({ kbm: "keyboard", pad: "gamepad", touch: "touch" })[document.body.dataset.input];
  // 設定 and H / ⋯ › 操作指南 open the same panel on different tabs: settings, or the controls for the current device.
  const showInputTab = () => selectHelpTab(inputTab());

  const selectHelpTab = name => {
    for (const tab of document.querySelectorAll("[data-help-tab]")) {
      const selected = tab.dataset.helpTab === name;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    for (const content of document.querySelectorAll("[data-help-content]")) content.hidden = content.dataset.helpContent !== name;
    $("#help-title").textContent = name === "settings" ? "設定" : "操作指南";
    $(".help-intro").hidden = name === "settings";
  };

  // View settings, kept in memory for this tab only. Styled sliders show their fill through --fill; media.js
  // repaints the seek bars it moves itself.
  document.addEventListener("input", event => { if (event.target.type === "range") paintRange(event.target); });
  const sensitivity = $("#look-sensitivity");
  const showSensitivity = () => { $("#look-sensitivity-value").textContent = `${Number(sensitivity.value).toFixed(1)}×`; };
  sensitivity.value = walker.settings.lookSensitivity;
  showSensitivity();
  sensitivity.addEventListener("input", () => { walker.setSettings({ lookSensitivity: Number(sensitivity.value) }); showSensitivity(); });
  const invertY = $("#invert-y");
  invertY.checked = walker.settings.invertY;
  invertY.addEventListener("change", () => walker.setSettings({ invertY: invertY.checked }));
  requestAnimationFrame(() => document.querySelectorAll("input[type=range]").forEach(paintRange));

  helpToggle.addEventListener("click", () => {
    if (!helpLayer.classList.contains("open")) selectHelpTab("settings");
    setHelpOpen(!helpLayer.classList.contains("open"));
  });
  $("#guide-open").addEventListener("click", () => { showInputTab(); setHelpOpen(true); });
  // ⋯ menu: the rarely used switches. Any pick, a click elsewhere or Esc closes it.
  const moreToggle = $("#more-toggle");
  const moreMenu = $("#more-menu");
  const setMoreOpen = open => { moreMenu.hidden = !open; moreToggle.setAttribute("aria-expanded", String(open)); };
  moreToggle.addEventListener("click", () => setMoreOpen(moreMenu.hidden));
  moreMenu.addEventListener("click", () => setMoreOpen(false));
  document.addEventListener("pointerdown", event => { if (!event.target.closest(".more")) setMoreOpen(false); });
  document.addEventListener("keydown", event => { if (event.key === "Escape" && !moreMenu.hidden) { setMoreOpen(false); moreToggle.focus(); event.stopImmediatePropagation(); } }, true);
  $("#control-note").addEventListener("click", () => { showInputTab(); setHelpOpen(true); });
  helpClose.addEventListener("click", () => setHelpOpen(false));
  $("#help-backdrop").addEventListener("click", () => setHelpOpen(false));
  for (const tab of document.querySelectorAll("[data-help-tab]")) tab.addEventListener("click", () => selectHelpTab(tab.dataset.helpTab));

  document.addEventListener("keydown", event => {
    const isEditing = event.target instanceof HTMLElement && event.target.matches("input, textarea, select, [contenteditable='true']");
    if (helpLayer.classList.contains("open")) {
      event.stopPropagation();
      // M swaps the guide for the media panel (the panel's own H swaps back); O and H switch between settings and keys.
      if (event.code === "KeyM" && !isEditing && !event.repeat) {
        event.preventDefault();
        setHelpOpen(false);
        $("#media-toggle").click();
        return;
      }
      if ((event.code === "KeyO" || event.code === "KeyH") && !isEditing && !event.repeat) {
        event.preventDefault();
        if (event.code === "KeyO") selectHelpTab("settings");
        else showInputTab();
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setHelpOpen(false);
        return;
      }
      if (event.key === "Tab") {
        const focusable = [...helpPanel.querySelectorAll("button:not([disabled]), input, select, [href], [tabindex]:not([tabindex='-1'])")].filter(element => !element.closest("[hidden]"));
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
      if (event.target.matches?.("[role='tab']") && ["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) {
        const tabs = [...document.querySelectorAll("[data-help-tab]")];
        const current = tabs.indexOf(event.target);
        const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (current + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
        event.preventDefault();
        selectHelpTab(tabs[next].dataset.helpTab);
        tabs[next].focus();
      }
      return;
    }
    if (isEditing || document.body.classList.contains("media-open") || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Escape" && walker.active && !document.body.classList.contains("cinema")) {
      event.preventDefault();
      setHudOpen(!hud.classList.contains("open"));
      return;
    }
    if (event.code === "KeyF" && !fullscreen.hidden) { fullscreen.click(); return; }
    if (event.code === "KeyN") { soundButton.click(); return; }
    if (event.code === "KeyL" && walker.active && !document.body.classList.contains("cinema")) { setHudOpen(!hud.classList.contains("open")); return; }
    if (event.code === "KeyU" && walker.active) { setUiMode(document.body.classList.contains("ui-hidden") ? "show" : "hide"); return; }
    if (event.code === "KeyO") { selectHelpTab("settings"); setHelpOpen(true); return; }
    if (event.code === "KeyB" && walker.active && !document.body.classList.contains("cinema")) {
      const layout = $("#screen-layout");
      layout.selectedIndex = (layout.selectedIndex + 1) % layout.options.length;
      layout.dispatchEvent(new Event("change"));
      showNotice(`螢幕配置：${layout.selectedOptions[0].text}`);
      return;
    }
    const hotkey = /^Digit([1-5])$/.exec(event.code);
    if (hotkey && walker.active) {
      goTo(stationHotkeys[hotkey[1] - 1]);
      showNotice(walker.station.label);
      return;
    }
    if (event.key.toLowerCase() === "h" || event.key === "?" || event.key === "F1") {
      event.preventDefault();
      showInputTab();
      setHelpOpen(true);
    }
  });

  // The main action on the title screen: go in and open the playlist so the files land in the venue straight away.
  $("#intro-media").addEventListener("click", () => { $("#enter").click(); $("#media-toggle").click(); $("#media-files").click(); });
  let introduced = false;
  $("#enter").addEventListener("click", () => {
    intro.classList.add("hidden");
    hud.classList.add("visible");
    touchUI.classList.add("visible");
    document.body.classList.add("playing");
    document.body.classList.toggle("on-stage", walker.station.id === "stage");
    setHudOpen(false);
    walker.activate();
    if (introduced) return; // the first entry of this page load introduces the controls; later ones go straight in
    introduced = true;
    startGuide();
  });

  // First-entry guide: one step at a time, in the words of the device in use; each step ends when the player has
  // done it, so someone who already knows the controls is through in seconds. Nothing is remembered between visits.
  const pad = key => `<kbd class="pad">${key}</kbd>`;
  const GUIDE = [
    { done: s => Math.abs(walker.yaw - s.yaw) + Math.abs(walker.pitch - s.pitch) > .5,
      kbm: "點一下畫面，再移動滑鼠<strong>環視四周</strong>", touch: "拖曳畫面<strong>環視四周</strong>", pad: `推右搖桿${pad("R")}<strong>環視四周</strong>` },
    { only: () => walker.station.id === "stage", done: s => walker.position.distanceTo(s.position) > 1.5,
      kbm: "<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>在舞台上<strong>走動</strong>，按住 <kbd>Shift</kbd> 跑", touch: "按住左下角拖動，在舞台上<strong>走動</strong>", pad: `推左搖桿${pad("L")}在舞台上<strong>走動</strong>` },
    { done: s => walker.station !== s.station,
      kbm: "按 <kbd>L</kbd> 打開座位圖<strong>換位置</strong>，或按 <kbd>1</kbd>–<kbd>5</kbd> 直接過去", touch: "點左上角「你在」<strong>換位置</strong>", pad: `${pad("LB")}${pad("RB")}<strong>換位置</strong>，十字鍵直接過去` },
    { done: () => document.body.classList.contains("media-open") || document.body.classList.contains("has-now"),
      kbm: "按 <kbd>M</kbd> 打開播放清單，<strong>放進你的音樂或影片</strong>", touch: "點右上角「播放清單」，<strong>放進你的音樂或影片</strong>", pad: `按 ${pad("≡")} 打開播放清單，<strong>放進你的音樂或影片</strong>` },
  ];
  const GUIDE_END = { kbm: "都會了。其他操作按 <kbd>H</kbd> 看操作指南", touch: "都會了。其他操作在右上角「⋯」→「操作指南」", pad: "都會了。其他操作在右上角「⋯」→「操作指南」" };
  const guide = $("#guide");
  let guideTimer = 0;
  const stopGuide = () => { window.clearInterval(guideTimer); guide.hidden = true; };
  function startGuide() {
    let step = -1, start = null, shown = "", pause = 0;
    const next = () => {
      do step += 1; while (step < GUIDE.length && GUIDE[step].only && !GUIDE[step].only());
      start = { yaw: walker.yaw, pitch: walker.pitch, position: walker.position.clone(), station: walker.station };
      guide.classList.remove("done");
      guide.classList.toggle("last", step === GUIDE.length);
      shown = "";
    };
    next();
    guide.hidden = false;
    guideTimer = window.setInterval(() => {
      if (!walker.active) return stopGuide();
      const input = document.body.dataset.input;
      const current = GUIDE[step] ?? GUIDE_END;
      if (shown !== input) { // follows a change of device mid-step
        $("#guide-count").textContent = step < GUIDE.length ? `${step + 1} / ${GUIDE.length}` : "完成";
        $("#guide-text").innerHTML = current[input];
        shown = input;
      }
      if (pause > 0) { pause -= 1; if (!pause) step < GUIDE.length ? next() : stopGuide(); return; }
      if (step === GUIDE.length) { pause = 30; return; } // the closing line stays 6 s
      if (current.only && !current.only()) return next();
      if (current.done(start)) { guide.classList.add("done"); pause = 4; }
    }, 200);
  }
  $("#guide-skip").addEventListener("click", stopGuide);
  $("#exit").addEventListener("click", () => {
    if (helpLayer.classList.contains("open")) setHelpOpen(false);
    walker.deactivate();
    intro.classList.remove("hidden");
    hud.classList.remove("visible");
    touchUI.classList.remove("visible");
    stopGuide();
    document.body.classList.remove("playing", "on-stage");
    setHudOpen(false);
  });

  selectHelpTab(inputTab());
  const updatePadStatus = gamepad => {
    padStatus.textContent = gamepad ? "手柄已連接 · 操作已就緒" : "尚未偵測到手柄";
    padStatus.parentElement.classList.toggle("connected", Boolean(gamepad));
  };
  // Gamepad (standard mapping). In the venue: D-pad = hotkeys 1-4, X play/pause, Y cinema, View seat picker,
  // Menu playlist, L3 screen layout, B leaves cinema. In a menu: D-pad moves focus (left / right adjust sliders,
  // lists and tabs), A picks, B / Menu close, LB / RB swap between playlist, settings and guide.
  // Most of it sends the keyboard's key, so the keyboard paths stay the single source of each action.
  // shortcut: one step per press (no auto-repeat while held); add repeat if long lists get tedious.
  const BTN = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, view: 8, menu: 9, l3: 10, up: 12, down: 13, left: 14, right: 15 };
  const sendKey = (code, key, target = document.body) => target.dispatchEvent(new KeyboardEvent("keydown", { code, key, bubbles: true, cancelable: true }));
  const openMenu = () => document.body.classList.contains("media-open") ? $("#media-panel") : helpLayer.classList.contains("open") ? helpPanel : hud.classList.contains("open") ? hud : null;
  const focusables = menu => [...menu.querySelectorAll("button:not([disabled]), input:not([disabled]):not([type=file]), select:not([disabled]), summary, a[href], [tabindex]:not([tabindex='-1'])")]
    .filter(element => element.getClientRects().length && !element.closest("[hidden]"));
  const moveFocus = (menu, step) => {
    const items = focusables(menu);
    if (!items.length) return;
    const index = items.indexOf(document.activeElement);
    const next = items[index < 0 ? 0 : (index + step + items.length) % items.length];
    next.focus();
    next.scrollIntoView({ block: "nearest" });
  };
  const adjust = (menu, step) => {
    const element = document.activeElement;
    if (!menu.contains(element)) { moveFocus(menu, step); return; }
    if (element.matches("input[type=range]")) {
      if (step > 0) element.stepUp(); else element.stepDown();
      element.dispatchEvent(new Event("input", { bubbles: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
    } else if (element.matches("select")) {
      const index = Math.min(element.options.length - 1, Math.max(0, element.selectedIndex + step));
      if (index !== element.selectedIndex) { element.selectedIndex = index; element.dispatchEvent(new Event("change", { bubbles: true })); }
    } else if (element.matches("[role='tab']")) {
      sendKey(step > 0 ? "ArrowRight" : "ArrowLeft", step > 0 ? "ArrowRight" : "ArrowLeft", element);
    } else moveFocus(menu, step);
  };
  const PANELS = [["KeyM", "m"], ["KeyO", "o"], ["KeyH", "h"]]; // playlist, settings, guide
  walker.onPadButton = index => {
    const menu = openMenu();
    if (menu) {
      if (index === BTN.up || index === BTN.down) moveFocus(menu, index === BTN.down ? 1 : -1);
      else if (index === BTN.left || index === BTN.right) adjust(menu, index === BTN.right ? 1 : -1);
      else if (index === BTN.a) {
        const element = document.activeElement;
        if (!menu.contains(element) || element === menu) moveFocus(menu, 1);
        else element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); // SVG seats have no .click()
      } else if (index === BTN.b || index === BTN.menu) sendKey("Escape", "Escape");
      else if ((index === BTN.lb || index === BTN.rb) && menu !== hud) {
        const current = menu.id === "media-panel" ? 0 : document.querySelector("#tab-settings").getAttribute("aria-selected") === "true" ? 1 : 2;
        const [code, key] = PANELS[(current + (index === BTN.rb ? 1 : 2)) % 3];
        sendKey(code, key);
      }
      return true; // nothing reaches the venue while a menu is open
    }
    if (document.body.classList.contains("cinema")) {
      if (index === BTN.b || index === BTN.y) { sendKey("Escape", "Escape"); return true; }
      return false;
    }
    const dpad = [BTN.up, BTN.right, BTN.down, BTN.left].indexOf(index);
    if (dpad >= 0) sendKey(`Digit${dpad + 1}`, String(dpad + 1));
    else if (index === BTN.x) sendKey("Space", " ");
    else if (index === BTN.y) sendKey("KeyT", "t");
    else if (index === BTN.view) sendKey("Escape", "Escape");
    else if (index === BTN.menu) sendKey("KeyM", "m");
    else if (index === BTN.l3) sendKey("KeyB", "b");
    else return false;
    return true;
  };
  walker.onGamepadChange = gamepad => {
    updatePadStatus(gamepad);
    showNotice(gamepad ? "手柄已連接 · 十字鍵快捷位置，≡ 播放清單" : "手柄已斷開");
  };
  updatePadStatus([...(navigator.getGamepads?.() || [])].find(gamepad => gamepad?.connected) || null);
  walker.onGamepadStart = () => {
    if (!intro.classList.contains("hidden") && !helpLayer.classList.contains("open") && !document.body.classList.contains("media-open")) $("#enter").click();
  };

  soundButton.addEventListener("click", async () => {
    const enabled = await audio.toggle();
    soundButton.querySelector("svg").outerHTML = icon(enabled ? "volume" : "volume-off");
    soundButton.querySelector("span").textContent = enabled ? "環境音：開" : "環境音";
    soundButton.setAttribute("aria-label", enabled ? "關閉環境音" : "開啟環境音");
  });

  // Fullscreen where the browser allows it (Android, iPad, desktop). iPhone Safari has no page fullscreen:
  // the intro suggests "Add to Home Screen", which opens without the address and tab bars.
  $("#touch-jump").addEventListener("pointerdown", event => { event.preventDefault(); walker.jump(); });
  // Touch fly arrows hold the same keys as R / C while pressed.
  for (const button of document.querySelectorAll("[data-fly]")) {
    button.addEventListener("pointerdown", event => { event.preventDefault(); walker.keys.add(button.dataset.fly); });
    for (const type of ["pointerup", "pointercancel", "pointerleave"]) button.addEventListener(type, () => walker.keys.delete(button.dataset.fly));
  }
  const fullscreen = $("#fullscreen");
  if (document.fullscreenEnabled) {
    fullscreen.hidden = false;
    fullscreen.addEventListener("click", () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen().catch(() => showNotice("瀏覽器不允許全螢幕"));
    });
  }
  const iOS = /iP(hone|od)/.test(navigator.userAgent);
  $("#ios-tip").hidden = !iOS || navigator.standalone === true;
}
