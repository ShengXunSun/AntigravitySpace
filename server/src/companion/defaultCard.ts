import {
  DEFAULT_AGENT_MODEL,
  DEFAULT_THOUGHT_LEVEL,
  type CharacterProfile,
  type CompanionLiveState,
  type CompanionMemoryConfig,
  type UserPersona,
} from '@antigravity-space/shared';
import { createDefaultIdolCard } from './idolCards.js';

export function createDefaultKotoneCard(): CharacterProfile {
  const card = createDefaultIdolCard('fktn');
  if (!card) {
    throw new Error('Default Kotone card (fktn) is missing from IDOL_ROSTER.');
  }
  return card;
}

export function createDefaultUserPersona(): UserPersona {
  return {
    name: 'プロデューサー',
    description: 'Works closely with the idols at Hatsuboshi Academy and checks in throughout the day.',
    updatedAt: new Date(0).toISOString(),
  };
}

export function createDefaultMemoryConfig(): CompanionMemoryConfig {
  return {
    recentFullFloors: 10,
    summaryLengthHint: 160,
    maxResumeTokens: 48_000,
    cooldownTurns: 12,
    anchorRefreshInterval: 8,
    rotateAtContextRatio: 0.65,
    rotateEveryTurns: 40,
    lorebookTokenBudget: 2048,
    replyLanguage: 'ja_with_subtitle',
    subtitleLanguage: 'en',
    model: DEFAULT_AGENT_MODEL,
    thoughtLevel: DEFAULT_THOUGHT_LEVEL,
  };
}

export function createDefaultLiveState(): CompanionLiveState {
  return {
    location: 'Cozy Dorm Room',
    mood: 'neutral',
    outfit: 'Pastel windbreaker and yellow Spring tee',
    summary: '',
  };
}
