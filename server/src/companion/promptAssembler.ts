// Inspired by Tavern-In-AGY (Apache-2.0, commit 6def2f03) L1/L2/L3 prompt layering.
import {
  getAllowedCuesForIdol,
  getIdolByCardId,
  getIdolById,
  type CharacterProfile,
  type CompanionLiveState,
  type CompanionMemoryConfig,
  type MemoryEntry,
  type UserPersona,
} from '@antigravity-space/shared';
import { formatCompanionOutputContract } from '../acp/prompts.js';

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export interface MacroValues {
  readonly char: string;
  readonly user: string;
  readonly persona: string;
  readonly scenario: string;
  readonly now?: Date;
}

export function expandBasicMacros(input: string, values: MacroValues): string {
  if (!input || !input.includes('{{')) return input;
  const now = values.now ?? new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const localDate = `${y}-${m}-${d}`;
  const localTime = `${hh}:${mm}`;
  const weekday = WEEKDAYS[now.getDay()] ?? '';

  return input.replace(/\{\{\s*([a-zA-Z]+)\s*\}\}/g, (match, rawKey: string) => {
    switch (rawKey.toLowerCase()) {
      case 'char':
        return values.char;
      case 'user':
        return values.user;
      case 'persona':
        return values.persona;
      case 'scenario':
        return values.scenario;
      case 'time':
      case 'isotime':
        return localTime;
      case 'date':
      case 'isodate':
        return localDate;
      case 'weekday':
        return weekday;
      default:
        return match;
    }
  });
}

export function assembleL1SystemPrompt(params: {
  readonly card: CharacterProfile;
  readonly persona: UserPersona;
  readonly pinnedMemories: readonly MemoryEntry[];
  readonly config: CompanionMemoryConfig;
  readonly now?: Date;
}): string {
  const { card, persona, pinnedMemories, config, now } = params;
  const macros: MacroValues = {
    char: card.name,
    user: persona.name || 'プロデューサー',
    persona: persona.description,
    scenario: card.scenario,
    now,
  };
  const render = (s: string) => expandBasicMacros(s, macros).trim();
  const sections: string[] = [];

  if (card.systemPrompt.trim()) {
    sections.push(render(card.systemPrompt));
  }
  if (card.description.trim()) {
    sections.push(`[Character: ${card.name}]\n${render(card.description)}`);
  }
  if (card.personality.trim()) {
    sections.push(`[Personality]\n${render(card.personality)}`);
  }
  if (card.scenario.trim()) {
    sections.push(`[Scenario]\n${render(card.scenario)}`);
  }
  if (persona.description.trim()) {
    sections.push(`[About ${macros.user}]\n${render(persona.description)}`);
  }
  if (pinnedMemories.length > 0) {
    const lines = pinnedMemories.map((e) => `- ${e.title}: ${render(e.content)}`);
    sections.push(`[Pinned Facts]\n${lines.join('\n')}`);
  }
  if (card.messageExample.trim()) {
    sections.push(`[Dialogue Examples]\n${render(card.messageExample)}`);
  }
  if (card.postHistoryInstructions.trim()) {
    sections.push(`[Reply Guidelines]\n${render(card.postHistoryInstructions)}`);
  }
  const roster = getIdolById(card.idolId) ?? getIdolByCardId(card.id);
  const userAddress = roster?.userAddress ?? 'プロデューサー';
  const secondPerson = roster?.secondPerson ?? null;
  const allowedCues = getAllowedCuesForIdol(roster?.idolId ?? card.idolId);
  sections.push(
    formatCompanionOutputContract(
      config.replyLanguage,
      config.subtitleLanguage,
      config.summaryLengthHint,
      userAddress,
      secondPerson,
      allowedCues,
    ),
  );

  return sections.join('\n\n');
}

export function assembleTurnPrompt(params: {
  readonly card: CharacterProfile;
  readonly persona: UserPersona;
  readonly userMessage: string;
  readonly triggeredMemories: readonly MemoryEntry[];
  readonly resumeBlock: string;
  readonly isFreshEmptySession: boolean;
  readonly includeL3Anchor: boolean;
  readonly liveState: CompanionLiveState;
  readonly dailySummary?: string;
  readonly config: CompanionMemoryConfig;
  readonly now?: Date;
}): string {
  const {
    card,
    persona,
    userMessage,
    triggeredMemories,
    resumeBlock,
    isFreshEmptySession,
    includeL3Anchor,
    liveState,
    dailySummary,
    config,
    now,
  } = params;

  const macros: MacroValues = {
    char: card.name,
    user: persona.name || 'プロデューサー',
    persona: persona.description,
    scenario: card.scenario,
    now,
  };
  const render = (s: string) => expandBasicMacros(s, macros).trim();
  const blocks: string[] = [];

  if (resumeBlock.trim()) {
    blocks.push(resumeBlock.trim());
  } else if (isFreshEmptySession && card.firstMessage.trim()) {
    blocks.push(`[Opening Greeting already shown]\n${render(card.firstMessage)}`);
  }

  if (triggeredMemories.length > 0) {
    const lines = triggeredMemories.map((e) => `[Memory: ${e.title}]\n${render(e.content)}`);
    blocks.push(lines.join('\n\n'));
  }

  if (includeL3Anchor) {
    const l3: string[] = [];
    const stateParts: string[] = [];
    if (liveState.location) stateParts.push(`Location: ${liveState.location}`);
    if (liveState.mood) stateParts.push(`Mood: ${liveState.mood}`);
    if (liveState.outfit) stateParts.push(`Outfit: ${liveState.outfit}`);
    if (liveState.summary) stateParts.push(`Recent note: ${liveState.summary}`);
    if (stateParts.length > 0) {
      l3.push(`[Live State (${render('{{time}}')} ${render('{{date}}')})]\n${stateParts.join(' | ')}`);
    }
    if (dailySummary && dailySummary.trim()) {
      l3.push(`[Daily Space Today]\n${dailySummary.trim().slice(0, 600)}`);
    }
    if (card.authorsNoteEnabled && card.authorsNote.trim()) {
      l3.push(`[Author's Note]\n${render(card.authorsNote)}`);
    }
    if (card.postHistoryInstructions.trim()) {
      l3.push(`[Reminder for ${card.name}]\n${render(card.postHistoryInstructions)}`);
    }
    const roster = getIdolById(card.idolId) ?? getIdolByCardId(card.id);
    const userAddress = roster?.userAddress ?? 'プロデューサー';
    const secondPerson = roster?.secondPerson ?? null;
    const allowedCues = getAllowedCuesForIdol(roster?.idolId ?? card.idolId);
    l3.push(
      formatCompanionOutputContract(
        config.replyLanguage,
        config.subtitleLanguage,
        config.summaryLengthHint,
        userAddress,
        secondPerson,
        allowedCues,
      ),
    );
    blocks.push(l3.join('\n\n'));
  } else if (dailySummary && dailySummary.trim()) {
    blocks.push(`[Daily Space Today]\n${dailySummary.trim().slice(0, 400)}`);
  }

  blocks.push(`${macros.user}: ${userMessage.trim()}`);
  return blocks.join('\n\n---\n\n');
}
