export function setupUI(walker, audio) {
  const intro = document.querySelector("#intro");
  const hud = document.querySelector("#hud");
  const crosshair = document.querySelector("#crosshair");
  const mobilePad = document.querySelector(".mobile-pad");
  const mobileActions = document.querySelector(".mobile-actions");
  const location = document.querySelector("#location");
  const notice = document.querySelector("#notice");
  const soundButton = document.querySelector("#sound");
  const helpToggle = document.querySelector("#help-toggle");
  const helpLayer = document.querySelector("#help-layer");
  const helpPanel = document.querySelector("#help-panel");
  const helpClose = document.querySelector("#help-close");
  const padStatus = document.querySelector("#pad-status");
  const fixedCameraToggle = document.querySelector("#fixed-camera-toggle");
  const fixedCameraState = document.querySelector("#fixed-camera-mode-state");
  const fixedCameraLabel = document.querySelector("#fixed-camera-toggle-label");
  let noticeTimer = 0;

  const showNotice = message => {
    notice.textContent = message;
    notice.classList.add("show");
    window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => notice.classList.remove("show"), 2100);
  };

  const setHelpOpen = open => {
    helpLayer.classList.toggle("open", open);
    helpLayer.setAttribute("aria-hidden", String(!open));
    helpToggle.setAttribute("aria-expanded", String(open));
    helpToggle.setAttribute("aria-label", `${open ? "關閉" : "打開"}操作指南（H）`);
    document.body.classList.toggle("help-open", open);
    walker.inputPaused = open;
    if (open) {
      walker.keys.clear();
      walker.jumpRequested = false;
    }
    if (open) {
      if (walker.locked) document.exitPointerLock();
      helpClose.focus();
    } else {
      helpToggle.focus();
    }
  };

  const selectHelpTab = name => {
    for (const tab of document.querySelectorAll("[data-help-tab]")) {
      const selected = tab.dataset.helpTab === name;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    for (const content of document.querySelectorAll("[data-help-content]")) {
      content.hidden = content.dataset.helpContent !== name;
    }
  };

  // Control settings, saved by the walker in localStorage.
  const bindSensitivity = (id, key) => {
    const input = document.querySelector(`#${id}`);
    const label = document.querySelector(`#${id}-value`);
    const show = () => { label.textContent = `${Number(input.value).toFixed(1)}×`; };
    input.value = walker.settings[key];
    show();
    input.addEventListener("input", () => { walker.setSettings({ [key]: Number(input.value) }); show(); });
  };
  bindSensitivity("mouse-sensitivity", "mouseSensitivity");
  bindSensitivity("pad-sensitivity", "padSensitivity");
  const invertY = document.querySelector("#invert-y");
  invertY.checked = walker.settings.invertY;
  invertY.addEventListener("change", () => walker.setSettings({ invertY: invertY.checked }));

  helpToggle.addEventListener("click", () => setHelpOpen(!helpLayer.classList.contains("open")));
  document.querySelector("#control-note").addEventListener("click", () => setHelpOpen(true));
  helpClose.addEventListener("click", () => setHelpOpen(false));
  document.querySelector("#help-backdrop").addEventListener("click", () => setHelpOpen(false));
  for (const tab of document.querySelectorAll("[data-help-tab]")) {
    tab.addEventListener("click", () => selectHelpTab(tab.dataset.helpTab));
  }
  for (const button of document.querySelectorAll("[data-help-view]")) {
    button.addEventListener("click", () => {
      document.querySelector(`[data-view="${button.dataset.helpView}"]`)?.click();
      setHelpOpen(false);
    });
  }

  document.addEventListener("keydown", event => {
    const isEditing = event.target instanceof HTMLElement && event.target.matches("input, textarea, select, [contenteditable='true']");
    if (helpLayer.classList.contains("open")) {
      event.stopPropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        setHelpOpen(false);
        return;
      }
      if (event.key === "Tab") {
        const focusable = [...helpPanel.querySelectorAll("button:not([disabled]), input, [href], [tabindex]:not([tabindex='-1'])")].filter(element => !element.closest("[hidden]"));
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
    if (walker.active && event.key.toLowerCase() === "v") {
      event.preventDefault();
      fixedCameraToggle.click();
      return;
    }
    if (event.key.toLowerCase() === "h" || event.key === "?" || event.key === "F1") {
      event.preventDefault();
      if (matchMedia("(pointer:coarse)").matches) selectHelpTab("touch");
      setHelpOpen(true);
    }
  });

  document.querySelector("#enter").addEventListener("click", () => {
    intro.classList.add("hidden");
    hud.classList.add("visible");
    mobilePad.classList.add("visible");
    mobileActions.classList.add("visible");
    walker.activate();
    showNotice(matchMedia("(pointer:fine)").matches ? "W A S D 移動 · 按 Esc 可選擇其他樓層" : "拖動畫面環視 · 使用方向鍵移動");
  });
  document.querySelector("#exit").addEventListener("click", () => {
    if (helpLayer.classList.contains("open")) setHelpOpen(false);
    walker.deactivate();
    intro.classList.remove("hidden");
    hud.classList.remove("visible");
    mobilePad.classList.remove("visible");
    mobileActions.classList.remove("visible");
    crosshair.classList.remove("visible");
  });

  for (const button of document.querySelectorAll("[data-view]")) {
    button.addEventListener("click", () => {
      const label = walker.teleport(button.dataset.view);
      if (!label) return;
      location.textContent = label;
      for (const item of document.querySelectorAll("[data-view]")) item.classList.toggle("active", item === button);
      if (walker.fixedCamera) showNotice(`固定機位已切換：${label}`);
    });
  }

  fixedCameraToggle.addEventListener("click", () => {
    const enabled = !walker.fixedCamera;
    if (enabled) {
      const selectedView = document.querySelector(".view-button.active")?.dataset.view || "floor";
      walker.teleport(selectedView);
    }
    walker.setFixedCamera(enabled);
  });
  walker.onRunToggle = running => showNotice(running ? "跑步模式 · 再按 Shift 回到步行" : "步行模式");

  walker.onFixedCameraChange = enabled => {
    document.body.classList.toggle("fixed-camera", enabled);
    fixedCameraToggle.setAttribute("aria-pressed", String(enabled));
    fixedCameraToggle.setAttribute("aria-label", enabled ? "退出固定機位 180 度全景模式（V）" : "開啟固定機位 180 度全景模式（V）");
    fixedCameraToggle.classList.toggle("active", enabled);
    fixedCameraLabel.textContent = "固定機位";
    fixedCameraState.textContent = enabled ? "已鎖定 · 再點一次退出" : "橫向 180° 全景 · 按下後鎖定";
    if (walker.active) {
      const portraitTouch = matchMedia("(pointer:coarse)").matches && innerHeight > innerWidth;
      showNotice(enabled && portraitTouch ? "橫向持握手機，更適合欣賞 180° 全景" : enabled ? "已進入 180° 固定機位 · 選取機位可切換" : "已退出固定機位 · 可自由漫遊");
    }
  };
  walker.onFixedCameraToggle = () => fixedCameraToggle.click();
  walker.onFixedViewCycle = direction => {
    const views = [...document.querySelectorAll("[data-view]")];
    const selected = views.findIndex(button => button.classList.contains("active"));
    views[(selected + direction + views.length) % views.length]?.click();
  };

  walker.onLockChange = locked => {
    crosshair.classList.toggle("visible", locked);
    document.body.classList.toggle("pointer-locked", locked);
    if (!locked && walker.active && !walker.fixedCamera && !helpLayer.classList.contains("open") && !document.body.classList.contains("media-open")) showNotice("已釋放滑鼠 · 點選左側位置切換樓層");
  };

  selectHelpTab(matchMedia("(pointer:coarse)").matches ? "touch" : "keyboard");
  const updatePadStatus = gamepad => {
    padStatus.textContent = gamepad ? "手柄已連接 · 操作已就緒" : "尚未偵測到手柄";
    padStatus.parentElement.classList.toggle("connected", Boolean(gamepad));
  };
  walker.onGamepadChange = gamepad => {
    updatePadStatus(gamepad);
    showNotice(gamepad ? "手柄已連接 · 左搖桿移動，右搖桿環視" : "手柄已斷開");
  };
  const connectedGamepads = navigator.getGamepads?.() || [];
  updatePadStatus([...connectedGamepads].find(gamepad => gamepad?.connected) || null);
  walker.onGamepadStart = () => {
    if (!intro.classList.contains("hidden") && !helpLayer.classList.contains("open") && !document.body.classList.contains("media-open")) document.querySelector("#enter").click();
  };

  soundButton.addEventListener("click", async () => {
    const enabled = await audio.toggle();
    soundButton.innerHTML = enabled ? "♫ <span>音效開</span>" : "♫ <span>音效</span>";
    soundButton.setAttribute("aria-label", enabled ? "關閉環境音" : "開啟環境音");
  });

}
