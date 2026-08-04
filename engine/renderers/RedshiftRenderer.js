import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
import { CelestialRenderer } from '../core/CelestialRenderer.js';
import { SpatialMemoryCamera } from './darkMatter/SpatialMemoryCamera.js';
import { getQualityBudget, normalizeQuality, MAX_ENVIRONMENT_BUDGET } from './darkMatter/qualityBudgets.js';
import { createDeepSpaceField } from './darkMatter/DeepSpaceField.js';
import { createLightCone } from './redshift/lightCone.js';
import { createHubbleFlow } from './redshift/hubbleFlow.js';
import { createPeculiarField, PECULIAR_STATES } from './redshift/peculiarField.js';
import { createTimeAxis, ageLabelFor } from './redshift/timeAxis.js';
import { createSpectralRemnants } from './redshift/spectralRemnants.js';
import { spectrumColor, spectrumCss, zToAxisT } from './redshift/redshiftColor.js';

const TELEMETRY_INTERVAL = 1000 / 15;
const DPR_LIMITS = Object.freeze({ high: 1.5, medium: 1.25, low: 1 });
const EXTENT_X = 700;
const AXIS_Y = -70;
const CAPTURE_POINT = new THREE.Vector3(0, -30, 240);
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
    this.cameraRig = null;
    this.aimedBody = null;
    this.hoverBody = null;
    this.hoverTime = 0;
    this.beamingBody = null;
    this.beamStart = 0;
    this.capturedBodies = [];
    this.expandedRemnant = null;
    this.timelineDragging = false;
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
    this.camera.near = 1;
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
      commonPrefix
    });
    this.peculiar = createPeculiarField({
      count: this.budget.peculiarBodies,
      extentX: EXTENT_X,
      extentY: 260,
      extentZ: 260,
      reducedMotion: this.reducedMotion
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
    this.stars = createDeepSpaceField({
      quality: this.quality,
      mobile: this.mobile,
      capacity: MAX_ENVIRONMENT_BUDGET.stars,
      radius: 1500,
      pixelRatio: this.renderer.getPixelRatio()
    });

    this.modules = [this.stars, this.lightCone, this.flow, this.peculiar, this.axis, this.remnants];
    for (const module of this.modules) this.scene.add(module.object3D);
    this.stars.setReducedMotion(this.reducedMotion);
    this.lightCone.setReducedMotion(this.reducedMotion);
    this.flow.setReducedMotion(this.reducedMotion);
    this.peculiar.setReducedMotion(this.reducedMotion);

    this.cameraRig = new SpatialMemoryCamera(this.camera, {
      target: this.orbitTarget,
      distance: 480,
      minDistance: 90,
      maxDistance: 900,
      yaw: 0,
      pitch: 0.06,
      rotateSpeed: 0.0022,
      zoomSpeed: 0.0016,
      damping: 5.2,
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

  _expandRemnant(remnant) {
    if (this.expandedRemnant) this._collapseRemnant(this.expandedRemnant, true);
    if (this.remnants.expand(remnant)) {
      this.expandedRemnant = remnant;
      this.phase = 'focus';
      this.cameraRig.focus(remnant.group, {
        distance: 240,
        duration: this.reducedMotion ? 0 : 0.8
      });
      this._emitStatus(`已析出：「${remnant.data.title}」`);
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
    if (this.expandedRemnant) return this._collapseRemnant();
    return false;
  }

  _setAxisT(value, immediate = false) {
    const next = clamp01(value);
    if (immediate) this.axisT = next;
    this.targetAxisT = next;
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
      this._collapseRemnant();
      return true;
    }
    const delta = Math.abs(deltaY) >= Math.abs(deltaX) ? deltaY : deltaX;
    if (!delta) return false;
    const multiplier = shift ? 3 : 1;
    const step = delta * 0.0009 * multiplier;
    this._setAxisT(this.targetAxisT + step);
    this._emitTelemetry();
    return true;
  }

  onDragStart(x, y) {
    if (!this._setNdc(x, y)) return false;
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
    this.timelineDragging = false;
    this.cameraRig?.onDragEnd();
  }

  onTap(x, y) {
    if (!this._setNdc(x, y)) return false;
    const remnant = this._pickRemnant(this.ndc);
    if (remnant) {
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

  onPinch(scale, _centerX, _centerY, phase = 'move') {
    if (this.expandedRemnant) this._collapseRemnant();
    if (phase === 'end') {
      this.cameraRig?.onPinchEnd();
      return true;
    }
    if (this.cameraRig && Number.isFinite(scale) && scale > 0) {
      this.cameraRig.targetDistance = THREE.MathUtils.clamp(
        (this.cameraRig.targetDistance || 480) / scale,
        this.cameraRig.minDistance,
        this.cameraRig.maxDistance
      );
    }
    return true;
  }

  onKeyDown(key) {
    if (key === 'Escape') return this._returnOverview();
    if (key === ' ' || key === 'Spacebar') {
      const body = this.beamingBody || (this.hoverBody && (this.hoverBody.state === PECULIAR_STATES.LOCKING || this.hoverBody.state === PECULIAR_STATES.LOCKED) ? this.hoverBody : null);
      if (body) return this._captureOrRelease(body);
      if (this.expandedRemnant) return this._collapseRemnant();
      return false;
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

  update(deltaTime, elapsedTime) {
    const dt = Math.min(Math.max(deltaTime || 0, 0), 0.05);
    const target = this.targetAxisT;
    if (Math.abs(this.axisT - target) > 0.0004) {
      const rate = 1 - Math.exp(-dt * (this.reducedMotion ? 12 : 6));
      this.axisT += (target - this.axisT) * rate;
      const t = this.axisT;
      this.lightCone.setAxisT(t);
      this.axis.setAxisT(t);
      this.remnants.setAxisT(t);
      this._emitAxis();
    }
    const label = ageLabelFor(this.axisT);
    const css = spectrumCss(this.axisT);
    this.axis.setLabel(label, css);

    this.cameraRig?.update(dt);
    this.stars?.update(dt, elapsedTime);
    this.lightCone?.update(dt, elapsedTime);
    this.flow?.update(dt);
    this.peculiar?.update(dt, elapsedTime, {
      axisT: this.axisT,
      peculiarVelocity: this.rsParams.peculiarVelocity || 0.3,
      capturePoint: CAPTURE_POINT
    });
    this.axis?.update(dt, elapsedTime);
    this.remnants?.update(dt, elapsedTime);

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
    }

    if (this.returnScribble && elapsedTime > 2) {
      this.returnScribble.material.opacity = Math.max(0, 0.5 - (elapsedTime - 2) * 0.4);
    }

    this._tick++;
    if (this._tick % 8 === 0) this._emitTelemetry();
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
    this.lightCone = this.flow = this.peculiar = this.axis = this.remnants = this.stars = null;
    this.cameraRig = null;
    this.aimedBody = this.hoverBody = this.beamingBody = null;
    this.expandedRemnant = null;
    super.destroy();
  }
}
