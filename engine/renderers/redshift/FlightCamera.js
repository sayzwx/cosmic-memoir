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
    this.yaw -= deltaX * this.rotateSpeed;
  }

  rotatePitch(deltaY) {
    this.pitch = clamp(this.pitch + deltaY * this.rotateSpeed, this.minPitch, this.maxPitch);
  }

  onDragStart() {
    if (!this.enabled) return false;
    this._dragging = true;
    return true;
  }

  onDrag(deltaX, deltaY) {
    if (!this.enabled || !this._dragging) return false;
    const scale = this.reducedMotion ? 0.5 : 1;
    this.rotateYaw(deltaX * scale);
    this.rotatePitch(deltaY * scale);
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

  update(deltaTime) {
    const dt = Math.min(Math.max(deltaTime || 0, 0), 0.05);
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
