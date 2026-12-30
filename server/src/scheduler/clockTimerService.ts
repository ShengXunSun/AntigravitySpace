import { randomUUID } from 'node:crypto';
import {
  MAX_CLOCK_SECONDS,
  TIME_UP_CHECKPOINT_ID,
  computeCountdownRemainingMs,
  computeStopwatchElapsedMs,
  createInitialClockSnapshot,
  makeClockOccurrenceKey,
  normalizeClockReminders,
  type ClockMode,
  type ClockReminderCheckpoint,
  type ClockReminderInput,
  type ClockSnapshot,
  type CountdownControlAction,
  type CountdownState,
  type StopwatchControlAction,
  type StopwatchLap,
  type StopwatchState,
} from '@antigravity-space/shared';

const MAX_TIMEOUT_MS = 2_147_483_647;
const FIRE_JITTER_MS = 25;
const STOPWATCH_CATCHUP_WINDOW_MS = 10 * 60_000;

export interface DueClockReminder {
  readonly key: string;
  readonly occurrenceKey: string;
  readonly mode: ClockMode;
  readonly checkpointId: string;
  readonly atSec: number;
  readonly durationSec?: number;
  readonly label: string;
  readonly note?: string;
  readonly windowsPopup?: boolean;
  readonly speakInCharacter?: boolean;
  readonly firedAt: string;
}

export interface CountdownConfigurePatch {
  readonly label?: string;
  readonly durationSec?: number;
  readonly reminders?: readonly ClockReminderInput[];
  readonly windowsPopup?: boolean | null;
  readonly speakInCharacter?: boolean | null;
}

export interface StopwatchConfigurePatch {
  readonly label?: string;
  readonly reminders?: readonly ClockReminderInput[];
  readonly windowsPopup?: boolean | null;
  readonly speakInCharacter?: boolean | null;
}

export interface ClockTimerServiceOptions {
  readonly onChange?: (snapshot: ClockSnapshot) => void;
  readonly onCheckpointFired?: (event: DueClockReminder) => void;
  readonly now?: () => number;
}

function cloneCheckpoints(list: readonly ClockReminderCheckpoint[]): ClockReminderCheckpoint[] {
  return list.map((item) => ({ ...item }));
}

function cloneLaps(list: readonly StopwatchLap[]): StopwatchLap[] {
  return list.map((lap) => ({ ...lap }));
}

function makeCheckpointId(mode: ClockMode, atSec: number): string {
  if (mode === 'countdown' && atSec === 0) return TIME_UP_CHECKPOINT_ID;
  return `${mode === 'countdown' ? 'cd' : 'sw'}-${atSec}-${randomUUID().slice(0, 8)}`;
}

function isCountdownCheckpointEligible(
  checkpoint: ClockReminderCheckpoint,
  durationSec: number,
): boolean {
  if (!checkpoint.enabled || checkpoint.fired) return false;
  if (checkpoint.atSec === 0) return true;
  return checkpoint.atSec < durationSec;
}

export class ClockTimerService {
  private readonly nowFn: () => number;
  private readonly onChange?: (snapshot: ClockSnapshot) => void;
  private readonly onCheckpointFired?: (event: DueClockReminder) => void;
  private countdown: CountdownState;
  private stopwatch: StopwatchState;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private fireSeq = 0;

  public constructor(options: ClockTimerServiceOptions = {}) {
    this.nowFn = options.now ?? (() => Date.now());
    this.onChange = options.onChange;
    this.onCheckpointFired = options.onCheckpointFired;
    const initial = createInitialClockSnapshot(this.nowFn());
    this.countdown = initial.countdown;
    this.stopwatch = initial.stopwatch;
  }

  public getSnapshot(): ClockSnapshot {
    const nowMs = Math.trunc(this.nowFn());
    return {
      countdown: {
        ...this.countdown,
        remainingMs: computeCountdownRemainingMs(this.countdown, nowMs),
        reminders: cloneCheckpoints(this.countdown.reminders),
      },
      stopwatch: {
        ...this.stopwatch,
        accumulatedMs: this.stopwatch.accumulatedMs,
        laps: cloneLaps(this.stopwatch.laps),
        reminders: cloneCheckpoints(this.stopwatch.reminders),
      },
      serverNowMs: nowMs,
    };
  }

  public stop(): void {
    this.stopped = true;
    this.clearTimer();
  }

  public handleSystemResume(): void {
    if (this.stopped) return;
    this.evaluateAndArm();
  }

  public configureCountdown(patch: CountdownConfigurePatch): ClockSnapshot {
    const nowMs = Math.trunc(this.nowFn());
    let next = {
      ...this.countdown,
      reminders: cloneCheckpoints(this.countdown.reminders),
    };

    if (patch.label !== undefined) {
      next.label = patch.label.trim().slice(0, 80);
    }
    if (patch.windowsPopup !== undefined) {
      if (patch.windowsPopup === null) delete next.windowsPopup;
      else next.windowsPopup = patch.windowsPopup;
    }
    if (patch.speakInCharacter !== undefined) {
      if (patch.speakInCharacter === null) delete next.speakInCharacter;
      else next.speakInCharacter = patch.speakInCharacter;
    }

    if (patch.durationSec !== undefined) {
      const clamped = Math.max(1, Math.min(MAX_CLOCK_SECONDS, Math.trunc(patch.durationSec)));
      next.durationSec = clamped;
      if (next.status === 'idle' || next.status === 'finished') {
        next.status = 'idle';
        next.remainingMs = clamped * 1000;
        next.endAtMs = null;
        next.reminders = next.reminders.map((r) => ({ ...r, fired: false }));
      } else if (next.status === 'paused') {
        next.remainingMs = Math.min(next.remainingMs, clamped * 1000);
      }
    }

    if (patch.reminders !== undefined) {
      const currentRemainingMs = computeCountdownRemainingMs(next, nowMs);
      const isActive = next.status === 'running' || next.status === 'paused';
      const mapped: ClockReminderCheckpoint[] = patch.reminders.map((raw) => {
        const atSec = Math.max(0, Math.min(MAX_CLOCK_SECONDS, Math.trunc(raw.atSec)));
        const existing = next.reminders.find((r) => r.atSec === atSec);
        const alreadyPassed = isActive && atSec * 1000 >= currentRemainingMs;
        const note = raw.note?.trim();
        return {
          id: existing?.id ?? raw.id ?? makeCheckpointId('countdown', atSec),
          atSec,
          enabled: raw.enabled ?? true,
          fired: existing?.fired ?? alreadyPassed,
          ...(note ? { note } : {}),
        };
      });
      next.reminders = normalizeClockReminders('countdown', mapped);
    }

    this.countdown = next;
    this.emitChange();
    this.rearm();
    return this.getSnapshot();
  }

  public controlCountdown(action: CountdownControlAction): ClockSnapshot {
    const nowMs = Math.trunc(this.nowFn());
    const cur = this.countdown;

    if (action === 'start') {
      if (cur.status === 'paused' && cur.remainingMs > 0) {
        this.countdown = {
          ...cur,
          status: 'running',
          endAtMs: nowMs + cur.remainingMs,
        };
      } else if (cur.status !== 'running') {
        const totalMs = cur.durationSec * 1000;
        this.countdown = {
          ...cur,
          status: 'running',
          remainingMs: totalMs,
          endAtMs: nowMs + totalMs,
          reminders: cur.reminders.map((r) => ({ ...r, fired: false })),
        };
      }
    } else if (action === 'pause') {
      if (cur.status === 'running') {
        const remainingMs = computeCountdownRemainingMs(cur, nowMs);
        this.countdown = {
          ...cur,
          status: remainingMs > 0 ? 'paused' : 'finished',
          remainingMs,
          endAtMs: null,
        };
      }
    } else if (action === 'resume') {
      if (cur.status === 'paused' && cur.remainingMs > 0) {
        this.countdown = {
          ...cur,
          status: 'running',
          endAtMs: nowMs + cur.remainingMs,
        };
      }
    } else if (action === 'reset') {
      this.countdown = {
        ...cur,
        status: 'idle',
        remainingMs: cur.durationSec * 1000,
        endAtMs: null,
        reminders: cur.reminders.map((r) => ({ ...r, fired: false })),
      };
    } else if (action === 'add_minute') {
      const baseRemMs = computeCountdownRemainingMs(cur, nowMs);
      const nextRemMs = Math.min(MAX_CLOCK_SECONDS * 1000, baseRemMs + 60_000);
      const nextDurationSec = Math.max(cur.durationSec, Math.ceil(nextRemMs / 1000));
      const updatedReminders = cur.reminders.map((r) =>
        r.atSec * 1000 < nextRemMs ? { ...r, fired: false } : r,
      );
      if (cur.status === 'running' || cur.status === 'finished') {
        this.countdown = {
          ...cur,
          durationSec: nextDurationSec,
          status: 'running',
          remainingMs: nextRemMs,
          endAtMs: nowMs + nextRemMs,
          reminders: updatedReminders,
        };
      } else {
        this.countdown = {
          ...cur,
          durationSec: nextDurationSec,
          remainingMs: nextRemMs,
          reminders: updatedReminders,
        };
      }
    }

    this.emitChange();
    this.rearm();
    return this.getSnapshot();
  }

  public addCountdownReminder(atSecRaw: number, noteRaw?: string): ClockSnapshot {
    const nowMs = Math.trunc(this.nowFn());
    const atSec = Math.max(0, Math.min(MAX_CLOCK_SECONDS, Math.trunc(atSecRaw)));
    const note = noteRaw?.trim();
    const currentRemainingMs = computeCountdownRemainingMs(this.countdown, nowMs);
    const isActive = this.countdown.status === 'running' || this.countdown.status === 'paused';
    const existing = this.countdown.reminders.find((r) => r.atSec === atSec);

    let updated: ClockReminderCheckpoint[];
    if (existing) {
      updated = this.countdown.reminders.map((r) =>
        r.atSec === atSec
          ? {
              ...r,
              enabled: true,
              fired: isActive ? r.fired || atSec * 1000 >= currentRemainingMs : false,
              ...(note !== undefined ? (note ? { note } : {}) : r.note ? { note: r.note } : {}),
            }
          : r,
      );
    } else {
      const nextItem: ClockReminderCheckpoint = {
        id: makeCheckpointId('countdown', atSec),
        atSec,
        enabled: true,
        fired: isActive && atSec * 1000 >= currentRemainingMs,
        ...(note ? { note } : {}),
      };
      updated = normalizeClockReminders('countdown', [...this.countdown.reminders, nextItem]);
    }

    this.countdown = {
      ...this.countdown,
      reminders: updated,
    };
    this.emitChange();
    this.rearm();
    return this.getSnapshot();
  }

  public toggleCountdownReminder(id: string, enabled: boolean): ClockSnapshot {
    const nowMs = Math.trunc(this.nowFn());
    const currentRemainingMs = computeCountdownRemainingMs(this.countdown, nowMs);
    const isActive = this.countdown.status === 'running' || this.countdown.status === 'paused';
    this.countdown = {
      ...this.countdown,
      reminders: this.countdown.reminders.map((r) =>
        r.id === id
          ? {
              ...r,
              enabled,
              fired: enabled && isActive && r.atSec * 1000 >= currentRemainingMs ? true : enabled ? r.fired : r.fired,
            }
          : r,
      ),
    };
    this.emitChange();
    this.rearm();
    return this.getSnapshot();
  }

  public removeCountdownReminder(id: string): ClockSnapshot {
    this.countdown = {
      ...this.countdown,
      reminders: this.countdown.reminders.filter((r) => r.id !== id),
    };
    this.emitChange();
    this.rearm();
    return this.getSnapshot();
  }

  public configureStopwatch(patch: StopwatchConfigurePatch): ClockSnapshot {
    const nowMs = Math.trunc(this.nowFn());
    let next = {
      ...this.stopwatch,
      laps: cloneLaps(this.stopwatch.laps),
      reminders: cloneCheckpoints(this.stopwatch.reminders),
    };

    if (patch.label !== undefined) {
      next.label = patch.label.trim().slice(0, 80);
    }
    if (patch.windowsPopup !== undefined) {
      if (patch.windowsPopup === null) delete next.windowsPopup;
      else next.windowsPopup = patch.windowsPopup;
    }
    if (patch.speakInCharacter !== undefined) {
      if (patch.speakInCharacter === null) delete next.speakInCharacter;
      else next.speakInCharacter = patch.speakInCharacter;
    }

    if (patch.reminders !== undefined) {
      const currentElapsedMs = computeStopwatchElapsedMs(next, nowMs);
      const isActive = next.status === 'running' || next.status === 'paused';
      const mapped: ClockReminderCheckpoint[] = patch.reminders
        .filter((raw) => Math.trunc(raw.atSec) >= 1)
        .map((raw) => {
          const atSec = Math.max(1, Math.min(MAX_CLOCK_SECONDS, Math.trunc(raw.atSec)));
          const existing = next.reminders.find((r) => r.atSec === atSec);
          const alreadyPassed = isActive && atSec * 1000 <= currentElapsedMs;
          const note = raw.note?.trim();
          return {
            id: existing?.id ?? raw.id ?? makeCheckpointId('stopwatch', atSec),
            atSec,
            enabled: raw.enabled ?? true,
            fired: existing?.fired ?? alreadyPassed,
            ...(note ? { note } : {}),
          };
        });
      next.reminders = normalizeClockReminders('stopwatch', mapped);
    }

    this.stopwatch = next;
    this.emitChange();
    this.rearm();
    return this.getSnapshot();
  }

  public controlStopwatch(action: StopwatchControlAction): ClockSnapshot {
    const nowMs = Math.trunc(this.nowFn());
    const cur = this.stopwatch;

    if (action === 'start') {
      if (cur.status !== 'running') {
        this.stopwatch = {
          ...cur,
          status: 'running',
          startedAtMs: nowMs,
        };
      }
    } else if (action === 'pause') {
      if (cur.status === 'running') {
        const elapsedMs = computeStopwatchElapsedMs(cur, nowMs);
        this.stopwatch = {
          ...cur,
          status: 'paused',
          accumulatedMs: elapsedMs,
          startedAtMs: null,
        };
      }
    } else if (action === 'resume') {
      if (cur.status === 'paused') {
        this.stopwatch = {
          ...cur,
          status: 'running',
          startedAtMs: nowMs,
        };
      }
    } else if (action === 'reset') {
      this.stopwatch = {
        ...cur,
        status: 'idle',
        accumulatedMs: 0,
        startedAtMs: null,
        laps: [],
        reminders: cur.reminders.map((r) => ({ ...r, fired: false })),
      };
    } else if (action === 'lap') {
      if (cur.status === 'running' || cur.status === 'paused') {
        const elapsedMs = computeStopwatchElapsedMs(cur, nowMs);
        const prevTotal = cur.laps[0]?.elapsedMs ?? 0;
        const lap: StopwatchLap = {
          id: `lap-${cur.laps.length + 1}-${randomUUID().slice(0, 6)}`,
          index: cur.laps.length + 1,
          elapsedMs,
          splitMs: Math.max(0, elapsedMs - prevTotal),
        };
        this.stopwatch = {
          ...cur,
          laps: [lap, ...cur.laps].slice(0, 200),
        };
      }
    }

    this.emitChange();
    this.rearm();
    return this.getSnapshot();
  }

  public addStopwatchReminder(atSecRaw: number, noteRaw?: string): ClockSnapshot {
    const nowMs = Math.trunc(this.nowFn());
    const atSec = Math.max(1, Math.min(MAX_CLOCK_SECONDS, Math.trunc(atSecRaw)));
    const note = noteRaw?.trim();
    const currentElapsedMs = computeStopwatchElapsedMs(this.stopwatch, nowMs);
    const isActive = this.stopwatch.status === 'running' || this.stopwatch.status === 'paused';
    const existing = this.stopwatch.reminders.find((r) => r.atSec === atSec);

    let updated: ClockReminderCheckpoint[];
    if (existing) {
      updated = this.stopwatch.reminders.map((r) =>
        r.atSec === atSec
          ? {
              ...r,
              enabled: true,
              fired: isActive ? r.fired || atSec * 1000 <= currentElapsedMs : false,
              ...(note !== undefined ? (note ? { note } : {}) : r.note ? { note: r.note } : {}),
            }
          : r,
      );
    } else {
      const nextItem: ClockReminderCheckpoint = {
        id: makeCheckpointId('stopwatch', atSec),
        atSec,
        enabled: true,
        fired: isActive && atSec * 1000 <= currentElapsedMs,
        ...(note ? { note } : {}),
      };
      updated = normalizeClockReminders('stopwatch', [...this.stopwatch.reminders, nextItem]);
    }

    this.stopwatch = {
      ...this.stopwatch,
      reminders: updated,
    };
    this.emitChange();
    this.rearm();
    return this.getSnapshot();
  }

  public toggleStopwatchReminder(id: string, enabled: boolean): ClockSnapshot {
    const nowMs = Math.trunc(this.nowFn());
    const currentElapsedMs = computeStopwatchElapsedMs(this.stopwatch, nowMs);
    const isActive = this.stopwatch.status === 'running' || this.stopwatch.status === 'paused';
    this.stopwatch = {
      ...this.stopwatch,
      reminders: this.stopwatch.reminders.map((r) =>
        r.id === id
          ? {
              ...r,
              enabled,
              fired: enabled && isActive && r.atSec * 1000 <= currentElapsedMs ? true : r.fired,
            }
          : r,
      ),
    };
    this.emitChange();
    this.rearm();
    return this.getSnapshot();
  }

  public removeStopwatchReminder(id: string): ClockSnapshot {
    this.stopwatch = {
      ...this.stopwatch,
      reminders: this.stopwatch.reminders.filter((r) => r.id !== id),
    };
    this.emitChange();
    this.rearm();
    return this.getSnapshot();
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private emitChange(): void {
    if (this.stopped) return;
    this.onChange?.(this.getSnapshot());
  }

  private evaluateAndArm(): void {
    if (this.stopped) return;
    const nowMs = Math.trunc(this.nowFn());
    const firedEvents: DueClockReminder[] = [];
    let stateChanged = false;

    if (this.countdown.status === 'running' && this.countdown.endAtMs !== null) {
      const endAtMs = this.countdown.endAtMs;
      const remainingMs = Math.max(0, endAtMs - nowMs);
      const dueCheckpoints: ClockReminderCheckpoint[] = [];

      const nextReminders = this.countdown.reminders.map((r) => {
        if (!isCountdownCheckpointEligible(r, this.countdown.durationSec)) return r;
        const fireAtMs = endAtMs - r.atSec * 1000;
        if (fireAtMs <= nowMs + FIRE_JITTER_MS) {
          dueCheckpoints.push(r);
          return { ...r, fired: true };
        }
        return r;
      });

      const finishedNow = remainingMs <= FIRE_JITTER_MS;
      if (dueCheckpoints.length > 0 || finishedNow) {
        stateChanged = true;
        this.countdown = {
          ...this.countdown,
          status: finishedNow ? 'finished' : 'running',
          remainingMs: finishedNow ? 0 : remainingMs,
          endAtMs: finishedNow ? null : endAtMs,
          reminders: nextReminders,
        };
      }

      if (dueCheckpoints.length > 0) {
        // Coalesce multiple simultaneously passed checkpoints (e.g. after PC sleep) to the most urgent (lowest atSec).
        dueCheckpoints.sort((a, b) => a.atSec - b.atSec);
        const winner = dueCheckpoints[0]!;
        this.fireSeq += 1;
        firedEvents.push({
          key: `clock:countdown:${winner.atSec}:${nowMs}:${this.fireSeq}`,
          occurrenceKey: makeClockOccurrenceKey('countdown'),
          mode: 'countdown',
          checkpointId: winner.id,
          atSec: winner.atSec,
          durationSec: this.countdown.durationSec,
          label: this.countdown.label,
          ...(winner.note ? { note: winner.note } : {}),
          ...(this.countdown.windowsPopup !== undefined
            ? { windowsPopup: this.countdown.windowsPopup }
            : {}),
          ...(this.countdown.speakInCharacter !== undefined
            ? { speakInCharacter: this.countdown.speakInCharacter }
            : {}),
          firedAt: new Date(nowMs).toISOString(),
        });
      }
    }

    if (this.stopwatch.status === 'running' && this.stopwatch.startedAtMs !== null) {
      const elapsedMs = computeStopwatchElapsedMs(this.stopwatch, nowMs);
      const dueCheckpoints: ClockReminderCheckpoint[] = [];

      const nextReminders = this.stopwatch.reminders.map((r) => {
        if (!r.enabled || r.fired || r.atSec < 1) return r;
        if (r.atSec * 1000 <= elapsedMs + FIRE_JITTER_MS) {
          dueCheckpoints.push(r);
          return { ...r, fired: true };
        }
        return r;
      });

      if (dueCheckpoints.length > 0) {
        stateChanged = true;
        this.stopwatch = {
          ...this.stopwatch,
          reminders: nextReminders,
        };
        // Pick the latest passed milestone within the catch-up window.
        dueCheckpoints.sort((a, b) => b.atSec - a.atSec);
        const winner = dueCheckpoints.find(
          (r) => elapsedMs - r.atSec * 1000 <= STOPWATCH_CATCHUP_WINDOW_MS,
        );
        if (winner) {
          this.fireSeq += 1;
          firedEvents.push({
            key: `clock:stopwatch:${winner.atSec}:${nowMs}:${this.fireSeq}`,
            occurrenceKey: makeClockOccurrenceKey('stopwatch'),
            mode: 'stopwatch',
            checkpointId: winner.id,
            atSec: winner.atSec,
            label: this.stopwatch.label,
            ...(winner.note ? { note: winner.note } : {}),
            ...(this.stopwatch.windowsPopup !== undefined
              ? { windowsPopup: this.stopwatch.windowsPopup }
              : {}),
            ...(this.stopwatch.speakInCharacter !== undefined
              ? { speakInCharacter: this.stopwatch.speakInCharacter }
              : {}),
            firedAt: new Date(nowMs).toISOString(),
          });
        }
      }
    }

    if (stateChanged) {
      this.emitChange();
    }
    for (const ev of firedEvents) {
      this.onCheckpointFired?.(ev);
    }
    this.rearm();
  }

  private rearm(): void {
    this.clearTimer();
    if (this.stopped) return;
    const nowMs = Math.trunc(this.nowFn());
    let nextWakeMs: number | null = null;

    const consider = (targetMs: number) => {
      if (nextWakeMs === null || targetMs < nextWakeMs) {
        nextWakeMs = targetMs;
      }
    };

    if (this.countdown.status === 'running' && this.countdown.endAtMs !== null) {
      const endAtMs = this.countdown.endAtMs;
      consider(endAtMs);
      for (const r of this.countdown.reminders) {
        if (!isCountdownCheckpointEligible(r, this.countdown.durationSec)) continue;
        consider(endAtMs - r.atSec * 1000);
      }
    }

    if (this.stopwatch.status === 'running' && this.stopwatch.startedAtMs !== null) {
      const startedAtMs = this.stopwatch.startedAtMs;
      const accumulatedMs = this.stopwatch.accumulatedMs;
      for (const r of this.stopwatch.reminders) {
        if (!r.enabled || r.fired || r.atSec < 1) continue;
        consider(startedAtMs + (r.atSec * 1000 - accumulatedMs));
      }
    }

    if (nextWakeMs === null) return;
    const delayMs = Math.max(0, Math.min(MAX_TIMEOUT_MS, nextWakeMs - nowMs));
    this.timer = setTimeout(() => {
      this.timer = null;
      this.evaluateAndArm();
    }, delayMs);
    this.timer.unref?.();
  }
}
