import { AudioLab, createDemoTrack, formatTime } from "./audio.js";
import { BoxingScene } from "./scene.js";
import { BoxingGame } from "./game.js";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const escapeHtml = (value) => String(value).replace(/[&<>'"]/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;",
})[character]);

const MODE_LABELS = {
  machine: "BEAT MACHINE",
  bag: "HEAVY BAG",
  rival: "NEON RIVAL",
  reflex: "REFLEX RUSH",
};

class PulseForgeApp {
  constructor() {
    this.audio = new AudioLab();
    this.scene = new BoxingScene($("#game-canvas"));
    this.game = new BoxingGame(this.scene, this.audio);
    this.tracks = [createDemoTrack()];
    this.selectedTrackId = "demo";
    this.selectedMode = "machine";
    this.currentScreen = "home";
    this.muted = false;
    this.players = ["PLAYER 1", "PLAYER 2"];
    this.roundSeconds = 30;
    this.partySession = null;
    this.playlistSession = null;
    this.lastStart = null;
    this.toastTimer = null;

    this.game.onUpdate = (state) => this.updateHud(state);
    this.game.onEvent = (event) => this.handleGameEvent(event);
    this.game.onEnd = (result) => this.showResults(result);
    this.bindUI();
    this.renderTracks();
    this.renderPlayers();
    this.checkXR();
    this.exposeTestHooks();
  }

  bindUI() {
    $$('[data-screen]').forEach((button) => button.addEventListener("click", () => this.showScreen(button.dataset.screen)));
    $$(".mode-card").forEach((card) => card.addEventListener("click", () => this.selectMode(card.dataset.mode)));
    $("#quick-start").addEventListener("click", () => this.startSelectedGame());
    $("#upload-hero").addEventListener("click", () => this.openUpload());
    $("#upload-playlist").addEventListener("click", () => this.openUpload());
    $("#audio-input").addEventListener("change", (event) => this.handleFiles(event.target.files));
    $("#clear-playlist").addEventListener("click", () => this.clearUploads());
    $("#start-playlist").addEventListener("click", () => this.startPlaylist());
    $("#track-list").addEventListener("click", (event) => this.handleTrackClick(event));
    $("#track-list").addEventListener("dragstart", (event) => {
      const row = event.target.closest("[data-track-id]");
      if (!row) return;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/pulseforge-track", row.dataset.trackId);
      row.classList.add("drag-source");
    });
    $("#track-list").addEventListener("dragend", () => {
      $$(".track-item").forEach((row) => row.classList.remove("drag-source", "drag-over"));
    });
    $("#track-list").addEventListener("dragover", (event) => {
      const row = event.target.closest("[data-track-id]");
      if (!row) return;
      event.preventDefault();
      $$(".track-item").forEach((item) => item.classList.toggle("drag-over", item === row));
    });
    $("#track-list").addEventListener("drop", (event) => {
      const target = event.target.closest("[data-track-id]");
      const sourceId = event.dataTransfer.getData("text/pulseforge-track");
      if (!target || !sourceId || sourceId === target.dataset.trackId) return;
      event.preventDefault();
      const sourceIndex = this.tracks.findIndex((track) => track.id === sourceId);
      const targetIndex = this.tracks.findIndex((track) => track.id === target.dataset.trackId);
      if (sourceIndex < 0 || targetIndex < 0) return;
      const [moved] = this.tracks.splice(sourceIndex, 1);
      this.tracks.splice(targetIndex, 0, moved);
      this.renderTracks();
    });

    const dropZone = $("#drop-zone");
    ["dragenter", "dragover"].forEach((type) => dropZone.addEventListener(type, (event) => {
      event.preventDefault();
      dropZone.classList.add("dragging");
    }));
    ["dragleave", "drop"].forEach((type) => dropZone.addEventListener(type, (event) => {
      event.preventDefault();
      dropZone.classList.remove("dragging");
    }));
    dropZone.addEventListener("drop", (event) => this.handleFiles(event.dataTransfer.files));

    $("#round-length").addEventListener("click", (event) => {
      const button = event.target.closest("button[data-seconds]");
      if (!button) return;
      this.roundSeconds = Number(button.dataset.seconds);
      $$("#round-length button").forEach((item) => item.classList.toggle("active", item === button));
    });
    $("#add-player").addEventListener("click", () => {
      if (this.players.length >= 4) return this.toast("Maximal vier Spieler");
      this.players.push(`PLAYER ${this.players.length + 1}`);
      this.renderPlayers();
    });
    $("#player-list").addEventListener("input", (event) => {
      const input = event.target.closest("input[data-player]");
      if (input) this.players[Number(input.dataset.player)] = input.value.slice(0, 18);
    });
    $("#player-list").addEventListener("click", (event) => {
      const button = event.target.closest("button[data-remove-player]");
      if (!button || this.players.length <= 2) return;
      this.players.splice(Number(button.dataset.removePlayer), 1);
      this.renderPlayers();
    });
    $("#start-party").addEventListener("click", () => this.startParty());

    $("#exit-game").addEventListener("click", () => this.exitGame());
    $("#pause-game").addEventListener("click", () => this.game.togglePause());
    $("#resume-game").addEventListener("click", () => this.game.resume());
    $("#enter-xr").addEventListener("click", () => this.enterXR());
    $("#sound-toggle").addEventListener("click", () => this.toggleSound());
    $("#result-home").addEventListener("click", () => this.finishSession());
    $("#play-again").addEventListener("click", () => this.resultPrimaryAction());

    window.addEventListener("keydown", (event) => this.handleKey(event));
  }

  showScreen(name) {
    if (this.currentScreen === "game" && name !== "game") this.game.abort();
    this.currentScreen = name;
    $$(".screen").forEach((screen) => screen.classList.toggle("active", screen.id === `${name}-screen`));
    $$(".nav-btn").forEach((button) => button.classList.toggle("active", button.dataset.screen === name));
    this.scene.setPresentation(name);
    if (name === "playlist") this.renderTracks();
    if (name === "party") this.renderPlayers();
  }

  selectMode(mode) {
    this.selectedMode = mode;
    $$(".mode-card").forEach((card) => card.classList.toggle("selected", card.dataset.mode === mode));
    const index = ["machine", "bag", "rival", "reflex"].indexOf(mode) + 1;
    $("#mode-count").textContent = `${String(index).padStart(2, "0")} / 04`;
    this.scene.setMode(mode);
  }

  selectedTrack() {
    return this.tracks.find((track) => track.id === this.selectedTrackId) || this.tracks[0];
  }

  async startSelectedGame(options = {}) {
    const track = options.track || this.selectedTrack();
    const mode = options.mode || this.selectedMode;
    this.lastStart = { track, mode, duration: options.duration };
    this.showScreen("game");
    $("#hud-mode").textContent = MODE_LABELS[mode];
    $("#hud-track").textContent = track.name;
    $("#fight-bars").classList.toggle("hidden", mode !== "rival");
    $("#pause-overlay").classList.add("hidden");
    try {
      await this.game.start(track, { mode, duration: options.duration });
    } catch (error) {
      this.toast(error.message || "Training konnte nicht gestartet werden.");
      this.showScreen("home");
    }
  }

  async handleFiles(fileList) {
    const files = [...fileList].filter((file) => file.type.startsWith("audio/") || /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(file.name));
    if (!files.length) return this.toast("Bitte eine Audiodatei auswählen");
    const analyzing = $("#analyzing");
    analyzing.classList.remove("hidden");
    let added = 0;
    try {
      for (const file of files) {
        $("#analyzing-title").textContent = `ANALYSE ${added + 1} / ${files.length}`;
        $("#analyzing-file").textContent = file.name;
        try {
          const track = await this.audio.analyzeFile(file);
          this.tracks.push(track);
          this.selectedTrackId = track.id;
          added += 1;
        } catch (error) {
          console.error(error);
          this.toast(`${file.name} konnte nicht gelesen werden`);
        }
      }
    } finally {
      analyzing.classList.add("hidden");
      $("#audio-input").value = "";
    }
    if (added) {
      this.renderTracks();
      this.showScreen("playlist");
      this.toast(`${added} Track${added === 1 ? "" : "s"} analysiert`);
    }
  }

  openUpload() { $("#audio-input").click(); }

  renderTracks() {
    const list = $("#track-list");
    list.innerHTML = this.tracks.map((track, index) => {
      const bars = [7, 15, 10, 20, 13, 18].map((height) => `<i style="--h:${height + (index % 3)}px"></i>`).join("");
      return `<li class="track-item ${track.id === this.selectedTrackId ? "selected" : ""}" data-track-id="${escapeHtml(track.id)}" draggable="true">
        <span>${String(index + 1).padStart(2, "0")}</span>
        <span class="track-wave">${bars}</span>
        <span class="track-name"><strong>${escapeHtml(track.name)}</strong><small>${escapeHtml(track.artist)}</small></span>
        <span class="track-bpm">${track.bpm} BPM</span>
        <span class="track-duration">${formatTime(track.duration)}</span>
        <button class="track-remove" data-remove-track="${escapeHtml(track.id)}" aria-label="Track entfernen" ${track.isDemo ? "disabled" : ""}>${track.isDemo ? "◆" : "×"}</button>
      </li>`;
    }).join("");
    const duration = this.tracks.reduce((sum, track) => sum + track.duration, 0);
    $("#track-total").textContent = `${this.tracks.length} Track${this.tracks.length === 1 ? "" : "s"}`;
    $("#playlist-duration").innerHTML = `<small>DAUER</small><strong>${formatTime(duration)}</strong>`;
  }

  handleTrackClick(event) {
    const remove = event.target.closest("[data-remove-track]");
    if (remove && !remove.disabled) {
      const id = remove.dataset.removeTrack;
      const track = this.tracks.find((item) => item.id === id);
      if (track?.url) URL.revokeObjectURL(track.url);
      this.tracks = this.tracks.filter((item) => item.id !== id);
      if (this.selectedTrackId === id) this.selectedTrackId = this.tracks[0].id;
      this.renderTracks();
      return;
    }
    const row = event.target.closest("[data-track-id]");
    if (!row) return;
    this.selectedTrackId = row.dataset.trackId;
    this.renderTracks();
  }

  clearUploads() {
    this.tracks.filter((track) => !track.isDemo && track.url).forEach((track) => URL.revokeObjectURL(track.url));
    this.tracks = this.tracks.filter((track) => track.isDemo);
    this.selectedTrackId = "demo";
    this.renderTracks();
    this.toast("Uploads entfernt");
  }

  startPlaylist() {
    if (!this.tracks.length) return;
    this.playlistSession = { tracks: [...this.tracks], index: 0 };
    this.partySession = null;
    this.startSelectedGame({ track: this.playlistSession.tracks[0] });
  }

  renderPlayers() {
    $("#player-list").innerHTML = this.players.map((player, index) => `<div class="player-row">
      <span>${String(index + 1).padStart(2, "0")}</span>
      <input data-player="${index}" value="${escapeHtml(player)}" aria-label="Name Spieler ${index + 1}" />
      <button data-remove-player="${index}" aria-label="Spieler entfernen" ${this.players.length <= 2 ? "disabled" : ""}>×</button>
    </div>`).join("");
  }

  startParty() {
    const players = this.players.map((name, index) => ({ name: name.trim() || `PLAYER ${index + 1}`, score: null, result: null }));
    this.partySession = { players, index: 0, track: this.selectedTrack(), mode: this.selectedMode };
    this.playlistSession = null;
    this.toast(`${players[0].name} ist dran`);
    this.startSelectedGame({ track: this.partySession.track, mode: this.partySession.mode, duration: this.roundSeconds });
  }

  updateHud(state) {
    $("#combo-value").textContent = state.combo;
    $("#score-value").textContent = String(state.score).padStart(6, "0");
    $("#accuracy-value").textContent = `${state.accuracy}%`;
    $("#accuracy-fill").style.width = `${state.accuracy}%`;
    $("#player-health").style.width = `${state.playerHealth}%`;
    $("#rival-health").style.width = `${state.rivalHealth}%`;
    $("#beat-progress").style.width = `${state.duration ? Math.min(100, (state.currentTime / state.duration) * 100) : 0}%`;
    const countdown = $("#countdown");
    const counting = state.phase === "countdown" || state.phase === "starting";
    countdown.classList.toggle("hidden", !counting);
    if (counting) countdown.querySelector("span").textContent = state.phase === "starting" ? "GO" : Math.max(1, Math.ceil(state.countdown));
    $("#pause-overlay").classList.toggle("hidden", state.phase !== "paused");
  }

  handleGameEvent(event) {
    if (event.type === "error") {
      this.toast(event.message);
      return;
    }
    if (event.type === "feedback") {
      const feedback = $("#hit-feedback");
      feedback.textContent = event.power ? `${event.grade} · ${event.power}` : event.grade;
      feedback.className = `hit-feedback ${event.className || ""}`;
      void feedback.offsetWidth;
      feedback.classList.add("show");
    }
  }

  showResults(result) {
    if (this.partySession) {
      const player = this.partySession.players[this.partySession.index];
      player.score = result.score;
      player.result = result;
    }
    this.currentResult = result;
    $("#result-grade").textContent = result.grade;
    $("#result-score").textContent = String(result.score).padStart(6, "0");
    $("#result-accuracy").textContent = `${result.accuracy}%`;
    $("#result-combo").textContent = `${result.bestCombo}x`;
    $("#result-perfect").textContent = result.perfect;
    $("#result-power").textContent = result.averagePower;
    $("#result-title").innerHTML = result.playerHealth <= 0 ? "KEEP <em>FIGHTING.</em>" : "STARKER <em>FIGHT.</em>";
    this.renderPartyRanking();
    const primary = $("#play-again span");
    if (this.partySession && this.partySession.index < this.partySession.players.length - 1) {
      primary.textContent = `Nächster: ${this.partySession.players[this.partySession.index + 1].name}`;
    } else if (this.playlistSession && this.playlistSession.index < this.playlistSession.tracks.length - 1) {
      primary.textContent = "Nächster Track";
    } else {
      primary.textContent = "Noch einmal";
    }
    this.showScreen("results");
  }

  renderPartyRanking() {
    const ranking = $("#party-ranking");
    if (!this.partySession) {
      ranking.classList.add("hidden");
      ranking.innerHTML = "";
      return;
    }
    ranking.classList.remove("hidden");
    const sorted = [...this.partySession.players].sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    ranking.innerHTML = sorted.map((player, index) => `<div class="rank-row"><b>${index + 1}</b><span>${escapeHtml(player.name)}</span><strong>${player.score === null ? "READY" : String(player.score).padStart(6, "0")}</strong></div>`).join("");
  }

  resultPrimaryAction() {
    if (this.partySession && this.partySession.index < this.partySession.players.length - 1) {
      this.partySession.index += 1;
      const player = this.partySession.players[this.partySession.index];
      this.toast(`${player.name} ist dran`);
      this.startSelectedGame({ track: this.partySession.track, mode: this.partySession.mode, duration: this.roundSeconds });
      return;
    }
    if (this.playlistSession && this.playlistSession.index < this.playlistSession.tracks.length - 1) {
      this.playlistSession.index += 1;
      this.startSelectedGame({ track: this.playlistSession.tracks[this.playlistSession.index] });
      return;
    }
    if (this.lastStart) this.startSelectedGame(this.lastStart);
  }

  finishSession() {
    this.partySession = null;
    this.playlistSession = null;
    this.showScreen("home");
  }

  exitGame() {
    this.game.abort();
    this.partySession = null;
    this.playlistSession = null;
    this.showScreen("home");
  }

  handleKey(event) {
    if (event.repeat) return;
    if (event.key.toLowerCase() === "f") {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
      else document.exitFullscreen?.();
      return;
    }
    if (this.currentScreen !== "game") return;
    if (["p", "escape"].includes(event.key.toLowerCase())) {
      this.game.togglePause();
      return;
    }
    if (event.code === "Space") {
      event.preventDefault();
      this.game.hitActive(1, 0);
      return;
    }
    const keys = ["1", "2", "3", "4", "5", "6"];
    const letters = ["a", "s", "d", "j", "k", "l"];
    const digitIndex = keys.indexOf(event.key);
    const letterIndex = letters.indexOf(event.key.toLowerCase());
    const index = digitIndex >= 0 ? digitIndex : letterIndex;
    if (index >= 0) this.game.hit(index, 1, index % 2);
  }

  async checkXR() {
    const supported = await this.scene.checkXR();
    const status = $("#xr-status");
    status.classList.toggle("ready", supported);
    status.innerHTML = `<i></i>${supported ? "XR READY" : "DESKTOP MODE"}`;
    $("#enter-xr").disabled = !supported;
    $("#enter-xr span").textContent = supported ? "IN VR BOXEN" : "VR NICHT VERFÜGBAR";
  }

  async enterXR() {
    try {
      const session = await this.scene.enterXR();
      this.toast("XR Session gestartet");
      session.addEventListener("end", () => this.toast("Zurück im Desktop-Modus"), { once: true });
    } catch (error) {
      this.toast(error.message || "XR konnte nicht gestartet werden");
    }
  }

  toggleSound() {
    this.muted = !this.muted;
    this.audio.setMuted(this.muted);
    $("#sound-toggle").textContent = this.muted ? "×" : "♪";
    this.toast(this.muted ? "Sound aus" : "Sound an");
  }

  toast(message) {
    const toast = $("#toast");
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => toast.classList.remove("show"), 2200);
  }

  exposeTestHooks() {
    window.render_game_to_text = () => {
      if (this.currentScreen === "game") return this.game.renderText();
      return JSON.stringify({
        screen: this.currentScreen,
        selectedMode: this.selectedMode,
        selectedTrack: this.selectedTrack()?.name,
        trackCount: this.tracks.length,
        partyPlayers: this.players,
        xrSupported: this.scene.xrSupported,
      });
    };
    window.advanceTime = (milliseconds) => this.game.advanceTime(milliseconds);
  }
}

new PulseForgeApp();
