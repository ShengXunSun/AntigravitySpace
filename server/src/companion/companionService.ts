import { join } from 'node:path';
import {
  CompanionReplyStreamParser,
  DEFAULT_AGENT_MODEL,
  getIdolByCardId,
  getIdolById,
  getIdolVoiceBase,
  hasJapaneseText,
  sanitizeCueForIdol,
  stripIrodoriTags,
  type AvatarMood,
  type CharacterProfile,
  type ChatImageAttachment,
  type CompanionConversationSummary,
  type CompanionCue,
  type CompanionHistoryPage,
  type CompanionMemoryConfig,
  type CompanionServerEvent,
  type CompanionStateSnapshot,
  type MemoryEntry,
  type StoredImageThumbnail,
  type UserPersona,
} from '@antigravity-space/shared';
import type { AcpClient, AcpImageAttachment } from '../acp/client.js';
import { STYLE_CAPTION_BY_MOOD } from '../acp/prompts.js';
import { safeFileKey } from './atomicFs.js';
import { parseCharacterCardJson, parseCharacterCardPng } from './cardImporter.js';
import { CompanionStore } from './companionStore.js';
import { scanMemoryEntries } from './lorebook.js';
import { buildFallbackSummary, extractMemorySummary } from './memoryEngine.js';
import { assembleL1SystemPrompt, assembleTurnPrompt } from './promptAssembler.js';
import { CompanionStoryLog, resolveStoryKey } from './storyLog.js';

export interface CompanionServiceOptions {
  readonly dataDir: string;
  readonly client: AcpClient;
  readonly onEvent: (event: CompanionServerEvent) => void;
  readonly getDailySummary?: () => string;
  readonly onSessionRetired?: (sessionId: string) => void;
}

export interface CompanionAutomationPromptParams {
  readonly jobId: string;
  readonly jobName: string;
  readonly prompt: string;
  readonly model?: string;
  readonly onSessionCreated?: (sessionId: string) => void;
  readonly onSessionClosed?: (sessionId: string) => void;
}

export interface CompanionAutomationPromptResult {
  readonly output: string;
  readonly model: string;
  readonly spokenText: string;
  readonly subtitle: string;
  readonly styleCaption: string;
  readonly mood: AvatarMood;
  readonly cue: CompanionCue;
}

export class CompanionService {
  private readonly store: CompanionStore;
  private readonly log: CompanionStoryLog;
  private readonly automationLog: CompanionStoryLog;
  private readonly client: AcpClient;
  private readonly onEvent: (event: CompanionServerEvent) => void;
  private readonly getDailySummary?: () => string;
  private readonly onSessionRetired?: (sessionId: string) => void;

  public constructor(options: CompanionServiceOptions) {
    this.store = new CompanionStore(options.dataDir);
    this.log = new CompanionStoryLog(this.store.dir);
    this.automationLog = new CompanionStoryLog(join(options.dataDir, 'companion-automations'));
    this.client = options.client;
    this.onEvent = options.onEvent;
    this.getDailySummary = options.getDailySummary;
    this.onSessionRetired = options.onSessionRetired;
    this.syncClientVoice();
    this.syncClientModelDefaults();
  }

  private syncClientModelDefaults(): void {
    const cfg = this.store.getConfig();
    if (typeof this.client.setPreferredModel === 'function' && cfg.model) {
      this.client.setPreferredModel(cfg.model);
    }
    if (typeof this.client.setPreferredThoughtLevel === 'function' && cfg.thoughtLevel) {
      this.client.setPreferredThoughtLevel(cfg.thoughtLevel);
    }
  }

  private syncClientVoice(): void {
    const card = this.store.getActiveCard();
    if (typeof this.client.setActiveIdolId === 'function') {
      const idolId = card.idolId || getIdolByCardId(card.id)?.idolId || null;
      this.client.setActiveIdolId(idolId);
    }
    if (typeof this.client.setActiveVoiceBase === 'function') {
      const base = getIdolVoiceBase(card);
      this.client.setActiveVoiceBase(base ?? null);
    }
  }

  private resolveTargetStory(target?: {
    readonly cardId?: string;
    readonly slotId?: string;
  }): { readonly cardId: string; readonly slotId: string; readonly storyKey: string; readonly isActive: boolean } {
    const rt = this.store.getRuntime();
    const cardId = target?.cardId?.trim() || rt.activeCardId;
    const slotId =
      target?.slotId?.trim() || (cardId === rt.activeCardId ? rt.activeSlotId : 'default');
    return {
      cardId,
      slotId,
      storyKey: resolveStoryKey(cardId, slotId),
      isActive: cardId === rt.activeCardId && slotId === rt.activeSlotId,
    };
  }

  public listAllConversations(): CompanionConversationSummary[] {
    const rt = this.store.getRuntime();
    const cards = this.store.getCards();
    const indexed = cards.map((card, order) => {
      const roster = getIdolById(card.idolId) ?? getIdolByCardId(card.id);
      const isActiveCard = card.id === rt.activeCardId;
      const slots = this.log.listSlots(card.id, isActiveCard ? rt.activeSlotId : 'default');
      let totalTurns = 0;
      let updatedAt = '';
      for (const slot of slots) {
        totalTurns += slot.turnCount;
        if (slot.updatedAt && slot.updatedAt > updatedAt) {
          updatedAt = slot.updatedAt;
        }
      }
      const shortName =
        roster?.shortName ?? (card.name.trim().split(/\s+/).pop() || card.name);
      return {
        order,
        isActiveCard,
        summary: {
          cardId: card.id,
          cardName: card.name,
          shortName,
          idolId: roster?.idolId ?? card.idolId ?? null,
          hasVoiceSample: Boolean(getIdolVoiceBase(card)),
          slots,
          totalTurns,
          updatedAt,
        } satisfies CompanionConversationSummary,
      };
    });

    indexed.sort((a, b) => {
      const aHas = a.summary.totalTurns > 0 ? 1 : 0;
      const bHas = b.summary.totalTurns > 0 ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      if (aHas && bHas && a.summary.updatedAt !== b.summary.updatedAt) {
        return b.summary.updatedAt.localeCompare(a.summary.updatedAt);
      }
      if (a.isActiveCard !== b.isActiveCard) return a.isActiveCard ? -1 : 1;
      return a.order - b.order;
    });

    return indexed.map((item) => item.summary);
  }

  public queryHistory(params: {
    readonly cardId?: string;
    readonly slotId?: string;
    readonly limit?: number;
    readonly beforeIndex?: number;
    readonly query?: string;
  }): CompanionHistoryPage {
    const resolved = this.resolveTargetStory(params);
    const page = this.log.queryTurns(resolved.storyKey, {
      limit: params.limit,
      beforeIndex: params.beforeIndex,
      query: params.query,
    });
    return {
      cardId: resolved.cardId,
      slotId: resolved.slotId,
      ...page,
    };
  }

  public getSnapshot(): CompanionStateSnapshot {
    const card = this.store.getActiveCard();
    const rt = this.store.getRuntime();
    const storyKey = resolveStoryKey(card.id, rt.activeSlotId);
    const turns = this.log.readTurns(storyKey);
    const usage = this.client.getContextUsage();
    const contextRatio = usage.size > 0 ? Math.min(1, usage.used / usage.size) : 0;

    return {
      card,
      cards: [...this.store.getCards()],
      persona: this.store.getPersona(),
      memories: [...this.store.getMemories()],
      config: this.store.getConfig(),
      liveState: rt.liveState,
      activeSlotId: rt.activeSlotId,
      slots: this.log.listSlots(card.id, rt.activeSlotId),
      turns: turns.slice(-200),
      totalTurns: turns.length,
      turnsSinceRotation: rt.turnsSinceRotation,
      contextUsed: usage.used,
      contextSize: usage.size,
      contextRatio,
    };
  }

  public emitState(): void {
    this.onEvent({
      channel: 'companion',
      kind: 'companion_state',
      state: this.getSnapshot(),
    });
  }

  public async sendMessage(
    userMessage: string,
    images?: readonly ChatImageAttachment[],
  ): Promise<void> {
    const trimmed = userMessage.trim();
    const validImages = (images ?? []).filter((img) => Boolean(img.data && img.mimeType));
    if (!trimmed && validImages.length === 0) return;

    const acpImages: AcpImageAttachment[] = validImages.map((img) => ({
      type: 'image',
      mimeType: img.mimeType,
      data: img.data,
    }));
    const storedThumbnails: StoredImageThumbnail[] = validImages
      .filter((img): img is ChatImageAttachment & { readonly thumbnailDataUrl: string } =>
        Boolean(img.thumbnailDataUrl),
      )
      .map((img) => ({
        name: img.name || 'image.png',
        mimeType: img.mimeType,
        thumbnailDataUrl: img.thumbnailDataUrl,
        ...(img.width ? { width: img.width } : {}),
        ...(img.height ? { height: img.height } : {}),
      }));
    const imageHintText =
      validImages.length === 1
        ? '[User attached 1 image. Inspect it carefully and respond naturally.]'
        : `[User attached ${validImages.length} images. Inspect them carefully and respond naturally.]`;
    const effectiveUserMessage =
      trimmed.length > 0
        ? validImages.length > 0
          ? `${trimmed}\n${imageHintText}`
          : trimmed
        : imageHintText;

    const card = this.store.getActiveCard();
    this.syncClientVoice();
    const persona = this.store.getPersona();
    const config = this.store.getConfig();
    const rt = this.store.getRuntime();
    const storyKey = resolveStoryKey(card.id, rt.activeSlotId);
    const turns = this.log.readTurns(storyKey);
    const nextTurnNum = turns.length + 1;

    const usage = this.client.getContextUsage();
    const contextRatio = usage.size > 0 ? usage.used / usage.size : 0;
    const l1Hash = this.store.computeL1Hash();
    const hasSession = this.client.isRunning() && this.client.getActiveSessionId() !== null;

    const shouldRotate =
      !hasSession ||
      rt.needsRotation ||
      rt.lastL1Hash !== l1Hash ||
      contextRatio >= config.rotateAtContextRatio ||
      rt.turnsSinceRotation >= config.rotateEveryTurns;

    const recentTexts = [
      ...turns.slice(-6).flatMap((t) => [t.userMessage, t.displayText || t.spokenText]),
      trimmed || imageHintText,
    ];
    const scan = scanMemoryEntries(this.store.getMemories(), {
      recentMessages: recentTexts,
      currentTurn: nextTurnNum,
      cooldownTurns: config.cooldownTurns,
      injectedTurns: shouldRotate ? {} : rt.injectedMemoryTurns,
      tokenBudget: config.lorebookTokenBudget,
      ignoreCooldown: shouldRotate,
    });

    const now = new Date();
    let rotatedSession = false;

    if (shouldRotate) {
      const l1 = assembleL1SystemPrompt({
        card,
        persona,
        pinnedMemories: scan.pinned,
        config,
        now,
      });
      this.client.setSystemPromptAppend(l1);
      const oldSessionId = await this.client.closeActiveSession();
      if (oldSessionId) {
        this.onSessionRetired?.(oldSessionId);
      }
      rotatedSession = true;
    }

    const resumeBlock =
      rotatedSession && turns.length > 0
        ? this.log.formatForResume(turns, card.name, persona.name || 'プロデューサー', {
            recentFullFloors: config.recentFullFloors,
            maxResumeTokens: config.maxResumeTokens,
            summaryLengthHint: config.summaryLengthHint,
          })
        : '';

    const includeL3Anchor =
      rotatedSession ||
      nextTurnNum - rt.lastAnchorTurn >= Math.max(1, config.anchorRefreshInterval) ||
      (card.authorsNoteEnabled && card.authorsNote.trim().length > 0);

    const promptPayload = assembleTurnPrompt({
      card,
      persona,
      userMessage: effectiveUserMessage,
      triggeredMemories: scan.triggered,
      resumeBlock,
      isFreshEmptySession: rotatedSession && turns.length === 0,
      includeL3Anchor,
      liveState: rt.liveState,
      dailySummary: this.getDailySummary?.(),
      config,
      now,
    });

    const result = await this.client.promptWithResult(
      promptPayload,
      acpImages.length > 0 ? acpImages : undefined,
    );

    const fallbackUserDesc =
      trimmed ||
      (validImages.length === 1
        ? `[Shared image: ${validImages[0]?.name || 'image'}]`
        : `[Shared ${validImages.length} images]`);
    const extracted = extractMemorySummary(result.rawText);
    const summary =
      extracted.summary ||
      result.memorySummary ||
      buildFallbackSummary(fallbackUserDesc, result.displayText || result.spokenText, config.summaryLengthHint);

    let totalTurns = turns.length;
    if (result.stopReason !== 'error' || result.displayText || result.spokenText) {
      const activeModel =
        (typeof this.client.getModelConfig === 'function'
          ? this.client.getModelConfig().model
          : undefined) ||
        config.model ||
        DEFAULT_AGENT_MODEL;
      const saved = this.log.appendTurn(storyKey, {
        turnId: result.turnId || `turn-${Date.now()}`,
        userName: persona.name || 'プロデューサー',
        userMessage: trimmed,
        ...(storedThumbnails.length > 0 ? { images: storedThumbnails } : {}),
        spokenText: result.spokenText,
        displayText: result.displayText,
        mood: result.mood,
        memorySummary: summary,
        model: activeModel,
      });
      totalTurns = saved.index;

      const nextInjected: Record<string, number> = rotatedSession
        ? {}
        : { ...rt.injectedMemoryTurns };
      for (const entry of scan.triggered) {
        nextInjected[entry.id] = totalTurns;
      }

      this.store.updateRuntime({
        turnsSinceRotation: rotatedSession ? 1 : rt.turnsSinceRotation + 1,
        lastAnchorTurn: includeL3Anchor ? totalTurns : rt.lastAnchorTurn,
        lastL1Hash: l1Hash,
        injectedMemoryTurns: nextInjected,
        needsRotation: false,
        liveState: {
          ...rt.liveState,
          mood: result.mood,
          summary,
        },
      });
    }

    this.onEvent({
      channel: 'companion',
      kind: 'companion_turn_complete',
      turnId: result.turnId,
      stopReason: result.stopReason,
      spokenText: result.spokenText,
      displayText: result.displayText,
      summary,
      rotatedSession,
      totalTurns,
    });
    this.emitState();
  }

  public deleteAutomationSlot(jobId: string): void {
    const trimmed = jobId.trim();
    if (!trimmed) return;
    this.automationLog.deleteSlot(safeFileKey(trimmed, 'default'));
  }

  public async runAutomationPrompt(
    params: CompanionAutomationPromptParams,
  ): Promise<CompanionAutomationPromptResult> {
    const trimmed = params.prompt.trim();
    if (!trimmed) {
      throw new Error('Automation prompt is empty');
    }

    const card = this.store.getActiveCard();
    this.syncClientVoice();
    const persona = this.store.getPersona();
    const config = this.store.getConfig();
    const rt = this.store.getRuntime();
    const storyKey = safeFileKey(params.jobId, 'default');
    const turns = this.automationLog.readTurns(storyKey);
    const nextTurnNum = turns.length + 1;

    const recentTexts = [
      ...turns.slice(-6).flatMap((t) => [t.userMessage, t.displayText || t.spokenText]),
      trimmed,
    ];
    const scan = scanMemoryEntries(this.store.getMemories(), {
      recentMessages: recentTexts,
      currentTurn: nextTurnNum,
      cooldownTurns: config.cooldownTurns,
      injectedTurns: {},
      tokenBudget: config.lorebookTokenBudget,
      ignoreCooldown: true,
    });

    const now = new Date();
    const l1 = assembleL1SystemPrompt({
      card,
      persona,
      pinnedMemories: scan.pinned,
      config,
      now,
    });
    const resumeBlock =
      turns.length > 0
        ? this.automationLog.formatForResume(turns, card.name, persona.name || 'プロデューサー', {
            recentFullFloors: config.recentFullFloors,
            maxResumeTokens: config.maxResumeTokens,
            summaryLengthHint: config.summaryLengthHint,
          })
        : '';
    const lastTurn = turns[turns.length - 1];
    const slotLiveState = {
      location: rt.liveState.location || 'Cozy Dorm Room',
      mood: lastTurn?.mood ?? 'neutral',
      outfit: rt.liveState.outfit || '',
      summary: lastTurn?.memorySummary ?? '',
    };
    const promptPayload = assembleTurnPrompt({
      card,
      persona,
      userMessage: trimmed,
      triggeredMemories: scan.triggered,
      resumeBlock,
      isFreshEmptySession: turns.length === 0,
      includeL3Anchor: true,
      liveState: slotLiveState,
      dailySummary: this.getDailySummary?.(),
      config,
      now,
    });

    const clientModelCfg =
      typeof this.client.getModelConfig === 'function' ? this.client.getModelConfig() : undefined;
    const model = params.model?.trim() || clientModelCfg?.model || config.model || undefined;
    const thoughtLevel = clientModelCfg?.thoughtLevel || config.thoughtLevel || undefined;

    const res = await this.client.runSerializedBackgroundPrompt(promptPayload, {
      reuseSession: false,
      model,
      thoughtLevel,
      disableMcp: false,
      systemPromptAppend: l1,
      preserveTags: true,
      onSessionCreated: params.onSessionCreated,
      onSessionClosed: params.onSessionClosed,
    });

    const rawText = res.output;
    const parser = new CompanionReplyStreamParser();
    parser.push(rawText);
    const parsed = parser.flush();
    const extracted = extractMemorySummary(rawText);
    const idolId = card.idolId || getIdolByCardId(card.id)?.idolId || null;
    const spokenText =
      parsed.spokenText.trim() ||
      (hasJapaneseText(parsed.displayText) ? parsed.displayText.trim() : '');
    const subtitle = parsed.displayText.trim() || stripIrodoriTags(spokenText) || rawText.trim();
    const mood = parsed.mood;
    const cue = sanitizeCueForIdol(idolId, parsed.cue ?? 'henji', mood);
    const styleCaption =
      parsed.styleCaption?.trim() || STYLE_CAPTION_BY_MOOD[mood] || STYLE_CAPTION_BY_MOOD.neutral;
    const summary =
      extracted.summary ||
      parsed.memorySummary ||
      buildFallbackSummary(trimmed, subtitle || spokenText, config.summaryLengthHint);
    const activeModel = res.model || model || DEFAULT_AGENT_MODEL;

    if (subtitle || spokenText) {
      this.automationLog.appendTurn(storyKey, {
        turnId: `auto-turn-${Date.now()}`,
        userName: persona.name || 'プロデューサー',
        userMessage: trimmed,
        spokenText,
        displayText: subtitle,
        mood,
        memorySummary: summary,
        model: activeModel,
      });
    }

    return {
      output: subtitle || stripIrodoriTags(spokenText) || 'Completed with no output.',
      model: activeModel,
      spokenText,
      subtitle,
      styleCaption,
      mood,
      cue,
    };
  }

  public saveCard(card: CharacterProfile): void {
    this.store.saveCard(card);
    this.syncClientVoice();
    this.emitState();
  }

  public selectCard(cardId: string): void {
    this.store.setActiveCard(cardId);
    this.syncClientVoice();
    this.emitState();
  }

  public savePersona(persona: UserPersona): void {
    this.store.savePersona(persona);
    this.emitState();
  }

  public upsertMemory(entry: MemoryEntry): void {
    this.store.upsertMemory(entry);
    this.emitState();
  }

  public deleteMemory(id: string): void {
    this.store.deleteMemory(id);
    this.emitState();
  }

  public async saveConfig(patch: Partial<CompanionMemoryConfig>): Promise<void> {
    const next = this.store.saveConfig(patch);
    this.syncClientModelDefaults();
    this.emitState();
    if (patch.model !== undefined && next.model && typeof this.client.setModel === 'function') {
      await this.client.setModel(next.model);
    }
    if (
      patch.thoughtLevel !== undefined &&
      next.thoughtLevel &&
      typeof this.client.setThoughtLevel === 'function'
    ) {
      await this.client.setThoughtLevel(next.thoughtLevel);
    }
  }

  public editSummary(
    turnId: string,
    summary: string,
    target?: { readonly cardId?: string; readonly slotId?: string },
  ): void {
    const resolved = this.resolveTargetStory(target);
    this.log.editTurnSummary(resolved.storyKey, turnId, summary);
    if (resolved.isActive) {
      this.store.markNeedsRotation();
    }
    this.emitState();
  }

  public rollback(
    turnId: string,
    inclusive: boolean,
    target?: { readonly cardId?: string; readonly slotId?: string },
  ): void {
    const resolved = this.resolveTargetStory(target);
    this.log.rollbackToTurn(resolved.storyKey, turnId, inclusive);
    if (resolved.isActive) {
      this.store.markNeedsRotation();
    }
    this.emitState();
  }

  public importCard(params: {
    readonly format: 'json' | 'png_base64';
    readonly payload: string;
    readonly fallbackName?: string;
  }): { readonly strippedScriptCount: number; readonly importedEntries: number } {
    const parsed =
      params.format === 'png_base64'
        ? parseCharacterCardPng(Buffer.from(params.payload, 'base64'), params.fallbackName)
        : parseCharacterCardJson(JSON.parse(params.payload), params.fallbackName);
    this.store.saveCard(parsed.card);
    this.syncClientVoice();
    if (parsed.entries.length > 0) {
      this.store.addMemories(parsed.entries);
    }
    this.emitState();
    return {
      strippedScriptCount: parsed.strippedScriptCount,
      importedEntries: parsed.entries.length,
    };
  }

  public createSlot(target?: {
    readonly cardId?: string;
    readonly activate?: boolean;
  }): { readonly cardId: string; readonly slotId: string; readonly storyKey: string } {
    const rt = this.store.getRuntime();
    const cardId = target?.cardId?.trim() || rt.activeCardId;
    const { slotId, storyKey } = this.log.createSlot(cardId);
    const shouldActivate =
      target?.activate !== undefined ? target.activate : cardId === rt.activeCardId;
    if (shouldActivate) {
      if (cardId !== rt.activeCardId) {
        this.store.setActiveCard(cardId, slotId);
        this.syncClientVoice();
      } else {
        this.store.updateRuntime({ activeSlotId: slotId, needsRotation: true });
      }
    }
    this.emitState();
    return { cardId, slotId, storyKey };
  }

  public switchSlot(slotId: string, cardId?: string): void {
    const rt = this.store.getRuntime();
    const nextSlot = slotId.trim() || 'default';
    const nextCardId = cardId?.trim() || rt.activeCardId;
    if (nextCardId !== rt.activeCardId) {
      this.store.setActiveCard(nextCardId, nextSlot);
      this.syncClientVoice();
    } else {
      this.store.updateRuntime({ activeSlotId: nextSlot, needsRotation: true });
    }
    this.emitState();
  }

  public deleteSlot(slotId: string, cardId?: string): void {
    if (!slotId || slotId === 'default') return;
    const rt = this.store.getRuntime();
    const targetCardId = cardId?.trim() || rt.activeCardId;
    this.log.deleteSlot(resolveStoryKey(targetCardId, slotId));
    if (targetCardId === rt.activeCardId && rt.activeSlotId === slotId) {
      this.store.updateRuntime({ activeSlotId: 'default', needsRotation: true });
    }
    this.emitState();
  }

  public async rotateNow(): Promise<void> {
    this.store.markNeedsRotation();
    const oldSessionId = await this.client.closeActiveSession();
    if (oldSessionId) {
      this.onSessionRetired?.(oldSessionId);
    }
    this.store.updateRuntime({ turnsSinceRotation: 0, needsRotation: true });
    this.emitState();
  }
}
