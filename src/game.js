const MODE_NAMES = {
  machine: "BEAT MACHINE",
  bag: "HEAVY BAG",
  rival: "NEON RIVAL",
  reflex: "REFLEX RUSH",
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export class BoxingGame {
  constructor(scene, audio) {
    this.scene = scene;
    this.audio = audio;
    this.onUpdate = null;
    this.onEvent = null;
    this.onEnd = null;
    this.config = {};
    this.track = null;
    this.sequence = [];
    this.lastHitAt = -1;
    this.virtualClock = null;
    this.automated = navigator.webdriver === true;
    this.resetState();
    scene.onPadHit = (index, power, hand) => this.hit(index, power, hand);
    scene.onFrame = (delta) => this.update(delta);
  }

  resetState() {
    this.state = {
      phase: "idle",
      mode: "machine",
      score: 0,
      combo: 0,
      bestCombo: 0,
      hits: 0,
      misses: 0,
      perfect: 0,
      good: 0,
      powerTotal: 0,
      playerHealth: 100,
      rivalHealth: 100,
      cueIndex: 0,
      activeTarget: -1,
      currentTime: 0,
      duration: 0,
      countdown: 3,
      accuracy: 100,
      lastGrade: "",
      lastPower: 0,
    };
  }

  async start(track, config = {}) {
    this.audio.stop();
    await this.audio.ensureContext();
    this.resetState();
    this.track = track;
    this.config = config;
    this.state.mode = config.mode || "machine";
    this.state.duration = Math.min(track.duration, config.duration || track.duration);
    this.state.phase = "countdown";
    this.state.countdown = 3;
    this.sequence = this.#makeSequence(track.beats, this.state.mode, this.state.duration);
    this.virtualClock = null;
    this.startingAudio = false;
    this.scene.setMode(this.state.mode);
    this.scene.clearCue();
    this.onUpdate?.(this.snapshot());
  }

  #makeSequence(beats, mode, duration) {
    const patterns = {
      machine: [0, 4, 1, 5, 2, 3, 5, 1, 4, 2, 0, 3],
      bag: [0, 1, 2, 3, 0, 3, 1, 2],
      rival: [2, 0, 3, 1, 0, 2, 1, 3],
      reflex: [0, 3, 5, 2, 4, 1, 3, 0, 2, 5],
    };
    const pattern = patterns[mode];
    return beats
      .filter((time) => time < duration)
      .map((time, index) => ({
        time,
        target: pattern[(index + Math.floor(index / pattern.length) * 3) % pattern.length],
        hit: false,
      }));
  }

  update(delta) {
    if (this.state.phase === "countdown") {
      this.state.countdown = Math.max(0, this.state.countdown - delta);
      if (this.state.countdown <= 0 && !this.startingAudio) {
        this.startingAudio = true;
        this.state.phase = "starting";
        this.audio.start(this.track)
          .then(() => {
            if (this.automated) this.virtualClock = 0;
            this.state.phase = "playing";
            this.startingAudio = false;
          })
          .catch((error) => {
            this.state.phase = "idle";
            this.onEvent?.({ type: "error", message: error.message || "Audio konnte nicht gestartet werden." });
          });
      }
      this.onUpdate?.(this.snapshot());
      return;
    }

    if (this.state.phase !== "playing") return;
    const time = this.#getTime();
    this.state.currentTime = time;
    this.audio.tickDemo(time);

    let cue = this.sequence[this.state.cueIndex];
    const hitWindow = this.state.mode === "reflex" ? .28 : .34;
    while (cue && time > cue.time + hitWindow) {
      this.#miss(cue, true);
      cue = this.sequence[this.state.cueIndex];
    }
    if (cue) {
      const until = cue.time - time;
      if (until <= .72 && until >= -hitWindow) {
        this.state.activeTarget = cue.target;
        this.scene.setCue(cue.target, clamp(until / .72, 0, 1));
      } else if (until < -hitWindow) {
        this.#miss(cue);
      } else {
        this.state.activeTarget = -1;
        this.scene.clearCue();
      }
    } else {
      this.state.activeTarget = -1;
      this.scene.clearCue();
    }

    if (time >= this.state.duration || this.state.playerHealth <= 0 || this.state.rivalHealth <= 0 || this.state.cueIndex >= this.sequence.length) {
      this.finish();
      return;
    }
    this.onUpdate?.(this.snapshot());
  }

  hit(index, power = 1, hand = 0) {
    if (this.state.phase !== "playing") return false;
    const now = this.#getTime();
    if (now - this.lastHitAt < .075) return false;
    this.lastHitAt = now;
    const cue = this.sequence[this.state.cueIndex];
    if (!cue) return false;
    const timing = Math.abs(now - cue.time);
    if (index !== cue.target || timing > .42) {
      this.state.combo = 0;
      if (this.state.mode === "rival") this.state.playerHealth = Math.max(0, this.state.playerHealth - 2);
      this.onEvent?.({ type: "feedback", grade: "WRONG TARGET", className: "late" });
      return false;
    }

    let grade = "HIT";
    let base = 45;
    if (timing <= .105) {
      grade = "PERFECT";
      base = 100;
      this.state.perfect += 1;
    } else if (timing <= .225) {
      grade = "GOOD";
      base = 72;
      this.state.good += 1;
    }
    const modePower = this.state.mode === "bag" ? 1.22 : 1;
    const normalizedPower = clamp(power * modePower, .45, 1.5);
    this.state.combo += 1;
    this.state.bestCombo = Math.max(this.state.bestCombo, this.state.combo);
    const multiplier = 1 + Math.min(4, Math.floor(this.state.combo / 8)) * .25;
    this.state.score += Math.round(base * normalizedPower * multiplier * 10);
    this.state.hits += 1;
    this.state.powerTotal += normalizedPower * 100;
    this.state.lastPower = Math.round(normalizedPower * 100);
    this.state.lastGrade = grade;
    if (this.state.mode === "rival") {
      const damage = grade === "PERFECT" ? 7 : grade === "GOOD" ? 4 : 2;
      this.state.rivalHealth = Math.max(0, this.state.rivalHealth - damage);
    }
    this.scene.registerHit(index, hand);
    this.audio.playHit(normalizedPower, grade === "PERFECT");
    this.onEvent?.({ type: "feedback", grade, className: grade === "PERFECT" ? "" : "good", power: this.state.lastPower });
    cue.hit = true;
    this.state.cueIndex += 1;
    this.#updateAccuracy();
    this.scene.clearCue();
    this.onUpdate?.(this.snapshot());
    return true;
  }

  hitActive(power = 1, hand = 0) {
    const cue = this.sequence[this.state.cueIndex];
    if (!cue) return false;
    return this.hit(cue.target, power, hand);
  }

  #miss(cue, catchUp = false) {
    this.state.misses += 1;
    this.state.combo = 0;
    this.state.lastGrade = "MISS";
    if (this.state.mode === "rival") this.state.playerHealth = Math.max(0, this.state.playerHealth - 7);
    this.scene.registerMiss(cue.target);
    if (!catchUp) this.onEvent?.({ type: "feedback", grade: "MISS", className: "late" });
    this.state.cueIndex += 1;
    this.#updateAccuracy();
  }

  #updateAccuracy() {
    const total = this.state.hits + this.state.misses;
    const quality = this.state.perfect + this.state.good * .72 + Math.max(0, this.state.hits - this.state.perfect - this.state.good) * .45;
    this.state.accuracy = total ? Math.round((quality / total) * 100) : 100;
  }

  pause() {
    if (this.state.phase !== "playing") return;
    this.state.phase = "paused";
    this.audio.pause();
    this.onUpdate?.(this.snapshot());
  }

  async resume() {
    if (this.state.phase !== "paused") return;
    await this.audio.resume();
    this.state.phase = "playing";
    this.onUpdate?.(this.snapshot());
  }

  togglePause() {
    if (this.state.phase === "playing") this.pause();
    else if (this.state.phase === "paused") this.resume();
  }

  abort() {
    this.audio.stop();
    this.state.phase = "idle";
    this.scene.clearCue();
  }

  finish() {
    if (!["playing", "paused"].includes(this.state.phase)) return;
    this.audio.stop();
    this.state.phase = "finished";
    this.scene.clearCue();
    const result = this.snapshot();
    result.grade = result.accuracy >= 92 ? "S" : result.accuracy >= 80 ? "A" : result.accuracy >= 65 ? "B" : "C";
    result.averagePower = result.hits ? Math.round(result.powerTotal / result.hits) : 0;
    this.onEnd?.(result);
  }

  advanceTime(milliseconds) {
    const seconds = Math.max(0, milliseconds) / 1000;
    if (this.state.phase === "countdown") {
      const steps = Math.ceil(seconds * 60);
      for (let index = 0; index < steps; index += 1) this.update(1 / 60);
    } else if (this.state.phase === "playing") {
      if (this.virtualClock === null) this.virtualClock = this.state.currentTime;
      this.virtualClock += seconds;
      this.update(0);
    }
    this.scene.step(seconds);
    this.scene.render();
  }

  #getTime() {
    return this.virtualClock === null ? this.audio.currentTime() : this.virtualClock;
  }

  snapshot() {
    return { ...this.state, modeName: MODE_NAMES[this.state.mode], trackName: this.track?.name || "" };
  }

  renderText() {
    const cue = this.sequence[this.state.cueIndex];
    return JSON.stringify({
      coordinateSystem: "3D arena: origin at floor center; +x right, +y up, camera on +z looking toward -z",
      screen: this.state.phase,
      mode: this.state.mode,
      track: this.track?.name || null,
      time: Number(this.state.currentTime.toFixed(2)),
      duration: Number(this.state.duration.toFixed(2)),
      activeTarget: this.state.activeTarget,
      nextBeatIn: cue ? Number((cue.time - this.state.currentTime).toFixed(2)) : null,
      targets: this.scene.pads.map((pad) => ({ index: pad.userData.index, active: pad.userData.index === this.state.activeTarget })),
      score: this.state.score,
      combo: this.state.combo,
      accuracy: this.state.accuracy,
      hits: this.state.hits,
      misses: this.state.misses,
      playerHealth: this.state.playerHealth,
      rivalHealth: this.state.rivalHealth,
      paused: this.state.phase === "paused",
    });
  }
}
