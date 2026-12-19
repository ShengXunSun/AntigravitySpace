import {
  formatLocalHHmm,
  formatTemperature,
  type BlockConflict,
  type CalendarEventItem,
  type SpaceSnapshot,
} from '@daily-space/core';

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function formatCalendarWindow(event: CalendarEventItem, timezone: string): string {
  if (event.allDay) {
    return 'All day';
  }
  const start = new Date(event.startIso);
  const end = new Date(event.endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return `${event.startIso}-${event.endIso}`;
  }
  return `${formatLocalHHmm(start, timezone)}-${formatLocalHHmm(end, timezone)}`;
}

function formatConflict(conflict: BlockConflict, blockTitles: ReadonlyMap<string, string>): string {
  const sourceTitle = blockTitles.get(conflict.blockId) ?? conflict.blockId;
  const window = `${conflict.overlapStart}-${conflict.overlapEnd} (${conflict.overlapMinutes}m)`;
  switch (conflict.kind) {
    case 'calendar': {
      const summary = conflict.calendarSummary.length > 0 ? conflict.calendarSummary : '(untitled)';
      return `- ${window} "${sourceTitle}" overlaps calendar "${summary}"`;
    }
    case 'block': {
      return `- ${window} "${sourceTitle}" overlaps block "${conflict.otherBlockTitle}"`;
    }
    default: {
      const _exhaustive: never = conflict;
      return `- ${JSON.stringify(_exhaustive)}`;
    }
  }
}

export function formatSnapshotText(snapshot: SpaceSnapshot): string {
  const { date, todayDate, activeProfile, autoSwitchProfileByDay, settings, plan, nowAndNext } =
    snapshot;
  const dateLabel = date === todayDate ? `${date} (today)` : `${date} (today: ${todayDate})`;
  const autoSwitchLabel = autoSwitchProfileByDay ? 'on' : 'off';

  const lines: string[] = [
    `Daily Space ${dateLabel} | ${nowAndNext.currentTime} ${settings.timezone}`,
    `Profile: ${activeProfile.name} (${activeProfile.id}), auto-switch ${autoSwitchLabel}`,
  ];

  if (snapshot.weather) {
    const { weather } = snapshot;
    const temp = formatTemperature(weather.temperatureC, settings.tempUnit);
    const high = formatTemperature(weather.highC, settings.tempUnit);
    const low = formatTemperature(weather.lowC, settings.tempUnit);
    const staleTag = weather.stale ? ' [stale]' : '';
    lines.push(
      `Weather: ${weather.locationName}, ${temp}, ${weather.conditionLabel} (H ${high} / L ${low})${staleTag}`,
    );
  } else {
    lines.push(`Weather: ${settings.locationName} (not cached)`);
  }

  if (nowAndNext.activeBlock) {
    const block = nowAndNext.activeBlock;
    const remaining =
      nowAndNext.activeRemainingMinutes !== null
        ? ` (${nowAndNext.activeRemainingMinutes}m left)`
        : '';
    const instruction = collapseWhitespace(block.instruction);
    const detail = instruction.length > 0 ? ` - ${instruction}` : '';
    lines.push(`Now: ${block.startTime}-${block.endTime} ${block.title}${remaining}${detail}`);
  }

  if (nowAndNext.nextBlock) {
    const block = nowAndNext.nextBlock;
    const startsIn =
      nowAndNext.nextStartsInMinutes !== null ? ` (in ${nowAndNext.nextStartsInMinutes}m)` : '';
    lines.push(`Next: ${block.startTime}-${block.endTime} ${block.title}${startsIn}`);
  }

  const allGoals = snapshot.goals ?? plan.goals;
  if (allGoals.length === 0) {
    lines.push('Goals: none');
  } else {
    const activeGoals = allGoals.filter((g) => g.status === 'active');
    const futureGoals = allGoals.filter((g) => g.status === 'future');
    const doneGoals = allGoals.filter((g) => g.status === 'done');
    const formatGoalLine = (goal: (typeof allGoals)[number]): string => {
      const marker = goal.status === 'done' ? 'x' : goal.status === 'future' ? '>' : ' ';
      const targetSuffix = goal.targetDate ? ` target:${goal.targetDate}` : '';
      const notes = collapseWhitespace(goal.notes);
      const noteSuffix = notes.length > 0 ? ` - ${notes}` : '';
      return `- [${marker}] ${goal.title} (${goal.priority}${targetSuffix}) [${goal.id}]${noteSuffix}`;
    };
    lines.push(
      `Goals (${activeGoals.length} active, ${futureGoals.length} future, ${doneGoals.length} done):`,
    );
    if (activeGoals.length > 0) {
      lines.push('Active Goals:');
      for (const goal of activeGoals) {
        lines.push(formatGoalLine(goal));
      }
    }
    if (futureGoals.length > 0) {
      lines.push('Future Goals:');
      for (const goal of futureGoals) {
        lines.push(formatGoalLine(goal));
      }
    }
    if (doneGoals.length > 0) {
      lines.push('Completed Goals:');
      for (const goal of doneGoals.slice(-15)) {
        lines.push(formatGoalLine(goal));
      }
    }
  }

  if (plan.blocks.length === 0) {
    lines.push('Schedule: none');
  } else {
    lines.push(`Schedule (${plan.blocks.length}):`);
    for (const block of plan.blocks) {
      const instruction = collapseWhitespace(block.instruction);
      const instructionSuffix = instruction.length > 0 ? ` | ${instruction}` : '';
      lines.push(
        `- ${block.startTime}-${block.endTime} [${block.status}] ${block.title} [${block.id}]${instructionSuffix}`,
      );
    }
  }

  if (snapshot.conflicts.length === 0) {
    lines.push('Conflicts: none');
  } else {
    const blockTitles = new Map(plan.blocks.map((block) => [block.id, block.title]));
    lines.push(`Conflicts (${snapshot.conflicts.length}):`);
    for (const conflict of snapshot.conflicts) {
      lines.push(formatConflict(conflict, blockTitles));
    }
  }

  if (plan.calendarEvents.length === 0) {
    const syncedSuffix =
      plan.calendarSyncedAt !== null ? ` (synced ${plan.calendarSyncedAt})` : '';
    lines.push(`Calendar: none${syncedSuffix}`);
  } else {
    const syncedSuffix =
      plan.calendarSyncedAt !== null ? `, synced ${plan.calendarSyncedAt}` : '';
    lines.push(`Calendar (${plan.calendarEvents.length}${syncedSuffix}):`);
    for (const event of plan.calendarEvents) {
      const window = formatCalendarWindow(event, settings.timezone);
      const summary = event.summary.length > 0 ? event.summary : '(untitled)';
      const location = collapseWhitespace(event.location);
      const locationSuffix = location.length > 0 ? ` @ ${location}` : '';
      lines.push(`- ${window} ${summary}${locationSuffix}`);
    }
  }

  return lines.join('\n');
}
