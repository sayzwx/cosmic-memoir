import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
import { eraPalette } from './redshiftColor.js';

const CRYSTAL_VERTEX = `
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const CRYSTAL_FRAGMENT = `
  uniform vec3 uColor;
  uniform vec3 uHotColor;
  uniform float uTime;
  uniform float uEnergy;
  uniform float uAlpha;
  uniform vec2 uSeed;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec2 vUv;

  float cm_hash(vec2 p);
  float cm_fbm6(vec2 p);

  void main() {
    float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 2.2);
    float grain = cm_fbm6(vUv * 3.0 + uSeed + vec2(uTime * 0.12, 0.0));
    vec3 color = uColor * (0.4 + grain * 0.55);
    color += uHotColor * fresnel * (0.7 + uEnergy * 0.9);
    float sparkle = pow(cm_hash(floor(vUv * 9.0 + uSeed * 3.0)), 26.0) * uEnergy;
    color += vec3(1.0) * sparkle * 0.7;
    float alpha = (0.82 + fresnel * 0.18) * uAlpha;
    if (alpha < 0.006) discard;
    gl_FragColor = vec4(color, alpha);
  }
`;

const SCREEN_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SCREEN_FRAGMENT = `
  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform float uOpen;
  uniform float uTime;
  uniform vec3 uTint;
  uniform float uTune;      // 0=未对齐, 1=已对齐
  uniform float uTuneTarget; // 目标光谱线位置 (0-1 映射)
  uniform float uTuneCur;    // 当前光谱线位置
  varying vec2 vUv;

  vec3 cm_spectralDispersion(vec2 p);
  float cm_fbm6(vec2 p);

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float openRadius = uOpen * 1.15;
    float gate = smoothstep(openRadius + 0.02, openRadius - 0.02, r);
    vec2 photoUv = vUv;
    vec4 photo = texture2D(uMap, photoUv);
    if (uHasMap < 0.5) {
      photo = vec4(uTint * (0.5 + cm_fbm6(vUv * 4.0 + uTime * 0.05) * 0.6), 1.0);
    }
    if (uTune < 0.999) {
      float misalign = 1.0 - uTune;
      vec2 shift = vec2((uTuneCur - 0.5) * 0.06 * (1.0 + misalign * 2.0), 0.0);
      vec2 offsetUv = vUv - shift * misalign;
      vec4 shifted = texture2D(uMap, offsetUv);
      if (uHasMap < 0.5) {
        shifted = vec4(uTint * (0.5 + cm_fbm6(offsetUv * 4.0 + uTime * 0.05) * 0.6), 1.0);
      }
      photo = mix(photo, shifted, misalign * 0.7);
      float streak = exp(-abs(p.x + (uTuneCur - 0.5) * 2.0) * 26.0);
      photo.rgb += vec3(0.4, 0.7, 1.0) * streak * misalign * 0.5;
    }
    float frameWidth = 0.015 + (1.0 - uOpen) * 0.02;
    float frame = smoothstep(frameWidth, 0.0, abs(r - 0.94));
    vec3 dispersion = cm_spectralDispersion(p);
    vec3 color = mix(photo.rgb, dispersion, frame * 0.85);
    color += dispersion * exp(-abs(r - 0.94) * 46.0) * 0.5 * uOpen;
    float targetLine = exp(-abs(p.x - (uTuneTarget - 0.5) * 2.0) * 60.0);
    float curLine = exp(-abs(p.x - (uTuneCur - 0.5) * 2.0) * 60.0);
    color += vec3(1.0, 0.98, 0.85) * targetLine * 0.6 * uOpen;
    color += vec3(0.55, 0.75, 1.0) * curLine * (0.4 + uTune * 0.6) * uOpen;
    float alpha = max(photo.a, frame) * gate * uOpen;
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(color, alpha);
  }
`;

function generateEraTexture(name, tintHex) {
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!canvas) return null;
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  const palette = eraPalette(name);
  const baseR = Math.round(palette.base[0] * 255);
  const baseG = Math.round(palette.base[1] * 255);
  const baseB = Math.round(palette.base[2] * 255);
  const detailR = Math.round(palette.detail[0] * 255);
  const detailG = Math.round(palette.detail[1] * 255);
  const detailB = Math.round(palette.detail[2] * 255);
  const gradient = ctx.createRadialGradient(128, 96, 8, 128, 96, 140);
  gradient.addColorStop(0, `rgb(${detailR},${detailG},${detailB})`);
  gradient.addColorStop(0.55, `rgb(${baseR},${baseG},${baseB})`);
  gradient.addColorStop(1, `rgb(${Math.round(baseR * 0.35)},${Math.round(baseG * 0.35)},${Math.round(baseB * 0.4)})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 192);
  if (name === 'galaxyFormation') {
    ctx.strokeStyle = `rgba(${detailR},${detailG},${detailB},0.5)`;
    for (let i = 0; i < 3; i++) {
      ctx.lineWidth = 1 + i;
      ctx.beginPath();
      ctx.ellipse(128, 96, 30 + i * 18, 14 + i * 8, 0.4, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (name === 'counterflow') {
    ctx.strokeStyle = 'rgba(190,230,255,0.55)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.arc(128, 96, 14 + i * 13, i * 0.7, i * 0.7 + 4.6);
      ctx.stroke();
    }
  } else if (name === 'heatDeath') {
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = `rgba(120,40,40,${0.2 + Math.random() * 0.5})`;
      ctx.fillRect(Math.random() * 256, Math.random() * 192, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
  } else if (name === 'primalPlasma') {
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(190,225,255,${0.15 + Math.random() * 0.4})`;
      ctx.beginPath();
      ctx.arc(Math.random() * 256, Math.random() * 192, 2 + Math.random() * 7, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildCrystal(shape, tintHex, size = 1, commonPrefix = '') {
  const color = new THREE.Color(tintHex || '#ffffff');
  const hot = new THREE.Color('#ffffff');
  const group = new THREE.Group();
  const uSeed = new THREE.Vector2(Math.random() * 10, Math.random() * 10);
  const crystalMaterial = new THREE.ShaderMaterial({
    vertexShader: CRYSTAL_VERTEX,
    fragmentShader: commonPrefix + '\n' + CRYSTAL_FRAGMENT,
    uniforms: {
      uColor: { value: color },
      uHotColor: { value: hot },
      uTime: { value: 0 },
      uEnergy: { value: 0 },
      uAlpha: { value: 0 },
      uSeed: { value: uSeed }
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  });

  let geometry;
  let extras = [];
  if (shape === 'tetrahedron') {
    geometry = new THREE.TetrahedronGeometry(22 * size, 0);
  } else if (shape === 'hexahedron') {
    geometry = new THREE.BoxGeometry(26 * size, 26 * size, 26 * size);
  } else if (shape === 'octagram') {
    geometry = new THREE.OctahedronGeometry(12 * size, 0);
    const spikeMat = crystalMaterial.clone();
    const spikeGeo = new THREE.BoxGeometry(2.2, 34 * size, 2.2);
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const spike = new THREE.Mesh(spikeGeo, spikeMat);
      spike.rotation.z = angle;
      spike.position.set(Math.cos(angle) * 15 * size, Math.sin(angle) * 15 * size, 0);
      extras.push(spike);
    }
  } else if (shape === 'doubleHelix') {
    geometry = new THREE.OctahedronGeometry(10 * size, 0);
    const helixPointsA = [];
    const helixPointsB = [];
    for (let i = 0; i <= 80; i++) {
      const t = i / 80;
      const angle = t * Math.PI * 7;
      const r = 15 * size * (1 - t * 0.4);
      helixPointsA.push(new THREE.Vector3(Math.cos(angle) * r, (t - 0.5) * 52 * size, Math.sin(angle) * r));
      helixPointsB.push(new THREE.Vector3(Math.cos(angle + Math.PI) * r, (t - 0.5) * 52 * size, Math.sin(angle + Math.PI) * r));
    }
    const helixA = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(helixPointsA),
      new THREE.LineBasicMaterial({ color: 0x5ce1ff, transparent: true, opacity: 0, depthWrite: false })
    );
    const helixB = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(helixPointsB),
      new THREE.LineBasicMaterial({ color: 0xff6a5c, transparent: true, opacity: 0, depthWrite: false })
    );
    extras.push(helixA, helixB);
  } else if (shape === 'dodecahedronFrag') {
    geometry = new THREE.DodecahedronGeometry(20 * size, 0);
    const fragMat = crystalMaterial.clone();
    const fragGeometry = new THREE.TetrahedronGeometry(8 * size, 0);
    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * Math.PI * 2 + Math.random() * 0.6;
      const frag = new THREE.Mesh(fragGeometry, fragMat);
      frag.position.set(Math.cos(angle) * 32 * size, (Math.random() - 0.5) * 24 * size, Math.sin(angle) * 20 * size);
      frag.userData.basePosition = frag.position.clone();
      extras.push(frag);
    }
    const crackMat = new THREE.MeshBasicMaterial({
      color: 0xff3a2a,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const crack = new THREE.Mesh(new THREE.SphereGeometry(20.6 * size, 16, 12), crackMat);
    extras.push(crack);
  } else {
    geometry = new THREE.TetrahedronGeometry(18 * size, 0);
  }

  const crystal = new THREE.Mesh(geometry, crystalMaterial);
  group.add(crystal);
  extras.forEach(item => group.add(item));

  const outline = new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.05, depthWrite: false })
  );
  outline.renderOrder = 2;
  group.add(outline);

  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(80 * size, 80 * size),
    new THREE.MeshBasicMaterial({
      color: tintHex || '#ffffff',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
  glow.position.z = -2;
  group.add(glow);

  return { group, crystal, crystalMaterial, outline, glow, extras, uSeed };
}

export function createSpectralRemnants(options = {}) {
  const data = options.data || [];
  const quality = options.quality || 'high';
  const reducedMotion = Boolean(options.reducedMotion);
  const onReveal = options.onReveal || null;
  const onExpand = options.onExpand || null;
  const commonPrefix = options.commonPrefix || '';

  const object3D = new THREE.Group();
  const remnants = [];
  const pickTargets = [];
  let singularity = null;

  for (const item of data) {
    const tint = item.energyColor || '#ffffff';
    const built = buildCrystal(item.crystalShape || 'tetrahedron', tint, item.crystalShape === 'octagram' ? 0.9 : 1, commonPrefix);
    const photoTexture = generateEraTexture(item.eraTexture, tint);
    const screenMaterial = new THREE.ShaderMaterial({
      vertexShader: SCREEN_VERTEX,
      fragmentShader: commonPrefix + '\n' + SCREEN_FRAGMENT,
      uniforms: {
        uMap: { value: photoTexture || null },
        uHasMap: { value: photoTexture ? 1 : 0 },
        uOpen: { value: 0 },
        uTime: { value: 0 },
        uTint: { value: new THREE.Color(tint) },
        uTune: { value: 0 },
        uTuneTarget: { value: 0.5 },
        uTuneCur: { value: 0.5 }
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(150, 110), screenMaterial);
    screen.visible = false;
    screen.renderOrder = 12;

    const hit = new THREE.Mesh(
      new THREE.PlaneGeometry(64, 64),
      new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide })
    );
    hit.userData.remnant = null;
    built.group.add(hit);

    const particleCount = quality === 'low' ? 40 : 120;
    const particlePositions = new Float32Array(particleCount * 3);
    const particleSpeeds = new Float32Array(particleCount);
    for (let i = 0; i < particleCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 26;
      particlePositions[i * 3] = Math.cos(a) * r;
      particlePositions[i * 3 + 1] = (Math.random() - 0.5) * 10;
      particlePositions[i * 3 + 2] = Math.sin(a) * r;
      particleSpeeds[i] = 12 + Math.random() * 22;
    }
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
    const particleMaterial = new THREE.PointsMaterial({
      color: tint,
      size: 1.4,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: false
    });
    const particles = new THREE.Points(particleGeometry, particleMaterial);
    built.group.add(particles);

    built.group.position.x = (item.axisT !== null && item.axisT !== undefined)
      ? THREE.MathUtils.lerp(-options.extentX || 700, options.extentX || 700, item.axisT)
      : 0;
    built.group.position.y = -30;
    built.group.position.z = 0;
    built.group.scale.setScalar(0.01);

    const remnant = {
      data: item,
      group: built.group,
      crystal: built.crystal,
      crystalMaterial: built.crystalMaterial,
      outline: built.outline,
      glow: built.glow,
      extras: built.extras,
      screen,
      screenMaterial,
      screenTexture: photoTexture,
      hit,
      particles,
      particleGeometry,
      particleMaterial,
      particleSpeeds,
      particlePositions,
      progress: 0,
      targetProgress: 0,
      open: 0,
      enabled: item.crystalShape !== 'doubleHelix',
      expanded: false,
      revealTime: 0,
      axisT: item.axisT,
      converged: 0,
      tuned: false,
      tuneTarget: item.axisT ?? 0.5
    };
    hit.userData.remnant = remnant;
    object3D.add(built.group);
    object3D.add(screen);
    remnants.push(remnant);
    pickTargets.push(hit);
  }

  const api = {
    object3D,
    remnants,
    pickTargets,
    drawCalls: remnants.length * 5,
    setAxisT(axisT) {
      for (const remnant of remnants) {
        if (!remnant.enabled) {
          remnant.targetProgress = 0;
          continue;
        }
        const t = remnant.axisT;
        if (t === null || t === undefined) {
          remnant.targetProgress = 0;
          continue;
        }
        const d = Math.abs(axisT - t);
        remnant.targetProgress = d < 0.05 ? 1 : (d < 0.16 ? (0.16 - d) / 0.11 : 0);
      }
    },
    countRevealed() {
      return remnants.filter(item => item.enabled && item.progress > 0.9 && item.data.crystalShape !== 'dodecahedronFrag').length;
    },
    getTerminal() {
      return remnants.find(item => item.data.crystalShape === 'dodecahedronFrag') || null;
    },
    awakenTerminal() {
      const terminal = this.getTerminal();
      if (!terminal || terminal.enabled) return terminal || null;
      terminal.enabled = true;
      terminal.targetProgress = 0;
      terminal.awakened = true;
      return terminal;
    },
    composeSingularityPhoto() {
      const sources = remnants.filter(item => item.screenTexture && item.data.crystalShape !== 'dodecahedronFrag');
      const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
      if (!canvas || !sources.length) return null;
      canvas.width = 512;
      canvas.height = 384;
      const ctx = canvas.getContext('2d');
      const cells = Math.min(sources.length, 4);
      const cols = 2;
      const rows = Math.ceil(cells / cols);
      for (let i = 0; i < cells; i++) {
        const tex = sources[i].screenTexture;
        if (!tex?.image) continue;
        const cellW = canvas.width / cols;
        const cellH = canvas.height / rows;
        ctx.globalAlpha = 0.92;
        ctx.drawImage(tex.image, (i % cols) * cellW, Math.floor(i / cols) * cellH, cellW, cellH);
      }
      ctx.globalAlpha = 1;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      return texture;
    },
    beginSingularity(terminal, onDone = null) {
      if (!terminal) return false;
      singularity = {
        terminal,
        agg: 0,
        duration: 2.2,
        done: false,
        onDone
      };
      for (const remnant of remnants) {
        if (remnant !== terminal && remnant.screen) {
          remnant._aggFrom = remnant.screen.position.clone();
          remnant.screen.visible = true;
        }
      }
      return true;
    },
    enableCounterflow() {
      const remnant = remnants.find(item => item.data.crystalShape === 'doubleHelix');
      if (!remnant || remnant.enabled) return remnant || null;
      remnant.enabled = true;
      remnant.converged = 0;
      remnant.targetProgress = 1;
      remnant.group.position.x = 0;
      remnant.group.position.y = -30;
      remnant.group.position.z = 0;
      return remnant;
    },
    isCounterflowRevealed() {
      const remnant = remnants.find(item => item.data.crystalShape === 'doubleHelix');
      return Boolean(remnant && remnant.enabled && remnant.progress > 0.9);
    },
    update(deltaTime, elapsedTime) {
      for (const remnant of remnants) {
        remnant.progress += (remnant.targetProgress - remnant.progress) * (1 - Math.exp(-deltaTime * 3.4));
        if (Math.abs(remnant.targetProgress - remnant.progress) < 0.004) remnant.progress = remnant.targetProgress;
        const p = remnant.progress;
        remnant.revealTime += deltaTime;
        const scale = 0.01 + p * (0.85 + Math.sin(elapsedTime * 1.4) * 0.05 * p);
        const tAxis = remnant.axisT;
        let strain = 1;
        let squash = 1;
        if (tAxis !== null && tAxis !== undefined) {
          strain = 1 + (0.5 - tAxis) * 0.55;
          squash = 1 + (tAxis - 0.5) * 0.7;
        }
        remnant.group.scale.set(
          reducedMotion ? Math.max(scale * strain, 0.01) : scale * strain,
          reducedMotion ? Math.max(scale * squash, 0.01) : scale * squash,
          reducedMotion ? Math.max(scale * strain, 0.01) : scale * strain
        );
        remnant.crystalMaterial.uniforms.uEnergy.value = p;
        remnant.crystalMaterial.uniforms.uAlpha.value = 0.15 + p * 0.85;
        remnant.crystalMaterial.uniforms.uTime.value = elapsedTime;
        remnant.outline.material.opacity = 0.05 + p * 0.28;
        remnant.glow.material.opacity = p * 0.4;
        remnant.particleMaterial.opacity = p * 0.9;
        for (const extra of remnant.extras) {
          if (extra.geometry && extra.geometry.type === 'TetrahedronGeometry' && extra.userData.basePosition) {
            extra.position.y = extra.userData.basePosition.y + Math.sin(elapsedTime * 0.8 + extra.userData.basePosition.x) * 3 * p;
            extra.rotation.x += deltaTime * 0.4;
            extra.rotation.z += deltaTime * 0.5;
          }
        }
        if (remnant.data.crystalShape === 'dodecahedronFrag') {
          const crack = remnant.extras.find(item => item.geometry.type === 'SphereGeometry');
          if (crack) crack.material.opacity = p * 0.5;
        }
        if (remnant.data.crystalShape === 'doubleHelix' && remnant.extras.length >= 2) {
          const helixA = remnant.extras[0];
          const helixB = remnant.extras[1];
          helixA.material.opacity = p * 0.95;
          helixB.material.opacity = p * 0.95;
          remnant.converged = Math.min(1, remnant.converged + deltaTime * 0.9);
          const tighten = 1 - remnant.converged * 0.6;
          helixA.scale.set(tighten, 1 + remnant.converged * 0.4, tighten);
          helixB.scale.set(tighten, 1 + remnant.converged * 0.4, tighten);
        }
        const pos = remnant.particlePositions;
        for (let i = 0; i < remnant.particleSpeeds.length; i++) {
          pos[i * 3 + 1] += remnant.particleSpeeds[i] * deltaTime * p;
          if (pos[i * 3 + 1] > 40) pos[i * 3 + 1] = -30;
        }
        remnant.particleGeometry.attributes.position.needsUpdate = true;
        if (p >= 0.98 && remnant.revealTime > 0.5 && onReveal && !remnant.revealSent) {
          remnant.revealSent = true;
          onReveal(remnant);
        }
        if (remnant.open > 0) {
          remnant.open = Math.min(1, remnant.open + deltaTime * 1.6);
          remnant.screenMaterial.uniforms.uOpen.value = remnant.open;
          remnant.screenMaterial.uniforms.uTime.value = elapsedTime;
          if (remnant.open >= 1 && onExpand && !remnant.expandSent) {
            remnant.expandSent = true;
            onExpand(remnant);
          }
        }
      }
      if (singularity) {
        singularity.agg += deltaTime / Math.max(0.001, singularity.duration);
        const t = Math.min(1, singularity.agg);
        for (const remnant of remnants) {
          if (remnant === singularity.terminal || !remnant.screen) continue;
          const src = remnant._aggFrom || (remnant._aggFrom = remnant.screen.position.clone());
          remnant.screen.position.lerpVectors(src, singularity.terminal.screen.position, t);
          remnant.screen.scale.setScalar(Math.max(0.05, 1 - t * 0.8));
          remnant.screenMaterial.uniforms.uOpen.value = Math.max(remnant.open, 1 - t);
          remnant.screen.visible = t < 1;
        }
        if (t >= 1 && !singularity.done) {
          singularity.done = true;
          if (singularity.onDone) singularity.onDone(singularity.terminal);
        }
      }
    },
    expand(remnant) {
      if (!remnant || remnant.expanded) return false;
      remnant.expanded = true;
      remnant.screen.visible = true;
      remnant.screen.position.copy(remnant.group.position);
      remnant.screen.position.z = remnant.group.position.z + 6;
      remnant.screen.quaternion.identity();
      remnant.open = 0.001;
      return true;
    },
    collapse(remnant) {
      if (!remnant || !remnant.expanded) return false;
      remnant.expanded = false;
      remnant.screen.visible = false;
      remnant.open = 0;
      remnant.screenMaterial.uniforms.uOpen.value = 0;
      remnant.expandSent = false;
      return true;
    },
    setTune(remnant, currentAxisT) {
      if (!remnant || !remnant.screen.visible) return null;
      const cur = THREE.MathUtils.clamp(Number(currentAxisT) || 0, 0, 1);
      remnant.screenMaterial.uniforms.uTuneCur.value = cur;
      remnant.screenMaterial.uniforms.uTuneTarget.value = remnant.tuneTarget;
      const error = Math.abs(cur - remnant.tuneTarget);
      const aligned = error <= 0.05;
      const wasAligned = remnant.tuned;
      remnant.tuned = aligned;
      remnant.screenMaterial.uniforms.uTune.value = aligned ? 1 : 0;
      return { aligned, error, becameAligned: aligned && !wasAligned };
    },
    setReducedMotion(value) {
      if (value) {
        for (const remnant of remnants) remnant.particleMaterial.opacity = 0;
      }
    },
    dispose() {
      for (const remnant of remnants) {
        object3D.remove(remnant.group, remnant.screen);
        remnant.crystalMaterial.dispose();
        remnant.outline.geometry.dispose();
        remnant.outline.material.dispose();
        remnant.glow.geometry.dispose();
        remnant.glow.material.dispose();
        remnant.particleGeometry.dispose();
        remnant.particleMaterial.dispose();
        remnant.screenMaterial.dispose();
        remnant.screen.geometry.dispose();
        remnant.hit.geometry.dispose();
        remnant.hit.material.dispose();
        if (remnant.screenTexture) remnant.screenTexture.dispose();
        for (const extra of remnant.extras) {
          extra.geometry?.dispose();
          extra.material?.dispose();
        }
        remnant.crystal.geometry.dispose();
      }
      remnants.length = 0;
      pickTargets.length = 0;
    }
  };

  return api;
}
