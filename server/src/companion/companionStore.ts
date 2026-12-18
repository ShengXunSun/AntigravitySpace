import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  DEFAULT_AGENT_MODEL,
  DEFAULT_THOUGHT_LEVEL,
  IDOL_ROSTER,
  getIdolByCardId,
  getIdolById,
  type CharacterProfile,
  type CompanionLiveState,
  type CompanionMemoryConfig,
  type MemoryEntry,
  type UserPersona,
} from '@antigravity-space/shared';
import { ensureDirSync, readJsonSafeSync, writeJsonAtomicSync } from './atomicFs.js';
import {
  createDefaultKotoneCard,
  createDefaultLiveState,
  createDefaultMemoryConfig,
  createDefaultUserPersona,
} from './defaultCard.js';
import { createAllDefaultIdolCards } from './idolCards.js';

export interface CompanionRuntimeState {
  activeCardId: string;
  activeSlotId: string;
  turnsSinceRotation: number;
  lastAnchorTurn: number;
  lastL1Hash: string;
  injectedMemoryTurns: Record<string, number>;
  liveState: CompanionLiveState;
  needsRotation: boolean;
}

interface StoredCompanionData {
  cards: CharacterProfile[];
  persona: UserPersona;
  memories: MemoryEntry[];
  config: CompanionMemoryConfig;
  runtime: CompanionRuntimeState;
}

export function computeHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);
}

export class CompanionStore {
  public readonly dir: string;
  private readonly filePath: string;
  private data: StoredCompanionData;

  public constructor(dataDir: string) {
    this.dir = join(dataDir, 'companion');
    this.filePath = join(this.dir, 'state.json');
    ensureDirSync(this.dir);
    this.data = this.loadInitial();
  }

  private loadInitial(): StoredCompanionData {
    const defaultCards = createAllDefaultIdolCards();
    const defCard = defaultCards[0] ?? createDefaultKotoneCard();
    const defaultById = new Map(defaultCards.map((c) => [c.id, c]));
    const defPersona = createDefaultUserPersona();
    const defConfig = createDefaultMemoryConfig();
    const defLive = createDefaultLiveState();
    const saved = readJsonSafeSync<Partial<StoredCompanionData>>(this.filePath);

    let cards: CharacterProfile[];
    if (Array.isArray(saved?.cards) && saved.cards.length > 0) {
      const seen = new Set<string>();
      cards = saved.cards.map((card) => {
        seen.add(card.id);
        const builtIn = defaultById.get(card.id);
        if (!builtIn) return card;
        if (card.updatedAt === builtIn.updatedAt) return builtIn;
        return {
          ...card,
          idolId: card.idolId ?? builtIn.idolId,
          voiceId: card.voiceId !== undefined ? card.voiceId : builtIn.voiceId,
        };
      });
      for (const builtIn of defaultCards) {
        if (!seen.has(builtIn.id)) {
          cards.push(builtIn);
        }
      }
    } else {
      cards = [...defaultCards];
    }

    const isUntouchedLegacyPersona =
      saved?.persona?.updatedAt === defPersona.updatedAt &&
      (saved.persona.name === 'Producer' || saved.persona.name === 'プロデューサー');
    const persona: UserPersona =
      saved?.persona?.name && !isUntouchedLegacyPersona
        ? { ...defPersona, ...saved.persona }
        : defPersona;
    const memories = Array.isArray(saved?.memories) ? saved.memories : [];
    const rawConfig: Partial<CompanionMemoryConfig> = saved?.config ?? {};
    const config: CompanionMemoryConfig = {
      ...defConfig,
      ...rawConfig,
      model: rawConfig.model?.trim() || defConfig.model || DEFAULT_AGENT_MODEL,
      thoughtLevel:
        rawConfig.thoughtLevel?.trim() || defConfig.thoughtLevel || DEFAULT_THOUGHT_LEVEL,
    };
    const firstCardId = cards[0]?.id ?? defCard.id;
    const activeCardId =
      saved?.runtime?.activeCardId && cards.some((c) => c.id === saved.runtime?.activeCardId)
        ? saved.runtime.activeCardId
        : firstCardId;

    const runtime: CompanionRuntimeState = {
      activeCardId,
      activeSlotId: saved?.runtime?.activeSlotId || 'default',
      turnsSinceRotation: saved?.runtime?.turnsSinceRotation ?? 0,
      lastAnchorTurn: saved?.runtime?.lastAnchorTurn ?? 0,
      lastL1Hash: saved?.runtime?.lastL1Hash ?? '',
      injectedMemoryTurns: saved?.runtime?.injectedMemoryTurns ?? {},
      liveState: { ...defLive, ...(saved?.runtime?.liveState ?? {}) },
      needsRotation: true,
    };

    return { cards, persona, memories, config, runtime };
  }

  private save(): void {
    writeJsonAtomicSync(this.filePath, this.data);
  }

  public getCards(): readonly CharacterProfile[] {
    return this.data.cards;
  }

  public getActiveCard(): CharacterProfile {
    return (
      this.data.cards.find((c) => c.id === this.data.runtime.activeCardId) ??
      this.data.cards[0] ??
      createDefaultKotoneCard()
    );
  }

  public saveCard(card: CharacterProfile): CharacterProfile {
    const updated: CharacterProfile = { ...card, updatedAt: new Date().toISOString() };
    const idx = this.data.cards.findIndex((c) => c.id === updated.id);
    if (idx === -1) this.data.cards = [...this.data.cards, updated];
    else this.data.cards = this.data.cards.map((c) => (c.id === updated.id ? updated : c));
    this.data.runtime.activeCardId = updated.id;
    this.data.runtime.needsRotation = true;
    this.save();
    return updated;
  }

  public setActiveCard(cardId: string, slotId = 'default'): void {
    const nextCard = this.data.cards.find((c) => c.id === cardId);
    if (!nextCard) return;
    const nextSlot = slotId.trim() || 'default';
    if (this.data.runtime.activeCardId === cardId && this.data.runtime.activeSlotId === nextSlot) {
      return;
    }
    this.data.runtime.activeCardId = cardId;
    this.data.runtime.activeSlotId = nextSlot;
    const roster = getIdolById(nextCard.idolId) ?? getIdolByCardId(nextCard.id);
    if (roster) {
      const currentOutfit = this.data.runtime.liveState.outfit.trim();
      const isDefaultOutfit =
        !currentOutfit || IDOL_ROSTER.some((entry) => entry.defaultOutfit === currentOutfit);
      if (isDefaultOutfit) {
        this.data.runtime.liveState = {
          ...this.data.runtime.liveState,
          outfit: roster.defaultOutfit,
        };
      }
    }
    this.data.runtime.needsRotation = true;
    this.save();
  }

  public getPersona(): UserPersona {
    return this.data.persona;
  }

  public savePersona(persona: UserPersona): UserPersona {
    const updated: UserPersona = { ...persona, updatedAt: new Date().toISOString() };
    this.data.persona = updated;
    this.data.runtime.needsRotation = true;
    this.save();
    return updated;
  }

  public getMemories(): readonly MemoryEntry[] {
    return this.data.memories;
  }

  public upsertMemory(entry: MemoryEntry): readonly MemoryEntry[] {
    const updated: MemoryEntry = { ...entry, updatedAt: new Date().toISOString() };
    const idx = this.data.memories.findIndex((m) => m.id === updated.id);
    const prev = idx === -1 ? undefined : this.data.memories[idx];
    if (idx === -1) this.data.memories = [...this.data.memories, updated];
    else this.data.memories = this.data.memories.map((m) => (m.id === updated.id ? updated : m));
    if (updated.constant || prev?.constant) {
      this.data.runtime.needsRotation = true;
    }
    this.save();
    return this.data.memories;
  }

  public addMemories(entries: readonly MemoryEntry[]): readonly MemoryEntry[] {
    if (entries.length === 0) return this.data.memories;
    this.data.memories = [...this.data.memories, ...entries];
    if (entries.some((e) => e.constant)) {
      this.data.runtime.needsRotation = true;
    }
    this.save();
    return this.data.memories;
  }

  public deleteMemory(id: string): readonly MemoryEntry[] {
    const prev = this.data.memories.find((m) => m.id === id);
    this.data.memories = this.data.memories.filter((m) => m.id !== id);
    if (prev?.constant) this.data.runtime.needsRotation = true;
    this.save();
    return this.data.memories;
  }

  public getConfig(): CompanionMemoryConfig {
    return this.data.config;
  }

  public saveConfig(patch: Partial<CompanionMemoryConfig>): CompanionMemoryConfig {
    const prev = this.data.config;
    const merged: CompanionMemoryConfig = {
      ...prev,
      ...patch,
      model:
        patch.model !== undefined
          ? patch.model.trim() || prev.model || DEFAULT_AGENT_MODEL
          : prev.model || DEFAULT_AGENT_MODEL,
      thoughtLevel:
        patch.thoughtLevel !== undefined
          ? patch.thoughtLevel.trim() || prev.thoughtLevel || DEFAULT_THOUGHT_LEVEL
          : prev.thoughtLevel || DEFAULT_THOUGHT_LEVEL,
    };
    this.data.config = merged;
    if (
      (patch.replyLanguage !== undefined && patch.replyLanguage !== prev.replyLanguage) ||
      (patch.subtitleLanguage !== undefined && patch.subtitleLanguage !== prev.subtitleLanguage)
    ) {
      this.data.runtime.needsRotation = true;
    }
    this.save();
    return this.data.config;
  }

  public getRuntime(): CompanionRuntimeState {
    return this.data.runtime;
  }

  public updateRuntime(patch: Partial<CompanionRuntimeState>): CompanionRuntimeState {
    this.data.runtime = { ...this.data.runtime, ...patch };
    this.save();
    return this.data.runtime;
  }

  public markNeedsRotation(): void {
    this.data.runtime.needsRotation = true;
    this.save();
  }

  public computeL1Hash(): string {
    const card = this.getActiveCard();
    const persona = this.getPersona();
    const config = this.getConfig();
    const pinned = this.data.memories
      .filter((m) => m.enabled && m.constant)
      .map((m) => [m.id, m.title, m.content, m.order]);
    return computeHash({
      card: [
        card.id,
        card.name,
        card.description,
        card.personality,
        card.scenario,
        card.messageExample,
        card.systemPrompt,
        card.postHistoryInstructions,
      ],
      persona: [persona.name, persona.description],
      lang: [config.replyLanguage, config.subtitleLanguage],
      pinned,
    });
  }
}
