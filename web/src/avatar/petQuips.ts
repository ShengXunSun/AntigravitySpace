import type { AvatarClickZone } from '@astra/shared';

export const PET_QUIPS: readonly string[] = [
  'Yahho! Ready to check today?',
  'Hey! That tickles, stop it!',
  'Hehe, need a quick breather?',
  'You are doing great today!',
  'Snack break or next goal first?',
  'I am right here if you want to chat.',
  'Stretch your shoulders a little!',
  'Hey, let us cheer each other on!',
  'Nice timing! I just finished warming up.',
  'One step at a time, okay?',
];

export const HEAD_PAT_QUIPS: readonly string[] = [
  'H-hey, Producer! You are going to mess up my braids!',
  'Ehehe... well, if you insist, just for a second.',
  'Whoa, sudden headpat! Are you praising me for something?',
  'Mmm, okay, that actually feels pretty nice.',
  'Hey! I am not a little kid anymore... thank you, though.',
  "You can pat me twice after we clear today's goals!",
];

export const BODY_POKE_QUIPS: readonly string[] = [
  'Wah! You startled me!',
  'Yahho! Need me for something, Producer?',
  'Hey, that tickles! Use the chat bar if you want to talk!',
  'Ta-da! Ready whenever you are!',
  'Ooh, checking if I am still awake? Always!',
  'Hehe, snack break or next task first?',
];

function pickFromList(
  list: readonly string[],
  lastIndex: number,
  random: () => number,
): { readonly index: number; readonly text: string } {
  const count = list.length;
  if (count <= 1) {
    return { index: 0, text: list[0] ?? 'Yahho!' };
  }
  let idx = Math.floor(Math.max(0, Math.min(0.999999, random())) * count);
  if (idx === lastIndex) {
    idx = (idx + 1) % count;
  }
  return { index: idx, text: list[idx]! };
}

export function pickNextPetQuip(
  lastIndex: number,
  random: () => number = Math.random,
): { readonly index: number; readonly text: string } {
  return pickFromList(PET_QUIPS, lastIndex, random);
}

export function pickNextZoneQuip(
  zone: AvatarClickZone,
  lastIndex: number,
  random: () => number = Math.random,
): { readonly index: number; readonly text: string } {
  const pool = zone === 'head' ? HEAD_PAT_QUIPS : BODY_POKE_QUIPS;
  return pickFromList(pool, lastIndex, random);
}
