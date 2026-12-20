import {
  formatLocalDate,
  formatLocalHHmm,
  formatTemperature,
  parseTimeToMinutes,
  type CalendarEventItem,
  type DailyGoal,
  type GoalPriority,
  type GoalStatus,
  type SpaceSnapshot,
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
  type GoalReactionAction,
  type MemoryEntry,
  type ReactionCueSituation,
  type UserPersona,
} from '@antigravity-space/shared';
import { STYLE_CAPTION_BY_MOOD } from '../acp/prompts.js';
import { resolveIdolForCard, type BackgroundPromptRunner } from './reminderSpeech.js';
import type { NextUpcomingSpaceItem } from './scheduleReaction.js';

export interface GoalReactionContext {
  readonly date: string;
  readonly todayDate: string;
  readonly currentTime: string;
  readonly timezone: string;
  readonly weekday: string;
  readonly goal: {
    readonly id: string;
    readonly title: string;
    readonly priority: GoalPriority;
    readonly targetDate: string | null;
    readonly notes: string;
    readonly previousStatus: GoalStatus;
    readonly action: GoalReactionAction;
  };
  readonly linkedBlockTitles: readonly string[];
  readonly counts: {
    readonly totalGoals: number;
    readonly activeCount: number;
    readonly futureCount: number;
    readonly doneCount: number;
    readonly allActiveCleared: boolean;
  };
  readonly topRemainingActiveGoals: readonly {
    readonly title: string;
    readonly priority: GoalPriority;
    readonly targetDate: string | null;
  }[];
  readonly nextUpcomingItem: NextUpcomingSpaceItem | null;
  readonly spaceSummary: string;
}

export interface GoalReactionResult {
  readonly spokenText: string;
  readonly spokenChunks: readonly string[];
  readonly subtitle: string;
  readonly styleCaption: string;
  readonly mood: AvatarMood;
  readonly cue: CompanionCue;
  readonly via: 'llm' | 'template';
}

export interface GenerateGoalReactionParams {
  readonly context: GoalReactionContext;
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

const DEFAULT_GOAL_REACTION_TIMEOUT_MS = 10_000;
const MAX_TARGET_NOTES_CHARS = 600;
const MAX_OTHER_NOTES_CHARS = 90;
const MAX_SPACE_SUMMARY_CHARS = 2_800;

const PRIORITY_RANK: Readonly<Record<GoalPriority, number>> = {
  high: 0,
  medium: 1,
  low: 2,
};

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
  now: Date,
): NextUpcomingSpaceItem | null {
  const tz = snapshot.settings.timezone;
  const nowMin = parseTimeToMinutes(snapshot.nowAndNext.currentTime);
  const candidates: NextUpcomingSpaceItem[] = [];

  for (const block of snapshot.plan.blocks) {
    if (block.status !== 'planned') continue;
    const startMin = parseTimeToMinutes(block.startTime);
    const diff = startMin - nowMin;
    if (diff < 0) continue;
    candidates.push({
      kind: 'schedule',
      title: block.title.trim() || 'Scheduled task',
      startTime: block.startTime,
      minutesUntilStart: diff,
      detail: collapseText(block.instruction, 80),
    });
  }

  for (const event of snapshot.plan.calendarEvents) {
    if (event.allDay) continue;
    const startDate = new Date(event.startIso);
    if (Number.isNaN(startDate.getTime())) continue;
    if (formatLocalDate(startDate, tz) !== snapshot.date) continue;
    const diffMin = Math.round((startDate.getTime() - now.getTime()) / 60_000);
    if (diffMin < 0) continue;
    candidates.push({
      kind: 'calendar',
      title: event.summary.trim() || 'Calendar event',
      startTime: formatLocalHHmm(startDate, tz),
      minutesUntilStart: diffMin,
      detail: collapseText(event.location, 60),
    });
  }

  candidates.sort((a, b) => a.minutesUntilStart - b.minutesUntilStart);
  return candidates[0] ?? null;
}

function buildGoalSpaceSummary(
  snapshot: SpaceSnapshot,
  clickedGoalId: string,
  action: GoalReactionAction,
  weekday: string,
): string {
  const { date, todayDate, settings, plan, nowAndNext, conflicts } = snapshot;
  const tz = settings.timezone;
  const allGoals = snapshot.goals ?? plan.goals;
  const dayLabel = `${date}${weekday ? ` (${weekday})` : ''}${date === todayDate ? ' [today]' : ''}`;
  const lines: string[] = [`Time: ${dayLabel}, ${nowAndNext.currentTime} ${tz}`];

  if (snapshot.weather) {
    const w = snapshot.weather;
    const temp = formatTemperature(w.temperatureC, settings.tempUnit);
    const high = formatTemperature(w.highC, settings.tempUnit);
    const low = formatTemperature(w.lowC, settings.tempUnit);
    lines.push(`Weather: ${w.locationName}, ${temp}, ${w.conditionLabel} (H ${high} / L ${low})`);
  }

  const activeGoals = allGoals.filter((g) => g.status === 'active');
  const futureGoals = allGoals.filter((g) => g.status === 'future');
  const doneGoals = allGoals.filter((g) => g.status === 'done');

  const formatGoal = (g: DailyGoal): string => {
    const isTarget = g.id === clickedGoalId;
    const marker =
      isTarget
        ? action === 'goal_done'
          ? ' <-- JUST COMPLETED'
          : ' <-- PUSHED TO FUTURE'
        : '';
    const target = g.targetDate ? `, target ${g.targetDate}` : '';
    const notes = collapseText(g.notes, isTarget ? MAX_TARGET_NOTES_CHARS : MAX_OTHER_NOTES_CHARS);
    return `- [${g.status}] ${g.title} (${g.priority}${target})${marker}${notes ? ` - ${notes}` : ''}`;
  };

  lines.push(
    `Goals (${activeGoals.length} active, ${futureGoals.length} future, ${doneGoals.length} done):`,
  );
  for (const g of activeGoals.slice(0, 10)) lines.push(formatGoal(g));
  for (const g of futureGoals.slice(0, 6)) lines.push(formatGoal(g));
  const targetDone = doneGoals.find((g) => g.id === clickedGoalId);
  if (targetDone) lines.push(formatGoal(targetDone));
  for (const g of doneGoals.filter((d) => d.id !== clickedGoalId).slice(-4)) {
    lines.push(formatGoal(g));
  }

  if (plan.blocks.length > 0) {
    lines.push(`Schedule Blocks (${plan.blocks.length}):`);
    for (const b of plan.blocks) {
      const instr = collapseText(b.instruction, 80);
      lines.push(`- ${b.startTime}-${b.endTime} [${b.status}] ${b.title}${instr ? ` | ${instr}` : ''}`);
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
    lines.push(`Conflicts: ${conflicts.length} overlap(s) today.`);
  }

  const joined = lines.join('\n');
  if (joined.length <= MAX_SPACE_SUMMARY_CHARS) return joined;
  return `${joined.slice(0, MAX_SPACE_SUMMARY_CHARS - 1).trimEnd()}…`;
}

export function buildGoalReactionContext(params: {
  readonly snapshot: SpaceSnapshot;
  readonly goalId: string;
  readonly previousStatus: GoalStatus;
  readonly action: GoalReactionAction;
  readonly now?: Date;
}): GoalReactionContext | null {
  const { snapshot, goalId, previousStatus, action } = params;
  const allGoals = snapshot.goals ?? snapshot.plan.goals;
  const goal = allGoals.find((g) => g.id === goalId);
  if (!goal) return null;

  const now = params.now ?? new Date();
  const tz = snapshot.settings.timezone;
  const weekday = getWeekdayLabel(now, tz);

  let activeCount = 0;
  let futureCount = 0;
  let doneCount = 0;
  const remainingActive: DailyGoal[] = [];
  for (const g of allGoals) {
    if (g.status === 'active') {
      activeCount += 1;
      if (g.id !== goalId) remainingActive.push(g);
    } else if (g.status === 'future') {
      futureCount += 1;
    } else {
      doneCount += 1;
    }
  }
  remainingActive.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);

  const linkedBlockTitles = snapshot.plan.blocks
    .filter((b) => b.goalId === goalId)
    .map((b) => b.title.trim())
    .filter(Boolean);

  return {
    date: snapshot.date,
    todayDate: snapshot.todayDate,
    currentTime: snapshot.nowAndNext.currentTime,
    timezone: tz,
    weekday,
    goal: {
      id: goal.id,
      title: goal.title.trim() || 'Goal',
      priority: goal.priority,
      targetDate: goal.targetDate ?? null,
      notes: collapseText(goal.notes, MAX_TARGET_NOTES_CHARS),
      previousStatus,
      action,
    },
    linkedBlockTitles,
    counts: {
      totalGoals: allGoals.length,
      activeCount,
      futureCount,
      doneCount,
      allActiveCleared: activeCount === 0,
    },
    topRemainingActiveGoals: remainingActive.slice(0, 3).map((g) => ({
      title: g.title,
      priority: g.priority,
      targetDate: g.targetDate ?? null,
    })),
    nextUpcomingItem: findNextUpcomingItem(snapshot, now),
    spaceSummary: buildGoalSpaceSummary(snapshot, goal.id, action, weekday),
  };
}

interface GoalTemplateContext {
  readonly addr: string;
  readonly jpGoal: string;
  readonly allCleared: boolean;
  readonly hasMoreActive: boolean;
}

interface IdolGoalReactionTemplate {
  readonly done: (ctx: GoalTemplateContext) => string;
  readonly future: (ctx: GoalTemplateContext) => string;
  readonly doneCue: CompanionCue;
  readonly futureCue: CompanionCue;
  readonly doneMood: AvatarMood;
  readonly futureMood: AvatarMood;
  readonly doneStyle: string;
  readonly futureStyle: string;
}

function formatSpokenGoalLabel(title: string): string {
  const clean = title.trim();
  if (clean && hasJapaneseText(clean) && !/[A-Za-z]{2,}/.test(clean)) {
    return `「${clean}」`;
  }
  return 'この目標';
}

function formatGoalSubtitle(
  addr: string,
  ctx: GoalReactionContext,
  subtitleLanguage: 'en' | 'zh',
): string {
  const title = ctx.goal.title;
  const nextGoal = ctx.topRemainingActiveGoals[0];
  if (ctx.goal.action === 'goal_done') {
    if (ctx.counts.allActiveCleared) {
      return subtitleLanguage === 'zh'
        ? `${addr}，太棒了！“${title}”达成，现在所有进行中的目标都全部完成了！好好庆祝一下吧！`
        : `${addr}, congratulations! "${title}" is done, and you just cleared every active goal! Time to celebrate!`;
    }
    if (nextGoal) {
      return subtitleLanguage === 'zh'
        ? `${addr}，恭喜完成“${title}”！庆祝一下再慢慢推进下一个“${nextGoal.title}”吧！`
        : `${addr}, huge congrats on finishing "${title}"! Take a moment to celebrate before tackling "${nextGoal.title}" next!`;
    }
    return subtitleLanguage === 'zh'
      ? `${addr}，恭喜你完成了“${title}”！真的超厉害的！`
      : `${addr}, congratulations on accomplishing "${title}"! Amazing work!`;
  }
  if (nextGoal) {
    return subtitleLanguage === 'zh'
      ? `${addr}，我已经把“${title}”先存到未来目标里了，随时都能再捡回来。先专心看“${nextGoal.title}”就好！`
      : `${addr}, "${title}" is safely saved in Future whenever you are ready. Focus on "${nextGoal.title}" at your own pace.`;
  }
  return subtitleLanguage === 'zh'
    ? `${addr}，“${title}”已经先放进未来目标保存好了，等准备好的时候再一起开始吧。`
    : `${addr}, "${title}" is tucked safely in Future for later. Pick it back up whenever the timing feels right.`;
}

const IDOL_GOAL_TEMPLATES: Readonly<Record<string, IdolGoalReactionTemplate>> = {
  fktn: {
    done: ({ addr, jpGoal, allCleared }) =>
      allCleared
        ? `[excited, energetic] やったーーーっ！${addr}、${jpGoal}達成おめでとう！！進行中の目標ぜーんぶクリアじゃん！今日は最高のお祝いパーティーしよっか！！`
        : `[excited, energetic] おめでとう${addr}！！${jpGoal}をついにやり切ったんだね、すっごいよ！まずは思いっきり乾杯してお祝いしよっ！`,
    future: ({ addr, jpGoal }) =>
      `[warm, gentle] おっけー${addr}、${jpGoal}は未来リストに大事にしまっておいたよ！いつでも戻せるから、今は焦らなくて大丈夫だからね。`,
    doneCue: 'clap',
    futureCue: 'anshin',
    doneMood: 'happy',
    futureMood: 'neutral',
    doneStyle: '嬉しさいっぱいに弾んで盛大にお祝いする話し方。',
    futureStyle: '安心させるように明るく優しく寄り添う話し方。',
  },
  amao: {
    done: ({ addr, jpGoal, allCleared }) =>
      allCleared
        ? `[excited, energetic] お見事です、${addr}！${jpGoal}を達成して、進行中の目標をすべて制覇されましたね！心から盛大な拍手を贈ります！`
        : `[cheerful, animated] ${addr}、${jpGoal}の達成おめでとうございます！努力が実を結びましたね、誇らしいです！少しお祝いしましょう！`,
    future: ({ addr, jpGoal }) =>
      `[warm, gentle] 承知しました${addr}。${jpGoal}は未来の目標として大切に控えておきますね。好機が来たらまた堂々と挑みましょう。`,
    doneCue: 'clap',
    futureCue: 'ojigi',
    doneMood: 'happy',
    futureMood: 'neutral',
    doneStyle: '誇らしげに堂々と称え、温かくお祝いする話し方。',
    futureStyle: '落ち着いて頼もしく受け止める話し方。',
  },
  ttmr: {
    done: ({ addr, jpGoal, allCleared }) =>
      allCleared
        ? `[excited, energetic] ちょっと${addr}、${jpGoal}まで全部達成したの！？……っ、本当にやり切るなんて見直したわ。今日は特別に、盛大にお祝いしてあげる！`
        : `[cheerful, animated] ${jpGoal}、ついに達成したのね、${addr}。……お疲れさま。本当にすごいわよ、少しは誇っていいんじゃない？`,
    future: ({ addr, jpGoal }) =>
      `[calm, thoughtful] ${jpGoal}は未来に回したのね、${addr}。……別に逃げたわけじゃないし、ちゃんと残ってるわ。準備ができたらまたやりなさいよ。`,
    doneCue: 'glad',
    futureCue: 'kohon',
    doneMood: 'happy',
    futureMood: 'neutral',
    doneStyle: '少し照れつつ心から嬉しそうに称える話し方。',
    futureStyle: 'ぶっきらぼうだが安心させる優しい話し方。',
  },
  kcna: {
    done: ({ addr, jpGoal, allCleared }) =>
      allCleared
        ? `[excited, energetic] わああっ！${addr}、${jpGoal}も達成で目標が全部ぴかぴかですわ！！おめでとうございます、今すぐお祝いのお茶会を開きましょうっ！`
        : `[excited, energetic] ${addr}！${jpGoal}のご達成、誠におめでとうございますわ！！ぱちぱちぱちっ、とっても素敵ですわー！`,
    future: ({ addr, jpGoal }) =>
      `[warm, gentle] ${addr}、${jpGoal}は未来の宝箱にそっとしまっておきますわね！いつでも取り出せますから、ご安心くださいませ！`,
    doneCue: 'clap',
    futureCue: 'ojigi',
    doneMood: 'happy',
    futureMood: 'neutral',
    doneStyle: 'お嬢様らしく弾んで盛大に祝福する話し方。',
    futureStyle: 'ふんわり上品に安心させる話し方。',
  },
  shro: {
    done: ({ addr, jpGoal, allCleared }) =>
      allCleared
        ? `[warm, gentle] ……すごい、${addr}。${jpGoal}まで全部、達成しちゃったんだね。ふふっ、おめでとう。なんだか胸があったかいな……一緒に祝おう？`
        : `[cheerful, animated] おめでとう、${addr}。${jpGoal}をやり遂げたんだね。……拍手、ぱちぱち。とっても素敵だよ。`,
    future: ({ addr, jpGoal }) =>
      `[soft, gentle] ふふ、${jpGoal}は未来へお引っ越しだね、${addr}。ずっとそこに居てくれるから、急がなくていいよ。`,
    doneCue: 'clap',
    futureCue: 'anshin',
    doneMood: 'happy',
    futureMood: 'neutral',
    doneStyle: '静かに微笑みながら心から祝福する柔らかい話し方。',
    futureStyle: '穏やかでゆったり安心させる話し方。',
  },
  hski: {
    done: ({ addr, jpGoal, allCleared }) =>
      allCleared
        ? `[excited, energetic] さすがね${addr}！！${jpGoal}まで全目標を完全制覇よ！完璧な勝利じゃない！今日は思い切り祝勝会をしましょう！`
        : `[excited, energetic] やったわね${addr}！${jpGoal}達成おめでとう！その調子で突き進むのもいいけど、まずはこの勝利をしっかり噛み締めなさい！`,
    future: ({ addr, jpGoal }) =>
      `[calm, thoughtful] ${addr}、${jpGoal}は戦略的に未来へ温存するのね。賢明な判断よ、優先順位を守って進めましょう！`,
    doneCue: 'doya',
    futureCue: 'yubisasi',
    doneMood: 'happy',
    futureMood: 'neutral',
    doneStyle: '自信満々に力強く勝利を称える話し方。',
    futureStyle: '戦略的で前向きに背中を押す話し方。',
  },
  hume: {
    done: ({ addr, jpGoal, allCleared }) =>
      allCleared
        ? `[excited, energetic] うおおおっ！！${addr}、${jpGoal}達成で目標ぜんぶ制覇だよーっ！！すっごいすっごいっ！バンザーイってお祝いしよう！！`
        : `[excited, energetic] やったぁーっ！${addr}、${jpGoal}クリアおめでとう！！全力で拍手送っちゃうぞっ、ぱちぱちぱちー！`,
    future: ({ addr, jpGoal }) =>
      `[cheerful, animated] 了解だよ${addr}！${jpGoal}は未来の枠にしっかりキープだね！パワー貯めてからまた一緒に挑戦しようっ！`,
    doneCue: 'clap',
    futureCue: 'yaruki',
    doneMood: 'happy',
    futureMood: 'neutral',
    doneStyle: '元気いっぱいに飛び跳ねるように祝福する話し方。',
    futureStyle: '前向きに元気に受け止める話し方。',
  },
  hrnm: {
    done: ({ addr, jpGoal, allCleared }) =>
      allCleared
        ? `[warm, gentle] おめでとう、${addr}。${jpGoal}まで全部の目標を叶えたのね……本当によく頑張ったわ。今日はとびっきりのご褒美でお祝いしましょうね。`
        : `[warm, gentle] ${addr}、${jpGoal}の達成おめでとう！ぱちぱち……ずっと頑張っていたのを見ていたから、私もとっても嬉しいわ。`,
    future: ({ addr, jpGoal }) =>
      `[soft, gentle] いいのよ、${addr}。${jpGoal}は未来の棚にそっと預けておきましょうね。必要なときにいつでも迎えに行けるから大丈夫よ。`,
    doneCue: 'clap',
    futureCue: 'anshin',
    doneMood: 'happy',
    futureMood: 'neutral',
    doneStyle: 'お姉さんらしく優しく包み込むように祝福する話し方。',
    futureStyle: '穏やかで温かく寄り添う話し方。',
  },
  ssmk: {
    done: ({ addr, jpGoal, allCleared }) =>
      allCleared
        ? `[excited, energetic] マジ！？${addr}、${jpGoal}まで全部クリアじゃん！！超すごいんだけどーっ！お祝い確定ね、なにか美味しいもの食べよっか！`
        : `[excited, energetic] イェーイ！${addr}、${jpGoal}達成おめでとうーっ！めっちゃ頑張ったじゃん、テンション上がるー！`,
    future: ({ addr, jpGoal }) =>
      `[cheerful, animated] おっけー${addr}、${jpGoal}は未来行きにキープしとこー！ちゃんと残ってるし、気が向いたタイミングでまたやればいいっしょ！`,
    doneCue: 'piece',
    futureCue: 'tanoshimu',
    doneMood: 'happy',
    futureMood: 'neutral',
    doneStyle: 'ギャルっぽく明るくノリノリでお祝いする話し方。',
    futureStyle: '気楽にポジティブに受け止める話し方。',
  },
  kllj: {
    done: ({ addr, jpGoal, allCleared }) =>
      allCleared
        ? `[excited, energetic] すごいです、${addr}！！${jpGoal}まで、進行中の目標を全部達成されたんですね！本当におめでとうございます、盛大にお祝いしましょう！`
        : `[excited, energetic] ${addr}、${jpGoal}の達成おめでとうございます！努力が形になって、わたしもすごく嬉しいですっ！`,
    future: ({ addr, jpGoal }) =>
      `[warm, gentle] はい、${addr}。${jpGoal}は未来の目標として大切に置いておきますね。いつでも再開できますから、ご自身のペースで大丈夫ですよ。`,
    doneCue: 'clap',
    futureCue: 'ojigi',
    doneMood: 'happy',
    futureMood: 'neutral',
    doneStyle: '素直に目を輝かせて心から祝福する話し方。',
    futureStyle: '丁寧で温かく寄り添う話し方。',
  },
  jsna: {
    done: ({ addr, jpGoal, allCleared }) =>
      allCleared
        ? `[excited, energetic] 素晴らしいわ、${addr}。${jpGoal}をもって全ての目標を完遂するとは……まさに一番星の輝きね。盛大に祝福しましょう！`
        : `[warm, gentle] ${addr}、${jpGoal}の達成おめでとう。見事な成果よ、この輝きにふさわしい拍手を贈るわ。`,
    future: ({ addr, jpGoal }) =>
      `[calm, thoughtful] ${jpGoal}は未来へ見据えておくのね、${addr}。長い目で見定めるのも一流の証よ。機が熟すのを待ちましょう。`,
    doneCue: 'clap',
    futureCue: 'kohon',
    doneMood: 'happy',
    futureMood: 'neutral',
    doneStyle: '凛として優雅に、気品ある祝福を贈る話し方。',
    futureStyle: '落ち着いて視野広く肯定する話し方。',
  },
  hmsz: {
    done: ({ addr, jpGoal, allCleared }) =>
      allCleared
        ? `[warm, gentle] わあ……${addr}、${jpGoal}まで全部達成してしまったのですね。本当におめでとうございます……今夜はゆっくりお祝いしましょうね。`
        : `[warm, gentle] おめでとうございます、${addr}。${jpGoal}をしっかりやり遂げられましたね……ぱちぱち、とても立派ですよ。`,
    future: ({ addr, jpGoal }) =>
      `[soft, gentle] ふふ、${jpGoal}は未来へお預けですね、${addr}。ずっと待っていてくれますから、今はのんびりいきましょうね。`,
    doneCue: 'clap',
    futureCue: 'anshin',
    doneMood: 'happy',
    futureMood: 'neutral',
    doneStyle: 'ゆったり穏やかに、温かく祝福する話し方。',
    futureStyle: 'のんびり安心感たっぷりに寄り添う話し方。',
  },
  atbm: {
    done: ({ addr, jpGoal, allCleared }) =>
      allCleared
        ? `[excited, energetic] はっはっは！見事だ${addr}！${jpGoal}を含め全ての目標を成し遂げるとは、大したものだな！今宵は盛大に祝杯を挙げよ！`
        : `[cheerful, animated] ${addr}、${jpGoal}の達成、実に天晴れだ！その歩みと成果、この私がしかと称えてやろう！`,
    future: ({ addr, jpGoal }) =>
      `[calm, thoughtful] ふむ、${jpGoal}は未来の布石として据え置くか、${addr}。消えはせぬ、しかるべき時に再び挑むがよい。`,
    doneCue: 'takawarai',
    futureCue: 'kohon',
    doneMood: 'happy',
    futureMood: 'neutral',
    doneStyle: '堂々と威厳をもって盛大に称える話し方。',
    futureStyle: '落ち着いた貫禄で先を見据えて認める話し方。',
  },
  nasr: {
    done: ({ addr, jpGoal, allCleared }) =>
      allCleared
        ? `[excited, energetic] わあ、すごいよ${addr}！${jpGoal}まで進行中の目標ぜんぶクリアだね！おめでとう、満点の花まるをあげちゃうよ！`
        : `[cheerful, animated] おめでとう、${addr}！${jpGoal}を達成できたんだね！しっかり積み上げた成果だよ、今日はぜひお祝いしようね！`,
    future: ({ addr, jpGoal }) =>
      `[warm, gentle] うんうん、${jpGoal}は未来の目標に残しておこうね、${addr}。無理に詰め込まないのも大切なペース配分だよ。`,
    doneCue: 'clap',
    futureCue: 'anshin',
    doneMood: 'happy',
    futureMood: 'neutral',
    doneStyle: '先生らしく明るく温かく褒め称える話し方。',
    futureStyle: '優しく安心させて見守る話し方。',
  },
  krnh: {
    done: ({ addr, jpGoal, allCleared }) =>
      allCleared
        ? `[cheerful, animated] ……ほう、${jpGoal}まで全ての目標を片付けたか、${addr}。大口を叩くだけじゃないな……おめでとう、見事だったぞ。`
        : `[calm, thoughtful] ${jpGoal}を達成したか、${addr}。……悪くない、いや、上出来だ。この成果くらい素直に祝っておけ。`,
    future: ({ addr, jpGoal }) =>
      `[calm, thoughtful] ${jpGoal}は未来へ回すんだな、${addr}。……まあ、手元に残り続けるならそれでいい。やる気になったら片付けろ。`,
    doneCue: 'yaruki',
    futureCue: 'kohon',
    doneMood: 'happy',
    futureMood: 'neutral',
    doneStyle: 'クールだが確かに認めて称える話し方。',
    futureStyle: '淡々としつつ突き放さない落ち着いた話し方。',
  },
  hkne: {
    done: ({ addr, jpGoal, allCleared }) =>
      allCleared
        ? `[excited, energetic] ${addr}、${jpGoal}のご達成、そして全目標の完遂おめでとうございます！誠に見事なご活躍です、ささやかながらお祝いの準備をいたしますね！`
        : `[warm, gentle] ${addr}、${jpGoal}のご達成おめでとうございます。これまでのご努力が実を結びましたね、心よりお祝い申し上げます。`,
    future: ({ addr, jpGoal }) =>
      `[warm, gentle] かしこまりました、${addr}。${jpGoal}は未来の目標として丁寧に保管しておきますね。お声掛けいただければいつでも再開できますよ。`,
    doneCue: 'clap',
    futureCue: 'ojigi',
    doneMood: 'happy',
    futureMood: 'neutral',
    doneStyle: '丁寧で礼儀正しく、心を込めて祝福する話し方。',
    futureStyle: '品よく穏やかに控える話し方。',
  },
};

function resolveGoalCueSituation(context: GoalReactionContext): ReactionCueSituation {
  if (context.goal.action === 'goal_future') return 'goal_future';
  if (context.counts.allActiveCleared || context.goal.priority === 'high') {
    return 'goal_done_major';
  }
  return 'goal_done';
}

export function buildTemplateGoalReaction(
  context: GoalReactionContext,
  card: Pick<CharacterProfile, 'id' | 'name' | 'idolId'>,
  subtitleLanguage: 'en' | 'zh' = 'en',
  recentCues: readonly CompanionCue[] = [],
): GoalReactionResult {
  const entry = resolveIdolForCard(card);
  const idolId = entry?.idolId ?? null;
  const addr = entry?.userAddress ?? 'プロデューサー';
  const jpGoal = formatSpokenGoalLabel(context.goal.title);
  const tplCtx: GoalTemplateContext = {
    addr,
    jpGoal,
    allCleared: context.counts.allActiveCleared,
    hasMoreActive: context.counts.activeCount > 0,
  };
  const subtitle = formatGoalSubtitle(addr, context, subtitleLanguage);
  const tpl = idolId ? IDOL_GOAL_TEMPLATES[idolId] : undefined;
  const situation = resolveGoalCueSituation(context);

  if (tpl) {
    const isDone = context.goal.action === 'goal_done';
    const spokenText = isDone ? tpl.done(tplCtx) : tpl.future(tplCtx);
    const mood = isDone ? tpl.doneMood : tpl.futureMood;
    const rawCue = isDone ? tpl.doneCue : tpl.futureCue;
    const styleCaption = isDone ? tpl.doneStyle : tpl.futureStyle;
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

  const isDone = context.goal.action === 'goal_done';
  const spokenText = isDone
    ? `[excited, energetic] ${addr}、${jpGoal}の達成おめでとうございます！本当によく頑張りましたね、お祝いしましょう！`
    : `[warm, gentle] ${addr}、${jpGoal}は未来の目標として残しておきますね。準備ができたらまた一緒に進めましょう。`;
  const mood: AvatarMood = isDone ? 'happy' : 'neutral';
  const rawCue: CompanionCue = isDone ? 'clap' : 'anshin';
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

export function buildGoalReactionPrompt(params: {
  readonly context: GoalReactionContext;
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
  const situation = resolveGoalCueSituation(context);
  const situationPool = getSituationCuePoolForIdol(
    idolId,
    situation,
    context.goal.action === 'goal_done' ? 'happy' : 'neutral',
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
    context.goal.action === 'goal_done'
      ? context.counts.allActiveCleared
        ? 'CELEBRATION! The user just ACCOMPLISHED this goal, and every active goal is now cleared! Give an extra-warm, joyful celebration praising this exact achievement, playfully inviting a small celebration or reward.'
        : 'CELEBRATION! The user just ACCOMPLISHED this goal! Give an enthusiastic, heartfelt congratulations praising this specific goal (and playfully suggesting a small reward or cheering them on), and optionally mention one remaining active goal or upcoming schedule item naturally if fitting.'
      : 'The user just PUSHED this goal to Future (saved safely for later). Give a warm, supportive, zero-guilt reaction reassuring them that it stays saved in Future whenever they are ready, and optionally note a remaining high-priority goal or next schedule block gently.';

  const targetLines = [
    `Action: user moved goal "${context.goal.title}" (priority: ${context.goal.priority}${context.goal.targetDate ? `, target: ${context.goal.targetDate}` : ''}) from ${context.goal.previousStatus} to ${context.goal.action === 'goal_done' ? 'done' : 'future'}.`,
    context.goal.notes ? `Goal notes: ${context.goal.notes}` : 'Goal notes: (none)',
    context.linkedBlockTitles.length > 0
      ? `Linked Schedule blocks today: ${context.linkedBlockTitles.join(', ')}`
      : '',
    `Goal board pulse: ${context.counts.activeCount} active, ${context.counts.futureCount} in future, ${context.counts.doneCount} completed out of ${context.counts.totalGoals} total goals${context.counts.allActiveCleared ? ' (ALL active goals cleared!)' : ''}.`,
    context.topRemainingActiveGoals.length > 0
      ? `Remaining top active goals: ${context.topRemainingActiveGoals.map((g) => `"${g.title}" (${g.priority})`).join(', ')}.`
      : 'Remaining active goals: none.',
    context.nextUpcomingItem
      ? `Next upcoming today: ${context.nextUpcomingItem.kind === 'calendar' ? 'Google Calendar' : 'Schedule'} "${context.nextUpcomingItem.title}" at ${context.nextUpcomingItem.startTime} (in ${context.nextUpcomingItem.minutesUntilStart} min).`
      : '',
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
    `React briefly and naturally (1 to 3 spoken sentences) as ${card.name} to the user's goal update.`,
    actionGuidance,
    'Sound like a warm, genuinely excited friend and partner, NOT a robotic checklist. React specifically to the completed or deferred goal first, and weave in at most one fitting detail from the rest of their goals or day. Never call tools, never ask multi-part questions, and never output markdown or explanations.',
    speechHint ? `Character voice notes:\n${speechHint}` : '',
    personaLine,
    pinnedLines,
    `Clicked goal event:\n${targetLines}`,
    `Full Daily Space snapshot:\n${context.spaceSummary}`,
    'Return ONLY these markers in order:',
    '[mood:neutral|happy|thinking|surprised|apologetic]',
    `[cue:${allowedCues.join('|')}]`,
    recentLine,
    '[style:one short Japanese sentence describing emotion, pace, and energy, under 100 chars]',
    `[SPEAK]Strictly natural Japanese (日本語) for voice synthesis. Start with one plain-English delivery tag in square brackets (for example [excited, energetic], [cheerful, animated], [warm, gentle], [soft, gentle], or [calm, thoughtful]). Address the user strictly as ${addr}.${asciiException} ${secondPersonRule} Adapt any English or Chinese goal or event title naturally into spoken Japanese or katakana (never leave raw English words outside the bracket tag).[/SPEAK]`,
    `[SUBTITLE]Natural ${subtitleLanguage === 'zh' ? 'Simplified Chinese (简体中文)' : 'English'} translation matching [SPEAK], keeping exact original goal and event titles.[/SUBTITLE]`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function generateGoalReaction(
  params: GenerateGoalReactionParams,
): Promise<GoalReactionResult> {
  const subtitleLanguage = params.subtitleLanguage ?? 'en';
  const recentCues = params.recentCues ?? [];
  const fallback = buildTemplateGoalReaction(params.context, params.card, subtitleLanguage, recentCues);
  if (!params.client) {
    return fallback;
  }

  const entry = resolveIdolForCard(params.card);
  const idolId = entry?.idolId ?? null;
  const addr = entry?.userAddress ?? 'プロデューサー';
  const situation = resolveGoalCueSituation(params.context);
  const timeoutMs = Math.max(
    1_000,
    Math.min(20_000, Math.trunc(params.timeoutMs ?? DEFAULT_GOAL_REACTION_TIMEOUT_MS)),
  );
  const promptText = buildGoalReactionPrompt({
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
        'You write brief, lively in-character Japanese celebrations and reactions to goal updates using the exact requested bracket tags. Never call tools.',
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
