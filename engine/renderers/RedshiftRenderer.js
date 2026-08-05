import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
import { CelestialRenderer } from '../core/CelestialRenderer.js';
import { SpatialMemoryCamera } from './darkMatter/SpatialMemoryCamera.js';
import { getQualityBudget, normalizeQuality } from './darkMatter/qualityBudgets.js';
import { createRedshiftBackdrop } from './redshift/redshiftBackdrop.js';
import { createLightCone } from './redshift/lightCone.js';
import { createHubbleFlow } from './redshift/hubbleFlow.js';
import { createPeculiarField, PECULIAR_STATES } from './redshift/peculiarField.js';
import { createTimeAxis, ageLabelFor } from './redshift/timeAxis.js';
import { createSpectralRemnants } from './redshift/spectralRemnants.js';
import { createAxisBeacons } from './redshift/axisBeacons.js';
import { createPillars } from './redshift/pillars.js';
import { createGalaxies } from './redshift/galaxies.js';
import { spectrumColor, spectrumCss, zToAxisT } from './redshift/redshiftColor.js';

const TELEMETRY_INTERVAL = 1000 / 15;
const DPR_LIMITS = Object.freeze({ high: 1.5, medium: 1.25, low: 1 });
const EXTENT_X = 700;
const AXIS_Y = -70;
const CAPTURE_POINT = new THREE.Vector3(0, -30, 240);
const scratchCapture = new THREE.Vector3(0, -30, 240);
const clamp01 = value => Math.max(0, Math.min(1, Number(value) || 0));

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
    this.lightCone = null;
    this.flow = null;
    this.peculiar = null;
    this.axis = null;
    this.remnants = null;
    this.stars = null;
    this.beacons = null;
    this.cameraRig = null;
    this.aimedBody = null;
    this.hoverBody = null;
    this.hoverTime = 0;
    this.beamingBody = null;
    this.beamStart = 0;
    this.capturedBodies = [];
    this.expandedRemnant = null;
    this.timelineDragging = false;
    this.spaceHeld = false;
    this.shiftHeld = false;
    this.swimKeys = new Set();
    this.rubberDragging = false;
    this.rubberStartT = 0.5;
    this.rubberAnchor = 0.5;
    this.rubberVelocity = 0;
    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.axisT = 0.5;
    this.targetAxisT = 0.5;
    this.phase = 'intro';
    this.lastTelemetryAt = -Infinity;
    this.telemetryTimer = null;
    this.returnScribble = null;
    this.returnScribblePoints = null;
    this._tick = 0;
    this.orbitTarget = new THREE.Vector3(0, -40, 0);
    this._swimEmitAt = 0;
    this.timeWarp = 0;
    this._warpTarget = 0;
    this.animTime = 0;
  }

  async _loadShader(name) {
    const url = new URL(`../shaders/${name}`, import.meta.url);
    const response = await fetch(url);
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
    this.camera.near = 0.02;
    this.camera.far = 3000;
    this.camera.updateProjectionMatrix();
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.scene.background = new THREE.Color(0x04040c);
    this._applyPixelRatio();

    const commonPrefix = await this._loadShader('common.glsl');

    this.lightCone = createLightCone({
      slices: this.budget.coneSlices,
      extentX: EXTENT_X,
      radiusMax: 560,
      radiusNow: 150,
      opacity: 1,
      reducedMotion: this.reducedMotion,
      axisT: this.axisT,
      commonPrefix
    });
    this.flow = createHubbleFlow({
      count: this.budget.flowStars,
      extentX: EXTENT_X,
      extentY: 420,
      extentZ: 420,
      pixelRatio: this.renderer.getPixelRatio(),
      reducedMotion: false,
      commonPrefix
    });
    this.peculiar = createPeculiarField({
      count: this.budget.peculiarBodies,
      extentX: EXTENT_X,
      extentY: 260,
      extentZ: 260,
      reducedMotion: false
    });
    this.axis = createTimeAxis({
      extentX: EXTENT_X,
      y: AXIS_Y,
      axisT: this.axisT,
      reducedMotion: this.reducedMotion,
      commonPrefix
    });
    this.remnants = createSpectralRemnants({
      data: this.spectralData,
      quality: this.quality,
      reducedMotion: this.reducedMotion,
      extentX: EXTENT_X,
      commonPrefix,
      onReveal: remnant => {
        window.dispatchEvent(new CustomEvent('spectralRevealed', {
          detail: { ...this._remnantDetail(remnant), revealed: true }
        }));
      },
      onExpand: remnant => {
        window.dispatchEvent(new CustomEvent('spectralExpanded', {
          detail: { ...this._remnantDetail(remnant) }
        }));
      }
    });
    this.stars = createRedshiftBackdrop({
      quality: this.quality,
      mobile: this.mobile,
      reducedMotion: this.reducedMotion,
      pixelRatio: this.renderer.getPixelRatio(),
      axisT: this.axisT,
      commonPrefix
    });
    this.beacons = createAxisBeacons({
      extentX: EXTENT_X,
      reducedMotion: this.reducedMotion
    });
    this.pillars = createPillars({
      count: this.budget.pillarCount,
      extentX: EXTENT_X,
      radiusMax: 560,
      radiusNow: 150,
      reducedMotion: this.reducedMotion,
      axisT: this.axisT,
      commonPrefix
    });
    this.galaxies = createGalaxies({
      extentX: EXTENT_X,
      reducedMotion: this.reducedMotion,
      tideCount: this.budget.tideParticles,
      pixelRatio: this.renderer.getPixelRatio()
    });

    this.modules = [this.stars, this.lightCone, this.flow, this.peculiar, this.axis, this.remnants, this.beacons, this.pillars, this.galaxies];
    for (const module of this.modules) this.scene.add(module.object3D);
    this.stars.setReducedMotion(this.reducedMotion);
    this.stars.reveal();
    this.lightCone.setReducedMotion(this.reducedMotion);
    this.flow.setReducedMotion(false);
    this.peculiar.setReducedMotion(false);
    this.pillars.setReducedMotion(this.reducedMotion);
    this.galaxies.setReducedMotion(this.reducedMotion);

    this.cameraRig = new SpatialMemoryCamera(this.camera, {
      target: this.orbitTarget,
      distance: 480,
      minDistance: 0.02,
      maxDistance: 4200,
      yaw: 0,
      pitch: 0.06,
      rotateSpeed: 0.0022,
      zoomSpeed: 0.0016,
      damping: 5.2,
      spiralRate: 0.25,
      reducedMotion: this.reducedMotion
    });
    this.camera.position.set(0, 90, 940);
    this.cameraRig.lookAt(this.orbitTarget);
    this.cameraRig.intro(this.orbitTarget, 480, this.reducedMotion ? 0 : 1.5);
    this._createReturnScribble();

    this.bindEvent(this.canvas, 'pointermove', event => this._onPointerMove(event));
    this.bindEvent(this.canvas, 'pointerleave', () => this._clearHover());
    this.bindEvent(window, 'spatialMemoryReturnOverview', event => {
      const detail = event.detail || {};
      if (detail.memoryId && detail.memoryId !== this.memoryId) return;
      if (this._returnOverview()) event.preventDefault?.();
    });

    this._applyVisualQuality();
    this._emitReady();
    this._emitTelemetry(true);
    this._emitAxis(true);
    this._scheduleDemo();
  }

  get budget() {
    if (!this._budget) this._budget = getQualityBudget(this.quality, this.mobile);
    return this._budget;
  }

  _createReturnScribble() {
    const points = [
      new THREE.Vector3(0, 90, 940),
      new THREE.Vector3(0, 30, 720),
      new THREE.Vector3(0, -20, 520),
      new THREE.Vector3(0, -40, 300)
    ];
    this.returnScribblePoints = points;
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const material = new THREE.LineBasicMaterial({
      color: 0x9fdcff,
      transparent: true,
      opacity: 0.5,
      depthWrite: false
    });
    this.returnScribble = new THREE.Line(geometry, material);
    this.returnScribble.renderOrder = 0;
    this.scene.add(this.returnScribble);
    this.addDisposable(geometry);
    this.addDisposable(material);
  }

  _applyPixelRatio() {
    const limit = this.mobile
      ? Math.max(1, Math.min(window.devicePixelRatio || 1, 1.5))
      : DPR_LIMITS[this.quality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, limit));
  }

  _applyVisualQuality() {
    this.flow?.setPixelRatio(this.renderer.getPixelRatio());
  }

  _setNdc(x, y) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    this.ndc.set(
      ((x - rect.left) / rect.width) * 2 - 1,
      -((y - rect.top) / rect.height) * 2 + 1
    );
    return true;
  }

  _pickRemnant(ndc) {
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(
      this.remnants.pickTargets.filter(target => target.visible),
      false
    );
    for (const hit of hits) {
      const remnant = hit.object.userData.remnant;
      if (remnant && remnant.progress > 0.5 && remnant.enabled) return remnant;
    }
    return null;
  }

  _pickPeculiar(ndc) {
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.peculiar.getRaycastTargets(), false);
    for (const hit of hits) {
      const body = hit.object.userData.peculiarBody;
      if (body && body.group.visible) return body;
    }
    return null;
  }

  _pickSlider(ndc) {
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObject(this.axis.sliderHit, false);
    return hits.length > 0;
  }

  _onPointerMove(event) {
    if (!this._setNdc(event.clientX, event.clientY)) return;
    const body = this._pickPeculiar(this.ndc);
    if (body !== this.hoverBody) {
      this.hoverBody = body;
      this.hoverTime = 0;
    }
    if (body) {
      this.hoverTime += 1 / 60;
      if (this.hoverTime >= 1.0) this.peculiar.lock(body);
    }
  }

  _clearHover() {
    this.hoverBody = null;
    this.hoverTime = 0;
  }

  _captureOrRelease(body) {
    if (!body) return false;
    if (body.state === PECULIAR_STATES.BEAMING) {
      this.peculiar.release(body);
      this.beamingBody = null;
      this.peculiar.updateBeam(null, null);
      window.dispatchEvent(new CustomEvent('peculiarReleased', {
        detail: { count: this.capturedBodies.length, total: this.peculiar.bodies.length }
      }));
      this._emitStatus('光束断裂，星体重新融入哈勃流。');
      return true;
    }
    if (body.state === PECULIAR_STATES.LOCKED || body.state === PECULIAR_STATES.LOCKING) {
      this.beamingBody = body;
      this.beamStart = performance.now();
      this.peculiar.beginBeam(body);
      this.flow.setFlowSpeed(2.4);
      this._emitStatus('引力光束已发射，星体正逆流而来。');
      return true;
    }
    return false;
  }

  _checkCaptureArrival(dt) {
    const body = this.beamingBody;
    if (!body) return;
    if (performance.now() - this.beamStart > 5000) {
      this._captureOrRelease(body);
      return;
    }
    const position = body.group.position;
    if (position.distanceTo(CAPTURE_POINT) < 26) {
      this.peculiar.markCaptured(body);
      this.beamingBody = null;
      this.capturedBodies.push(body);
      this.peculiar.updateBeam(null, null);
      this.flow.setFlowSpeed(1);
      window.dispatchEvent(new CustomEvent('peculiarCaptured', {
        detail: { count: this.capturedBodies.length, total: this.peculiar.bodies.length, bodyIndex: body.index }
      }));
      this._emitStatus(`已捕获 ${this.capturedBodies.length} 颗本动星体。`);
      this._checkConvergence();
    }
  }

  _checkConvergence() {
    if (this.capturedBodies.length < 2) return;
    const a = this.capturedBodies[0].group.position;
    const b = this.capturedBodies[1].group.position;
    if (a.distanceTo(b) > 90) return;
    for (const body of this.capturedBodies) this.peculiar.beginConverge(body);
    const remnant = this.remnants.enableCounterflow();
    if (remnant) {
      window.dispatchEvent(new CustomEvent('counterflowGenerated', {
        detail: { ...this._remnantDetail(remnant) }
      }));
      this._emitStatus('两颗逆流星体轨迹交汇，凝结为双螺旋晶体。');
    }
  }

  _checkTerminalAwakening() {
    if (this._terminalAwoken) return;
    if (this.remnants?.countRevealed?.() >= 4) {
      const terminal = this.remnants.awakenTerminal();
      if (terminal) {
        this._terminalAwoken = true;
        terminal.crystalMaterial.uniforms.uEnergy.value = 0.35;
        window.dispatchEvent(new CustomEvent('terminalAwakened', {
          detail: { ...this._remnantDetail(terminal) }
        }));
        this._emitStatus('四段记忆已解锁，终末红移晶体苏醒——点击它，见证奇点合唱。');
      }
    }
  }

  _applySingularityFalloff(dt) {
    if (!this._singularity) return;
    const t = this._singularity;
    t.progress = Math.min(1, t.progress + dt / 2.5);
    const e = t.progress;
    this.stars?.object3D?.children?.forEach?.(child => {
      if (child.material?.uniforms?.uOpacity) child.material.uniforms.uOpacity.value = 1 - e * 0.92;
    });
    this.lightCone?.setOpacity?.(1 - e * 0.85);
    this.flow?.object3D?.scale?.setScalar?.(1 - e * 0.6);
    if (e >= 1 && !t.done) {
      t.done = true;
      this._emitStatus('奇点合唱完成：宇宙压缩为一颗光点。');
      if (navigator.vibrate) navigator.vibrate([40, 60, 80]);
    }
  }

  _beginSingularity(terminal) {
    this._singularity = { progress: 0, done: false };
    if (this.expandedRemnant) this._collapseRemnant(this.expandedRemnant, true);
    const composed = this.remnants.composeSingularityPhoto();
    if (composed) {
      if (terminal.screenTexture) terminal.screenTexture.dispose();
      terminal.screenTexture = composed;
      terminal.screenMaterial.uniforms.uMap.value = composed;
      terminal.screenMaterial.uniforms.uHasMap.value = 1;
      terminal.screenMaterial.uniforms.uTune.value = 1;
    }
    this.expandedRemnant = terminal;
    terminal.screen.visible = true;
    terminal.screen.position.copy(terminal.group.position);
    terminal.screen.position.z = terminal.group.position.z + 6;
    terminal.screen.scale.setScalar(1);
    terminal.open = 0.001;
    this.phase = 'singularity';
    this.remnants.beginSingularity(terminal, () => {
      const proxy = this._singularityProxy || (this._singularityProxy = new THREE.Object3D());
      proxy.position.copy(this.orbitTarget);
      this.cameraRig.focus(proxy, {
        distance: 18,
        duration: this.reducedMotion ? 0 : 1.6
      });
      this._emitStatus('四张照片飞向终末，融合为合成照片。宇宙开始坍缩……');
    });
    window.dispatchEvent(new CustomEvent('singularityStarted', {
      detail: { ...this._remnantDetail(terminal) }
    }));
    return true;
  }

  _expandRemnant(remnant) {
    if (this.expandedRemnant) this._collapseRemnant(this.expandedRemnant, true);
    if (this.remnants.expand(remnant)) {
      this.expandedRemnant = remnant;
      remnant.screenMaterial.uniforms.uTuneCur.value = this.axisT;
      remnant.tuneCur = this.axisT;
      this.phase = 'focus';
      this.cameraRig.focus(remnant.group, {
        distance: 240,
        duration: this.reducedMotion ? 0 : 0.8
      });
      this._emitStatus(`已析出：「${remnant.data.title}」，滚轮调谐光谱线对齐。`);
    }
  }

  _collapseRemnant(remnant = this.expandedRemnant, silent = false) {
    if (!remnant) return false;
    this.remnants.collapse(remnant);
    this.expandedRemnant = null;
    this.phase = 'overview';
    this.cameraRig.returnToOverview(this.reducedMotion ? 0 : 0.7);
    if (!silent) this._emitStatus('光屏已收回。');
    return true;
  }

  _returnOverview() {
    if (this._singularity) return false;
    if (this.expandedRemnant) return this._collapseRemnant();
    return false;
  }

  _setAxisT(value, immediate = false) {
    const next = clamp01(value);
    const delta = next - this.targetAxisT;
    if (Math.abs(delta) > 0.0004 && Math.abs(delta) < 0.3) {
      this._warpTarget = Math.max(-3, Math.min(3, this._warpTarget + delta * 26));
    }
    if (immediate) this.axisT = next;
    this.targetAxisT = next;
    this._emitAxis();
  }

  _syncAxis() {
    const t = this.axisT;
    this.lightCone.setAxisT(t);
    this.axis.setAxisT(t);
    this.remnants.setAxisT(t);
    this.stars.setAxisT(t);
    this.pillars.setAxisT(t);
    this._emitAxis();
  }

  _emitAxis(force = false) {
    if (this.destroyed || (!force && Math.abs(this.targetAxisT - this.axisT) < 0.001)) return;
    const maxZ = this.rsParams.maxRedshift || 8;
    const z = (0.5 - this.axisT) * (maxZ / 0.45);
    window.dispatchEvent(new CustomEvent('redshiftChange', {
      detail: {
        t: this.axisT,
        z,
        label: ageLabelFor(this.axisT),
        color: spectrumCss(this.axisT)
      }
    }));
  }

  _remnantDetail(remnant = null) {
    const data = remnant?.data || {};
    return {
      memoryId: this.memoryId,
      id: data.id || null,
      title: data.title || '',
      prologue: data.prologue || '',
      body: data.body || '',
      caption: data.caption || '',
      axisT: data.axisT,
      ageLabel: data.ageLabel || '',
      energyColor: data.energyColor || '#ffffff'
    };
  }

  _emitStatus(status = '') {
    if (!status) return;
    window.dispatchEvent(new CustomEvent('redshiftStatus', { detail: { status } }));
  }

  _emitReady() {
    window.dispatchEvent(new CustomEvent('redshiftReady', {
      detail: {
        memoryId: this.memoryId,
        version: 1,
        spectralCount: this.spectralData.length,
        peculiarCount: this.peculiar.bodies.length,
        drawCallExpectation: this.modules.reduce((sum, module) => sum + (module.drawCalls || 0), 0) + 2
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
        t: this.axisT,
        z: (0.5 - this.axisT) * ((this.rsParams.maxRedshift || 8) / 0.45),
        capturedCount: this.capturedBodies.length,
        totalPeculiar: this.peculiar.bodies.length,
        status: this._status(),
        timestamp: Date.now()
      }
    }));
  }

  _status() {
    if (this.expandedRemnant) return `残影「${this.expandedRemnant.data.title}」已展开。`;
    if (this.beamingBody) return '引力光束持续牵引中…';
    return `本动星体 ${this.capturedBodies.length} / ${this.peculiar.bodies.length}`;
  }

  _scheduleDemo() {
    if (this.reducedMotion || this.mobile) return;
    setTimeout(() => {
      if (this.destroyed) return;
      this._setAxisT(0.16);
      this.axis.pulse(1.2);
      setTimeout(() => {
        if (this.destroyed) return;
        this._setAxisT(0.5);
      }, 1600);
    }, 2000);
  }

  onScroll(deltaY, deltaX = 0, shift = false) {
    if (this.expandedRemnant) {
      const delta = Math.abs(deltaY) >= Math.abs(deltaX) ? deltaY : deltaX;
      if (delta) {
        this._tuneExpanded(delta);
        return true;
      }
      return false;
    }
    const delta = Math.abs(deltaY) >= Math.abs(deltaX) ? deltaY : deltaX;
    if (!delta) return false;
    if (shift) {
      this.cameraRig?.zoomBy(1 - delta * 0.0009);
      return true;
    }
    const multiplier = 1;
    const step = delta * 0.0009 * multiplier;
    this._setAxisT(this.targetAxisT + step);
    this._emitTelemetry();
    return true;
  }

  _tuneExpanded(delta) {
    const remnant = this.expandedRemnant;
    if (!remnant) return;
    const step = -delta * 0.0009 * 2.2;
    const cur = clamp01((remnant.tuneCur ?? this.axisT) + step);
    remnant.tuneCur = cur;
    const result = this.remnants.setTune(remnant, cur);
    if (result?.becameAligned) {
      this._emitStatus(`光谱线已对齐：「${remnant.data.title}」显影完成。`);
      if (navigator.vibrate) navigator.vibrate(40);
    } else if (result && !result.aligned && navigator.vibrate && Math.random() < 0.08) {
      navigator.vibrate(8);
    }
  }

  onDragStart(x, y) {
    if (!this._setNdc(x, y)) return false;
    if (this.spaceHeld) {
      this.rubberDragging = true;
      this.rubberStartT = this.axisT;
      this.rubberAnchor = this.axisT;
      this.rubberVelocity = 0;
      this._emitStatus('橡皮筋已拉紧：纵向拖动拉伸时间轴，松开回弹。');
      return true;
    }
    if (this._pickSlider(this.ndc)) {
      this.timelineDragging = true;
      return true;
    }
    const body = this._pickPeculiar(this.ndc);
    if (body && (body.state === PECULIAR_STATES.LOCKING || body.state === PECULIAR_STATES.LOCKED)) {
      return this._captureOrRelease(body);
    }
    this.cameraRig?.onDragStart();
    return true;
  }

  onDrag(deltaX, deltaY, startX, startY, currentX, currentY) {
    if (this.rubberDragging) {
      const rect = this.canvas.getBoundingClientRect();
      if (rect.height) {
        const stretch = (startY - currentY) / rect.height * 1.6;
        this._setAxisT(this.rubberAnchor + stretch);
        this._emitTelemetry();
      }
      return true;
    }
    if (this.timelineDragging) {
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width) {
        const t = (currentX - rect.left) / rect.width;
        this._setAxisT(t);
      }
      return true;
    }
    this.cameraRig?.onDrag(deltaX, deltaY);
    return true;
  }

  onDragEnd() {
    if (this.rubberDragging) {
      this.rubberDragging = false;
      const base = this.rubberAnchor;
      this._setAxisT(base);
      this.rubberVelocity = (this.axisT - base) * 3.2;
      this._emitStatus('橡皮筋松手，时间轴弹性回弹。');
      return;
    }
    this.timelineDragging = false;
    this.cameraRig?.onDragEnd();
  }

  onTap(x, y) {
    if (!this._setNdc(x, y)) return false;
    const remnant = this._pickRemnant(this.ndc);
    if (remnant) {
      if (remnant.awakened && remnant.data.crystalShape === 'dodecahedronFrag' && !this._singularity) {
        return this._beginSingularity(remnant);
      }
      if (this.expandedRemnant === remnant) this._collapseRemnant(remnant);
      else this._expandRemnant(remnant);
      return true;
    }
    const body = this._pickPeculiar(this.ndc);
    if (body) return this._captureOrRelease(body);
    if (this.expandedRemnant) {
      this._collapseRemnant();
      return true;
    }
    return false;
  }

  onPinch(scale, _centerX, _centerY, phase = 'move', centerYDelta = 0) {
    if (this.expandedRemnant) this._collapseRemnant();
    if (phase === 'end') {
      this.cameraRig?.onPinchEnd();
      return true;
    }
    const vertical = Math.abs(centerYDelta || 0);
    if (vertical > 0 && Math.abs(scale - 1) < 0.06) {
      const step = centerYDelta * 0.0016;
      this._setAxisT(this.targetAxisT + step);
      this._emitTelemetry();
      return true;
    }
    if (this.cameraRig && Number.isFinite(scale) && scale > 0) {
      this.cameraRig._setTargetDistance((this.cameraRig.targetDistance || 480) / scale);
    }
    return true;
  }

  onKeyUp(key) {
    if (key === ' ' || key === 'Spacebar') {
      if (!this.spaceHeld) return false;
      this.spaceHeld = false;
      if (this.rubberDragging) return false;
      const body = this.beamingBody || (this.hoverBody && (this.hoverBody.state === PECULIAR_STATES.LOCKING || this.hoverBody.state === PECULIAR_STATES.LOCKED) ? this.hoverBody : null);
      if (body) return this._captureOrRelease(body);
      if (this.expandedRemnant) return this._collapseRemnant();
      return false;
    }
    if (key === 'Shift') this.shiftHeld = false;
    this.swimKeys.delete(key);
    return false;
  }

  onKeyDown(key, event = null) {
    if (key === 'Shift') this.shiftHeld = true;
    const swimKey = this.shiftHeld && (key === 'ArrowUp' || key === 'ArrowDown' || key === 'w' || key === 'W' || key === 's' || key === 'S');
    if (swimKey) {
      this.swimKeys.add(key);
      return true;
    }
    if (key === 'Escape') return this._returnOverview();
    if (key === '+' || key === '=' || key === 'Add') {
      this.cameraRig?.zoomBy(1.25);
      return true;
    }
    if (key === '-' || key === '_' || key === 'Subtract') {
      this.cameraRig?.zoomBy(0.8);
      return true;
    }
    if (key === '0') {
      this.cameraRig?.resetZoom();
      return true;
    }
    if (key === ' ' || key === 'Spacebar') {
      if (!this.spaceHeld) {
        this.spaceHeld = true;
        return true;
      }
      return true;
    }
    if (key === 'Tab') {
      const candidates = this.peculiar.bodies.filter(
        body => body.state === PECULIAR_STATES.FREE || body.state === PECULIAR_STATES.LOCKING || body.state === PECULIAR_STATES.LOCKED
      );
      if (!candidates.length) return false;
      const current = this.hoverBody;
      const index = Math.max(-1, candidates.indexOf(current));
      this.hoverBody = candidates[(index + 1) % candidates.length];
      this.peculiar.lock(this.hoverBody);
      return true;
    }
    const axisKeys = {
      'a': -0.05, 'A': -0.05, 'ArrowLeft': -0.05,
      'd': 0.05, 'D': 0.05, 'ArrowRight': 0.05
    };
    if (axisKeys[key] !== undefined) {
      this._setAxisT(this.targetAxisT + axisKeys[key]);
      this._emitTelemetry();
      return true;
    }
    return false;
  }

  announceState() {
    this._emitReady();
    this._emitAxis(true);
    this._emitTelemetry(true);
  }

  zoomBy(factor) {
    return this.cameraRig?.zoomBy(Number(factor) || 1) ?? false;
  }

  resetZoom() {
    return this.cameraRig?.resetZoom() ?? false;
  }

  update(deltaTime, elapsedTime) {
    const dt = Math.min(Math.max(deltaTime || 0, 0), 0.05);
    if (this.rubberVelocity !== 0 && !this.rubberDragging) {
      this.rubberVelocity *= Math.exp(-dt * 7.5);
      const displacement = this.axisT - this.rubberAnchor;
      this.rubberVelocity += -displacement * dt * 90;
      const next = this.axisT + this.rubberVelocity * dt;
      if (Math.abs(this.rubberVelocity) < 0.0004 && Math.abs(next - this.rubberAnchor) < 0.0005) {
        this.axisT = this.rubberAnchor;
        this.targetAxisT = this.rubberAnchor;
        this.rubberVelocity = 0;
      } else {
        this.axisT = clamp01(next);
      }
      this._syncAxis();
      this._emitTelemetry();
    }
    const target = this.targetAxisT;
    if (Math.abs(this.axisT - target) > 0.0004) {
      const rate = 1 - Math.exp(-dt * (this.reducedMotion ? 12 : 6));
      this.axisT += (target - this.axisT) * rate;
      const t = this.axisT;
      this.lightCone.setAxisT(t);
      this.axis.setAxisT(t);
      this.remnants.setAxisT(t);
      this.stars.setAxisT(t);
      this.pillars.setAxisT(t);
      this._emitAxis();
    }
    const label = ageLabelFor(this.axisT);
    const css = spectrumCss(this.axisT);
    this.axis.setLabel(label, css);

    this._warpTarget *= Math.exp(-dt * 1.6);
    this.timeWarp += (this._warpTarget - this.timeWarp) * (1 - Math.exp(-dt * 5));
    if (Math.abs(this.timeWarp) < 0.004 && Math.abs(this._warpTarget) < 0.004) this.timeWarp = 0;
    const timeScale = 1 + this.timeWarp;
    const dtW = dt * timeScale;
    this.animTime += dtW;

    this.cameraRig?.update(dt);
    this._updateClipPlanes();
    this._applySwim(dt);
    this.stars?.update(dtW, this.animTime);
    this.lightCone?.update(dtW, this.animTime);
    this.flow?.update(dtW);
    this.peculiar?.update(dt, elapsedTime, {
      axisT: this.axisT,
      peculiarVelocity: this.rsParams.peculiarVelocity || 0.3,
      capturePoint: this._effectiveCapturePoint()
    });
    this.axis?.update(dtW, this.animTime);
    this.remnants?.update(dtW, this.animTime);
    this.beacons?.update(dtW, this.animTime, this.camera);
    this.pillars?.update(dtW, this.animTime);
    this.galaxies?.update(dtW, this.animTime);
    this._checkTerminalAwakening();
    this._applySingularityFalloff(dt);

    if (this.beamingBody) {
      const from = this.camera.position;
      const to = this.beamingBody.group.position;
      this.peculiar.updateBeam(from, to);
      this._checkCaptureArrival(dt);
    } else {
      this.peculiar.updateBeam(null, null);
    }

    if (this.expandedRemnant) {
      this.expandedRemnant.screen.quaternion.copy(this.camera.quaternion);
      const result = this.remnants.setTune(this.expandedRemnant, this.expandedRemnant.tuneCur ?? this.axisT);
      if (result?.becameAligned && navigator.vibrate && this.mobile) navigator.vibrate(40);
    }

    if (this.returnScribble && elapsedTime > 2) {
      this.returnScribble.material.opacity = Math.max(0, 0.5 - (elapsedTime - 2) * 0.4);
    }

    this._tick++;
    if (this._tick % 8 === 0) this._emitTelemetry();
  }

  _applySwim(dt) {
    if (!this.cameraRig) return;
    let dir = 0;
    if (this.swimKeys.has('ArrowUp') || this.swimKeys.has('w') || this.swimKeys.has('W')) dir += 1;
    if (this.swimKeys.has('ArrowDown') || this.swimKeys.has('s') || this.swimKeys.has('S')) dir -= 1;
    if (!dir && this.joystickDir) {
      dir = Math.abs(this.joystickDir) > 0.15 ? (this.joystickDir > 0 ? 1 : -1) : 0;
    }
    if (!dir) return;
    this.cameraRig.swim(dir * 260 * dt, { min: -EXTENT_X - 90, max: EXTENT_X + 90 });
    const now = performance.now();
    if (now - this._swimEmitAt > 900) {
      this._swimEmitAt = now;
      this._emitStatus('逆流游泳：' + (dir > 0 ? '溯向原初' : '漂向终末'));
    }
  }

  swimFromJoystick(normalizedY) {
    this.joystickDir = Number.isFinite(normalizedY) ? Math.max(-1, Math.min(1, normalizedY)) : 0;
  }

  _effectiveCapturePoint() {
    const x = this.cameraRig?.target?.x ?? 0;
    return scratchCapture.set(x, -30, 240);
  }

  _updateClipPlanes() {
    const rig = this.cameraRig;
    if (!rig) return;
    const d = Math.max(0.02, rig.distance || rig.targetDistance || 480);
    const near = Math.min(Math.max(d * 0.08, 0.002), 320);
    const far = Math.max(Math.min(d * 42, 20000), 4200);
    if (Math.abs(this.camera.near - near) > 1e-4 || Math.abs(this.camera.far - far) > 1) {
      this.camera.near = near;
      this.camera.far = far;
      this.camera.updateProjectionMatrix();
    }
  }

  onResize(width, height) {
    super.onResize(width, height);
    this.mobile = width <= 768 || Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    this._applyPixelRatio();
  }

  onQualityChange(value) {
    this.quality = normalizeQuality(value);
    this._budget = null;
    this._applyPixelRatio();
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
    if (this.returnScribble) {
      this.scene.remove(this.returnScribble);
      this.returnScribble = null;
    }
    for (const module of this.modules) module.dispose();
    this.modules.length = 0;
    this.lightCone = this.flow = this.peculiar = this.axis = this.remnants = this.stars = this.beacons = null;
    this.cameraRig = null;
    this.aimedBody = this.hoverBody = this.beamingBody = null;
    this.expandedRemnant = null;
    super.destroy();
  }
}
