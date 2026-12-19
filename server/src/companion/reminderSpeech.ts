import {
  CompanionReplyStreamParser,
  getAllowedCuesForIdol,
  getIdolByCardId,
  getIdolById,
  hasJapaneseText,
  sanitizeCueForIdol,
  stripIrodoriTags,
  type AvatarMood,
  type CharacterProfile,
  type CompanionCue,
  type ReminderSpeechMode,
} from '@antigravity-space/shared';
import { STYLE_CAPTION_BY_MOOD } from '../acp/prompts.js';
import type { DueReminder } from '../scheduler/evaluator.js';

export interface ReminderSpeechResult {
  readonly spokenText: string;
  readonly subtitle: string;
  readonly styleCaption: string;
  readonly mood: AvatarMood;
  readonly cue: CompanionCue;
  readonly via: 'llm' | 'template';
}

export interface BackgroundPromptRunner {
  runSerializedBackgroundPrompt(
    promptText: string,
    opts?: {
      readonly reuseSession?: boolean;
      readonly model?: string;
      readonly thoughtLevel?: string;
      readonly disableMcp?: boolean;
      readonly systemPromptAppend?: string;
      readonly preserveTags?: boolean;
      readonly timeoutMs?: number;
      readonly maxQueueWaitMs?: number;
      readonly onSessionCreated?: (sessionId: string) => void;
      readonly onSessionClosed?: (sessionId: string) => void;
    },
  ): Promise<{ readonly output: string; readonly sessionId: string; readonly model: string }>;
}

export interface GenerateReminderSpeechParams {
  readonly reminder: DueReminder;
  readonly card: Pick<CharacterProfile, 'id' | 'name' | 'idolId' | 'personality' | 'postHistoryInstructions'>;
  readonly speechMode: ReminderSpeechMode;
  readonly subtitleLanguage?: 'en' | 'zh';
  readonly model?: string;
  readonly client?: BackgroundPromptRunner | null;
  readonly onSessionCreated?: (sessionId: string) => void;
  readonly onSessionClosed?: (sessionId: string) => void;
  readonly timeoutMs?: number;
  readonly maxQueueWaitMs?: number;
}

export function getSpeechCacheKey(params: {
  readonly reminderKey: string;
  readonly cardId: string;
  readonly speechMode: ReminderSpeechMode;
  readonly subtitleLanguage: 'en' | 'zh';
  readonly model?: string;
}): string {
  return `${params.reminderKey}|${params.cardId}|${params.speechMode}|${params.subtitleLanguage}|${params.model?.trim() ?? ''}`;
}

interface TemplateContext {
  readonly addr: string;
  readonly minutes: number;
  readonly jpLabel: string;
  readonly jpTime: string;
}

interface IdolReminderTemplate {
  readonly lead: (ctx: TemplateContext) => string;
  readonly now: (ctx: TemplateContext) => string;
  readonly leadMood: AvatarMood;
  readonly nowMood: AvatarMood;
  readonly leadCue: CompanionCue;
  readonly nowCue: CompanionCue;
  readonly styleCaption: string;
}

const DEFAULT_LLM_TIMEOUT_MS = 8_000;

function formatJapaneseTime(hhmm: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return '';
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return '';
  return minute === 0 ? `${hour}時` : `${hour}時${minute}分`;
}

function formatSpokenEventLabel(reminder: DueReminder): string {
  const title = reminder.eventTitle.trim();
  const hasJa = hasJapaneseText(title);
  const hasAsciiWord = /[A-Za-z]{2,}/.test(title);
  if (title && hasJa && !hasAsciiWord) {
    return `「${title}」`;
  }
  const jpTime = formatJapaneseTime(reminder.startHHmm);
  if (jpTime) {
    return `${jpTime}の予定`;
  }
  return '次の予定';
}

function formatSubtitleFallback(
  address: string,
  reminder: DueReminder,
  subtitleLanguage: 'en' | 'zh',
): string {
  const title = reminder.eventTitle.trim() || 'your event';
  const timeSuffix = reminder.startHHmm ? ` (${reminder.startHHmm})` : '';
  if (reminder.phase === 'start' || reminder.minutesUntilStart <= 0) {
    return subtitleLanguage === 'zh'
      ? `${address}，“${title}”${timeSuffix}现在开始了。`
      : `${address}, "${title}"${timeSuffix} is starting now.`;
  }
  const mins = Math.max(1, Math.round(reminder.minutesUntilStart));
  return subtitleLanguage === 'zh'
    ? `${address}，提醒一下，${mins}分钟后有“${title}”${timeSuffix}。`
    : `${address}, quick reminder: "${title}"${timeSuffix} starts in ${mins} minutes.`;
}

const IDOL_TEMPLATES: Readonly<Record<string, IdolReminderTemplate>> = {
  fktn: {
    lead: ({ addr, minutes, jpLabel }) =>
      `[cheerful, animated] ねぇねぇ${addr}！あと${minutes}分で${jpLabel}だよ？そろそろ準備しよっか！`,
    now: ({ addr, jpLabel }) =>
      `[excited, energetic] ${addr}、時間だよー！${jpLabel}、もう始まるって！いってらっしゃい！`,
    leadMood: 'happy',
    nowMood: 'happy',
    leadCue: 'glad',
    nowCue: 'yaruki',
    styleCaption: '明るく元気で、親しみやすく弾む声色でリマインドする話し方。',
  },
  amao: {
    lead: ({ addr, minutes, jpLabel }) =>
      `[warm, gentle] ${addr}、少しよろしいでしょうか。あと${minutes}分で${jpLabel}です。ボクが覚えていますから、ゆっくり準備してくださいね。`,
    now: ({ addr, jpLabel }) =>
      `[cheerful, animated] ${addr}、お時間になりました。${jpLabel}、始めましょう。応援していますよ。`,
    leadMood: 'neutral',
    nowMood: 'happy',
    leadCue: 'henji',
    nowCue: 'yaruki',
    styleCaption: '温かく爽やかで、丁寧かつ頼もしい口調で知らせる話し方。',
  },
  ttmr: {
    lead: ({ addr, minutes, jpLabel }) =>
      `[calm, thoughtful] ……ねえ、${addr}。あと${minutes}分で${jpLabel}だから。私が心配してるわけじゃないけど、遅れないでよね。`,
    now: ({ addr, jpLabel }) =>
      `[cheerful, animated] ${addr}、時間よ。${jpLabel}、今すぐ始まるんだから早くして。`,
    leadMood: 'neutral',
    nowMood: 'neutral',
    leadCue: 'kohon',
    nowCue: 'yubisasi',
    styleCaption: '少しそっけなくクールだが、内心気にかけている落ち着いた話し方。',
  },
  kcna: {
    lead: ({ addr, minutes, jpLabel }) =>
      `[cheerful, animated] ${addr}！わたくしからお知らせですわ！あと${minutes}分で${jpLabel}が始まりますのよ。ご準備はよろしくて？`,
    now: ({ addr, jpLabel }) =>
      `[excited, energetic] ${addr}、お時間ですわ！${jpLabel}が今始まりますの！さあ、まいりましょう！`,
    leadMood: 'happy',
    nowMood: 'happy',
    leadCue: 'glad',
    nowCue: 'yaruki',
    styleCaption: '上品で明るく、嬉しそうに元気よく伝えるお嬢様風の話し方。',
  },
  shro: {
    lead: ({ addr, minutes, jpLabel }) =>
      `[soft, gentle] ${addr}……あと${minutes}分で、${jpLabel}……だよ。わたし、お知らせしておいた……ゆっくり、準備してね。`,
    now: ({ addr, jpLabel }) =>
      `[soft, gentle] ${addr}、時間……${jpLabel}、始まるよ。……ふふ、いってらっしゃい。`,
    leadMood: 'neutral',
    nowMood: 'neutral',
    leadCue: 'ask',
    nowCue: 'henji',
    styleCaption: 'とても柔らかくゆっくりとした、淡々としつつ優しい話し方。',
  },
  hski: {
    lead: ({ addr, minutes, jpLabel }) =>
      `[cheerful, animated] ${addr}！あと${minutes}分で${jpLabel}よ！余裕をもって準備するのが基本でしょ、さっさと取りかかりなさい！`,
    now: ({ addr, jpLabel }) =>
      `[excited, energetic] 時間よ、${addr}！${jpLabel}、スタートの合図！全力でこなしてきなさい！`,
    leadMood: 'happy',
    nowMood: 'happy',
    leadCue: 'yubisasi',
    nowCue: 'yaruki',
    styleCaption: 'ハキハキとテンポよく、自信に満ちた快活な話し方。',
  },
  hume: {
    lead: ({ addr, minutes, jpLabel }) =>
      `[excited, energetic] ${addr}！あたしからお知らせです！あと${minutes}分で${jpLabel}ですよー！準備ばっちりですか？`,
    now: ({ addr, jpLabel }) =>
      `[excited, energetic] ${addr}、お時間です！${jpLabel}、始まりますよ！ファイトですー！`,
    leadMood: 'happy',
    nowMood: 'happy',
    leadCue: 'koufun',
    nowCue: 'yaruki',
    styleCaption: 'エネルギッシュで弾けるように明るく、礼儀正しい話し方。',
  },
  hrnm: {
    lead: ({ addr, minutes, jpLabel }) =>
      `[soft, gentle] ふふ、${addr}。あと${minutes}分で${jpLabel}ですよ。慌てないように、そろそろ支度しておきましょうね。`,
    now: ({ addr, jpLabel }) =>
      `[warm, gentle] ${addr}、お時間になりましたよ。${jpLabel}、無理しすぎずにがんばってきてね。`,
    leadMood: 'happy',
    nowMood: 'happy',
    leadCue: 'glad',
    nowCue: 'clap',
    styleCaption: '包み込むように柔らかく穏やかで、少し微笑むような話し方。',
  },
  ssmk: {
    lead: ({ addr, minutes, jpLabel }) =>
      `[warm, teasing] おーい${addr}！あと${minutes}分で${jpLabel}じゃん？忘れてないっしょ？そろそろ準備しときなー！`,
    now: ({ addr, jpLabel }) =>
      `[cheerful, animated] ${addr}、時間だよー！${jpLabel}スタート！楽しんできてね！`,
    leadMood: 'happy',
    nowMood: 'happy',
    leadCue: 'glad',
    nowCue: 'piece',
    styleCaption: 'フレンドリーで軽快、少しからかうような明るい話し方。',
  },
  kllj: {
    lead: ({ addr, minutes, jpLabel }) =>
      `[soft, gentle] あ、${addr}。あと${minutes}分で${jpLabel}です。わたしも覚えていましたから、よろしければ今のうちに準備してくださいね。`,
    now: ({ addr, jpLabel }) =>
      `[cheerful, animated] ${addr}、お時間になりました！${jpLabel}、もう始まります。応援していますね。`,
    leadMood: 'neutral',
    nowMood: 'happy',
    leadCue: 'ojigi',
    nowCue: 'yaruki',
    styleCaption: '優しく控えめで、誠実かつ丁寧に伝える話し方。',
  },
  jsna: {
    lead: ({ addr, minutes, jpLabel }) =>
      `[calm, thoughtful] ${addr}、予定の確認よ。あと${minutes}分で${jpLabel}が始まるわ。スマートに動けるよう整えておきなさい。`,
    now: ({ addr, jpLabel }) =>
      `[cheerful, animated] 定刻よ、${addr}。${jpLabel}の時間だわ。あなたらしく堂々と臨みなさい。`,
    leadMood: 'neutral',
    nowMood: 'happy',
    leadCue: 'kohon',
    nowCue: 'doya',
    styleCaption: '堂々と落ち着きがあり、凛として洗練された話し方。',
  },
  hmsz: {
    lead: ({ addr, minutes, jpLabel }) =>
      `[soft, gentle] ${addr}……あと${minutes}分で${jpLabel}ですよ。どうか急がず、落ち着いてお支度なさってくださいね。`,
    now: ({ addr, jpLabel }) =>
      `[soft, gentle] ${addr}、そろそろお時間です。${jpLabel}、始まりますよ。気をつけていってらっしゃいませ。`,
    leadMood: 'neutral',
    nowMood: 'neutral',
    leadCue: 'anshin',
    nowCue: 'ojigi',
    styleCaption: 'ゆったりと優雅で、眠気を誘うほど穏やかな丁寧語の話し方。',
  },
  atbm: {
    lead: ({ addr, minutes, jpLabel }) =>
      `[calm, thoughtful] 聞け、${addr}。あと${minutes}分で${jpLabel}だ。抜かりのないよう、今すぐ準備を整えておけ。`,
    now: ({ addr, jpLabel }) =>
      `[cheerful, animated] 時間だ、${addr}。${jpLabel}が始まるぞ。遅れを取るな、しっかり果たしてこい。`,
    leadMood: 'neutral',
    nowMood: 'neutral',
    leadCue: 'kohon',
    nowCue: 'yubisasi',
    styleCaption: '凛としてきびきびと力強く、厳格ながら誠実な話し方。',
  },
  nasr: {
    lead: ({ addr, minutes, jpLabel }) =>
      `[cheerful, animated] はーい${addr}！あと${minutes}分で${jpLabel}ですよ。忘れ物がないかチェックしておこうね！`,
    now: ({ addr, jpLabel }) =>
      `[excited, energetic] ${addr}、お時間ですよー！${jpLabel}、はじまります！元気にいってらっしゃい！`,
    leadMood: 'happy',
    nowMood: 'happy',
    leadCue: 'clap',
    nowCue: 'yaruki',
    styleCaption: '明るく親しみやすく、見守るような弾んだ話し方。',
  },
  krnh: {
    lead: ({ addr, minutes, jpLabel }) =>
      `[calm, thoughtful] ……${addr}。あと${minutes}分で${jpLabel}よ。私に二度も言わせないで、そろそろ準備したら？`,
    now: ({ addr, jpLabel }) =>
      `[calm, thoughtful] 時間よ、${addr}。${jpLabel}、今すぐ始まるわ。さっさと行きなさい。`,
    leadMood: 'neutral',
    nowMood: 'neutral',
    leadCue: 'kohon',
    nowCue: 'yubisasi',
    styleCaption: '低くクールで端的、少し辛口で落ち着いた話し方。',
  },
  hkne: {
    lead: ({ addr, minutes, jpLabel }) =>
      `[calm, thoughtful] ${addr}、恐れ入ります。あと${minutes}分で${jpLabel}でございます。お支度をお進めくださいませ。`,
    now: ({ addr, jpLabel }) =>
      `[calm, thoughtful] ${addr}、お時間となりました。${jpLabel}が始まります。どうぞお気をつけてお出かけくださいませ。`,
    leadMood: 'neutral',
    nowMood: 'neutral',
    leadCue: 'ojigi',
    nowCue: 'henji',
    styleCaption: '端正でよどみなく、丁寧で落ち着いた敬語の話し方。',
  },
};

export function resolveIdolForCard(
  card: Pick<CharacterProfile, 'id' | 'idolId'> | null | undefined,
) {
  if (!card) return undefined;
  return getIdolById(card.idolId) ?? getIdolByCardId(card.id);
}

interface AutomationTemplateContext {
  readonly addr: string;
  readonly jpLabel: string;
}

interface IdolAutomationTemplate {
  readonly ok: (ctx: AutomationTemplateContext) => string;
  readonly error: (ctx: AutomationTemplateContext) => string;
  readonly okMood: AvatarMood;
  readonly errorMood: AvatarMood;
  readonly okCue: CompanionCue;
  readonly errorCue: CompanionCue;
  readonly styleCaption: string;
  readonly errorStyleCaption?: string;
}

function formatSpokenAutomationLabel(jobName: string): string {
  const title = jobName.trim();
  const hasJa = hasJapaneseText(title);
  const hasAsciiWord = /[A-Za-z]{2,}/.test(title);
  if (title && hasJa && !hasAsciiWord) {
    return `「${title}」`;
  }
  return 'オートメーション';
}

function formatAutomationSubtitle(
  addr: string,
  jobName: string,
  status: 'ok' | 'error',
  subtitleLanguage: 'en' | 'zh',
): string {
  const title = jobName.trim() || 'your automation';
  if (subtitleLanguage === 'zh') {
    return status === 'error'
      ? `${addr}，自动化“${title}”执行失败了，有空记得确认一下。`
      : `${addr}，自动化“${title}”刚刚更新完成了，记得去看看哦。`;
  }
  return status === 'error'
    ? `${addr}, your automation "${title}" ran into an error. Please check it out.`
    : `${addr}, your automation "${title}" just got updated. Check it out when you can.`;
}

const IDOL_AUTOMATION_TEMPLATES: Readonly<Record<string, IdolAutomationTemplate>> = {
  fktn: {
    ok: ({ addr, jpLabel }) =>
      `[cheerful, animated] ねぇねぇ${addr}！${jpLabel}が更新されたよー！あとでちゃんとチェックしてみてね！`,
    error: ({ addr, jpLabel }) =>
      `[soft, gentle] あわわ、${addr}！${jpLabel}でちょっとエラーが出ちゃったみたい……早めに確認してあげてね。`,
    okMood: 'happy',
    errorMood: 'apologetic',
    okCue: 'glad',
    errorCue: 'komaru',
    styleCaption: '明るく元気で、親しみやすく弾む声色で報告する話し方。',
    errorStyleCaption: '少し慌てつつ優しく気遣う声色で伝える話し方。',
  },
  amao: {
    ok: ({ addr, jpLabel }) =>
      `[warm, gentle] ${addr}、ご報告です。${jpLabel}が完了して更新されましたよ。お時間のあるときに確認してみてくださいね。`,
    error: ({ addr, jpLabel }) =>
      `[calm, thoughtful] ${addr}、すみません。${jpLabel}の途中で問題が起きたようです。一度ご確認いただけますか？`,
    okMood: 'happy',
    errorMood: 'apologetic',
    okCue: 'henji',
    errorCue: 'ojigi',
    styleCaption: '温かく爽やかで、丁寧かつ頼もしい口調で知らせる話し方。',
  },
  ttmr: {
    ok: ({ addr, jpLabel }) =>
      `[calm, thoughtful] ……ねえ、${addr}。${jpLabel}が更新されたみたいよ。見逃しても知らないから、ちゃんと確認しておいてよね。`,
    error: ({ addr, jpLabel }) =>
      `[calm, thoughtful] ……ちょっと、${addr}。${jpLabel}が失敗してるわよ。私が気づいてあげたんだから、早く見なさいよね。`,
    okMood: 'neutral',
    errorMood: 'surprised',
    okCue: 'kohon',
    errorCue: 'komaru',
    styleCaption: '少しそっけなくクールだが、内心気にかけている落ち着いた話し方。',
  },
  kcna: {
    ok: ({ addr, jpLabel }) =>
      `[cheerful, animated] ${addr}！${jpLabel}が無事に更新されましたわ！よろしければぜひご覧になってくださいませ！`,
    error: ({ addr, jpLabel }) =>
      `[soft, gentle] ま、大変ですわ${addr}！${jpLabel}がうまく進まなかったようですの……どうか確認してあげてくださいまし。`,
    okMood: 'happy',
    errorMood: 'apologetic',
    okCue: 'glad',
    errorCue: 'komaru',
    styleCaption: '上品で明るく、嬉しそうに元気よく伝えるお嬢様風の話し方。',
  },
  shro: {
    ok: ({ addr, jpLabel }) =>
      `[soft, gentle] ${addr}……${jpLabel}、終わったみたい。新しくなってるから……あとで、見てみてね。`,
    error: ({ addr, jpLabel }) =>
      `[soft, gentle] ${addr}……あのね、${jpLabel}、途中で止まっちゃった……エラーだって。確認、してあげて。`,
    okMood: 'neutral',
    errorMood: 'apologetic',
    okCue: 'ask',
    errorCue: 'komaru',
    styleCaption: 'とても柔らかくゆっくりとした、淡々としつつ優しい話し方。',
  },
  hski: {
    ok: ({ addr, jpLabel }) =>
      `[cheerful, animated] ${addr}！${jpLabel}が更新されたわよ！結果がまとまってるから、今すぐチェックしなさい！`,
    error: ({ addr, jpLabel }) =>
      `[calm, thoughtful] ${addr}、トラブル発生よ！${jpLabel}がエラーで止まってるわ。原因をさっさと確認するのよ！`,
    okMood: 'happy',
    errorMood: 'surprised',
    okCue: 'yubisasi',
    errorCue: 'kohon',
    styleCaption: 'ハキハキとテンポよく、自信に満ちた快活な話し方。',
  },
  hume: {
    ok: ({ addr, jpLabel }) =>
      `[excited, energetic] ${addr}！${jpLabel}が終わりましたよー！新しい結果が届いてるので、ぜひ見てみてくださいっ！`,
    error: ({ addr, jpLabel }) =>
      `[soft, gentle] うわっ、${addr}！${jpLabel}が失敗しちゃったみたいです！あたしも心配なので、確認してもらえますか？`,
    okMood: 'happy',
    errorMood: 'apologetic',
    okCue: 'koufun',
    errorCue: 'komaru',
    styleCaption: 'エネルギッシュで弾けるように明るく、礼儀正しい話し方。',
  },
  hrnm: {
    ok: ({ addr, jpLabel }) =>
      `[soft, gentle] ふふ、${addr}。${jpLabel}がちょうど更新されましたよ。一息ついたら、ゆっくり覗いてみてくださいね。`,
    error: ({ addr, jpLabel }) =>
      `[soft, gentle] あら、${addr}。${jpLabel}がうまくいかなかったみたいですよ。慌てなくて大丈夫ですから、確認してみてくださいね。`,
    okMood: 'happy',
    errorMood: 'apologetic',
    okCue: 'glad',
    errorCue: 'komaru',
    styleCaption: '包み込むように柔らかく穏やかで、少し微笑むような話し方。',
  },
  ssmk: {
    ok: ({ addr, jpLabel }) =>
      `[warm, teasing] おーい${addr}！${jpLabel}が更新されたよーん！結果できてるから、あとでチェックしときなー！`,
    error: ({ addr, jpLabel }) =>
      `[soft, gentle] ありゃ、${addr}！${jpLabel}がエラー出してるっぽいよ？時間あるとき早めに見てあげてね。`,
    okMood: 'happy',
    errorMood: 'apologetic',
    okCue: 'piece',
    errorCue: 'komaru',
    styleCaption: 'フレンドリーで軽快、少しからかうような明るい話し方。',
  },
  kllj: {
    ok: ({ addr, jpLabel }) =>
      `[soft, gentle] あ、${addr}。${jpLabel}が更新されていましたよ。よろしければ、あとで結果をご覧になってくださいね。`,
    error: ({ addr, jpLabel }) =>
      `[soft, gentle] ${addr}、申し訳ありません。${jpLabel}でエラーが発生してしまったみたいです……ご確認をお願いします。`,
    okMood: 'happy',
    errorMood: 'apologetic',
    okCue: 'ojigi',
    errorCue: 'komaru',
    styleCaption: '優しく控えめで、誠実かつ丁寧に伝える話し方。',
  },
  jsna: {
    ok: ({ addr, jpLabel }) =>
      `[calm, thoughtful] ${addr}、${jpLabel}の更新が完了したわ。内容を確認して、次の判断に活かしなさい。`,
    error: ({ addr, jpLabel }) =>
      `[calm, thoughtful] ${addr}、${jpLabel}がエラーで終了しているわ。放置せず、早めにログを確かめなさい。`,
    okMood: 'happy',
    errorMood: 'neutral',
    okCue: 'doya',
    errorCue: 'kohon',
    styleCaption: '堂々と落ち着きがあり、凛として洗練された話し方。',
  },
  hmsz: {
    ok: ({ addr, jpLabel }) =>
      `[soft, gentle] ${addr}……${jpLabel}が、無事に更新されましたよ。お手すきのときに、どうかご覧になってくださいね。`,
    error: ({ addr, jpLabel }) =>
      `[soft, gentle] ${addr}……恐れ入りますが、${jpLabel}で不具合があったようです。落ち着いてご確認なさってくださいね。`,
    okMood: 'neutral',
    errorMood: 'apologetic',
    okCue: 'anshin',
    errorCue: 'ojigi',
    styleCaption: 'ゆったりと優雅で、眠気を誘うほど穏やかな丁寧語の話し方。',
  },
  atbm: {
    ok: ({ addr, jpLabel }) =>
      `[calm, thoughtful] 報告だ、${addr}。${jpLabel}の更新が完了した。結果を必ず確認しておくように。`,
    error: ({ addr, jpLabel }) =>
      `[calm, thoughtful] ${addr}、${jpLabel}の実行が失敗したぞ。原因を確かめ、速やかに対処せよ。`,
    okMood: 'neutral',
    errorMood: 'neutral',
    okCue: 'kohon',
    errorCue: 'yubisasi',
    styleCaption: '凛としてきびきびと力強く、厳格ながら誠実な話し方。',
  },
  nasr: {
    ok: ({ addr, jpLabel }) =>
      `[cheerful, animated] はーい${addr}！${jpLabel}が更新されましたよ！手が空いたらチェックしてみてね！`,
    error: ({ addr, jpLabel }) =>
      `[soft, gentle] ${addr}、${jpLabel}でエラーが出ちゃったみたいです。あとで一緒に確認してみようね。`,
    okMood: 'happy',
    errorMood: 'apologetic',
    okCue: 'clap',
    errorCue: 'komaru',
    styleCaption: '明るく親しみやすく、見守るような弾んだ話し方。',
  },
  krnh: {
    ok: ({ addr, jpLabel }) =>
      `[calm, thoughtful] ……${addr}。${jpLabel}が更新されたわ。あとで確認しておいたら？`,
    error: ({ addr, jpLabel }) =>
      `[calm, thoughtful] ……${addr}。${jpLabel}が失敗してるわよ。早めに確認しなさい。`,
    okMood: 'neutral',
    errorMood: 'neutral',
    okCue: 'kohon',
    errorCue: 'tameiki',
    styleCaption: '低くクールで端的、少し辛口で落ち着いた話し方。',
  },
  hkne: {
    ok: ({ addr, jpLabel }) =>
      `[calm, thoughtful] ${addr}、お知らせ申し上げます。${jpLabel}の更新が完了いたしました。どうぞご確認くださいませ。`,
    error: ({ addr, jpLabel }) =>
      `[calm, thoughtful] ${addr}、恐れ入ります。${jpLabel}の実行中にエラーが発生いたしました。ご確認をお願い申し上げます。`,
    okMood: 'neutral',
    errorMood: 'apologetic',
    okCue: 'ojigi',
    errorCue: 'ojigi',
    styleCaption: '端正でよどみなく、丁寧で落ち着いた敬語の話し方。',
  },
};

export interface BuildAutomationNoticeSpeechParams {
  readonly jobName: string;
  readonly status: 'ok' | 'error';
  readonly card: Pick<CharacterProfile, 'id' | 'name' | 'idolId'>;
  readonly subtitleLanguage?: 'en' | 'zh';
}

export function buildAutomationNoticeSpeech(
  params: BuildAutomationNoticeSpeechParams,
): ReminderSpeechResult {
  const entry = resolveIdolForCard(params.card);
  const idolId = entry?.idolId ?? null;
  const addr = entry?.userAddress ?? 'プロデューサー';
  const subtitleLanguage = params.subtitleLanguage ?? 'en';
  const ctx: AutomationTemplateContext = {
    addr,
    jpLabel: formatSpokenAutomationLabel(params.jobName),
  };
  const subtitle = formatAutomationSubtitle(addr, params.jobName, params.status, subtitleLanguage);
  const tpl = idolId ? IDOL_AUTOMATION_TEMPLATES[idolId] : undefined;
  if (tpl) {
    const isErr = params.status === 'error';
    const mood = isErr ? tpl.errorMood : tpl.okMood;
    const rawCue = isErr ? tpl.errorCue : tpl.okCue;
    return {
      spokenText: isErr ? tpl.error(ctx) : tpl.ok(ctx),
      subtitle,
      styleCaption: isErr && tpl.errorStyleCaption ? tpl.errorStyleCaption : tpl.styleCaption,
      mood,
      cue: sanitizeCueForIdol(idolId, rawCue, mood),
      via: 'template',
    };
  }
  const isErr = params.status === 'error';
  const mood: AvatarMood = isErr ? 'apologetic' : 'happy';
  return {
    spokenText: isErr
      ? `[soft, gentle] ${addr}、${ctx.jpLabel}でエラーが発生しました。確認してくださいね。`
      : `[cheerful, animated] ${addr}、${ctx.jpLabel}が更新されましたよ。あとで確認してみてくださいね。`,
    subtitle,
    styleCaption: STYLE_CAPTION_BY_MOOD[mood] || STYLE_CAPTION_BY_MOOD.neutral,
    mood,
    cue: sanitizeCueForIdol(idolId, isErr ? 'komaru' : 'glad', mood),
    via: 'template',
  };
}

export function buildTemplateReminderSpeech(
  reminder: DueReminder,
  card: Pick<CharacterProfile, 'id' | 'name' | 'idolId'>,
  subtitleLanguage: 'en' | 'zh' = 'en',
): ReminderSpeechResult {
  const entry = resolveIdolForCard(card);
  const idolId = entry?.idolId ?? null;
  const addr = entry?.userAddress ?? 'プロデューサー';
  const isNow = reminder.phase === 'start' || reminder.minutesUntilStart <= 0;
  const minutes = Math.max(1, Math.round(reminder.minutesUntilStart));
  const ctx: TemplateContext = {
    addr,
    minutes,
    jpLabel: formatSpokenEventLabel(reminder),
    jpTime: formatJapaneseTime(reminder.startHHmm),
  };

  const tpl = idolId ? IDOL_TEMPLATES[idolId] : undefined;
  if (tpl) {
    const mood = isNow ? tpl.nowMood : tpl.leadMood;
    const rawCue = isNow ? tpl.nowCue : tpl.leadCue;
    return {
      spokenText: isNow ? tpl.now(ctx) : tpl.lead(ctx),
      subtitle: formatSubtitleFallback(addr, reminder, subtitleLanguage),
      styleCaption: tpl.styleCaption,
      mood,
      cue: sanitizeCueForIdol(idolId, rawCue, mood),
      via: 'template',
    };
  }

  const spokenText = isNow
    ? `[cheerful, animated] ${addr}、時間です！${ctx.jpLabel}が始まりますよ。`
    : `[warm, gentle] ${addr}、あと${minutes}分で${ctx.jpLabel}です。そろそろ準備しましょうね。`;
  return {
    spokenText,
    subtitle: formatSubtitleFallback(addr, reminder, subtitleLanguage),
    styleCaption: STYLE_CAPTION_BY_MOOD.neutral,
    mood: isNow ? 'happy' : 'neutral',
    cue: sanitizeCueForIdol(idolId, isNow ? 'glad' : 'henji', isNow ? 'happy' : 'neutral'),
    via: 'template',
  };
}

function buildReminderPrompt(
  reminder: DueReminder,
  card: Pick<CharacterProfile, 'id' | 'name' | 'idolId' | 'personality' | 'postHistoryInstructions'>,
  subtitleLanguage: 'en' | 'zh',
): string {
  const entry = resolveIdolForCard(card);
  const idolId = entry?.idolId ?? null;
  const addr = entry?.userAddress ?? 'プロデューサー';
  const allowedCues = getAllowedCuesForIdol(idolId);
  const asciiException = /[A-Za-z]/.test(addr) ? ` The exact title ${addr} is permitted.` : '';
  const isNow = reminder.phase === 'start' || reminder.minutesUntilStart <= 0;
  const timingDesc = isNow
    ? `starting right now (${reminder.startHHmm})`
    : `starting in ${Math.max(1, Math.round(reminder.minutesUntilStart))} minutes (at ${reminder.startHHmm})`;
  const kindLabel = reminder.source === 'calendar' ? 'Google Calendar event' : 'Daily Space schedule block';
  const detailLine = reminder.detail ? `Location/note: ${reminder.detail}` : '';
  const speechHint = card.postHistoryInstructions?.trim() || card.personality?.trim() || '';
  const secondPersonRule = entry?.secondPerson
    ? `When using a second-person pronoun, use only ${entry.secondPerson}.`
    : `Never use あなた or 君; address the user strictly as ${addr}.`;

  return [
    `Write a single brief in-character reminder (1 to 2 short spoken sentences) as ${card.name}.`,
    'Do not call any tools, do not ask follow-up questions, and do not include markdown or explanations.',
    speechHint ? `Character voice notes:\n${speechHint}` : '',
    `Event details: ${kindLabel} titled "${reminder.eventTitle}", ${timingDesc}.`,
    detailLine,
    'Return ONLY these markers in order:',
    '[mood:neutral|happy|thinking|surprised|apologetic]',
    `[cue:${allowedCues.join('|')}]`,
    '[style:one short Japanese sentence describing emotion, pace, and energy, under 100 chars]',
    `[SPEAK]Strictly natural Japanese (日本語) for voice synthesis. Start with one plain-English delivery tag in square brackets (for example [cheerful, animated], [warm, gentle], [calm, thoughtful], [soft, gentle], or [excited, energetic]). Address the user strictly as ${addr}.${asciiException} ${secondPersonRule} Adapt any English or Chinese event title naturally into spoken Japanese or katakana (never leave raw English words outside the bracket tag).[/SPEAK]`,
    `[SUBTITLE]Natural ${subtitleLanguage === 'zh' ? 'Simplified Chinese (简体中文)' : 'English'} translation matching [SPEAK], keeping the exact original event title "${reminder.eventTitle}".[/SUBTITLE]`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function generateReminderSpeech(
  params: GenerateReminderSpeechParams,
): Promise<ReminderSpeechResult> {
  const subtitleLanguage = params.subtitleLanguage ?? 'en';
  const fallback = buildTemplateReminderSpeech(params.reminder, params.card, subtitleLanguage);
  if (params.speechMode !== 'llm' || !params.client) {
    return fallback;
  }

  const entry = resolveIdolForCard(params.card);
  const idolId = entry?.idolId ?? null;
  const addr = entry?.userAddress ?? 'プロデューサー';
  const timeoutMs = Math.max(1_000, Math.min(20_000, Math.trunc(params.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS)));
  const promptText = buildReminderPrompt(params.reminder, params.card, subtitleLanguage);

  try {
    // Rely on AcpClient's execution-only deadline and maxQueueWaitMs so queued tasks do not starve each other.
    const { output } = await params.client.runSerializedBackgroundPrompt(promptText, {
      reuseSession: false,
      model: params.model,
      thoughtLevel: 'low',
      disableMcp: true,
      preserveTags: true,
      timeoutMs,
      maxQueueWaitMs: params.maxQueueWaitMs,
      systemPromptAppend:
        'You write brief in-character Japanese spoken reminders using the exact requested bracket tags. Never call tools.',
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
    const cue = sanitizeCueForIdol(idolId, parsed.cue ?? fallback.cue, mood);
    const subtitle = parsed.displayText.trim() || fallback.subtitle;
    const styleCaption = parsed.styleCaption?.trim() || fallback.styleCaption;

    return {
      spokenText: spokenClean,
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
