import { THEMES, customTheme, applyTheme } from "./world/theme.js";

const $ = selector => document.querySelector(selector);
const clamp = value => Math.max(0, Math.min(1, Number(value) || 0));

function formatTime(value) {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  const seconds = Math.floor(value);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function parseVttTime(value) {
  const match = value.trim().match(/^(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})$/); // "," is SRT's decimal mark
  if (!match) return NaN;
  return Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4]) / 1000;
}

function parseVtt(text) {
  return text.replace(/^\uFEFF/, "").split(/\r?\n\s*\r?\n/).flatMap(block => {
    const lines = block.split(/\r?\n/);
    const timingIndex = lines.findIndex(line => line.includes("-->"));
    if (timingIndex < 0) return [];
    const [start, end] = lines[timingIndex].split("-->").map(part => part.trim().split(/\s+/)[0]);
    const from = parseVttTime(start);
    const to = parseVttTime(end);
    const caption = lines.slice(timingIndex + 1).join("\n").replace(/<[^>]+>|\{\\[^}]*\}/g, "").trim(); // drop <i>/<font> tags and {\an8}
    return Number.isFinite(from) && Number.isFinite(to) && to > from && caption ? [{ from, to, caption }] : [];
  });
}

// Range fill for the styled sliders (WebKit has no progress pseudo-element).
export const paintRange = input => input.style.setProperty("--fill", `${(input.value - input.min) / (input.max - input.min) * 100}%`);
export const icon = name => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;

export function setupMediaUI(walker, audio, stage, crowd, setCinemaView = () => {}) {
  const layer = $("#media-layer");
  const panel = $("#media-panel");
  const toggle = $("#media-toggle");
  const close = $("#media-close");
  const status = $("#media-status");
  const audioElement = $("#local-audio-source");
  const videoElement = $("#local-video-source");
  const urls = new Set();
  const tracks = [];
  let activeTrack = -1;
  let videoUrl = null; // the loaded video's URL (videos[activeVideo].url)
  const videos = [];
  let activeVideo = -1;
  let musicConnected = false;
  let videoConnected = false;
  let repeatMode = "off"; // off | all | one
  let shuffle = false;
  const played = new Set();  // shuffle: tracks already heard this round
  const history = [];        // shuffle: what "previous" steps back through
  let videoRepeat = "off";   // same modes as the music list; "one" uses the video element's own loop
  let videoShuffle = false;
  const videosSeen = new Set();
  let cues = [];
  // Next index in a list, or -1 when done. Shuffle draws from items not yet played this round.
  const pickNext = (items, active, shuffleOn, repeat, seen) => {
    if (!items.length) return -1;
    if (shuffleOn) {
      let pool = items.filter(item => !seen.has(item));
      if (!pool.length && repeat === "all") {
        seen.clear();
        pool = items.filter((item, index) => index !== active || items.length === 1);
      }
      return pool.length ? items.indexOf(pool[Math.floor(Math.random() * pool.length)]) : -1;
    }
    if (active + 1 < items.length) return active + 1;
    return repeat === "all" ? 0 : -1;
  };
  // Drag handle shared by both lists: pointer drag reorders (mouse and touch); arrow keys move the row.
  const makeHandle = (list, row, name, index, count, move) => {
    const handle = document.createElement("button");
    handle.type = "button";
    handle.className = "track-handle";
    handle.innerHTML = icon("grip");
    handle.setAttribute("aria-label", `調整順序：${name}（上下鍵移動）`);
    handle.addEventListener("keydown", event => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      const to = index + (event.key === "ArrowUp" ? -1 : 1);
      move(index, to);
      list.querySelectorAll(".track-handle")[Math.max(0, Math.min(count - 1, to))]?.focus();
    });
    handle.addEventListener("pointerdown", event => {
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      row.classList.add("dragging");
      const follow = moveEvent => {
        const rows = [...list.querySelectorAll(".track-item")];
        const over = rows.find(other => other !== row && moveEvent.clientY < other.getBoundingClientRect().bottom && moveEvent.clientY > other.getBoundingClientRect().top);
        if (!over) return;
        const before = rows.indexOf(over) < rows.indexOf(row);
        list.insertBefore(row, before ? over : over.nextSibling);
      };
      const drop = () => {
        handle.removeEventListener("pointermove", follow);
        row.classList.remove("dragging");
        move(index, [...list.querySelectorAll(".track-item")].indexOf(row));
      };
      handle.addEventListener("pointermove", follow);
      handle.addEventListener("pointerup", drop, { once: true });
      handle.addEventListener("pointercancel", drop, { once: true });
    });
    return handle;
  };
  // Moves items[from] to `to` and returns where the active item ended up (null: nothing moved).
  const moveItem = (items, active, from, to) => {
    if (from === to || to < 0 || to >= items.length) return null;
    const current = items[active];
    items.splice(to, 0, items.splice(from, 1)[0]);
    return items.indexOf(current);
  };
  const repeatLabels = { off: "循環關閉", all: "清單循環", one: "單曲循環" };
  const paintModes = (loop, shuffleButton, repeat, shuffleOn, oneLabel) => {
    const label = repeat === "one" ? oneLabel : repeatLabels[repeat];
    loop.innerHTML = icon("repeat") + (repeat === "one" ? "<b class=\"badge\">1</b>" : "");
    loop.setAttribute("aria-pressed", String(repeat !== "off"));
    loop.setAttribute("aria-label", `${label}（點擊切換）`);
    loop.title = label;
    loop.classList.toggle("active", repeat !== "off");
    shuffleButton.setAttribute("aria-pressed", String(shuffleOn));
    shuffleButton.setAttribute("aria-label", `隨機播放${shuffleOn ? "開啟" : "關閉"}`);
    shuffleButton.title = shuffleOn ? "隨機播放：開" : "隨機播放：關";
    shuffleButton.classList.toggle("active", shuffleOn);
    return label;
  };

  const setStatus = (message, kind = "info") => {
    status.textContent = message;
    status.classList.toggle("error", kind === "error");
    status.classList.toggle("ready", kind === "ready");
  };
  const makeUrl = file => {
    const url = URL.createObjectURL(file);
    urls.add(url);
    return url;
  };
  const releaseUrl = url => {
    if (url && urls.delete(url)) URL.revokeObjectURL(url);
  };
  const updateClearButton = () => {
    $("#media-clear").disabled = tracks.length === 0 && videos.length === 0 && cues.length === 0;
  };
  const updateSyncAvailability = () => {
    $("#sync-audio").disabled = activeTrack < 0 || !videoUrl;
  };
  const setPanelOpen = open => {
    if (open && cinema) exitCinema();
    layer.classList.toggle("open", open);
    layer.setAttribute("aria-hidden", String(!open));
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "關閉演出媒體播放器（M）" : "打開演出媒體播放器（M）");
    document.body.classList.toggle("media-open", open);
    walker.inputPaused = open;
    if (open) {
      walker.keys.clear();
      close.focus();
    } else {
      toggle.focus();
    }
  };
  // Cinema mode: sit at the FOH platform, zoom onto the main screen, hide every overlay. Esc or the exit button leaves.
  let cinema = false;
  let exitTimer = 0;
  const exitButton = $("#cinema-exit");
  const flashExit = () => {
    exitButton.classList.add("show");
    window.clearTimeout(exitTimer);
    exitTimer = window.setTimeout(() => exitButton.classList.remove("show"), 2500);
  };
  const enterCinema = () => {
    if (!$("#intro").classList.contains("hidden")) $("#enter").click();
    if (layer.classList.contains("open")) setPanelOpen(false);
    walker.goTo("rock-c");
    $("#location").textContent = walker.station.label;
    for (const item of document.querySelectorAll("[data-station]")) item.classList.toggle("active", item.dataset.station === "rock-c");
    walker.inputPaused = true;
    cinema = true;
    document.body.classList.add("cinema");
    setCinemaView(true);
    flashExit();
  };
  const exitCinema = () => {
    if (!cinema) return;
    cinema = false;
    document.body.classList.remove("cinema");
    exitButton.classList.remove("show");
    setCinemaView(false);
    walker.inputPaused = false;
  };
  // Any [data-cinema] control, including the seat picker's (ui.js builds those after this runs).
  document.addEventListener("click", event => { if (event.target.closest?.("[data-cinema]")) enterCinema(); });
  exitButton.addEventListener("click", exitCinema);
  window.addEventListener("pointermove", () => { if (cinema) flashExit(); });
  window.addEventListener("pointerdown", () => { if (cinema) flashExit(); });
  document.addEventListener("keydown", event => {
    if (!cinema) {
      const editing = event.target instanceof HTMLElement && event.target.matches("input, textarea, select");
      if (event.code === "KeyT" && !editing && !event.repeat && !layer.classList.contains("open") && !document.body.classList.contains("help-open") && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        enterCinema();
      }
      return;
    }
    if (event.key === "Escape" || event.code === "KeyT") {
      event.preventDefault();
      event.stopImmediatePropagation();
      exitCinema();
    } else if (event.code === "KeyH" || event.key === "?" || event.key === "F1" || /^Digit[1-5]$|^Key[QE]$/.test(event.code)) {
      exitCinema(); // the guide opens, or the station changes, as usual (cinema's narrow zoom only suits its own seat)
    }
  }, true);

  const selectTab = name => {
    for (const tab of document.querySelectorAll("[data-media-tab]")) {
      const selected = tab.dataset.mediaTab === name;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    for (const content of document.querySelectorAll("[data-media-content]")) {
      content.hidden = content.dataset.mediaContent !== name;
    }
  };

  toggle.addEventListener("click", () => setPanelOpen(!layer.classList.contains("open")));
  close.addEventListener("click", () => setPanelOpen(false));
  $("#media-backdrop").addEventListener("click", () => setPanelOpen(false));
  for (const tab of document.querySelectorAll("[data-media-tab]")) {
    tab.addEventListener("click", () => selectTab(tab.dataset.mediaTab));
  }
  document.addEventListener("keydown", event => {
    if (!layer.classList.contains("open")) {
      const isEditing = event.target instanceof HTMLElement && event.target.matches("input, textarea, select, [contenteditable='true']");
      if (!isEditing && !document.body.classList.contains("help-open") && !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === "m") {
        event.preventDefault();
        setPanelOpen(true);
      }
      return;
    }
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation(); // ui.js listens on document too: Esc there would open the seat picker
      setPanelOpen(false);
      return;
    }
    // H swaps this panel for the guide, O for the settings (the guide's own M swaps back).
    if ((event.code === "KeyH" || event.code === "KeyO") && !event.target.matches?.("input[type=text], input[type=search], textarea") && !event.repeat) {
      event.preventDefault();
      setPanelOpen(false);
      $(event.code === "KeyH" ? "#guide-open" : "#help-toggle").click();
      return;
    }
    if (event.key === "Tab") {
      const focusable = [...panel.querySelectorAll("button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex='-1'])")]
        .filter(element => !element.closest("[hidden]") && element.type !== "file");
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
    if (event.target.matches?.("[role='tab']") && ["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) {
      const tabs = [...document.querySelectorAll("[data-media-tab]")];
      const current = tabs.indexOf(event.target);
      const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (current + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
      event.preventDefault();
      selectTab(tabs[next].dataset.mediaTab);
      tabs[next].focus();
    }
  });

  const renderTracks = () => {
    const list = $("#track-list");
    list.replaceChildren();
    $("#track-count").textContent = tracks.length;
    $("#media-audio").classList.toggle("is-empty", !tracks.length); // no transport to show for an empty list
    if (!tracks.length) {
      const empty = document.createElement("p");
      empty.className = "empty-list";
      empty.textContent = "音樂從場館音響播出，燈光跟著節拍";
      list.append(empty);
    } else {
      tracks.forEach((track, index) => {
        const row = document.createElement("div");
        row.className = "track-item";
        const button = document.createElement("button");
        button.type = "button";
        button.className = "track-row";
        button.classList.toggle("active", index === activeTrack);
        button.setAttribute("aria-pressed", String(index === activeTrack));
        const number = document.createElement("span");
        number.className = "track-number";
        number.textContent = String(index + 1).padStart(2, "0");
        const name = document.createElement("span");
        name.className = "track-title";
        name.textContent = track.name;
        button.append(number, name);
        button.addEventListener("click", () => loadTrack(index));
        const handle = makeHandle(list, row, track.name, index, tracks.length, moveTrack);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "track-remove";
        remove.innerHTML = icon("close");
        remove.setAttribute("aria-label", `從播放清單移除 ${track.name}`);
        remove.addEventListener("click", () => removeTrack(index));
        row.append(handle, button, remove);
        list.append(row);
      });
    }
    updateSyncAvailability();
    updateClearButton();
    updateAudioButton();
    showNow(); // order or count changed: the bar's "next track" line follows
  };

  const updateAudioProgress = () => {
    const duration = audioElement.duration;
    const valid = Number.isFinite(duration) && duration > 0;
    $("#audio-current").textContent = formatTime(audioElement.currentTime);
    $("#audio-duration").textContent = valid ? formatTime(duration) : "0:00";
    $("#audio-seek").value = valid ? String(Math.round(audioElement.currentTime / duration * 1000)) : "0";
    $("#audio-seek").disabled = !valid;
    paintRange($("#audio-seek"));
  };
  const updateVideoProgress = () => {
    const duration = videoElement.duration;
    const valid = Number.isFinite(duration) && duration > 0;
    $("#video-current").textContent = formatTime(videoElement.currentTime);
    $("#video-duration").textContent = valid ? formatTime(duration) : "0:00";
    $("#video-seek").value = valid ? String(Math.round(videoElement.currentTime / duration * 1000)) : "0";
    $("#video-seek").disabled = !valid;
    paintRange($("#video-seek"));
  };
  const syncEnabled = () => $("#sync-audio").checked && Boolean(videoUrl);
  // Index of the track to play after the current one, or -1 when the playlist is done.
  const upcoming = () => pickNext(tracks, activeTrack, shuffle, repeatMode, played);
  const moveTrack = (from, to) => {
    const moved = moveItem(tracks, activeTrack, from, to);
    if (moved === null) return;
    activeTrack = moved;
    renderTracks();
  };
  const loadTrack = (index, resume = true) => {
    if (!tracks.length) return;
    const wasPlaying = !audioElement.paused;
    audioElement.pause();
    const leaving = tracks[activeTrack];
    activeTrack = (index + tracks.length) % tracks.length;
    if (leaving && leaving !== tracks[activeTrack]) history.push(leaving);
    if (history.length > 100) history.shift();
    played.add(tracks[activeTrack]);
    audioElement.src = tracks[activeTrack].url;
    audioElement.load();
    $("#audio-name").textContent = tracks[activeTrack].name;
    $("#audio-state").textContent = "已載入 · 按播放開始";
    renderTracks();
    updateAudioProgress();
    if (resume && wasPlaying && !syncEnabled()) playMusic();
    if (resume && !videoElement.paused && syncEnabled()) playSyncedAudio();
  };
  const removeTrack = index => {
    const wasActive = index === activeTrack;
    const wasPlaying = !audioElement.paused;
    if (wasActive) audioElement.pause();
    const [removed] = tracks.splice(index, 1);
    releaseUrl(removed?.url);
    played.delete(removed);
    for (let i = history.length - 1; i >= 0; i -= 1) if (history[i] === removed) history.splice(i, 1);
    if (wasActive && tracks.length) {
      activeTrack = Math.min(index, tracks.length - 1);
      loadTrack(activeTrack);
      if (wasPlaying && !$("#sync-audio").checked) playMusic();
    } else if (wasActive) {
      activeTrack = -1;
      audioElement.removeAttribute("src");
      audioElement.load();
      $("#audio-name").textContent = "尚未選擇曲目";
      $("#audio-state").textContent = "選擇音訊檔案，建立播放清單";
      if ($("#sync-audio").checked) {
        $("#sync-audio").checked = false;
        videoElement.muted = false;
      }
      updateAudioButton();
      updateAudioProgress();
      renderTracks();
    } else {
      if (index < activeTrack) activeTrack -= 1;
      renderTracks();
    }
    setStatus(`已從播放清單移除：${removed?.name || "曲目"}`, "ready");
  };
  const updateAudioButton = () => {
    const playing = !audioElement.paused;
    const button = $("#audio-play");
    button.disabled = activeTrack < 0;
    button.innerHTML = `${icon(playing ? "pause" : "play")}<span>${playing ? "暫停" : "播放"}</span>`;
    button.setAttribute("aria-label", playing ? "暫停音樂" : "播放音樂");
    $("#audio-state").textContent = playing ? "正在播放" : activeTrack < 0 ? "選擇音訊檔案，建立播放清單" : "已載入 · 按播放開始";
    $("#audio-previous").disabled = activeTrack < 0;
    $("#audio-next").disabled = activeTrack < 0;
  };
  const playMusic = async () => {
    if (activeTrack < 0) return;
    if (syncEnabled()) {
      await playVideo();
      return;
    }
    videoElement.pause();
    videoElement.muted = false;
    const resume = audio.resume();
    const channel = audio.connectMedia(audioElement, "music");
    musicConnected = Boolean(channel);
    audioElement.volume = musicConnected ? 1 : Number($("#music-volume").value);
    try {
      await Promise.all([resume, audioElement.play()]);
      setStatus(`正在播放：${tracks[activeTrack].name}`, "ready");
    } catch {
      setStatus("無法播放這首音訊。請換成瀏覽器支援的格式後再試。", "error");
    }
  };
  const playSyncedAudio = async () => {
    if (activeTrack < 0 || !videoUrl) return;
    const channel = audio.connectMedia(audioElement, "music");
    musicConnected = Boolean(channel);
    audioElement.volume = musicConnected ? 1 : Number($("#music-volume").value);
    const duration = audioElement.duration;
    if (Number.isFinite(duration) && duration > 0) audioElement.currentTime = videoElement.currentTime % duration;
    try {
      await audioElement.play();
    } catch {
      setStatus("同步音軌無法播放，請重新按播放。", "error");
    }
  };
  const playVideo = async () => {
    if (!videoUrl) return;
    const resume = audio.resume();
    const channel = audio.connectMedia(videoElement, "stage");
    videoConnected = Boolean(channel);
    videoElement.volume = videoConnected ? 1 : Number($("#stage-volume").value);
    const shouldSync = syncEnabled() && activeTrack >= 0;
    videoElement.muted = shouldSync;
    const plays = [resume, videoElement.play()];
    if (shouldSync) {
      const musicChannel = audio.connectMedia(audioElement, "music");
      musicConnected = Boolean(musicChannel);
      audioElement.volume = musicConnected ? 1 : Number($("#music-volume").value);
      if (Number.isFinite(audioElement.duration) && audioElement.duration > 0) audioElement.currentTime = videoElement.currentTime % audioElement.duration;
      plays.push(audioElement.play());
    } else {
      audioElement.pause();
    }
    try {
      await Promise.all(plays);
      setStatus(shouldSync ? "影片與所選曲目同步播放。" : "舞台影片正在播放。", "ready");
    } catch {
      videoElement.pause();
      audioElement.pause();
      setStatus("無法播放這部影片。請確認瀏覽器支援此格式，或重新選擇檔案。", "error");
    }
  };
  const addAudioFiles = files => {
    const rejected = files.filter(file => file.size === 0 || (file.type && !file.type.startsWith("audio/")));
    const accepted = files.filter(file => file.size > 0 && (!file.type || file.type.startsWith("audio/")));
    for (const file of accepted) tracks.push({ name: file.name, url: makeUrl(file) });
    if (activeTrack < 0 && tracks.length) loadTrack(0);
    renderTracks();
    if (rejected.length) setStatus(`${accepted.length} 首已加入；${rejected.length} 個檔案不是可辨識的音訊檔。`, "error");
    else if (accepted.length) setStatus(`已加入 ${accepted.length} 首本地曲目。`, "ready");
    else if (!files.length) return;
    else setStatus("沒有可加入的音訊檔案。", "error");
  };
  $("#audio-play").addEventListener("click", () => {
    if (syncEnabled()) {
      if (!videoElement.paused && !audioElement.paused) videoElement.pause();
      else playVideo();
    } else if (audioElement.paused) playMusic();
    else audioElement.pause();
  });
  $("#audio-previous").addEventListener("click", () => {
    if (audioElement.currentTime > 3) {
      audioElement.currentTime = 0;
      if (syncEnabled()) videoElement.currentTime = 0;
      return;
    }
    const back = shuffle ? history.pop() : null;
    // loadTrack would push the current track onto history again; take it straight back off.
    if (back && tracks.includes(back)) { loadTrack(tracks.indexOf(back), false); history.pop(); }
    else loadTrack(activeTrack - 1, false);
    if (syncEnabled()) {
      if (videoElement.paused) playVideo();
      else playSyncedAudio();
    } else playMusic();
  });
  $("#audio-next").addEventListener("click", () => {
    // Pressing next always moves on, wrapping at the end even when repeat is off.
    const next = upcoming();
    loadTrack(next >= 0 ? next : activeTrack + 1, false);
    if (syncEnabled()) {
      if (videoElement.paused) playVideo();
      else playSyncedAudio();
    } else playMusic();
  });
  const updateModeButtons = () => {
    const loop = $("#audio-loop");
    const shuffleButton = $("#audio-shuffle");
    paintModes(loop, shuffleButton, repeatMode, shuffle, "單曲循環");
    // The now-playing bar mirrors both mode buttons.
    for (const [from, to] of [[loop, $("#now-loop")], [shuffleButton, $("#now-shuffle")]]) {
      to.innerHTML = from.innerHTML;
      to.classList.toggle("active", from.classList.contains("active"));
      to.setAttribute("aria-pressed", from.getAttribute("aria-pressed"));
      to.setAttribute("aria-label", from.getAttribute("aria-label"));
    }
    showNow();
  };
  $("#audio-loop").addEventListener("click", () => {
    repeatMode = { off: "all", all: "one", one: "off" }[repeatMode];
    updateModeButtons();
    setStatus(repeatLabels[repeatMode], "ready");
  });
  $("#audio-shuffle").addEventListener("click", () => {
    shuffle = !shuffle;
    played.clear();
    if (activeTrack >= 0) played.add(tracks[activeTrack]);
    history.length = 0;
    updateModeButtons();
    setStatus(shuffle ? "隨機播放已開啟" : "隨機播放已關閉", "ready");
  });
  $("#audio-seek").addEventListener("input", event => {
    if (Number.isFinite(audioElement.duration)) {
      audioElement.currentTime = Number(event.target.value) / 1000 * audioElement.duration;
      if (syncEnabled() && Number.isFinite(videoElement.duration)) videoElement.currentTime = Math.min(audioElement.currentTime, videoElement.duration);
    }
    updateAudioProgress();
  });
  audioElement.addEventListener("loadedmetadata", updateAudioProgress);
  audioElement.addEventListener("timeupdate", updateAudioProgress);
  audioElement.addEventListener("play", updateAudioButton);
  audioElement.addEventListener("pause", updateAudioButton);
  audioElement.addEventListener("ended", () => {
    if ($("#sync-audio").checked && !videoElement.paused) { audioElement.currentTime = 0; audioElement.play().catch(() => {}); return; }
    if (repeatMode === "one") { audioElement.currentTime = 0; audioElement.play().catch(() => {}); return; }
    const next = upcoming();
    if (next >= 0) { loadTrack(next); playMusic(); }
    else setStatus("播放清單已播放完畢。", "ready");
  });
  audioElement.addEventListener("error", () => {
    if (activeTrack >= 0) {
      if ($("#sync-audio").checked) {
        $("#sync-audio").checked = false;
        videoElement.muted = false;
      }
      setStatus("無法解碼這首音訊。請換成瀏覽器支援的音訊格式後再試。", "error");
    }
  });

  const setVideoTarget = () => {
    if (videoUrl && videoElement.videoWidth) stage.setVideo(videoElement, $("#video-target").value);
  };
  const updateCaption = () => {
    const caption = $("#media-caption");
    const time = videoElement.currentTime;
    const cue = videoUrl && cues.find(item => time >= item.from && time < item.to);
    caption.textContent = cue?.caption || "";
    caption.hidden = !cue;
  };
  // Video playlist: same row layout as the music list; each file keeps its own temporary URL until removed or cleared.
  const renderVideos = () => {
    const list = $("#video-list");
    list.replaceChildren();
    $("#video-count").textContent = videos.length;
    $("#media-video").classList.toggle("is-empty", !videos.length);
    if (!videos.length) {
      const empty = document.createElement("p");
      empty.className = "empty-list";
      empty.textContent = "影片投上大螢幕，可另加 .srt / .vtt 字幕";
      list.append(empty);
    }
    videos.forEach((video, index) => {
      const row = document.createElement("div");
      row.className = "track-item";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "track-row";
      button.classList.toggle("active", index === activeVideo);
      button.setAttribute("aria-pressed", String(index === activeVideo));
      const number = document.createElement("span");
      number.className = "track-number";
      number.textContent = String(index + 1).padStart(2, "0");
      const name = document.createElement("span");
      name.className = "track-title";
      name.textContent = video.name;
      button.append(number, name);
      button.addEventListener("click", () => loadVideo(index, true));
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "track-remove";
      remove.innerHTML = icon("close");
      remove.setAttribute("aria-label", `從影片清單移除 ${video.name}`);
      remove.addEventListener("click", () => removeVideo(index));
      row.append(makeHandle(list, row, video.name, index, videos.length, moveVideo), button, remove);
      list.append(row);
    });
    $("#video-previous").disabled = $("#video-next").disabled = videos.length < 2;
    updateSyncAvailability();
    updateClearButton();
  };
  const moveVideo = (from, to) => {
    const moved = moveItem(videos, activeVideo, from, to);
    if (moved === null) return;
    activeVideo = moved;
    renderVideos();
    showNow(); // the bar shows "video n of m"
  };
  const loadVideo = (index, play = false) => {
    activeVideo = (index + videos.length) % videos.length;
    videosSeen.add(videos[activeVideo]);
    videoElement.pause();
    stage.clearVideo();
    videoUrl = videos[activeVideo].url;
    videoElement.src = videoUrl;
    videoElement.load();
    $("#video-name").textContent = videos[activeVideo].name;
    $("#video-state").textContent = "正在讀取影片資訊…";
    $("#video-play").disabled = true;
    updateVideoProgress();
    renderVideos();
    setStatus("正在於本機準備舞台影片…");
    if (play) playVideo();
  };
  const unloadVideo = () => {
    videoElement.pause();
    stage.clearVideo();
    videoElement.removeAttribute("src");
    videoElement.load();
    videoUrl = null;
    activeVideo = -1;
    $("#video-name").textContent = "尚未選擇影片";
    $("#video-state").textContent = "支援狀況由目前瀏覽器與裝置決定";
    $("#video-play").disabled = true;
    $("#media-caption").hidden = true;
    if ($("#sync-audio").checked) {
      $("#sync-audio").checked = false;
      videoElement.muted = false;
    }
    updateVideoProgress();
  };
  const removeVideo = index => {
    const wasPlaying = !videoElement.paused;
    const [removed] = videos.splice(index, 1);
    releaseUrl(removed.url);
    if (index === activeVideo) {
      activeVideo = -1;
      if (videos.length) loadVideo(Math.min(index, videos.length - 1), wasPlaying);
      else unloadVideo();
    } else if (index < activeVideo) {
      activeVideo -= 1;
    }
    renderVideos();
    setStatus(`已從影片清單移除：${removed.name}`, "ready");
  };
  const addVideoFiles = files => {
    const accepted = files.filter(file => file.size > 0 && (!file.type || file.type.startsWith("video/")));
    for (const file of accepted) videos.push({ name: file.name, url: makeUrl(file) });
    if (activeVideo < 0 && videos.length) loadVideo(0);
    renderVideos();
    if (accepted.length < files.length) setStatus(`${accepted.length} 部已加入；${files.length - accepted.length} 個檔案不是可辨識的影片檔。`, "error");
    else if (accepted.length && activeVideo >= 0 && videos.length > 1) setStatus(`已加入 ${accepted.length} 部影片。`, "ready");
  };
  $("#video-previous").addEventListener("click", () => loadVideo(activeVideo - 1, true));
  $("#video-next").addEventListener("click", () => {
    const next = pickNext(videos, activeVideo, videoShuffle, videoRepeat, videosSeen);
    loadVideo(next >= 0 ? next : activeVideo + 1, true);
  });
  videoElement.addEventListener("loadedmetadata", () => {
    setVideoTarget();
    updateVideoProgress();
    $("#video-state").textContent = `${videoElement.videoWidth} × ${videoElement.videoHeight} · 已就緒`;
  });
  videoElement.addEventListener("loadeddata", setVideoTarget);
  // iPhone Safari loads nothing until play and can report 0 x 0 above; put the video up once it has a size or plays.
  for (const type of ["resize", "playing"]) videoElement.addEventListener(type, () => { if (!stage.hasVideo()) setVideoTarget(); });
  videoElement.addEventListener("canplay", () => {
    $("#video-play").disabled = false;
    setStatus("舞台影片已就緒，可以播放。", "ready");
  });
  videoElement.addEventListener("waiting", () => setStatus("影片正在緩衝…", "info"));
  videoElement.addEventListener("timeupdate", () => {
    updateVideoProgress();
    updateCaption();
    if ($("#sync-audio").checked && activeTrack >= 0 && !audioElement.paused && Number.isFinite(audioElement.duration) && audioElement.duration > 0) {
      const expected = videoElement.currentTime % audioElement.duration;
      if (Math.abs(audioElement.currentTime - expected) > .45) audioElement.currentTime = expected;
    }
  });
  videoElement.addEventListener("seeked", updateCaption);
  videoElement.addEventListener("play", () => {
    $("#video-play").innerHTML = `${icon("pause")}<span>暫停影片</span>`;
    $("#video-play").setAttribute("aria-label", "暫停舞台影片");
  });
  videoElement.addEventListener("pause", () => {
    $("#video-play").innerHTML = `${icon("play")}<span>播放影片</span>`;
    $("#video-play").setAttribute("aria-label", "播放舞台影片");
    if ($("#sync-audio").checked) audioElement.pause();
  });
  videoElement.addEventListener("ended", () => {
    // Single-video loop never reaches "ended"; otherwise play on through the list.
    const next = pickNext(videos, activeVideo, videoShuffle, videoRepeat, videosSeen);
    if (next >= 0) { loadVideo(next, true); return; }
    if ($("#sync-audio").checked) audioElement.pause();
    setStatus("影片清單已播放完畢。", "ready");
  });
  videoElement.addEventListener("error", () => {
    if (!videoUrl) return;
    stage.clearVideo();
    $("#media-caption").hidden = true;
    $("#video-play").disabled = true;
    $("#video-state").textContent = "無法播放此影片";
    setStatus("瀏覽器無法解碼這部影片。請換成此瀏覽器支援的格式後再試。", "error");
  });
  $("#video-target").addEventListener("change", setVideoTarget);
  $("#screen-layout").addEventListener("change", event => {
    stage.setScreenLayout(event.target.value);
    setVideoTarget();
  });
  stage.setScreenLayout($("#screen-layout").value);
  $("#led-look").addEventListener("change", event => stage.setLedLook(event.target.checked));
  $("#show-towers").addEventListener("change", event => {
    stage.setTowers(event.target.checked);
    setVideoTarget();
  });
  $("#video-play").addEventListener("click", async () => {
    if (!videoUrl) return;
    if (!videoElement.paused) { videoElement.pause(); return; }
    await playVideo();
  });
  const updateVideoModes = () => {
    videoElement.loop = videoRepeat === "one";
    return paintModes($("#video-loop"), $("#video-shuffle"), videoRepeat, videoShuffle, "單部循環");
  };
  $("#video-loop").addEventListener("click", () => {
    videoRepeat = { off: "all", all: "one", one: "off" }[videoRepeat];
    setStatus(updateVideoModes(), "ready");
  });
  $("#video-shuffle").addEventListener("click", () => {
    videoShuffle = !videoShuffle;
    videosSeen.clear();
    if (activeVideo >= 0) videosSeen.add(videos[activeVideo]);
    updateVideoModes();
    setStatus(videoShuffle ? "影片隨機播放已開啟" : "影片隨機播放已關閉", "ready");
  });
  updateVideoModes();
  $("#video-seek").addEventListener("input", event => {
    if (Number.isFinite(videoElement.duration)) videoElement.currentTime = Number(event.target.value) / 1000 * videoElement.duration;
    if ($("#sync-audio").checked && activeTrack >= 0 && Number.isFinite(audioElement.duration)) {
      audioElement.currentTime = videoElement.currentTime % audioElement.duration;
    }
    updateVideoProgress();
    updateCaption();
  });
  $("#sync-audio").addEventListener("change", async event => {
    if (event.target.checked && (activeTrack < 0 || !videoUrl)) {
      event.target.checked = false;
      setStatus("先選擇一部本地影片和一首曲目，再開啟同步播放。", "error");
      return;
    }
    videoElement.muted = event.target.checked;
    if (event.target.checked && !videoElement.paused) await playSyncedAudio();
    else audioElement.pause();
  });

  const loadCaptions = async file => {
    try {
      const parsed = parseVtt(await file.text());
      if (!parsed.length) throw new Error("empty");
      cues = parsed;
      $("#caption-name").textContent = file.name;
      updateCaption();
      updateClearButton();
      setStatus(`字幕已載入：${file.name}`, "ready");
    } catch {
      cues = [];
      $("#caption-name").textContent = "選填";
      updateCaption();
      updateClearButton();
      setStatus("字幕檔無法讀取。請選擇包含有效時間軸的 SRT 或 WebVTT 字幕檔。", "error");
    }
  };
  $("#caption-file").addEventListener("change", event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (file) loadCaptions(file);
  });

  // Drop files anywhere on the page: audio joins the playlist, a video goes to the LED screens, .vtt becomes captions.
  const isCaption = file => /\.(vtt|srt)$/i.test(file.name) || file.type === "text/vtt";
  const isVideo = file => file.type.startsWith("video/") || /\.(mp4|m4v|webm|mov|ogv)$/i.test(file.name);
  const isAudio = file => file.type.startsWith("audio/") || /\.(mp3|m4a|aac|wav|flac|ogg|oga|opus)$/i.test(file.name);
  // One way in for every file (the add button and drops): sort by type, then show the tab the new files landed in.
  const addFiles = files => {
    const audioFiles = files.filter(file => isAudio(file) && !isVideo(file));
    const videoFiles = files.filter(isVideo);
    const captionFile = files.find(isCaption);
    if (audioFiles.length) addAudioFiles(audioFiles);
    if (videoFiles.length) addVideoFiles(videoFiles);
    if (captionFile) loadCaptions(captionFile);
    if (!audioFiles.length && !videoFiles.length && !captionFile) { setStatus("這些檔案不是音訊、影片或 .srt / .vtt 字幕。", "error"); return; }
    selectTab(audioFiles.length ? "audio" : "video");
    showNow();
  };
  $("#media-add").addEventListener("click", () => $("#media-files").click());
  $("#media-files").addEventListener("change", event => {
    const files = [...event.target.files];
    event.target.value = "";
    if (files.length) addFiles(files);
  });
  let dragDepth = 0;
  const hasFiles = event => [...(event.dataTransfer?.types || [])].includes("Files");
  window.addEventListener("dragenter", event => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth += 1;
    document.body.classList.add("dropping");
  });
  window.addEventListener("dragover", event => { if (hasFiles(event)) event.preventDefault(); });
  window.addEventListener("dragleave", () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) document.body.classList.remove("dropping");
  });
  window.addEventListener("drop", event => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth = 0;
    document.body.classList.remove("dropping");
    addFiles([...event.dataTransfer.files]);
  });

  const bindVolume = (input, output, kind, fallbackElement = null) => {
    const update = () => {
      const value = Number(input.value);
      output.value = `${Math.round(value * 100)}%`;
      audio.setVolume(kind, value);
      if (fallbackElement && !(kind === "music" ? musicConnected : videoConnected)) fallbackElement.volume = clamp(value);
    };
    input.addEventListener("input", update);
    update();
  };
  bindVolume($("#music-volume"), $("#music-volume-value"), "music", audioElement);
  bindVolume($("#ambience-volume"), $("#ambience-volume-value"), "ambience");
  bindVolume($("#reverb-volume"), $("#reverb-volume-value"), "reverb");
  bindVolume($("#stage-volume"), $("#stage-volume-value"), "stage", videoElement);
  bindVolume($("#master-volume"), $("#master-volume-value"), "master");
  $("#volume-balance").addEventListener("change", event => { audio.normalize = event.target.checked; });
  $("#pure-sound").addEventListener("change", event => audio.setPure(event.target.checked));
  const lightReactive = $("#light-reactive");
  const lightResponse = $("#light-response");
  const applyLightResponse = () => {
    const value = lightReactive.checked ? Number(lightResponse.value) : 0;
    lightResponse.disabled = !lightReactive.checked;
    stage.setReactiveScale(value);
    crowd.setReactiveScale(value);
  };
  lightReactive.checked = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  lightReactive.addEventListener("change", applyLightResponse);
  const beamLevel = $("#beam-level");
  beamLevel.addEventListener("input", () => {
    stage.setBeamLevel(Number(beamLevel.value));
    $("#beam-level-value").textContent = Number(beamLevel.value) ? `${Math.round(beamLevel.value * 100)}%` : "關閉";
  });
  const glowLevel = $("#glow-level");
  glowLevel.addEventListener("input", () => {
    stage.setGlowLevel(Number(glowLevel.value));
    $("#glow-level-value").textContent = Number(glowLevel.value) ? `${Math.round(glowLevel.value * 100)}%` : "關閉";
  });
  const lightMode = $("#light-color-mode");
  const lightColor = $("#light-color");
  const applyLightColor = () => {
    lightColor.hidden = lightMode.value !== "fixed";
    stage.setLightColor(lightMode.value === "fixed" ? lightColor.value : null);
  };
  lightMode.addEventListener("change", applyLightColor);
  lightColor.addEventListener("input", applyLightColor);
  lightResponse.addEventListener("input", applyLightResponse);
  applyLightResponse();

  $("#media-clear").addEventListener("click", () => {
    audioElement.pause();
    videoElement.pause();
    for (const track of tracks) releaseUrl(track.url);
    tracks.length = 0;
    activeTrack = -1;
    audioElement.removeAttribute("src");
    audioElement.load();
    unloadVideo();
    for (const video of videos) releaseUrl(video.url);
    videos.length = 0;
    renderVideos();
    cues = [];
    $("#audio-name").textContent = "尚未選擇曲目";
    $("#audio-state").textContent = "選擇音訊檔案，建立播放清單";
    $("#video-name").textContent = "尚未選擇影片";
    $("#video-state").textContent = "支援狀況由目前瀏覽器與裝置決定";
    $("#sync-audio").checked = false;
    updateSyncAvailability();
    videoElement.muted = false;
    repeatMode = "off";
    shuffle = false;
    played.clear();
    history.length = 0;
    updateModeButtons();
    videoRepeat = "off";
    videoShuffle = false;
    videosSeen.clear();
    updateVideoModes();
    $("#video-play").disabled = true;
    $("#caption-name").textContent = "選填";
    $("#media-caption").hidden = true;
    $("#media-caption").textContent = "";
    updateAudioProgress();
    updateVideoProgress();
    updateAudioButton();
    renderTracks();
    setStatus("已清除所有選取的媒體。檔案沒有上傳。", "ready");
    showNow();
  });

  // Now-playing bar (bottom centre) and shared transport used by the bar, keys and the OS media controls.
  const nowChip = $("#now-playing");
  const nowTitle = $("#now-title");
  const nowPlay = $("#now-play");
  const playing = () => !audioElement.paused || !videoElement.paused;
  const togglePlay = () => {
    if (playing()) {
      audioElement.pause();
      videoElement.pause();
    } else if (activeTrack >= 0 && !syncEnabled()) playMusic();
    else if (videoUrl) playVideo();
  };
  const nextTrack = direction => {
    // Media keys move through whichever list is playing: videos when a video plays on its own.
    if (videos.length && (activeTrack < 0 || (!videoElement.paused && !syncEnabled()))) {
      $(direction > 0 ? "#video-next" : "#video-previous").click();
      return;
    }
    if (activeTrack < 0) return;
    $(direction > 0 ? "#audio-next" : "#audio-previous").click();
  };
  // The bar follows the video when one plays on its own (or nothing else is loaded), otherwise the music.
  const showingVideo = () => !videoElement.paused || (activeTrack < 0 && Boolean(videoUrl));
  const stripExtension = name => name.replace(/\.[^.\s]{1,5}$/, "");
  const updateNowProgress = () => {
    const source = showingVideo() ? videoElement : audioElement;
    const duration = source.duration;
    const valid = Number.isFinite(duration) && duration > 0;
    const seek = $("#now-seek");
    $("#now-current").textContent = formatTime(source.currentTime);
    $("#now-duration").textContent = valid ? formatTime(duration) : "0:00";
    seek.value = valid ? String(Math.round(source.currentTime / duration * 1000)) : "0";
    seek.disabled = !valid;
    paintRange(seek);
  };
  let miniKind = null;
  const playerSeen = { audio: false, video: false };
  const updateMini = () => { $("#media-mini").hidden = !miniKind || playerSeen[miniKind]; };
  const showNow = () => {
    const video = showingVideo();
    const title = video ? $("#video-name").textContent : activeTrack >= 0 ? tracks[activeTrack].name : "";
    nowChip.hidden = !title;
    document.body.classList.toggle("has-now", Boolean(title));
    // File names often carry download junk at the ends ("_clip.mp4"): show the name without it.
    nowTitle.textContent = stripExtension(title).replace(/^[\s_.-]+|[\s_.-]+$/g, "") || title;
    // Shuffle picks the next track at random, so only a straight playlist can name it.
    const next = !video && !shuffle && activeTrack >= 0 ? upcoming() : -1;
    $("#now-sub").textContent = video
      ? `影片 · 第 ${activeVideo + 1} 部，共 ${videos.length} 部`
      : activeTrack >= 0 ? `第 ${activeTrack + 1} 首，共 ${tracks.length} 首${next >= 0 && next !== activeTrack ? ` · 下一首：${stripExtension(tracks[next].name)}` : ""}` : "";
    $("#now-shuffle").hidden = video;
    $("#now-loop").hidden = video;
    $("#now-badge").hidden = !(playing() && $("#light-reactive").checked);
    $("#now-badge").textContent = video ? "燈光跟著影片" : "燈光跟著音樂";
    nowPlay.innerHTML = icon(playing() ? "pause" : "play");
    document.body.classList.toggle("media-playing", playing());
    const musicOnly = !audioElement.paused && videoElement.paused && activeTrack >= 0;
    stage.showNowPlaying($("#screen-now-playing").checked && musicOnly ? tracks[activeTrack].name : null);
    nowPlay.setAttribute("aria-label", playing() ? "暫停（P）" : "播放（P）");
    $("#mini-title").textContent = nowTitle.textContent;
    $("#mini-sub").textContent = $("#now-sub").textContent;
    $("#mini-play").innerHTML = icon(playing() ? "pause" : "play");
    $("#mini-play").setAttribute("aria-label", playing() ? "暫停" : "播放");
    miniKind = title ? (video ? "video" : "audio") : null;
    updateMini();
    updateNowProgress();
    if ("mediaSession" in navigator) {
      navigator.mediaSession.playbackState = playing() ? "playing" : title ? "paused" : "none";
      navigator.mediaSession.metadata = title && window.MediaMetadata ? new MediaMetadata({ title, artist: "大巨蛋場館播放" }) : null;
    }
  };
  nowPlay.addEventListener("click", togglePlay);
  // Playlist mini bar: shown only while the full player for what is playing is out of view (scrolled away or on the other tab).
  const playerWatch = new IntersectionObserver(entries => {
    for (const entry of entries) playerSeen[entry.target.closest("[data-media-content]").dataset.mediaContent] = entry.intersectionRatio > .5;
    updateMini();
  }, { root: panel, threshold: [0, .5, 1] });
  for (const player of panel.querySelectorAll(".media-player")) playerWatch.observe(player);
  $("#mini-play").addEventListener("click", togglePlay);
  $("#mini-next").addEventListener("click", () => nextTrack(1));
  $("#now-prev").addEventListener("click", () => nextTrack(-1));
  $("#now-next").addEventListener("click", () => nextTrack(1));
  $("#now-shuffle").addEventListener("click", () => $("#audio-shuffle").click());
  $("#now-loop").addEventListener("click", () => $("#audio-loop").click());
  // Seeking and volume go through the panel's own controls, which already handle synced video and the mixer.
  $("#now-seek").addEventListener("input", event => {
    const target = $(showingVideo() ? "#video-seek" : "#audio-seek");
    target.value = event.target.value;
    target.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const masterVolume = $("#master-volume");
  const nowVolume = $("#now-volume");
  nowVolume.value = masterVolume.value;
  nowVolume.addEventListener("input", () => {
    masterVolume.value = nowVolume.value;
    masterVolume.dispatchEvent(new Event("input", { bubbles: true }));
  });
  masterVolume.addEventListener("input", () => { nowVolume.value = masterVolume.value; paintRange(nowVolume); });
  $("#light-reactive").addEventListener("change", showNow);
  for (const element of [audioElement, videoElement]) {
    for (const type of ["timeupdate", "durationchange"]) element.addEventListener(type, updateNowProgress);
  }
  $("#screen-now-playing").addEventListener("change", showNow);

  // Venue theme (settings tab): the Mayday set by default, a neutral venue look, or the user's own words.
  // Light sticks: mode for the whole house; the colour picker shows for the modes that use it.
  const stickMode = $("#stick-mode");
  const stickColor = $("#stick-color");
  const syncSticks = () => {
    crowd.lightSticks.setMode(stickMode.value);
    crowd.lightSticks.setColor(stickColor.value);
    $("#stick-color-row").hidden = !["solid", "sections", "sparkle", "wave"].includes(stickMode.value);
  };
  $("#show-crowd").addEventListener("change", event => crowd.setPeopleVisible(event.target.checked));
  stickMode.addEventListener("change", syncSticks);
  stickColor.addEventListener("input", syncSticks);
  syncSticks();
  const themeSelect = $("#venue-theme");
  const customFields = $("#theme-custom");
  const updateTheme = () => {
    const name = themeSelect.value;
    customFields.hidden = name !== "custom";
    applyTheme(name === "custom" ? customTheme($("#theme-title").value, $("#theme-subtitle").value, $("#theme-color").value) : THEMES[name]);
  };
  themeSelect.addEventListener("change", updateTheme);
  let themeTimer = 0;
  for (const input of [$("#theme-title"), $("#theme-subtitle"), $("#theme-color")]) {
    input.addEventListener("input", () => {
      window.clearTimeout(themeTimer);
      themeTimer = window.setTimeout(updateTheme, 250);
    });
  }
  $("#now-open").addEventListener("click", () => setPanelOpen(true));
  for (const element of [audioElement, videoElement]) {
    for (const type of ["play", "pause", "emptied", "loadedmetadata"]) element.addEventListener(type, showNow);
  }
  if ("mediaSession" in navigator) {
    const handlers = { play: () => { if (!playing()) togglePlay(); }, pause: () => { if (playing()) togglePlay(); }, previoustrack: () => nextTrack(-1), nexttrack: () => nextTrack(1) };
    for (const [action, handler] of Object.entries(handlers)) {
      try { navigator.mediaSession.setActionHandler(action, handler); } catch { /* action not supported */ }
    }
  }
  // Space play/pause, [ and ] previous/next.
  document.addEventListener("keydown", event => {
    if (layer.classList.contains("open") || document.body.classList.contains("help-open") || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target instanceof HTMLElement && event.target.matches("input, textarea, select")) return;
    if (event.code === "Space") togglePlay();
    else if (event.code === "BracketLeft") nextTrack(-1);
    else if (event.code === "BracketRight") nextTrack(1);
    else return;
    event.preventDefault();
  });

  window.addEventListener("pagehide", event => {
    audioElement.pause();
    videoElement.pause();
    if (event.persisted) return;
    stage.clearVideo();
    for (const url of urls) URL.revokeObjectURL(url);
    urls.clear();
  });

  // Phones (portrait) keep the bar to one row; the chevron opens the full transport and seek line.
  $("#now-expand").addEventListener("click", () => {
    const open = document.body.classList.toggle("now-expanded");
    $("#now-expand").setAttribute("aria-expanded", String(open));
    $("#now-expand").setAttribute("aria-label", open ? "收起播放器" : "展開播放器");
  });

  selectTab("audio");
  updateModeButtons();
  renderTracks();
  renderVideos();
  updateAudioButton();
  updateVideoProgress();
}
