import { createContext, useContext, useMemo, type ReactNode } from 'react';
import {
  CUE_LABELS,
  type AvatarMood,
  type CompanionCue,
  type IdolRosterEntry,
  type UiLanguage,
} from '@antigravity-space/shared';

export type { UiLanguage };

export const MESSAGES_EN = {
  // Common actions
  'common.save': 'Save',
  'common.cancel': 'Cancel',
  'common.close': 'Close',
  'common.edit': 'Edit',
  'common.delete': 'Delete',
  'common.reset': 'Reset',
  'common.refresh': 'Refresh',
  'common.send': 'Send',
  'common.stop': 'Stop',
  'common.retry': 'Retry',
  'common.undo': 'Undo',
  'common.none': 'None',
  'common.loading': 'Loading...',
  'common.connectingSpace': 'Connecting to Daily Space...',

  // TitleBar & lighting
  'titlebar.stage': 'Stage',
  'titlebar.grid': 'Grid',
  'titlebar.auto': 'Auto',
  'titlebar.day': 'Day',
  'titlebar.night': 'Night',
  'titlebar.audio': 'Audio',
  'titlebar.muted': 'Muted',
  'titlebar.connected': 'Connected',
  'titlebar.reconnecting': 'Reconnecting',
  'titlebar.geminiWorking': 'Gemini working',
  'titlebar.viewMode': 'View mode',
  'titlebar.cycleLighting': 'Cycle lighting mode, current {mode}',
  'titlebar.muteToggle': 'Mute or unmute companion voice',

  // Launcher rails & modal titles
  'nav.goals': 'Goals',
  'nav.schedule': 'Schedule',
  'nav.calendar': 'Calendar',
  'nav.notifications': 'Notifications',
  'nav.clock': 'Clock',
  'nav.weather': 'Weather',
  'nav.news': 'News',
  'nav.gemini': 'Gemini',
  'nav.character': 'Character',
  'nav.history': 'History',
  'nav.automations': 'Automations',
  'nav.plugins': 'Plugins',
  'nav.usage': 'Usage',
  'nav.tweaks': 'Tweaks',
  'nav.silent': 'Silent',
  'nav.off': 'Off',
  'nav.geminiModalTitle': 'Gemini Assistant',
  'nav.characterModalTitle': 'Character & Memory',
  'nav.historyModalTitle': 'Character Chat History',
  'nav.pluginsModalTitle': 'Plugins & Workspace',
  'nav.usageModalTitle': 'Quota & Context',
  'nav.dropWallpaper': 'Drop an image to use as your stage background',

  // Reaction & celebration pills
  'reaction.active': 'Started',
  'reaction.done': 'Done',
  'reaction.skipped': 'Skipped',
  'reaction.goal_done': 'Goal Done!',
  'reaction.goal_future': 'Future',
  'reaction.clock_countdown_start': 'Timer Started',
  'reaction.clock_stopwatch_start': 'Stopwatch Started',
  'reaction.dismiss': 'Dismiss character reaction',

  // Reminder toasts
  'toast.next': 'Next: {leads}',
  'toast.atStart': 'at start',
  'toast.futureStopped': 'Future reminders stopped.',
  'toast.keepReminding': 'Keep reminding',
  'toast.stopReminders': 'Stop reminders',
  'toast.dismissReminder': 'Dismiss reminder',

  // Goals
  'goals.title': 'Goals',
  'goals.add': 'Add goal',
  'goals.tab.active': 'Active',
  'goals.tab.future': 'Future',
  'goals.tab.done': 'Done',
  'goals.doneBtn': 'Done',
  'goals.pushFuture': 'Push to future',
  'goals.activate': 'Activate',
  'goals.reopen': 'Reopen',
  'goals.priority.high': 'High',
  'goals.priority.medium': 'Medium',
  'goals.priority.low': 'Low',
  'goals.completedBanner': 'Completed {title}!',
  'goals.viewDone': 'View Done',
  'goals.emptyActive': 'No active goals right now.',
  'goals.emptyFuture': 'No goals pushed to future yet.',
  'goals.emptyDone': 'No completed goals yet.',

  // Schedule
  'schedule.title': 'Schedule',
  'schedule.add': 'Add block',
  'schedule.status.planned': 'Planned',
  'schedule.status.active': 'Active',
  'schedule.status.done': 'Done',
  'schedule.status.skipped': 'Skipped',
  'schedule.start': 'Start',
  'schedule.done': 'Done',
  'schedule.skip': 'Skip',
  'schedule.reopen': 'Reopen',

  // Notifications (Reminders)
  'notif.title': 'Notifications',
  'notif.enable': 'Enable notifications',
  'notif.sources': 'Sources',
  'notif.source.calendar': 'Google Calendar',
  'notif.source.blocks': 'Schedule blocks',
  'notif.source.automations': 'Automations',
  'notif.source.clock': 'Clock timers',
  'notif.alerts': 'Alerts',
  'notif.windowsPopup': 'Windows pop-up',
  'notif.speakInCharacter': 'Speak in character',
  'notif.reactScheduleGoals': 'React to schedule & goal actions',
  'notif.spokenWording': 'Spoken wording',
  'notif.wording.llm': 'AI-written',
  'notif.wording.template': 'Template only',
  'notif.sendTest': 'Send test notification',
  'notif.mute': 'Mute',
  'notif.resume': 'Resume',
  'notif.queuedToday': "Today's queued items",
  'notif.badge.calendar': 'Calendar',
  'notif.badge.schedule': 'Schedule',
  'notif.badge.automation': 'Automation',

  // Tweaks tabs & language
  'tweaks.title': 'Tweak Studio',
  'tweaks.tab.stage': 'Stage',
  'tweaks.tab.avatar': 'Avatar',
  'tweaks.tab.voice': 'Voice',
  'tweaks.tab.agent': 'Agent',
  'tweaks.language': 'Language',
  'tweaks.languageHint':
    'Switches interface text and subtitles. Character voice output always stays in Japanese.',
  'tweaks.immediate': 'Immediate',
} as const;

export type MessageKey = keyof typeof MESSAGES_EN;

export const MESSAGES_ZH: Record<MessageKey, string> = {
  // Common actions
  'common.save': '保存',
  'common.cancel': '取消',
  'common.close': '关闭',
  'common.edit': '编辑',
  'common.delete': '删除',
  'common.reset': '重置',
  'common.refresh': '刷新',
  'common.send': '发送',
  'common.stop': '停止',
  'common.retry': '重试',
  'common.undo': '撤销',
  'common.none': '无',
  'common.loading': '加载中...',
  'common.connectingSpace': '正在连接 Daily Space...',

  // TitleBar & lighting
  'titlebar.stage': '舞台',
  'titlebar.grid': '网格',
  'titlebar.auto': '自动',
  'titlebar.day': '白天',
  'titlebar.night': '夜晚',
  'titlebar.audio': '声音',
  'titlebar.muted': '已静音',
  'titlebar.connected': '已连接',
  'titlebar.reconnecting': '重连中',
  'titlebar.geminiWorking': 'Gemini 处理中',
  'titlebar.viewMode': '视图模式',
  'titlebar.cycleLighting': '切换光照模式，当前为 {mode}',
  'titlebar.muteToggle': '静音或取消角色语音',

  // Launcher rails & modal titles
  'nav.goals': '目标',
  'nav.schedule': '日程',
  'nav.calendar': '日历',
  'nav.notifications': '通知',
  'nav.clock': '时钟',
  'nav.weather': '天气',
  'nav.news': '资讯',
  'nav.gemini': 'Gemini',
  'nav.character': '角色',
  'nav.history': '记录',
  'nav.automations': '自动化',
  'nav.plugins': '插件',
  'nav.usage': '用量',
  'nav.tweaks': '设置',
  'nav.silent': '静默',
  'nav.off': '关',
  'nav.geminiModalTitle': 'Gemini 助手',
  'nav.characterModalTitle': '角色与记忆',
  'nav.historyModalTitle': '角色聊天记录',
  'nav.pluginsModalTitle': '插件与工作区',
  'nav.usageModalTitle': '额度与上下文',
  'nav.dropWallpaper': '拖放图片以设为舞台背景',

  // Reaction & celebration pills
  'reaction.active': '进行中',
  'reaction.done': '完成',
  'reaction.skipped': '已跳过',
  'reaction.goal_done': '目标达成！',
  'reaction.goal_future': '未来',
  'reaction.clock_countdown_start': '倒计时开始',
  'reaction.clock_stopwatch_start': '正计时开始',
  'reaction.dismiss': '关闭角色回应',

  // Reminder toasts
  'toast.next': '下次提醒：{leads}',
  'toast.atStart': '开始时',
  'toast.futureStopped': '已停止后续提醒。',
  'toast.keepReminding': '继续提醒',
  'toast.stopReminders': '停止提醒',
  'toast.dismissReminder': '关闭提醒',

  // Goals
  'goals.title': '目标',
  'goals.add': '添加目标',
  'goals.tab.active': '进行中',
  'goals.tab.future': '未来',
  'goals.tab.done': '已完成',
  'goals.doneBtn': '完成',
  'goals.pushFuture': '推迟到未来',
  'goals.activate': '启用',
  'goals.reopen': '重新打开',
  'goals.priority.high': '高',
  'goals.priority.medium': '中',
  'goals.priority.low': '低',
  'goals.completedBanner': '已完成 {title}！',
  'goals.viewDone': '查看已完成',
  'goals.emptyActive': '当前没有进行中的目标。',
  'goals.emptyFuture': '还没有推迟到未来的目标。',
  'goals.emptyDone': '还没有已完成的目标。',

  // Schedule
  'schedule.title': '日程',
  'schedule.add': '添加日程',
  'schedule.status.planned': '计划中',
  'schedule.status.active': '进行中',
  'schedule.status.done': '已完成',
  'schedule.status.skipped': '已跳过',
  'schedule.start': '开始',
  'schedule.done': '完成',
  'schedule.skip': '跳过',
  'schedule.reopen': '重新打开',

  // Notifications (Reminders)
  'notif.title': '通知',
  'notif.enable': '启用通知',
  'notif.sources': '来源',
  'notif.source.calendar': 'Google 日历',
  'notif.source.blocks': '日程安排',
  'notif.source.automations': '自动化',
  'notif.source.clock': '时钟计时',
  'notif.alerts': '提醒方式',
  'notif.windowsPopup': 'Windows 弹窗',
  'notif.speakInCharacter': '角色语音播报',
  'notif.reactScheduleGoals': '响应日程与目标操作',
  'notif.spokenWording': '播报文案方式',
  'notif.wording.llm': 'AI 生成',
  'notif.wording.template': '仅模板',
  'notif.sendTest': '发送测试通知',
  'notif.mute': '静音',
  'notif.resume': '恢复',
  'notif.queuedToday': '今日待提醒项目',
  'notif.badge.calendar': '日历',
  'notif.badge.schedule': '日程',
  'notif.badge.automation': '自动化',

  // Tweaks tabs & language
  'tweaks.title': '外观与设置',
  'tweaks.tab.stage': '舞台',
  'tweaks.tab.avatar': '形象',
  'tweaks.tab.voice': '语音',
  'tweaks.tab.agent': '智能体',
  'tweaks.language': '语言 / Language',
  'tweaks.languageHint': '切换界面与字幕语言。角色语音输出始终保持日语。',
  'tweaks.immediate': '立即隐藏',
};

const CUE_LABELS_ZH: Readonly<Record<CompanionCue, string>> = {
  idle: '待机',
  glad: '开心',
  koufun: '兴奋',
  yaruki: '干劲满满',
  doya: '得意',
  tereru: '害羞',
  piece: '比耶',
  kime: '摆姿势',
  ojigi: '鞠躬',
  yes: '点头',
  no: '摇头',
  think: '思考',
  ask: '询问',
  henji: '回应',
  anshin: '安心',
  odoroku: '惊讶',
  angry: '生气',
  akireru: '无语',
  sad: '难过',
  cry: '哭泣',
  kuyashigaru: '不甘心',
  kobiru: '撒娇',
  yubisasi: '指向',
  kohon: '轻咳',
  clap: '鼓掌',
  bye: '挥手告别',
  akubi: '打哈欠',
  sit: '坐下',
  takawarai: '豪爽大笑',
  niramu: '瞪视',
  yarukinashi: '没干劲',
  tanoshimu: '享受',
  kakutou: '格斗架势',
  tameiki: '叹气',
  komaru: '困扰',
};

const MOOD_LABELS_EN: Readonly<Record<AvatarMood, string>> = {
  neutral: 'Neutral',
  happy: 'Happy',
  thinking: 'Thinking',
  surprised: 'Surprised',
  apologetic: 'Apologetic',
};

const MOOD_LABELS_ZH: Readonly<Record<AvatarMood, string>> = {
  neutral: '平静',
  happy: '开心',
  thinking: '思考',
  surprised: '惊讶',
  apologetic: '抱歉',
};

export function translate(
  lang: UiLanguage,
  key: MessageKey,
  vars?: Readonly<Record<string, string | number>>,
): string {
  const table = lang === 'zh' ? MESSAGES_ZH : MESSAGES_EN;
  let text = table[key] ?? MESSAGES_EN[key];
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}

export function getLocalizedCueLabel(cue: CompanionCue, lang: UiLanguage): string {
  return lang === 'zh' ? CUE_LABELS_ZH[cue] : CUE_LABELS[cue];
}

export function getLocalizedMoodLabel(mood: AvatarMood, lang: UiLanguage): string {
  return lang === 'zh' ? MOOD_LABELS_ZH[mood] : MOOD_LABELS_EN[mood];
}

export function getLocalizedIdolName(
  idol: Pick<IdolRosterEntry, 'name' | 'zhName'> | null | undefined,
  lang: UiLanguage,
  fallback = 'Fujita Kotone',
): string {
  if (!idol) return fallback;
  return lang === 'zh' ? idol.zhName : idol.name;
}

export function getLocalizedIdolShortName(
  idol: Pick<IdolRosterEntry, 'shortName' | 'zhName'> | null | undefined,
  lang: UiLanguage,
  fallback = 'Kotone',
): string {
  if (!idol) return fallback;
  return lang === 'zh' ? idol.zhName : idol.shortName;
}

export interface I18nContextValue {
  readonly lang: UiLanguage;
  readonly locale: 'en-US' | 'zh-CN';
  readonly isZh: boolean;
  t(key: MessageKey, vars?: Readonly<Record<string, string | number>>): string;
  pick(en: string, zh: string): string;
}

function makeI18nValue(lang: UiLanguage): I18nContextValue {
  return {
    lang,
    locale: lang === 'zh' ? 'zh-CN' : 'en-US',
    isZh: lang === 'zh',
    t: (key, vars) => translate(lang, key, vars),
    pick: (en, zh) => (lang === 'zh' ? zh : en),
  };
}

const DEFAULT_I18N = makeI18nValue('en');

const I18nContext = createContext<I18nContextValue>(DEFAULT_I18N);

export function I18nProvider({
  lang,
  children,
}: {
  readonly lang: UiLanguage;
  readonly children: ReactNode;
}) {
  const value = useMemo(() => makeI18nValue(lang), [lang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
