import { CosmicMemoirApp } from '../engine/App.js';

const app = new CosmicMemoirApp('main-canvas');
const byId = id => document.getElementById(id);
const loadingScreen = byId('loading-screen');
const chapterLabel = byId('chapter-label');
const chapterName = byId('chapter-name');
const narrativePrimary = byId('narrative-primary');
const narrativeSecondary = byId('narrative-secondary');
const physicsHud = byId('physics-hud');
const progressDots = byId('progress-dots');
const prevBtn = byId('prev-btn');
const nextBtn = byId('next-btn');
const canvas = byId('main-canvas');
const m8 = byId('m8-experience');
const m8Index = byId('m8-entity-index');
const m8Title = byId('m8-entity-title');
const m8Body = byId('m8-entity-body');
const m8Status = byId('m8-status');
const m8Progress = byId('m8-progress');
const m8Action = byId('m8-anchor-action');
const m8List = byId('m8-entity-list');
const m8ReadParticles = byId('m8-read-particles');
const m8CloseHint = byId('m8-close-hint');
const m9 = byId('m9-experience');
const m9Chapter = byId('m9-chapter');
const m9Age = byId('m9-age');
const m9PanelTitle = byId('m9-panel-title');
const m9PanelBody = byId('m9-panel-body');
const m9Status = byId('m9-status');
const m9RemnantCount = byId('m9-remnant-count');
const m9Peculiar = byId('m9-peculiar-count');
const m9ZoomIn = byId('m9-zoom-in');
const m9ZoomOut = byId('m9-zoom-out');
const m9ZoomReset = byId('m9-zoom-reset');
const m9Joystick = byId('m9-joystick');
const m9JoystickKnob = m9Joystick?.querySelector('.m9-spatial__joystick-knob');
const m9List = byId('m9-remnant-list');
const chapterDock = byId('chapter-dock');
const dockPrev = byId('dock-prev');
const dockNext = byId('dock-next');
const dockPrevName = byId('dock-prev-name');
const dockNextName = byId('dock-next-name');
const dockLabel = byId('dock-label');
const jumpHolo = byId('jump-hologram');
const jumpHoloRoutes = Array.from(document.querySelectorAll('.jump-route'));

let activeMemory = null;
let focusedEntityId = null;
let visitedEntityIds = new Set();
let carrierStates = new Map();
let m8CaptionTimer = null;
let completedMemory = null;
let m9Spectra = [];
let m9Revealed = new Set();
let m9PeculiarTotal = 0;
let m8InteractionState = 'IDLE';
let m8CloseHintTimer = null;
let m8ReadParticleTimer = null;

const clamp01 = value => Math.max(0, Math.min(1, Number.isFinite(Number(value)) ? Number(value) : 0));

function setM8Status(text) {
  if (!m8Status || typeof text !== 'string' || !text.trim() || m8Status.textContent === text) return;
  m8Status.textContent = text;
}

function renderM8ReadParticles(text = '') {
  if (!m8ReadParticles) return;
  const characters = Array.from(String(text));
  m8ReadParticles.style.setProperty('--count', characters.length);
  m8ReadParticles.replaceChildren(
    ...characters.map((character, index) => {
      const span = document.createElement('span');
      span.textContent = character === ' ' ? '\u00a0' : character;
      span.style.setProperty('--i', index);
      return span;
    }),
  );
  m8ReadParticles.classList.toggle('is-visible', m8InteractionState === 'READ');
}

function setM8InteractionState(state, detail = {}) {
  m8InteractionState = state || 'IDLE';
  clearTimeout(m8ReadParticleTimer);
  if (m8) m8.dataset.state = m8InteractionState;
  m8?.classList.toggle('is-reading', m8InteractionState === 'READ');
  m8?.classList.toggle('is-closing', m8InteractionState === 'CLOSE');
  if (m8CloseHint) {
    clearTimeout(m8CloseHintTimer);
    const show = m8InteractionState === 'READ' && matchMedia('(pointer: coarse)').matches;
    m8CloseHint.classList.toggle('is-visible', show);
    m8CloseHint.setAttribute('aria-hidden', String(!show));
    if (show) m8CloseHintTimer = setTimeout(() => m8CloseHint.classList.remove('is-visible'), 2000);
  }
  if (m8InteractionState === 'READ') {
    m8ReadParticles?.classList.remove('is-closing');
    const readText = detail.body || detail.prompt || m8Body?.textContent || '';
    m8ReadParticles?.replaceChildren();
    m8ReadParticleTimer = setTimeout(() => {
      if (m8InteractionState !== 'READ') return;
      renderM8ReadParticles(readText);
      m8ReadParticleTimer = setTimeout(() => {
      if (m8InteractionState === 'READ') m8ReadParticles?.classList.remove('is-visible');
      }, 5000);
    }, 300);
  } else if (m8ReadParticles) {
    if (m8InteractionState === 'CLOSE') {
      m8ReadParticles.classList.add('is-visible', 'is-closing');
      setTimeout(() => {
        if (m8InteractionState === 'CLOSE') {
          m8ReadParticles.classList.remove('is-visible', 'is-closing');
        }
      }, 360);
    } else {
      m8ReadParticles.classList.remove('is-visible', 'is-closing');
    }
  }
  renderM8Focus();
}

function setCaptionFocus(focused) {
  m8?.classList.toggle('has-focus', Boolean(focused));
  clearTimeout(m8CaptionTimer);
  if (focused) m8CaptionTimer = setTimeout(() => m8?.classList.remove('has-focus'), 5000);
}

function mergeCarrierState(entityId, update = {}) {
  if (!entityId) return;
  const previous = carrierStates.get(entityId) || {};
  const state = String(update.state || previous.state || '').toUpperCase();
  const discoveryProgress = clamp01(update.discoveryProgress ?? update.progress ?? previous.discoveryProgress);
  const locked = update.locked ?? (update.state !== undefined ? state === 'LOCKED' : previous.locked);
  const revealed = Boolean(update.revealed ?? previous.revealed) || ['REVEALED', 'CAPTURED'].includes(state);
  const canCapture = state === 'CAPTURED' ? false : Boolean(update.canCapture ??
    (update.state !== undefined ? revealed : (previous.canCapture ?? revealed)));
  carrierStates.set(entityId, {
    ...previous, ...update, state, discoveryProgress, locked, canScan: false, canCapture
  });
}

function mergeCarrierSnapshots(carriers) {
  if (Array.isArray(carriers)) {
    carriers.forEach(item => mergeCarrierState(item?.entityId || item?.carrierId || item?.id, item));
  } else if (carriers && typeof carriers === 'object') {
    Object.entries(carriers).forEach(([id, item]) => {
      mergeCarrierState(id, typeof item === 'string' ? { state: item } : item);
    });
  }
}

function markCarriersAvailable(ids) {
  if (!Array.isArray(ids)) return;
  const knownIds = new Set(getM8Entities().map(entity => entity.id));
  ids.forEach(id => {
    if (!knownIds.has(id)) return;
    const carrier = carrierStates.get(id) || {};
    if (!visitedEntityIds.has(id) && !['REVEALED', 'CAPTURED'].includes(carrier.state)) {
      mergeCarrierState(id, { state: 'AVAILABLE', locked: false });
    }
  });
}

const chapterNames = [
  '序章 · 暗物质',
  '第一章 · 红移',
  '第二章 · 事件视界',
  '第三章 · 洛希极限',
  '终章 · 引力波'
];

function hideLoadingScreen() {
  if (!loadingScreen) return;
  loadingScreen.classList.add('hidden');
  setTimeout(() => loadingScreen.parentNode?.removeChild(loadingScreen), 800);
}

function showLoadingError(message) {
  if (!loadingScreen) return;
  loadingScreen.replaceChildren();
  const container = document.createElement('div');
  container.className = 'text-center px-8';
  const title = document.createElement('p');
  title.className = 'font-heading text-red-400 text-lg mb-3';
  title.textContent = '星际旅行中断';
  const detail = document.createElement('p');
  detail.className = 'font-mono text-gray-500 text-xs break-all';
  detail.textContent = String(message);
  container.append(title, detail);
  loadingScreen.appendChild(container);
  loadingScreen.classList.remove('hidden');
}

function getM8Entities() {
  if (!activeMemory) return [];
  const photos = activeMemory.media?.crystalNodes ?? activeMemory.media?.photos ?? [];
  const byEntityId = new Map(photos.map(entity => [entity.id, entity]));
  return activeMemory.experience.entityOrder.map(id => byEntityId.get(id)).filter(Boolean);
}

function renderM8Progress() {
  if (!m8Progress) return;
  m8Progress.replaceChildren(...getM8Entities().map(entity => {
    const dot = document.createElement('span');
    dot.className = 'm8-spatial__dot';
    const carrier = carrierStates.get(entity.id) || {};
    const state = String(carrier.state || (visitedEntityIds.has(entity.id) ? 'CAPTURED' : 'LOCKED')).toLowerCase();
    ['locked', 'available', 'targeted', 'discovering', 'revealed', 'captured'].forEach(name => dot.classList.toggle(`is-${name}`, state === name));
    dot.classList.toggle('is-visited', visitedEntityIds.has(entity.id));
    dot.classList.toggle('is-focused', focusedEntityId === entity.id);
    return dot;
  }));
}

function renderM8Focus() {
  const entities = getM8Entities();
  const entity = entities.find(item => item.id === focusedEntityId) || null;
  if (m8Index) m8Index.textContent = `晶体 ${visitedEntityIds.size} / ${entities.length}`;
  if (m8Title) m8Title.textContent = completedMemory?.title || entity?.title || '暗物质宇宙网';
  if (m8Body) m8Body.textContent = completedMemory?.body || entity?.unfoldText || entity?.body || '移动视角，在不可见的质量中寻找记忆。';
  const carrier = entity ? carrierStates.get(entity.id) || {} : {};
  const state = String(carrier.state || '').toUpperCase();
  const visited = Boolean(entity && visitedEntityIds.has(entity.id));
  const revealed = Boolean(carrier.revealed) || ['REVEALED', 'CAPTURED'].includes(state);
  const canCapture = Boolean(entity && !visited && m8InteractionState === 'READ' && carrier.locked !== true && (carrier.canCapture ?? revealed));
  if (m8Action) {
    m8Action.disabled = !canCapture;
    m8Action.dataset.action = canCapture ? 'activate' : '';
    m8Action.textContent = canCapture ? '锚定记忆' : '选择一枚晶体';
    m8Action.setAttribute('aria-label', canCapture ? `锚定记忆：${entity.title}` : '选择一枚可锚定的记忆晶体');
  }
  const progress = clamp01(carrier.discoveryProgress);
  const aimed = Boolean(carrier.aimed ?? (entity && !carrier.locked));
  m8?.style.setProperty('--m8-accent', carrier.energyColor || entity?.energyColor || carrier.accent || entity?.accent || '#86bfe5');
  m8?.style.setProperty('--m8-discovery', String(progress));
  m8?.classList.toggle('is-aimed', aimed && Boolean(entity));
  m8?.classList.toggle('is-revealed', revealed);
  m8?.classList.toggle('can-capture', canCapture);
  renderM8Progress();
}

function resetM8(memory) {
  activeMemory = memory;
  m8InteractionState = 'IDLE';
  completedMemory = null;
  focusedEntityId = null;
  visitedEntityIds = new Set();
  carrierStates = new Map();
  const entities = getM8Entities();
  if (m8List) {
    m8List.replaceChildren(...entities.map(entity => {
      const item = document.createElement('li');
      item.dataset.entityId = entity.id;
      item.textContent = `${entity.title}：${entity.body}。${entity.alt}`;
      return item;
    }));
  }
  entities.forEach(entity => mergeCarrierState(entity.id, {
    state: 'AVAILABLE',
    locked: false,
    crystalType: entity.crystalType,
    accent: entity.energyColor || entity.accent
  }));
  setM8Status('移动视角，将记忆置于准星中央。');
  renderM8Focus();
}

function setM8Active(memory) {
  const isM8 = memory?.experience?.id === 'M8' &&
    memory.experience.variant === 'darkMatterCosmicWeb' && memory.experience.version === 3;
  document.body.classList.toggle('m8-active', isM8);
  m8?.classList.toggle('is-active', isM8);
  m8?.setAttribute('aria-hidden', String(!isM8));
  if (m8) m8.inert = !isM8;
  if (isM8) resetM8(memory);
  else activeMemory = null;
}

function updateProgressDots() {
  if (!progressDots) return;
  progressDots.replaceChildren(...(app.currentMemories || []).map((_, index) => {
    const dot = document.createElement('div');
    dot.className = 'progress-dot' + (index === (app.currentMemoryIndex || 0) ? ' active' : '');
    return dot;
  }));
}

function setM9Status(text) {
  if (!m9Status || typeof text !== 'string' || !text.trim() || m9Status.textContent === text) return;
  m9Status.textContent = text;
}

function setM9Focus(focused) {
  m9?.classList.toggle('has-focus', Boolean(focused));
}

function resetM9(memory) {
  m9Spectra = Array.isArray(memory?.media?.spectralMemories) ? memory.media.spectralMemories : [];
  m9Revealed = new Set();
  m9PeculiarTotal = 0;
  if (m9RemnantCount) {
    m9RemnantCount.replaceChildren(...m9Spectra.map(item => {
      const crystal = document.createElement('span');
      crystal.className = 'm9-spatial__crystal';
      crystal.dataset.remnantId = item.id || '';
      return crystal;
    }));
  }
  if (m9List) {
    m9List.replaceChildren(...m9Spectra.map(item => {
      const li = document.createElement('li');
      li.dataset.remnantId = item.id || '';
      li.textContent = `${item.title}：${item.body}。${item.alt || ''}`;
      return li;
    }));
  }
  if (m9PanelTitle) m9PanelTitle.textContent = '';
  if (m9PanelBody) m9PanelBody.textContent = '';
  if (m9Age) m9Age.textContent = '蓝移之侧 · 近场星群';
  setM9Focus(false);
}

function setM9Active(memory) {
  const isM9 = memory?.celestialType === 'redshift' && memory.meta?.chapterIndex === 1;
  document.body.classList.toggle('m9-active', isM9);
  m9?.classList.toggle('is-active', isM9);
  m9?.setAttribute('aria-hidden', String(!isM9));
  if (m9) m9.inert = !isM9;
  const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  setM9JoystickVisible(isM9 && coarsePointer);
  if (isM9) {
    resetM9(memory);
    activeMemory = memory;
  }
}

function setM9SpectrumColor(color) {
  if (!color || !m9) return;
  m9.style.setProperty('--m9-accent', color);
}

function setM9SpectrumMarker(t) {
  if (!m9) return;
  const marker = m9.querySelector('.m9-spatial__spectrum-marker');
  if (marker) marker.style.top = `${Math.max(4, Math.min(96, (1 - (t || 0.5)) * 100))}%`;
}

function updateM9PeculiarCount(captured, total) {
  m9PeculiarTotal = Number(total) || m9PeculiarTotal;
  const count = Number(captured) || 0;
  if (!m9Peculiar) return;
  m9Peculiar.textContent = `本动星体 ${count} / ${m9PeculiarTotal || m9Peculiar.textContent.split('/')[1]?.trim() || '—'}`;
  m9Peculiar.classList.toggle('is-warm', count > 0);
}

function setM9RemnantRevealed(id) {
  if (!id) return;
  m9Revealed.add(id);
  m9?.querySelectorAll('.m9-spatial__crystal').forEach(el => {
    el.classList.toggle('is-revealed', m9Revealed.has(el.dataset.remnantId));
  });
}

function setM9Panel(detail = {}) {
  if (m9PanelTitle) m9PanelTitle.textContent = detail.title || '';
  if (m9PanelBody) m9PanelBody.textContent = [detail.prologue, detail.body, detail.caption]
    .filter(Boolean).join('\n\n');
  setM9Focus(Boolean(detail.title));
}

function updateUI(memoryData) {
  if (!memoryData) return;
  const meta = memoryData.meta || {};
  const chapterIndex = meta.chapterIndex ?? 0;
  if (chapterLabel) chapterLabel.textContent = `CHAPTER ${String(chapterIndex + 1).padStart(2, '0')}`;
  if (chapterName) chapterName.textContent = meta.title || chapterNames[chapterIndex] || '';

  if (narrativePrimary) {
    narrativePrimary.classList.remove('visible');
    setTimeout(() => {
      narrativePrimary.textContent = [memoryData.narrative?.prologueText, memoryData.narrative?.bodyText]
        .filter(Boolean).join('\n\n');
      requestAnimationFrame(() => narrativePrimary.classList.add('visible'));
    }, 300);
  }
  if (narrativeSecondary) {
    narrativeSecondary.classList.remove('visible');
    setTimeout(() => {
      narrativeSecondary.textContent = [memoryData.narrative?.epilogueText, memoryData.narrative?.quote]
        .filter(Boolean).join(' · ');
      if (narrativeSecondary.textContent) narrativeSecondary.classList.add('visible');
    }, 600);
  }
  if (physicsHud && memoryData.physicsParams) {
    physicsHud.replaceChildren();
    const typeLabel = document.createElement('div');
    typeLabel.className = 'hud-line visible font-heading text-purple-300 text-sm mb-2';
    typeLabel.textContent = memoryData.celestialType || '';
    physicsHud.appendChild(typeLabel);
    const physicsEntries = Object.entries(memoryData.physicsParams).flatMap(([group, value]) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return [[group, value]];
      return Object.entries(value).map(([key, nestedValue]) => [key, nestedValue]);
    });
    physicsEntries.forEach(([key, value], index) => {
      const line = document.createElement('div');
      line.className = 'hud-line';
      const displayValue = typeof value === 'number'
        ? (Math.abs(value) < .01 || Math.abs(value) > 1000 ? value.toExponential(2) : value.toFixed(3))
        : String(value);
      line.textContent = `${key}: ${displayValue}`;
      physicsHud.appendChild(line);
      setTimeout(() => line.classList.add('visible'), 800 + index * 100);
    });
  }
  updateProgressDots();
  if (nextBtn) nextBtn.disabled = false;
  setM8Active(memoryData);
  setM9Active(memoryData);
  if (memoryData.celestialType === 'darkMatter') app.router.currentScene?.announceState?.();
  if (memoryData.celestialType === 'redshift') app.router.currentScene?.announceState?.();
}

function matchesActiveMemory(detail) {
  return activeMemory && (!detail?.memoryId || detail.memoryId === activeMemory.id);
}

window.addEventListener('sceneMounted', event => {
  hideLoadingScreen();
  hideChapterDock();
  hideJumpHolo();
  updateUI(event.detail?.memoryData);
});

window.addEventListener('sceneError', event => {
  const error = event.detail?.error;
  console.error('Scene error:', error);
  showLoadingError(error?.message || '未知错误');
});

function consumeM8Telemetry(event) {
  const detail = event.detail || {};
  if (!matchesActiveMemory(detail)) return;
  const status = detail.status ?? detail.values?.status;
  const suppliedCarriers = detail.carriers ?? detail.carrierStates ?? detail.values?.carriers ?? detail.values?.carrierStates;
  mergeCarrierSnapshots(suppliedCarriers);
  markCarriersAvailable(detail.unlockedIds ?? detail.values?.unlockedIds);
  const telemetryEntityId = detail.entityId || detail.carrierId || detail.focusedEntityId;
  if (telemetryEntityId) mergeCarrierState(telemetryEntityId, { ...detail.values, ...detail });
  else if (focusedEntityId && ['state', 'interaction', 'discoveryProgress', 'canScan', 'canCapture', 'prompt', 'accent', 'aimed', 'revealed']
    .some(key => detail[key] !== undefined)) mergeCarrierState(focusedEntityId, detail);
  if (typeof status === 'string') setM8Status(status);
  const progress = Number(detail.explorationProgress ?? detail.progress);
  if (Number.isFinite(progress) && m8Status && !status) {
    const nextStatus = `空间扫描 ${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%`;
    setM8Status(nextStatus);
  }
  renderM8Focus();
}

window.addEventListener('sceneTelemetry', consumeM8Telemetry);
window.addEventListener('darkMatterTelemetry', consumeM8Telemetry);

window.addEventListener('darkMatterReady', event => {
  const detail = event.detail || {};
  if (!matchesActiveMemory(detail)) return;
  mergeCarrierSnapshots(detail.carriers ?? detail.carrierStates ?? detail.values?.carriers);
  markCarriersAvailable(detail.unlockedIds);
  renderM8Focus();
});

window.addEventListener('spatialMemoryFocus', event => {
  const detail = event.detail || {};
  if (!matchesActiveMemory(detail)) return;
  const carrierDetail = detail.carrier && typeof detail.carrier === 'object' ? detail.carrier : {};
  const entityId = detail.entityId ?? detail.carrierId ?? carrierDetail.id ?? null;
  focusedEntityId = getM8Entities().some(entity => entity.id === entityId) ? entityId : null;
  if (focusedEntityId) {
    const inferredState = detail.state || carrierDetail.state || (detail.visited
      ? 'CAPTURED'
      : (detail.locked ? 'LOCKED' : 'TARGETED'));
    mergeCarrierState(focusedEntityId, { ...carrierDetail, ...detail, state: inferredState });
  }
  setM8Status(detail.locked
    ? (detail.status || '这段记忆尚未显形。')
    : (detail.status || detail.prompt || (focusedEntityId ? '已对准。按 Space 扫描。' : '继续移动视角寻找记忆。')));
  setCaptionFocus(focusedEntityId);
  renderM8Focus();
});

window.addEventListener('darkMatterStateChange', event => {
  const detail = event.detail || {};
  if (!matchesActiveMemory(detail)) return;
  setM8InteractionState(detail.interactionState, detail);
  if (detail.interactionState === 'FOCUS') {
    setM8Status('相机正在对准晶体。按空格展开记忆。');
  } else if (detail.interactionState === 'EXPAND') {
    setM8Status('记忆正在展开……');
  } else if (detail.interactionState === 'READ') {
    setM8Status('照片已清晰显现。按 Enter 锚定记忆，按 Esc 收回。');
  } else if (detail.interactionState === 'CLOSE') {
    setM8Status('记忆正在收回……');
  }
});

window.addEventListener('spatialMemoryVisited', event => {
  const detail = event.detail || {};
  if (!matchesActiveMemory(detail)) return;
  const ids = Array.isArray(detail.visitedIds) ? detail.visitedIds : [detail.entityId].filter(Boolean);
  const knownIds = new Set(getM8Entities().map(entity => entity.id));
  ids.forEach(id => { if (knownIds.has(id)) visitedEntityIds.add(id); });
  ids.forEach(id => mergeCarrierState(id, { state: 'CAPTURED', discoveryProgress: 1, canCapture: false }));
  markCarriersAvailable(detail.unlockedIds);
  setM8Status(detail.status || `已发现 ${visitedEntityIds.size} / ${knownIds.size} 段记忆。`);
  renderM8Focus();
});

window.addEventListener('darkMatterMilestone', event => {
  const detail = event.detail || {};
  if (!matchesActiveMemory(detail)) return;
  const name = detail.name || detail.milestone;
  const messages = {
    'first-focus': '第一段记忆进入引力焦点。',
    'lens-reflection': '引力透镜显出一束重合的光。',
    convergence: '散落的光路正在汇聚。',
    complete: '五段记忆已在同一片时空中显形。'
  };
  setM8Status(detail.status || messages[name] || '暗物质读数发生变化。');
  if (name === 'complete' && canFinishChapter()) showChapterDock();
});

window.addEventListener('hiddenMemoryUnlocked', async event => {
  const detail = event.detail || {};
  if (!matchesActiveMemory(detail)) return;
  const hidden = await app.data.getHiddenMemory(activeMemory);
  if (!hidden || !activeMemory) return;
  completedMemory = {
    title: hidden.meta?.title || '隐藏记忆',
    body: hidden.narrative?.bodyText || hidden.narrative?.epilogueText || ''
  };
  setM8Status('不可见的质量已经留下了可以阅读的证据。');
  setCaptionFocus(true);
  renderM8Focus();
});

function requestM8ButtonAction() {
  if (!activeMemory || !focusedEntityId || visitedEntityIds.has(focusedEntityId) || m8Action?.disabled) return false;
  const action = 'activate';
  const memoryId = activeMemory.id;
  const entityId = focusedEntityId;
  window.dispatchEvent(new CustomEvent('spatialMemoryScanRequested', {
    detail: { action, trigger: 'button', memoryId, entityId }
  }));
  setM8Status('正在锚定焦点中的记忆…');
  return true;
}

m8Action?.addEventListener('click', requestM8ButtonAction);

function isChapterBoundaryNext() {
  return app.currentMemoryIndex >= app.currentMemories.length - 1;
}

function isChapterBoundaryPrev() {
  return app.currentMemoryIndex <= 0 && app.currentChapter > 0;
}

function canFinishChapter() {
  return isChapterBoundaryNext() && !isLastChapter();
}

function isFirstChapter() {
  return app.currentChapter <= 0;
}

function isLastChapter() {
  return !!(app.currentChapter >= chapterNames.length - 1);
}

function hideChapterDock() {
  if (!chapterDock) return;
  chapterDock.classList.remove('is-open');
  chapterDock.setAttribute('aria-hidden', 'true');
  chapterDock.inert = true;
}

function getChapterName(index) {
  return chapterNames[index] || '';
}

async function showChapterDock() {
  if (!chapterDock || !app || app.router.isTransitioning) return;
  const current = app.currentChapter;
  const first = isFirstChapter();
  const last = isLastChapter();
  if (dockPrev) {
    const prevHidden = first;
    dockPrev.hidden = prevHidden;
    if (!prevHidden) {
      const prevName = getChapterName(current - 1) || `第 ${current} 章`;
      if (dockPrevName) dockPrevName.textContent = prevName;
    }
  }
  if (dockNext) {
    const nextHidden = last;
    dockNext.hidden = nextHidden;
    if (!nextHidden) {
      const nextName = getChapterName(current + 1) || `第 ${current + 2} 章`;
      if (dockNextName) dockNextName.textContent = nextName;
    }
  }
  if (dockLabel) {
    const currentName = getChapterName(current) || '本章';
    dockLabel.textContent = `${currentName} · 探索完成`;
  }
  chapterDock.classList.add('is-open');
  chapterDock.setAttribute('aria-hidden', 'false');
  chapterDock.inert = false;
}

dockPrev?.addEventListener('click', () => {
  const target = app.currentChapter - 1;
  hideChapterDock();
  if (target < 0) return;
  app.goToChapter(target, { startAtLast: true, transition: 'collapse' });
});

dockNext?.addEventListener('click', () => {
  const target = app.currentChapter + 1;
  hideChapterDock();
  app.goToChapter(target, { startAtLast: false, transition: 'wormhole' });
});

function requestNextMemory() {
  if (!app || app.router.isTransitioning || app._navigationLocked) return;
  if (isChapterBoundaryNext()) {
    if (isLastChapter()) {
      window.dispatchEvent(new CustomEvent('memoirComplete'));
    }
    showChapterDock();
    return;
  }
  app.nextMemory();
}

// ---------- 全息航路屏 ----------
let holoVisible = false;
let holoLocked = false;

function showJumpHolo() {
  if (!jumpHolo || holoVisible) return;
  holoVisible = true;
  jumpHolo.classList.add('is-open');
  jumpHolo.setAttribute('aria-hidden', 'false');
  jumpHolo.inert = false;
}

function hideJumpHolo() {
  if (!jumpHolo || !holoVisible) return;
  holoVisible = false;
  jumpHolo.classList.remove('is-open');
  jumpHolo.setAttribute('aria-hidden', 'true');
  jumpHolo.inert = true;
}

function triggerJumpToChapter(chapterIndex) {
  if (!app || holoLocked) return;
  holoLocked = true;
  hideJumpHolo();
  // 星际跃迁动画占位：后续在此接入全屏 warp 动效
  window.dispatchEvent(new CustomEvent('jumpTransitionStarted', {
    detail: { chapterIndex, from: 'jumpHolo' }
  }));
  setTimeout(() => {
    holoLocked = false;
    app.goToChapter(chapterIndex, { startAtLast: false, transition: 'wormhole' });
  }, 400);
}

// 宇宙魔方淡出完成后打开全息航路屏
window.addEventListener('aetherCubeSelected', () => {
  // 已重构为 3D 章节选择（魔方拆解 5 块），HTML 全息屏停用
  // setTimeout(showJumpHolo, 150);
});

// 3D 章节选择：点击拆解后的魔方块 → 跳转章节
window.addEventListener('aetherCubeChapterSelected', (event) => {
  const chapterIndex = Number(event.detail?.chapterIndex);
  if (Number.isFinite(chapterIndex)) triggerJumpToChapter(chapterIndex);
});

// 航路按钮：M9 可跳转，其余为占位（先只发事件，后续界面完善后绑定）
jumpHoloRoutes.forEach(button => {
  button.addEventListener('click', () => {
    const target = Number(button.dataset.holoTarget);
    const enabled = button.dataset.enabled === 'true';
    if (button.dataset.enabled !== 'true') {
      window.dispatchEvent(new CustomEvent('jumpRouteLocked', {
        detail: { target, chapterIndex: target }
      }));
      return;
    }
    if (enabled) triggerJumpToChapter(target);
  });
});

document.addEventListener('click', event => {
  if (!holoVisible) return;
  if (event.target.closest('[data-close-holo]')) {
    hideJumpHolo();
    // 取消返航：宇宙魔方重新渐渐出现，可再次触发
    app.router.currentScene?.restoreAetherCube?.();
  }
});

function requestPrevMemory() {
  if (!app || app.router.isTransitioning || app._navigationLocked) return;
  if (isChapterBoundaryPrev()) {
    showChapterDock();
    return;
  }
  app.prevMemory();
}

function consumeM9Telemetry(event) {
  const detail = event.detail || {};
  if (!activeMemory || (detail.memoryId && detail.memoryId !== activeMemory.id)) return;
  if (detail.capturedCount !== undefined) {
    updateM9PeculiarCount(detail.capturedCount, detail.totalPeculiar);
  }
  if (detail.status && !detail.phase && !detail.t) setM9Status(detail.status);
}

window.addEventListener('redshiftReady', event => {
  const detail = event.detail || {};
  if (!activeMemory || (detail.memoryId && detail.memoryId !== activeMemory.id)) return;
  if (m9Peculiar && detail.peculiarCount !== undefined) {
    m9PeculiarTotal = Number(detail.peculiarCount) || 0;
    m9Peculiar.textContent = `本动星体 0 / ${m9PeculiarTotal}`;
  }
  setM9Status('W S 前后飞行，A D 平移；拖动转向，滚轮望远镜缩放；按住空格进入光谱分析，对准异常显影记忆。');
});

window.addEventListener('redshiftChange', event => {
  const detail = event.detail || {};
  if (!activeMemory || (detail.memoryId && detail.memoryId !== activeMemory.id)) return;
  if (m9Age && detail.label) m9Age.textContent = detail.label;
  setM9SpectrumColor(detail.color);
  setM9SpectrumMarker(detail.t);
  if (m9Chapter && detail.color) m9Chapter.style.color = detail.color;
});

window.addEventListener('redshiftStatus', event => {
  const detail = event.detail || {};
  if (!activeMemory || (detail.memoryId && detail.memoryId !== activeMemory.id)) return;
  setM9Status(detail.status);
});

window.addEventListener('spectralRevealed', event => {
  const detail = event.detail || {};
  if (!activeMemory || (detail.memoryId && detail.memoryId !== activeMemory.id)) return;
  setM9RemnantRevealed(detail.id);
});

window.addEventListener('spectralExpanded', event => {
  const detail = event.detail || {};
  if (!activeMemory || (detail.memoryId && detail.memoryId !== activeMemory.id)) return;
  setM9Panel(detail);
});

window.addEventListener('peculiarCaptured', event => {
  const detail = event.detail || {};
  if (!activeMemory || (detail.memoryId && detail.memoryId !== activeMemory.id)) return;
  updateM9PeculiarCount(detail.count, detail.total);
  setM9Status(`已捕获 ${detail.count} / ${detail.total} 颗本动星体。`);
});

window.addEventListener('peculiarReleased', event => {
  const detail = event.detail || {};
  if (!activeMemory || (detail.memoryId && detail.memoryId !== activeMemory.id)) return;
  updateM9PeculiarCount(detail.count, detail.total);
});

window.addEventListener('counterflowGenerated', event => {
  const detail = event.detail || {};
  if (!activeMemory || (detail.memoryId && detail.memoryId !== activeMemory.id)) return;
  setM9RemnantRevealed(detail.id);
  setM9Status('双螺旋晶体已凝结：捕获两颗本动星体，见证逆流交汇。');
  if (canFinishChapter()) showChapterDock();
});

window.addEventListener('redshiftTelemetry', consumeM9Telemetry);

window.addEventListener('memoirComplete', () => {
  if (narrativePrimary) {
    narrativePrimary.textContent = '回忆录已抵达宇宙的尽头。';
    narrativePrimary.classList.add('visible');
  }
  if (narrativeSecondary) {
    narrativeSecondary.textContent = '感谢您穿越这段时空。';
    narrativeSecondary.classList.add('visible');
  }
  if (nextBtn) nextBtn.disabled = true;
});

nextBtn?.addEventListener('click', () => requestNextMemory());
prevBtn?.addEventListener('click', () => requestPrevMemory());

function m9Zoom(factor) {
  const scene = app.router.currentScene;
  if (scene?.zoomBy) scene.zoomBy(factor);
}
m9ZoomIn?.addEventListener('click', () => m9Zoom(1.25));
m9ZoomOut?.addEventListener('click', () => m9Zoom(0.8));
m9ZoomReset?.addEventListener('click', () => {
  const scene = app.router.currentScene;
  if (scene?.resetZoom) scene.resetZoom();
});

function setM9JoystickVisible(visible) {
  m9Joystick?.classList.toggle('is-visible', Boolean(visible));
  if (!visible && m9JoystickKnob) m9JoystickKnob.style.transform = 'translate(0px, 0px)';
}

function m9JoystickSwim(normalizedY) {
  const scene = app.router.currentScene;
  if (scene?.swimFromJoystick) scene.swimFromJoystick(normalizedY);
  else if (!normalizedY) {
    const rig = scene?.cameraRig;
    if (rig?.target?.x) rig.target.x = Math.min(Math.max(rig.target.x, -790), 790);
  }
}

(function initM9Joystick() {
  if (!m9Joystick || !m9JoystickKnob) return;
  const R = 64;
  let active = false, pointerId = null;
  const move = (clientX, clientY) => {
    const rect = m9Joystick.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const len = Math.hypot(dx, dy);
    if (len > R) { dx = dx / len * R; dy = dy / len * R; }
    m9JoystickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    m9JoystickSwim(-dy / R);
  };
  m9Joystick.addEventListener('pointerdown', event => {
    if (!active && document.body.classList.contains('m9-active')) {
      active = true; pointerId = event.pointerId;
      m9Joystick.setPointerCapture(pointerId);
      move(event.clientX, event.clientY);
    }
  });
  m9Joystick.addEventListener('pointermove', event => {
    if (active && event.pointerId === pointerId) move(event.clientX, event.clientY);
  });
  const release = () => {
    if (!active) return;
    active = false; pointerId = null;
    m9JoystickKnob.style.transform = 'translate(0px, 0px)';
    m9JoystickSwim(0);
  };
  m9Joystick.addEventListener('pointerup', release);
  m9Joystick.addEventListener('pointercancel', release);
})();

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && chapterDock?.classList.contains('is-open')) {
    event.preventDefault();
    hideChapterDock();
    return;
  }
  const target = event.target;
  const isInteractive = target instanceof HTMLElement &&
    (target.matches('button, a, input, textarea, select') || target.isContentEditable);
  if (activeMemory && document.body.classList.contains('m9-active')) {
    const handled = app.router.currentScene?.onKeyDown?.(event.key, event);
    if (handled) {
      event.preventDefault();
      return;
    }
  }
  if (activeMemory && document.body.classList.contains('m8-active')) {
    const handled = app.router.currentScene?.onKeyDown?.(event.key);
    if (handled) {
      event.preventDefault();
      return;
    }
  }
  if (activeMemory && target === canvas && app.router.currentScene?.onKeyDown?.(event.key)) {
    event.preventDefault();
    return;
  }
  if (isInteractive) return;
  if (event.key === ' ' && activeMemory) {
    event.preventDefault();
    window.dispatchEvent(new CustomEvent('spatialMemoryScanRequested', {
      detail: { action: 'scan', trigger: 'keyboard', memoryId: activeMemory.id }
    }));
    setM8Status('正在扫描整个暗物质宇宙网…');
  } else if (event.key === ' ') {
    event.preventDefault();
    requestNextMemory();
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    requestNextMemory();
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault();
    requestPrevMemory();
  } else if (event.key === 'Escape' && activeMemory) {
    canvas?.focus({ preventScroll: true });
  }
});

document.addEventListener('keyup', event => {
  if (activeMemory && document.body.classList.contains('m9-active')) {
    const handled = app.router.currentScene?.onKeyUp?.(event.key, event);
    if (handled) event.preventDefault();
  }
});

app.init().catch(error => {
  console.error('App initialization failed:', error);
  showLoadingError(error.message || '初始化失败');
});

window.addEventListener('beforeunload', () => app.destroy());
window.__cosmicMemoirApp = app;
