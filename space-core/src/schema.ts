import { z } from 'zod';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function isValidLocalDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) {
    return false;
  }
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export function isValidLocalTime(value: string): boolean {
  return HHMM_PATTERN.test(value);
}

export function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isValidTimezone(timezone: string): boolean {
  const trimmed = timezone.trim();
  if (trimmed.length === 0) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

export const LocalDateSchema = z
  .string()
  .regex(DATE_PATTERN, 'Expected date formatted as YYYY-MM-DD')
  .refine(isValidLocalDate, 'Invalid calendar date');

export const LocalTimeSchema = z
  .string()
  .regex(HHMM_PATTERN, 'Expected time formatted as HH:mm between 00:00 and 23:59');

export const HttpUrlSchema = z
  .string()
  .trim()
  .refine(isSafeHttpUrl, 'URL must use http or https');

export const IsoTimestampSchema = z.string().datetime({ offset: true });

export const TimezoneSchema = z
  .string()
  .trim()
  .min(1)
  .refine(isValidTimezone, 'Invalid IANA timezone');

export const WidgetIdSchema = z.enum([
  'clock_now',
  'weather',
  'goals',
  'schedule',
  'calendar',
  'reminders',
  'news',
]);

export const WidgetSpanSchema = z.enum(['half', 'full']);

export const WidgetPlacementSchema = z.object({
  id: WidgetIdSchema,
  enabled: z.boolean(),
  order: z.number().int().min(0),
  span: WidgetSpanSchema,
});

export const WeekdaySchema = z.number().int().min(0).max(6);

export const SpaceProfileSchema = z
  .object({
    id: z.string().trim().min(1),
    name: z.string().trim().min(1).max(80),
    activeDays: z.array(WeekdaySchema).max(7),
    widgets: z.array(WidgetPlacementSchema),
  })
  .refine(
    (profile) => new Set(profile.widgets.map((widget) => widget.id)).size === profile.widgets.length,
    { message: 'Profile widget IDs must be unique', path: ['widgets'] },
  );

export const GoalPrioritySchema = z.enum(['high', 'medium', 'low']);

export const GoalStatusSchema = z.enum(['active', 'future', 'done']);

export const DailyGoalSchema = z
  .object({
    id: z.string().trim().min(1),
    title: z.string().trim().min(1).max(200),
    priority: GoalPrioritySchema,
    done: z.boolean().optional(),
    status: GoalStatusSchema.optional(),
    targetDate: LocalDateSchema.nullable().optional(),
    notes: z.string().max(2000).default(''),
    createdAt: IsoTimestampSchema,
    completedAt: IsoTimestampSchema.nullable().optional(),
    updatedAt: IsoTimestampSchema.optional(),
  })
  .transform((goal) => {
    const status = goal.status ?? (goal.done ? 'done' : 'active');
    const done = status === 'done';
    return {
      id: goal.id,
      title: goal.title,
      priority: goal.priority,
      done,
      status,
      targetDate: goal.targetDate ?? null,
      notes: goal.notes,
      createdAt: goal.createdAt,
      completedAt: done ? (goal.completedAt ?? goal.updatedAt ?? goal.createdAt) : null,
      updatedAt: goal.updatedAt ?? goal.createdAt,
    };
  });

export const GoalSchema = DailyGoalSchema;

export const BlockStatusSchema = z.enum(['planned', 'active', 'done', 'skipped']);

export const RemindLeadMinutesSchema = z.union([
  z.literal(0),
  z.literal(5),
  z.literal(10),
  z.literal(15),
]);

export const TimedItemSpeechModeSchema = z.enum(['llm', 'template']);

export const TimedItemNotificationSchema = z.object({
  leadMinutes: z.array(z.number().int().min(0).max(120)).default([0]),
  windowsPopup: z.boolean().optional(),
  speakInCharacter: z.boolean().optional(),
  speechMode: TimedItemSpeechModeSchema.optional(),
});

const TimeBlockFieldsSchema = z.object({
  id: z.string().trim().min(1),
  startTime: LocalTimeSchema,
  endTime: LocalTimeSchema,
  title: z.string().trim().min(1).max(200),
  instruction: z.string().max(4000),
  status: BlockStatusSchema,
  goalId: z.string().trim().min(1).nullable(),
  remindLeadMinutes: RemindLeadMinutesSchema,
  notification: TimedItemNotificationSchema.optional(),
  triggerAgentCheckIn: z.boolean(),
});

export const TimeBlockSchema = TimeBlockFieldsSchema.refine(
  (block) => block.startTime < block.endTime,
  { message: 'startTime must be strictly before endTime', path: ['endTime'] },
);

export const CalendarEventItemSchema = z.object({
  id: z.string().trim().min(1),
  summary: z.string().trim().max(300),
  startIso: z.union([IsoTimestampSchema, LocalDateSchema]),
  endIso: z.union([IsoTimestampSchema, LocalDateSchema]),
  allDay: z.boolean(),
  location: z.string().max(500),
  htmlLink: z.union([HttpUrlSchema, z.literal('')]),
});

export const NewsLinkSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1).max(100),
  url: HttpUrlSchema,
  rssUrl: HttpUrlSchema.nullable(),
  category: z.string().trim().max(60),
});

export const NewsHeadlineSchema = z.object({
  id: z.string().trim().min(1),
  sourceId: z.string().trim().min(1),
  sourceName: z.string().trim().min(1),
  title: z.string().trim().min(1).max(400),
  url: HttpUrlSchema,
  publishedAt: IsoTimestampSchema.nullable(),
});

export const NewsFeedErrorSchema = z.object({
  sourceId: z.string().trim().min(1),
  sourceName: z.string().trim().min(1),
  message: z.string().min(1),
});

export const WeatherIconKeySchema = z.enum([
  'sun',
  'partly-cloudy',
  'cloud',
  'fog',
  'drizzle',
  'rain',
  'snow',
  'showers',
  'thunderstorm',
  'unknown',
]);

export const WeatherSnapshotSchema = z.object({
  locationName: z.string().trim().min(1),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  temperatureC: z.number().finite(),
  apparentTemperatureC: z.number().finite(),
  highC: z.number().finite(),
  lowC: z.number().finite(),
  weatherCode: z.number().int(),
  conditionLabel: z.string().min(1),
  icon: WeatherIconKeySchema,
  windSpeedKmh: z.number().finite().min(0),
  humidityPercent: z.number().finite().min(0).max(100).nullable(),
  isDay: z.boolean(),
  fetchedAt: IsoTimestampSchema,
  stale: z.boolean(),
});

export const GeocodedCitySchema = z.object({
  id: z.number().int(),
  name: z.string().min(1),
  country: z.string(),
  admin1: z.string().nullable(),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  timezone: z.string().nullable(),
  label: z.string().min(1),
});

export const DailyPlanSchema = z.object({
  date: LocalDateSchema,
  goals: z.array(DailyGoalSchema).max(100),
  blocks: z.array(TimeBlockSchema).max(100),
  calendarEvents: z.array(CalendarEventItemSchema).max(200),
  calendarSyncedAt: IsoTimestampSchema.nullable(),
});

export const TempUnitSchema = z.enum(['C', 'F']);

export const SpaceSettingsSchema = z.object({
  timezone: TimezoneSchema,
  locationName: z.string().trim().min(1).max(120),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  tempUnit: TempUnitSchema,
  reminderLeadMinutes: RemindLeadMinutesSchema,
});

export const SpaceStoreStateSchema = z.object({
  schemaVersion: z.literal(1),
  activeProfileId: z.string().trim().min(1),
  autoSwitchProfileByDay: z.boolean(),
  settings: SpaceSettingsSchema,
  profiles: z.array(SpaceProfileSchema).min(1).max(20),
  newsLinks: z.array(NewsLinkSchema).max(50),
  goals: z.array(DailyGoalSchema).max(200).default([]),
  days: z.record(LocalDateSchema, DailyPlanSchema),
});

export const SpaceCacheStateSchema = z.object({
  schemaVersion: z.literal(1),
  weather: WeatherSnapshotSchema.nullable(),
  news: z.object({
    fetchedAt: IsoTimestampSchema.nullable(),
    headlines: z.array(NewsHeadlineSchema),
    errors: z.array(NewsFeedErrorSchema),
  }),
});

export const BlockConflictSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('calendar'),
    blockId: z.string().min(1),
    calendarEventId: z.string().min(1),
    calendarSummary: z.string(),
    overlapStart: LocalTimeSchema,
    overlapEnd: LocalTimeSchema,
    overlapMinutes: z.number().int().min(1),
  }),
  z.object({
    kind: z.literal('block'),
    blockId: z.string().min(1),
    otherBlockId: z.string().min(1),
    otherBlockTitle: z.string(),
    overlapStart: LocalTimeSchema,
    overlapEnd: LocalTimeSchema,
    overlapMinutes: z.number().int().min(1),
  }),
]);

export const NowAndNextSchema = z.object({
  currentTime: LocalTimeSchema,
  activeBlock: TimeBlockSchema.nullable(),
  nextBlock: TimeBlockSchema.nullable(),
  activeRemainingMinutes: z.number().int().min(0).nullable(),
  nextStartsInMinutes: z.number().int().min(0).nullable(),
  progressRatio: z.number().min(0).max(1).nullable(),
});

export const SpaceSnapshotSchema = z.object({
  generatedAt: IsoTimestampSchema,
  date: LocalDateSchema,
  todayDate: LocalDateSchema,
  activeProfile: SpaceProfileSchema,
  profiles: z.array(SpaceProfileSchema),
  autoSwitchProfileByDay: z.boolean(),
  settings: SpaceSettingsSchema,
  goals: z.array(DailyGoalSchema),
  plan: DailyPlanSchema,
  nowAndNext: NowAndNextSchema,
  conflicts: z.array(BlockConflictSchema),
  newsLinks: z.array(NewsLinkSchema),
  weather: WeatherSnapshotSchema.nullable(),
  headlines: z.array(NewsHeadlineSchema),
  newsFetchedAt: IsoTimestampSchema.nullable(),
});

export const SpaceRangeDaySchema = z.object({
  date: LocalDateSchema,
  plan: DailyPlanSchema,
  conflicts: z.array(BlockConflictSchema),
});

export const SpaceRangeSnapshotSchema = z.object({
  generatedAt: IsoTimestampSchema,
  startDate: LocalDateSchema,
  endDate: LocalDateSchema,
  todayDate: LocalDateSchema,
  timezone: TimezoneSchema,
  days: z.array(SpaceRangeDaySchema).max(42),
});

export const GoalDraftSchema = z.object({
  id: z.string().trim().min(1).optional(),
  title: z.string().trim().min(1).max(200),
  priority: GoalPrioritySchema.optional(),
  done: z.boolean().optional(),
  status: GoalStatusSchema.optional(),
  targetDate: LocalDateSchema.nullable().optional(),
  notes: z.string().max(2000).optional(),
});

export const TimeBlockDraftSchema = z
  .object({
    id: z.string().trim().min(1).optional(),
    startTime: LocalTimeSchema,
    endTime: LocalTimeSchema,
    title: z.string().trim().min(1).max(200),
    instruction: z.string().max(4000).optional(),
    status: BlockStatusSchema.optional(),
    goalId: z.string().trim().min(1).nullable().optional(),
    remindLeadMinutes: RemindLeadMinutesSchema.optional(),
    notification: TimedItemNotificationSchema.optional(),
    triggerAgentCheckIn: z.boolean().optional(),
  })
  .refine((block) => block.startTime < block.endTime, {
    message: 'startTime must be strictly before endTime',
    path: ['endTime'],
  });

export const CalendarEventInputSchema = z.object({
  id: z.string().trim().min(1),
  summary: z.string().trim().max(300),
  startIso: z.union([IsoTimestampSchema, LocalDateSchema]),
  endIso: z.union([IsoTimestampSchema, LocalDateSchema]),
  allDay: z.boolean(),
  location: z.string().max(500).optional(),
  htmlLink: z.union([HttpUrlSchema, z.literal('')]).optional(),
});

export const NewsLinkDraftSchema = z.object({
  id: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1).max(100),
  url: HttpUrlSchema,
  rssUrl: HttpUrlSchema.nullable().optional(),
  category: z.string().trim().max(60).optional(),
});

export const SpaceMutationSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('toggle_goal'),
    date: LocalDateSchema.optional(),
    goalId: z.string().trim().min(1),
    done: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('set_goal_status'),
    goalId: z.string().trim().min(1),
    status: GoalStatusSchema,
    targetDate: LocalDateSchema.nullable().optional(),
  }),
  z.object({
    kind: z.literal('set_goal_priority'),
    goalId: z.string().trim().min(1),
    priority: GoalPrioritySchema,
  }),
  z.object({
    kind: z.literal('upsert_goal'),
    date: LocalDateSchema.optional(),
    goal: GoalDraftSchema,
  }),
  z.object({
    kind: z.literal('delete_goal'),
    date: LocalDateSchema.optional(),
    goalId: z.string().trim().min(1),
  }),
  z.object({
    kind: z.literal('set_goals'),
    date: LocalDateSchema.optional(),
    goals: z.array(GoalDraftSchema).max(200),
    replace: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('carry_over_goals'),
    fromDate: LocalDateSchema,
    toDate: LocalDateSchema,
  }),
  z.object({
    kind: z.literal('upsert_block'),
    date: LocalDateSchema,
    targetDate: LocalDateSchema.optional(),
    block: TimeBlockDraftSchema,
  }),
  z.object({
    kind: z.literal('set_block_status'),
    date: LocalDateSchema,
    blockId: z.string().trim().min(1),
    status: BlockStatusSchema,
  }),
  z.object({
    kind: z.literal('delete_block'),
    date: LocalDateSchema,
    blockId: z.string().trim().min(1),
  }),
  z.object({
    kind: z.literal('plan_day'),
    date: LocalDateSchema,
    blocks: z.array(TimeBlockDraftSchema).max(100),
    replace: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('sync_calendar'),
    date: LocalDateSchema,
    events: z.array(CalendarEventInputSchema).max(200),
    syncedAt: IsoTimestampSchema.optional(),
  }),
  z.object({
    kind: z.literal('update_widget'),
    profileId: z.string().trim().min(1).optional(),
    widgetId: WidgetIdSchema,
    enabled: z.boolean().optional(),
    span: WidgetSpanSchema.optional(),
  }),
  z.object({
    kind: z.literal('reorder_widgets'),
    profileId: z.string().trim().min(1).optional(),
    orderedIds: z.array(WidgetIdSchema).min(1),
  }),
  z.object({
    kind: z.literal('set_active_profile'),
    profileId: z.string().trim().min(1),
    disableAutoSwitch: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('set_auto_switch_profile'),
    enabled: z.boolean(),
  }),
  z.object({
    kind: z.literal('upsert_profile'),
    profile: SpaceProfileSchema,
  }),
  z.object({
    kind: z.literal('update_settings'),
    settings: SpaceSettingsSchema.partial(),
  }),
  z.object({
    kind: z.literal('add_news_link'),
    link: NewsLinkDraftSchema,
  }),
  z.object({
    kind: z.literal('delete_news_link'),
    linkId: z.string().trim().min(1),
  }),
]);

export type WidgetId = z.infer<typeof WidgetIdSchema>;
export type WidgetSpan = z.infer<typeof WidgetSpanSchema>;
export type WidgetPlacement = z.infer<typeof WidgetPlacementSchema>;
export type SpaceProfile = z.infer<typeof SpaceProfileSchema>;
export type GoalPriority = z.infer<typeof GoalPrioritySchema>;
export type GoalStatus = z.infer<typeof GoalStatusSchema>;
export type DailyGoal = z.infer<typeof DailyGoalSchema>;
export type Goal = DailyGoal;
export type BlockStatus = z.infer<typeof BlockStatusSchema>;
export type RemindLeadMinutes = z.infer<typeof RemindLeadMinutesSchema>;
export type TimedItemSpeechMode = z.infer<typeof TimedItemSpeechModeSchema>;
export type TimedItemNotification = z.infer<typeof TimedItemNotificationSchema>;
export type TimeBlock = z.infer<typeof TimeBlockSchema>;
export type CalendarEventItem = z.infer<typeof CalendarEventItemSchema>;
export type NewsLink = z.infer<typeof NewsLinkSchema>;
export type NewsHeadline = z.infer<typeof NewsHeadlineSchema>;
export type NewsFeedError = z.infer<typeof NewsFeedErrorSchema>;
export type WeatherIconKey = z.infer<typeof WeatherIconKeySchema>;
export type WeatherSnapshot = z.infer<typeof WeatherSnapshotSchema>;
export type GeocodedCity = z.infer<typeof GeocodedCitySchema>;
export type DailyPlan = z.infer<typeof DailyPlanSchema>;
export type TempUnit = z.infer<typeof TempUnitSchema>;
export type SpaceSettings = z.infer<typeof SpaceSettingsSchema>;
export type SpaceStoreState = z.infer<typeof SpaceStoreStateSchema>;
export type SpaceCacheState = z.infer<typeof SpaceCacheStateSchema>;
export type BlockConflict = z.infer<typeof BlockConflictSchema>;
export type NowAndNext = z.infer<typeof NowAndNextSchema>;
export type SpaceSnapshot = z.infer<typeof SpaceSnapshotSchema>;
export type SpaceRangeDay = z.infer<typeof SpaceRangeDaySchema>;
export type SpaceRangeSnapshot = z.infer<typeof SpaceRangeSnapshotSchema>;
export type GoalDraft = z.infer<typeof GoalDraftSchema>;
export type TimeBlockDraft = z.infer<typeof TimeBlockDraftSchema>;
export type CalendarEventInput = z.infer<typeof CalendarEventInputSchema>;
export type NewsLinkDraft = z.infer<typeof NewsLinkDraftSchema>;
export type SpaceMutation = z.infer<typeof SpaceMutationSchema>;

function detectSystemTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof tz === 'string' && isValidTimezone(tz) ? tz : 'UTC';
  } catch {
    return 'UTC';
  }
}

export function createDefaultState(): SpaceStoreState {
  return {
    schemaVersion: 1,
    activeProfileId: 'workday',
    autoSwitchProfileByDay: true,
    settings: {
      timezone: detectSystemTimezone(),
      locationName: 'London',
      latitude: 51.5072,
      longitude: -0.1276,
      tempUnit: 'C',
      reminderLeadMinutes: 5,
    },
    profiles: [
      {
        id: 'workday',
        name: 'Workday',
        activeDays: [1, 2, 3, 4, 5],
        widgets: [
          { id: 'clock_now', enabled: true, order: 0, span: 'full' },
          { id: 'weather', enabled: true, order: 1, span: 'half' },
          { id: 'goals', enabled: true, order: 2, span: 'half' },
          { id: 'schedule', enabled: true, order: 3, span: 'half' },
          { id: 'calendar', enabled: true, order: 4, span: 'half' },
          { id: 'reminders', enabled: true, order: 5, span: 'half' },
          { id: 'news', enabled: true, order: 6, span: 'half' },
        ],
      },
      {
        id: 'weekend',
        name: 'Weekend',
        activeDays: [0, 6],
        widgets: [
          { id: 'clock_now', enabled: true, order: 0, span: 'full' },
          { id: 'weather', enabled: true, order: 1, span: 'half' },
          { id: 'news', enabled: true, order: 2, span: 'half' },
          { id: 'goals', enabled: true, order: 3, span: 'half' },
          { id: 'calendar', enabled: true, order: 4, span: 'half' },
          { id: 'reminders', enabled: true, order: 5, span: 'half' },
          { id: 'schedule', enabled: false, order: 6, span: 'half' },
        ],
      },
    ],
    newsLinks: [
      {
        id: 'bbc-news',
        name: 'BBC News',
        url: 'https://www.bbc.com/news',
        rssUrl: 'https://feeds.bbci.co.uk/news/rss.xml',
        category: 'World',
      },
      {
        id: 'hacker-news',
        name: 'Hacker News',
        url: 'https://news.ycombinator.com',
        rssUrl: 'https://hnrss.org/frontpage?count=10',
        category: 'Tech',
      },
      {
        id: 'reuters',
        name: 'Reuters',
        url: 'https://www.reuters.com',
        rssUrl: null,
        category: 'World',
      },
      {
        id: 'ap-news',
        name: 'AP News',
        url: 'https://apnews.com',
        rssUrl: null,
        category: 'World',
      },
    ],
    goals: [],
    days: {},
  } satisfies SpaceStoreState;
}

export function createDefaultCache(): SpaceCacheState {
  return {
    schemaVersion: 1,
    weather: null,
    news: {
      fetchedAt: null,
      headlines: [],
      errors: [],
    },
  } satisfies SpaceCacheState;
}
