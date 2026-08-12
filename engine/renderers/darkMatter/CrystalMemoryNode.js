import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";
import {
  MemoryCarrier,
  MEMORY_CARRIER_STATES,
  loadCarrierTexture,
} from "./MemoryCarrier.js";
import {
  CRYSTAL_VERTEX,
  CRYSTAL_FRAGMENT,
  PHOTO_VERTEX,
  PHOTO_FRAGMENT,
  ENERGY_VERTEX,
  ENERGY_FRAGMENT,
} from "./CrystalMemoryNodeShaders.js";
// 行星锚点暗影面：从顶部（靠近晶体一侧）向地平线渐暗的"暗影行星"球冠，
// 替代原来的半透明深色双面球壳（视觉上像倒扣的玻璃罩）。
const PLANET_SHADOW_VERTEX = `varying vec3 vLocal;varying vec3 vNormal;varying vec3 vView;void main(){  vLocal=position;  vec4 mv=modelViewMatrix*vec4(position,1.0);  vNormal=normalize(normalMatrix*normal);  vView=normalize(-mv.xyz);  gl_Position=projectionMatrix*mv;}`;
const PLANET_SHADOW_FRAGMENT = `uniform float uOpacity;varying vec3 vLocal;varying vec3 vNormal;varying vec3 vView;void main(){  float t=smoothstep(-0.25,0.92,vLocal.y/length(vLocal));  float facing=clamp(abs(dot(normalize(vNormal),normalize(vView))),0.0,1.0);  float rim=pow(1.0-facing,2.0);  vec3 deep=vec3(0.010,0.024,0.052);  vec3 top=vec3(0.055,0.130,0.280);  vec3 col=mix(deep,top,t*0.7);  col+=top*rim*0.5;  float alpha=clamp(uOpacity*(0.5+t*0.38+rim*0.30),0.0,1.0);  gl_FragColor=vec4(col,alpha);}`;
// 最终奇点片元：中心透亮暗核（可见背后星光）+ fresnel 亮边，
// 替代原 shader 中近纯黑、alpha≈0.92 的"黑块"分支（uVariant>3.5）。
const FINAL_CRYSTAL_FRAGMENT = `uniform vec3 uHotColor;uniform float uTime,uEnergy,uFocus,uCapture,uOpacity;varying vec3 vNormal,vView,vLocal;varying float vShard;void main(){  float facing=clamp(abs(dot(normalize(vNormal),normalize(vView))),0.0,1.0);  float fresnel=pow(1.0-facing,2.6);  float swirl=0.5+0.5*sin(dot(vLocal,vec3(2.8,8.9,-3.1))+uTime*1.6+vShard*4.0);  float caustic=0.5+0.5*sin(dot(vLocal,vec3(5.1,-3.7,6.4))+uTime*.85+vShard*2.6);  float core=pow(max(0.0,1.0-length(vLocal)*1.35),1.5);  float energy=clamp(uEnergy+uFocus*.42+uCapture*.25,0.0,1.35);  vec3 rim=uHotColor*(1.0+0.35*caustic);  vec3 dark=vec3(0.003,0.006,0.018);  vec3 base=mix(rim,dark,smoothstep(0.15,0.75,core));  base+=rim*(fresnel*.8+core*.3*swirl+energy*.12);  base+=uHotColor*0.25*pow(1.0-facing,1.5);  float alpha=clamp(uOpacity*(0.12+fresnel*.95+core*.28*(0.35+0.65*swirl)+energy*.1),0.0,1.0);  gl_FragColor=vec4(base,alpha);}`;
export const CRYSTAL_TYPES = Object.freeze({
  CORE_PRISM: "corePrism",
  TWIN_LENS: "twinLens",
  DARK_WEB_PRISON: "darkWebPrison",
  PLANET_ANCHOR: "planetAnchor",
  FINAL_SINGULARITY: "finalSingularity",
});
const TYPES = new Set(Object.values(CRYSTAL_TYPES));
const VARIANTS = Object.freeze({
  corePrism: 0,
  twinLens: 1,
  darkWebPrison: 2,
  planetAnchor: 3,
  finalSingularity: 4,
});
const clamp = (value) =>
  THREE.MathUtils.clamp(Number.isFinite(value) ? value : 0, 0, 1);
const smooth = (value) => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};
function fallbackTexture() {
  const texture = new THREE.DataTexture(
    new Uint8Array([
      18, 24, 58, 255, 105, 67, 142, 255, 38, 118, 164, 255, 228, 160, 84, 255,
    ]),
    2,
    2,
    THREE.RGBAFormat,
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}
function crystalGeometry(type, size, quality = "high") {
  const detail =
    quality === "low" ? 0 : quality === "medium" ? 1 : 2;
  if (type === CRYSTAL_TYPES.TWIN_LENS)
    return new THREE.TetrahedronGeometry(size * 0.72, Math.min(1, detail));
  if (
    type === CRYSTAL_TYPES.DARK_WEB_PRISON ||
    type === CRYSTAL_TYPES.FINAL_SINGULARITY
  )
    return new THREE.DodecahedronGeometry(size, Math.min(1, detail));
  if (type === CRYSTAL_TYPES.PLANET_ANCHOR)
    return new THREE.OctahedronGeometry(size, detail);
  return new THREE.OctahedronGeometry(
    size,
    quality === "high" ? 3 : detail,
  );
}
function polygonPoints(sides, width, height, z = 0) {
  const points = [];
  for (let i = 0; i <= sides; i++) {
    const angle = -Math.PI * 0.5 + (i / sides) * Math.PI * 2;
    points.push(
      new THREE.Vector3(
        Math.cos(angle) * width * 0.5,
        Math.sin(angle) * height * 0.5,
        z,
      ),
    );
  }
  return points;
}
function ellipsePoints(radiusX, radiusY, segments = 64, z = 0) {
  const points = [];
  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    points.push(
      new THREE.Vector3(
        Math.cos(angle) * radiusX,
        Math.sin(angle) * radiusY,
        z,
      ),
    );
  }
  return points;
}
function polygonPhotoGeometry(sides, width, height) {
  const shape = new THREE.Shape();
  const points = polygonPoints(sides, width, height);
  shape.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++)
    shape.lineTo(points[i].x, points[i].y);
  return new THREE.ShapeGeometry(shape);
}
function polygonShape(sides, width, height) {
  const shape = new THREE.Shape();
  const points = polygonPoints(sides, width, height);
  shape.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++)
    shape.lineTo(points[i].x, points[i].y);
  return shape;
}
function basicLine(color, opacity = 0.45) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}
let crystalGlowTextureCache = null;
function crystalGlowTexture() {
  if (!crystalGlowTextureCache) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext("2d");
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, "rgba(255,255,255,0.9)");
    gradient.addColorStop(0.3, "rgba(200,230,255,0.32)");
    gradient.addColorStop(0.65, "rgba(120,160,255,0.1)");
    gradient.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
    crystalGlowTextureCache = new THREE.CanvasTexture(canvas);
    crystalGlowTextureCache.colorSpace = THREE.SRGBColorSpace;
  }
  return crystalGlowTextureCache;
}
const shardHash = (value) => {
  const v = Math.sin(value * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};
export class CrystalMemoryNode extends MemoryCarrier {
  constructor(data = {}, options = {}) {
    const crystalType = TYPES.has(data.crystalType ?? options.crystalType)
      ? (data.crystalType ?? options.crystalType)
      : CRYSTAL_TYPES.CORE_PRISM;
    super(
      { ...data, carrier: "crystalMemoryNode", crystalType },
      { ...options, carrierType: "crystalMemoryNode" },
    );
    this.crystalType = crystalType;
    this.elapsed = 0;
    this.drawCalls = 3;
    this._size = options.size ?? 2.2;
    this._unfoldDuration = 0.72;
    this._unfoldDurationDefault = 0.72;
    this.pixelRatio = Math.max(1, options.pixelRatio ?? 1);
    this.unfoldProgress = clamp(options.unfoldProgress);
    this.anchorProgress = clamp(options.anchorProgress);
    this.captureProgress = clamp(
      options.captureProgress ?? (this.visited ? 1 : 0),
    );
    this.animationProgress = clamp(options.animationProgress);
    this._unfoldClock = this.animationProgress * 1.2;
    this.anchorVisual = this.anchorProgress;
    this._anchorFrom = this.anchorVisual;
    this._anchorTo = this.anchorVisual;
    this._anchorClock = this.anchorVisual > 0 ? 0.9 : 0;
    this._anchorDuration = 0.9;
    this.unfoldVisual = this.unfoldProgress;
    this._unfoldFrom = this.unfoldVisual;
    this._unfoldTo = this.unfoldVisual;
    this._absorptionProgress = 0;
    this._photoRevealProgress = 0;
    this._interactionOpacity = 1;
    this._interactionPaused = false;
    this._idlePulse = 0.3;
    this._baseEnergy = 0.2;
    this.focusIntensity = 0;
    this._ownsTexture = !options.texture;
    this.texture = options.texture ?? fallbackTexture();
    this._cameraLocal = new THREE.Vector3();
    this._billboardEuler = new THREE.Euler(0, 0, 0, "YXZ");
    this._billboardTarget = new THREE.Quaternion();
    this._billboardRest = new THREE.Quaternion();
    this._build(options);
    this.ready = options.texture
      ? Promise.resolve({ texture: options.texture, fallback: false })
      : this._load(data.image ?? data.src ?? data.url, options);
    this.setQuality(this.quality);
    this._sync();
  }
  _build(options) {
    const size = this._size,
      color = new THREE.Color(options.color ?? 0x506ad1),
      hot = new THREE.Color(options.hotColor ?? 0x82eaff);
    if (this.crystalType === CRYSTAL_TYPES.FINAL_SINGULARITY) {
      color.set(0x000000);
      hot.set(0x2b4a8e);
    }
    this.visuals = new THREE.Group();
    this.shellGroup = new THREE.Group();
    this.photoGroup = new THREE.Group();
    this.visuals.add(this.shellGroup, this.photoGroup);
    this.add(this.visuals);
    this.optionalDetails = [];
    this.glowDetails = [];
    this.crystalUniforms = {
      uTime: { value: 0 },
      uEnergy: { value: 0.2 },
      uFocus: { value: 0 },
      uCapture: { value: this.captureProgress },
      uDetail: { value: 1 },
      uVariant: { value: VARIANTS[this.crystalType] },
      uColor: { value: color },
      uHotColor: { value: hot },
      uOpacity: {
        value:
          options.crystalOpacity ??
          (this.crystalType === CRYSTAL_TYPES.FINAL_SINGULARITY ? 0.72 : 0.84),
      },
    };
    this.baseCrystalOpacity = this.crystalUniforms.uOpacity.value;
    const crystalMaterial = new THREE.ShaderMaterial({
      uniforms: this.crystalUniforms,
      vertexShader: CRYSTAL_VERTEX,
      fragmentShader:
        this.crystalType === CRYSTAL_TYPES.FINAL_SINGULARITY
          ? FINAL_CRYSTAL_FRAGMENT
          : CRYSTAL_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      extensions: { derivatives: true },
    });
    this.crystal = new THREE.Mesh(
      crystalGeometry(this.crystalType, size, this.quality),
      crystalMaterial,
    );
    this.crystal.renderOrder = 1;
    this.shellGroup.add(this.crystal);
    if (this.crystalType === CRYSTAL_TYPES.TWIN_LENS)
      this._buildTwin(size, hot);
    this.energyUniforms = {
      uTime: { value: 0 },
      uEnergy: { value: 0.2 },
      uFocus: { value: 0 },
      uDetail: { value: 1 },
      uColor: { value: hot },
    };
    this.energySurface = new THREE.Mesh(
      crystalGeometry(this.crystalType, size * 1.045, this.quality),
      new THREE.ShaderMaterial({
        uniforms: this.energyUniforms,
        vertexShader: ENERGY_VERTEX,
        fragmentShader: ENERGY_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        extensions: { derivatives: true },
      }),
    );
    this.energySurface.visible =
      this.crystalType !== CRYSTAL_TYPES.FINAL_SINGULARITY;
    this.energySurface.renderOrder = 2;
    this.shellGroup.add(this.energySurface);
    this._buildGlow();
    if (this.crystalType === CRYSTAL_TYPES.PLANET_ANCHOR)
      this._buildPlanetRim(size, hot);
    const imageSize = options.imageSize ?? this.data.imageSize ?? [4.2, 2.8];
    const frameColor =
      this.crystalType === CRYSTAL_TYPES.FINAL_SINGULARITY
        ? new THREE.Color(0x90a3c7)
        : new THREE.Color(options.hotColor ?? 0x82eaff);
    this.photoUniforms = {
      uMap: { value: this.texture },
      uUnfold: { value: this.unfoldProgress },
      uCapture: { value: this.captureProgress },
      uAnchor: { value: this.anchorProgress },
      uOpacity: { value: options.photoOpacity ?? 1 },
      uFocus: { value: 0 },
      uFrameColor: { value: frameColor },
      uPixelRatio: { value: this.pixelRatio },
    };
    const photoGeometry =
      this.crystalType === CRYSTAL_TYPES.CORE_PRISM
        ? polygonPhotoGeometry(6, imageSize[0], imageSize[1])
        : this.crystalType === CRYSTAL_TYPES.FINAL_SINGULARITY
          ? polygonPhotoGeometry(5, imageSize[0], imageSize[1])
          : new THREE.PlaneGeometry(imageSize[0], imageSize[1], 1, 1);
    this.photo = new THREE.Mesh(
      photoGeometry,
      new THREE.ShaderMaterial({
        uniforms: this.photoUniforms,
        vertexShader: PHOTO_VERTEX,
        fragmentShader: PHOTO_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        extensions: { derivatives: true },
      }),
    );
    this.photo.renderOrder = 8;
    this.photoGroup.position.set(0, 0, size * 0.7);
    this.photoGroup.scale.setScalar(0.12);
    this.photoGroup.add(this.photo);
    this._buildUnfoldDetail(size, hot, imageSize);
    this._buildShards();
    this.hitProxy = new THREE.Mesh(
      new THREE.SphereGeometry(options.hitRadius ?? size * 1.45, 8, 6),
      new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide }),
    );
    this.hitProxy.userData.memoryCarrier = this;
    this.hitProxy.userData.crystalType = this.crystalType;
    this.add(this.hitProxy);
    this.hitTargets.push(this.hitProxy, this.crystal);
  }
  _buildUnfoldDetail(size, hot, imageSize) {
    const frameHot =
      this.crystalType === CRYSTAL_TYPES.FINAL_SINGULARITY
        ? new THREE.Color(0x90a3c7)
        : hot;
    const lineMaterial = basicLine(frameHot, 0.72);
    this.photoFrame = new THREE.Group();
    this.photoFrame.position.z = size * 0.06;
    this.photoGroup.add(this.photoFrame);
    if (this.crystalType === CRYSTAL_TYPES.CORE_PRISM) {
      const points = [];
      for (let i = 0; i <= 6; i++) {
        const angle = Math.PI / 6 + (i / 6) * Math.PI * 2;
        points.push(new THREE.Vector3(
          Math.cos(angle) * imageSize[0] * 0.58,
          Math.sin(angle) * imageSize[1] * 0.78,
          0,
        ));
      }
      this.hexScreen = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(points),
        lineMaterial,
      );
      this.hexScreen.position.z = size * 0.03;
      this.hexPanel = new THREE.Mesh(
        new THREE.ShapeGeometry(
          polygonShape(6, imageSize[0] * 0.98, imageSize[1] * 0.98),
        ),
        new THREE.MeshBasicMaterial({
          color: hot,
          transparent: true,
          opacity: 0.1,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        }),
      );
      this.hexPanel.position.z = -size * 0.01;
      this.photoGroup.add(this.hexPanel);
      this.photoFrame.add(this.hexScreen);
      this.photoFrame.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(
            polygonPoints(6, imageSize[0] * 1.08, imageSize[1] * 1.08, size * 0.05),
          ),
          basicLine(frameHot, 0.34),
        ),
      );
    } else if (this.crystalType === CRYSTAL_TYPES.TWIN_LENS) {
      const lensFrame = new THREE.Group();
      lensFrame.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(
            ellipsePoints(imageSize[0] * 0.56, imageSize[1] * 0.62, 64, size * 0.05),
          ),
          basicLine(frameHot, 0.62),
        ),
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(
            ellipsePoints(imageSize[0] * 0.47, imageSize[1] * 0.54, 64, size * 0.06),
          ),
          basicLine(frameHot, 0.28),
        ),
      );
      const bridge = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(-imageSize[0] * 0.18, 0, size * 0.06),
          new THREE.Vector3(imageSize[0] * 0.18, 0, size * 0.06),
        ]),
        basicLine(frameHot, 0.76),
      );
      lensFrame.add(bridge);
      this.photoFrame.add(lensFrame);
      this.twinLensFrame = lensFrame;
    } else if (this.crystalType === CRYSTAL_TYPES.DARK_WEB_PRISON) {
      const halfWidth = imageSize[0] * 0.58;
      const halfHeight = imageSize[1] * 0.58;
      const webPoints = [
        new THREE.Vector3(-halfWidth, -halfHeight, size * 0.05),
        new THREE.Vector3(-halfWidth * 0.42, -halfHeight, size * 0.05),
        new THREE.Vector3(-halfWidth * 0.18, -halfHeight, size * 0.05),
        new THREE.Vector3(halfWidth * 0.22, -halfHeight, size * 0.05),
        new THREE.Vector3(halfWidth, -halfHeight, size * 0.05),
        new THREE.Vector3(halfWidth, -halfHeight * 0.35, size * 0.05),
        new THREE.Vector3(halfWidth, halfHeight * 0.12, size * 0.05),
        new THREE.Vector3(halfWidth, halfHeight, size * 0.05),
        new THREE.Vector3(halfWidth * 0.36, halfHeight, size * 0.05),
        new THREE.Vector3(-halfWidth * 0.1, halfHeight, size * 0.05),
        new THREE.Vector3(-halfWidth, halfHeight, size * 0.05),
        new THREE.Vector3(-halfWidth, halfHeight * 0.32, size * 0.05),
        new THREE.Vector3(-halfWidth, -halfHeight * 0.08, size * 0.05),
        new THREE.Vector3(-halfWidth, -halfHeight, size * 0.05),
      ];
      const webFrame = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(webPoints),
        basicLine(frameHot, 0.68),
      );
      const webLinks = new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(-halfWidth, -halfHeight, size * 0.06),
          new THREE.Vector3(halfWidth * 0.18, halfHeight, size * 0.06),
          new THREE.Vector3(halfWidth, -halfHeight * 0.35, size * 0.06),
          new THREE.Vector3(-halfWidth * 0.1, halfHeight, size * 0.06),
          new THREE.Vector3(-halfWidth, halfHeight * 0.32, size * 0.06),
          new THREE.Vector3(halfWidth, halfHeight * 0.12, size * 0.06),
        ]),
        basicLine(frameHot, 0.32),
      );
      this.photoFrame.add(webFrame, webLinks);
      this.webFrame = webFrame;
    } else if (this.crystalType === CRYSTAL_TYPES.PLANET_ANCHOR) {
      const orbitFrame = new THREE.Group();
      const orbitA = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(
          ellipsePoints(imageSize[0] * 0.62, imageSize[1] * 0.42, 72, size * 0.05),
        ),
        basicLine(frameHot, 0.68),
      );
      orbitA.rotation.z = -0.18;
      const orbitB = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(
          ellipsePoints(imageSize[0] * 0.62, imageSize[1] * 0.42, 72, size * 0.06),
        ),
        basicLine(frameHot, 0.3),
      );
      orbitB.rotation.z = Math.PI * 0.5 + 0.18;
      const anchorLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0, -imageSize[1] * 0.62, size * 0.07),
          new THREE.Vector3(0, imageSize[1] * 0.62, size * 0.07),
        ]),
        basicLine(frameHot, 0.46),
      );
      orbitFrame.add(orbitA, orbitB, anchorLine);
      this.photoFrame.add(orbitFrame);
      this.anchorPhotoFrame = orbitFrame;
      this.anchorBeam = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0, -size * 0.5, 0),
          new THREE.Vector3(0, -size * 2.9, -size * 0.8),
        ]),
        lineMaterial,
      );
      this.shellGroup.add(this.anchorBeam);
      this.anchorThreads = new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0, -size * 0.48, 0),
          new THREE.Vector3(-size * 1.7, -size * 2.35, -size * 0.75),
          new THREE.Vector3(0, -size * 0.48, 0),
          new THREE.Vector3(size * 1.55, -size * 2.62, -size * 0.9),
          new THREE.Vector3(0, -size * 0.48, 0),
          new THREE.Vector3(size * 0.25, -size * 3.05, -size * 0.78),
        ]),
         basicLine(frameHot, 0.36),
      );
      this.shellGroup.add(this.anchorThreads);
      this.anchorMonument = new THREE.Mesh(
        new THREE.BoxGeometry(size * 0.12, size * 0.9, size * 0.08),
        new THREE.MeshBasicMaterial({
          color: hot,
          transparent: true,
          opacity: 0.8,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      this.anchorMonument.position.set(0, -size * 2.92, -size * 0.8);
      this.shellGroup.add(this.anchorMonument);
    } else if (this.crystalType === CRYSTAL_TYPES.FINAL_SINGULARITY) {
      this.innerSpace = new THREE.Mesh(
        new THREE.DodecahedronGeometry(size * 0.72, 0),
        new THREE.MeshBasicMaterial({
          color: hot,
          wireframe: true,
          transparent: true,
          opacity: 0.2,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      this.innerSpace.scale.setScalar(0.01);
      this.photoGroup.add(this.innerSpace);
      this.pentagonFrame = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(
          polygonPoints(5, imageSize[0] * 1.08, imageSize[1] * 1.08),
        ),
          basicLine(frameHot, 0.72),
      );
      this.pentagonFrame.position.z = size * 0.04;
      this.photoFrame.add(this.pentagonFrame);
    }
    this.unfoldDetails = [
      this.photoFrame,
      this.hexScreen,
      this.hexPanel,
      this.anchorBeam,
      this.anchorThreads,
      this.anchorMonument,
      this.innerSpace,
      this.pentagonFrame,
    ].filter(Boolean);
    this.unfoldDetails.forEach((detail) => {
      detail.visible = false;
    });
  }
  _buildTwin(size, hot) {
    this.crystal.position.x = -size * 0.58;
    this.twin = this.crystal.clone();
    this.twin.position.x = size * 0.58;
    this.twin.rotation.y = Math.PI;
    this.shellGroup.add(this.twin);
    this.lensingRing = new THREE.Mesh(
      new THREE.TorusGeometry(size * 1.12, size * 0.014, 3, 72),
      basicLine(hot, 0.48),
    );
    this.lensingRing.rotation.x = Math.PI * 0.5;
    this.shellGroup.add(this.lensingRing);
    this.twinOrbit = new THREE.Mesh(
      new THREE.TorusGeometry(size * 0.64, size * 0.008, 3, 64),
      basicLine(hot, 0.28),
    );
    this.twinOrbit.scale.y = 0.42;
    this.shellGroup.add(this.twinOrbit);
    this.optionalDetails.push(this.twinOrbit);
  }
  _buildPlanetRim(size, hot) {
    // 暗影行星：顶部受晶体光照微亮、向下渐暗的单面球冠，
    // 不再用双面半透明深色球壳（原来像倒扣的玻璃罩）。
    this.planetSurface = new THREE.Mesh(
      new THREE.SphereGeometry(
        size * 2.18,
        32,
        16,
        0,
        Math.PI * 2,
        0,
        Math.PI * 0.56,
      ),
      new THREE.ShaderMaterial({
        uniforms: { uOpacity: { value: 0.28 } },
        vertexShader: PLANET_SHADOW_VERTEX,
        fragmentShader: PLANET_SHADOW_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.FrontSide,
      }),
    );
    this.planetSurface.position.set(0, -size * 2.35, -size * 0.8);
    this.shellGroup.add(this.planetSurface);
    this.planetLimb = new THREE.Mesh(
      new THREE.RingGeometry(size * 2.18, size * 2.205, 96, 1, 0, Math.PI),
      basicLine(hot, 0.68),
    );
    this.planetLimb.position.set(0, -size * 2.35, -size * 0.8);
    this.shellGroup.add(this.planetLimb);
    this.planetHalo = new THREE.Mesh(
      new THREE.TorusGeometry(size * 1.18, size * 0.009, 3, 72),
      basicLine(hot, 0.22),
    );
    this.planetHalo.rotation.x = Math.PI * 0.36;
    this.shellGroup.add(this.planetHalo);
    this.optionalDetails.push(this.planetHalo);
  }
  _buildGlow() {
    if (this.crystalType === CRYSTAL_TYPES.FINAL_SINGULARITY) return;
    this.glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: crystalGlowTexture(),
        color: this.crystalUniforms.uHotColor.value,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.glow.scale.setScalar(this._size * 3.2);
    this.glow.renderOrder = -1;
    this.visuals.add(this.glow);
    this.glowDetails.push(this.glow);
  }
  _buildShards() {
    if (this.crystalType === CRYSTAL_TYPES.FINAL_SINGULARITY) return;
    const count = 10;
    const shardGeometry = new THREE.TetrahedronGeometry(1, 0);
    const shardMaterial = new THREE.MeshBasicMaterial({
      color: this.crystalUniforms.uHotColor.value,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.shards = new THREE.InstancedMesh(shardGeometry, shardMaterial, count);
    this.shards.renderOrder = 9;
    this.shardParams = [];
    for (let i = 0; i < count; i++) {
      this.shardParams.push({
        radius: this._size * (0.95 + shardHash(i + 1) * 0.85),
        speed: 0.32 + shardHash(i + 7) * 0.42,
        phase: shardHash(i + 13) * Math.PI * 2,
        flat: 0.35 + shardHash(i + 19) * 0.6,
        bob: 0.5 + shardHash(i + 29) * 0.8,
        yRange: this._size * (0.05 + shardHash(i + 37) * 0.18),
        scale: this._size * (0.035 + shardHash(i + 43) * 0.045),
        spin: 0.6 + shardHash(i + 53) * 1.2,
      });
      this.shards.setMatrixAt(
        i,
        new THREE.Matrix4().makeScale(0.001, 0.001, 0.001),
      );
    }
    this.shards.instanceMatrix.needsUpdate = true;
    this._shardDummy = new THREE.Object3D();
    this.visuals.add(this.shards);
  }
  _syncDrawCalls() {
    let calls = 3;
    if (this.glow?.visible) calls += 1;
    if (this.shards?.visible) calls += 1;
    if (this.twin) calls += 1;
    if (this.lensingRing) calls += 1;
    if (this.twinOrbit?.visible) calls += 1;
    if (this.planetLimb) calls += 1;
    if (this.planetHalo?.visible) calls += 1;
    if (this.planetSurface?.visible) calls += 1;
    if (this.hexScreen?.visible) calls += 1;
    if (this.hexPanel?.visible) calls += 1;
    if (this.anchorBeam?.visible) calls += 1;
    if (this.anchorThreads?.visible) calls += 1;
    if (this.anchorMonument?.visible) calls += 1;
    if (this.innerSpace?.visible) calls += 1;
    if (this.pentagonFrame?.visible) calls += 1;
    this.drawCalls = calls;
  }
  async _load(url, options) {
    const fallback = this.texture,
      result = await loadCarrierTexture(url, {
        fallback,
        loader: options.textureLoader,
        anisotropy: this.quality === "high" ? 8 : 2,
        signal: options.signal,
      });
    if (this.disposed) {
      if (result.texture && result.texture !== fallback)
        result.texture.dispose();
      return { ...result, texture: null };
    }
    if (result.texture && result.texture !== this.texture) {
      const previous = this.texture;
      this.texture = result.texture;
      this._configureTexture(result.texture);
      this.photoUniforms.uMap.value = result.texture;
      if (this._ownsTexture) previous?.dispose();
    }
    if (result.error && typeof this.data.onTextureError === "function")
      this.data.onTextureError(result.error, this);
    return result;
  }
  _configureTexture(texture) {
    if (!texture) return;
    texture.anisotropy =
      this.quality === "high" ? 8 : this.quality === "medium" ? 4 : 2;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
  }
  setFocused(focused = true) {
    super.setFocused(focused);
    this.focusIntensity = this.focused ? 1 : 0;
    this._sync();
    return this;
  }
  setFocusIntensity(value = 0) {
    this.focusIntensity = clamp(value);
    this.focused = this.focusIntensity > 0;
    this._sync();
    return this;
  }
  setDiscoveryProgress(value = 0) {
    super.setDiscoveryProgress(value);
    this._sync();
    return this;
  }
  setVisited(visited = true) {
    super.setVisited(visited);
    this.setCaptureProgress(visited ? 1 : 0);
    return this;
  }
  setQuality(quality = "high") {
    super.setQuality(quality);
    this._configureTexture(this.texture);
    const detailed = quality === "high";
    const nonLow = quality !== "low";
    this.optionalDetails?.forEach((detail) => {
      detail.visible = detailed;
    });
    this.glowDetails?.forEach((detail) => {
      detail.visible = nonLow;
    });
    if (this.shards) this.shards.visible = detailed;
    this.detailQualityVisible = nonLow;
    if (this.crystalUniforms)
      this.crystalUniforms.uDetail.value = quality === "low" ? 0 : 1;
    if (this.energyUniforms)
      this.energyUniforms.uDetail.value = detailed ? 1 : 0;
    this._syncDrawCalls();
    return this;
  }
  setPixelRatio(value = 1) {
    this.pixelRatio = THREE.MathUtils.clamp(Number(value) || 1, 1, 3);
    if (this.photoUniforms)
      this.photoUniforms.uPixelRatio.value = this.pixelRatio;
    return this;
  }
  setUnfoldProgress(value = 0) {
    this.unfoldProgress = clamp(value);
    this._unfoldFrom = this.unfoldVisual;
    this._unfoldTo = this.unfoldProgress;
    this._unfoldClock = 0;
    this._sync();
    return this;
  }
  setInteractionFocus(active = true) {
    this._interactionOpacity = active ? 1 : 0.2;
    this._interactionPaused = !active;
    this.visuals?.traverse((child) => {
      const material = child.material;
      if (!material) return;
      if (material.uniforms?.uOpacity) {
        material.userData.baseUOpacity ??= material.uniforms.uOpacity.value;
        material.uniforms.uOpacity.value = material.userData.baseUOpacity * this._interactionOpacity;
      } else if (material.opacity !== undefined) {
        material.userData.baseOpacity ??= material.opacity;
        material.opacity = material.userData.baseOpacity * this._interactionOpacity;
      }
    });
    this._sync();
    return this;
  }
  _applyInteractionOpacity() {
    const factor = this._interactionOpacity;
    this.visuals?.traverse((child) => {
      const material = child.material;
      if (!material) return;
      if (material.uniforms?.uOpacity) {
        material.userData.baseUOpacity ??= material.uniforms.uOpacity.value;
        material.uniforms.uOpacity.value =
          material.userData.baseUOpacity * factor;
      } else if (material.opacity !== undefined) {
        material.userData.baseOpacity ??= material.opacity;
        material.opacity = material.userData.baseOpacity * factor;
      }
    });
  }
  replayUnfold() {
    this._absorptionProgress = 0;
    this._unfoldDuration = this._unfoldDurationDefault;
    this.unfoldVisual = 0;
    this.animationProgress = 0;
    this._photoRevealProgress = 0;
    this._unfoldFrom = 0;
    this._unfoldTo = 1;
    this.unfoldProgress = 1;
    this._unfoldClock = 0;
    this._sync();
    return this;
  }
  completeUnfold() {
    this._unfoldFrom = 1;
    this._unfoldTo = 1;
    this._unfoldClock = this._unfoldDuration;
    this.unfoldVisual = 1;
    this.unfoldProgress = 1;
    this._photoRevealProgress = 1;
    this._absorptionProgress = 1;
    this._sync();
    return this;
  }
  completeRetract() {
    this._unfoldFrom = 0;
    this._unfoldTo = 0;
    this._unfoldClock = this._unfoldDuration;
    this.unfoldVisual = 0;
    this.unfoldProgress = 0;
    this._photoRevealProgress = 0;
    this._absorptionProgress = 0;
    this._sync();
    return this;
  }
  unfold(value = 1) {
    this._unfoldDuration = this._unfoldDurationDefault;
    this._unfoldFrom = this.unfoldVisual;
    this._unfoldTo = clamp(value);
    this.unfoldProgress = this._unfoldTo;
    this._unfoldClock = 0;
    this._sync();
    return this;
  }
  retract(value = 0, duration = this._unfoldDurationDefault) {
    this._absorptionProgress = 0;
    this._photoRevealProgress = this.unfoldVisual;
    this._unfoldDuration = Math.max(0.001, Number(duration) || this._unfoldDurationDefault);
    this._unfoldFrom = this.unfoldVisual;
    this._unfoldTo = clamp(value);
    this.unfoldProgress = this._unfoldTo;
    this._unfoldClock = 0;
    this._sync();
    return this;
  }
  setAnchorProgress(value = 0) {
    this.anchorProgress = clamp(value);
    this._anchorFrom = this.anchorVisual;
    this._anchorTo = this.anchorProgress;
    this._anchorClock = 0;
    this._sync();
    return this;
  }
  setCaptureProgress(value = 0) {
    this.captureProgress = clamp(value);
    if (this.captureProgress >= 1) this.state = MEMORY_CARRIER_STATES.CAPTURED;
    this._sync();
    return this;
  }
  anchor(value = 1) {
    return this.setAnchorProgress(value);
  }
  capture(value = 1) {
    return this.setCaptureProgress(value);
  }
  setAnimationProgress(value = {}) {
    if (Number.isFinite(value)) return this.setUnfoldProgress(value);
    if (Number.isFinite(value.unfold ?? value.reveal))
      this.setUnfoldProgress(value.unfold ?? value.reveal);
    if (Number.isFinite(value.anchor)) this.setAnchorProgress(value.anchor);
    if (Number.isFinite(value.capture)) this.setCaptureProgress(value.capture);
    return this;
  }
  _sync() {
    if (!this.crystalUniforms) return;
    const energy = this.focusIntensity > 0
      ? 0.18 + this.discoveryProgress * 0.72 + this.focusIntensity * 0.55
      : 0.18 + this._idlePulse * 0.72;
    this.crystalUniforms.uEnergy.value = energy;
    this.crystalUniforms.uFocus.value = this.focusIntensity;
    this.crystalUniforms.uCapture.value = smooth(this.captureProgress);
    this.energyUniforms.uEnergy.value = energy;
    this.energyUniforms.uFocus.value = this.focusIntensity;
    const photoProgress =
      this.crystalType === CRYSTAL_TYPES.FINAL_SINGULARITY
        ? this._absorptionProgress
        : this._photoRevealProgress;
    this.photoUniforms.uUnfold.value = smooth(photoProgress);
    this.photoUniforms.uCapture.value = smooth(this.captureProgress);
    this.photoUniforms.uAnchor.value = smooth(this.anchorVisual);
    this.photoUniforms.uFocus.value = this.focusIntensity;
    this.photo.visible = photoProgress > 0.001;
    const reveal = smooth(this.unfoldVisual);
    const anchorReveal = smooth(this.anchorVisual);
    const detailReveal =
      this.crystalType === CRYSTAL_TYPES.FINAL_SINGULARITY
        ? smooth(this._absorptionProgress)
        : reveal;
    if (this.unfoldDetails) {
      for (const detail of this.unfoldDetails) {
        const visibility =
          detail === this.anchorMonument ? anchorReveal : detailReveal;
        detail.visible =
          Boolean(this.detailQualityVisible) && visibility > 0.001;
      }
    }
    if (this.hexScreen) this.hexScreen.scale.setScalar(0.08 + reveal * 0.92);
    if (this.hexPanel) this.hexPanel.scale.setScalar(0.08 + reveal * 0.92);
    if (this.anchorBeam) {
      this.anchorBeam.scale.y = Math.max(0.01, reveal);
      this.anchorThreads.scale.setScalar(Math.max(0.01, reveal));
      this.anchorMonument.scale.y = Math.max(0.01, anchorReveal);
    }
    if (this.innerSpace)
      this.innerSpace.scale.setScalar(Math.max(0.01, detailReveal));
  }
  _updateBillboard(camera, dt) {
    if (camera && this.parent) {
      camera.getWorldPosition(this._cameraLocal);
      this.visuals.worldToLocal(this._cameraLocal);
      this._cameraLocal.sub(this.photoGroup.position);
      const yaw = THREE.MathUtils.clamp(
        Math.atan2(this._cameraLocal.x, this._cameraLocal.z),
        -0.61,
        0.61,
      );
      const pitch = THREE.MathUtils.clamp(
        -Math.atan2(
          this._cameraLocal.y,
          Math.hypot(this._cameraLocal.x, this._cameraLocal.z),
        ),
        -0.38,
        0.38,
      );
      this._billboardEuler.set(pitch, yaw, 0);
      this._billboardTarget.setFromEuler(this._billboardEuler);
      this._billboardTarget.slerp(
        this._billboardRest,
        1 - smooth(this.focusIntensity),
      );
    } else this._billboardTarget.copy(this._billboardRest);
    this.photoGroup.quaternion.slerp(
      this._billboardTarget,
      Math.min(1, dt * 9),
    );
  }
  update(delta = 0, context = {}) {
    if (this.disposed) return;
    if (this._interactionPaused) return;
    const dt = Math.min(Math.max(Number(delta) || 0, 0), 0.1);
    this.elapsed = Number.isFinite(context.elapsed)
      ? context.elapsed
      : this.elapsed + dt;
    this._idlePulse =
      0.3 +
      0.7 *
        (0.5 + 0.5 * Math.sin((this.elapsed * Math.PI * 2) / 3 - Math.PI / 2));
    this._unfoldClock = Math.min(
      this._unfoldDuration,
      this._unfoldClock + (this.reducedMotion ? this._unfoldDuration : dt),
    );
    const unfoldT = this.reducedMotion
      ? 1
      : smooth(this._unfoldClock / this._unfoldDuration);
    this.unfoldVisual = THREE.MathUtils.lerp(
      this._unfoldFrom,
      this._unfoldTo,
      unfoldT,
    );
    this._photoRevealProgress = THREE.MathUtils.smoothstep(
      THREE.MathUtils.clamp((this.unfoldVisual - 0.5) * 2, 0, 1),
      0,
      1,
    );
    this.animationProgress = this.unfoldVisual;
    this._anchorClock = Math.min(
      this._anchorDuration,
      this._anchorClock + (this.reducedMotion ? this._anchorDuration : dt),
    );
    const anchorT = this.reducedMotion
      ? 1
      : smooth(this._anchorClock / this._anchorDuration);
    this.anchorVisual = THREE.MathUtils.lerp(
      this._anchorFrom,
      this._anchorTo,
      anchorT,
    );
    this._sync();
    this.crystalUniforms.uTime.value = this.elapsed;
    this.energyUniforms.uTime.value = this.elapsed;
    const reveal = smooth(this.unfoldVisual);
    const opening = 0.12 + reveal * 0.88;
    this.photoGroup.scale.setScalar(opening);
    if (!this.reducedMotion) {
      this.shellGroup.rotation.y += dt * (0.12 + this.focusIntensity * 0.16);
      if (this.twin) {
        const orbit = this.elapsed * 0.42;
        const separation = 0.18 + reveal * 0.82;
        this.crystal.position.set(
          Math.cos(orbit) * this._size * 0.58 * separation,
          Math.sin(orbit) * this._size * 0.24 * separation,
          0,
        );
        this.twin.position.set(
          -this.crystal.position.x,
          -this.crystal.position.y,
          0,
        );
        this.lensingRing.rotation.z = -orbit * 0.3;
        this.lensingRing.scale.setScalar(0.22 + reveal * 0.78);
        this.twinOrbit.scale.set(1, 0.2 + reveal * 0.8, 1);
      }
      this.visuals.position.y =
        Math.sin(this.elapsed * 0.785398163) * 0.03 * (1 - this.anchorProgress);
    }
    if (this.twin) {
      this.lensingRing.material.opacity = 0.06 + reveal * 0.42;
      this.twinOrbit.material.opacity = 0.04 + reveal * 0.24;
      const tetrahedronScale = 1 - reveal * 0.1;
      this.crystal.scale.setScalar(tetrahedronScale);
      this.twin.scale.setScalar(tetrahedronScale);
    }
    if (this.crystalType === CRYSTAL_TYPES.CORE_PRISM) {
      this.crystal.scale.setScalar(1 - reveal * 0.14);
      this.hexScreen?.material &&
        (this.hexScreen.material.opacity = 0.08 + reveal * 0.64);
      this.hexPanel?.material &&
        (this.hexPanel.material.opacity = 0.02 + reveal * 0.16);
    } else if (this.crystalType === CRYSTAL_TYPES.DARK_WEB_PRISON) {
      this.crystal.scale.setScalar(1 - reveal * 0.28);
      this.energySurface.scale.setScalar(1 + reveal * 0.18);
    } else if (this.crystalType === CRYSTAL_TYPES.PLANET_ANCHOR) {
      const anchorReveal = smooth(this.anchorVisual);
      this.crystal.position.y = -reveal * this._size * 0.34;
      this.anchorBeam?.material &&
        (this.anchorBeam.material.opacity = 0.08 + reveal * 0.64);
      if (this.anchorMonument) {
        this.anchorMonument.visible =
          Boolean(this.detailQualityVisible) && anchorReveal > 0.001;
        this.anchorMonument.material.opacity = 0.06 + anchorReveal * 0.74;
        this.anchorMonument.rotation.y = this.elapsed * 0.45;
        this.anchorMonument.position.y =
          -this._size * 2.92 +
          Math.sin(this.elapsed * 1.2) * this._size * 0.08 * anchorReveal;
      }
    } else if (this.crystalType === CRYSTAL_TYPES.FINAL_SINGULARITY) {
      const absorption = this._photoRevealProgress;
      this._absorptionProgress = absorption;
      this.crystal.scale.setScalar(Math.max(0.08, 1 - absorption * 0.92));
      this.energySurface.scale.setScalar(Math.max(0.08, 1 - absorption * 0.9));
      this.crystalUniforms.uOpacity.value =
        this.baseCrystalOpacity * Math.max(0.08, 1 - absorption * 0.9);
      this.photoGroup.scale.setScalar(0.12 + absorption * 0.88);
      if (this.innerSpace) {
        this.innerSpace.rotation.set(
          this.elapsed * 0.18,
          this.elapsed * 0.3,
          this.elapsed * 0.11,
        );
        this.innerSpace.material.opacity = 0.12 + absorption * 0.42;
      }
    }
    this._sync();
    this._syncDrawCalls();
    this.visuals.scale.setScalar(
      1 +
        Math.sin(this.elapsed * 0.785398163) * 0.015 +
        this.focusIntensity * 0.035,
    );
    if (this.glow) {
      this.glow.material.opacity =
        (0.42 + 0.12 * Math.sin(this.elapsed * 1.7)) *
        (1 + this.focusIntensity * 0.6) *
        (0.55 + 0.45 * this.captureProgress);
      this.glow.scale.setScalar(
        this._size * 3.2 * (1 + 0.05 * Math.sin(this.elapsed * 1.7)),
      );
    }
    if (this.shards && !this.reducedMotion) {
      const dummy = this._shardDummy;
      for (let i = 0; i < this.shardParams.length; i++) {
        const p = this.shardParams[i];
        const a = this.elapsed * p.speed + p.phase;
        const burst =
          this.crystalType === CRYSTAL_TYPES.DARK_WEB_PRISON
            ? 0.08 + reveal * 0.92
            : 0.42 + reveal * 0.58;
        dummy.position.set(
          Math.cos(a) * p.radius * burst,
          Math.sin(this.elapsed * p.bob + p.phase * 2) * p.yRange * burst,
          Math.sin(a) * p.radius * p.flat * burst,
        );
        dummy.rotation.set(a * p.spin, a * p.spin * 0.7, a * 0.4);
        dummy.scale.setScalar(p.scale * (0.18 + reveal * 0.82));
        dummy.updateMatrix();
        this.shards.setMatrixAt(i, dummy.matrix);
      }
      this.shards.instanceMatrix.needsUpdate = true;
    }
    const targetZ = this._size * 0.7 + this.anchorProgress * 1.1;
    this.photoGroup.position.z +=
      (targetZ - this.photoGroup.position.z) * Math.min(1, dt * 5);
    this._updateBillboard(context.camera, dt);
    this._applyInteractionOpacity();
  }
  dispose() {
    if (this.disposed) return;
    const texture = this._ownsTexture ? this.texture : null;
    super.dispose();
    texture?.dispose?.();
    this.texture = null;
    this.crystalUniforms = null;
    this.energyUniforms = null;
    this.photoUniforms = null;
  }
}
