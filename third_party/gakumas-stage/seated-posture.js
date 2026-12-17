function catalogOf(item) {
    return item?.catalog || item || {};
}

function familyOf(item) {
    const catalog = catalogOf(item);
    return String(catalog.family || item?.family || '').trim().toLowerCase();
}

export const SEATED_POSTURE_MODES = Object.freeze(['sit-001', 'sit-002']);

export const SEATED_POSTURE_SPECS = Object.freeze({
    'sit-001': Object.freeze({
        mode: 'sit-001',
        label: '坐椅子',
        sitStem: 'mot-all-chr-cmmn-sit-001-in',
        sitBody: 'mot-all-chr-cmmn-sit-001-in-b',
        standupStem: 'mot-all-chr-cmmn-standup-001-in',
        standupSelector: 'standup-chair',
    }),
    'sit-002': Object.freeze({
        mode: 'sit-002',
        label: '坐地上',
        sitStem: 'mot-all-chr-cmmn-sit-002-in',
        sitBody: 'mot-all-chr-cmmn-sit-002-in-b',
        standupStem: 'mot-all-chr-cmmn-standup-002-in',
        standupSelector: 'standup-floor',
    }),
});

export function normalizeSeatedPosture(mode) {
    const token = String(mode || '').trim().toLowerCase();
    if (token === 'sit-001' || token === 'sit' || token === 'sit-chair') return 'sit-001';
    if (token === 'sit-002' || token === 'sit-floor') return 'sit-002';
    return '';
}

/**
 * Inspect either a raw cue string (e.g. 'sit-001', 'standup-002') or a parsed
 * portrait cue object ({ mode, gesture, bodySelector, file }) and return the
 * posture transition it represents:
 *   'sit-001' | 'sit-002' | 'standup-001' | 'standup-002' | 'standup' | 'exit' | ''
 */
export function postureActionFromCue(cue) {
    if (!cue) return '';
    if (typeof cue === 'string') {
        const token = cue.trim().toLowerCase();
        if (!token) return '';
        if (token === 'sit-001' || token === 'sit' || token === 'sit_001' || token === 'sit-chair'
            || token === 'drink-sit' || token === 'drink_sit' || token === 'drink-seated'
            || token === 'eat' || token === 'eat-001' || token === 'eat-002' || token === 'eat-003'
            || token === 'eat_001' || token === 'eat_002' || token === 'eat_003' || token === 'eat-seated'
            || /mot[-_]all[-_]chr[-_]cmmn[-_](?:sit[-_]001|eat[-_]00[123]|nomu[-_]004)/.test(token)) return 'sit-001';
        if (token === 'sit-002' || token === 'sit_002' || token === 'sit-floor'
            || /mot[-_]all[-_]chr[-_]cmmn[-_]sit[-_]002/.test(token)) return 'sit-002';
        if (token === 'standup-001' || token === 'standup_001' || token === 'stand-001' || token === 'standup-chair'
            || /mot[-_]all[-_]chr[-_]cmmn[-_]standup[-_]001/.test(token)) return 'standup-001';
        if (token === 'standup-002' || token === 'standup_002' || token === 'stand-002' || token === 'standup-floor'
            || /mot[-_]all[-_]chr[-_]cmmn[-_]standup[-_]002/.test(token)) return 'standup-002';
        if (token === 'standup') return 'standup';
        if (token === 'exit' || token === 'exit-run') return 'exit';
        return '';
    }
    if (typeof cue === 'object') {
        if (cue.file) {
            const fromFile = postureActionFromCue(cue.file);
            if (fromFile) return fromFile;
        }
        const selector = String(cue.bodySelector || '').trim().toLowerCase();
        if (selector === 'sit-chair' || selector === 'drink-seated'
            || selector === 'eat-seated' || selector === 'eat-001' || selector === 'eat-002' || selector === 'eat-003') return 'sit-001';
        if (selector === 'sit-floor') return 'sit-002';
        if (selector === 'standup-chair') return 'standup-001';
        if (selector === 'standup-floor') return 'standup-002';
        const gesture = String(cue.gesture || '').trim().toLowerCase();
        if (gesture === 'sit' || gesture === 'eat') return 'sit-001';
        if (gesture === 'standup') return 'standup';
        if (gesture === 'exit' || gesture === 'exit-run') return 'exit';
    }
    return '';
}

const SEATED_LOCKED_BONES = new Set([
    'reference',
    'root',
    'center',
    'hips',
    'pelvis',
    'lowerbody',
    'waist',
    'leftupleg',
    'rightupleg',
    'leftleg',
    'rightleg',
    'leftfoot',
    'rightfoot',
    'lefttoebase',
    'righttoebase',
    'lefttoeend',
    'righttoeend',
    'leftlegik',
    'rightlegik',
    'leftfootik',
    'rightfootik',
    'lefttoeik',
    'righttoeik',
]);

const SEATED_LOCKED_BONE_PATTERN = /^(?:全ての親|センター|グルーブ|腰|下半身|[左右](?:足|ひざ|膝|足首|つま先|足ＩＫ|足ik|つま先ＩＫ|つま先ik))|(?:^|_)(?:hips|pelvis|lowerbody|upleg|thigh|calf|knee|ankle|foot|toe|leg)(?:$|_|ik|base|end)/iu;

export function trackBoneName(trackName) {
    const raw = String(trackName || '');
    const bracket = /^\.bones\[([^\]]+)\]\./u.exec(raw);
    if (bracket) return bracket[1];
    const dot = raw.lastIndexOf('.');
    return dot > 0 ? raw.slice(0, dot) : raw;
}

export function isSeatedLowerOrHipsBone(boneName) {
    const raw = String(boneName || '').trim();
    if (!raw) return false;
    const normalized = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (SEATED_LOCKED_BONES.has(normalized)) return true;
    return SEATED_LOCKED_BONE_PATTERN.test(raw);
}

export function isSeatedLowerOrHipsTrack(trackName) {
    const raw = String(trackName || '');
    if (/\.morphTargetInfluences\[/.test(raw)) return false;
    return isSeatedLowerOrHipsBone(trackBoneName(raw));
}

function createLockedFinalFrameTrack(track, duration) {
    const stride = typeof track.getValueSize === 'function'
        ? track.getValueSize()
        : Math.max(1, Math.round(track.values.length / Math.max(1, track.times.length)));
    const endStart = Math.max(0, track.values.length - stride);
    const lastValues = Array.from(track.values.slice(endStart, endStart + stride));
    const span = Number.isFinite(duration) && duration > 0 ? duration : 0.01;
    const TrackCtor = track.constructor;
    return new TrackCtor(track.name, [0, span], [...lastValues, ...lastValues]);
}

/**
 * Build body animation tracks for a seated actor:
 * - Upper-body tracks (Spine, Spine1, Spine2, Neck, Head, arms, hands, fingers)
 *   come from the target action clip (`upperTracks`).
 * - Hips (position + quaternion), Pelvis, Reference, and all lower-body tracks
 *   are locked to the final seated keyframe of `seatedBaseTracks` (sit-001 or sit-002).
 */
export function composeSeatedBodyTracks(upperTracks, seatedBaseTracks, duration = 1) {
    const upper = [];
    for (const track of Array.isArray(upperTracks) ? upperTracks : []) {
        if (!track || /\.morphTargetInfluences\[/.test(track.name)) continue;
        if (isSeatedLowerOrHipsTrack(track.name)) continue;
        upper.push(typeof track.clone === 'function' ? track.clone() : track);
    }
    const lockedLower = [];
    for (const track of Array.isArray(seatedBaseTracks) ? seatedBaseTracks : []) {
        if (!track || /\.morphTargetInfluences\[/.test(track.name)) continue;
        if (!isSeatedLowerOrHipsTrack(track.name)) continue;
        lockedLower.push(createLockedFinalFrameTrack(track, duration));
    }
    return [...lockedLower, ...upper];
}

/** Keep only upper-body non-morph tracks (used for additive idle breathing while seated). */
export function filterUpperBodyTracks(tracks) {
    return (Array.isArray(tracks) ? tracks : []).filter(track =>
        track && !/\.morphTargetInfluences\[/.test(track.name) && !isSeatedLowerOrHipsTrack(track.name));
}

/**
 * Compute every actor's seated posture immediately before `targetIndex`.
 * Resets all postures whenever the background changes between beats, and
 * clears an actor's posture when they stand up or exit.
 */
export function computeActorPosturesBeforeBeat(beats, targetIndex, resolveActorId, {
    initialPostures = null,
    backgroundChanged = null,
} = {}) {
    const postures = new Map();
    if (initialPostures instanceof Map) {
        for (const [id, mode] of initialPostures.entries()) {
            const normalized = normalizeSeatedPosture(mode);
            if (id && normalized) postures.set(id, normalized);
        }
    }
    const list = Array.isArray(beats) ? beats : [];
    const limit = Math.max(0, Math.min(Number(targetIndex) || 0, list.length));
    let previousBg = '';
    for (let i = 0; i < limit; i++) {
        const beat = list[i];
        if (!beat) continue;
        if (i > 0 && typeof backgroundChanged === 'function'
            && backgroundChanged(previousBg, beat.background, beat.backgroundExplicit)) {
            postures.clear();
        }
        if (beat.background) previousBg = beat.background;
        const actorId = typeof resolveActorId === 'function' ? resolveActorId(beat.speaker) : '';
        if (!actorId) continue;
        const action = postureActionFromCue(beat.cue);
        if (action === 'sit-001' || action === 'sit-002') {
            postures.set(actorId, action);
        } else if (action === 'standup-001' || action === 'standup-002' || action === 'standup' || action === 'exit') {
            postures.delete(actorId);
        }
    }
    return postures;
}

/** Return true for the common sit entry motions we want to expose. */
export function isPreferredSitItem(item) {
    const catalog = catalogOf(item);
    return familyOf(item) === 'sit'
        && String(catalog.scope || item?.scope || '') === 'all'
        && String(catalog.phase || item?.phase || '') === 'in'
        && !String(catalog.variant || item?.variant || '')
        && ['001', '002'].includes(String(catalog.index || item?.index || ''));
}

/** Remove home/variant/loop sit items while preserving every other family. */
export function filterPreferredSitItems(items) {
    return (Array.isArray(items) ? items : []).filter(item => familyOf(item) !== 'sit' || isPreferredSitItem(item));
}
