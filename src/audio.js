import * as THREE from "three";

const clamp = value => Math.max(0, Math.min(1, Number(value) || 0));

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
    this.master.connect(context.destination);

    this.ambienceGain = context.createGain();
    this.ambienceGain.gain.value = 0;
    this.ambienceGain.connect(this.master);

    const impulse = context.createBuffer(2, Math.floor(context.sampleRate * 1.8), context.sampleRate);
    for (let channelIndex = 0; channelIndex < impulse.numberOfChannels; channelIndex += 1) {
      const channel = impulse.getChannelData(channelIndex);
      for (let i = 0; i < channel.length; i += 1) {
        const fade = (1 - i / channel.length) ** 2.8;
        channel[i] = (Math.random() * 2 - 1) * fade;
      }
    }
    this.reverb = context.createConvolver();
    this.reverb.buffer = impulse;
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
      const gain = context.createGain();
      gain.gain.value = this.volumes[kind] ?? this.volumes.music;
      const panner = context.createPanner();
      panner.panningModel = "HRTF";
      panner.distanceModel = "inverse";
      panner.refDistance = 10;
      panner.maxDistance = 180;
      panner.rolloffFactor = .72;
      if (panner.positionX) {
        panner.positionX.value = 0;
        panner.positionY.value = kind === "stage" ? 18 : 5;
        panner.positionZ.value = kind === "stage" ? -58 : -49;
      } else {
        panner.setPosition(0, kind === "stage" ? 18 : 5, kind === "stage" ? -58 : -49);
      }
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = .55;
      const channel = { element, kind, source, gain, panner, analyser, data: new Uint8Array(analyser.frequencyBinCount) };
      source.connect(gain).connect(panner);
      panner.connect(analyser).connect(this.master);
      panner.connect(this.reverb);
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
    if (kind === "reverb" && this.reverbGain && this.context) {
      this.reverbGain.gain.setTargetAtTime(this.volumes.reverb, this.context.currentTime, .08);
    }
    for (const channel of this.channels) {
      if (channel.kind === kind && this.context) channel.gain.gain.setTargetAtTime(this.volumes[kind], this.context.currentTime, .06);
    }
  }

  updateListener(camera) {
    if (!this.context) return;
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

  // Per-frame band levels (0..1) plus a kick-drum beat flag for the light show.
  getLevels(delta = 1 / 60) {
    const bins = { low: 0, mid: 0, high: 0, all: 0 };
    for (const channel of this.channels) {
      if (channel.element.paused || channel.element.ended || channel.element.muted) continue;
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
    }
    this.energy += (bins.all - this.energy) * (bins.all > this.energy ? .32 : .08);
    const lowAverage = this.lowAverage ?? bins.low;
    this.lowAverage = lowAverage + (bins.low - lowAverage) * Math.min(1, delta * 1.6);
    this.sinceBeat = (this.sinceBeat ?? 1) + delta;
    // shortcut: energy-jump kick detector, not real onset/tempo tracking; swap for spectral flux if beats misfire.
    // Min gap .34s keeps flashes under 3 per second (photosensitivity guideline).
    const beat = bins.low > .3 && bins.low > lowAverage * 1.18 + .03 && this.sinceBeat > .34;
    if (beat) this.sinceBeat = 0;
    return {
      energy: Math.min(1, this.energy * 2.3),
      low: bins.low,
      mid: Math.min(1, bins.mid * 1.4),
      high: Math.min(1, bins.high * 2.2),
      beat
    };
  }
}
