import { stageSnapshot, sceneIdolId, SCENE_IDOLS } from './scene-protocol.js?v=20261111-hkne-motions-v1';
import { StageAttentionController } from './stage-attention.js?v=20261030-perf-diagnostic-v2';
import { stagePositionOffset } from './beat-player-core.js?v=20261110-hkne-3d-v1';
import { costumeEntryKey, resolveBeatCostume } from './beat-costumes.js?v=20261123-outfits';
import { ActorView } from './actor-view.js?v=20261112-stage-renderer-v1';

export class SceneDirector {
    // With a shared `stage`, actors have no canvas of their own: the stage draws
    // every visible one onto its canvas, and this director owns that stage.
    constructor(container, createRuntime, { stage = null } = {}) {
        this.container = container;
        this.createRuntime = createRuntime;
        this.stage = stage;
        this.entries = new Map();
        this.costumeEntries = new Map();
        this.generation = 0;
        this.controller = new AbortController();
    }

    allEntries() {
        return [...new Set([...this.entries.values(), ...this.costumeEntries.values()])];
    }

    getPerformanceSnapshot() {
        const actors = this.allEntries().map(entry => entry.player?.getPerformanceSnapshot?.({
            idolId: entry.view.idolId,
            costume: entry.view.costume,
            present: entry.present === true && entry.view.visible,
        })).filter(Boolean);
        const active = actors.filter(actor => actor.present && actor.ready);
        const renderer = this.stage?.shared
            ? this.stage.getPerformanceSnapshot?.() || {}
            : null;
        const actorRendererTotals = active.reduce((totals, actor) => {
            totals.drawCalls += Number(actor.renderer?.calls) || 0;
            totals.triangles += Number(actor.renderer?.triangles) || 0;
            totals.pixelRatio += Number(actor.renderer?.pixelRatio) || 0;
            totals.geometries += Number(actor.renderer?.geometries) || 0;
            totals.textures += Number(actor.renderer?.textures) || 0;
            return totals;
        }, { drawCalls: 0, triangles: 0, pixelRatio: 0, geometries: 0, textures: 0 });
        return {
            loadedActors: actors.filter(actor => actor.ready).length,
            activeActors: active.length,
            actors,
            aggregate: {
                drawCalls: renderer ? renderer.calls : actorRendererTotals.drawCalls,
                triangles: renderer ? renderer.triangles : actorRendererTotals.triangles,
                updateMs: active.reduce((total, actor) => total + (Number(actor.frame?.updateMs) || 0), 0),
                renderMs: active.reduce((total, actor) => total + (Number(actor.frame?.renderMs) || 0), 0),
                pixelRatio: renderer ? renderer.pixelRatio : actorRendererTotals.pixelRatio,
                geometries: renderer ? renderer.geometries : actorRendererTotals.geometries,
                textures: renderer ? renderer.textures : actorRendererTotals.textures,
                estimatedTextureBytes: active.reduce((total, actor) => total
                    + (Number(actor.textureBudget?.model?.estimatedBytesAfter) || 0)
                    + (Number(actor.textureBudget?.scene?.estimatedBytesAfter) || 0), 0),
                estimatedTextureBytesSaved: active.reduce((total, actor) => total
                    + (Number(actor.textureBudget?.model?.estimatedBytesSaved) || 0)
                    + (Number(actor.textureBudget?.scene?.estimatedBytesSaved) || 0), 0),
                phases: active.reduce((totals, actor) => {
                    for (const [name, value] of Object.entries(actor.frame?.phases || {})) {
                        totals[name] = (Number(totals[name]) || 0) + (Number(value) || 0);
                    }
                    return totals;
                }, {}),
                fixedSteps: active.reduce((total, actor) => total + (Number(actor.physics?.fixedSteps) || 0), 0),
                staticCollisionHits: active.reduce((total, actor) => total + (Number(actor.physics?.staticCollisionHits) || 0), 0),
                chainCollisionHits: active.reduce((total, actor) => total + (Number(actor.physics?.chainCollisionHits) || 0), 0),
            },
        };
    }

    getResourceSnapshots({ sceneTextureBytes = 0 } = {}) {
        const snapshots = this.allEntries().map(entry => entry.player?.getResourceSnapshot?.({
            label: [entry.view.idolId, entry.view.costume].filter(Boolean).join(' · ') || '偶像',
            kind: this.stage?.shared ? '偶像模型 / 共享 renderer' : '偶像独立 WebGL context',
            present: entry.present === true && entry.view.visible,
            sceneTextureBytes,
        })).filter(Boolean);
        if (this.stage?.shared) snapshots.push(this.stage.getResourceSnapshot({ sceneTextureBytes }));
        return snapshots;
    }

    // The entry a later slide will show for this idol, before activateCostumes()
    // has swapped it in.
    entryFor(idolId, costumes = {}) {
        return this.costumeEntries.get(costumeEntryKey(idolId, costumes?.[idolId] || 'Default')) || this.entries.get(idolId) || null;
    }

    activateCostumes(costumes = {}) {
        for (const idolId of this.entries.keys()) {
            const next = this.costumeEntries.get(costumeEntryKey(idolId, costumes[idolId] || 'Default'));
            const previous = this.entries.get(idolId);
            if (!next || next === previous) continue;
            previous.present = false;
            previous.view.hide();
            previous.player.setPresentationActive?.(false);
            next.position = previous.position;
            next.present = false;
            this.entries.set(idolId, next);
        }
    }

    async preload(cast, { prewarm = false, focusedId = '', cuesById = null, costumesById = null, resources = this.resources, performances = this.performances } = {}) {
        this.resources = resources;
        this.performances = performances;
        const ids = [...new Set((Array.isArray(cast) ? cast : []).map(String).filter(Boolean))];
        const pending = [];
        for (const idolId of ids) {
          const costumes = [...new Set(costumesById?.[idolId]?.length ? costumesById[idolId] : ['Default'])];
          for (const value of costumes) {
            const costume = resolveBeatCostume(value, idolId);
            if (!costume) return false;
            const entryKey = costumeEntryKey(idolId, costume);
            if (this.controller.signal.aborted) return false;
            if (!this.costumeEntries.has(entryKey)) {
                const canvas = this.stage ? null : this.container.ownerDocument.createElement('canvas');
                const view = new ActorView({ idolId, costume, canvas });
                if (canvas) this.container.append(canvas);
                const entry = { view, canvas, player: this.createRuntime(canvas), present: false, warmed: false };
                entry.player.view = view;
                entry.player.resources = resources;
                entry.player.plannedPerformances = performances?.get(idolId);
                this.costumeEntries.set(entryKey, entry);
                if (!this.entries.has(idolId)) this.entries.set(idolId, entry);
                entry.ready = entry.player.ensure(idolId, costume).catch(error => {
                    console.warn('[SceneDirector] model unavailable', idolId, error);
                    return false;
                }).then(ready => {
                    if (this.controller.signal.aborted) { entry.player.dispose(); return false; }
                    return ready;
                });
            }
            const existing = this.costumeEntries.get(entryKey);
            existing.player.resources = resources;
            existing.player.plannedPerformances = performances?.get(idolId);
            if (existing.player.facialEffects && resources) {
                existing.player.facialEffects.resources = resources;
                existing.player.facialEffects.loader.manager.setURLModifier(value => resources.resolve(value));
            }
            pending.push(existing);
          }
        }
        const readyEntries = (await Promise.all(pending.map(async entry => ({ entry, ready: await entry.ready })))).filter(item => item.ready).map(item => item.entry);
        let motionsReady = true;
        if (prewarm && readyEntries.length) {
            await Promise.all(readyEntries.map(async entry => {
                if (!entry.view.visible) {
                    const focused = entry.view.idolId === focusedId;
                    entry.player.setCrowdBudget?.({ count: focused ? 1 : 2, focused });
                }
                if (!entry.warmed && entry.player.prewarm) {
                    entry.warmed = await entry.player.prewarm();
                }
                const cues = cuesById instanceof Map ? cuesById.get(entry.view.idolId) : cuesById?.[entry.view.idolId];
                if (cues?.length && entry.player.preloadCues) {
                    const ready = await entry.player.preloadCues(cues);
                    motionsReady &&= ready;
                }
                if (!entry.view.visible) {
                    entry.player.setPresentationActive?.(false);
                }
            }));
        }
        return readyEntries.length === pending.length && motionsReady;
    }

    async sync(slides, index, { animate = true, entryCue = '', deferPresentation = false, onEntryCuePrepared = () => {}, costumes = {} } = {}) {
        const generation = ++this.generation;
        this.transitionAbort?.abort();
        this.transitionAbort = new AbortController();
        const signal = this.transitionAbort.signal;
        const snapshot = stageSnapshot(slides, index);
        const current = slides[index];
        const currentSpeaker = sceneIdolId(current?.speaker);
        const isCurrent = () => generation === this.generation && !this.controller.signal.aborted;
        await this.preload(snapshot.cast, { costumesById: Object.fromEntries(snapshot.cast.map(id => [id, [costumes[id] || 'Default']])) });
        if (!isCurrent()) return false;
        this.activateCostumes(costumes);
        await Promise.all([...this.entries].map(async ([idolId, entry]) => {
            const target = snapshot.actors[idolId];
            const position = target?.position || entry.position || 'center';
            if (!this.useShotFrame) entry.view.setOffset(stagePositionOffset(position));
            entry.position = position;
            let firstFrameReady = false;
            const startsCue = currentSpeaker === idolId && entryCue;
            const heldCue = currentSpeaker === idolId && current?.heldBeatCue;
            const restoresCue = heldCue && (!entry.present || entry.currentBeatCue !== heldCue);
            const cue = startsCue || (restoresCue && heldCue);
            if (target && current?.type === 'dialogue' && cue && (!entry.present || deferPresentation || restoresCue)
                && entry.player.playSpeakerCue) {
                if (!await entry.ready || !isCurrent()) return;
                // Beat owns the reveal after it applies the camera. Select the
                // cue once, and pose offscreen actors before their canvas shows.
                const firstFrame = !entry.present || !entry.view.visible;
                firstFrameReady = await entry.player.playSpeakerCue(cue, { slideType: 'dialogue', isCurrent, firstFrame });
                if (!isCurrent()) return;
                if (firstFrameReady) {
                    entry.currentBeatCue = cue;
                    if (startsCue) onEntryCuePrepared(entryCue, idolId);
                }
            }
            if (target && !entry.present) {
                if (!await entry.ready || !isCurrent()) return;
                const animated = animate && current?.type === 'stage' && current.action === 'enter' && current.idolId === idolId;
                if (animated) {
                    await entry.player.playStageTransition('enter', { signal, isCurrent, onStart: () => {
                        entry.present = true;
                        entry.view.show();
                        if (entry.player.setPresentationActive) entry.player.setPresentationActive(true);
                        else entry.player.resume();
                    } });
                } else {
                    if (!firstFrameReady && entry.player.prepareStageFirstFrame) {
                        const idleIndex = await entry.player.ensureFamily?.('idle', { play: false });
                        if (!isCurrent()) return;
                        if (idleIndex >= 0) entry.player.prepareStageFirstFrame(idleIndex);
                        entry.currentBeatCue = '';
                    }
                    entry.present = true;
                    if (!deferPresentation) {
                        entry.view.show();
                        if (entry.player.setPresentationActive) entry.player.setPresentationActive(true);
                        else entry.player.resume();
                    }
                }
            } else if (!target && entry.present) {
                const animated = animate && current?.type === 'stage' && current.action === 'exit' && current.idolId === idolId;
                if (animated) await entry.player.playStageTransition('exit', { signal, isCurrent });
                if (!isCurrent()) return;
                entry.present = false;
                entry.view.hide();
                entry.player.setSeatedPosture?.('');
                if (entry.player.setPresentationActive) entry.player.setPresentationActive(false);
                else entry.player.pause();
            }
        }));
        const present = Object.entries(snapshot.actors);
        const names = Object.fromEntries(Object.entries(SCENE_IDOLS).map(([name, id]) => [id, name]));
        const actionPromises = [];
        for (const [idolId, actor] of present) {
            const entry = this.entries.get(idolId);
            if (!entry) continue;
            if (!entry.player.setAttentionTarget) continue;
            let target = actor.look || null;
            if (target === 'auto') target = null;
            if (!target && currentSpeaker && currentSpeaker !== idolId && current?.type === 'dialogue') target = currentSpeaker;
            if (!target && present.length === 2 && (current?.type === 'narration' || current?.type === 'stage')) target = present.find(([other]) => other !== idolId)?.[0] || 'camera';
            if (!target && currentSpeaker === idolId && present.length === 2) target = present.find(([other]) => other !== idolId)?.[0] || 'camera';
            const vector = !target || target === 'camera' || target === 'none'
                ? { x: 0, y: 0 }
                : StageAttentionController.resolveTarget(idolId, target, Object.fromEntries(present.map(([id, value]) => [id, value.position])));
            entry.player.setAttentionTarget(target || 'camera', vector, actor.duration || 720);
            if (actor.action && entry.player.playSpeakerCue && names[idolId]) actionPromises.push(entry.player.playSpeakerCue(names[idolId] + '(' + actor.action + ')', { slideType: 'action', isCurrent }));
        }
        await Promise.all(actionPromises);
        this.refreshCrowdBudget(currentSpeaker);
        return isCurrent();
    }

    refreshCrowdBudget(speakerId = this.crowdSpeaker || '') {
        if (speakerId) this.crowdSpeaker = speakerId;
        const present = [...this.entries.values()].filter(entry => entry.present);
        const count = Math.max(1, present.length);
        const speakerPresent = present.some(entry => entry.view.idolId === this.crowdSpeaker);
        const fallback = speakerPresent ? null : present[0];
        for (const entry of this.allEntries()) {
            const visible = present.includes(entry);
            const focused = visible && (count <= 1 || entry.view.idolId === this.crowdSpeaker || entry === fallback);
            entry.player.setCrowdBudget?.({
                count: visible ? count : 2,
                focused,
            });
        }
    }

    async speak(speaker, slideType) {
        const speakerId = sceneIdolId(speaker);
        if (speakerId) this.refreshCrowdBudget(speakerId);
        const entry = this.entries.get(speakerId);
        if (!entry?.present) return false;
        const generation = this.generation;
        const isCurrent = () => generation === this.generation && entry.present && !this.controller.signal.aborted;
        const played = await entry.player.playSpeakerCue(speaker, { slideType, isCurrent });
        if (played && slideType === 'dialogue' && isCurrent()) entry.currentBeatCue = speaker;
        return played;
    }

    async setFacialEffects(speaker, effects = [], fallbackId = '') {
        const idolId = sceneIdolId(speaker) || fallbackId;
        const entry = idolId ? this.entries.get(idolId) : null;
        if (!entry?.player?.setFacialEffects) return false;
        return entry.player.setFacialEffects(effects);
    }

    setTalkLevel(speaker, level = 0, options = {}) {
        const idolId = sceneIdolId(speaker) || String(speaker || '').trim();
        const entry = idolId ? this.entries.get(idolId) : null;
        if (!entry?.player?.setTalkLevel) return false;
        entry.player.setTalkLevel(level, options);
        return true;
    }

    pause() {
        this.generation++;
        this.transitionAbort?.abort();
        for (const entry of this.allEntries()) entry.player.pause();
    }

    resume() {
        this.refreshCrowdBudget();
        for (const entry of this.entries.values()) {
            // An actor can be on stage but out of frame: Beat's applyShot() hides
            // it and pauses its loop. Waking it here made every off-camera actor
            // run a full animation, physics and draw loop into a hidden canvas.
            if (entry.present && entry.view.visible) entry.player.resume();
        }
    }

    dispose() {
        this.pause();
        this.controller.abort();
        for (const entry of this.allEntries()) { entry.player.dispose(); entry.view.dispose(); }
        this.stage?.dispose();
        this.stage = null;
        this.entries.clear();
        this.costumeEntries.clear();
    }
}

