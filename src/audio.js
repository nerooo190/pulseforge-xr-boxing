const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function createDemoTrack() {
  const bpm = 128;
  const duration = 90;
  const interval = 60 / bpm;
  const beats = [];
  for (let time = 0.75; time < duration - 0.25; time += interval) beats.push(Number(time.toFixed(4)));
  return {
    id: "demo",
    name: "PulseForge Demo",
    artist: "NEON TRAINING MIX",
    bpm,
    duration,
    beats,
    isDemo: true,
  };
}

export class AudioLab {
  constructor() {
    this.context = null;
    this.audio = new Audio();
    this.audio.preload = "auto";
    this.audio.crossOrigin = "anonymous";
    this.activeTrack = null;
    this.demoStartedAt = 0;
    this.demoOffset = 0;
    this.demoPaused = true;
    this.muted = false;
    this.nextDemoBeat = 0;
  }

  async ensureContext() {
    if (!this.context) this.context = new (window.AudioContext || window.webkitAudioContext)();
    if (this.context.state === "suspended") await this.context.resume();
    return this.context;
  }

  async analyzeFile(file) {
    const context = await this.ensureContext();
    const raw = await file.arrayBuffer();
    const buffer = await context.decodeAudioData(raw.slice(0));
    const mono = this.#mixToMono(buffer);
    const windowSize = 1024;
    const energies = [];

    for (let start = 0; start < mono.length; start += windowSize) {
      let sum = 0;
      const end = Math.min(start + windowSize, mono.length);
      for (let i = start; i < end; i += 1) sum += mono[i] * mono[i];
      energies.push(Math.sqrt(sum / Math.max(1, end - start)));
    }

    const smoothed = energies.map((_, index) => {
      let sum = 0;
      let count = 0;
      for (let n = Math.max(0, index - 2); n <= Math.min(energies.length - 1, index + 2); n += 1) {
        sum += energies[n];
        count += 1;
      }
      return sum / count;
    });

    const mean = smoothed.reduce((sum, value) => sum + value, 0) / Math.max(1, smoothed.length);
    const variance = smoothed.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, smoothed.length);
    const threshold = mean + Math.sqrt(variance) * 0.45;
    const secondsPerFrame = windowSize / buffer.sampleRate;
    const peakFrames = [];
    const minFrameGap = Math.max(2, Math.round(0.22 / secondsPerFrame));

    for (let i = 2; i < smoothed.length - 2; i += 1) {
      if (smoothed[i] < threshold || smoothed[i] <= smoothed[i - 1] || smoothed[i] < smoothed[i + 1]) continue;
      const previous = peakFrames.at(-1);
      if (previous === undefined || i - previous >= minFrameGap) {
        peakFrames.push(i);
      } else if (smoothed[i] > smoothed[previous]) {
        peakFrames[peakFrames.length - 1] = i;
      }
    }

    const peakTimes = peakFrames.map((frame) => frame * secondsPerFrame);
    const bpm = this.#estimateBpm(peakTimes);
    const beats = this.#buildBeatGrid(peakTimes, smoothed, secondsPerFrame, bpm, buffer.duration);
    const url = URL.createObjectURL(file);

    return {
      id: `track-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: file.name.replace(/\.[^.]+$/, ""),
      artist: "LOCAL TRACK",
      bpm,
      duration: buffer.duration,
      beats,
      url,
      file,
      isDemo: false,
    };
  }

  #mixToMono(buffer) {
    if (buffer.numberOfChannels === 1) return buffer.getChannelData(0);
    const mono = new Float32Array(buffer.length);
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < data.length; i += 1) mono[i] += data[i] / buffer.numberOfChannels;
    }
    return mono;
  }

  #estimateBpm(peaks) {
    if (peaks.length < 4) return 120;
    const histogram = new Map();
    for (let i = 0; i < peaks.length - 1; i += 1) {
      for (let offset = 1; offset <= 4 && i + offset < peaks.length; offset += 1) {
        const interval = (peaks[i + offset] - peaks[i]) / offset;
        if (interval <= 0) continue;
        let bpm = 60 / interval;
        while (bpm < 72) bpm *= 2;
        while (bpm > 180) bpm /= 2;
        const bucket = Math.round(bpm);
        histogram.set(bucket, (histogram.get(bucket) || 0) + (5 - offset));
      }
    }
    const winner = [...histogram.entries()].sort((a, b) => b[1] - a[1])[0];
    return clamp(winner?.[0] || 120, 72, 180);
  }

  #buildBeatGrid(peaks, energies, secondsPerFrame, bpm, duration) {
    const interval = 60 / bpm;
    const candidates = peaks.slice(0, Math.min(40, peaks.length));
    let bestPhase = candidates[0] ?? 0.5;
    let bestScore = -Infinity;

    for (const candidate of candidates) {
      const phase = ((candidate % interval) + interval) % interval;
      let score = 0;
      for (let time = phase; time < Math.min(duration, 45); time += interval) {
        const frame = Math.round(time / secondsPerFrame);
        score += energies[clamp(frame, 0, energies.length - 1)] || 0;
      }
      if (score > bestScore) {
        bestScore = score;
        bestPhase = phase;
      }
    }

    const beats = [];
    let time = bestPhase;
    if (time < 0.18) time += interval;
    for (; time < duration - 0.12; time += interval) beats.push(Number(time.toFixed(4)));
    return beats.length ? beats : [0.5, 1, 1.5, 2];
  }

  async start(track) {
    await this.ensureContext();
    this.stop();
    this.activeTrack = track;
    this.nextDemoBeat = 0;
    if (track.url) {
      this.audio.src = track.url;
      this.audio.currentTime = 0;
      this.audio.muted = this.muted;
      await this.audio.play();
    } else {
      this.demoOffset = 0;
      this.demoStartedAt = performance.now();
      this.demoPaused = false;
    }
  }

  stop() {
    this.audio.pause();
    if (this.audio.src) {
      try { this.audio.currentTime = 0; } catch { /* metadata may not be ready */ }
    }
    this.demoPaused = true;
    this.demoOffset = 0;
    this.activeTrack = null;
  }

  pause() {
    if (!this.activeTrack) return;
    if (this.activeTrack.url) this.audio.pause();
    else if (!this.demoPaused) {
      this.demoOffset = this.currentTime();
      this.demoPaused = true;
    }
  }

  async resume() {
    if (!this.activeTrack) return;
    await this.ensureContext();
    if (this.activeTrack.url) await this.audio.play();
    else if (this.demoPaused) {
      this.demoStartedAt = performance.now();
      this.demoPaused = false;
    }
  }

  currentTime() {
    if (!this.activeTrack) return 0;
    if (this.activeTrack.url) return this.audio.currentTime || 0;
    if (this.demoPaused) return this.demoOffset;
    return this.demoOffset + (performance.now() - this.demoStartedAt) / 1000;
  }

  setMuted(muted) {
    this.muted = muted;
    this.audio.muted = muted;
  }

  tickDemo(time) {
    if (!this.activeTrack?.isDemo || this.demoPaused || this.muted) return;
    const beats = this.activeTrack.beats;
    while (this.nextDemoBeat < beats.length && beats[this.nextDemoBeat] <= time + 0.025) {
      if (beats[this.nextDemoBeat] >= time - 0.08) this.#synthBeat(this.nextDemoBeat);
      this.nextDemoBeat += 1;
    }
  }

  async playHit(strength = 1, perfect = false) {
    if (this.muted) return;
    const context = await this.ensureContext();
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = perfect ? "triangle" : "sine";
    oscillator.frequency.setValueAtTime(perfect ? 280 : 150, now);
    oscillator.frequency.exponentialRampToValueAtTime(55, now + 0.09);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.16 * clamp(strength, .4, 1.4), now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.13);
  }

  #synthBeat(index) {
    const context = this.context;
    if (!context) return;
    const now = context.currentTime;
    const isDownbeat = index % 4 === 0;
    const kick = context.createOscillator();
    const kickGain = context.createGain();
    kick.type = "sine";
    kick.frequency.setValueAtTime(isDownbeat ? 145 : 105, now);
    kick.frequency.exponentialRampToValueAtTime(42, now + .16);
    kickGain.gain.setValueAtTime(isDownbeat ? .3 : .19, now);
    kickGain.gain.exponentialRampToValueAtTime(.0001, now + .19);
    kick.connect(kickGain).connect(context.destination);
    kick.start(now);
    kick.stop(now + .2);

    const click = context.createOscillator();
    const clickGain = context.createGain();
    click.type = "square";
    click.frequency.value = isDownbeat ? 920 : 610;
    clickGain.gain.setValueAtTime(.035, now);
    clickGain.gain.exponentialRampToValueAtTime(.0001, now + .035);
    click.connect(clickGain).connect(context.destination);
    click.start(now);
    click.stop(now + .04);
  }
}

export function formatTime(seconds) {
  const total = Math.max(0, Math.round(seconds || 0));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
