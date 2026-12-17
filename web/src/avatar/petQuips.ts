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

export function pickNextPetQuip(
  lastIndex: number,
  random: () => number = Math.random,
): { readonly index: number; readonly text: string } {
  const count = PET_QUIPS.length;
  if (count <= 1) {
    return { index: 0, text: PET_QUIPS[0] ?? 'Yahho!' };
  }
  let idx = Math.floor(random() * count);
  if (idx === lastIndex) {
    idx = (idx + 1) % count;
  }
  return { index: idx, text: PET_QUIPS[idx]! };
}
