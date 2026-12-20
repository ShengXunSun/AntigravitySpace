import {
  formatLocalDate,
  formatLocalHHmm,
  formatTemperature,
  parseTimeToMinutes,
  type BlockStatus,
  type CalendarEventItem,
  type DailyGoal,
  type SpaceSnapshot,
  type TimeBlock,
} from '@daily-space/core';
import {
  CompanionReplyStreamParser,
  diversifyCueChoice,
  getAllowedCuesForIdol,
  getSituationCuePoolForIdol,
  hasJapaneseText,
  sanitizeCueForIdol,
  splitSpokenChunks,
  stripIrodoriTags,
  type AvatarMood,
  type CharacterProfile,
  type CompanionCue,
  type MemoryEntry,
  type ReactionCueSituation,
  type ScheduleReactionAction,
  type UserPersona,
} from '@antigravity-space/shared';
import { STYLE_CAPTION_BY_MOOD } from '../acp/prompts.js';
import { resolveIdolForCard, type BackgroundPromptRunner } from './reminderSpeech.js';

export interface NextUpcomingSpaceItem {
  readonly kind: 'schedule' | 'calendar';
  readonly title: string;
  readonly startTime: string;
  readonly minutesUntilStart: number;
  readonly detail: string;
}

export interface ScheduleReactionContext {
  readonly date: string;
  readonly todayDate: string;
  readonly isToday: boolean;
  readonly currentTime: string;
  readonly timezone: string;
  readonly weekday: string;
  readonly block: {
    readonly id: string;
    readonly title: string;
    readonly startTime: string;
    readonly endTime: string;
    readonly durationMinutes: number;
    readonly instruction: string;
    readonly previousStatus: BlockStatus;
    readonly action: ScheduleReactionAction;
  };
  readonly timingNote: string;
  readonly linkedGoal: {
    readonly title: string;
    readonly priority: DailyGoal['priority'];
    readonly done: boolean;
    readonly notes: string;
  } | null;
  readonly counts: {
    readonly totalBlocks: number;
    readonly doneCount: number;
    readonly skippedCount: number;
    readonly activeCount: number;
    readonly remainingPlannedCount: number;
    readonly allBlocksClosed: boolean;
  };
  readonly nextUpcomingItem: NextUpcomingSpaceItem | null;
  readonly spaceSummary: string;
}

export interface ScheduleReactionResult {
  readonly spokenText: string;
  readonly spokenChunks: readonly string[];
  readonly subtitle: string;
  readonly styleCaption: string;
  readonly mood: AvatarMood;
  readonly cue: CompanionCue;
  readonly via: 'llm' | 'template';
}

export interface GenerateScheduleReactionParams {
  readonly context: ScheduleReactionContext;
  readonly card: Pick<
    CharacterProfile,
    'id' | 'name' | 'idolId' | 'personality' | 'postHistoryInstructions'
  >;
  readonly persona?: Pick<UserPersona, 'name' | 'description'>;
  readonly pinnedMemories?: readonly MemoryEntry[];
  readonly subtitleLanguage?: 'en' | 'zh';
  readonly recentCues?: readonly CompanionCue[];
  readonly model?: string;
  readonly client?: BackgroundPromptRunner | null;
  readonly onSessionCreated?: (sessionId: string) => void;
  readonly onSessionClosed?: (sessionId: string) => void;
  readonly timeoutMs?: number;
  readonly maxQueueWaitMs?: number;
}

const DEFAULT_REACTION_TIMEOUT_MS = 10_000;
const MAX_TARGET_INSTRUCTION_CHARS = 800;
const MAX_OTHER_INSTRUCTION_CHARS = 120;
const MAX_SPACE_SUMMARY_CHARS = 2_800;

function collapseText(raw: string, maxChars: number): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

function getWeekdayLabel(now: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: timezone }).format(now);
  } catch {
    return '';
  }
}

function formatTimingNote(
  action: ScheduleReactionAction,
  block: TimeBlock,
  nowMin: number,
  isToday: boolean,
): string {
  if (!isToday) return 'scheduled on another day';
  const startMin = parseTimeToMinutes(block.startTime);
  const endMin = parseTimeToMinutes(block.endTime);
  if (action === 'active') {
    const delta = nowMin - startMin;
    if (Math.abs(delta) <= 5) return 'starting right on time';
    if (delta < 0) return `starting ${Math.abs(delta)} min early`;
    return `starting ${delta} min after scheduled start`;
  }
  if (action === 'done') {
    const delta = nowMin - endMin;
    if (Math.abs(delta) <= 5) return 'finished right on schedule';
    if (delta < 0) return `finished ${Math.abs(delta)} min ahead of schedule`;
    return `finished ${delta} min past scheduled end`;
  }
  const delta = nowMin - startMin;
  if (delta < -5) return `skipped ${Math.abs(delta)} min before start`;
  if (delta <= 10) return 'skipped around its scheduled start time';
  return `skipped ${delta} min after scheduled start`;
}

function formatCalendarWindow(event: CalendarEventItem, timezone: string): string {
  if (event.allDay) return 'All day';
  const start = new Date(event.startIso);
  const end = new Date(event.endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return `${event.startIso}-${event.endIso}`;
  }
  return `${formatLocalHHmm(start, timezone)}-${formatLocalHHmm(end, timezone)}`;
}

function findNextUpcomingItem(
  snapshot: SpaceSnapshot,
  clickedBlockId: string,
  now: Date,
): NextUpcomingSpaceItem | null {
  const tz = snapshot.settings.timezone;
  const isToday = snapshot.date === snapshot.todayDate;
  const nowMin = parseTimeToMinutes(snapshot.nowAndNext.currentTime);
  const candidates: NextUpcomingSpaceItem[] = [];

  for (const block of snapshot.plan.blocks) {
    if (block.id === clickedBlockId || block.status !== 'planned') continue;
    const startMin = parseTimeToMinutes(block.startTime);
    const delta = isToday ? startMin - nowMin : startMin;
    if (isToday && delta < -15) continue;
    candidates.push({
      kind: 'schedule',
      title: block.title.trim() || 'Scheduled block',
      startTime: block.startTime,
      minutesUntilStart: Math.max(0, delta),
      detail: collapseText(block.instruction, 100),
    });
  }

  for (const event of snapshot.plan.calendarEvents) {
    if (event.allDay) continue;
    const startMs = Date.parse(event.startIso);
    if (!Number.isFinite(startMs)) continue;
    const eventDate = formatLocalDate(new Date(startMs), tz);
    if (eventDate !== snapshot.date) continue;
    const deltaMin = Math.round((startMs - now.getTime()) / 60_000);
    if (isToday && deltaMin < 0) continue;
    candidates.push({
      kind: 'calendar',
      title: event.summary.trim() || '(untitled event)',
      startTime: formatLocalHHmm(new Date(startMs), tz),
      minutesUntilStart: Math.max(0, deltaMin),
      detail: collapseText(event.location, 80),
    });
  }

  candidates.sort((a, b) => a.minutesUntilStart - b.minutesUntilStart);
  return candidates[0] ?? null;
}

function buildCompactSpaceSummary(
  snapshot: SpaceSnapshot,
  clickedBlockId: string,
  weekday: string,
): string {
  const { date, todayDate, settings, plan, nowAndNext, conflicts } = snapshot;
  const tz = settings.timezone;
  const dayLabel =
    date === todayDate
      ? `${date}${weekday ? ` (${weekday})` : ''} [today]`
      : `${date} [viewing non-today date; today is ${todayDate}]`;
  const lines: string[] = [`Time: ${dayLabel}, ${nowAndNext.currentTime} ${tz}`];

  if (snapshot.weather) {
    const w = snapshot.weather;
    const temp = formatTemperature(w.temperatureC, settings.tempUnit);
    const high = formatTemperature(w.highC, settings.tempUnit);
    const low = formatTemperature(w.lowC, settings.tempUnit);
    lines.push(`Weather: ${w.locationName}, ${temp}, ${w.conditionLabel} (H ${high} / L ${low})`);
  }

  const allGoals = snapshot.goals ?? plan.goals;
  if (allGoals.length > 0) {
    const doneGoals = allGoals.filter((g) => g.status === 'done').length;
    const futureGoals = allGoals.filter((g) => g.status === 'future').length;
    lines.push(
      `Daily Goals (${doneGoals}/${allGoals.length} done${futureGoals > 0 ? `, ${futureGoals} future` : ''}):`,
    );
    for (const g of allGoals) {
      const notes = collapseText(g.notes, 80);
      const marker = g.status === 'done' ? 'x' : g.status === 'future' ? '>' : ' ';
      const target = g.targetDate ? `, target ${g.targetDate}` : '';
      lines.push(`- [${marker}] ${g.title} (${g.priority}${target})${notes ? ` - ${notes}` : ''}`);
    }
  } else {
    lines.push('Daily Goals: none');
  }

  if (plan.blocks.length > 0) {
    lines.push(`Schedule Blocks (${plan.blocks.length}):`);
    for (const b of plan.blocks) {
      const isTarget = b.id === clickedBlockId;
      const instr = collapseText(
        b.instruction,
        isTarget ? MAX_TARGET_INSTRUCTION_CHARS : MAX_OTHER_INSTRUCTION_CHARS,
      );
      const marker = isTarget ? ' <-- JUST UPDATED' : '';
      lines.push(
        `- ${b.startTime}-${b.endTime} [${b.status}] ${b.title}${marker}${instr ? ` | ${instr}` : ''}`,
      );
    }
  } else {
    lines.push('Schedule Blocks: none');
  }

  if (plan.calendarEvents.length > 0) {
    lines.push(`Google Calendar (${plan.calendarEvents.length}):`);
    for (const ev of plan.calendarEvents) {
      const win = formatCalendarWindow(ev, tz);
      const loc = collapseText(ev.location, 60);
      lines.push(`- ${win} ${ev.summary.trim() || '(untitled)'}${loc ? ` @ ${loc}` : ''}`);
    }
  } else {
    lines.push('Google Calendar: none');
  }

  if (conflicts.length > 0) {
    const titleById = new Map(plan.blocks.map((b) => [b.id, b.title]));
    lines.push(`Conflicts (${conflicts.length}):`);
    for (const c of conflicts.slice(0, 5)) {
      const src = titleById.get(c.blockId) ?? c.blockId;
      const other = c.kind === 'calendar' ? c.calendarSummary || '(untitled)' : c.otherBlockTitle;
      lines.push(
        `- ${c.overlapStart}-${c.overlapEnd} (${c.overlapMinutes}m): "${src}" overlaps "${other}"`,
      );
    }
  }

  const joined = lines.join('\n');
  if (joined.length <= MAX_SPACE_SUMMARY_CHARS) return joined;
  return `${joined.slice(0, MAX_SPACE_SUMMARY_CHARS - 1).trimEnd()}…`;
}

export function buildScheduleReactionContext(params: {
  readonly snapshot: SpaceSnapshot;
  readonly blockId: string;
  readonly previousStatus: BlockStatus;
  readonly action: ScheduleReactionAction;
  readonly now?: Date;
}): ScheduleReactionContext | null {
  const { snapshot, blockId, previousStatus, action } = params;
  const block = snapshot.plan.blocks.find((b) => b.id === blockId);
  if (!block) return null;

  const now = params.now ?? new Date();
  const tz = snapshot.settings.timezone;
  const isToday = snapshot.date === snapshot.todayDate;
  const nowMin = parseTimeToMinutes(snapshot.nowAndNext.currentTime);
  const startMin = parseTimeToMinutes(block.startTime);
  const endMin = parseTimeToMinutes(block.endTime);
  const durationMinutes = Math.max(1, endMin - startMin);
  const weekday = getWeekdayLabel(now, tz);

  const allGoals = snapshot.goals ?? snapshot.plan.goals;
  const rawGoal = block.goalId
    ? (allGoals.find((g) => g.id === block.goalId) ?? null)
    : null;
  const linkedGoal = rawGoal
    ? {
        title: rawGoal.title,
        priority: rawGoal.priority,
        done: rawGoal.done,
        notes: collapseText(rawGoal.notes, 120),
      }
    : null;

  let doneCount = 0;
  let skippedCount = 0;
  let activeCount = 0;
  let remainingPlannedCount = 0;
  for (const b of snapshot.plan.blocks) {
    if (b.status === 'done') doneCount += 1;
    else if (b.status === 'skipped') skippedCount += 1;
    else if (b.status === 'active') activeCount += 1;
    else remainingPlannedCount += 1;
  }

  return {
    date: snapshot.date,
    todayDate: snapshot.todayDate,
    isToday,
    currentTime: snapshot.nowAndNext.currentTime,
    timezone: tz,
    weekday,
    block: {
      id: block.id,
      title: block.title.trim() || 'Scheduled task',
      startTime: block.startTime,
      endTime: block.endTime,
      durationMinutes,
      instruction: collapseText(block.instruction, MAX_TARGET_INSTRUCTION_CHARS),
      previousStatus,
      action,
    },
    timingNote: formatTimingNote(action, block, nowMin, isToday),
    linkedGoal,
    counts: {
      totalBlocks: snapshot.plan.blocks.length,
      doneCount,
      skippedCount,
      activeCount,
      remainingPlannedCount,
      allBlocksClosed: activeCount === 0 && remainingPlannedCount === 0,
    },
    nextUpcomingItem: findNextUpcomingItem(snapshot, block.id, now),
    spaceSummary: buildCompactSpaceSummary(snapshot, block.id, weekday),
  };
}

interface ReactionTemplateContext {
  readonly addr: string;
  readonly jpTask: string;
  readonly allDone: boolean;
  readonly hasNext: boolean;
}

interface IdolScheduleReactionTemplate {
  readonly active: (ctx: ReactionTemplateContext) => string;
  readonly done: (ctx: ReactionTemplateContext) => string;
  readonly skipped: (ctx: ReactionTemplateContext) => string;
  readonly activeMood: AvatarMood;
  readonly doneMood: AvatarMood;
  readonly skippedMood: AvatarMood;
  readonly activeCue: CompanionCue;
  readonly doneCue: CompanionCue;
  readonly skippedCue: CompanionCue;
  readonly activeStyle: string;
  readonly doneStyle: string;
  readonly skippedStyle: string;
}

function formatSpokenTaskLabel(title: string): string {
  const clean = title.trim();
  if (clean && hasJapaneseText(clean) && !/[A-Za-z]{2,}/.test(clean)) {
    return `「${clean}」`;
  }
  return 'この予定';
}

function formatReactionSubtitle(
  addr: string,
  ctx: ScheduleReactionContext,
  subtitleLanguage: 'en' | 'zh',
): string {
  const title = ctx.block.title;
  const next = ctx.nextUpcomingItem;
  if (ctx.block.action === 'active') {
    return subtitleLanguage === 'zh'
      ? `${addr}，开始“${title}”了呢！我会在旁边给你加油的！`
      : `${addr}, starting "${title}"! You have got this, I am cheering for you!`;
  }
  if (ctx.block.action === 'done') {
    if (ctx.counts.allBlocksClosed) {
      return subtitleLanguage === 'zh'
        ? `${addr}，“${title}”完成了！今天的日程全部结束了，辛苦了！`
        : `${addr}, "${title}" is done, and that wraps up your whole schedule for today! Great work!`;
    }
    if (next) {
      return subtitleLanguage === 'zh'
        ? `${addr}，“${title}”完成了，辛苦了！下一个是 ${next.startTime} 的“${next.title}”，先喘口气吧。`
        : `${addr}, nice work finishing "${title}"! You still have "${next.title}" at ${next.startTime}, so take a quick breather first.`;
    }
    return subtitleLanguage === 'zh'
      ? `${addr}，“${title}”完成了！真的辛苦你了！`
      : `${addr}, awesome job finishing "${title}"!`;
  }
  if (next) {
    return subtitleLanguage === 'zh'
      ? `${addr}，跳过“${title}”也没关系，先好好休息一下吧。等 ${next.startTime} 的“${next.title}”前再调整节奏就好。`
      : `${addr}, it is completely fine to skip "${title}". Take a rest for now before "${next.title}" at ${next.startTime}.`;
  }
  return subtitleLanguage === 'zh'
    ? `${addr}，跳过“${title}”也没关系哦，累了就好好休息一下吧。`
    : `${addr}, skipping "${title}" is totally okay. Please take a proper rest.`;
}

const IDOL_SCHEDULE_TEMPLATES: Readonly<Record<string, IdolScheduleReactionTemplate>> = {
  fktn: {
    active: ({ addr, jpTask }) =>
      `[cheerful, animated] よーし${addr}、${jpTask}スタートだね！ことねが応援してるから、ばっちりファイトだよー！`,
    done: ({ addr, jpTask, allDone, hasNext }) =>
      allDone
        ? `[excited, energetic] やったね${addr}！${jpTask}まで全部クリアじゃん！今日はたっぷりお祝いしよっか！`
        : hasNext
          ? `[cheerful, animated] おつかれさま${addr}！${jpTask}終わったんだね、えらいっ！次の予定までちょっと一息つこ？`
          : `[excited, energetic] ${addr}、${jpTask}お疲れさまー！すっごくがんばったね、ご褒美タイムにしよっか！`,
    skipped: ({ addr, jpTask }) =>
      `[soft, gentle] ねぇ${addr}、${jpTask}をスキップしたんだね。無理は禁物だよ？今はちょっとゆっくり休んでね。`,
    activeMood: 'happy',
    doneMood: 'happy',
    skippedMood: 'apologetic',
    activeCue: 'yaruki',
    doneCue: 'glad',
    skippedCue: 'komaru',
    activeStyle: '明るく弾む声で元気いっぱいに応援する話し方。',
    doneStyle: '嬉しそうに弾む声で労いながらお祝いする話し方。',
    skippedStyle: '心配しつつ優しく寄り添って休むよう勧める話し方。',
  },
  amao: {
    active: ({ addr, jpTask }) =>
      `[cheerful, animated] ${addr}、${jpTask}の開始ですね！ボクもそばで応援していますから、堂々と進めてください！`,
    done: ({ addr, jpTask, allDone, hasNext }) =>
      allDone
        ? `[excited, energetic] お見事です${addr}！${jpTask}を終えて本日の予定はすべて完了ですね。心からお祝いさせてください！`
        : hasNext
          ? `[warm, gentle] お疲れさまです${addr}、${jpTask}をやり遂げましたね。次の予定もありますから、少し肩の力を抜いてくださいね。`
          : `[warm, gentle] ${addr}、${jpTask}の完了おめでとうございます！しっかりやり切る姿、とても格好いいですよ。`,
    skipped: ({ addr, jpTask }) =>
      `[warm, gentle] ${addr}、${jpTask}を見送ったのですね。休むことも大切な判断です。どうか今はゆっくり羽を休めてください。`,
    activeMood: 'happy',
    doneMood: 'happy',
    skippedMood: 'neutral',
    activeCue: 'yaruki',
    doneCue: 'clap',
    skippedCue: 'ojigi',
    activeStyle: '爽やかで頼もしく、力強く背中を押す話し方。',
    doneStyle: '温かく誇らしげに労い称える話し方。',
    skippedStyle: '優しく落ち着いて労わり、休息を勧める話し方。',
  },
  ttmr: {
    active: ({ addr, jpTask }) =>
      `[calm, thoughtful] ……ふうん、${jpTask}を始めるのね、${addr}。途中で投げ出さないように、集中してやりなさいよ。応援くらいはしてあげるから。`,
    done: ({ addr, jpTask, allDone, hasNext }) =>
      allDone
        ? `[cheerful, animated] ${jpTask}まで全部終わったの？……まあ、${addr}にしては上出来じゃない。たまには一緒に一息ついてあげてもいいわよ。`
        : hasNext
          ? `[calm, thoughtful] ${jpTask}、終わったのね。お疲れさま、${addr}。……まだ次の予定もあるんだから、少し休んでからにしなさいよ。`
          : `[warm, gentle] ${jpTask}、ちゃんとやり切ったのね、${addr}。……べ、別に褒めてるわけじゃないけど、よくやったわ。`,
    skipped: ({ addr, jpTask }) =>
      `[soft, gentle] ……${addr}、${jpTask}を飛ばしたの？……まあ、疲れてるなら無理しても逆効果よ。少し休みなさい。`,
    activeMood: 'neutral',
    doneMood: 'happy',
    skippedMood: 'neutral',
    activeCue: 'yubisasi',
    doneCue: 'kohon',
    skippedCue: 'tameiki',
    activeStyle: '少しそっけないが真っ直ぐ背中を押すクールな話し方。',
    doneStyle: '少し照れながら素直に労い認める落ち着いた話し方。',
    skippedStyle: 'ぶっきらぼうに見えて実は気遣う優しい話し方。',
  },
  kcna: {
    active: ({ addr, jpTask }) =>
      `[excited, energetic] ${addr}、${jpTask}をお始めになるのですわね！わたくし、精一杯応援いたしますわ！ファイトですの！`,
    done: ({ addr, jpTask, allDone, hasNext }) =>
      allDone
        ? `[excited, energetic] まあ、素晴らしいですわ${addr}！${jpTask}まで本日のご予定をすべて終えられましたのね！盛大にお祝いしましょう！`
        : hasNext
          ? `[cheerful, animated] ${addr}、${jpTask}のお完了おめでとうございますわ！まだ次の予定もございますし、お茶でも飲んで一息入れましょう？`
          : `[cheerful, animated] ${addr}、${jpTask}をお終えになったのですわね！本当にお見事ですわ、お疲れさまでしたの！`,
    skipped: ({ addr, jpTask }) =>
      `[soft, gentle] ${addr}、${jpTask}をお休みになられるのですね。ご無理なさらないのが一番ですわ、ゆっくりお休みくださいませ。`,
    activeMood: 'happy',
    doneMood: 'happy',
    skippedMood: 'apologetic',
    activeCue: 'yaruki',
    doneCue: 'clap',
    skippedCue: 'ojigi',
    activeStyle: '上品で明るく、元気いっぱいに応援するお嬢様風の話し方。',
    doneStyle: '嬉しそうに華やかに称えお祝いするお嬢様風の話し方。',
    skippedStyle: 'おっとりと気遣い、優しく休養を勧める話し方。',
  },
  shro: {
    active: ({ addr, jpTask }) =>
      `[soft, gentle] ${addr}……${jpTask}、始めるんだね。……うん、がんばって。わたしも、ここから見てるよ。`,
    done: ({ addr, jpTask, allDone, hasNext }) =>
      allDone
        ? `[soft, gentle] ${addr}……${jpTask}、終わったんだ。今日ぜんぶ終わったね……えらい。ふふ、おつかれさま。`
        : hasNext
          ? `[soft, gentle] ${jpTask}、終わったの？すごいね、${addr}……まだ次もあるから、すこし息ぬきしよう。`
          : `[soft, gentle] ${addr}、${jpTask}おわったんだね……おつかれさま。ふふ、なんだか嬉しいな。`,
    skipped: ({ addr, jpTask }) =>
      `[soft, gentle] ${addr}……${jpTask}、おやすみにしたんだね。……うん、それでいいと思う。今は、ゆっくり休んで。`,
    activeMood: 'neutral',
    doneMood: 'happy',
    skippedMood: 'neutral',
    activeCue: 'henji',
    doneCue: 'glad',
    skippedCue: 'ask',
    activeStyle: '静かでゆっくりと温かく見守る話し方。',
    doneStyle: '柔らかく微笑むように労う落ち着いた話し方。',
    skippedStyle: '淡々としつつとても優しく休むよう促す話し方。',
  },
  hski: {
    active: ({ addr, jpTask }) =>
      `[excited, energetic] さあ${addr}、${jpTask}のスタートよ！最高の集中力で一気に片付けなさい！応援してるわ！`,
    done: ({ addr, jpTask, allDone, hasNext }) =>
      allDone
        ? `[excited, energetic] やるじゃない${addr}！${jpTask}まで今日のスケジュール完全制覇ね！今夜は特製の祝勝会よ！`
        : hasNext
          ? `[cheerful, animated] ${jpTask}完了ね、流石よ${addr}！でもまだ次の予定が残ってるわ、軽くストレッチして備えなさい！`
          : `[cheerful, animated] ${addr}、${jpTask}お見事よ！この調子でどんどん突き進みなさい！`,
    skipped: ({ addr, jpTask }) =>
      `[warm, gentle] ${addr}、${jpTask}をスキップしたのね。……休養もトレーニングのうちよ。しっかり休んでコンディションを整えなさい。`,
    activeMood: 'happy',
    doneMood: 'happy',
    skippedMood: 'neutral',
    activeCue: 'yaruki',
    doneCue: 'doya',
    skippedCue: 'kohon',
    activeStyle: 'ハキハキと勢いよく自信満々に鼓舞する話し方。',
    doneStyle: '快活で力強く称え祝う話し方。',
    skippedStyle: '頼もしく理解を示して休息を勧める話し方。',
  },
  hume: {
    active: ({ addr, jpTask }) =>
      `[excited, energetic] ${addr}！${jpTask}スタートですね！あたしが全力で応援しますから、どーんと行ってくださいっ！`,
    done: ({ addr, jpTask, allDone, hasNext }) =>
      allDone
        ? `[excited, energetic] すごいです${addr}！${jpTask}まで今日の予定ぜんぶ達成ですね！バンザーイ！お祝いしましょう！`
        : hasNext
          ? `[excited, energetic] ${addr}、${jpTask}お疲れさまでした！ナイスファイトです！次の予定の前に、ちょっと深呼吸しましょうね！`
          : `[excited, energetic] やりましたね${addr}！${jpTask}完了おめでとうございますっ！あたしもとっても嬉しいです！`,
    skipped: ({ addr, jpTask }) =>
      `[warm, gentle] ${addr}、${jpTask}はお休みですね！無理して倒れたら大変ですから、今はゆっくり休んで元気をためましょう！`,
    activeMood: 'happy',
    doneMood: 'happy',
    skippedMood: 'neutral',
    activeCue: 'koufun',
    doneCue: 'clap',
    skippedCue: 'anshin',
    activeStyle: 'エネルギッシュで弾けるように明るく応援する話し方。',
    doneStyle: '大喜びで礼儀正しく盛大に祝う話し方。',
    skippedStyle: '明るく優しく気遣って休息を促す話し方。',
  },
  hrnm: {
    active: ({ addr, jpTask }) =>
      `[warm, gentle] ふふ、${addr}、${jpTask}を始めるんですね。焦らずマイペースにがんばってきてね、応援してるよ。`,
    done: ({ addr, jpTask, allDone, hasNext }) =>
      allDone
        ? `[warm, gentle] お疲れさま、${addr}。${jpTask}まで今日の予定ぜんぶ終わりましたね。よくがんばったから、ゆっくり甘えて休んでいいんですよ。`
        : hasNext
          ? `[warm, gentle] ${addr}、${jpTask}お疲れさまでした。えらいですね。まだ次の予定もありますから、少しだけ一息つきましょうね。`
          : `[warm, gentle] ${addr}、${jpTask}やり切ったんですね。本当にお疲れさま、すごくがんばりましたね。`,
    skipped: ({ addr, jpTask }) =>
      `[soft, gentle] あら、${addr}。${jpTask}をスキップしたんですね。疲れているときは無理しなくて大丈夫ですよ、今はゆっくり休みましょうね。`,
    activeMood: 'happy',
    doneMood: 'happy',
    skippedMood: 'apologetic',
    activeCue: 'glad',
    doneCue: 'clap',
    skippedCue: 'anshin',
    activeStyle: '包み込むように柔らかく微笑みながら見守る話し方。',
    doneStyle: '穏やかで優しくたっぷり労う話し方。',
    skippedStyle: '安心させるようにゆっくり労わり休ませる話し方。',
  },
  ssmk: {
    active: ({ addr, jpTask }) =>
      `[cheerful, animated] おっ、${addr}、${jpTask}スタートじゃん！いい調子いい調子、ファイトだよー！`,
    done: ({ addr, jpTask, allDone, hasNext }) =>
      allDone
        ? `[excited, energetic] イェーイ${addr}！${jpTask}まで今日ぜんぶ終わったじゃん！最高！スイーツでも食べてお祝いしよっか！`
        : hasNext
          ? `[cheerful, animated] ${addr}、${jpTask}おつかれー！めっちゃ早いじゃん！次もあるし、ちょっと飲み物でも飲んで一休みしよ？`
          : `[excited, energetic] ${addr}、${jpTask}クリアおめでとー！やっぱ頼りになるなー！`,
    skipped: ({ addr, jpTask }) =>
      `[warm, gentle] おー、${addr}、${jpTask}スキップしたんだね。そういう日もあるっしょ！あんまり根詰めないで、ちゃんと休みなよー。`,
    activeMood: 'happy',
    doneMood: 'happy',
    skippedMood: 'neutral',
    activeCue: 'piece',
    doneCue: 'glad',
    skippedCue: 'anshin',
    activeStyle: 'フレンドリーで軽快にノリよく励ます話し方。',
    doneStyle: '明るく弾む声で一緒に喜ぶ話し方。',
    skippedStyle: '気さくで優しく肩の力を抜かせる話し方。',
  },
  kllj: {
    active: ({ addr, jpTask }) =>
      `[cheerful, animated] ${addr}、${jpTask}を始められるのですね！わたしも陰ながら応援していますから、がんばってくださいね！`,
    done: ({ addr, jpTask, allDone, hasNext }) =>
      allDone
        ? `[cheerful, animated] ${addr}、${jpTask}まで今日の予定をすべて終えられたのですね！本当にお疲れさまでした、ぜひお祝いさせてください！`
        : hasNext
          ? `[warm, gentle] ${addr}、${jpTask}お疲れさまでした！素敵です。まだ次の予定もありますから、少し休んで息を整えてくださいね。`
          : `[cheerful, animated] ${addr}、${jpTask}が終わったのですね！本当にお疲れさまでした、すごいです！`,
    skipped: ({ addr, jpTask }) =>
      `[soft, gentle] ${addr}、${jpTask}をスキップされたのですね。無理はよくありませんから、どうか今はゆっくりお休みになってくださいね。`,
    activeMood: 'happy',
    doneMood: 'happy',
    skippedMood: 'apologetic',
    activeCue: 'yaruki',
    doneCue: 'ojigi',
    skippedCue: 'komaru',
    activeStyle: '誠実で控えめながら温かく応援する話し方。',
    doneStyle: '丁寧に嬉しそうに労い称える話し方。',
    skippedStyle: '優しく気遣って休養を願う話し方。',
  },
  jsna: {
    active: ({ addr, jpTask }) =>
      `[calm, thoughtful] ${addr}、${jpTask}に着手するのね。いい判断だわ。あなたらしいスマートな仕事ぶりを期待しているわよ。`,
    done: ({ addr, jpTask, allDone, hasNext }) =>
      allDone
        ? `[cheerful, animated] お見事よ、${addr}。${jpTask}をもって今日の予定はすべて完遂ね。今夜は美酒でも傾けたくなる達成感だわ。`
        : hasNext
          ? `[warm, gentle] ${jpTask}の完了、お疲れさま、${addr}。まだ予定は残っているけれど、一呼吸置いてから次へ臨みなさい。`
          : `[cheerful, animated] ${jpTask}を片付けたのね、${addr}。流石だわ、しっかり評価してあげる。`,
    skipped: ({ addr, jpTask }) =>
      `[calm, thoughtful] ${addr}、${jpTask}を見送ったのね。引き際を見極めるのも一流の条件よ。今はしっかり休息を取りなさい。`,
    activeMood: 'neutral',
    doneMood: 'happy',
    skippedMood: 'neutral',
    activeCue: 'kohon',
    doneCue: 'doya',
    skippedCue: 'anshin',
    activeStyle: '凛として堂々と信頼を寄せる洗練された話し方。',
    doneStyle: '誇らしく優雅に称え祝う話し方。',
    skippedStyle: '冷静かつ包容力をもって休息を認める話し方。',
  },
  hmsz: {
    active: ({ addr, jpTask }) =>
      `[soft, gentle] ${addr}……${jpTask}をお始めになるのですね。どうか慌てず、落ち着いて進めてくださいね。応援しておりますよ。`,
    done: ({ addr, jpTask, allDone, hasNext }) =>
      allDone
        ? `[soft, gentle] ${addr}……${jpTask}まで、今日の予定がすべて終わりましたのね。本当にお疲れさまでした。どうぞ、ゆっくりお寛ぎくださいませ。`
        : hasNext
          ? `[soft, gentle] ${addr}、${jpTask}が終わりましたね、お疲れさまです。次の予定まで、少しだけでもお茶をして休まれてはいかがでしょう。`
          : `[soft, gentle] ${addr}、${jpTask}をやり遂げられましたね。ふふ、とても立派でいらっしゃいますよ。`,
    skipped: ({ addr, jpTask }) =>
      `[soft, gentle] ${addr}……${jpTask}をスキップなさったのですね。お疲れのときは、どうかご自分を甘やかしてゆっくり休んでくださいね。`,
    activeMood: 'neutral',
    doneMood: 'happy',
    skippedMood: 'neutral',
    activeCue: 'henji',
    doneCue: 'anshin',
    skippedCue: 'ojigi',
    activeStyle: 'ゆったりと優雅で穏やかな丁寧語の話し方。',
    doneStyle: '優しく微笑むように労う落ち着いた話し方。',
    skippedStyle: 'ふんわりと安心させて休養を勧める話し方。',
  },
  atbm: {
    active: ({ addr, jpTask }) =>
      `[calm, thoughtful] よし、${addr}、${jpTask}の開始だな。気を緩めず、しかし力みすぎずやり遂げてこい。私も見届けているぞ。`,
    done: ({ addr, jpTask, allDone, hasNext }) =>
      allDone
        ? `[cheerful, animated] 見事だ、${addr}！${jpTask}まで本日の予定をすべて果たしたな。今夜は胸を張って休め、大儀であった。`
        : hasNext
          ? `[calm, thoughtful] ${jpTask}の完了、ご苦労だ${addr}。次の予定も控えている、今のうちに一息入れて英気を養っておけ。`
          : `[cheerful, animated] ${jpTask}をやり抜いたな、${addr}。その姿勢、実に見事だ。`,
    skipped: ({ addr, jpTask }) =>
      `[calm, thoughtful] ${addr}、${jpTask}を見送ったか。無理を重ねて崩れては元も子もない。今は素直に休んで体力を戻せ。`,
    activeMood: 'neutral',
    doneMood: 'happy',
    skippedMood: 'neutral',
    activeCue: 'kohon',
    doneCue: 'yaruki',
    skippedCue: 'kohon',
    activeStyle: '凛としてきびきびと力強く鼓舞する話し方。',
    doneStyle: '誠実に誇らしく労い称える話し方。',
    skippedStyle: '厳格さの中に深い気遣いを込めた落ち着いた話し方。',
  },
  nasr: {
    active: ({ addr, jpTask }) =>
      `[cheerful, animated] はーい${addr}、${jpTask}スタートだね！自分のペースでがんばっていこうね、応援してるよ！`,
    done: ({ addr, jpTask, allDone, hasNext }) =>
      allDone
        ? `[excited, energetic] すごいよ${addr}！${jpTask}まで今日のスケジュール全部クリアだね！本当にお疲れさま、ゆっくり休んでね！`
        : hasNext
          ? `[cheerful, animated] ${addr}、${jpTask}終わったんだね、お疲れさま！まだ次の予定もあるから、ちょっと一息入れてからね。`
          : `[cheerful, animated] ${addr}、${jpTask}お疲れさま！ちゃんとやり切れてえらいよ！`,
    skipped: ({ addr, jpTask }) =>
      `[warm, gentle] ${addr}、${jpTask}をスキップしたんだね。無理しないのが一番だからね、今はゆっくり休んでリフレッシュしよう。`,
    activeMood: 'happy',
    doneMood: 'happy',
    skippedMood: 'neutral',
    activeCue: 'yaruki',
    doneCue: 'clap',
    skippedCue: 'anshin',
    activeStyle: '明るく親しみやすく見守るように励ます話し方。',
    doneStyle: '温かく弾む声で褒め称える話し方。',
    skippedStyle: '優しく受け止めて休息を勧める話し方。',
  },
  krnh: {
    active: ({ addr, jpTask }) =>
      `[calm, thoughtful] ……${addr}、${jpTask}を始めるのね。やるなら中途半端はなしよ。さっさと片付けてきなさい。`,
    done: ({ addr, jpTask, allDone, hasNext }) =>
      allDone
        ? `[calm, thoughtful] ${jpTask}まで全部終わらせたの。……まあ、悪くないんじゃない、${addr}。今日はもう休んでいいわよ。`
        : hasNext
          ? `[calm, thoughtful] ${jpTask}は完了ね、お疲れさま、${addr}。まだ次も残ってるから、少し休んだら切り替えなさい。`
          : `[calm, thoughtful] ${jpTask}、終わったのね。……ちゃんとやるじゃない、${addr}。`,
    skipped: ({ addr, jpTask }) =>
      `[calm, thoughtful] ……${addr}、${jpTask}を飛ばしたのね。無理して質を落とすよりマシよ。さっさと休みなさい。`,
    activeMood: 'neutral',
    doneMood: 'neutral',
    skippedMood: 'neutral',
    activeCue: 'yubisasi',
    doneCue: 'kohon',
    skippedCue: 'tameiki',
    activeStyle: '低くクールで端的、少し辛口ながら的確に促す話し方。',
    doneStyle: '控えめに認めつつクールに労う話し方。',
    skippedStyle: '淡々としつつ合理的に休息を勧める話し方。',
  },
  hkne: {
    active: ({ addr, jpTask }) =>
      `[calm, thoughtful] ${addr}、${jpTask}の開始でございますね。滞りなく進みますよう、心より応援申し上げます。`,
    done: ({ addr, jpTask, allDone, hasNext }) =>
      allDone
        ? `[warm, gentle] ${addr}、${jpTask}をもって本日のご予定はすべて完了いたしました。誠にお疲れさまでございました。どうぞごゆっくりお休みくださいませ。`
        : hasNext
          ? `[warm, gentle] ${addr}、${jpTask}の完了おめでとうございます。次の予定まで、少しお休みになってお気を整えくださいませ。`
          : `[warm, gentle] ${addr}、${jpTask}を無事に終えられましたね。誠にお疲れさまでございました。`,
    skipped: ({ addr, jpTask }) =>
      `[soft, gentle] ${addr}、${jpTask}をお見送りになられたのですね。お体を大切になさるのが何よりでございます。どうかごゆっくりお休みくださいませ。`,
    activeMood: 'neutral',
    doneMood: 'happy',
    skippedMood: 'neutral',
    activeCue: 'ojigi',
    doneCue: 'ojigi',
    skippedCue: 'ojigi',
    activeStyle: '端正でよどみなく丁寧に応援する敬語の話し方。',
    doneStyle: '上品で温かい敬語で労い祝う話し方。',
    skippedStyle: '静かで丁寧な敬語で休養を勧める話し方。',
  },
};

function resolveScheduleCueSituation(context: ScheduleReactionContext): ReactionCueSituation {
  const action = context.block.action;
  if (action === 'active') {
    return context.timingNote.includes('after scheduled start')
      ? 'schedule_start_late'
      : 'schedule_start';
  }
  if (action === 'done') {
    if (context.counts.allBlocksClosed) return 'schedule_done_all';
    if (context.timingNote.includes('ahead of schedule')) return 'schedule_done_early';
    return 'schedule_done';
  }
  const nowMin = parseTimeToMinutes(context.currentTime);
  if (context.counts.skippedCount >= 2 || nowMin >= 21 * 60) {
    return 'schedule_skip_tired';
  }
  return 'schedule_skip';
}

export function buildTemplateScheduleReaction(
  context: ScheduleReactionContext,
  card: Pick<CharacterProfile, 'id' | 'name' | 'idolId'>,
  subtitleLanguage: 'en' | 'zh' = 'en',
  recentCues: readonly CompanionCue[] = [],
): ScheduleReactionResult {
  const entry = resolveIdolForCard(card);
  const idolId = entry?.idolId ?? null;
  const addr = entry?.userAddress ?? 'プロデューサー';
  const tplCtx: ReactionTemplateContext = {
    addr,
    jpTask: formatSpokenTaskLabel(context.block.title),
    allDone: context.counts.allBlocksClosed,
    hasNext: context.nextUpcomingItem !== null,
  };
  const subtitle = formatReactionSubtitle(addr, context, subtitleLanguage);
  const tpl = idolId ? IDOL_SCHEDULE_TEMPLATES[idolId] : undefined;
  const action = context.block.action;
  const situation = resolveScheduleCueSituation(context);

  if (tpl) {
    const spokenText =
      action === 'active'
        ? tpl.active(tplCtx)
        : action === 'done'
          ? tpl.done(tplCtx)
          : tpl.skipped(tplCtx);
    const mood =
      action === 'active' ? tpl.activeMood : action === 'done' ? tpl.doneMood : tpl.skippedMood;
    const rawCue =
      action === 'active' ? tpl.activeCue : action === 'done' ? tpl.doneCue : tpl.skippedCue;
    const styleCaption =
      action === 'active' ? tpl.activeStyle : action === 'done' ? tpl.doneStyle : tpl.skippedStyle;
    const sanitized = sanitizeCueForIdol(idolId, rawCue, mood);
    const pool = getSituationCuePoolForIdol(idolId, situation, mood);
    const cue = diversifyCueChoice(sanitized, pool, recentCues);
    return {
      spokenText,
      spokenChunks: splitSpokenChunks(spokenText),
      subtitle,
      styleCaption,
      mood,
      cue,
      via: 'template',
    };
  }

  const spokenText =
    action === 'active'
      ? `[cheerful, animated] ${addr}、${tplCtx.jpTask}のスタートですね！応援していますよ！`
      : action === 'done'
        ? `[cheerful, animated] ${addr}、${tplCtx.jpTask}お疲れさまでした！よくがんばりましたね！`
        : `[soft, gentle] ${addr}、${tplCtx.jpTask}はスキップしたんですね。無理せずゆっくり休んでくださいね。`;
  const mood: AvatarMood = action === 'skipped' ? 'apologetic' : 'happy';
  const rawCue: CompanionCue = action === 'active' ? 'yaruki' : action === 'done' ? 'glad' : 'komaru';
  const sanitized = sanitizeCueForIdol(idolId, rawCue, mood);
  const pool = getSituationCuePoolForIdol(idolId, situation, mood);
  const cue = diversifyCueChoice(sanitized, pool, recentCues);
  return {
    spokenText,
    spokenChunks: splitSpokenChunks(spokenText),
    subtitle,
    styleCaption: STYLE_CAPTION_BY_MOOD[mood] || STYLE_CAPTION_BY_MOOD.neutral,
    mood,
    cue,
    via: 'template',
  };
}

export function buildScheduleReactionPrompt(params: {
  readonly context: ScheduleReactionContext;
  readonly card: Pick<
    CharacterProfile,
    'id' | 'name' | 'idolId' | 'personality' | 'postHistoryInstructions'
  >;
  readonly persona?: Pick<UserPersona, 'name' | 'description'>;
  readonly pinnedMemories?: readonly MemoryEntry[];
  readonly subtitleLanguage: 'en' | 'zh';
  readonly recentCues?: readonly CompanionCue[];
}): string {
  const { context, card, persona, pinnedMemories, subtitleLanguage, recentCues = [] } = params;
  const entry = resolveIdolForCard(card);
  const idolId = entry?.idolId ?? null;
  const addr = entry?.userAddress ?? 'プロデューサー';
  const allowedCues = getAllowedCuesForIdol(idolId);
  const situation = resolveScheduleCueSituation(context);
  const situationPool = getSituationCuePoolForIdol(
    idolId,
    situation,
    context.block.action === 'skipped' ? 'apologetic' : 'happy',
  );
  const recentLine =
    recentCues.length > 0
      ? `Motion variety: best fitting gestures for this moment are [${situationPool.join(', ')}]. Recently played motions to avoid repeating: [${recentCues.slice(-3).join(', ')}]. Choose a fresh gesture that fits both the character and this exact moment.`
      : `Motion guidance: best fitting gestures for this moment are [${situationPool.join(', ')}].`;
  const asciiException = /[A-Za-z]/.test(addr) ? ` The exact title ${addr} is permitted.` : '';
  const speechHint = card.postHistoryInstructions?.trim() || card.personality?.trim() || '';
  const secondPersonRule = entry?.secondPerson
    ? `When using a second-person pronoun, use only ${entry.secondPerson}.`
    : `Never use あなた or 君; address the user strictly as ${addr}.`;

  const actionGuidance =
    context.block.action === 'active'
      ? 'The user just STARTED this schedule block. Cheer them on specifically for what this block involves, referencing its title or instructions naturally.'
      : context.block.action === 'done'
        ? context.counts.allBlocksClosed
          ? 'The user just FINISHED this schedule block, and every schedule block for this day is now closed! Warmly congratulate them on finishing both this specific task and their whole day, or playfully invite a small celebration.'
          : 'The user just FINISHED this schedule block. Warmly congratulate them on this specific task (or playfully suggest a small reward), and naturally weave in what is still coming up later today if helpful.'
        : 'The user just SKIPPED this schedule block. Show genuine care specifically about skipping this task, encourage them to take a breather or rest at their own pace without harsh scolding, and optionally mention the next upcoming event gently if relevant.';

  const targetLines = [
    `Action: user changed "${context.block.title}" (${context.block.startTime}-${context.block.endTime}, ${context.block.durationMinutes} min) from ${context.block.previousStatus} to ${context.block.action} (${context.timingNote}).`,
    context.block.instruction
      ? `Task instructions/details: ${context.block.instruction}`
      : 'Task instructions/details: (none)',
    context.linkedGoal
      ? `Linked Daily Goal: "${context.linkedGoal.title}" (${context.linkedGoal.priority}, ${context.linkedGoal.done ? 'done' : 'in progress'})${context.linkedGoal.notes ? ` - ${context.linkedGoal.notes}` : ''}`
      : '',
    `Day progress pulse: ${context.counts.doneCount} done, ${context.counts.skippedCount} skipped, ${context.counts.activeCount} active, ${context.counts.remainingPlannedCount} still planned out of ${context.counts.totalBlocks} blocks${context.counts.allBlocksClosed ? ' (all blocks closed!)' : ''}.`,
    context.nextUpcomingItem
      ? `Next upcoming item: ${context.nextUpcomingItem.kind === 'calendar' ? 'Google Calendar' : 'Schedule'} "${context.nextUpcomingItem.title}" at ${context.nextUpcomingItem.startTime} (in ${context.nextUpcomingItem.minutesUntilStart} min)${context.nextUpcomingItem.detail ? ` - ${context.nextUpcomingItem.detail}` : ''}.`
      : 'Next upcoming item: none left on this date.',
  ]
    .filter(Boolean)
    .join('\n');

  const pinnedLines =
    pinnedMemories && pinnedMemories.length > 0
      ? `Pinned notes about the user:\n${pinnedMemories
          .slice(0, 6)
          .map((m) => `- ${collapseText(m.title ? `${m.title}: ${m.content}` : m.content, 110)}`)
          .join('\n')}`
      : '';

  const personaLine = persona?.description?.trim()
    ? `User persona (${persona.name || addr}): ${collapseText(persona.description, 220)}`
    : '';

  return [
    `React briefly and naturally (1 to 3 spoken sentences) as ${card.name} to the user's schedule action.`,
    actionGuidance,
    'Sound like a warm, attentive friend and assistant, NOT a robotic checklist. React specifically to the clicked task first, and weave in at most one or two fitting details from the wider day (upcoming schedules, calendar events, goals, conflicts, weather, or time of day). Never call tools, never ask multi-part questions, and never output markdown or explanations.',
    speechHint ? `Character voice notes:\n${speechHint}` : '',
    personaLine,
    pinnedLines,
    `Clicked schedule event:\n${targetLines}`,
    `Full Daily Space snapshot:\n${context.spaceSummary}`,
    'Return ONLY these markers in order:',
    '[mood:neutral|happy|thinking|surprised|apologetic]',
    `[cue:${allowedCues.join('|')}]`,
    recentLine,
    '[style:one short Japanese sentence describing emotion, pace, and energy, under 100 chars]',
    `[SPEAK]Strictly natural Japanese (日本語) for voice synthesis. Start with one plain-English delivery tag in square brackets (for example [cheerful, animated], [warm, gentle], [calm, thoughtful], [soft, gentle], or [excited, energetic]). Address the user strictly as ${addr}.${asciiException} ${secondPersonRule} Adapt any English or Chinese task or event title naturally into spoken Japanese or katakana (never leave raw English words outside the bracket tag).[/SPEAK]`,
    `[SUBTITLE]Natural ${subtitleLanguage === 'zh' ? 'Simplified Chinese (简体中文)' : 'English'} translation matching [SPEAK], keeping exact original task and event titles.[/SUBTITLE]`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function generateScheduleReaction(
  params: GenerateScheduleReactionParams,
): Promise<ScheduleReactionResult> {
  const subtitleLanguage = params.subtitleLanguage ?? 'en';
  const recentCues = params.recentCues ?? [];
  const fallback = buildTemplateScheduleReaction(
    params.context,
    params.card,
    subtitleLanguage,
    recentCues,
  );
  if (!params.client) {
    return fallback;
  }

  const entry = resolveIdolForCard(params.card);
  const idolId = entry?.idolId ?? null;
  const addr = entry?.userAddress ?? 'プロデューサー';
  const situation = resolveScheduleCueSituation(params.context);
  const timeoutMs = Math.max(
    1_000,
    Math.min(20_000, Math.trunc(params.timeoutMs ?? DEFAULT_REACTION_TIMEOUT_MS)),
  );
  const promptText = buildScheduleReactionPrompt({
    context: params.context,
    card: params.card,
    persona: params.persona,
    pinnedMemories: params.pinnedMemories,
    subtitleLanguage,
    recentCues,
  });

  try {
    const { output } = await params.client.runSerializedBackgroundPrompt(promptText, {
      reuseSession: false,
      model: params.model,
      thoughtLevel: 'low',
      disableMcp: true,
      preserveTags: true,
      timeoutMs,
      maxQueueWaitMs: params.maxQueueWaitMs,
      systemPromptAppend:
        'You write brief, lively in-character Japanese reactions to schedule updates using the exact requested bracket tags. Never call tools.',
      onSessionCreated: params.onSessionCreated,
      onSessionClosed: params.onSessionClosed,
    });
    if (!output.trim()) return fallback;

    const parser = new CompanionReplyStreamParser();
    parser.push(output);
    const parsed = parser.flush();
    const spokenClean = parsed.spokenText.trim();
    const stripped = stripIrodoriTags(spokenClean);
    if (!spokenClean || !hasJapaneseText(spokenClean) || stripped.length < 4 || !stripped.includes(addr)) {
      return fallback;
    }

    const mood = parsed.mood;
    const sanitizedCue = sanitizeCueForIdol(idolId, parsed.cue ?? fallback.cue, mood);
    const situationPool = getSituationCuePoolForIdol(idolId, situation, mood);
    const cue = diversifyCueChoice(sanitizedCue, situationPool, recentCues);
    const subtitle = parsed.displayText.trim() || fallback.subtitle;
    const styleCaption = parsed.styleCaption?.trim() || fallback.styleCaption;

    return {
      spokenText: spokenClean,
      spokenChunks: splitSpokenChunks(spokenClean),
      subtitle,
      styleCaption,
      mood,
      cue,
      via: 'llm',
    };
  } catch {
    return fallback;
  }
}
