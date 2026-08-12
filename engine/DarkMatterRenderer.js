import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";
import { CelestialRenderer } from "../core/CelestialRenderer.js";
const CUBE_MODULE_VERSION = "m8-v7-05";
import { createDeepSpaceField } from "./darkMatter/DeepSpaceField.js";
import { createCosmicVolumeBackdrop } from "./darkMatter/CosmicVolumeBackdrop.js";
import { createSharpCosmicWeb } from "./darkMatter/SharpCosmicWeb.js";
import { createSharpSpiralGalaxy } from "./darkMatter/SharpSpiralGalaxy.js";
import { createRibbonNebulaClusters } from "./darkMatter/RibbonNebulaClusters.js";
import { createHexScanWave } from "./darkMatter/HexScanWave.js";
import { CrystalMemoryNode } from "./darkMatter/CrystalMemoryNode.js";
import { MEMORY_CARRIER_STATES } from "./darkMatter/MemoryCarrier.js";
import {
  SpatialMemoryCamera,
  SPATIAL_CAMERA_STATES,
} from "./darkMatter/SpatialMemoryCamera.js";
import {
  getQualityBudget,
  MAX_ENVIRONMENT_BUDGET,
  normalizeQuality,
} from "./darkMatter/qualityBudgets.js";

const TELEMETRY_INTERVAL = 1000 / 15;
const DPR_LIMITS = Object.freeze({ high: 1.5, medium: 1.25, low: 1 });
const ENTITY_COUNT = 5;
const FINAL_TYPE = "finalSingularity";
// 电影级镜头后期：轻微色差 + 暗角 + 胶片颗粒（仅展开选择时启用）
const POST_FX_VERTEX = `
varying vec2 vUv;
void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`;
const POST_FX_FRAGMENT = `
uniform sampler2D tDiffuse;
uniform float uTime,uStrength,uVignette;
varying vec2 vUv;
float hash12(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
void main(){
  vec2 uv=vUv;
  vec2 c=uv-0.5;
  float rad=length(c)*1.414;
  // 轻微色差：径向 RGB 分离
  vec2 off=c*(0.0012+0.0010*rad)*uStrength;
  vec3 col;
  col.r=texture2D(tDiffuse,uv+off).r;
  col.g=texture2D(tDiffuse,uv).g;
  col.b=texture2D(tDiffuse,uv-off).b;
  // 暗角
  float vig=smoothstep(1.05,0.30,rad);
  col*=mix(vec3(1.0),vec3(0.45+0.55*vig),uVignette);
  // 胶片颗粒（低频随机）
  float g=(hash12(uv*vec2(941.0,617.0)+fract(uTime*24.0)*371.0)-0.5);
  col+=g*0.045*uStrength;
  gl_FragColor=vec4(col,1.0);
}`;
const clamp01 = (value) => THREE.MathUtils.clamp(Number(value) || 0, 0, 1);
export const M8_INTERACTION_STATES = Object.freeze({
  IDLE: "IDLE",
  FOCUS: "FOCUS",
  EXPAND: "EXPAND",
  READ: "READ",
  CLOSE: "CLOSE",
});
const INTERACTION_STATES = M8_INTERACTION_STATES;

export class DarkMatterRenderer extends CelestialRenderer {
  constructor(canvas, data, options = {}) {
    super(canvas, data, { ...options, antialias: options.antialias !== false });
    this.memoryId = data.id;
    this.quality = normalizeQuality(options.quality);
    this.mobile = false;
    this.reducedMotion = false;
    this.destroyed = false;
    this.completed = false;
    this.phase = "intro";
    this.interactionState = INTERACTION_STATES.IDLE;
    this.inputLocked = false;
    this.stateClock = 0;
    this.stateStartedAt = performance.now();
    this._focusPromptSent = false;
    this._closeDuration = 0.9;
    this._activeCloseDuration = this._closeDuration;
    this._lastTapAt = 0;
    this._lastTapNode = null;
    this._expandQueued = false;
    this._environmentFocus = 1;
    this._environmentFocusTarget = 1;
    this._environmentFocusApplied = -1;
    this._environmentMaterials = [];
    this.nodes = [];
    this.nodeById = new Map();
    this.entities = this.nodes;
    this.entityById = this.nodeById;
    this.pickTargets = [];
    this.visitedIds = new Set();
    this.focusedNode = null;
    this.focusedCarrier = null;
    this.aimedNode = null;
    this.currentCandidate = null;
    this.modules = [];
    this.stars = null;
    this.backdrop = null;
    this.web = null;
    this.galaxy = null;
    this.nebulae = null;
    this.scanWave = null;
    this.aetherCube = null;
    this.cameraRig = null;
    this.lastTelemetryAt = -Infinity;
    this.telemetryTimer = null;
    this.scanStrength = 0;
    this.pinchBaseDistance = 0;
    this.firstFocusSent = false;
    this.completeMilestoneSent = false;
    this.performanceQuality = this.quality;
    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.centerNdc = new THREE.Vector2(0, 0);
    this.sceneTarget = new THREE.Vector3(0, 0, -18);
    this.scratchPosition = new THREE.Vector3();
    this.scratchProjection = new THREE.Vector3();
    this._cubeHitProj = new THREE.Vector3();
    this.reticle = null;
  }

  async init() {
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    this.mobile =
      width <= 768 || Boolean(window.matchMedia?.("(pointer: coarse)").matches);
    this.reducedMotion = Boolean(
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    );
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.fov = 50;
    this.camera.near = 0.05;
    this.camera.far = 2400;
    this.camera.updateProjectionMatrix();
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.scene.background = new THREE.Color(0x020313);
    this._applyPixelRatio();
    await this._initBloom();
    await this._createEnvironment();
    this._createNodes();
    this._setInteractionState(INTERACTION_STATES.IDLE, { emit: false });

    this.cameraRig = new SpatialMemoryCamera(this.camera, {
      target: this.sceneTarget,
      distance: 22,
      minDistance: 2,
      maxDistance: 54,
      yaw: 0.04,
      pitch: 0.08,
      rotateSpeed: 0.0024,
      zoomSpeed: 0.0015,
      damping: 5.2,
      reducedMotion: this.reducedMotion,
    });
    this.camera.position.set(2, 3, 31);
    this.cameraRig.lookAt(this.sceneTarget);
    this.cameraRig.intro(this.sceneTarget, 22, 1.5);

    this.reticle = document.querySelector(".m8-spatial__reticle");
    this.canvas.style.cursor = "none";
    this.bindEvent(this.canvas, "pointermove", (event) =>
      this._onPointerMove(event),
    );
    this.bindEvent(this.canvas, "pointerleave", () => this._clearAim());
    this.bindEvent(window, "spatialMemoryScanRequested", (event) => {
      const detail = event.detail || {};
      if (detail.memoryId && detail.memoryId !== this.memoryId) return;
      if (detail.action === "activate")
        this._anchorFocused(detail.trigger || "button");
      else this._scan(detail.trigger || "event");
    });
    this.bindEvent(window, "spatialMemoryReturnOverview", (event) => {
      const detail = event.detail || {};
      if (detail.memoryId && detail.memoryId !== this.memoryId) return;
      if (this._returnOverview()) event.preventDefault?.();
    });

    await Promise.allSettled(this.nodes.map((node) => node.ready));
    if (this.destroyed) return;
    this._emitReady();
    this._emitFocus(null, "拖动巡航，滚轮深潜；Space 扫描不可见质量。");
    this._emitTelemetry(true);
  }

  async _createEnvironment() {
    const { createCosmicAetherCube } = await import(`./darkMatter/CosmicAetherCube.js?v=${CUBE_MODULE_VERSION}`);
    const budget = getQualityBudget(this.quality, this.mobile);
    this.backdrop = createCosmicVolumeBackdrop({
      position: [0, 0, -18],
      radius: 150,
      intensity: 1,
    });
    this.stars = createDeepSpaceField({
      quality: this.quality,
      mobile: this.mobile,
      capacity: MAX_ENVIRONMENT_BUDGET.stars,
      radius: 220,
      pixelRatio: this.renderer.getPixelRatio(),
    });
    this.web = createSharpCosmicWeb({
      quality: this.quality,
      mobile: this.mobile,
      capacity: MAX_ENVIRONMENT_BUDGET.webSegments,
      nodes: 72,
      flowPoints: MAX_ENVIRONMENT_BUDGET.webFlowPoints,
      extent: [38, 23, 30],
      exclusion: [7.8, 5.2, 5.5],
      position: [0, 0, -21],
      nodeSize: 0.28,
      ribbonWidth: 0.9,
      opacity: 0.52,
      pixelRatio: this.renderer.getPixelRatio(),
    });
    this.galaxy = createSharpSpiralGalaxy({
      quality: this.quality,
      mobile: this.mobile,
      capacity: MAX_ENVIRONMENT_BUDGET.galaxy,
      radius: 8.4,
      position: [0, -0.35, -19],
      inclination: 0.52,
      yaw: -0.08,
      roll: 0.42,
      rotationSpeed: (Math.PI * 2) / 205,
      haloMinOpacity: 0.025,
      haloMaxOpacity: 0.1,
      pixelRatio: this.renderer.getPixelRatio(),
    });
    this.nebulae = createRibbonNebulaClusters({
      quality: this.quality,
      mobile: this.mobile,
      segments: MAX_ENVIRONMENT_BUDGET.nebulaSegments,
      position: [0, 0, -23],
      opacity: 0.44,
      pixelRatio: this.renderer.getPixelRatio(),
    });
    this.nebulae.object3D.scale.setScalar(0.125);
    this.scanWave = createHexScanWave({
      rings: 5,
      radius: 30,
      duration: 1.35,
      color: 0x77dcff,
    });
    this.scanWave.object3D.renderOrder = 20;
    this.aetherCube = createCosmicAetherCube({
      position: [-11.5, 0.5, -8],
      size: 0.22,
      mobile: this.mobile,
      reducedMotion: this.reducedMotion,
      pixelRatio: this.renderer.getPixelRatio(),
      viewportWidth: (this.canvas.clientWidth || window.innerWidth) * this.renderer.getPixelRatio(),
      viewportHeight: (this.canvas.clientHeight || window.innerHeight) * this.renderer.getPixelRatio(),
    });
    this.scene.add(this.aetherCube.object3D);
    this.modules = [
      this.backdrop,
      this.stars,
      this.nebulae,
      this.web,
      this.galaxy,
      this.scanWave,
    ];
    for (const module of this.modules) this.scene.add(module.object3D);
    this._environmentMaterials = [];
    for (const module of this.modules) {
      module.object3D?.traverse((object) => {
        if (object.material?.uniforms) this._environmentMaterials.push(object.material);
      });
    }
    this.stars.setReducedMotion(this.reducedMotion);
    this.backdrop.setReducedMotion(this.reducedMotion);
    this.nebulae.setReducedMotion(this.reducedMotion);
    this._syncEnvironmentViewport();
  }

  _setEnvironmentFocus(value = 1) {
    const scale = THREE.MathUtils.clamp(Number(value) || 0, 0.15, 1);
    if (Math.abs(scale - this._environmentFocusApplied) < 0.002) return;
    this._environmentFocusApplied = scale;
    for (const material of this._environmentMaterials) {
      for (const name of ["uOpacity", "uIntensity"]) {
        const uniform = material.uniforms[name];
        if (!uniform) continue;
        material.userData[`m8Base_${name}`] ??= uniform.value;
        uniform.value = material.userData[`m8Base_${name}`] * scale;
      }
    }
    this.galaxy?.setIntensity?.(scale);
  }

  _createNodes() {
    const sourceNodes = this.media.crystalNodes ?? this.media.photos ?? [];
    const order =
      this.data.experience?.entityOrder ?? sourceNodes.map((node) => node.id);
    const ordered = order
      .map((id) => sourceNodes.find((node) => node.id === id))
      .filter(Boolean);
    if (ordered.length !== ENTITY_COUNT)
      throw new Error("M8 requires exactly five crystal nodes.");
    for (const source of ordered) {
      const color = source.energyColor || source.accent || "#8edcff";
      const size =
        source.crystalType === FINAL_TYPE
          ? 0.38
          : Math.max(0.72, Math.min(...source.size) * 0.42);
      const node = new CrystalMemoryNode(
        { ...source, carrier: "crystalMemoryNode", locked: false },
        {
          quality: this.quality,
          mobile: this.mobile,
          reducedMotion: this.reducedMotion,
          unlocked: true,
          visited: Boolean(source.visited),
          textureLoader: this.textureLoader,
          crystalType: source.crystalType,
          size,
          color,
          hotColor: color,
          imageSize: source.size,
          hitRadius: source.crystalType === FINAL_TYPE ? 0.7 : size * 1.55,
        },
      );
      node.position.fromArray(source.position);
      node.rotation.fromArray(source.rotation);
      node.userData.memoryCarrier = node;
      node.visible = source.crystalType !== FINAL_TYPE;
      node.setQuality(this.quality);
      node.setReducedMotion(this.reducedMotion);
      if (node.visited) this.visitedIds.add(node.memoryId);
      this.scene.add(node);
      this.nodes.push(node);
      this.nodeById.set(node.memoryId, node);
      this.pickTargets.push(...node.hitTargets);
    }
    this.currentCandidate =
      this.nodes.find(
        (node) => !node.visited && node.crystalType !== FINAL_TYPE,
      ) || null;
  }

  _setNdc(x, y) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    this.ndc.set(
      ((x - rect.left) / rect.width) * 2 - 1,
      -((y - rect.top) / rect.height) * 2 + 1,
    );
    return true;
  }

  _nodeFromHit(object) {
    let current = object;
    while (current) {
      if (current.userData?.memoryCarrier)
        return current.userData.memoryCarrier;
      current = current.parent;
    }
    return null;
  }

  _raycast(ndc) {
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(
      this.pickTargets.filter((target) => target.visible),
      false,
    );
    const finalNode = this.nodes.find((node) => node.crystalType === FINAL_TYPE);
    if (
      finalNode?.visible &&
      this.camera.position.distanceTo(finalNode.getWorldPosition(this.scratchPosition)) < 17
    ) {
      const finalHit = hits.find((hit) => this._nodeFromHit(hit.object) === finalNode);
      if (finalHit) return finalNode;
    }
    for (const hit of hits) {
      const node = this._nodeFromHit(hit.object);
      if (node?.unlocked) return node;
    }
    return null;
  }

  _pick(x, y) {
    return this._setNdc(x, y) ? this._raycast(this.ndc) : null;
  }

  _onPointerMove(event) {
    // 花朵选择模式：悬停花瓣面
    if (this.aetherCube?.isSelectActive?.() && this._setNdc(event.clientX, event.clientY)) {
      this.raycaster.setFromCamera(this.ndc, this.camera);
      const selHits = this.raycaster.intersectObjects(
        this.aetherCube.getSelectTargets(),
        false,
      );
      this.aetherCube.setBloomHover(selHits.length > 0 ? selHits[0].object.userData.faceIndex : -1);
    }
    const node = this._pick(event.clientX, event.clientY);
    if (this.aimedNode !== node) {
      this.aimedNode?.setFocusIntensity(
        this.aimedNode === this.focusedNode ? 1 : 0,
      );
      this.aimedNode = node;
      node?.setFocusIntensity(1);
      this.web?.setResonance(node ? 0.5 : 0);
    }
    if (!this.reticle) return;
    let x = event.clientX;
    let y = event.clientY;
    if (node) {
      node.getWorldPosition(this.scratchProjection).project(this.camera);
      const rect = this.canvas.getBoundingClientRect();
      const targetX =
        rect.left + (this.scratchProjection.x + 1) * rect.width * 0.5;
      const targetY =
        rect.top + (1 - this.scratchProjection.y) * rect.height * 0.5;
      const dx = THREE.MathUtils.clamp(targetX - x, -20, 20);
      const dy = THREE.MathUtils.clamp(targetY - y, -20, 20);
      x += dx * 0.7;
      y += dy * 0.7;
      this.reticle.style.setProperty(
        "--reticle-color",
        node.data.energyColor || "#ffffff",
      );
    } else this.reticle.style.setProperty("--reticle-color", "#ffffff");
    this.reticle.style.left = `${x}px`;
    this.reticle.style.top = `${y}px`;
  }

  _clearAim() {
    if (this.inputLocked) return;
    this.aimedNode?.setFocusIntensity(
      this.aimedNode === this.focusedNode ? 1 : 0,
    );
    this.aimedNode = null;
    this.web?.setResonance(0);
    if (this.reticle) {
      this.reticle.style.left = "50%";
      this.reticle.style.top = "50%";
    }
  }

  _focus(node) {
    if (!node?.unlocked || this.interactionState !== INTERACTION_STATES.IDLE)
      return false;
    this.focusedNode = node;
    this._expandQueued = false;
    this.focusedCarrier = node;
    this.currentCandidate = node;
    node.setFocused(true);
    if (!node.visited) node.setDiscoveryProgress(1);
    this._setInteractionState(INTERACTION_STATES.FOCUS);
    node.setInteractionFocus(true);
    this.nodes.forEach((item) => {
      if (item !== node) item.setInteractionFocus(false);
    });
    this.nodes.forEach((item) => {
      if (item !== node) item.setFocusIntensity(0);
    });
    this.phase = "focus";
    const imageHeight = Math.max(
      2.2,
      Number(node.data.size?.[1]) || node._size * 1.2,
    );
    const focusDistance = THREE.MathUtils.clamp(
      imageHeight * 1.45,
      4.2,
      6.4,
    );
    this.cameraRig.focus(node.getFocusMetadata({}), {
      distance: focusDistance,
      duration: this.reducedMotion ? 0 : 0.8,
    });
    this._emitFocus(
      node,
      "相机正在对准晶体。按空格展开记忆。",
    );
    if (!this.firstFocusSent) {
      this.firstFocusSent = true;
      this._emitMilestone("first-focus");
    }
    this._emitTelemetry(true);
    return true;
  }

  _setInteractionState(next, { emit = true } = {}) {
    if (!Object.values(INTERACTION_STATES).includes(next)) return false;
    this.interactionState = next;
    this.inputLocked = [
      INTERACTION_STATES.FOCUS,
      INTERACTION_STATES.EXPAND,
      INTERACTION_STATES.CLOSE,
    ].includes(next);
    this.stateClock = 0;
    this.stateStartedAt = performance.now();
    this._focusPromptSent = false;
    this._environmentFocusTarget =
      next === INTERACTION_STATES.IDLE ? 1 : 0.15;
    if (emit) {
      window.dispatchEvent(
        new CustomEvent("darkMatterStateChange", {
          detail: {
            ...this._nodeDetail(),
            interactionState: next,
            inputLocked: this.inputLocked,
            memoryId: this.memoryId,
            title: this.focusedNode?.data.title || "",
            body: this.focusedNode?.data.unfoldText || this.focusedNode?.data.body || "",
            caption: this.focusedNode?.data.caption || "",
          },
        }),
      );
      this._emitTelemetry(true);
    }
    return true;
  }

  _beginExpand() {
    if (!this.focusedNode || this.interactionState !== INTERACTION_STATES.FOCUS)
      return false;
    if (
      !this.reducedMotion &&
      this.cameraRig?.state !== SPATIAL_CAMERA_STATES.FOCUSED
    ) {
      this._expandQueued = true;
      return true;
    }
    this.focusedNode.replayUnfold();
    this._expandQueued = false;
    this._setInteractionState(INTERACTION_STATES.EXPAND);
    this._emitFocus(this.focusedNode, "记忆正在展开……");
    return true;
  }

  _beginClose() {
    if (
      !this.focusedNode ||
      this.interactionState === INTERACTION_STATES.IDLE ||
      this.interactionState === INTERACTION_STATES.CLOSE
    )
      return false;
    const closingFrom = this.interactionState;
    this._setInteractionState(INTERACTION_STATES.CLOSE);
    const reverseDuration =
      closingFrom === INTERACTION_STATES.EXPAND
        ? Math.min(0.6, Math.max(0.16, this.focusedNode.unfoldVisual / 1.35))
        : this._closeDuration;
    this._activeCloseDuration = reverseDuration;
    this.focusedNode.retract(0, reverseDuration);
    this.cameraRig?.returnToOverview(
      this.reducedMotion ? 0 : Math.min(0.8, reverseDuration),
    );
    this._emitFocus(this.focusedNode, "记忆正在收回……");
    return true;
  }

  _completeClose() {
    this.focusedNode?.setFocused(false).setInteractionFocus(true);
    this.nodes.forEach((node) => node.setInteractionFocus(true));
    this.focusedNode = null;
    this.focusedCarrier = null;
    this._expandQueued = false;
    this._activeCloseDuration = this._closeDuration;
    this.phase = this.completed ? "tableau" : "overview";
    this._setInteractionState(INTERACTION_STATES.IDLE);
    this._emitFocus(null, "继续巡航宇宙网。");
  }

  _anchorFocused(trigger = "anchor") {
    const node = this.focusedNode;
    if (!node || node.visited || node.state !== MEMORY_CARRIER_STATES.REVEALED)
      return false;
    node.anchor().capture().setVisited(true);
    this.visitedIds.add(node.memoryId);
    const progress = this.visitedIds.size / this.nodes.length;
    window.dispatchEvent(
      new CustomEvent("spatialMemoryVisited", {
        detail: {
          ...this._nodeDetail(node),
          visitedIds: [...this.visitedIds],
          visitedCount: this.visitedIds.size,
          totalEntities: this.nodes.length,
          explorationProgress: progress,
          progress,
          trigger,
          unlockedIds: [],
          status: `已锚定 ${this.visitedIds.size} / ${this.nodes.length} 段记忆。`,
        },
      }),
    );
    if (this.visitedIds.size === this.nodes.length) this._complete(node);
    else this._returnOverview();
    return true;
  }

  _scan(source = "keyboard") {
    this.scanStrength = 1;
    this.scanWave.object3D.position.copy(this.camera.position);
    this.scanWave.object3D.quaternion.copy(this.camera.quaternion);
    this.scanWave.trigger();
    this.web.setResonance(1);
    this.galaxy.setIntensity(1.15);
    this.nodes.forEach((node) =>
      node.setFocusIntensity(node.visited ? 0.2 : 0.8),
    );
    if (this.mobile && navigator.vibrate) navigator.vibrate(40);
    this.phase = "scan";
    this._emitFocus(this.focusedNode, `暗物质扫描已发射 · ${source}`);
    this._emitTelemetry(true);
    return true;
  }

  _complete(node) {
    if (this.completed) return;
    this.completed = true;
    this.phase = "tableau";
    this.focusedNode?.setFocused(false);
    this.nodes.forEach((item) => item.setInteractionFocus(true));
    this.focusedNode = null;
    this.focusedCarrier = null;
    this._expandQueued = false;
    this._environmentFocus = 1;
    this._environmentFocusTarget = 1;
    this._setInteractionState(INTERACTION_STATES.IDLE);
    this._setEnvironmentFocus(1);
    this.web.setResonance(1);
    this.nodes.forEach((item) => item.setFocusIntensity(1));
    this.cameraRig.tableau(this.sceneTarget, 17, this.reducedMotion ? 0 : 0.8);
    window.dispatchEvent(
      new CustomEvent("hiddenMemoryUnlocked", {
        detail: {
          ...this._nodeDetail(node),
          hiddenMemoryId: this.media.hiddenMemoryId,
          visitedIds: [...this.visitedIds],
          visitedCount: this.visitedIds.size,
          totalEntities: this.nodes.length,
          explorationProgress: 1,
          progress: 1,
        },
      }),
    );
    if (!this.completeMilestoneSent) {
      this.completeMilestoneSent = true;
      this._emitMilestone("complete");
    }
  }

  _returnOverview() {
    if (
      !this.cameraRig ||
      (!this.focusedNode &&
        this.cameraRig.state === SPATIAL_CAMERA_STATES.OVERVIEW)
    )
      return false;
    if (this.interactionState !== INTERACTION_STATES.IDLE) {
      this._beginClose();
      return true;
    }
    this.focusedNode?.retract().setFocused(false);
    if (!this.cameraRig.returnToOverview(this.reducedMotion ? 0 : 0.7)) {
      this.cameraRig.overview(
        this.sceneTarget,
        this.cameraRig.targetDistance || 22,
        this.reducedMotion ? 0 : 0.7,
      );
    }
    this.focusedNode = null;
    this.focusedCarrier = null;
    this.web.setOpacity(0.78);
    this.nebulae.setOpacity(0.44);
    this.galaxy.setIntensity(1);
    this.phase = this.completed ? "tableau" : "overview";
    this._emitFocus(
      null,
      this.completed ? "五段记忆已锚定。" : "继续巡航宇宙网。",
    );
    this._emitTelemetry(true);
    return true;
  }

  _nodeSnapshot(node) {
    return {
      entityId: node?.memoryId || null,
      carrier: "crystalMemoryNode",
      crystalType: node?.crystalType || null,
      state: node?.state || null,
      visited: Boolean(node?.visited),
      unlocked: Boolean(node?.unlocked),
      discoveryProgress: node?.discoveryProgress || 0,
      canScan: false,
      canCapture: node?.state === MEMORY_CARRIER_STATES.REVEALED,
      aimed: node === this.aimedNode,
      accent: node?.data.energyColor || node?.data.accent || null,
      photoExpanded: Boolean(node && node.unfoldVisual > 0.001),
      interactionState:
        node === this.focusedNode ? this.interactionState : INTERACTION_STATES.IDLE,
      inputLocked: this.inputLocked,
    };
  }

  _nodeDetail(node = this.focusedNode) {
    return {
      memoryId: this.memoryId,
      ...this._nodeSnapshot(node),
      interaction: "crystal",
      prompt: node ? node.data.unfoldText : "",
    };
  }

  _emitReady() {
    window.dispatchEvent(
      new CustomEvent("darkMatterReady", {
        detail: {
          memoryId: this.memoryId,
          version: 3,
          hiddenMemoryCount: this.nodes.length,
          requiredCount: this.nodes.length,
          carriers: this.nodes.map((node) => this._nodeSnapshot(node)),
          drawCallExpectation:
            this.modules.reduce(
              (sum, module) => sum + (module.drawCalls || 0),
              0,
            ) + this.nodes.reduce((sum, node) => sum + (node.drawCalls || 3), 0),
        },
      }),
    );
  }

  _emitFocus(node, status = "") {
    window.dispatchEvent(
      new CustomEvent("spatialMemoryFocus", {
        detail: {
          ...this._nodeDetail(node),
          role: node?.data.role || null,
          title: node?.data.title || "",
          caption: node?.data.caption || "",
          body: node?.data.unfoldText || node?.data.body || "",
          discoveryType: node?.data.discovery?.type || null,
          locked: false,
          status,
        },
      }),
    );
  }

  _emitMilestone(name) {
    window.dispatchEvent(
      new CustomEvent("darkMatterMilestone", {
        detail: {
          ...this._nodeDetail(),
          name,
          milestone: name,
          progress: this.visitedIds.size / this.nodes.length,
        },
      }),
    );
  }

  _status() {
    if (this.completed) return "五段记忆已锚定，暗物质轮廓完整显形。";
    if (this.interactionState === INTERACTION_STATES.FOCUS)
      return "相机正在对准晶体。按空格展开记忆。";
    if (this.interactionState === INTERACTION_STATES.EXPAND)
      return "记忆正在展开……";
    if (this.interactionState === INTERACTION_STATES.READ)
      return "照片已展开。按 Enter 锚定，按 Esc 收回。";
    if (this.interactionState === INTERACTION_STATES.CLOSE)
      return "记忆正在收回……";
    if (this.focusedNode) return "晶体已聚焦。";
    if (this.scanStrength > 0) return "暗物质扫描波正在穿过宇宙网。";
    return `记忆晶体 ${this.visitedIds.size} / ${this.nodes.length}`;
  }

  _emitTelemetry(force = false) {
    if (this.destroyed) return;
    const now = performance.now();
    const wait = TELEMETRY_INTERVAL - (now - this.lastTelemetryAt);
    if (wait > 0) {
      if (force && this.telemetryTimer === null)
        this.telemetryTimer = setTimeout(() => {
          this.telemetryTimer = null;
          this._emitTelemetry(true);
        }, wait);
      return;
    }
    this.lastTelemetryAt = now;
    const progress = this.nodes.length
      ? this.visitedIds.size / this.nodes.length
      : 0;
    const status = this._status();
    const detail = {
      ...this._nodeDetail(),
      sceneType: "darkMatter",
      phase: this.phase,
      interactionState: this.interactionState,
      expandProgress: this.focusedNode?.unfoldVisual || 0,
      canRead: this.interactionState === INTERACTION_STATES.READ,
      inputLocked: this.inputLocked,
      explorationProgress: progress,
      focusedEntityId: this.focusedNode?.memoryId || null,
      aimedEntityId: this.aimedNode?.memoryId || null,
      visitedCount: this.visitedIds.size,
      totalEntities: this.nodes.length,
      carriers: this.nodes.map((node) => this._nodeSnapshot(node)),
      values: { status },
      status,
      timestamp: Date.now(),
    };
    window.dispatchEvent(new CustomEvent("sceneTelemetry", { detail }));
    if (force)
      window.dispatchEvent(
        new CustomEvent("darkMatterTelemetry", {
          detail: {
            ...this._nodeDetail(),
            progress,
            convergence: progress,
            capturedCount: this.visitedIds.size,
            requiredCount: this.nodes.length,
            strength: progress,
            longing: progress,
            lensReflection: progress >= 0.5,
          },
        }),
      );
  }

  onTap(x, y) {
    // 防抖：down/up/click 可能重复触发 tap，同一瞬间只处理一次
    const tapNow = performance.now();
    if (this._lastTapAt && tapNow - this._lastTapAt < 260) return true;
    this._lastTapAt = tapNow;
    // 章节选择模式：优先检测选择块（FLY/SWALLOW 过渡中忽略点击）
    if (
      this.aetherCube?.isSelectActive?.() &&
      !this.aetherCube.isTransitioning?.() &&
      this._setNdc(x, y)
    ) {
      this.raycaster.setFromCamera(this.ndc, this.camera);
      const selHits = this.raycaster.intersectObjects(
        this.aetherCube.getSelectTargets(),
        false,
      );
      if (selHits.length > 0) {
        // 命中选择块 → 黑洞吸入动画完成后再切章（pickChapter 内部走 FLY→SWALLOW→cb）
        const idx = selHits[0].object.userData.faceIndex ?? selHits[0].object.userData.chapterIndex;
        this.aetherCube.pickChapter(idx);
        return true;
      }
      // 兜底：屏幕投影距离判定（rig 漂移时 raycast 可能落空，避免误判点空白）
      if (!this.mobile) {
        const W = this.canvas.clientWidth || window.innerWidth;
        const H = this.canvas.clientHeight || window.innerHeight;
        for (const target of this.aetherCube.getSelectTargets()) {
          target.updateWorldMatrix(true, true);
          const wp = this._cubeHitProj.setFromMatrixPosition(target.matrixWorld).project(this.camera);
          if (wp.z >= 1) continue;
          const sx = (wp.x * 0.5 + 0.5) * W;
          const sy = (-wp.y * 0.5 + 0.5) * H;
          if (Math.hypot(sx - x, sy - y) < 80) {
            const idx = target.userData.faceIndex ?? target.userData.chapterIndex;
            this.aetherCube.pickChapter(idx);
            return true;
          }
        }
      }
      // 点空白：取消选择
      this.aetherCube.closeChapterSelect();
      return true;
    }
    if (
      this.aetherCube?.isInteractive() &&
      this.interactionState === INTERACTION_STATES.IDLE &&
      this._setNdc(x, y)
    ) {
      this.raycaster.setFromCamera(this.ndc, this.camera);
      let hit = this.raycaster.intersectObject(
        this.aetherCube.hitMesh,
        false,
      ).length > 0;
      // 兜底：屏幕投影距离判定（相机 rig 漂移时 raycast 可能落空）
      if (!hit && this.aetherCube.hitMesh) {
        const wp = this._cubeHitProj.setFromMatrixPosition(this.aetherCube.hitMesh.matrixWorld);
        wp.project(this.camera);
        if (wp.z < 1) {
          const W = this.canvas.clientWidth || window.innerWidth;
          const H = this.canvas.clientHeight || window.innerHeight;
          const sx = (wp.x * 0.5 + 0.5) * W;
          const sy = (-wp.y * 0.5 + 0.5) * H;
          hit = Math.hypot(sx - x, sy - y) < 110;
        }
      }
      if (hit) {
        // 视角锁定到魔方中心，再触发展开
        this._startCubeLock(() => {
          this.aetherCube.openChapterSelect((idx) => {
            window.dispatchEvent(new CustomEvent("aetherCubeChapterSelected", {
              detail: { chapterIndex: idx },
            }));
          });
        });
        return true;
      }
    }
    const node = this._pick(x, y);
    const now = performance.now();
    if (
      this.interactionState === INTERACTION_STATES.FOCUS &&
      this.mobile &&
      now - this._lastTapAt < 360
    ) {
      this._lastTapAt = now;
      if (this._beginExpand()) return true;
      this._expandQueued = true;
      return true;
    }
    if (this.interactionState === INTERACTION_STATES.CLOSE) return true;
    if (
      this.interactionState === INTERACTION_STATES.FOCUS ||
      this.interactionState === INTERACTION_STATES.EXPAND
    )
      return true;
    if (node && this.interactionState === INTERACTION_STATES.IDLE) {
      const doubleTap =
        this._lastTapNode === node && now - this._lastTapAt < 360;
      this._lastTapNode = node;
      this._lastTapAt = now;
      if (doubleTap && this.mobile) {
        this._focus(node);
        this._beginExpand();
        return true;
      }
      return this._focus(node);
    }
    if (this.interactionState === INTERACTION_STATES.READ) return this._beginClose();
    return false;
  }

  restoreAetherCube() {
    this.aetherCube?.restore();
  }

  // 视角锁定：平滑推近到魔方中心前方，完成后回调
  _startCubeLock(onDone) {
    if (this._cubeLock) return;
    const target = this.aetherCube.object3D.getWorldPosition(this.scratchProjection).clone();
    const dir = this.camera.position.clone().sub(target);
    dir.y = 0; // 水平正对垂直环面
    if (dir.lengthSq() < 0.001) dir.set(0, 0, 1);
    dir.normalize();
    this._cubeLock = {
      t: 0,
      duration: 0.9,
      fromPos: this.camera.position.clone(),
      toPos: target.clone().addScaledVector(dir, 5.0),
      target,
      onDone,
    };
  }

  _updateCubeLock(dt) {
    const lock = this._cubeLock;
    if (!lock) return false;
    lock.t += dt;
    const t = Math.min(1, lock.t / lock.duration);
    const k = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    this.camera.position.lerpVectors(lock.fromPos, lock.toPos, k);
    this.camera.lookAt(lock.target);
    if (t >= 1) {
      const cb = lock.onDone;
      this._cubeLock = null;
      cb?.();
    }
    return true;
  }

  onLongPress(_x, _y, duration) {
    return duration >= 1800 ? this._scan("long-press") : false;
  }
  onDragStart() {
    if (this.inputLocked) return true;
    if (this.interactionState === INTERACTION_STATES.READ) {
      this._gestureStartY = null;
      return true;
    }
    // 章节选择展开时：环绕轨道拖动转发给魔方（相机锁定核心，拖动转动视角）
    if (this.aetherCube?.isSelectActive?.()) {
      this.aetherCube.beginBloomOrbit();
      return true;
    }
    return this.cameraRig?.onDragStart() || false;
  }
  onDrag(deltaX, deltaY, startX, startY, currentX, currentY) {
    if (this.interactionState === INTERACTION_STATES.READ) {
      this._gestureStartY ??= startY ?? currentY;
      if ((currentY ?? 0) - this._gestureStartY > 64) this._beginClose();
      return true;
    }
    if (this.inputLocked) return true;
    if (this.aetherCube?.isSelectActive?.()) {
      this.aetherCube.bloomOrbitDrag(deltaX, deltaY);
      return true;
    }
    const changed = this.cameraRig?.onDrag(deltaX, deltaY) || false;
    if (changed) this.phase = "overview";
    return changed;
  }
  onDragEnd() {
    if (this.aetherCube?.isSelectActive?.()) {
      this.aetherCube.endBloomOrbit();
      return;
    }
    this.cameraRig?.onDragEnd();
  }

  onScroll(deltaY) {
    if (this.inputLocked) return true;
    if (this.interactionState === INTERACTION_STATES.READ) return true;
    const changed = this.cameraRig?.onScroll(deltaY) || false;
    this.phase = this.completed ? "tableau" : "overview";
    this._emitTelemetry();
    return changed;
  }

  onPinch(scale, _centerX, _centerY, phase = "move") {
    if (this.interactionState === INTERACTION_STATES.READ && phase === "move" && scale < 0.92)
      return this._beginClose();
    if (this.inputLocked) return true;
    if (this.focusedNode) this._returnOverview();
    if (phase === "start" || !this.pinchBaseDistance)
      this.pinchBaseDistance = this.cameraRig?.targetDistance || 22;
    if (phase === "end") {
      this.pinchBaseDistance = 0;
      return true;
    }
    if (this.cameraRig && Number.isFinite(scale) && scale > 0) {
      this.cameraRig.targetDistance = THREE.MathUtils.clamp(
        this.pinchBaseDistance / scale,
        this.cameraRig.minDistance,
        this.cameraRig.maxDistance,
      );
    }
    return true;
  }

  onKeyDown(key) {
    if (key === "Escape") return this._beginClose();
    if (key === " " || key === "Spacebar") {
      if (this.interactionState === INTERACTION_STATES.FOCUS)
        return this._beginExpand() || true;
      if (this.inputLocked || this.interactionState === INTERACTION_STATES.READ)
        return true;
      return this._scan("keyboard");
    }
    if (this.inputLocked) return true;
    if (key === "Tab") {
      const available = this.nodes.filter(
        (node) => node.visible && !node.visited,
      );
      const index = Math.max(-1, available.indexOf(this.focusedNode));
      return available.length
        ? this._focus(available[(index + 1) % available.length])
        : false;
    }
    if (key === "Enter")
      return this.focusedNode
        ? this.interactionState === INTERACTION_STATES.READ
          ? this._anchorFocused("keyboard")
          : true
        : this._focus(this.aimedNode || this.currentCandidate);
    const dolly =
      key === "w" || key === "W" || key === "ArrowUp"
        ? -90
        : key === "s" || key === "S" || key === "ArrowDown"
          ? 90
          : 0;
    if (dolly) return this.onScroll(dolly);
    const orbit =
      key === "a" || key === "A" || key === "ArrowLeft"
        ? -0.14
        : key === "d" || key === "D" || key === "ArrowRight"
          ? 0.14
          : 0;
    if (orbit) {
      if (this.focusedNode) this._returnOverview();
      this.cameraRig.targetYaw += orbit;
      return true;
    }
    return false;
  }

  announceState() {
    this._emitReady();
    this._emitFocus(this.focusedNode, this._status());
    this._emitTelemetry(true);
  }

  update(deltaTime, elapsedTime) {
    const dt = Math.min(Math.max(deltaTime || 0, 0), 0.05);
    this.stateClock = Math.max(
      0,
      (performance.now() - this.stateStartedAt) / 1000,
    );
    this._environmentFocus +=
      (this._environmentFocusTarget - this._environmentFocus) *
      Math.min(1, dt * 4.8);
    const environmentScale = 0.15 + this._environmentFocus * 0.85;
    this._setEnvironmentFocus(environmentScale);
    const locking = this._updateCubeLock(dt);
    if (!locking && !this.aetherCube?.isSelectActive?.()) this.cameraRig?.update(dt);
    this.stars?.update(dt, elapsedTime);
    this.backdrop?.update(dt, elapsedTime);
    this.web?.update(dt, elapsedTime);
    this.nebulae?.update(dt, elapsedTime);
    this.galaxy?.update(dt, { camera: this.camera });
    this.scanWave?.update(dt);
    this.aetherCube?.update(dt, elapsedTime, this.camera);
    for (const node of this.nodes)
      node.update(dt, { camera: this.camera, elapsed: elapsedTime });

    if (
      this.interactionState === INTERACTION_STATES.FOCUS &&
      this.cameraRig?.state === SPATIAL_CAMERA_STATES.FOCUSED &&
      this.stateClock > 0.05 &&
      !this._focusPromptSent
    ) {
      this._emitFocus(this.focusedNode, "相机已锁定。按空格展开记忆。");
      this._focusPromptSent = true;
    }
    if (
      this.interactionState === INTERACTION_STATES.FOCUS &&
      this._expandQueued &&
      this.cameraRig?.state === SPATIAL_CAMERA_STATES.FOCUSED
    ) {
      this._beginExpand();
    }
    if (
      this.interactionState === INTERACTION_STATES.EXPAND &&
      (this.focusedNode?.unfoldVisual >= 0.999 ||
        this.stateClock >= (this.focusedNode?._unfoldDuration || 0.72) + 0.08)
    ) {
      this.focusedNode?.completeUnfold();
      this._setInteractionState(INTERACTION_STATES.READ);
      this._emitFocus(
        this.focusedNode,
        "照片已清晰显现。按 Enter 锚定记忆，按 Esc 收回。",
      );
    }
    if (
      this.interactionState === INTERACTION_STATES.CLOSE &&
      this.stateClock >= this._activeCloseDuration &&
      this.cameraRig?.state === SPATIAL_CAMERA_STATES.OVERVIEW
    ) {
      this.focusedNode?.completeRetract();
      this._completeClose();
    }

    this.scanStrength = Math.max(0, this.scanStrength - dt * 0.72);
    if (!this.scanStrength && !this.aimedNode && !this.completed) {
      this.web?.setResonance(0);
      if (!this.focusedNode) this.galaxy?.setIntensity(1);
      this.nodes.forEach((node) =>
        node.setFocusIntensity(node === this.focusedNode ? 1 : 0),
      );
    }
    const finalNode = this.nodes.find(
      (node) => node.crystalType === FINAL_TYPE,
    );
    if (finalNode && !finalNode.visited) {
      finalNode.getWorldPosition(this.scratchPosition);
      // 距离阈值加滞后（进 <17、出 >19）+ 可见性平滑过渡，避免聚焦动画期间整体闪现黑屏
      const dist = this.camera.position.distanceTo(this.scratchPosition);
      const threshold =
        this._finalNodeShown === true ? 19 : 17;
      if (dist < threshold) this._finalNodeShown = true;
      else if (dist > threshold + 2) this._finalNodeShown = false;
      const targetVisible = this._finalNodeShown === true;
      const cur = finalNode.userData.visibilityFade ?? (targetVisible ? 1 : 0);
      const next = targetVisible
        ? Math.min(1, cur + dt * 3)
        : Math.max(0, cur - dt * 3);
      finalNode.userData.visibilityFade = next;
      finalNode.visible = next > 0.01;
      finalNode.traverse((o) => {
        if (o.material && "opacity" in o.material && o.material.opacity !== undefined) {
          const base = o.userData.visibilityBase ?? o.material.opacity;
          o.userData.visibilityBase = base;
          o.material.opacity = base * next;
        }
      });
      finalNode.hitTargets.forEach((target) => {
        target.visible = next > 0.01;
      });
    }
    if (!this.focusedNode) {
      const centered = this._raycast(this.centerNdc);
      if (centered && centered !== this.aimedNode)
        this.currentCandidate = centered;
    }
    if (
      this.phase === "intro" &&
      this.cameraRig?.state === SPATIAL_CAMERA_STATES.OVERVIEW
    )
      this.phase = "overview";
    this._emitTelemetry();
  }

  _applyPixelRatio() {
    const limit = this.mobile
      ? Math.max(1, Math.min(window.devicePixelRatio || 1, 1.5))
      : DPR_LIMITS[this.quality];
    const ratio = Math.min(window.devicePixelRatio || 1, limit);
    this.renderer.setPixelRatio(ratio);
    this.stars?.setPixelRatio(ratio);
    this.web?.setPixelRatio(ratio);
    this.galaxy?.setPixelRatio(ratio);
    this.nebulae?.setPixelRatio(ratio);
    this.nodes.forEach((node) => node.setPixelRatio(ratio));
    this._syncEnvironmentViewport();
  }

  _syncEnvironmentViewport() {
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    this.stars?.setViewport(width, height, this.mobile);
    this.web?.setViewport(width, height);
    this.nebulae?.setViewport(width, height);
    this.aetherCube?.setViewport(
      width * this.renderer.getPixelRatio(),
      height * this.renderer.getPixelRatio(),
      this.renderer.getPixelRatio(),
    );
  }

  _applyVisualQuality() {
    this.stars?.setQuality(this.quality, this.mobile);
    this.web?.setQuality(this.quality, this.mobile);
    this.galaxy?.setQuality(this.quality, this.mobile);
    this.nebulae?.setQuality(this.quality, this.mobile);
    this.nodes.forEach((node) => node.setQuality(this.quality));
  }

  onResize(width, height) {
    super.onResize(width, height);
    if (this._composer) {
      this._composer.setSize(width, height);
      this._composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    }
    this.mobile =
      width <= 768 || Boolean(window.matchMedia?.("(pointer: coarse)").matches);
    this._applyPixelRatio();
    this._applyVisualQuality();
    this._syncEnvironmentViewport();
  }

  // ---- Bloom 辉光后期（失败自动降级为直接渲染）----
  async _initBloom() {
    this._composer = null;
    this._bloomPass = null;
    this._postPass = null;
    try {
      // 动态注入 import map，让 examples 模块共享同一 three 实例
      if (!document.querySelector('script[type="importmap"][data-m8]')) {
        const im = document.createElement("script");
        im.type = "importmap";
        im.dataset.m8 = "1";
        im.textContent = JSON.stringify({
          imports: {
            three: "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js",
          },
        });
        document.head.appendChild(im);
      }
      const base = "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/postprocessing";
      const [ec, rp, ub, sp] = await Promise.all([
        import(`${base}/EffectComposer.js`),
        import(`${base}/RenderPass.js`),
        import(`${base}/UnrealBloomPass.js`),
        import(`${base}/ShaderPass.js`),
      ]);
      const width = this.canvas.clientWidth || window.innerWidth;
      const height = this.canvas.clientHeight || window.innerHeight;
      this._composer = new ec.EffectComposer(this.renderer);
      this._composer.addPass(new rp.RenderPass(this.scene, this.camera));
      this._bloomPass = new ub.UnrealBloomPass(
        new THREE.Vector2(width, height),
        0.72, 0.65, 0.98,
      );
      this._composer.addPass(this._bloomPass);
      // 电影后期：色差 + 暗角 + 颗粒（仅展开时启用）
      this._postPass = new sp.ShaderPass(
        new THREE.ShaderMaterial({
          uniforms: {
            tDiffuse: { value: null },
            uTime: { value: 0 },
            uStrength: { value: 1 },
            uVignette: { value: 0.55 },
          },
          vertexShader: POST_FX_VERTEX,
          fragmentShader: POST_FX_FRAGMENT,
        }),
      );
      this._postPass.enabled = false;
      this._composer.addPass(this._postPass);
      this._composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    } catch (error) {
      console.error("[initBloom] fallback to direct render:", error?.message || error);
      this._composer = null;
      this._bloomPass = null;
      this._postPass = null;
    }
  }

  // 展开选择时启用后期（淡入），平时关闭
  _applyPostFx(enabled, elapsedTime) {
    if (!this._postPass) return;
    this._postPass.enabled = Boolean(enabled);
    if (this._postPass.enabled) {
      const u = this._postPass.material.uniforms;
      u.uTime.value = elapsedTime || 0;
      u.uStrength.value = 0.55 + 0.45 * (1 - this._environmentFocus);
      u.uVignette.value = 0.55;
    }
  }

  renderFrame() {
    if (!this.isActive) return;
    const deltaTime = this.clock.getDelta();
    const elapsedTime = this.clock.getElapsedTime();
    try {
      this.update(deltaTime, elapsedTime);
      // 仅展开选择时启用 Bloom + 电影后期（平时直接渲染，保持原始暗背景）
      const select = this.aetherCube?.isSelectActive?.();
      if (this._composer && select) {
        this._bloomPass.strength = 0.72;
        this._environmentFocusTarget = 0.12;
        this._applyPostFx(true, elapsedTime);
        this._composer.render();
      } else {
        this._applyPostFx(false);
        this._environmentFocusTarget = 1;
        this.renderer.render(this.scene, this.camera);
      }
    } catch (error) {
      this._frameErrorCount = (this._frameErrorCount || 0) + 1;
      if (this._frameErrorCount <= 3) console.error("[renderFrame]", error);
    } finally {
      if (this.isActive) {
        this.animationId = requestAnimationFrame(this._renderFrameBound);
      }
    }
  }

  // 手动渲染一帧（展开时走 Bloom + 后期，平时直接渲染）
  renderNow() {
    const select = this.aetherCube?.isSelectActive?.();
    if (this._composer && select) {
      this._bloomPass.strength = 0.72;
      this._environmentFocusTarget = 0.12;
      this._applyPostFx(true, this.clock?.getElapsedTime?.() || 0);
      this._composer.render();
    } else {
      this._applyPostFx(false);
      this._environmentFocusTarget = 1;
      this.renderer.render(this.scene, this.camera);
    }
  }

  onQualityChange(value) {
    this.quality = normalizeQuality(value);
    this.performanceQuality = this.quality;
    this._applyPixelRatio();
    this._applyVisualQuality();
  }

  onPerformanceSample(sample) {
    const fps = Number(
      typeof sample === "number" ? sample : (sample?.fps ?? sample?.averageFps),
    );
    return Number.isFinite(fps);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.telemetryTimer !== null) clearTimeout(this.telemetryTimer);
    this.telemetryTimer = null;
    this.canvas.style.cursor = "";
    this._composer?.dispose();
    this._composer = null;
    this._bloomPass = null;
    this._postPass = null;
    for (const node of this.nodes) node.dispose();
    this.nodes.length = 0;
    this.nodeById.clear();
    this.pickTargets.length = 0;
    this.aetherCube?.dispose();
    this.aetherCube = null;
    for (const module of this.modules) module.dispose();
    this.modules.length = 0;
    this.backdrop =
      this.stars =
      this.web =
      this.galaxy =
      this.nebulae =
      this.scanWave =
        null;
    this.cameraRig = null;
    this.focusedNode = this.focusedCarrier = this.aimedNode = null;
    super.destroy();
  }
}
