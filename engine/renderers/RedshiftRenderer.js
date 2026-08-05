import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
import { CelestialRenderer } from '../core/CelestialRenderer.js';
import { FlightCamera, WARP_MIN, WARP_MAX } from './redshift/FlightCamera.js?v=m9cw3';
import { getQualityBudget, normalizeQuality } from './darkMatter/qualityBudgets.js';
import { buildWebTopology, createCosmicWeb } from './redshift/cosmicWeb.js?v=m9cw3';
import { createRecessionGalaxies } from './redshift/recessionGalaxies.js?v=m9cw3';
import { createRedshiftPlanets } from './redshift/redshiftPlanets.js?v=m9cw3';
import { createMemoryNodes, NODE_KINDS } from './redshift/memoryNodes.js?v=m9cw3';
import { createSpectralSharpen } from './redshift/spectralSharpen.js?v=m9cw3';
import { createMemorySphere } from './redshift/memorySphere.js?v=m9cw3';
import { createWarpOverlay } from './redshift/warpOverlay.js?v=m9cw3';

// Bump when engine/shaders/*.glsl changes, so browsers don't serve a stale include.
const SHADER_REVISION = 'web-1';
const TELEMETRY_INTERVAL = 1000 / 15;
const DPR_LIMITS = Object.freeze({ high: 2, medium: 1.5, low: 1.25 });
const clamp01 = value => Math.max(0, Math.min(1, Number(value) || 0));

// Depth label follows radial distance from the cluster core out to the web rim.
const DEPTH_LABELS = Object.freeze([
  { d: 0, label: '星系团核心 · 炽热节点' },
  { d: 900, label: '内网 · 蓝白丝线' },
  { d: 2600, label: '中网 · 黄金退行' },
  { d: 5200, label: '外网 · 深红余烬' },
  { d: 8200, label: '网际黑暗 · 孤丝末端' }
]);

function depthLabelFor(distance) {
  let label = DEPTH_LABELS[0].label;
  for (const entry of DEPTH_LABELS) {
    if (distance >= entry.d) label = entry.label;
  }
  return label;
}

// Palette stops matching the web: orange-gold core -> pink-violet -> indigo -> deep red rim.
function webCss(t) {
  const stops = [
    [1.0, 0.55, 0.18],
    [1.0, 0.78, 0.34],
    [0.85, 0.45, 0.78],
    [0.36, 0.34, 0.82],
    [0.72, 0.20, 0.24]
  ];
  const x = clamp01(t) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const u = x - i;
  const a = stops[i];
  const b = stops[i + 1];
  const hex = v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0');
  return `#${hex(a[0] + (b[0] - a[0]) * u)}${hex(a[1] + (b[1] - a[1]) * u)}${hex(a[2] + (b[2] - a[2]) * u)}`;
}

export class RedshiftRenderer extends CelestialRenderer {
  constructor(canvas, data, options = {}) {
    super(canvas, data, { ...options, antialias: options.antialias !== false });
    this.memoryId = data.id;
    this.quality = normalizeQuality(options.quality);
    this.mobile = false;
    this.reducedMotion = false;
    this.destroyed = false;
    this.rsParams = data.physicsParams?.redshift || {};
    this.spectralData = data.media?.spectralMemories || [];
    this.modules = [];
    this.web = null;
    this.galaxies = null;
    this.planets = null;
    this.nodes = null;
    this.sharpen = null;
    this.sphere = null;
    this.warpFx = null;
    this.flightCamera = null;
    this.phase = 'explore';
    this.lastTelemetryAt = -Infinity;
    this.telemetryTimer = null;
    this._tick = 0;
    this.animTime = 0;
    this.flightKeys = new Set();
    this.spaceHeld = false;
    this.joystickForward = 0;
    this.joystickStrafe = 0;
    this.revealedCount = 0;
    this._revealedIds = new Set();
    this._lastDepthLabel = '';
    this._lastVibrateAt = 0;
    this._photoTextures = [];
    this._nearestNodeDist = Infinity;
  }

  async _loadShader(name) {
    const url = new URL(`../shaders/${name}`, import.meta.url);
    // Cache-bust: the shader prelude gains new helpers (cm_webPalette etc.) alongside
    // renderer rewrites, and a stale cached common.glsl breaks program compilation.
    url.searchParams.set('v', SHADER_REVISION);
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) {
      throw new Error(`Failed to load shader ${name}: ${response.status} ${response.statusText}`);
    }
    return response.text();
  }

  async init() {
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    this.mobile = width <= 768 || Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    this.reducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.fov = 55;
    this.camera.near = 0.5;
    this.camera.far = 60000;
    this.camera.updateProjectionMatrix();
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Cinematic tonemapping, high exposure for the hot core. No post-process blur anywhere.
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // Additive layers (web ribbons + galaxies + nodes) stack quickly; keep exposure
    // below 1.0 so highlights never clip to flat white and eat the redshift colours.
    this.renderer.toneMappingExposure = 0.82;
    this.scene.background = new THREE.Color(0x03030a);
    this._applyPixelRatio();

    const commonPrefix = await this._loadShader('common.glsl');
    const budget = this.budget;

    // Shared deterministic topology: every layer hangs off the same filaments.
    this.topology = buildWebTopology({
      filamentCount: budget.webFilaments,
      seed: 20240805
    });

    this.web = createCosmicWeb({
      topology: this.topology,
      commonPrefix,
      segments: budget.filamentSegments,
      minFilamentPixels: this.mobile ? 16 : 22
    });
    this.galaxies = createRecessionGalaxies({
      topology: this.topology,
      commonPrefix,
      capacity: budget.recessionGalaxies
    });
    this.planets = createRedshiftPlanets({
      commonPrefix,
      count: this.mobile ? 2 : 3
    });
    this.nodes = createMemoryNodes({
      topology: this.topology,
      commonPrefix,
      memories: this.spectralData
    });
    this.sharpen = createSpectralSharpen({
      commonPrefix,
      memories: this.spectralData,
      reducedMotion: this.reducedMotion
    });
    this.sphere = createMemorySphere({ commonPrefix });
    this.warpFx = createWarpOverlay({ commonPrefix });

    this.modules = [this.web, this.galaxies, this.planets, this.nodes, this.sharpen, this.sphere, this.warpFx];
    for (const module of this.modules) this.scene.add(module.object3D);

    this.sharpen.setPixelRatio(this.renderer.getPixelRatio());
    this.sharpen.setViewport(width, height);
    this.web.setViewHeight(height);

    // Start just off the core so the user is standing on an erupting node.
    this.flightCamera = new FlightCamera(this.camera, {
      // Stand off the burning core so the whole web reads: filaments, secondary
      // nodes and the recession field are all visible instead of a white blowout.
      // Start outside every memory node's unlock radius, otherwise a node
      // auto-reveals on mount and the player gets a free memory.
      position: new THREE.Vector3(-500, 250, 1900),
      yaw: Math.PI - 0.256,
      pitch: -0.126,
      reducedMotion: this.reducedMotion
    });
    this.flightCamera.update(0.016);

    this.bindEvent(window, 'keydown', event => this._onKeyDownInternal(event));
    this.bindEvent(window, 'keyup', event => this._onKeyUpInternal(event));
    this.bindEvent(window, 'spatialMemoryReturnOverview', event => {
      const detail = event.detail || {};
      if (detail.memoryId && detail.memoryId !== this.memoryId) return;
      if (this._dismiss()) event.preventDefault?.();
    });

    this._emitReady();
    this._emitDepth(true);
    this._emitTelemetry(true);
  }

  get budget() {
    if (!this._budget) this._budget = getQualityBudget(this.quality, this.mobile);
    return this._budget;
  }

  _applyPixelRatio() {
    const limit = this.mobile
      ? Math.max(1, Math.min(window.devicePixelRatio || 1, 2))
      : DPR_LIMITS[this.quality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, limit));
  }

  // ---------- events ----------

  _emitStatus(status = '') {
    if (!status) return;
    window.dispatchEvent(new CustomEvent('redshiftStatus', { detail: { status } }));
  }

  _emitReady() {
    window.dispatchEvent(new CustomEvent('redshiftReady', {
      detail: {
        memoryId: this.memoryId,
        version: 3,
        spectralCount: this.spectralData.length,
        peculiarCount: this.spectralData.length,
        nodeCount: this.nodes?.nodes?.length || 0,
        drawCallExpectation: this.modules.reduce((sum, m) => sum + (m.drawCalls || 0), 0)
      }
    }));
  }

  _emitDepth(force = false) {
    if (this.destroyed) return;
    const distance = this.camera.position.length();
    const t = clamp01(distance / 9000);
    const label = depthLabelFor(distance);
    if (!force && label === this._lastDepthLabel && Math.abs((this._lastT ?? -1) - t) < 0.004) return;
    this._lastDepthLabel = label;
    this._lastT = t;
    window.dispatchEvent(new CustomEvent('redshiftChange', {
      detail: {
        t,
        z: this.galaxies ? this.galaxies.hubbleAt(distance) : 0,
        label,
        color: webCss(t),
        warp: this.flightCamera?.warp ?? 1,
        jumping: Boolean(this.flightCamera?.jumping)
      }
    }));
  }

  _emitTelemetry(force = false) {
    if (this.destroyed) return;
    const now = performance.now();
    const wait = TELEMETRY_INTERVAL - (now - this.lastTelemetryAt);
    if (wait > 0) {
      if (force && this.telemetryTimer === null) {
        this.telemetryTimer = setTimeout(() => {
          this.telemetryTimer = null;
          this._emitTelemetry(true);
        }, wait);
      }
      return;
    }
    this.lastTelemetryAt = now;
    window.dispatchEvent(new CustomEvent('redshiftTelemetry', {
      detail: {
        memoryId: this.memoryId,
        sceneType: 'redshift',
        phase: this.phase,
        t: this._lastT ?? 0,
        capturedCount: this.revealedCount,
        totalPeculiar: this.spectralData.length,
        status: this._status(),
        warp: this.flightCamera?.warp ?? 1,
        timestamp: Date.now()
      }
    }));
  }

  _status() {
    if (this.sphere?.isOpen?.()) return '你被五段记忆的球面包围。';
    if (this.sharpen?.isActive?.()) return '光谱框已开启：微调方向让吸收线对齐。';
    return `记忆节点 ${this.revealedCount} / ${this.spectralData.length}`;
  }

  _memoryDetail(memory = null) {
    const data = memory || {};
    return {
      memoryId: this.memoryId,
      id: data.id || null,
      title: data.title || '',
      prologue: data.prologue || '',
      body: data.body || '',
      caption: data.caption || '',
      ageLabel: data.ageLabel || '',
      energyColor: data.energyColor || '#ffffff'
    };
  }

  // Called by spectralSharpen when a node's absorption lines fully align.
  _onNodeRevealed(node, memory, texture) {
    if (!node || !memory) return;
    if (this._revealedIds.has(memory.id)) return;
    this._revealedIds.add(memory.id);
    this.revealedCount = this._revealedIds.size;
    if (texture) this._photoTextures[node.memoryIndex ?? this._photoTextures.length] = texture;

    const detail = { ...this._memoryDetail(memory), revealed: true };
    window.dispatchEvent(new CustomEvent('spectralRevealed', { detail }));
    window.dispatchEvent(new CustomEvent('spectralExpanded', { detail }));
    this._emitStatus(`吸收线完全对齐：「${memory.title}」从节点中心生长而出。`);
    if (navigator.vibrate) navigator.vibrate(200);

    // After 4 nodes, light every filament tip as a guide toward the dying halo.
    if (this.revealedCount >= 4) {
      this.nodes?.setGuide(1);
      this._emitStatus('四段记忆已解锁——所有丝线末端亮起指引光，飞向宇宙网最远处的暗物质晕。');
    }

    // The 5th (dark halo) opens the enclosing photo sphere.
    if (node.kind === NODE_KINDS.HALO || this.revealedCount >= this.spectralData.length) {
      this.sphere?.setPhotos(this._photoTextures.filter(Boolean));
      this.sphere?.enter(node.position);
      this.phase = 'sphere';
      window.dispatchEvent(new CustomEvent('singularityStarted', { detail }));
      window.dispatchEvent(new CustomEvent('counterflowGenerated', { detail }));
      this._emitStatus('暗晕裂开一道缝隙——你飞入其中，五张照片构成的球面缓缓旋转，将你包围。');
      if (navigator.vibrate) navigator.vibrate([40, 60, 120]);
    }
  }

  _onSharpenFeedback(kind) {
    const now = performance.now();
    if (now - this._lastVibrateAt < 120) return;
    this._lastVibrateAt = now;
    if (kind === 'coarse') {
      if (navigator.vibrate) navigator.vibrate(50);
      this._emitStatus('节点已进入光谱框：吸收线出现，继续微调至完全对齐。');
    }
  }

  // ---------- input ----------

  onScroll(deltaY, deltaX = 0, shift = false) {
    const delta = Math.abs(deltaY) >= Math.abs(deltaX) ? deltaY : deltaX;
    if (!delta) return false;
    if (shift) {
      // shift+wheel keeps the telescope zoom
      this.flightCamera?.zoomBy(Math.exp(-delta * 0.0012));
      return true;
    }
    // wheel = variable warp 1-10x
    const warp = this.flightCamera?.adjustWarp(-delta * 0.004) ?? 1;
    this._emitStatus(`曲速 ×${warp.toFixed(1)} 光速`);
    this._emitDepth(true);
    return true;
  }

  onDragStart(x, y) {
    this.flightCamera?.onDragStart();
    return true;
  }

  onDrag(deltaX, deltaY) {
    this.flightCamera?.onDrag(deltaX, deltaY);
    return true;
  }

  onDragEnd() {
    this.flightCamera?.onDragEnd();
  }

  onTap() {
    return false;
  }

  onLongPress() {
    // mobile: long press toggles the spectral frame
    if (this.sharpen?.isActive?.()) {
      this.spaceHeld = false;
      this.sharpen.deactivate();
      this._emitStatus('光谱框已关闭。');
    } else {
      this.spaceHeld = true;
      this.sharpen?.activate();
      this._emitStatus('光谱框开启：让节点居中，吸收线会逐渐锐化。');
      if (navigator.vibrate) navigator.vibrate(15);
    }
    return true;
  }

  onPinch(scale, _cx, _cy, phase = 'move', centerYDelta = 0) {
    if (phase === 'start') this._pinchScale = 1;
    // two-finger vertical = warp 1-10x
    if (Math.abs(centerYDelta || 0) > 4) {
      const warp = this.flightCamera?.adjustWarp(-centerYDelta * 0.03) ?? 1;
      this._emitStatus(`曲速 ×${warp.toFixed(1)} 光速`);
      return true;
    }
    // pinch = telescope zoom
    if (Number.isFinite(scale) && scale > 0) {
      const prev = this._pinchScale || 1;
      this.flightCamera?.zoomBy(scale / prev);
      this._pinchScale = scale;
    }
    if (phase === 'end') this._pinchScale = 1;
    return true;
  }

  onKeyDown(key, event = null) {
    return this._onKeyDownInternal(event || { key, preventDefault() {} }, true);
  }

  onKeyUp(key, event = null) {
    return this._onKeyUpInternal(event || { key, preventDefault() {} }, true);
  }

  _onKeyDownInternal(event, fromRouter = false) {
    const key = event?.key;
    if (!key) return false;

    if (key === ' ' || key === 'Spacebar') {
      event.preventDefault?.();
      if (!this.spaceHeld) {
        this.spaceHeld = true;
        this.sharpen?.activate();
        this._emitStatus('光谱框开启：微调 WASD 让节点居中，吸收线会逐渐锐化。');
      }
      return true;
    }

    if (key === 'Shift') {
      this.flightCamera?.setJumping(true);
      this.warpFx?.setActive(true);
      this._emitStatus('跃迁模式：×50 光速，视野边缘出现多普勒压缩。');
      return true;
    }

    const flight = ['w', 'W', 's', 'S', 'a', 'A', 'd', 'D', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
    if (flight.includes(key)) {
      this.flightKeys.add(key.length === 1 ? key.toLowerCase() : key);
      event.preventDefault?.();
      return true;
    }

    if (key === '+' || key === '=' ) { this.flightCamera?.zoomBy(1.2); return true; }
    if (key === '-' || key === '_') { this.flightCamera?.zoomBy(1 / 1.2); return true; }
    if (key === '0') { this.flightCamera?.resetZoom(); return true; }
    if (key === 'Escape') return this._dismiss();
    return false;
  }

  _onKeyUpInternal(event) {
    const key = event?.key;
    if (!key) return false;
    if (key === ' ' || key === 'Spacebar') {
      if (!this.spaceHeld) return false;
      this.spaceHeld = false;
      this.sharpen?.deactivate();
      this._emitStatus('光谱框关闭，照片保持显影。');
      return true;
    }
    if (key === 'Shift') {
      this.flightCamera?.setJumping(false);
      this.warpFx?.setActive(false);
      return true;
    }
    this.flightKeys.delete(key.length === 1 ? key.toLowerCase() : key);
    return false;
  }

  _dismiss() {
    if (this.sphere?.isOpen?.()) {
      this.sphere.exit?.();
      this.phase = 'explore';
      this._emitStatus('球面记忆收拢，回到宇宙网。');
      return true;
    }
    if (this.sharpen?.dismiss?.()) {
      this.spaceHeld = false;
      this.phase = 'explore';
      this._emitStatus('照片收缩回节点，节点愈合。');
      return true;
    }
    return false;
  }

  _flightInput() {
    let forward = 0;
    let right = 0;
    const k = this.flightKeys;
    if (k.has('w') || k.has('ArrowUp')) forward += 1;
    if (k.has('s') || k.has('ArrowDown')) forward -= 1;
    if (k.has('a') || k.has('ArrowLeft')) right -= 1;
    if (k.has('d') || k.has('ArrowRight')) right += 1;
    if (Math.abs(this.joystickForward) > 0.08) forward = this.joystickForward;
    if (Math.abs(this.joystickStrafe) > 0.08) right = this.joystickStrafe;
    return { forward, right };
  }

  // Mobile joystick (left half) drives flight direction.
  swimFromJoystick(normalizedY, normalizedX = 0) {
    this.joystickForward = Number.isFinite(normalizedY) ? Math.max(-1, Math.min(1, normalizedY)) : 0;
    this.joystickStrafe = Number.isFinite(normalizedX) ? Math.max(-1, Math.min(1, normalizedX)) : 0;
  }

  setWarp(value) {
    return this.flightCamera?.setWarp(value) ?? 1;
  }

  zoomBy(factor) {
    return this.flightCamera?.zoomBy(Number(factor) || 1) ?? false;
  }

  resetZoom() {
    return this.flightCamera?.resetZoom() ?? false;
  }

  // ---------- frame ----------

  update(deltaTime) {
    const dt = Math.min(Math.max(deltaTime || 0, 0), 0.05);
    this.animTime += dt;
    const time = this.animTime;

    const input = this._flightInput();
    // auto-slow near a memory node so the user can settle into the spectral frame
    let boost = 1;
    if (this._nearestNodeDist < 520) boost = 0.34;
    if (this.sharpen?.isActive?.()) boost = Math.min(boost, 0.22);
    this.flightCamera?.setThrust(input.forward, input.right, boost);
    this.flightCamera?.update(dt);

    this.web?.update(dt, time, this.camera);
    this.galaxies?.update(dt, time, this.camera);
    this.planets?.update(dt, time);

    this._nearestNodeDist = Infinity;
    this.nodes?.update(dt, time, this.camera, (node, progress, justRevealed) => {
      if (justRevealed) this._onProximityUnlock(node);
    });
    if (this.nodes?.nodes) {
      for (const node of this.nodes.nodes) {
        const d = node.position.distanceTo(this.camera.position);
        if (d < this._nearestNodeDist) this._nearestNodeDist = d;
      }
    }

    this.sharpen?.update(
      dt, time, this.camera, this.nodes?.nodes || [],
      (node, memory, texture) => this._onNodeRevealed(node, memory, texture),
      kind => this._onSharpenFeedback(kind)
    );
    this.sphere?.update(dt, time);
    this.warpFx?.update(dt, time, this.camera);

    this._tick++;
    if (this._tick % 6 === 0) {
      this._emitDepth();
      this._emitTelemetry();
    }
  }

  // Proximity-based unlock paths (quad realign, ring collapse, octa lighting, helix intercept).
  _onProximityUnlock(node) {
    const memory = this.spectralData[node.memoryIndex];
    if (!memory) return;
    this._emitStatus(`节点响应：「${memory.title}」——按住空格开启光谱框，让吸收线对齐以显影照片。`);
    if (navigator.vibrate) navigator.vibrate(50);
  }

  onResize(width, height) {
    super.onResize(width, height);
    this.mobile = width <= 768 || Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    this._applyPixelRatio();
    this.sharpen?.setViewport(width, height);
    this.sharpen?.setPixelRatio(this.renderer.getPixelRatio());
    this.web?.setViewHeight(height);
  }

  onQualityChange(value) {
    this.quality = normalizeQuality(value);
    this._budget = null;
    this._applyPixelRatio();
    this.sharpen?.setPixelRatio(this.renderer.getPixelRatio());
  }

  onPerformanceSample(sample) {
    const fps = Number(typeof sample === 'number' ? sample : (sample?.fps ?? sample?.averageFps));
    return Number.isFinite(fps);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.telemetryTimer !== null) clearTimeout(this.telemetryTimer);
    this.telemetryTimer = null;
    for (const module of this.modules) module.dispose?.();
    this.modules.length = 0;
    for (const tex of this._photoTextures) tex?.dispose?.();
    this._photoTextures.length = 0;
    this.web = this.galaxies = this.planets = this.nodes = null;
    this.sharpen = this.sphere = this.warpFx = null;
    this.flightCamera = null;
    super.destroy();
  }
}

export { WARP_MIN, WARP_MAX };
