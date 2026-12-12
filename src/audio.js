import * as THREE from "three";

const clamp = value => Math.max(0, Math.min(1, Number(value) || 0));

// Concert PA: left/right main hangs beside the stage and a pair of delay towers mid-field, time-aligned to the
// mains (distance / speed of sound + 10 ms so the mains still read as the source - Haas effect).
const SPEED_OF_SOUND = 343;
const MAINS = [[-20, 16, -46], [20, 16, -46]];
const TOWERS = [[-18, 12, 2], [18, 12, 2]];
const TOWER_DELAY = Math.hypot(TOWERS[0][0] - MAINS[0][0], TOWERS[0][1] - MAINS[0][1], TOWERS[0][2] - MAINS[0][2]) / SPEED_OF_SOUND + .01;

export class ArenaAudio {
  constructor() {
    this.context = null;
    this.master = null;
    this.ambienceGain = null;
    this.reverb = null;
    this.reverbGain = null;
    this.enabled = false;
    this.volumes = { master: 1, ambience: .48, music: .82, stage: .82, reverb: .22 };
    this.mediaNodes = new WeakMap();
    this.channels = [];
    this.energy = 0;
    this.forward = new THREE.Vector3();
    this.reverbPlace = 1; // wetter high up in the bowl, drier on the floor near the PA
    this.normalize = true; // even out loud and quiet files (see levelTrack)
    this.pure = false; // original sound: the file straight to the output, no PA, reverb, balance or limiter
    this.timeData = new Float32Array(1024);
  }

  async toggle() {
    if (!await this.resume()) return false;
    this.enabled = !this.enabled;
    this.updateAmbience();
    return this.enabled;
  }

  async resume() {
    this.create();
    if (!this.context) return false;
    if (this.context.state !== "running") {
      try { await this.context.resume(); } catch { return false; }
    }
    return this.context.state === "running";
  }

  create() {
    if (this.context) return;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    this.context = new AudioContext();
    const context = this.context;
    this.master = context.createGain();
    this.master.gain.value = this.volumes.master;
    // Safety limiter so a boosted quiet track (or two sources at once) never clips.
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = .003;
    limiter.release.value = .25;
    limiter.connect(context.destination);
    this.limiter = limiter;
    this.master.connect(this.pure ? context.destination : limiter);

    this.ambienceGain = context.createGain();
    this.ambienceGain.gain.value = 0;
    this.ambienceGain.connect(this.master);

    // Large dome: ~2.6 s tail, independent noise per ear for width, 45 ms pre-delay before the first reflections.
    const impulse = context.createBuffer(2, Math.floor(context.sampleRate * 2.6), context.sampleRate);
    for (let channelIndex = 0; channelIndex < impulse.numberOfChannels; channelIndex += 1) {
      const channel = impulse.getChannelData(channelIndex);
      for (let i = 0; i < channel.length; i += 1) {
        const fade = (1 - i / channel.length) ** 3.2;
        channel[i] = (Math.random() * 2 - 1) * fade;
      }
    }
    this.reverb = context.createConvolver();
    this.reverb.buffer = impulse;
    this.reverbInput = context.createDelay(.2);
    this.reverbInput.delayTime.value = .045;
    this.reverbInput.connect(this.reverb);
    this.reverbGain = context.createGain();
    this.reverbGain.gain.value = this.volumes.reverb;
    this.reverb.connect(this.reverbGain).connect(this.master);

    const duration = 2;
    const buffer = context.createBuffer(1, context.sampleRate * duration, context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i += 1) {
      const white = Math.random() * 2 - 1;
      samples[i] = (samples[i - 1] || 0) * .965 + white * .08;
    }
    const noise = context.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const crowdFilter = context.createBiquadFilter();
    crowdFilter.type = "bandpass";
    crowdFilter.frequency.value = 520;
    crowdFilter.Q.value = .56;
    const crowdGain = context.createGain();
    crowdGain.gain.value = .22;
    noise.connect(crowdFilter).connect(crowdGain).connect(this.ambienceGain);
    noise.start();

    const sub = context.createOscillator();
    sub.type = "sine";
    sub.frequency.value = 54;
    const subGain = context.createGain();
    subGain.gain.value = .035;
    sub.connect(subGain).connect(this.ambienceGain);
    sub.start();

    const air = context.createOscillator();
    air.type = "triangle";
    air.frequency.value = .095;
    const tremolo = context.createGain();
    tremolo.gain.value = .08;
    air.connect(tremolo).connect(crowdGain.gain);
    air.start();
  }

  updateAmbience() {
    if (!this.ambienceGain || !this.context) return;
    this.ambienceGain.gain.setTargetAtTime(this.enabled ? this.volumes.ambience : 0, this.context.currentTime, .12);
  }

  connectMedia(element, kind = "music") {
    this.create();
    if (!this.context || !element) return null;
    const existing = this.mediaNodes.get(element);
    if (existing) return existing;
    try {
      const context = this.context;
      const source = context.createMediaElementSource(element);
      const level = context.createGain(); // automatic level (volume balance), before the user's volume
      const gain = context.createGain();
      gain.gain.value = this.volumes[kind] ?? this.volumes.music;
      // Force stereo so a mono file still feeds both sides of the PA.
      gain.channelCount = 2;
      gain.channelCountMode = "explicit";
      gain.channelInterpretation = "speakers";
      const split = context.createChannelSplitter(2);
      const bus = context.createGain();
      source.connect(level).connect(gain).connect(split);
      const speakers = [];
      const addSpeaker = ([x, y, z], side, delay, level) => {
        const panner = context.createPanner();
        panner.panningModel = "HRTF";
        // A concert PA (line arrays plus delay towers) is tuned to keep the whole house within a few dB: about
        // -6 dB from the front rows to the top of the upper tier, not the -17 dB of a bare point source.
        // Far seats sound worse through more reverb and fewer highs, not mainly through level.
        panner.distanceModel = "inverse";
        panner.refDistance = delay ? 6 : 12;
        panner.maxDistance = 220;
        panner.rolloffFactor = delay ? .3 : .15;
        if (panner.positionX) {
          panner.positionX.value = x;
          panner.positionY.value = y;
          panner.positionZ.value = z;
        } else {
          panner.setPosition(x, y, z);
        }
        // Air absorption: highs fall off with distance (updated per frame in updateListener).
        const air = context.createBiquadFilter();
        air.type = "lowpass";
        air.frequency.value = 18000;
        const trim = context.createGain();
        trim.gain.value = level;
        if (delay) {
          const line = context.createDelay(1);
          line.delayTime.value = delay;
          trim.connect(line);
          line.connect(panner);
        } else {
          trim.connect(panner);
        }
        panner.connect(air).connect(bus);
        split.connect(trim, side);
        speakers.push({ position: new THREE.Vector3(x, y, z), air });
      };
      MAINS.forEach((position, side) => addSpeaker(position, side, 0, 1));
      TOWERS.forEach((position, side) => addSpeaker(position, side, TOWER_DELAY, .55));
      bus.gain.value = this.pure ? 0 : 1;
      bus.connect(this.master);
      // Original-sound path: the file as is (stereo, unity gain), switched against the PA bus by setPure.
      const direct = context.createGain();
      direct.gain.value = this.pure ? 1 : 0;
      direct.channelCount = 2;
      direct.channelCountMode = "explicit";
      direct.channelInterpretation = "speakers";
      source.connect(direct).connect(this.master);
      // Reverb hears the PA as a whole (diffuse field), so it is fed before spatialisation.
      gain.connect(this.reverbInput);
      // Light-show levels are measured before distance so the show does not dim in the upper tier.
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = .55;
      const sink = context.createGain();
      sink.gain.value = 0;
      level.connect(analyser).connect(sink).connect(this.master);
      const channel = { element, kind, source, level, levelDb: 0, gain, bus, direct, speakers, analyser, data: new Uint8Array(analyser.frequencyBinCount) };
      element.addEventListener("loadedmetadata", () => { channel.levelDb = 0; level.gain.value = 1; });
      this.mediaNodes.set(element, channel);
      this.channels.push(channel);
      return channel;
    } catch {
      return null;
    }
  }

  setVolume(kind, value) {
    this.volumes[kind] = clamp(value);
    if (kind === "master" && this.master && this.context) {
      this.master.gain.setTargetAtTime(this.volumes.master, this.context.currentTime, .06);
    }
    if (kind === "ambience") this.updateAmbience();
    if (kind === "reverb") this.applyReverb();
    for (const channel of this.channels) {
      if (channel.kind === kind && this.context) channel.gain.gain.setTargetAtTime(this.volumes[kind], this.context.currentTime, .06);
    }
  }

  applyReverb() {
    if (this.reverbGain && this.context) this.reverbGain.gain.setTargetAtTime(this.pure ? 0 : this.volumes.reverb * this.reverbPlace, this.context.currentTime, .3);
  }

  setPure(on) {
    this.pure = on;
    if (!this.context) return;
    const time = this.context.currentTime;
    for (const channel of this.channels) {
      channel.bus.gain.setTargetAtTime(on ? 0 : 1, time, .05);
      channel.direct.gain.setTargetAtTime(on ? 1 : 0, time, .05);
    }
    this.applyReverb();
    this.master.disconnect();
    this.master.connect(on ? this.context.destination : this.limiter);
  }

  updateListener(camera) {
    if (!this.context) return;
    const time = this.context.currentTime;
    for (const channel of this.channels) {
      for (const { position, air } of channel.speakers) {
        // ~18 kHz up close, ~10 kHz at 100 m: a rough air-absorption curve (gentle; real air costs a few dB up there).
        air.frequency.setTargetAtTime(18000 / (1 + camera.position.distanceTo(position) / 120), time, .1);
      }
    }
    // 0.7 on the floor, up to 1.6 at the top of the upper tier (25 m and above).
    const place = .7 + .9 * Math.min(1, Math.max(0, camera.position.y / 25));
    if (Math.abs(place - this.reverbPlace) > .02) {
      this.reverbPlace = place;
      this.applyReverb();
    }
    const listener = this.context.listener;
    const set = (param, value) => { if (param) param.value = value; };
    set(listener.positionX, camera.position.x);
    set(listener.positionY, camera.position.y);
    set(listener.positionZ, camera.position.z);
    camera.getWorldDirection(this.forward);
    set(listener.forwardX, this.forward.x);
    set(listener.forwardY, this.forward.y);
    set(listener.forwardZ, this.forward.z);
    set(listener.upX, camera.up.x);
    set(listener.upY, camera.up.y);
    set(listener.upZ, camera.up.z);
    if (!listener.positionX) listener.setPosition(camera.position.x, camera.position.y, camera.position.z);
    if (!listener.forwardX) listener.setOrientation(this.forward.x, this.forward.y, this.forward.z, camera.up.x, camera.up.y, camera.up.z);
  }

  // Byte spectrum of the first audible channel, as filled by getLevels this frame (null when nothing plays).
  spectrum() {
    return this.channels.find(channel => !channel.element.paused && !channel.element.ended && !channel.element.muted)?.data || null;
  }

  // Volume balance: a slow automatic gain that pulls each file toward -18 dBFS RMS, within +/-12 dB.
  // shortcut: running AGC, not true LUFS (that needs the whole file decoded up front); quiet intros get a gentle lift.
  levelTrack(channel, delta) {
    const target = this.normalize ? this.measureDb(channel) : null;
    if (target === null) {
      if (!this.normalize && channel.levelDb !== 0) {
        channel.levelDb = 0;
        channel.level.gain.setTargetAtTime(1, this.context.currentTime, .3);
      }
      return;
    }
    // Faster for the first 8 s of a file so it settles quickly, then slow so the song's dynamics survive.
    const rate = channel.element.currentTime < 8 ? .35 : .06;
    channel.levelDb = Math.max(-12, Math.min(12, channel.levelDb + (-18 - target) * rate * delta));
    channel.level.gain.setTargetAtTime(10 ** (channel.levelDb / 20), this.context.currentTime, .1);
  }

  // Level after the automatic gain (the analyser sits there), in dBFS; null when silent.
  measureDb(channel) {
    channel.analyser.getFloatTimeDomainData(this.timeData);
    let sum = 0;
    for (const value of this.timeData) sum += value * value;
    const rms = Math.sqrt(sum / this.timeData.length);
    return rms > .003 ? 20 * Math.log10(rms) : null;
  }

  // Per-frame band levels (0..1) plus a kick-drum beat flag for the light show.
  getLevels(delta = 1 / 60) {
    const bins = { low: 0, mid: 0, high: 0, all: 0 };
    let flux = 0;
    let playing = false;
    for (const channel of this.channels) {
      if (channel.element.paused || channel.element.ended || channel.element.muted) continue;
      playing = true;
      channel.analyser.getByteFrequencyData(channel.data);
      const hz = this.context.sampleRate / 2 / channel.data.length;
      const band = (from, to) => {
        const a = Math.max(1, Math.floor(from / hz));
        const b = Math.max(a + 1, Math.floor(to / hz));
        let total = 0;
        for (let i = a; i < b; i += 1) total += channel.data[i];
        return total / (b - a) / 255;
      };
      bins.low = Math.max(bins.low, band(40, 180));
      bins.mid = Math.max(bins.mid, band(180, 2000));
      bins.high = Math.max(bins.high, band(2000, 9000));
      bins.all = Math.max(bins.all, band(90, 12000));
      // Spectral flux below 1.5 kHz (kick and snare body; hi-hats would otherwise win and light the off-beat):
      // how much the already dB-scaled spectrum rose since last frame, with the kick range counting triple.
      const top = Math.floor(1500 / hz);
      channel.previous ??= new Uint8Array(channel.data.length);
      let rise = 0;
      for (let i = 1; i < top; i += 1) {
        const up = channel.data[i] - channel.previous[i];
        if (up > 0) rise += up * (i * hz < 200 ? 3 : 1);
      }
      channel.previous.set(channel.data);
      flux = Math.max(flux, rise / top / 255);
      this.levelTrack(channel, delta);
    }
    this.energy += (bins.all - this.energy) * (bins.all > this.energy ? .32 : .08);
    this.sinceBeat = (this.sinceBeat ?? 1) + delta;
    // Onset when the flux beats its own recent average by 1.5 standard deviations (about the last second).
    const history = this.fluxHistory ??= [];
    const mean = history.reduce((sum, value) => sum + value, 0) / (history.length || 1);
    const spread = Math.sqrt(history.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (history.length || 1));
    // Min gap .34s keeps flashes under 3 per second (photosensitivity guideline).
    // shortcut: the gap can lock onto a strong off-beat (bass on the "and") above ~130 BPM; add tempo tracking if seen.
    const beat = playing && history.length > 20 && flux > mean + spread * 1.5 && flux > .012 && this.sinceBeat > .34;
    history.push(flux);
    if (history.length > 60) history.shift();
    if (beat) {
      this.sinceBeat = 0;
      (this.beatTimes ??= []).push(this.context.currentTime);
    }
    // Mood 0 (calm) .. 1 (intense) from beat density over 8 s and brightness (high band). Loudness is not used,
    // because volume balance already evens it out.
    // shortcut: heuristic mood, not genre/tempo analysis; tune the weights if ballads read as intense.
    const now = this.context?.currentTime ?? 0;
    this.beatTimes = (this.beatTimes || []).filter(at => now - at < 8);
    this.brightness = (this.brightness ?? 0) + (bins.high - (this.brightness ?? 0)) * Math.min(1, delta / 3);
    const target = playing ? Math.min(1, this.beatTimes.length / 8 / 2.2 * .6 + this.brightness * 2.5 * .4) : this.mood ?? 0;
    this.mood = (this.mood ?? 0) + (target - (this.mood ?? 0)) * Math.min(1, delta / 4);
    return {
      energy: Math.min(1, this.energy * 2.3),
      low: bins.low,
      mid: Math.min(1, bins.mid * 1.4),
      high: Math.min(1, bins.high * 2.2),
      beat,
      mood: this.mood,
      playing
    };
  }
}
