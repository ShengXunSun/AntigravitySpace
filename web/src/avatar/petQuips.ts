import type { AvatarClickZone } from '@antigravity-space/shared';

export interface ZoneQuip {
  readonly spoken: string;
  readonly subtitle: string;
  readonly styleCaption: string;
  readonly voice: string;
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
    spoken: '[shy, flustered]も、もうっ、プロデューサー！三つ編みがくずれちゃうよー！',
    subtitle: 'H-hey, プロデューサー! You are going to mess up my braids!',
    styleCaption: '少し照れて慌てながら、甘えるように抗議する話し方。',
    voice: 'kotone_soft',
  },
  {
    spoken: '[soft breathy giggle][shy, warm]えへへ……プロデューサーがどうしてもって言うなら、ちょっとだけね。',
    subtitle: 'Ehehe... well, if you insist, プロデューサー, just for a second.',
    styleCaption: 'くすぐったそうに笑いながら、やさしく控えめに返す話し方。',
    voice: 'kotone_soft',
  },
  {
    spoken: '[surprised, cheerful]わっ、急に頭なでるなんて！プロデューサー、なにか褒めてくれるの？',
    subtitle: 'Whoa, sudden headpat! Are you praising me for something, プロデューサー?',
    styleCaption: '不意を突かれて少し驚きつつ、うれしそうに弾む話し方。',
    voice: 'kotone_happy',
  },
  {
    spoken: '[soft, gentle]んー、プロデューサーになでられると、なんだか落ち着くなあ。',
    subtitle: 'Mmm, getting patted by you actually feels pretty calming, プロデューサー.',
    styleCaption: 'ほっと力を抜いて、ゆったりと穏やかに話す調子。',
    voice: 'kotone_gentle',
  },
  {
    spoken: '[warm, teasing]こらっ、プロデューサー！もう子どもじゃないんだから……[soft, warm]ありがとね。',
    subtitle: 'Hey, プロデューサー! I am not a little kid anymore... thank you, though.',
    styleCaption: '軽くたしなめてから、最後はやわらかくお礼を言う話し方。',
    voice: 'kotone_gentle',
  },
  {
    spoken: '[cheerful, animated]今日の目標ぜんぶクリアしたら、もう二回なでてね、プロデューサー！',
    subtitle: "After we clear today's goals, pat me twice more, プロデューサー!",
    styleCaption: '明るく張り切って、元気よくおねだりする話し方。',
    voice: 'kotone_happy',
  },
];

export const BODY_POKE_QUIPS: readonly ZoneQuip[] = [
  {
    spoken: '[gasp][surprised]わっ！びっくりしたよ、プロデューサー！',
    subtitle: 'Wah! You startled me, プロデューサー!',
    styleCaption: '急に驚いて、少し速めに声を上げる話し方。',
    voice: 'kotone',
  },
  {
    spoken: '[cheerful, animated]やっほー、プロデューサー！なにか用事かな？',
    subtitle: 'Yahho, プロデューサー! Need me for something?',
    styleCaption: '軽やかで親しみやすく、明るく呼びかける話し方。',
    voice: 'kotone_happy',
  },
  {
    spoken: '[warm, teasing]もう、くすぐったいってば！プロデューサー、お話しなら入力してね！',
    subtitle: 'Hey, that tickles! Type in the chat bar if you want to talk, プロデューサー!',
    styleCaption: 'くすぐったそうに少し笑い混じりで、楽しく突っ込む話し方。',
    voice: 'kotone_happy',
  },
  {
    spoken: '[excited, energetic]じゃーん！プロデューサー、いつでも準備ばっちりだよっ！',
    subtitle: 'Ta-da! Ready whenever you are, プロデューサー!',
    styleCaption: '自信満々でテンション高く、勢いよく決める話し方。',
    voice: 'kotone_excited',
  },
  {
    spoken: '[excited, cheerful]おっ、起きてるかチェック？いつでも元気だよ、プロデューサー！',
    subtitle: 'Ooh, checking if I am still awake? Always energetic, プロデューサー!',
    styleCaption: 'はつらつとテンポよく、張り切って答える話し方。',
    voice: 'kotone_excited',
  },
  {
    spoken: '[soft breathy giggle][cheerful]えへへ、プロデューサー、休憩にする？それとも次のタスク？',
    subtitle: 'Hehe, break time or the next task first, プロデューサー?',
    styleCaption: '明るくやさしく笑いかけながら、気さくに尋ねる話し方。',
    voice: 'kotone_happy',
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
  readonly styleCaption: string;
  readonly voice: string;
  readonly text: string;
} {
  const pool = zone === 'head' ? HEAD_PAT_QUIPS : BODY_POKE_QUIPS;
  const idx = pickIndex(pool.length, lastIndex, random);
  const item = pool[idx] ?? HEAD_PAT_QUIPS[0]!;
  return {
    index: idx,
    spoken: item.spoken,
    subtitle: item.subtitle,
    styleCaption: item.styleCaption,
    voice: item.voice,
    text: item.spoken,
  };
}
