import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

export const PECULIAR_STATES = Object.freeze({
  FREE: 'free',
  LOCKING: 'locking',
  LOCKED: 'locked',
  BEAMING: 'beaming',
  CAPTURED: 'captured',
  CONVERGING: 'converging'
});

const clamp01 = value => Math.max(0, Math.min(1, Number(value) || 0));

function createBodySprite() {
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!canvas) return null;
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);
  const cx = 32;
  const cy = 32;
  const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, 30);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.25, 'rgba(190,235,255,0.85)');
  gradient.addColorStop(0.55, 'rgba(120,200,255,0.16)');
  gradient.addColorStop(1, 'rgba(120,200,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = 'rgba(220,245,255,0.85)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(32, 2); ctx.lineTo(32, 62);
  ctx.moveTo(2, 32); ctx.lineTo(62, 32);
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const BODY_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BODY_FRAGMENT = `
  uniform vec3 uColor;
  uniform float uAlpha;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float glow = exp(-r * 4.2) * 0.9;
    float core = smoothstep(0.34, 0.0, r);
    float alpha = (core + glow * 0.55) * uAlpha;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(uColor * (core * 1.7 + glow), alpha);
  }
`;

export function createPeculiarField(options = {}) {
  const count = options.count || 6;
  const extentX = options.extentX || 700;
  const extentY = options.extentY || 260;
  const extentZ = options.extentZ || 260;
  const reducedMotion = Boolean(options.reducedMotion);
  const pixelRatio = options.pixelRatio || 1;

  const object3D = new THREE.Group();
  const bodies = [];
  const beamMaterial = new THREE.LineBasicMaterial({
    color: 0xffd27a,
    transparent: true,
    opacity: 0.9
  });
  const beamGeometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0, 0)
  ]);
  const beamLine = new THREE.Line(beamGeometry, beamMaterial);
  beamLine.visible = false;
  beamLine.renderOrder = 9;
  object3D.add(beamLine);

  const sprite = createBodySprite();
  const spriteMaterial = new THREE.SpriteMaterial({
    map: sprite,
    color: 0xbfe9ff,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });

  for (let i = 0; i < count; i++) {
    const phase = Math.random() * Math.PI * 2;
    const radial = 0.25 + Math.random() * 0.5;
    const x = (Math.random() * 2 - 1) * extentX * 0.16;
    const y = Math.sin(phase * 2.3) * extentY * radial;
    const z = Math.cos(phase * 1.7) * extentZ * radial;
    const home = new THREE.Vector3(x, y, z);

    const coreMaterial = new THREE.ShaderMaterial({
      vertexShader: BODY_VERTEX,
      fragmentShader: BODY_FRAGMENT,
      uniforms: {
        uColor: { value: new THREE.Color(0xbfe9ff) },
        uAlpha: { value: 1 }
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const core = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), coreMaterial);
    core.renderOrder = 5;
    const glow = new THREE.Sprite(spriteMaterial.clone());
    glow.scale.setScalar(15);
    glow.renderOrder = 4;

    const group = new THREE.Group();
    group.position.copy(home);
    group.add(core, glow);
    group.visible = true;

    const ringMaterials = [];
    const rings = [];
    const ringCount = 3;
    for (let r = 0; r < ringCount; r++) {
      const ringMat = new THREE.MeshBasicMaterial({
        color: r === 0 ? 0xbfe9ff : (r === 1 ? 0xa8d8ff : 0xffd27a),
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      ringMaterials.push(ringMat);
      const ring = new THREE.Mesh(new THREE.RingGeometry(10 + r * 4, 10.7 + r * 4, 48), ringMat);
      ring.rotation.x = Math.PI / 2.2;
      ring.position.y = -0.2;
      ring.renderOrder = 5;
      group.add(ring);
      rings.push(ring);
    }

    const trailMaterial = new THREE.LineBasicMaterial({
      color: 0x9fdcff,
      transparent: true,
      opacity: 0.85,
      depthWrite: false
    });
    const trailGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 0)
    ]);
    const trail = new THREE.Line(trailGeometry, trailMaterial);
    trail.renderOrder = 6;
    group.add(trail);

    const hit = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24),
      new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide })
    );
    hit.position.z = 0.5;
    hit.userData.peculiarBody = null;
    group.add(hit);

    const body = {
      index: i,
      home,
      group,
      core,
      coreMaterial,
      glow,
      rings,
      ringMaterials,
      ringPhases: [0, 1.7, 3.3],
      trail,
      trailGeometry,
      trailMaterial,
      hit,
      state: PECULIAR_STATES.FREE,
      phase,
      radial,
      driftOffset: 0,
      lockProgress: 0,
      beamProgress: 0,
      capturedPosition: null,
      history: [],
      historyCapacity: 90,
      historyTimer: 0,
      tAxisAtStart: 0.5,
      orbitAngle: Math.random() * Math.PI * 2,
      convergence: 0
    };
    body.tAxisAtStart = 0.5 + (Math.random() * 2 - 1) * 0.22;
    hit.userData.peculiarBody = body;
    bodies.push(body);
    object3D.add(group);
  }

  const scratchA = new THREE.Vector3();
  const scratchB = new THREE.Vector3();

  function setState(body, state) {
    body.state = state;
  }

  function updateBody(body, dt, elapsed, context) {
    const axisT = context?.axisT ?? 0.5;
    const rewind = clamp01((body.tAxisAtStart - 0.05 - axisT) * 1.8);
    const speed = context?.peculiarVelocity ?? 0.3;
    const drift = reducedMotion ? 0 : 1;

    body.driftOffset += dt * speed * 4.5 * drift;
    const swayX = Math.sin(elapsed * 0.4 + body.phase) * 6;
    const swayY = Math.sin(elapsed * 0.55 + body.phase * 1.4) * 9;
    const orbit = body.orbitAngle + dt * 0.1 * drift;
    body.orbitAngle = orbit;

    const flowX = -body.driftOffset * 1.4;
    const helical = Math.sin(orbit * 3) * 4.5;
    let target = scratchA.set(
      body.home.x + flowX + swayX + helical * 0.4,
      body.home.y + swayY + Math.cos(orbit * 2.7) * 3.2,
      body.home.z + Math.sin(orbit * 2.1 + body.phase) * 3.8
    );

    if (body.state === PECULIAR_STATES.BEAMING || body.state === PECULIAR_STATES.CAPTURED) {
      const point = context?.capturePoint || new THREE.Vector3(0, -30, 240);
      scratchB.copy(point);
      body.group.position.lerp(scratchB, 1 - Math.exp(-dt * (body.state === PECULIAR_STATES.BEAMING ? 1.8 : 2.6)));
      body.beamProgress = Math.min(1, body.beamProgress + dt * 0.35);
    } else if (body.state === PECULIAR_STATES.CONVERGING) {
      body.convergence = Math.min(1, body.convergence + dt * 0.8);
      const base = context?.capturePoint || new THREE.Vector3(0, -30, 240);
      const spiralR = 46 * (1 - body.convergence);
      const spiralAngle = elapsed * 2.4 + body.phase * 6;
      target.set(
        base.x + Math.cos(spiralAngle) * spiralR,
        base.y + Math.sin(spiralAngle) * spiralR * 0.55,
        base.z + 6
      );
      body.beamProgress = Math.min(1, body.beamProgress + dt * 0.6);
    }

    if (body.state !== PECULIAR_STATES.BEAMING && body.state !== PECULIAR_STATES.CAPTURED) {
      if (rewind > 0 && body.history.length > 1) {
        const historyIndex = Math.floor((1 - rewind) * (body.history.length - 1));
        const past = body.history[Math.min(historyIndex, body.history.length - 1)];
        target.lerp(past, rewind * 0.9);
      }

      body.group.position.lerp(target, Math.min(1, dt * (reducedMotion ? 1 : 4.2)));
    }

    if (body.state === PECULIAR_STATES.LOCKING) {
      body.lockProgress = Math.min(1, body.lockProgress + dt / 0.4);
      if (body.lockProgress >= 1) {
        body.lockProgress = 1;
        setState(body, PECULIAR_STATES.LOCKED);
      }
    } else if (body.state === PECULIAR_STATES.LOCKED) {
      body.lockProgress = Math.max(0, body.lockProgress - dt / 0.8);
      if (body.lockProgress <= 0) setState(body, PECULIAR_STATES.FREE);
    }

    const locked = body.state === PECULIAR_STATES.LOCKED || body.state === PECULIAR_STATES.BEAMING;
    for (let r = 0; r < body.rings.length; r++) {
      const ring = body.rings[r];
      const frequency = locked ? 7.5 : (3.2 + r * 1.1);
      const pulse = 1 + Math.sin(elapsed * frequency + body.ringPhases[r] + body.phase) * (locked ? 0.22 : 0.09);
      ring.scale.setScalar(pulse);
      ring.rotation.x += dt * (0.12 + r * 0.07);
      const gold = locked ? 1 : 0;
      const color = body.ringMaterials[r].color;
      color.lerp(scratchB.set(0.66 + gold * 0.34, 0.85 - gold * 0.24, 1 - gold * 0.62), dt * 4);
      body.ringMaterials[r].opacity = (0.4 + r * 0.09) * (locked ? 1 : 0.85) + Math.sin(elapsed * frequency) * 0.08;
    }

    body.coreMaterial.uniforms.uColor.value.lerp(
      scratchB.set(0.75, 0.91, 1),
      dt * 3
    );
    const corePulse = 1 + Math.sin(elapsed * (locked ? 8 : 2.6) + body.phase) * 0.12;
    body.core.scale.setScalar(corePulse);

    const trailPoints = body.trailGeometry.attributes.position.array;
    const gx = body.group.position.x;
    const gy = body.group.position.y;
    const gz = body.group.position.z;
    trailPoints[0] = gx;
    trailPoints[1] = gy;
    trailPoints[2] = gz;
    const backX = gx - body.home.x * 0.02;
    const backY = gy - body.home.y * 0.02;
    const backZ = gz - body.home.z * 0.02;
    for (let s = 0; s < 3; s++) {
      const u = (s + 1) / 4;
      trailPoints[(s + 1) * 3] = gx + (backX - gx) * u;
      trailPoints[(s + 1) * 3 + 1] = gy + (backY - gy) * u;
      trailPoints[(s + 1) * 3 + 2] = gz + (backZ - gz) * u;
    }
    body.trailGeometry.attributes.position.needsUpdate = true;
    body.trailMaterial.color.lerp(scratchB.set(0.62, 0.86, 1), dt * 2);

    body.historyTimer -= dt;
    if (body.historyTimer <= 0) {
      body.historyTimer = 0.12;
      body.history.push(body.group.position.clone());
      if (body.history.length > body.historyCapacity) body.history.shift();
    }
  }

  const api = {
    object3D,
    bodies,
    beamLine,
    drawCalls: 2 + count * 6,
    getRaycastTargets() {
      return bodies.filter(body => body.group.visible).map(body => body.hit);
    },
    lock(body) {
      if (!body || body.state === PECULIAR_STATES.BEAMING || body.state === PECULIAR_STATES.CAPTURED) return false;
      if (body.state === PECULIAR_STATES.LOCKING) return true;
      setState(body, PECULIAR_STATES.LOCKING);
      body.lockProgress = 0;
      return true;
    },
    beginBeam(body) {
      if (!body) return false;
      setState(body, PECULIAR_STATES.BEAMING);
      body.beamProgress = 0;
      beamLine.visible = true;
      return true;
    },
    markCaptured(body) {
      if (!body) return false;
      setState(body, PECULIAR_STATES.CAPTURED);
      body.capturedPosition = body.group.position.clone();
      return true;
    },
    beginConverge(body) {
      if (!body) return false;
      setState(body, PECULIAR_STATES.CONVERGING);
      body.convergence = 0;
      return true;
    },
    release(body) {
      if (!body) return false;
      setState(body, PECULIAR_STATES.FREE);
      body.lockProgress = 0;
      body.beamProgress = 0;
      body.driftOffset = 0;
      if (beamLine.visible && !bodies.some(b => b !== body && b.state === PECULIAR_STATES.BEAMING)) {
        beamLine.visible = false;
      }
      return true;
    },
    updateBeam(from, to) {
      beamLine.visible = Boolean(from && to);
      if (!from || !to) return;
      const array = beamGeometry.attributes.position.array;
      array[0] = from.x; array[1] = from.y; array[2] = from.z;
      array[3] = to.x; array[4] = to.y; array[5] = to.z;
      beamGeometry.attributes.position.needsUpdate = true;
    },
    update(deltaTime, elapsedTime, context = {}) {
      for (const body of bodies) updateBody(body, deltaTime, elapsedTime, context);
    },
    setPixelRatio(_ratio) {},
    setReducedMotion(value) {
      if (value) {
        for (const body of bodies) {
          body.ringPhases.forEach((_, r) => { body.rings[r].scale.setScalar(1); });
        }
      }
    },
    dispose() {
      for (const body of bodies) {
        object3D.remove(body.group);
        body.group.clear();
        body.coreMaterial.dispose();
        body.glow.material.dispose();
        body.ringMaterials.forEach(mat => mat.dispose());
        body.trailGeometry.dispose();
        body.trailMaterial.dispose();
        body.hit.geometry.dispose();
        body.hit.material.dispose();
      }
      bodies.length = 0;
      object3D.remove(beamLine);
      beamGeometry.dispose();
      beamMaterial.dispose();
      if (sprite) sprite.dispose();
    }
  };

  return api;
}
