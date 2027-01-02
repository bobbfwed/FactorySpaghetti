// The kinds of spoken line (what a player can switch off, one switch each under "Voice" in the game
// menu) and the ids of the lines. Plain data, no imports: the start menu, the game screens and the
// introduction's chunk all use it.

/** The kinds, in the order of their switches. */
export const VOICE_KINDS = ['intro', 'turn', 'round', 'waiting', 'time', 'card'] as const;
export type VoiceKind = typeof VOICE_KINDS[number];

/** The label of each kind's switch in the game menu. */
export const VOICE_KIND_LABEL: Readonly<Record<VoiceKind, string>> = {
  intro: 'The introduction',
  turn: 'Your turn',
  round: 'End of round, last round, and game over',
  waiting: 'The other players are waiting for you',
  time: 'Ten seconds left',
  card: 'A Leverage card played on you',
};

/** The kinds that show the spoken-notification notice (with "Don't say this again") while spoken. */
export const NOTICE_KINDS: ReadonlySet<VoiceKind> = new Set<VoiceKind>(['turn', 'round', 'waiting', 'time', 'card']);

/** The note under the "Voice" switch. */
export const VOICE_NOTE = 'Spoken prompts: the introduction, your turn, time running out';

/** Where a kind switched off is switched back on, said by the notice. */
export const VOICE_BACK_ON_TEXT = 'Switched off. You can switch it back on under Voice in the game menu.';

/** A well-formed line id: lowercase letters, digits, dots and hyphens. */
export const LINE_ID = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;

/** The id of the line that reads introduction step `index` (0-based): "intro.01", "intro.02", … */
export function introLineId(index: number): string {
  return `intro.${String(index + 1).padStart(2, '0')}`;
}

/** The kind of a line, from its id (null for an id of no known kind). */
export function kindOf(id: string): VoiceKind | null {
  if (id.startsWith('intro.')) return 'intro';
  if (id.startsWith('turn.')) return 'turn';
  if (id.startsWith('round.') || id === 'over' || id.startsWith('over.')) return 'round';
  if (id.startsWith('wait.')) return 'waiting';
  if (id.startsWith('time.')) return 'time';
  if (id.startsWith('card.')) return 'card';
  return null;
}

/** "netSurplusSellOff" -> "net-surplus-sell-off". */
export function cardLineId(card: string): string {
  return `card.${card.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`;
}
