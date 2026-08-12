import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

// Multi-photo extraction ("将这几个展开"): taking a photo out of a spectral
// crystal now fans out a whole sequence — the five era cards arrange into a
// 2-row photo wall (3 + 2) in front of the crystal. Each card flips/zooms in
// with a staggered delay, the extracted memory lands in the gold-framed centre
// slot, and clicking a card enlarges it while the others dim.
// All sources are canvas gradient cards (the memories' src fields are null).

const CARD_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CARD_FRAGMENT = `
  uniform sampler2D uMap;
  uniform float uOpacity;
  uniform float uDim;
  varying vec2 vUv;
  void main() {
    vec4 tex = texture2D(uMap, vUv);
    vec3 col = tex.rgb * mix(1.0, 0.30, uDim);
    gl_FragColor = vec4(col, tex.a * uOpacity);
  }
`;

function drawCardCanvas(memory, index, count, focus) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');
  const hue = memory?.energyColor || '#7ec8ff';

  // era gradient
  const g = ctx.createRadialGradient(256, 160, 16, 256, 160, 320);
  g.addColorStop(0, '#fff6e8');
  g.addColorStop(0.34, hue);
  g.addColorStop(0.78, '#241234');
  g.addColorStop(1, '#07060f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 384);

  // cosmic-web filament streaks from the core
  ctx.globalAlpha = 0.45;
  for (let i = 0; i < 9; i++) {
    ctx.strokeStyle = i % 2 ? 'rgba(160,205,255,0.55)' : 'rgba(255,196,110,0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(256, 160);
    const a = (i / 9) * Math.PI * 2 + 0.4;
    ctx.lineTo(256 + Math.cos(a) * 300, 160 + Math.sin(a) * 240);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // caption plate
  ctx.fillStyle = 'rgba(8,6,18,0.58)';
  ctx.fillRect(18, 214, 476, 152);

  // frame: gold double border on the extracted card, faint white otherwise
  ctx.strokeStyle = focus ? 'rgba(255,214,120,0.95)' : 'rgba(255,236,200,0.38)';
  ctx.lineWidth = focus ? 4 : 2;
  ctx.strokeRect(10, 10, 492, 364);
  if (focus) {
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255,214,120,0.55)';
    ctx.strokeRect(22, 22, 468, 340);
  }

  // index chip
  ctx.font = '600 20px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.textAlign = 'left';
  ctx.fillText(`${String(index + 1).padStart(2, '0')} / ${String(count).padStart(2, '0')}`, 32, 44);

  // title / age / caption
  ctx.textAlign = 'center';
  ctx.font = 'bold 34px "Noto Serif SC", serif';
  ctx.fillStyle = '#fffaf0';
  ctx.fillText(memory?.title || '记忆节点', 256, 268);
  ctx.font = '16px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(255,236,200,0.75)';
  ctx.fillText(memory?.ageLabel || '', 256, 300);
  ctx.font = 'italic 22px "Noto Serif SC", serif';
  ctx.fillStyle = 'rgba(255,244,224,0.92)';
  ctx.fillText(`「${memory?.caption || ''}」`, 256, 336);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// card slots in local units (card = 1 x 0.75, gap 0.18)
const SLOTS = [
  { x: 0.00, y: 0.46 },   // centre — the extracted memory
  { x: -1.16, y: 0.46 },  // top-left
  { x: 1.16, y: 0.46 },   // top-right
  { x: -0.58, y: -0.50 }, // bottom-left
  { x: 0.58, y: -0.50 }   // bottom-right
];

const smoothstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function createPhotoSequence(options = {}) {
  const memories = options.memories || [];
  const group = new THREE.Group();
  group.name = 'photoSequence';
  group.visible = false;
  const disposables = [];

  const state = {
    open: false,
    born: 0,
    cards: [],
    cardGeo: null,
    focusIndex: 0,
    enlarged: -1,
    node: null
  };

  function clearCards() {
    if (state.cardGeo) {
      state.cardGeo.dispose();
      state.cardGeo = null;
    }
    for (const card of state.cards) {
      group.remove(card.group);
      card.material.dispose();
      card.texture?.dispose();
    }
    state.cards.length = 0;
  }

  function open(node, focusIndex, time) {
    close();
    if (!memories.length) return;
    state.open = true;
    state.node = node;
    state.focusIndex = Math.max(0, Math.min(memories.length - 1, focusIndex || 0));
    state.enlarged = -1;
    state.born = Number.isFinite(time) ? time : 0;
    group.visible = true;
    group.position.copy(node.position);

    // the extracted memory takes the centre slot; the rest fill around it
    const order = [state.focusIndex];
    for (let i = 0; i < memories.length; i++) {
      if (i !== state.focusIndex) order.push(i);
    }

    const cardGeo = new THREE.PlaneGeometry(1, 0.75);
    state.cardGeo = cardGeo;
    for (let i = 0; i < memories.length; i++) {
      const memory = memories[order[i]];
      const focus = i === 0;
      const tex = drawCardCanvas(memory, order[i], memories.length, focus);
      const mat = new THREE.ShaderMaterial({
        vertexShader: CARD_VERTEX,
        fragmentShader: CARD_FRAGMENT,
        uniforms: { uMap: { value: tex }, uOpacity: { value: 1 }, uDim: { value: 0 } },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const mesh = new THREE.Mesh(cardGeo, mat);
      mesh.renderOrder = 60;
      const slot = SLOTS[Math.min(i, SLOTS.length - 1)];
      const g = new THREE.Group();
      g.add(mesh);
      g.position.set(slot.x, slot.y, 0);
      // entrance starts collapsed at the crystal centre
      mesh.scale.setScalar(0.001);
      mesh.rotation.y = Math.PI / 2;
      g.userData = {
        slot,
        mesh,
        material: mat,
        texture: tex,
        delay: i === 0 ? 0.05 : 0.12 + i * 0.14,
        focus
      };
      group.add(g);
      state.cards.push(g.userData);
    }
  }

  function close() {
    clearCards();
    state.open = false;
    state.enlarged = -1;
    state.node = null;
    group.visible = false;
  }

  const vWorld = new THREE.Vector3();
  const vCenter = new THREE.Vector3();

  // Screen-space hit test on the photo wall (projection threshold, no raycast).
  function hitTest(x, y, camera, width, height) {
    if (!state.open) return -1;
    group.updateMatrixWorld(true);
    const s = group.scale.x;
    const hw = 0.5 * s;                  // card half-width  in world units
    const hh = 0.5 * 0.75 * s;           // card half-height in world units
    const fovScale = (height * 0.5) / Math.max(0.001, Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)));
    for (let i = 0; i < state.cards.length; i++) {
      const card = state.cards[i];
      vWorld.set(card.slot.x, card.slot.y, 0).applyMatrix4(group.matrixWorld);
      const dist = camera.position.distanceTo(vWorld);
      if (dist < 1) continue;
      const pxScale = fovScale / dist;
      const ex = Math.max(16, hw * pxScale * 1.15);
      const ey = Math.max(12, hh * pxScale * 1.15);
      const p = vCenter.copy(vWorld).project(camera);
      if (p.z > 1 || p.z < -1) continue;
      const sx = (p.x * 0.5 + 0.5) * width;
      const sy = (-p.y * 0.5 + 0.5) * height;
      if (Math.abs(x - sx) <= ex && Math.abs(y - sy) <= ey) return i;
    }
    return -1;
  }

  const api = {
    object3D: group,
    drawCalls: 0,
    isOpen: () => state.open,
    enlargedIndex: () => state.enlarged,
    open,
    close,
    setEnlarged(index) {
      if (index < 0 || index >= state.cards.length) return;
      state.enlarged = state.enlarged === index ? -1 : index;
    },
    hitTest,
    update(dt, time, camera) {
      if (!state.open) return;
      // billboard to the camera, size follows distance (keeps the wall readable)
      group.quaternion.copy(camera.quaternion);
      const dist = camera.position.distanceTo(group.position);
      group.scale.setScalar(Math.min(240, Math.max(56, dist * 0.13)));
      group.updateMatrixWorld(true);

      for (let i = 0; i < state.cards.length; i++) {
        const card = state.cards[i];
        const t = smoothstep(0, 1, (time - state.born - card.delay) / 0.5);
        const k = t * t * (3 - 2 * t);
        const mesh = card.mesh;
        mesh.rotation.y = Math.PI / 2 * (1 - k);
        mesh.position.set(0, (1 - k) * 1.1, 0);
        const enlarged = state.enlarged === i;
        const baseScale = card.focus ? 1.08 : 1;
        mesh.scale.setScalar(Math.max(0.001, k) * baseScale * (enlarged ? 1.9 : 1));
        mesh.position.z = enlarged ? 0.55 : 0;
        card.material.uniforms.uDim.value = state.enlarged >= 0 && !enlarged ? 1 : 0;
        card.material.uniforms.uOpacity.value = k;
      }
    },
    dispose() {
      close();
      for (const d of disposables) d.dispose?.();
      disposables.length = 0;
      group.removeFromParent();
    }
  };

  return api;
}
