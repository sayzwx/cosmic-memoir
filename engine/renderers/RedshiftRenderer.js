import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
import { CelestialRenderer } from '../core/CelestialRenderer.js';
import { FlightCamera, WARP_MIN, WARP_MAX } from './redshift/FlightCamera.js?v=m9cw9';
import { getQualityBudget, normalizeQuality } from './darkMatter/qualityBudgets.js';
import { buildWebTopology, createCosmicWeb } from './redshift/cosmicWeb.js?v=m9cw6';
import { createCosmicCore } from './redshift/cosmicCore.js?v=m9cw6';
import { createParticleGalaxies } from './redshift/particleGalaxies.js?v=m9cw5';
import { createRedshiftPlanets } from './redshift/redshiftPlanets.js?v=m9cw5';
import { createMemoryNodes, NODE_KINDS } from './redshift/memoryNodes.js?v=m9cw13';
import { createSpectralSharpen } from './redshift/spectralSharpen.js?v=m9cw11';
import { createMemorySphere } from './redshift/memorySphere.js?v=m9cw10';
import { createPhotoSequence } from './redshift/photoSequence.js?v=m9cw1';
import { createWarpOverlay } from './redshift/warpOverlay.js?v=m9cw5';
import { createNebulaBackdrop } from './redshift/nebulaBackdrop.js?v=m9nb14';

// Bump when engine/shaders/*.glsl changes, so browsers don't serve a stale include.
const SHADER_REVISION = 'web-1';
// AetherCube 共享魔方模块版本：与主窗口统一 bump（同 M8 的 CUBE_MODULE_VERSION 约定），
// 动态 import 加 ?v= 做缓存控制，避免浏览器命中旧缓存导致接口不一致。
const CUBE_MODULE_VERSION = 'm8-v7-06';
// 魔方挂载位置与尺寸：M9 世界尺度大（相机起点 (-500,250,1900) 看向原点核心），
// 魔方放在核心与相机之间偏上，位于相机起始视野内、不遮挡交互主体。
// size=32 时壳几何视觉直径约 2.14*32 ≈ 68；点击后相机 focusOn 拉到 ~256 处，
// 占屏高约 1/4（fov 55° 下 2*256*tan(27.5°)≈267），展开选择时正好铺满视野。
const AETHER_CUBE_POSITION = Object.freeze([0, 120, 900]);
const AETHER_CUBE_SIZE = 32;
const TELEMETRY_INTERVAL = 1000 / 15;
const DPR_LIMITS = Object.freeze({ high: 2, medium: 1.5, low: 1.25 });
const clamp01 = value => Math.max(0, Math.min(1, Number(value) || 0));
const WEB_CORE_FREE_RADIUS = 2200;
const WEB_CORRIDOR_RADIUS = 1800;
const WEB_SAMPLE_SPACING = 700;

// Depth label follows radial distance from the cluster core out to the web rim.
const DEPTH_LABELS = Object.freeze([
  { d: 0, label: '星系团核心 · 炽热节点' },
  { d: 900, label: '内网 · 年轻星系' },
  { d: 2600, label: '中网 · 退行金黄' },
  { d: 5200, label: '外网 · 红移深红' },
  { d: 8200, label: '网际黑暗 · 孤丝末端' }
]);

// Redshift estimate from sight distance: z = 0 at the core, ~2.7 at the web rim.
function redshiftAt(distance) {
  return clamp01(distance / 9000) * 2.6 + 0.12;
}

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
    this.core = null;
    this.galaxies = null;
    this.planets = null;
    this.nodes = null;
    this.sharpen = null;
    this.sphere = null;
    this.photos = null;
    this.warpFx = null;
    this.backdrop = null;
    this.flightCamera = null;
    this.aetherCube = null;
    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this._cubeHitProj = new THREE.Vector3();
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
    this._webBoundaryPoint = new THREE.Vector3();
    this._webBoundaryOffset = new THREE.Vector3();
    this._webOuterRadius = 0;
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
    // Far must cover the far side of the world-fixed backdrop sphere from the
    // farthest reachable camera position: webOuterRadius + backdropRadius.
    // Otherwise the sphere's back hemisphere gets clipped past `far` and the
    // clear color shows through as a black hole when looking back toward the core.
    this.camera.far = 90000;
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
    // The M9 spec fixes the web at 10 tubular filaments (8-12 range).
    this.topology = buildWebTopology({
      filamentCount: 10,
      seed: 20240805
    });
    this._webOuterRadius = Math.max(...this.topology.filaments.map(filament => filament.length)) + WEB_CORRIDOR_RADIUS;

    this.web = createCosmicWeb({
      topology: this.topology,
      commonPrefix,
      quality: this.quality
    });
    // Volumetric layered core: photosphere + transition shell + golden halo + jets.
    this.core = createCosmicCore({
      commonPrefix,
      quality: this.quality
    });
    this.galaxies = createParticleGalaxies({
      topology: this.topology,
      commonPrefix,
      quality: this.quality
    });
    this.planets = createRedshiftPlanets({
      commonPrefix,
      count: this.mobile ? 2 : 3
    });
    this.nodes = createMemoryNodes({
      topology: this.topology,
      commonPrefix,
      memories: this.spectralData,
      quality: this.quality
    });
    this.sharpen = createSpectralSharpen({
      commonPrefix,
      memories: this.spectralData,
      reducedMotion: this.reducedMotion
    });
    this.sphere = createMemorySphere({ commonPrefix });
    this.photos = createPhotoSequence({ memories: this.spectralData });
    this.warpFx = createWarpOverlay({ commonPrefix });
    // Backdrop animation is the chapter's ambient life; keep it moving even when
    // the OS prefers reduced motion (camera/UI transitions still respect it).
    this.backdrop = createNebulaBackdrop({
      commonPrefix,
      quality: this.quality,
      mobile: this.mobile,
      reducedMotion: false
    });

    this.modules = [this.web, this.core, this.galaxies, this.planets, this.nodes, this.sharpen, this.sphere, this.photos, this.warpFx, this.backdrop];
    for (const module of this.modules) this.scene.add(module.object3D);

    // 宇宙魔方：章节选择入口（复用 M8 共享魔方组件，动态 import + 版本号防缓存）。
    // 挂在核心（原点）与相机起始点之间偏上，宇宙网中的"航路方碑"。
    const { createCosmicAetherCube } = await import(`./darkMatter/CosmicAetherCube.js?v=${CUBE_MODULE_VERSION}`);
    this.aetherCube = createCosmicAetherCube({
      position: [...AETHER_CUBE_POSITION],
      size: AETHER_CUBE_SIZE,
      expandScale: 1.2,
      mobile: this.mobile,
      reducedMotion: this.reducedMotion,
      pixelRatio: this.renderer.getPixelRatio(),
      viewportWidth: (this.canvas.clientWidth || window.innerWidth) * this.renderer.getPixelRatio(),
      viewportHeight: (this.canvas.clientHeight || window.innerHeight) * this.renderer.getPixelRatio()
    });
    this.scene.add(this.aetherCube.object3D);

    this.sharpen.setPixelRatio(this.renderer.getPixelRatio());
    this.sharpen.setViewport(width, height);
    this.web.setPixelRatio(this.renderer.getPixelRatio());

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
    // 魔方章节选择展开时：悬停晶体球 → 浮现章节名（与 M8 一致）
    this.bindEvent(this.canvas, 'pointermove', (event) => {
      if (this.aetherCube?.isSelectActive?.() && this._setNdc(event.clientX, event.clientY)) {
        this.raycaster.setFromCamera(this.ndc, this.camera);
        const hits = this.raycaster.intersectObjects(this.aetherCube.getSelectTargets(), false);
        this.aetherCube.setBloomHover(hits.length > 0 ? hits[0].object.userData.faceIndex : -1);
      }
    });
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
        version: 4,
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
        z: redshiftAt(distance),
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
    // Keep photos indexed by memoryIndex: the sphere maps panel i -> memory i.
    // Only real textures may reach a sampler2D uniform (a stray number makes
    // three's WebGLTextures use it as a WeakMap key and throw mid-render).
    if (texture?.isTexture) {
      const slot = Number.isInteger(node.memoryIndex) ? node.memoryIndex : this._photoTextures.length;
      this._photoTextures[slot] = texture;
    }

    const detail = { ...this._memoryDetail(memory), revealed: true };
    window.dispatchEvent(new CustomEvent('spectralRevealed', { detail }));
    window.dispatchEvent(new CustomEvent('spectralExpanded', { detail }));
    this._emitStatus(`吸收线完全对齐：「${memory.title}」从节点中心生长而出。`);
    if (navigator.vibrate) navigator.vibrate(200);

    // Photo extraction now fans out the multi-photo wall ("将这几个展开").
    // The final dark-halo reveal skips it: the enclosing photo sphere is the finale.
    if (node.kind !== NODE_KINDS.HALO) {
      this.photos?.open(node, node.memoryIndex, this.animTime);
    }

    // After 4 nodes, light every filament tip as a guide toward the dying halo.
    if (this.revealedCount >= 4) {
      this.nodes?.setGuide(1);
      this._emitStatus('四段记忆已解锁——所有丝线末端亮起指引光，飞向宇宙网最远处的暗物质晕。');
    }

    // The 5th (dark halo) opens the enclosing photo sphere.
    if (node.kind === NODE_KINDS.HALO || this.revealedCount >= this.spectralData.length) {
      // Pass the index-aligned array (holes included) so panel i keeps memory i.
      this.sphere?.setPhotos(this._photoTextures);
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
    // 魔方章节选择展开时：STABLE 后相机环绕核心轨道，拖动转发给魔方转动视角（不再冻结）
    if (this.aetherCube?.isSelectActive?.()) {
      this.aetherCube.beginBloomOrbit();
      return true;
    }
    this.flightCamera?.onDragStart();
    return true;
  }

  onDrag(deltaX, deltaY) {
    if (this.aetherCube?.isSelectActive?.()) {
      this.aetherCube.bloomOrbitDrag(deltaX, deltaY);
      return true;
    }
    this.flightCamera?.onDrag(deltaX, deltaY);
    return true;
  }

  onDragEnd() {
    if (this.aetherCube?.isSelectActive?.()) {
      this.aetherCube.endBloomOrbit();
      return;
    }
    this.flightCamera?.onDragEnd();
  }

  // 屏幕 client 坐标 → 归一化设备坐标（NDC），供魔方 raycast 使用。
  // 魔方命中与 raycast 都用它（M8 同款约定），比裸 client 坐标更抗 canvas 偏移。
  _setNdc(x, y) {
    const rect = this.canvas?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return false;
    this.ndc.set(
      ((x - rect.left) / rect.width) * 2 - 1,
      -((y - rect.top) / rect.height) * 2 + 1
    );
    return true;
  }

  // 魔方选中面完成黑洞吸入动画后的回调：M9 位于 chapterIndex 1（离别），
  // 点到自己所在章节不跳转（避免无意义重载），其余章节派发共享切章事件
  // （js/app.js 监听 aetherCubeChapterSelected → triggerJumpToChapter → goToChapter）。
  _onCubeChapterPicked(idx) {
    const current = Number(this.data?.meta?.chapterIndex);
    if (Number.isFinite(current) && Number(idx) === current) {
      this._emitStatus('当前就在此章节，无需跳转。');
      return;
    }
    window.dispatchEvent(new CustomEvent('aetherCubeChapterSelected', {
      detail: { chapterIndex: Number(idx) }
    }));
  }

  onTap(x, y) {
    const width = this.canvas?.clientWidth || window.innerWidth;
    const height = this.canvas?.clientHeight || window.innerHeight;

    // 0) 宇宙魔方优先（参考 M8 交互写法）：展开选择中直接拦截其余 onTap 逻辑；
    //    未展开时命中魔方 → 相机拉近 + 展开章节选择。
    if (this.aetherCube) {
      if (this.aetherCube.isSelectActive?.() && !this.aetherCube.isTransitioning?.() && this._setNdc(x, y)) {
        this.raycaster.setFromCamera(this.ndc, this.camera);
        const selHits = this.raycaster.intersectObjects(this.aetherCube.getSelectTargets(), false);
        if (selHits.length > 0) {
          // 命中选择块 → 黑洞吸入动画完成后 onPick 切章（pickChapter 内部走 FLY→SWALLOW→cb）
          const idx = selHits[0].object.userData.faceIndex ?? selHits[0].object.userData.chapterIndex;
          this.aetherCube.pickChapter(idx);
          return true;
        }
        // 兜底：屏幕投影距离判定（飞行漂移时 raycast 可能落空，避免误判点空白）
        if (!this.mobile) {
          const W = this.canvas?.clientWidth || window.innerWidth;
          const H = this.canvas?.clientHeight || window.innerHeight;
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
        this._emitStatus('章节选择收拢，回到宇宙网。');
        return true;
      }
      if (this.aetherCube.isInteractive?.() && this._setNdc(x, y)) {
        this.raycaster.setFromCamera(this.ndc, this.camera);
        let hit = this.raycaster.intersectObject(this.aetherCube.hitMesh, false).length > 0;
        // 兜底：屏幕投影距离判定（相机飞行时 raycast 可能落空）
        if (!hit && this.aetherCube.hitMesh) {
          const wp = this._cubeHitProj.setFromMatrixPosition(this.aetherCube.hitMesh.matrixWorld);
          wp.project(this.camera);
          if (wp.z < 1) {
            const W = this.canvas?.clientWidth || window.innerWidth;
            const H = this.canvas?.clientHeight || window.innerHeight;
            const sx = (wp.x * 0.5 + 0.5) * W;
            const sy = (-wp.y * 0.5 + 0.5) * H;
            hit = Math.hypot(sx - x, sy - y) < 110;
          }
        }
        if (hit) {
          // M9 世界尺度大：点击后先把相机平滑拉近魔方（focus 飞行与展开动画并行，
          // 展开完成时六面正好铺满视野，无需复杂相机锁定），再触发章节选择。
          this.flightCamera?.focusOn(this.aetherCube.object3D.position, {
            dist: Math.max(220, AETHER_CUBE_SIZE * 8),
            duration: this.reducedMotion ? 0.7 : 0.9
          });
          this.aetherCube.openChapterSelect((idx) => this._onCubeChapterPicked(idx));
          if (navigator.vibrate) navigator.vibrate(30);
          return true;
        }
      }
    }

    // 1) photo wall open: click a card to enlarge / restore, click outside to fold it away
    if (this.photos?.isOpen?.()) {
      const hit = this.photos.hitTest(x, y, this.camera, width, height);
      if (hit >= 0) {
        this.photos.setEnlarged(hit);
        const memory = this.spectralData[this.photos.enlargedIndex?.()];
        if (memory) this._emitStatus(`「${memory.title}」已放大，再点一次收回。`);
        if (navigator.vibrate) navigator.vibrate(15);
      } else {
        this.photos.close();
        this.nodes?.setHighlight?.(null);
        this._emitStatus('照片墙收拢，回到宇宙网。');
      }
      return true;
    }

    // 2) the memory sphere is its own mode
    if (this.sphere?.isOpen?.()) return false;

    // 3) click a crystal: focus the camera onto it and take the photo out.
    //    Hit test uses a screen-projection distance threshold (generous, no
    //    strict 3D raycast) so aiming + clicking feels forgiving.
    const hitNode = this._nodeAtScreen(x, y, width, height);
    if (hitNode) {
      this._takePhoto(hitNode);
      return true;
    }
    return false;
  }

  // Project every crystal to screen space; return the one closest to the click
  // within a distance-scaled pixel radius (the node's own apparent size).
  _nodeAtScreen(x, y, width, height) {
    const nodes = this.nodes?.nodes;
    if (!nodes?.length) return null;
    this.camera.updateMatrixWorld(true);
    const fovScale = (height * 0.5) / Math.max(0.001, Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)));
    let best = null;
    let bestDist = Infinity;
    for (const node of nodes) {
      const toNode = this._tmpVecA || (this._tmpVecA = new THREE.Vector3());
      toNode.copy(node.position).sub(this.camera.position);
      const dist = toNode.length();
      if (dist < 1 || dist > 9000) continue;
      const p = this._tmpVecB || (this._tmpVecB = new THREE.Vector3());
      p.copy(node.position).project(this.camera);
      if (p.z > 1 || p.z < -1) continue;
      const sx = (p.x * 0.5 + 0.5) * width;
      const sy = (-p.y * 0.5 + 0.5) * height;
      const radiusPx = Math.max(46, Math.min(180, node.radius * fovScale / dist) * 1.4);
      const d2 = (x - sx) * (x - sx) + (y - sy) * (y - sy);
      if (d2 < radiusPx * radiusPx && d2 < bestDist) {
        bestDist = d2;
        best = node;
      }
    }
    return best;
  }

  // Crystal nearest the screen centre (within a generous cone) — hover highlight.
  _aimedNode() {
    const nodes = this.nodes?.nodes;
    if (!nodes?.length) return null;
    this.camera.updateMatrixWorld(true);
    const width = this.canvas?.clientWidth || window.innerWidth;
    const height = this.canvas?.clientHeight || window.innerHeight;
    const cx = width * 0.5;
    const cy = height * 0.5;
    let best = null;
    let bestDist = Infinity;
    for (const node of nodes) {
      const dist = node.position.distanceTo(this.camera.position);
      if (dist < 1 || dist > node.unlockDistance * 9) continue;
      const p = this._tmpVecB || (this._tmpVecB = new THREE.Vector3());
      p.copy(node.position).project(this.camera);
      if (p.z > 1 || p.z < -1) continue;
      const sx = (p.x * 0.5 + 0.5) * width;
      const sy = (-p.y * 0.5 + 0.5) * height;
      const d2 = (sx - cx) * (sx - cx) + (sy - cy) * (sy - cy);
      if (d2 < 150 * 150 && d2 < bestDist) {
        bestDist = d2;
        best = node;
      }
    }
    return best;
  }

  // Click-to-extract: reveal (or re-open) the memory and glide the camera to a
  // stable spot directly in front of the crystal.
  _takePhoto(node) {
    const memory = this.spectralData[node.memoryIndex];
    if (!memory) return;
    const tex = this.sharpen?.makeTexture?.(memory, node.memoryIndex) || null;
    // A node can be visually "revealed" by proximity without the memory being
    // captured yet (node.revealed vs. this._revealedIds). The click always
    // completes the memory capture; only already-captured memories re-open
    // the photo wall.
    const alreadyCaptured = this._revealedIds.has(memory.id);
    if (!alreadyCaptured) {
      node.revealed = true;
      node.progress = 1;
      if (node.kind === NODE_KINDS.HELIX) {
        node.holdTime = 1;
        node.uniforms.uTighten.value = 1;
      }
      if (node.uniforms.uAlign) node.uniforms.uAlign.value = 1;
      if (node.uniforms.uOpen) node.uniforms.uOpen.value = 1;
      if (node.uniforms.uLit) node.uniforms.uLit.value = 1;
      if (node.uniforms.uCollapse) node.uniforms.uCollapse.value = 1;
      if (node.uniforms.uCrack) node.uniforms.uCrack.value = 1;
      this._onNodeRevealed(node, memory, tex);
    } else {
      this.photos?.open(node, node.memoryIndex, this.animTime);
      this._emitStatus(`「${memory.title}」的照片墙展开。`);
    }

    // stable fixed-duration focus flight onto the crystal
    this.flightCamera?.focusOn(node.position, {
      dist: Math.max(240, node.radius * 1.9),
      duration: this.reducedMotion ? 0.85 : 1.5
    });
    this.nodes?.setHighlight?.(node);
    if (navigator.vibrate) navigator.vibrate(30);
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
    // 魔方章节选择展开时，Escape 先收拢它（原有照片墙/球面/光谱框分支不变）
    if (this.aetherCube?.isSelectActive?.()) {
      this.aetherCube.closeChapterSelect();
      this._emitStatus('章节选择收拢，回到宇宙网。');
      return true;
    }
    if (this.photos?.isOpen?.()) {
      this.photos.close();
      this.nodes?.setHighlight?.(null);
      this._emitStatus('照片墙收拢，回到宇宙网。');
      return true;
    }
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
    if (k.has('a') || k.has('ArrowLeft')) right += 1;
    if (k.has('d') || k.has('ArrowRight')) right -= 1;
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

  _constrainFlightToWeb(time) {
    const camera = this.flightCamera;
    const topology = this.topology;
    if (!camera || !topology) return;

    const position = camera.position;
    if (position.lengthSq() <= WEB_CORE_FREE_RADIUS * WEB_CORE_FREE_RADIUS) return;

    let nearestDistanceSq = Infinity;
    for (const filament of topology.filaments) {
      const steps = Math.max(8, Math.ceil(filament.length / WEB_SAMPLE_SPACING));
      for (let i = 1; i <= steps; i++) {
        topology.pointAt(filament, i / steps, time, this._webBoundaryOffset);
        const distanceSq = position.distanceToSquared(this._webBoundaryOffset);
        if (distanceSq < nearestDistanceSq) {
          nearestDistanceSq = distanceSq;
          this._webBoundaryPoint.copy(this._webBoundaryOffset);
        }
      }
    }

    const nearestDistance = Math.sqrt(nearestDistanceSq);
    const outsideCorridor = nearestDistance > WEB_CORRIDOR_RADIUS;
    const outsideRim = position.length() > this._webOuterRadius;
    if (!outsideCorridor && !outsideRim) return;

    this._webBoundaryOffset.copy(position).sub(this._webBoundaryPoint);
    if (this._webBoundaryOffset.lengthSq() < 1e-6) this._webBoundaryOffset.copy(position);
    this._webBoundaryOffset.normalize();
    position.copy(this._webBoundaryPoint).addScaledVector(this._webBoundaryOffset, WEB_CORRIDOR_RADIUS);

    // Remove only the outward velocity component so the camera keeps sliding along a strand.
    const outwardSpeed = camera.velocity.dot(this._webBoundaryOffset);
    if (outwardSpeed > 0) camera.velocity.addScaledVector(this._webBoundaryOffset, -outwardSpeed);
  }

  // ---------- frame ----------

  update(deltaTime) {
    const dt = Math.min(Math.max(deltaTime || 0, 0), 0.05);
    this.animTime += dt;
    const time = this.animTime;

    // 魔方章节选择展开时冻结飞行输入（与 M8 一致，相机保持静止便于点选）；
    // 环绕轨道激活（STABLE）后相机完全由魔方接管，flightCamera 仅保持静止同步。
    const cubeSelectActive = Boolean(this.aetherCube?.isSelectActive?.());
    const orbitActive = Boolean(this.aetherCube?.isBloomOrbitActive?.());
    const input = this._flightInput();
    // auto-slow near a memory node so the user can settle into the spectral frame
    let boost = 1;
    if (this._nearestNodeDist < 520) boost = 0.34;
    if (this.sharpen?.isActive?.()) boost = Math.min(boost, 0.22);
    if (orbitActive) {
      this.flightCamera?.setThrust(0, 0, 1);
    } else if (!cubeSelectActive || this.flightCamera?.focusing) {
      this.flightCamera?.setThrust(input.forward, input.right, boost);
    } else {
      // 展开期间显式清零推力：thrust 不会自动复位，不清零相机仍会按上次输入继续飞。
      // 清零后 velocity 阻尼衰减，相机自然停住（focus 收尾动画不受影响，走上一分支）。
      this.flightCamera?.setThrust(0, 0, 1);
    }
    this.flightCamera?.update(dt);
    this._constrainFlightToWeb(time);
    if (orbitActive) {
      // 魔方 update 已接管相机；回同步 flightCamera 位置，避免关闭环绕后相机跳变
      this.flightCamera.position.copy(this.camera.position);
    } else {
      this.camera.position.copy(this.flightCamera.position);
    }

    this.web?.update(dt, time, this.camera);
    this.core?.update(dt, time);
    this.galaxies?.update(dt, time, this.camera);
    this.planets?.update(dt, time);
    // Keep the world-fixed sky mesh present even if a prior debug/isolation
    // pass toggled its module or mesh visibility.
    if (this.backdrop?.object3D) this.backdrop.object3D.visible = true;
    this.backdrop?.update(dt, time, this.camera);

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
    this.photos?.update(dt, time, this.camera);
    this.warpFx?.update(dt, time, this.camera);
    this.aetherCube?.update(dt, time, this.camera);
    // 环绕轨道激活时把飞行相机的 yaw/pitch 同步为环绕视角方向，关闭选择后视角不跳变
    if (orbitActive && this.flightCamera) {
      if (!this._orbitFwd) this._orbitFwd = new THREE.Vector3();
      this._orbitFwd.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
      this.flightCamera.yaw = Math.atan2(this._orbitFwd.x, this._orbitFwd.z);
      this.flightCamera.pitch = Math.max(
        this.flightCamera.minPitch,
        Math.min(this.flightCamera.maxPitch, Math.asin(Math.max(-1, Math.min(1, this._orbitFwd.y))))
      );
    }

    // aim-highlight: the crystal nearest the screen centre (and in front of
    // the camera) gets a pulsing gold ring — "靠近即高亮，点击即取"
    // 魔方章节选择展开时让位（六面铺满视野，不再追踪节点高亮）。
    if (this._tick % 4 === 0 && !this.photos?.isOpen?.() && !this.sphere?.isOpen?.() && !cubeSelectActive) {
      const best = this._aimedNode();
      this.nodes?.setHighlight?.(best);
    }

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
    this.web?.setPixelRatio(this.renderer.getPixelRatio());
    this.core?.setPixelRatio(this.renderer.getPixelRatio());
    this.aetherCube?.setViewport(
      width * this.renderer.getPixelRatio(),
      height * this.renderer.getPixelRatio(),
      this.renderer.getPixelRatio()
    );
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
    this.web = this.core = this.galaxies = this.planets = this.nodes = null;
    this.sharpen = this.sphere = this.photos = this.warpFx = this.backdrop = null;
    this.aetherCube?.dispose();
    this.aetherCube = null;
    this.flightCamera = null;
    super.destroy();
  }
}

export { WARP_MIN, WARP_MAX };
