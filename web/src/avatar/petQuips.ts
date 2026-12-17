import type { AvatarClickZone } from '@antigravity-space/shared';

export interface ZoneQuip {
  readonly spoken: string;
  readonly subtitle: string;
}

export const PET_QUIPS: readonly string[] = [
  'やっほー、プロデューサー！今日の予定チェックしよっか？',
  'もう、プロデューサーったら、くすぐったいよっ！',
  'えへへ、プロデューサー、ちょっとひと休みする？',
  'プロデューサー、今日もすっごくがんばってるね！',
  'おやつにする？それとも次の目標からやる、プロデューサー？',
  'お話ししたくなったら、いつでも呼んでね、プロデューサー！',
  'プロデューサー、ほらほら、ちょっと肩まわしてストレッチ！',
  'よしっ、今日もいっしょに応援し合お、プロデューサー！',
  'ナイスタイミング、プロデューサー！ちょうど準備できたところ！',
  'あせらず一歩ずついこっか、プロデューサー？',
];

export const HEAD_PAT_QUIPS: readonly ZoneQuip[] = [
  {
    spoken: 'も、もうっ、プロデューサー！三つ編みがくずれちゃうよー！',
    subtitle: 'H-hey, プロデューサー! You are going to mess up my braids!',
  },
  {
    spoken: 'えへへ…プロデューサーがどうしてもって言うなら、ちょっとだけね。',
    subtitle: 'Ehehe... well, if you insist, プロデューサー, just for a second.',
  },
  {
    spoken: 'わっ、急に頭なでるなんて！プロデューサー、なにか褒めてくれるの？',
    subtitle: 'Whoa, sudden headpat! Are you praising me for something, プロデューサー?',
  },
  {
    spoken: 'んー、プロデューサーになでられると、なんだか落ち着くなあ。',
    subtitle: 'Mmm, getting patted by you actually feels pretty calming, プロデューサー.',
  },
  {
    spoken: 'こらっ、プロデューサー！もう子どもじゃないんだから…ありがとね。',
    subtitle: 'Hey, プロデューサー! I am not a little kid anymore... thank you, though.',
  },
  {
    spoken: '今日の目標ぜんぶクリアしたら、もう二回なでてね、プロデューサー！',
    subtitle: "After we clear today's goals, pat me twice more, プロデューサー!",
  },
];

export const BODY_POKE_QUIPS: readonly ZoneQuip[] = [
  {
    spoken: 'わっ！びっくりしたよ、プロデューサー！',
    subtitle: 'Wah! You startled me, プロデューサー!',
  },
  {
    spoken: 'やっほー、プロデューサー！なにか用事かな？',
    subtitle: 'Yahho, プロデューサー! Need me for something?',
  },
  {
    spoken: 'もう、くすぐったいってば！プロデューサー、お話しなら入力してね！',
    subtitle: 'Hey, that tickles! Type in the chat bar if you want to talk, プロデューサー!',
  },
  {
    spoken: 'じゃーん！プロデューサー、いつでも準備ばっちりだよっ！',
    subtitle: 'Ta-da! Ready whenever you are, プロデューサー!',
  },
  {
    spoken: 'おっ、起きてるかチェック？いつでも元気だよ、プロデューサー！',
    subtitle: 'Ooh, checking if I am still awake? Always energetic, プロデューサー!',
  },
  {
    spoken: 'えへへ、プロデューサー、休憩にする？それとも次のタスク？',
    subtitle: 'Hehe, break time or the next task first, プロデューサー?',
  },
];

function pickIndex(count: number, lastIndex: number, random: () => number): number {
  if (count <= 1) return 0;
  let idx = Math.floor(Math.max(0, Math.min(0.999999, random())) * count);
  if (idx === lastIndex) {
    idx = (idx + 1) % count;
  }
  return idx;
}

export function pickNextPetQuip(
  lastIndex: number,
  random: () => number = Math.random,
): { readonly index: number; readonly text: string } {
  const idx = pickIndex(PET_QUIPS.length, lastIndex, random);
  return { index: idx, text: PET_QUIPS[idx] ?? 'やっほー、プロデューサー！' };
}

export function pickNextZoneQuip(
  zone: AvatarClickZone,
  lastIndex: number,
  random: () => number = Math.random,
): {
  readonly index: number;
  readonly spoken: string;
  readonly subtitle: string;
  readonly text: string;
} {
  const pool = zone === 'head' ? HEAD_PAT_QUIPS : BODY_POKE_QUIPS;
  const idx = pickIndex(pool.length, lastIndex, random);
  const item = pool[idx] ?? {
    spoken: 'やっほー、プロデューサー！',
    subtitle: 'Yahho, プロデューサー!',
  };
  return { index: idx, spoken: item.spoken, subtitle: item.subtitle, text: item.spoken };
}
