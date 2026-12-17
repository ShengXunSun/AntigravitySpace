import {
  formatMinutesToHHmm,
  parseTimeToMinutes,
  sortBlocks,
  type DailyPlan,
  type TimeBlock,
} from '@daily-space/core';

export type ReminderPhase = 'lead' | 'start';

export type ReminderKey = `${string}:${string}:${ReminderPhase}`;

export interface DueReminder {
  readonly key: ReminderKey;
  readonly date: string;
  readonly phase: ReminderPhase;
  readonly block: TimeBlock;
  readonly triggerHHmm: string;
  readonly minutesUntilStart: number;
}

export interface EvaluateDueRemindersParams {
  readonly plan: DailyPlan;
  readonly nowHHmm: string;
  readonly sentKeys: ReadonlySet<string>;
  readonly graceMinutes?: number;
}

export interface FormattedReminderMessage {
  readonly title: string;
  readonly body: string;
}

export const DEFAULT_GRACE_MINUTES = 2;

export function makeReminderKey(date: string, blockId: string, phase: ReminderPhase): ReminderKey {
  return `${date}:${blockId}:${phase}`;
}

export function evaluateDueReminders(params: EvaluateDueRemindersParams): DueReminder[] {
  const graceMinutes = Math.max(0, Math.trunc(params.graceMinutes ?? DEFAULT_GRACE_MINUTES));
  const nowMin = parseTimeToMinutes(params.nowHHmm);
  const due: DueReminder[] = [];

  for (const block of sortBlocks(params.plan.blocks)) {
    // Only remind on planned blocks. Active blocks were already started, and done/skipped are closed.
    if (block.status !== 'planned') {
      continue;
    }

    const startMin = parseTimeToMinutes(block.startTime);
    const startKey = makeReminderKey(params.plan.date, block.id, 'start');
    const startSent = params.sentKeys.has(startKey);

    if (!startSent && nowMin >= startMin && nowMin <= startMin + graceMinutes) {
      due.push({
        key: startKey,
        date: params.plan.date,
        phase: 'start',
        block,
        triggerHHmm: block.startTime,
        minutesUntilStart: 0,
      });
      continue;
    }

    if (block.remindLeadMinutes <= 0 || nowMin >= startMin || startSent) {
      continue;
    }

    const leadMin = startMin - block.remindLeadMinutes;
    const leadKey = makeReminderKey(params.plan.date, block.id, 'lead');
    if (
      leadMin >= 0 &&
      nowMin >= leadMin &&
      nowMin <= leadMin + graceMinutes &&
      !params.sentKeys.has(leadKey)
    ) {
      due.push({
        key: leadKey,
        date: params.plan.date,
        phase: 'lead',
        block,
        triggerHHmm: formatMinutesToHHmm(leadMin),
        minutesUntilStart: startMin - nowMin,
      });
    }
  }

  due.sort((left, right) => {
    if (left.triggerHHmm !== right.triggerHHmm) {
      return left.triggerHHmm < right.triggerHHmm ? -1 : 1;
    }
    if (left.phase !== right.phase) {
      return left.phase === 'start' ? -1 : 1;
    }
    if (left.block.startTime !== right.block.startTime) {
      return left.block.startTime < right.block.startTime ? -1 : 1;
    }
    return left.block.id.localeCompare(right.block.id);
  });

  return due;
}

export function formatReminderMessage(reminder: DueReminder): FormattedReminderMessage {
  const { block, phase } = reminder;
  const instruction = block.instruction.trim();

  switch (phase) {
    case 'lead':
      return {
        title: `In ${reminder.minutesUntilStart} min: ${block.startTime} to ${block.endTime}`,
        body: instruction.length > 0 ? `${block.title}\n${instruction}` : block.title,
      };
    case 'start':
      return {
        title: `Now (${block.startTime} to ${block.endTime}): ${block.title}`,
        body: instruction.length > 0 ? instruction : 'Time to start this scheduled block.',
      };
    default: {
      const _exhaustive: never = phase;
      return _exhaustive;
    }
  }
}

export function formatCheckInPrompt(reminder: DueReminder): string {
  const { block, date } = reminder;
  const instruction = block.instruction.trim();
  if (instruction.length > 0) {
    return `Daily Space check-in (${date} ${block.startTime} to ${block.endTime}): "${block.title}". Instruction: ${instruction}`;
  }
  return `Daily Space check-in (${date} ${block.startTime} to ${block.endTime}): "${block.title}". Help me start this scheduled block.`;
}
