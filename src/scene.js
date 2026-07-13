import * as THREE from "three";

const CYAN = 0x66f4ff;
const BLUE = 0x168fca;
const CORAL = 0xff5e57;
const DARK = 0x081117;
const PANEL = 0x111c22;

function roundedRectShape(width, height, corner = 0.2) {
  const x = -width / 2;
  const y = -height / 2;
  const shape = new THREE.Shape();
  shape.moveTo(x + corner, y);
  shape.lineTo(x + width - corner, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + corner);
  shape.lineTo(x + width, y + height - corner);
  shape.quadraticCurveTo(x + width, y + height, x + width - corner, y + height);
  shape.lineTo(x + corner, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - corner);
  shape.lineTo(x, y + corner);
  shape.quadraticCurveTo(x, y, x + corner, y);
  return shape;
}

function createTextTexture(text, color = "#dffcff") {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = color;
  context.font = "900 48px Arial";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.letterSpacing = "8px";
  context.fillText(text, 256, 66);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createGlove(color) {
  const group = new THREE.Group();
  const shell = new THREE.MeshStandardMaterial({ color, roughness: 0.34, metalness: 0.08 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x101820, roughness: 0.65 });
  const fist = new THREE.Mesh(new THREE.SphereGeometry(0.14, 24, 16), shell);
  fist.scale.set(1.08, 0.92, 1.2);
  fist.position.z = -0.05;
  group.add(fist);
  const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 18, 12), shell);
  thumb.scale.set(0.8, 1.15, 0.8);
  thumb.position.set(color === CORAL ? -0.105 : 0.105, -0.055, -0.015);
  group.add(thumb);
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.102, 0.118, 0.16, 20), trim);
  cuff.rotation.x = Math.PI / 2;
  cuff.position.z = 0.14;
  group.add(cuff);
  const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.012, 8, 24), new THREE.MeshBasicMaterial({ color }));
  stripe.position.z = 0.065;
  group.add(stripe);
  group.userData.isGlove = true;
  return group;
}

export class BoxingScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x050b10);
    this.scene.fog = new THREE.FogExp2(0x071018, 0.065);
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.05, 60);
    this.camera.position.set(0, 1.6, 4.25);
    this.camera.lookAt(0, 1.55, 0);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.xr.enabled = true;

    this.clock = new THREE.Clock();
    this.modeRoot = new THREE.Group();
    this.scene.add(this.modeRoot);
    this.pads = [];
    this.hitMeshes = [];
    this.activeCue = -1;
    this.presentation = "home";
    this.mode = "machine";
    this.onPadHit = null;
    this.onFrame = null;
    this.punches = [];
    this.elapsed = 0;
    this.xrSupported = false;
    this.xrControllers = [];

    this.#buildStudio();
    this.#buildDesktopGloves();
    this.#setupControllers();
    this.setMode("machine");
    this.resize();
    this.#bindEvents();

    this.renderer.setAnimationLoop(() => {
      const delta = Math.min(this.clock.getDelta(), 0.05);
      this.step(delta);
      this.onFrame?.(delta);
      this.render();
    });
  }

  #buildStudio() {
    const hemi = new THREE.HemisphereLight(0x9befff, 0x071017, 1.25);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xdafcff, 3.2);
    key.position.set(-3, 6, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    this.scene.add(key);
    const cyanLight = new THREE.PointLight(CYAN, 20, 8, 2);
    cyanLight.position.set(2.8, 2.4, 2.2);
    this.scene.add(cyanLight);
    const redLight = new THREE.PointLight(CORAL, 12, 7, 2);
    redLight.position.set(-3, 1.4, 1.2);
    this.scene.add(redLight);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 30),
      new THREE.MeshStandardMaterial({ color: 0x071016, roughness: 0.92, metalness: 0.12 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const grid = new THREE.GridHelper(22, 44, 0x174653, 0x0b252e);
    grid.material.opacity = 0.28;
    grid.material.transparent = true;
    grid.position.y = 0.006;
    this.scene.add(grid);

    const backWall = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 11),
      new THREE.MeshStandardMaterial({ color: 0x08141b, roughness: 0.82, metalness: 0.1 }),
    );
    backWall.position.set(0, 4.5, -2.2);
    this.scene.add(backWall);

    for (let x = -7; x <= 7; x += 2) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.018, 8, 0.025), new THREE.MeshBasicMaterial({ color: 0x12313a }));
      bar.position.set(x, 4, -2.17);
      this.scene.add(bar);
    }

    const logoMaterial = new THREE.MeshBasicMaterial({ map: createTextTexture("PULSEFORGE"), transparent: true, opacity: .12 });
    const logo = new THREE.Mesh(new THREE.PlaneGeometry(4, 1), logoMaterial);
    logo.position.set(-4.3, 4.1, -2.12);
    this.scene.add(logo);

    this.ringLight = new THREE.Mesh(
      new THREE.TorusGeometry(2.65, 0.015, 6, 120),
      new THREE.MeshBasicMaterial({ color: 0x1b6877, transparent: true, opacity: .28 }),
    );
    this.ringLight.rotation.x = Math.PI / 2;
    this.ringLight.position.y = .012;
    this.scene.add(this.ringLight);

    const dustGeometry = new THREE.BufferGeometry();
    const points = [];
    for (let i = 0; i < 180; i += 1) points.push((Math.random() - .5) * 13, Math.random() * 6, (Math.random() - .5) * 9);
    dustGeometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
    this.dust = new THREE.Points(dustGeometry, new THREE.PointsMaterial({ color: 0x6de9ef, size: .012, transparent: true, opacity: .23 }));
    this.scene.add(this.dust);
  }

  #buildDesktopGloves() {
    this.desktopGloves = [createGlove(CORAL), createGlove(BLUE)];
    this.desktopGloves[0].position.set(-0.46, .88, 2.62);
    this.desktopGloves[1].position.set(.46, .88, 2.62);
    this.desktopGloves.forEach((glove) => {
      glove.rotation.x = -.2;
      glove.visible = false;
      this.scene.add(glove);
    });
    this.gloveHomes = this.desktopGloves.map((glove) => glove.position.clone());
  }

  #setupControllers() {
    for (let index = 0; index < 2; index += 1) {
      const controller = this.renderer.xr.getController(index);
      const glove = createGlove(index === 0 ? CORAL : BLUE);
      glove.rotation.x = Math.PI / 2;
      glove.scale.setScalar(1.1);
      controller.add(glove);
      controller.userData.previous = new THREE.Vector3();
      controller.userData.velocity = new THREE.Vector3();
      controller.addEventListener("connected", () => { glove.visible = true; });
      controller.addEventListener("disconnected", () => { glove.visible = false; });
      this.scene.add(controller);
      this.xrControllers.push(controller);
    }
  }

  async checkXR() {
    if (!navigator.xr) return false;
    try {
      this.xrSupported = await navigator.xr.isSessionSupported("immersive-vr");
    } catch {
      this.xrSupported = false;
    }
    return this.xrSupported;
  }

  async enterXR() {
    if (!navigator.xr || !this.xrSupported) throw new Error("WebXR wird auf diesem Gerät nicht unterstützt.");
    const session = await navigator.xr.requestSession("immersive-vr", {
      optionalFeatures: ["local-floor", "bounded-floor", "hand-tracking"],
    });
    this.modeRoot.position.set(0, 0, -1.25);
    this.modeRoot.rotation.set(0, 0, 0);
    this.modeRoot.scale.setScalar(.9);
    this.desktopGloves.forEach((glove) => { glove.visible = false; });
    session.addEventListener("end", () => this.setPresentation("game"), { once: true });
    await this.renderer.xr.setSession(session);
    return session;
  }

  setMode(mode) {
    this.mode = mode;
    this.#clearMode();
    if (mode === "machine") this.#buildMachine();
    if (mode === "bag") this.#buildBag();
    if (mode === "rival") this.#buildRival();
    if (mode === "reflex") this.#buildReflex();
    this.setPresentation(this.presentation);
  }

  #clearMode() {
    while (this.modeRoot.children.length) {
      const child = this.modeRoot.children.pop();
      child.traverse((object) => {
        object.geometry?.dispose?.();
        if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose?.());
        else object.material?.dispose?.();
      });
    }
    this.pads = [];
    this.hitMeshes = [];
    this.activeCue = -1;
  }

  #createPad(position, radius = .24, index = this.pads.length, style = "flat") {
    const group = new THREE.Group();
    group.position.copy(position);
    const baseMaterial = new THREE.MeshStandardMaterial({ color: 0x07131b, roughness: .4, metalness: .42, emissive: 0x03141b, emissiveIntensity: .35 });
    const frontMaterial = new THREE.MeshStandardMaterial({ color: 0x10232c, roughness: .6, metalness: .1, emissive: 0x062733, emissiveIntensity: .5 });
    let base;
    if (style === "orb") {
      base = new THREE.Mesh(new THREE.SphereGeometry(radius, 26, 18), frontMaterial);
    } else {
      base = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * .92, .13, 28), baseMaterial);
      base.rotation.x = Math.PI / 2;
      const front = new THREE.Mesh(new THREE.CircleGeometry(radius * .86, 32), frontMaterial);
      front.position.z = .071;
      group.add(front);
    }
    base.castShadow = true;
    base.userData.padIndex = index;
    group.add(base);

    const ringMaterial = new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: .84 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.02, .014, 8, 44), ringMaterial);
    ring.position.z = style === "orb" ? radius * .85 : .082;
    group.add(ring);
    const cueRing = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 1.08, .016, 8, 44),
      new THREE.MeshBasicMaterial({ color: CORAL, transparent: true, opacity: 0 }),
    );
    cueRing.position.z = style === "orb" ? radius * .91 : .088;
    cueRing.scale.setScalar(1.7);
    group.add(cueRing);

    group.userData = { index, base, ring, cueRing, frontMaterial, idlePosition: position.clone(), style };
    this.pads.push(group);
    this.hitMeshes.push(base);
    this.modeRoot.add(group);
    return group;
  }

  #buildMachine() {
    const shape = new THREE.Shape();
    shape.moveTo(-.86, -1.25);
    shape.quadraticCurveTo(-1.18, -1.12, -1.24, -.84);
    shape.lineTo(-1.24, .82);
    shape.quadraticCurveTo(-1.2, 1.08, -.9, 1.22);
    shape.lineTo(0, 1.43);
    shape.lineTo(.9, 1.22);
    shape.quadraticCurveTo(1.2, 1.08, 1.24, .82);
    shape.lineTo(1.24, -.84);
    shape.quadraticCurveTo(1.18, -1.12, .86, -1.25);
    shape.lineTo(0, -1.43);
    shape.closePath();
    const shell = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth: .15, bevelEnabled: true, bevelSegments: 4, bevelSize: .08, bevelThickness: .06 }),
      new THREE.MeshStandardMaterial({ color: 0x101417, roughness: .57, metalness: .22 }),
    );
    shell.position.set(0, 1.58, -.16);
    shell.castShadow = true;
    this.modeRoot.add(shell);

    const center = new THREE.Vector3(0, 1.58, .06);
    const positions = [
      new THREE.Vector3(0, 2.48, .1),
      new THREE.Vector3(.75, 2.02, .1),
      new THREE.Vector3(.75, 1.16, .1),
      new THREE.Vector3(0, .72, .1),
      new THREE.Vector3(-.75, 1.16, .1),
      new THREE.Vector3(-.75, 2.02, .1),
    ];

    const beamMaterial = new THREE.MeshStandardMaterial({ color: 0x10232c, roughness: .35, metalness: .6, emissive: 0x062c3b, emissiveIntensity: .45 });
    positions.forEach((position) => {
      const delta = position.clone().sub(center);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(delta.length() - .2, .105, .07), beamMaterial);
      beam.position.copy(center).add(position).multiplyScalar(.5);
      beam.position.z = .03;
      beam.rotation.z = Math.atan2(delta.y, delta.x);
      this.modeRoot.add(beam);
    });

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(.14, .14, .12, 6), new THREE.MeshStandardMaterial({ color: 0x05090c, metalness: .6, roughness: .32 }));
    hub.rotation.x = Math.PI / 2;
    hub.position.copy(center);
    this.modeRoot.add(hub);
    positions.forEach((position, index) => this.#createPad(position, .245, index));
  }

  #buildBag() {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(3, .12, .18), new THREE.MeshStandardMaterial({ color: PANEL, metalness: .7, roughness: .35 }));
    rail.position.set(0, 3.15, 0);
    this.modeRoot.add(rail);
    for (const x of [-.16, .16]) {
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(.012, .012, .7, 8), new THREE.MeshStandardMaterial({ color: 0x667078, metalness: .8 }));
      chain.position.set(x, 2.75, 0);
      this.modeRoot.add(chain);
    }
    this.bagGroup = new THREE.Group();
    this.bagGroup.position.set(0, 1.65, 0);
    const bag = new THREE.Mesh(
      new THREE.CapsuleGeometry(.5, 1.25, 10, 24),
      new THREE.MeshStandardMaterial({ color: 0x1b2024, roughness: .7, metalness: .08 }),
    );
    bag.castShadow = true;
    this.bagGroup.add(bag);
    const bands = [-.58, .58];
    bands.forEach((y) => {
      const band = new THREE.Mesh(new THREE.TorusGeometry(.48, .025, 8, 40), new THREE.MeshBasicMaterial({ color: y > 0 ? CORAL : BLUE }));
      band.rotation.x = Math.PI / 2;
      band.position.set(0, y, 0);
      this.bagGroup.add(band);
    });
    this.modeRoot.add(this.bagGroup);
    const positions = [
      new THREE.Vector3(-.27, 1.95, .48), new THREE.Vector3(.27, 1.95, .48),
      new THREE.Vector3(-.27, 1.35, .48), new THREE.Vector3(.27, 1.35, .48),
    ];
    positions.forEach((position, index) => this.#createPad(position, .17, index));
  }

  #buildRival() {
    this.rivalGroup = new THREE.Group();
    const armor = new THREE.MeshStandardMaterial({ color: 0x16242b, roughness: .36, metalness: .52, emissive: 0x071920, emissiveIntensity: .5 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(.46, .72, 8, 24), armor);
    body.position.y = 1.48;
    body.castShadow = true;
    this.rivalGroup.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(.29, 28, 20), armor);
    head.scale.set(1, 1.15, .95);
    head.position.y = 2.39;
    this.rivalGroup.add(head);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(.42, .08, .055), new THREE.MeshBasicMaterial({ color: CORAL }));
    visor.position.set(0, 2.42, .265);
    this.rivalGroup.add(visor);
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(.1, .55, 6, 12), armor);
      arm.position.set(side * .53, 1.65, 0);
      arm.rotation.z = side * -.25;
      this.rivalGroup.add(arm);
      const glove = createGlove(side < 0 ? BLUE : CORAL);
      glove.scale.setScalar(1.3);
      glove.position.set(side * .58, 1.88, .28);
      glove.rotation.x = Math.PI / 2;
      this.rivalGroup.add(glove);
    }
    this.modeRoot.add(this.rivalGroup);
    const positions = [
      new THREE.Vector3(0, 2.4, .32), new THREE.Vector3(0, 1.48, .48),
      new THREE.Vector3(-.59, 1.88, .42), new THREE.Vector3(.59, 1.88, .42),
    ];
    positions.forEach((position, index) => this.#createPad(position, index < 2 ? .2 : .17, index));
  }

  #buildReflex() {
    const arch = new THREE.Mesh(
      new THREE.TorusGeometry(1.55, .035, 8, 80, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0x17404b, metalness: .7, roughness: .3, emissive: 0x07303b }),
    );
    arch.position.y = 1.25;
    this.modeRoot.add(arch);
    const positions = [
      new THREE.Vector3(0, 2.55, .15), new THREE.Vector3(.83, 2.16, .02),
      new THREE.Vector3(.62, 1.35, .34), new THREE.Vector3(0, .9, .08),
      new THREE.Vector3(-.62, 1.35, .34), new THREE.Vector3(-.83, 2.16, .02),
    ];
    positions.forEach((position, index) => this.#createPad(position, .15, index, "orb"));
  }

  setPresentation(screen) {
    this.presentation = screen;
    const game = screen === "game";
    this.desktopGloves.forEach((glove) => { glove.visible = game && !this.renderer.xr.isPresenting; });
    if (game) {
      this.modeRoot.position.set(0, 0, 0);
      this.modeRoot.rotation.set(0, 0, 0);
      this.modeRoot.scale.setScalar(1.06);
      this.camera.position.set(0, 1.6, 4.15);
      this.camera.lookAt(0, 1.55, 0);
    } else if (screen === "home") {
      this.modeRoot.position.set(1.35, .04, -.1);
      this.modeRoot.rotation.set(0, -.13, 0);
      this.modeRoot.scale.setScalar(.94);
      this.camera.position.set(0, 1.6, 4.25);
      this.camera.lookAt(0, 1.55, 0);
    } else {
      this.modeRoot.position.set(2.45, .05, -.8);
      this.modeRoot.rotation.set(0, -.28, 0);
      this.modeRoot.scale.setScalar(.9);
    }
  }

  setCue(index, anticipation = 0) {
    this.activeCue = index;
    this.pads.forEach((pad, padIndex) => {
      const active = padIndex === index;
      const { ring, cueRing, frontMaterial } = pad.userData;
      ring.material.color.setHex(active ? CORAL : CYAN);
      ring.material.opacity = active ? 1 : .58;
      cueRing.material.opacity = active ? .92 : 0;
      const cueScale = 1 + Math.max(0, anticipation) * .95;
      cueRing.scale.setScalar(cueScale);
      frontMaterial.emissive.setHex(active ? 0x57130f : 0x062733);
      frontMaterial.emissiveIntensity = active ? 1.7 : .5;
    });
  }

  clearCue() {
    this.activeCue = -1;
    this.pads.forEach((pad) => {
      pad.userData.ring.material.color.setHex(CYAN);
      pad.userData.ring.material.opacity = .58;
      pad.userData.cueRing.material.opacity = 0;
      pad.userData.frontMaterial.emissive.setHex(0x062733);
      pad.userData.frontMaterial.emissiveIntensity = .5;
    });
  }

  registerHit(index, hand = index % 2) {
    const pad = this.pads[index];
    if (!pad) return;
    const pulse = pad.userData.ring;
    pulse.scale.setScalar(1.35);
    pulse.material.color.setHex(0xffffff);
    this.punches.push({ glove: this.desktopGloves[hand % 2], pad, progress: 0 });
    if (this.mode === "bag" && this.bagGroup) this.bagGroup.userData.impulse = (index % 2 ? -1 : 1) * .12;
  }

  registerMiss(index) {
    const pad = this.pads[index];
    if (!pad) return;
    pad.userData.ring.material.color.setHex(0x8c2530);
    pad.userData.ring.scale.setScalar(.82);
  }

  getPadCount() { return this.pads.length; }

  step(delta) {
    this.elapsed += delta;
    this.dust.rotation.y += delta * .008;
    this.ringLight.material.opacity = .22 + Math.sin(this.elapsed * 1.3) * .06;

    this.pads.forEach((pad, index) => {
      const ring = pad.userData.ring;
      ring.rotation.z += delta * (index % 2 ? .22 : -.22);
      ring.scale.lerp(new THREE.Vector3(1, 1, 1), Math.min(1, delta * 9));
      if (this.mode === "reflex") {
        pad.position.y = pad.userData.idlePosition.y + Math.sin(this.elapsed * 1.4 + index) * .07;
        pad.position.x = pad.userData.idlePosition.x + Math.sin(this.elapsed * .8 + index * 2) * .05;
      }
    });

    if (this.bagGroup) {
      const impulse = this.bagGroup.userData.impulse || 0;
      this.bagGroup.rotation.z += impulse;
      this.bagGroup.userData.impulse = impulse * Math.pow(.01, delta);
      this.bagGroup.rotation.z *= Math.pow(.28, delta);
    }
    if (this.rivalGroup) {
      this.rivalGroup.position.y = Math.sin(this.elapsed * 2.2) * .025;
      this.rivalGroup.rotation.y = Math.sin(this.elapsed * .9) * .035;
    }
    if (this.presentation === "home") this.modeRoot.rotation.y = -.13 + Math.sin(this.elapsed * .35) * .025;

    this.#updatePunches(delta);
    if (this.renderer.xr.isPresenting) this.#checkXRHits(delta);
  }

  #updatePunches(delta) {
    for (let index = this.punches.length - 1; index >= 0; index -= 1) {
      const punch = this.punches[index];
      punch.progress += delta * 5.6;
      const t = Math.min(1, punch.progress);
      const attack = t < .5 ? t * 2 : (1 - t) * 2;
      const homeIndex = this.desktopGloves.indexOf(punch.glove);
      const home = this.gloveHomes[homeIndex];
      const target = new THREE.Vector3();
      punch.pad.getWorldPosition(target);
      target.z += .7;
      punch.glove.position.lerpVectors(home, target, Math.sin(attack * Math.PI / 2) * .72);
      punch.glove.rotation.z = (homeIndex ? -1 : 1) * attack * .18;
      if (t >= 1) {
        punch.glove.position.copy(home);
        punch.glove.rotation.z = 0;
        this.punches.splice(index, 1);
      }
    }
  }

  #checkXRHits(delta) {
    const nowPosition = new THREE.Vector3();
    const padPosition = new THREE.Vector3();
    this.xrControllers.forEach((controller, hand) => {
      controller.getWorldPosition(nowPosition);
      const previous = controller.userData.previous;
      const speed = nowPosition.distanceTo(previous) / Math.max(delta, .001);
      controller.userData.velocity.copy(nowPosition).sub(previous).divideScalar(Math.max(delta, .001));
      previous.copy(nowPosition);
      if (speed < .35) return;
      for (const pad of this.pads) {
        pad.getWorldPosition(padPosition);
        if (nowPosition.distanceTo(padPosition) < .27) {
          this.onPadHit?.(pad.userData.index, Math.min(1.5, speed / 3), hand);
          break;
        }
      }
    });
  }

  raycast(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, this.camera);
    const intersections = raycaster.intersectObjects(this.hitMeshes, false);
    return intersections[0]?.object?.userData?.padIndex ?? -1;
  }

  #bindEvents() {
    this.canvas.addEventListener("pointerdown", (event) => {
      if (this.presentation !== "game" || this.renderer.xr.isPresenting) return;
      const index = this.raycast(event.clientX, event.clientY);
      if (index >= 0) this.onPadHit?.(index, 1, event.clientX < window.innerWidth / 2 ? 0 : 1);
    });
    window.addEventListener("resize", () => this.resize());
  }

  resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  render() { this.renderer.render(this.scene, this.camera); }
}
