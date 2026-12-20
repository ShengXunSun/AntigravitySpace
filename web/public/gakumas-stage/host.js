// Force Gakumas-Player's loader onto the same-origin /gakumas-stage/library/file/
// disk cache before importing or preparing the resource library, avoiding
// port-partitioned browser CacheStorage across Electron restarts.
try {
  window.localStorage.setItem('mmd-library-source', 'local');
} catch {
  // Ignore storage restrictions.
}

import * as THREE from 'three';
import { loadResourceLibrary } from './asset-runtime.js?v=20261202-profile-bytes';
import { motionAvailability } from './library-client.js?v=20261017-browser-cache-v1';
import { outfitGroup } from './outfit-library.js?v=20261123-outfits';
import { LivePortraitRuntime } from './live-portrait.js';
import { parsePortraitCue, portraitPerformanceCandidates } from './portrait-cues.js?v=20261212-seated-posture-v1';
import { SCENE_IDOLS } from './scene-protocol.js?v=20261111-hkne-motions-v1';

const PARENT_ORIGIN = window.location.origin;
const IDOL_TO_SCENE_NAME = Object.fromEntries(
  Object.entries(SCENE_IDOLS).map(([name, id]) => [id, name]),
);

const GROUP_ORDER = Object.freeze({
  default: 0,
  solo: 1,
  casl: 2,
  schl: 3,
  trng: 4,
  cstm: 5,
  other: 6,
});

const LIGHTING_PRESETS = Object.freeze({
  day: {
    keyColor: [1.02, 0.99, 0.94],
    keyStrength: 1.0,
    rimColor: [1.0, 0.96, 0.88],
    rimStrength: 0.92,
  },
  night: {
    keyColor: [0.95, 0.82, 0.68],
    keyStrength: 0.78,
    rimColor: [0.62, 0.74, 1.05],
    rimStrength: 1.15,
  },
});

const canvas = document.getElementById('stage');
const tempVec = new THREE.Vector3();

let runtime = null;
let loadSeq = 0;
let cueSeq = 0;
let currentIdolId = '';
let currentCostume = '';
let currentQuality = 'high';
let currentLighting = 'day';
let currentTransform = { scale: 1, offsetX: 0, offsetY: 0 };
let isTalking = false;
let lastTalkHint = '';
let lastCue = 'idle';
let disposed = false;
let idlePollTimer = null;
let idleHoldTimer = null;
let idleCapTimer = null;
let resizeRaf = 0;
let cachedBones = null;
let lastHoverCheckMs = 0;
let pointerDownPos = null;
// Remember recently played body clips per (idolId:cue) across idle returns so multi-clip cues rotate.
const recentBodyClipsByCue = new Map();
const MAX_RECENT_CLIPS_PER_CUE = 4;

function pickFreshPerformanceForCue(speakerToken, safeCue, idolId) {
  if (!runtime?.ready || safeCue === 'idle' || typeof runtime.catalogItems !== 'function') {
    return null;
  }
  try {
    const parsed = parsePortraitCue(speakerToken, 'dialogue', idolId);
    if (!parsed) return null;
    const rawCatalog = runtime.catalogItems({
      anyCharacter: parsed.mode === 'file' || Boolean(parsed.faceFile),
    });
    const readyCatalog = runtime.indexByPack
      ? rawCatalog.filter((item) => motionAvailability(item, runtime.indexByPack).ready)
      : rawCatalog;
    const candidates = portraitPerformanceCandidates(parsed, readyCatalog, idolId).filter(
      (item) => item && item.body,
    );
    if (candidates.length <= 1) return candidates[0] || null;

    const historyKey = `${idolId}:${safeCue}`;
    const history = recentBodyClipsByCue.get(historyKey) || [];
    let pool = candidates;
    for (let keep = Math.min(history.length, MAX_RECENT_CLIPS_PER_CUE); keep >= 1; keep -= 1) {
      const blocked = new Set(history.slice(-keep));
      const fresh = candidates.filter((item) => !blocked.has(String(item.body || '')));
      if (fresh.length > 0) {
        pool = fresh;
        break;
      }
    }
    const chosen = pool[Math.floor(Math.random() * pool.length)] || candidates[0];
    if (chosen?.body) {
      const nextHistory = [...history, String(chosen.body)].slice(-MAX_RECENT_CLIPS_PER_CUE);
      recentBodyClipsByCue.set(historyKey, nextHistory);
    }
    return chosen;
  } catch {
    return null;
  }
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function post(message) {
  if (disposed || !window.parent || window.parent === window) return;
  try {
    window.parent.postMessage({ source: 'gakumas-stage-host', ...message }, PARENT_ORIGIN);
  } catch {
    // Ignore detached parent frames.
  }
}

function clearIdleTimers() {
  if (idlePollTimer !== null) {
    window.clearInterval(idlePollTimer);
    idlePollTimer = null;
  }
  if (idleHoldTimer !== null) {
    window.clearTimeout(idleHoldTimer);
    idleHoldTimer = null;
  }
  if (idleCapTimer !== null) {
    window.clearTimeout(idleCapTimer);
    idleCapTimer = null;
  }
}

function buildCatalog(config) {
  const idols = Array.isArray(config?.idols) ? config.idols : [];
  return idols.map((idol) => {
    const costumes = [
      {
        id: 'Default',
        label: idol.outfit ? `Default (${idol.outfit})` : 'Default',
        group: 'default',
        localOnly: Boolean(idol.localOnly),
      },
    ];
    for (const [key, variant] of Object.entries(idol.costumes || {})) {
      if (!variant || variant.localOnly) continue;
      if (key === 'Solo1') {
        costumes.push({
          id: key,
          label: variant.name ? `Solo1 - ${variant.name}` : 'Solo1',
          group: 'solo',
          localOnly: false,
        });
        continue;
      }
      const grp = outfitGroup(key) || 'other';
      const label = variant.name && variant.name !== key ? `${variant.name} (${key})` : key;
      costumes.push({
        id: key,
        label,
        group: grp,
        localOnly: false,
      });
    }
    costumes.sort((a, b) => {
      const ga = GROUP_ORDER[a.group] ?? 9;
      const gb = GROUP_ORDER[b.group] ?? 9;
      if (ga !== gb) return ga - gb;
      return a.label.localeCompare(b.label);
    });
    return {
      id: idol.id,
      name: idol.name || idol.id,
      hasDedicatedVisemes: Boolean(idol.visemes?.A),
      costumes,
    };
  });
}

function hasWebGl2() {
  if (!(canvas instanceof HTMLCanvasElement)) return false;
  if (typeof window.WebGL2RenderingContext === 'undefined') return false;
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2', { alpha: true, antialias: false });
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function applyLighting() {
  if (!runtime) return;
  const preset = currentLighting === 'night' ? LIGHTING_PRESETS.night : LIGHTING_PRESETS.day;
  runtime.setLightOverride(preset);
}

function applyTransform() {
  if (!runtime) return;
  const w = Math.max(320, window.innerWidth || 1240);
  const h = Math.max(320, window.innerHeight || 820);
  const scale = clamp(Number(currentTransform.scale) || 1, 0.55, 1.8);
  const offsetX = Number(currentTransform.offsetX) || 0;
  const offsetY = Number(currentTransform.offsetY) || 0;
  runtime.setShotFrame({
    scale,
    shiftX: (offsetX / w) * 1.4,
    originY: clamp(0.68 - (offsetY / h) * 0.65, 0.22, 0.88),
  });
}

function collectHitBones(model) {
  const bones = {
    head: null,
    neck: null,
    chest: null,
    waist: null,
    hips: null,
  };
  if (!model) return bones;
  model.traverse((child) => {
    if (!child.isBone) return;
    const name = String(child.name || '');
    if (!bones.head && /^(?:head|頭|頭部)$/i.test(name)) bones.head = child;
    else if (!bones.neck && /^(?:neck|首)$/i.test(name)) bones.neck = child;
    else if (!bones.chest && /^(?:upperbody2|chest|spine2|spine1|上半身2)$/i.test(name)) bones.chest = child;
    else if (!bones.waist && /^(?:upperbody|spine|上半身)$/i.test(name)) bones.waist = child;
    else if (!bones.hips && /^(?:hips|pelvis|lowerbody|下半身|センター)$/i.test(name)) bones.hips = child;
  });
  return bones;
}

function projectBone(bone, width, height) {
  if (!bone || !runtime?.camera) return null;
  bone.getWorldPosition(tempVec);
  tempVec.project(runtime.camera);
  if (tempVec.z < -1 || tempVec.z > 1) return null;
  return {
    x: (tempVec.x * 0.5 + 0.5) * width,
    y: (-tempVec.y * 0.5 + 0.5) * height,
  };
}

function detectHitZone(clientX, clientY) {
  if (!runtime?.ready || !runtime.camera || !cachedBones || !(canvas instanceof HTMLCanvasElement)) {
    return null;
  }
  const rect = canvas.getBoundingClientRect();
  const width = rect.width;
  const height = rect.height;
  if (width <= 0 || height <= 0) return null;
  const x = clientX - rect.left;
  const y = clientY - rect.top;

  runtime.camera.updateMatrixWorld();
  runtime.camera.updateProjectionMatrix();
  if (typeof runtime.applyShotProjection === 'function') {
    runtime.applyShotProjection();
  }

  const head = projectBone(cachedBones.head || runtime.gakumasHeadBone, width, height);
  const neck = projectBone(cachedBones.neck, width, height);
  const chest = projectBone(cachedBones.chest || cachedBones.waist, width, height);
  const hips = projectBone(cachedBones.hips, width, height);

  if (head) {
    const neckDist = neck ? Math.hypot(head.x - neck.x, head.y - neck.y) : height * 0.065;
    const headRadius = clamp(neckDist * 1.9, height * 0.065, height * 0.145);
    const headCenterY = head.y - headRadius * 0.35;
    const dist = Math.hypot(x - head.x, y - headCenterY);
    if (dist <= headRadius) return 'head';

    const topY = neck ? neck.y : head.y + headRadius * 0.45;
    const bottomY = hips ? Math.max(hips.y + height * 0.14, height * 0.92) : height;
    const centerX = chest ? (chest.x + head.x) * 0.5 : head.x;
    const halfWidth = clamp(headRadius * 1.65, width * 0.08, width * 0.2);
    if (y >= topY && y <= bottomY && Math.abs(x - centerX) <= halfWidth) {
      return 'body';
    }
  }
  return null;
}

function scheduleReturnToIdle(seq) {
  clearIdleTimers();
  const triggerIdle = () => {
    clearIdleTimers();
    if (disposed || seq !== cueSeq || !runtime?.ready) return;
    void playCue('idle', false);
  };
  const startHold = () => {
    if (idleHoldTimer !== null) return;
    idleHoldTimer = window.setTimeout(() => {
      if (isTalking) {
        idleHoldTimer = null;
        return;
      }
      triggerIdle();
    }, 2400);
  };

  idlePollTimer = window.setInterval(() => {
    if (disposed || seq !== cueSeq || !runtime?.ready) {
      clearIdleTimers();
      return;
    }
    if (runtime.basePerformanceFinished && !isTalking) {
      startHold();
    }
  }, 250);

  idleCapTimer = window.setTimeout(() => {
    if (!isTalking) triggerIdle();
  }, 12_000);
}

async function playCue(cue, returnToIdle = true) {
  const safeCue = String(cue || 'idle').trim().toLowerCase();
  lastCue = safeCue;
  if (!runtime?.ready) return false;

  cueSeq += 1;
  const seq = cueSeq;
  clearIdleTimers();

  const idolId = runtime.idolId || currentIdolId || 'fktn';
  const sceneName = IDOL_TO_SCENE_NAME[idolId] || '';
  let played = false;
  if (sceneName) {
    const speakerToken = `${sceneName}(__beat-paired__${safeCue})`;
    const chosen = pickFreshPerformanceForCue(speakerToken, safeCue, idolId);
    const hadPlannedMap = Boolean(runtime.plannedPerformances instanceof Map);
    try {
      if (chosen) {
        if (!hadPlannedMap) runtime.plannedPerformances = new Map();
        runtime.plannedPerformances.set(speakerToken, chosen);
      }
      played = await runtime.playSpeakerCue(speakerToken, {
        slideType: 'dialogue',
        isCurrent: () => seq === cueSeq && !disposed,
      });
    } catch {
      played = false;
    } finally {
      if (chosen && runtime?.plannedPerformances instanceof Map) {
        runtime.plannedPerformances.delete(speakerToken);
      }
    }
  }
  if (!played && seq === cueSeq && !disposed) {
    try {
      const idx = await runtime.ensureFamily(safeCue, { play: true, preferPairing: 'paired' });
      played = idx >= 0;
    } catch {
      played = false;
    }
  }
  if (!played && seq === cueSeq && !disposed && safeCue !== 'idle') {
    try {
      const idx = await runtime.ensureFamily(safeCue, { play: true });
      played = idx >= 0;
    } catch {
      played = false;
    }
  }

  if (
    played &&
    seq === cueSeq &&
    returnToIdle &&
    safeCue !== 'idle' &&
    safeCue !== 'think' &&
    safeCue !== 'sit'
  ) {
    scheduleReturnToIdle(seq);
  }
  return played;
}

function waitTwoFrames() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  });
}

async function loadCharacter(idolId, costume = 'Default', quality = 'high') {
  if (disposed || !(canvas instanceof HTMLCanvasElement)) return;
  const nextIdol = String(idolId || 'fktn').trim() || 'fktn';
  const nextCostume = String(costume || 'Default').trim() || 'Default';
  const nextQuality = quality === 'balanced' ? 'balanced' : 'high';

  if (
    runtime?.ready &&
    currentIdolId === nextIdol &&
    currentCostume === nextCostume &&
    currentQuality === nextQuality
  ) {
    post({ type: 'character_ready', idolId: nextIdol, costume: nextCostume });
    return;
  }

  loadSeq += 1;
  const seq = loadSeq;
  if (currentIdolId && currentIdolId !== nextIdol) {
    lastCue = 'idle';
  }
  clearIdleTimers();
  cachedBones = null;

  post({
    type: 'character_loading',
    idolId: nextIdol,
    costume: nextCostume,
    message: nextIdol === 'fktn' && nextCostume === 'Default' ? 'Loading 3D Kotone...' : `Loading ${nextIdol}...`,
  });

  if (runtime) {
    try {
      runtime.dispose();
    } catch {
      // Ignore cleanup errors.
    }
    runtime = null;
  }

  const options =
    nextQuality === 'balanced'
      ? {
          autoIdleAdditiveOnHold: true,
          textureMaxDimension: 1024,
          shadowMapSize: 1024,
          cameraDistanceFactor: 1.38,
          cameraTargetY: 0.68,
        }
      : {
          autoIdleAdditiveOnHold: true,
          textureMaxDimension: 2048,
          shadowMapSize: 2048,
          cameraDistanceFactor: 1.38,
          cameraTargetY: 0.68,
        };

  const nextRuntime = new LivePortraitRuntime(canvas, options);
  runtime = nextRuntime;

  try {
    const ok = await nextRuntime.ensure(nextIdol, nextCostume);
    if (disposed || seq !== loadSeq) {
      nextRuntime.dispose();
      return;
    }
    if (!ok) {
      throw new Error(`Could not load ${nextIdol} (${nextCostume}).`);
    }
    currentIdolId = nextIdol;
    currentCostume = nextCostume;
    currentQuality = nextQuality;
    cachedBones = collectHitBones(nextRuntime.model);
    applyLighting();
    applyTransform();
    nextRuntime.resize();
    nextRuntime.show();
    await waitTwoFrames();
    if (disposed || seq !== loadSeq) return;
    post({ type: 'character_ready', idolId: nextIdol, costume: nextCostume });
    if (lastCue && lastCue !== 'idle') {
      void playCue(lastCue, lastCue !== 'think');
    }
  } catch (err) {
    if (disposed || seq !== loadSeq) return;
    const message = err instanceof Error ? err.message : String(err);
    post({ type: 'character_error', message, idolId: nextIdol, costume: nextCostume });
  }
}

function setPointer(nx, ny) {
  if (!runtime?.ready) return;
  const x = clamp(Number(nx) || 0, -1, 1) * 0.42;
  const y = clamp(-(Number(ny) || 0), -1, 1) * 0.32;
  runtime.setAttentionTarget('cursor', { x, y }, 420);
}

function setTalk(level, active, profileHint) {
  isTalking = Boolean(active);
  if (typeof profileHint === 'string') lastTalkHint = profileHint;
  if (!runtime?.ready) return;
  runtime.setTalkLevel(clamp(Number(level) || 0, 0, 1), {
    active: isTalking,
    profileHint: lastTalkHint,
    isTalk: true,
  });
}

function handleMessage(ev) {
  if (disposed) return;
  if (ev.origin !== PARENT_ORIGIN) return;
  const msg = ev.data;
  if (!msg || typeof msg !== 'object') return;

  switch (msg.type) {
    case 'load_character':
      void loadCharacter(msg.idolId, msg.costume, msg.quality);
      break;
    case 'play_cue':
      void playCue(msg.cue, msg.returnToIdle !== false);
      break;
    case 'set_lighting':
      currentLighting = msg.lighting === 'night' ? 'night' : 'day';
      applyLighting();
      break;
    case 'set_talk':
      setTalk(msg.level, msg.active, msg.profileHint);
      break;
    case 'set_pointer':
      setPointer(msg.nx, msg.ny);
      break;
    case 'set_transform':
      currentTransform = {
        scale: Number(msg.scale) || 1,
        offsetX: Number(msg.offsetX) || 0,
        offsetY: Number(msg.offsetY) || 0,
      };
      applyTransform();
      break;
    case 'dispose':
      disposed = true;
      clearIdleTimers();
      if (runtime) {
        runtime.dispose();
        runtime = null;
      }
      break;
    default:
      break;
  }
}

if (canvas instanceof HTMLCanvasElement) {
  canvas.addEventListener('webglcontextlost', (ev) => {
    ev.preventDefault();
    post({ type: 'webgl_error', message: 'WebGL graphics context was lost.' });
  });

  canvas.addEventListener('pointerdown', (ev) => {
    pointerDownPos = { x: ev.clientX, y: ev.clientY };
  });

  canvas.addEventListener('pointerup', (ev) => {
    if (!pointerDownPos) return;
    const dist = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
    pointerDownPos = null;
    if (dist > 6) return;
    const zone = detectHitZone(ev.clientX, ev.clientY);
    if (zone) {
      post({ type: 'click_zone', zone });
    }
  });

  canvas.addEventListener(
    'pointermove',
    (ev) => {
      const nx = (ev.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = (ev.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      setPointer(nx, ny);
      const now = performance.now();
      if (now - lastHoverCheckMs < 90) return;
      lastHoverCheckMs = now;
      const zone = detectHitZone(ev.clientX, ev.clientY);
      canvas.style.cursor = zone ? 'pointer' : 'default';
    },
    { passive: true },
  );
}

const resizeObserver = new ResizeObserver(() => {
  if (resizeRaf) cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(() => {
    resizeRaf = 0;
    runtime?.resize();
    applyTransform();
  });
});
resizeObserver.observe(document.documentElement);

document.addEventListener('visibilitychange', () => {
  if (!runtime?.ready) return;
  if (document.hidden) runtime.hide();
  else runtime.show();
});

window.addEventListener('message', handleMessage);

Object.defineProperty(window, '__agyspaceHostState', {
  configurable: true,
  get() {
    return {
      ready: Boolean(runtime?.ready),
      idolId: currentIdolId,
      costume: currentCostume,
      quality: currentQuality,
      lighting: currentLighting,
      lastCue,
      isTalking,
      basePerformanceFinished: Boolean(runtime?.basePerformanceFinished),
      hasHeadBone: Boolean(cachedBones?.head || runtime?.gakumasHeadBone),
    };
  },
});

async function bootstrap() {
  if (!hasWebGl2()) {
    post({ type: 'webgl_error', message: 'WebGL2 is unavailable. Using 2D portrait.' });
    return;
  }
  try {
    const library = await loadResourceLibrary();
    if (disposed) return;
    post({
      type: 'host_ready',
      idols: buildCatalog(library.config),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    post({ type: 'webgl_error', message: `Could not load 3D catalog: ${message}` });
  }
}

void bootstrap();
