import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const COARSE_RAD = 5 * Math.PI / 180;
const FINE_RAD = 1 * Math.PI / 180;
const rand = (min, max) => min + Math.random() * (max - min);

const OVERLAY_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Spectral frame: 4 corner brackets (2px gold) + absorption lines that sharpen on alignment.
const OVERLAY_FRAGMENT = `
  uniform float uMode;
  uniform float uTime;
  uniform float uCoarse;
  uniform float uFine;
  uniform float uFlash;
  uniform vec2  uPixel;      // pixel size in uv units
  varying vec2 vUv;

  float bracket(vec2 uv, vec2 px) {
    // frame half-size in uv
    vec2 h = vec2(0.17, 0.17);
    vec2 p = uv - 0.5;
    vec2 a = abs(p);
    float lw = px.y * 2.0;          // 2px stroke
    float armLen = 0.055;

    float onV = step(abs(a.x - h.x), lw) * step(a.y, h.y) * step(h.y - armLen, a.y);
    float onH = step(abs(a.y - h.y), lw) * step(a.x, h.x) * step(h.x - armLen, a.x);
    return clamp(onV + onH, 0.0, 1.0);
  }

  void main() {
    if (uMode < 0.004) discard;
    vec2 p = vUv - 0.5;
    vec3 col = vec3(0.0);
    float alpha = 0.0;

    // --- corner brackets, crisp 2px gold ---
    float br = bracket(vUv, uPixel);
    vec3 gold = vec3(1.0, 0.82, 0.34);
    col += gold * br * 1.4;
    alpha += br * 0.95;

    // --- absorption lines inside the frame (black bars across the node) ---
    float inFrame = step(abs(p.x), 0.17) * step(abs(p.y), 0.17);
    if (inFrame > 0.5) {
      // sharpen: soft when only coarsely aligned, razor-thin when fine-aligned
      float soft = mix(0.055, 0.006, clamp(uFine, 0.0, 1.0));
      float lines = 0.0;
      for (int i = 0; i < 5; i++) {
        float fi = float(i);
        float y = -0.1 + fi * 0.05;
        lines += exp(-pow((p.y - y) / soft, 2.0));
      }
      lines *= uCoarse;
      // absorption = subtractive look: dark bars over a faint gold wash
      col += gold * 0.1 * uCoarse;
      col -= vec3(0.9, 0.8, 0.7) * lines * 0.55;
      alpha += (0.12 * uCoarse + lines * 0.5);

      // crosshair tick at exact centre
      float tick = step(abs(p.x), uPixel.x * 1.0) * step(abs(p.y), 0.02)
                 + step(abs(p.y), uPixel.y * 1.0) * step(abs(p.x), 0.02);
      col += gold * tick;
      alpha += tick * 0.8;
    }

    // --- full-spectrum flash on lock ---
    if (uFlash > 0.001) {
      float hue = vUv.x;
      vec3 spec = vec3(
        smoothstep(0.55, 1.0, hue) + smoothstep(0.2, 0.0, hue) * 0.6,
        smoothstep(0.15, 0.6, hue) * smoothstep(1.0, 0.62, hue),
        smoothstep(0.5, 0.05, hue)
      );
      col += (spec + vec3(0.6)) * uFlash * 1.5;
      alpha += uFlash * 0.85;
    }

    alpha *= uMode;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
  }
`;

// Photo panel: pixels grow outward from the centre, row by row.
const PHOTO_FRAGMENT = `
  uniform sampler2D uMap;
  uniform float uGrow;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv - 0.5;
    // row-by-row reveal outward from centre
    float rows = 22.0;
    float row = floor(abs(p.y) * rows) / rows;
    float gate = step(row, uGrow * 0.52);
    float colGate = smoothstep(uGrow * 0.62, uGrow * 0.62 - 0.08, abs(p.x));
    float reveal = gate * colGate;
    if (reveal < 0.02) discard;
    vec4 tex = texture2D(uMap, vUv);
    // scan edge highlight at the growth front
    float front = smoothstep(0.02, 0.0, abs(row - uGrow * 0.52));
    vec3 col = tex.rgb + vec3(1.0, 0.86, 0.5) * front * 0.7;
    gl_FragColor = vec4(col, tex.a * reveal * uOpacity);
  }
`;

const TEXT_VERTEX = `
  attribute float aSeed;
  uniform float uPixelRatio;
  uniform float uRise;
  varying float vSeed;
  void main() {
    vSeed = aSeed;
    vec3 p = position;
    p.y += uRise * (6.0 + aSeed * 26.0);
    p.x += sin(uRise * 3.0 + aSeed * 20.0) * 1.6;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = 2.4 * uPixelRatio * (300.0 / max(1.0, -mv.z));
    gl_Position = projectionMatrix * mv;
  }
`;

const TEXT_FRAGMENT = `
  uniform float uAlpha;
  uniform float uRise;
  varying float vSeed;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float d = 1.0 - smoothstep(0.0, 0.8, length(q));
    // evaporate: fade as they rise
    float life = 1.0 - smoothstep(0.45, 1.0, uRise + vSeed * 0.3);
    float a = d * uAlpha * life;
    if (a < 0.01) discard;
    gl_FragColor = vec4(0.72, 0.88, 1.0, a);
  }
`;

function makePhotoTexture(memory, index) {
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!canvas) return null;
  canvas.width = 320;
  canvas.height = 240;
  const ctx = canvas.getContext('2d');
  const hue = memory?.energyColor || '#ffb24d';
  const g = ctx.createRadialGradient(160, 120, 8, 160, 120, 190);
  g.addColorStop(0, '#fff8ec');
  g.addColorStop(0.32, hue);
  g.addColorStop(0.78, '#2a1636');
  g.addColorStop(1, '#07060f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 320, 240);
  // filament streaks so the photo reads as a cosmic-web capture
  ctx.globalAlpha = 0.5;
  for (let i = 0; i < 7; i++) {
    ctx.strokeStyle = i % 2 ? 'rgba(160,205,255,0.55)' : 'rgba(255,196,110,0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(160, 120);
    const a = (i / 7) * Math.PI * 2 + 0.4;
    ctx.lineTo(160 + Math.cos(a) * 190, 120 + Math.sin(a) * 150);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(255,214,140,0.85)';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, 300, 220);
  ctx.fillStyle = 'rgba(255,250,240,0.95)';
  ctx.font = 'bold 20px "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${index + 1} · ${memory?.title || '记忆节点'}`, 160, 128);
  ctx.font = '13px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(255,236,200,0.6)';
  ctx.fillText(memory?.ageLabel || '', 160, 154);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function sampleTextParticles(text, max = 620) {
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!canvas) return [];
  canvas.width = 256;
  canvas.height = 56;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 56);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 30px "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 28);
  const data = ctx.getImageData(0, 0, 256, 56).data;
  const pts = [];
  for (let y = 0; y < 56 && pts.length < max; y += 2) {
    for (let x = 0; x < 256 && pts.length < max; x += 2) {
      if (data[(y * 256 + x) * 4 + 3] > 128) pts.push([(x / 256 - 0.5), (0.5 - y / 56)]);
    }
  }
  return pts;
}

export function createSpectralSharpen(options = {}) {
  const commonPrefix = options.commonPrefix || '';
  const memories = options.memories || [];
  const group = new THREE.Group();
  group.name = 'spectralSharpen';
  const overlayGroup = new THREE.Group();
  const worldGroup = new THREE.Group();
  group.add(overlayGroup, worldGroup);
  const disposables = [];

  const overlayGeo = new THREE.PlaneGeometry(2, 2);
  const overlayMat = new THREE.ShaderMaterial({
    vertexShader: OVERLAY_VERTEX,
    fragmentShader: OVERLAY_FRAGMENT,
    uniforms: {
      uMode: { value: 0 },
      uTime: { value: 0 },
      uCoarse: { value: 0 },
      uFine: { value: 0 },
      uFlash: { value: 0 },
      uPixel: { value: new THREE.Vector2(0.001, 0.001) }
    },
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.NormalBlending
  });
  const overlay = new THREE.Mesh(overlayGeo, overlayMat);
  overlay.frustumCulled = false;
  overlay.renderOrder = 999;
  overlayGroup.add(overlay);
  disposables.push(overlayGeo, overlayMat);

  const photoGeo = new THREE.PlaneGeometry(1, 0.75);
  disposables.push(photoGeo);

  const state = {
    active: false,
    mode: 0,
    coarse: 0,
    fine: 0,
    flash: 0,
    holdFine: 0,
    revealed: new Set(),
    photos: [],
    panel: null,
    text: null,
    textRise: 0,
    target: null
  };

  function clearPanel() {
    if (state.panel) {
      worldGroup.remove(state.panel.group);
      state.panel.material.dispose();
      state.panel = null;
    }
    if (state.text) {
      state.text.geo.dispose();
      state.text.mat.dispose();
      state.text = null;
    }
  }

  function growPhoto(node, memory, camera) {
    clearPanel();
    const index = node.memoryIndex ?? 0;
    let tex = state.photos[index];
    if (!tex) {
      tex = makePhotoTexture(memory, index);
      state.photos[index] = tex;
    }
    const mat = new THREE.ShaderMaterial({
      vertexShader: OVERLAY_VERTEX,
      fragmentShader: PHOTO_FRAGMENT,
      uniforms: {
        uMap: { value: tex },
        uGrow: { value: 0 },
        uOpacity: { value: 1 }
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(photoGeo, mat);
    const g = new THREE.Group();
    g.add(mesh);
    const dist = camera.position.distanceTo(node.position);
    const scale = Math.max(60, dist * 0.16);
    g.position.copy(node.position);
    g.scale.setScalar(scale);
    worldGroup.add(g);
    state.panel = { group: g, mesh, material: mat, grow: 0, node };

    const pts = sampleTextParticles(memory?.title || '');
    if (pts.length) {
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(pts.length * 3);
      const seed = new Float32Array(pts.length);
      for (let i = 0; i < pts.length; i++) {
        pos[i * 3] = pts[i][0];
        pos[i * 3 + 1] = pts[i][1] * 0.75 - 0.5;
        pos[i * 3 + 2] = 0.02;
        seed[i] = rand(0, 1);
      }
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
      const mat2 = new THREE.ShaderMaterial({
        vertexShader: TEXT_VERTEX,
        fragmentShader: TEXT_FRAGMENT,
        uniforms: {
          uPixelRatio: { value: 1 },
          uRise: { value: 0 },
          uAlpha: { value: 0.95 }
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const pointsObj = new THREE.Points(geo, mat2);
      g.add(pointsObj);
      state.text = { points: pointsObj, geo, mat: mat2 };
      state.textRise = 0;
    }
  }

  const fwd = new THREE.Vector3();
  const toNode = new THREE.Vector3();
  const viewDir = new THREE.Vector3();

  const api = {
    object3D: group,
    drawCalls: 3,
    revealedCount: () => state.revealed.size,
    isActive: () => state.active,
    hasPanel: () => Boolean(state.panel),
    setPixelRatio(v) {
      if (state.text) state.text.mat.uniforms.uPixelRatio.value = v;
      api._pixelRatio = v;
    },
    setViewport(width, height) {
      overlayMat.uniforms.uPixel.value.set(1 / Math.max(1, width), 1 / Math.max(1, height));
    },
    activate() {
      state.active = true;
    },
    deactivate() {
      state.active = false;
      state.holdFine = 0;
    },
    dismiss() {
      if (!state.panel) return false;
      clearPanel();
      return true;
    },
    update(dt, time, camera, nodes, onReveal, onFeedback) {
      overlayMat.uniforms.uTime.value = time;
      // overlay pinned to the camera near-plane
      camera.getWorldDirection(viewDir);
      const d = Math.max(0.6, camera.near * 2.2);
      const h = 2 * d * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
      overlayGroup.position.copy(camera.position).addScaledVector(viewDir, d);
      overlayGroup.quaternion.copy(camera.quaternion);
      overlayGroup.scale.set(h * camera.aspect * 0.5, h * 0.5, 1);

      const targetMode = state.active ? 1 : 0;
      state.mode += (targetMode - state.mode) * (1 - Math.exp(-dt * 12));
      overlayMat.uniforms.uMode.value = state.mode;

      // pick the nearest un-revealed node inside the frame
      let best = null;
      let bestAngle = Infinity;
      if (state.active) {
        camera.getWorldDirection(fwd);
        for (const node of nodes) {
          if (state.revealed.has(node.memoryIndex)) continue;
          toNode.copy(node.position).sub(camera.position);
          const dist = toNode.length();
          if (dist > node.unlockDistance * 7) continue;
          toNode.normalize();
          const ang = Math.acos(THREE.MathUtils.clamp(fwd.dot(toNode), -1, 1));
          if (ang < bestAngle) {
            bestAngle = ang;
            best = node;
          }
        }
      }
      state.target = best;

      const coarseOn = best !== null && bestAngle < COARSE_RAD;
      const fineOn = best !== null && bestAngle < FINE_RAD;
      state.coarse += ((coarseOn ? 1 : 0) - state.coarse) * (1 - Math.exp(-dt * 9));
      state.fine += ((fineOn ? 1 : 0) - state.fine) * (1 - Math.exp(-dt * 9));
      overlayMat.uniforms.uCoarse.value = state.coarse;
      overlayMat.uniforms.uFine.value = state.fine;

      if (coarseOn && !state._wasCoarse) onFeedback?.('coarse');
      state._wasCoarse = coarseOn;

      if (fineOn && best) {
        state.holdFine += dt;
        if (state.holdFine > 0.25 && !state.revealed.has(best.memoryIndex)) {
          state.revealed.add(best.memoryIndex);
          state.flash = 1;
          const memory = memories[best.memoryIndex] || {};
          growPhoto(best, memory, camera);
          onFeedback?.('lock');
          onReveal?.(best, memory, state.revealed.size);
        }
      } else {
        state.holdFine = Math.max(0, state.holdFine - dt * 2);
      }

      // 0.2s flash
      state.flash = Math.max(0, state.flash - dt / 0.2);
      overlayMat.uniforms.uFlash.value = state.flash;

      if (state.panel) {
        const p = state.panel;
        p.grow = Math.min(1, p.grow + dt / 0.5);   // 0.5s grow
        p.material.uniforms.uGrow.value = p.grow;
        p.group.quaternion.copy(camera.quaternion);
        if (state.text) {
          state.textRise = Math.min(1.4, state.textRise + dt * 0.28);
          state.text.mat.uniforms.uRise.value = state.textRise;
          if (api._pixelRatio) state.text.mat.uniforms.uPixelRatio.value = api._pixelRatio;
        }
      }
    },
    photoTextures: () => state.photos,
    dispose() {
      clearPanel();
      for (const d of disposables) d.dispose?.();
      for (const t of state.photos) t?.dispose?.();
      state.photos.length = 0;
      disposables.length = 0;
      group.removeFromParent();
    }
  };

  return api;
}
