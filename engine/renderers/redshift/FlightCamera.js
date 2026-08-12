import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
// "1x lightspeed" in scene units/second. The web spans ~9000 units, so 1x crosses
// the inner web in a few seconds and 50x (jump) crosses the whole web in ~1s.
const FLY_SPEED_BASE = 320;
const FLY_ACCEL = 2.2;
const FLY_DAMP = 1.8;
export const WARP_MIN = 1;
export const WARP_MAX = 10;
export const JUMP_FACTOR = 50;

export class FlightCamera {
  constructor(camera, options = {}) {
    this.camera = camera;
    this.enabled = true;
    this.position = (options.position || new THREE.Vector3(0, 0, 0)).clone();
    this.yaw = options.yaw ?? 0;
    this.pitch = options.pitch ?? 0;
    this.minPitch = options.minPitch ?? -1.35;
    this.maxPitch = options.maxPitch ?? 1.35;
    this.fov = options.fov ?? 55;
    this.minFov = options.minFov ?? 14;
    this.maxFov = options.maxFov ?? 85;
    this.rotateSpeed = options.rotateSpeed ?? 0.0026;
    this.velocity = new THREE.Vector3();
    this.thrust = new THREE.Vector3();
    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    this._lookTarget = new THREE.Vector3();
    this._lookMatrix = new THREE.Matrix4();
    this._targetVelocity = new THREE.Vector3();
    this._dragging = false;
    this.reducedMotion = Boolean(options.reducedMotion);
    this.speedBoost = 1;
    // variable warp: 1-10x lightspeed (scroll / two-finger vertical)
    this.warp = options.warp ?? 1;
    this.jumping = false;
    this.jumpBlend = 0;
  }

  // 1-10x lightspeed dial. Returns the clamped value so the UI can echo it.
  setWarp(value) {
    this.warp = clamp(Number(value) || 1, WARP_MIN, WARP_MAX);
    return this.warp;
  }

  adjustWarp(delta) {
    return this.setWarp(this.warp + delta);
  }

  setJumping(active) {
    this.jumping = Boolean(active);
    return this.jumping;
  }

  // Effective multiplier including the 50x jump drive.
  get effectiveWarp() {
    // Spec: Shift engages an absolute 50x jump drive, not warp x 50.
    // Blend from the current 1-10x cruise speed up to exactly JUMP_FACTOR.
    return this.warp + (JUMP_FACTOR - this.warp) * this.jumpBlend;
  }

  // 0..1 — drives the doppler-compression overlay.
  get jumpIntensity() {
    return this.jumpBlend;
  }

  get speedUnitsPerSecond() {
    return this.velocity.length();
  }

  getFlyingForward(out) {
    const cp = Math.cos(this.pitch);
    out.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp).normalize();
    return out;
  }

  setThrust(forward, right = 0, boost = 1) {
    this.thrust.z = clamp(forward, -1, 1);
    this.thrust.x = clamp(right, -1, 1);
    this.speedBoost = clamp(boost, 0.2, 6);
  }

  rotateYaw(deltaX) {
    this.yaw += deltaX * this.rotateSpeed;
  }

  rotatePitch(deltaY) {
    this.pitch = clamp(this.pitch + deltaY * this.rotateSpeed, this.minPitch, this.maxPitch);
  }

  onDragStart() {
    if (!this.enabled) return false;
    this.cancelFocus();
    this._dragging = true;
    return true;
  }

  onDrag(deltaX, deltaY) {
    if (!this.enabled || !this._dragging) return false;
    this.cancelFocus();
    const scale = this.reducedMotion ? 0.5 : 1;
    // "指哪去哪": drag right -> the scene follows the finger (camera turns
    // left, yaw decreases).
    // M9 用户要求上下拖动反转：pitch 与水平 yaw 采用相反符号 —— drag down
    // -> 场景向上滑（相机俯视、pitch 减小），drag up -> 场景向下滑（pitch 增大）。
    // 注意：这与 M8 轨道机（SpatialMemoryCamera.onDrag）的约定有意不同，
    // M8 保持"指哪去哪"原样，只有 M9 反转上下。
    // Wheel warp / two-finger pinch are separate channels and stay untouched.
    this.rotateYaw(-deltaX * scale);
    this.rotatePitch(-deltaY * scale);
    return true;
  }

  onDragEnd() {
    this._dragging = false;
  }

  zoomBy(factor) {
    if (!this.enabled || !Number.isFinite(factor) || factor <= 0) return false;
    this.fov = clamp(this.fov / factor, this.minFov, this.maxFov);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
    return true;
  }

  resetZoom() {
    this.fov = 55;
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
    return true;
  }

  onPinchStart() {}

  onPinch(distanceOrScale) {
    if (!this.enabled) return false;
    const factor = Number(distanceOrScale);
    if (Number.isFinite(factor) && factor > 0) this.zoomBy(factor);
    return true;
  }

  onPinchEnd() {}

  // Fixed-duration focus flight: the camera glides to a point directly in front
  // of `target` (along the direction the camera was looking from) and locks its
  // view exactly on the node — no drift, no overshoot. yaw/pitch are re-derived
  // from the final view so manual drag continues seamlessly afterwards.
  focusOn(target, options = {}) {
    if (!this.enabled || !target) return false;
    const dir = this.position.clone().sub(target);
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
    dir.normalize();
    const dist = Math.max(1, options.dist ?? 380);
    this._focus = {
      target: target.clone(),
      dist,
      duration: Math.max(0.35, options.duration ?? (this.reducedMotion ? 0.85 : 1.5)),
      t: 0,
      startPos: this.position.clone(),
      goal: target.clone().addScaledVector(dir, dist)
    };
    this.velocity.set(0, 0, 0);
    return true;
  }

  cancelFocus() {
    this._focus = null;
  }

  get focusing() {
    return Boolean(this._focus);
  }

  update(deltaTime) {
    const dt = Math.min(Math.max(deltaTime || 0, 0), 0.05);
    const focus = this._focus;

    // focus flight takes over the camera entirely
    if (focus) {
      focus.t = Math.min(1, focus.t + dt / Math.max(0.001, focus.duration));
      const k = focus.t * focus.t * (3.0 - 2.0 * focus.t);   // smoothstep ease
      this.position.lerpVectors(focus.startPos, focus.goal, k);
      this.velocity.set(0, 0, 0);
      this._lookTarget.copy(focus.target);
      this._lookMatrix.lookAt(this.position, this._lookTarget, this._up);
      this.camera.quaternion.setFromRotationMatrix(this._lookMatrix);
      // derive yaw/pitch from the locked view so post-focus drag is consistent
      this._forward.copy(this._lookTarget).sub(this.position).normalize();
      this.yaw = Math.atan2(this._forward.x, this._forward.z);
      this.pitch = clamp(Math.asin(Math.max(-1, Math.min(1, this._forward.y))), this.minPitch, this.maxPitch);
      this.camera.position.copy(this.position);
      if (focus.t >= 1) this._focus = null;
      return;
    }

    this.getFlyingForward(this._forward);
    this._right.set(this._forward.z, 0, -this._forward.x).normalize();

    // smooth the 50x jump drive so entering/leaving warp is not a hard cut
    const jumpTarget = this.jumping ? 1 : 0;
    this.jumpBlend += (jumpTarget - this.jumpBlend) * (1 - Math.exp(-dt * (this.jumping ? 2.6 : 4.2)));
    if (this.jumpBlend < 0.001) this.jumpBlend = 0;

    const speed = FLY_SPEED_BASE * this.speedBoost * this.effectiveWarp;
    this._targetVelocity.set(0, 0, 0)
      .addScaledVector(this._forward, this.thrust.z * speed)
      .addScaledVector(this._right, this.thrust.x * speed * 0.7);

    const blend = 1 - Math.exp(-dt * (this.reducedMotion ? 8 : FLY_ACCEL));
    this.velocity.lerp(this._targetVelocity, blend);
    const damp = Math.exp(-dt * FLY_DAMP);
    if (this.thrust.lengthSq() < 0.001) this.velocity.multiplyScalar(damp);

    this.position.addScaledVector(this.velocity, dt);

    this.camera.position.copy(this.position);
    this._lookTarget.set(
      this.position.x + this._forward.x,
      this.position.y + this._forward.y,
      this.position.z + this._forward.z
    );
    this._lookMatrix.lookAt(this.position, this._lookTarget, this._up);
    this.camera.quaternion.setFromRotationMatrix(this._lookMatrix);
  }
}
