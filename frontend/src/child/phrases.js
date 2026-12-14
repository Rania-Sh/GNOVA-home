// Picks Nova's line locally from the cached phrase pack (works offline). Nova says ONLY approved phrases:
// if the pack has no phrase for a trigger, she says nothing rather than making something up.
const turn = {};
export function pickPhrase(pack, trigger) {
  const list = (pack?.phrases || []).filter((p) => p.trigger === trigger);
  if (!list.length) return null;
  turn[trigger] = ((turn[trigger] ?? -1) + 1) % list.length; // rotate so she doesn't repeat the same line
  return list[turn[trigger]];
}
export const wordsOf = (phrase) => (Array.isArray(phrase?.expected_words) ? phrase.expected_words : []);
