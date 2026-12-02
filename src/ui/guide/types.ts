// The game guide's content model. Content is plain data (see content/), turned into DOM by
// render.ts. Text strings may carry two kinds of inline markup, read by inline.ts:
//   **bold**                 bold text
//   [[topic|link text]]      a link to another topic
//   [[topic#anchor|text]]    a link to a heading (or card) inside a topic
// Nothing else is parsed: no HTML, no markdown library.

import type { FigureBlock } from './figures/types';

/** A small picture from the interface's own icon set. */
export type GuideIcon = 'ore' | 'plate' | 'sphere' | 'tess' | 'power' | 'card' | 'mine' | 'belt' | 'teleporter' | 'meeple' | 'dice' | 'exchange' | 'book'
  // The round end's symbols on the lit buildings (owner's item 13).
  | 'symRunCollect' | 'symRun' | 'symCollect' | 'symClaim' | 'symUpgrade' | 'symLoad' | 'hourglass';

export type Block =
  /** A paragraph. */
  | { readonly k: 'p'; readonly t: string }
  /** A sub-heading; `id` makes it a link target ("topic#id"). */
  | { readonly k: 'h'; readonly t: string; readonly id?: string }
  /** A numbered list. */
  | { readonly k: 'steps'; readonly items: readonly string[] }
  /** A bulleted list. */
  | { readonly k: 'list'; readonly items: readonly string[] }
  /** A small table; wide tables scroll inside their own box. */
  | { readonly k: 'table'; readonly head: readonly string[]; readonly rows: readonly (readonly string[])[]; readonly caption?: string }
  /** A boxed note: a tip, an example, or a warning. */
  | { readonly k: 'note'; readonly t: string; readonly tone?: 'tip' | 'example' | 'warn' }
  /** A row of small pictures with labels. */
  | { readonly k: 'icons'; readonly items: readonly { readonly icon: GuideIcon; readonly label: string }[] }
  /** "How exactly does this work?": collapsed until the reader opens it. */
  | { readonly k: 'details'; readonly title?: string; readonly blocks: readonly Block[] }
  /** A line with a button that opens the introduction for new players (intro/), over the guide. */
  | { readonly k: 'intro'; readonly t: string; readonly button: string }
  /** One rule as it was and as it is now. */
  | { readonly k: 'change'; readonly title: string; readonly before: string; readonly now: string; readonly beforeLabel?: string; readonly nowLabel?: string }
  /** A picture drawn from the game's own pieces (figures/types.ts). */
  | FigureBlock;

export interface Topic {
  /** Unique, used in links ("belts", "cards#sinkHole"). */
  readonly id: string;
  readonly title: string;
  /** One line for the table of contents. */
  readonly summary: string;
  readonly blocks: readonly Block[];
  /** Related topics, listed at the end of the page. */
  readonly see?: readonly string[];
}

/** A group of topics in the table of contents. */
export interface Section {
  readonly title: string;
  readonly topics: readonly string[];
}

export interface Guide {
  readonly sections: readonly Section[];
  readonly topics: readonly Topic[];
}

/** One rule as the earlier rules version had it and as this one has it, written for players. */
export interface RuleChange {
  readonly title: string;
  /** The rule in the version compared with (for the oldest section: the printed rulebook). */
  readonly before: string;
  /** The rule in this version. */
  readonly now: string;
  /** Where the guide explains the rule as it is now. */
  readonly see?: string;
}

/** The changes of one rules version about one theme ("Setup", "Mines", ...). */
export interface RuleTheme {
  /** Part of the heading's link target: "changes#v0.70-setup". */
  readonly id: string;
  readonly subject: string;
  readonly entries: readonly RuleChange[];
}

/** One rules version in the change log. Newer versions go at the top of the list. */
export interface RulesVersionLog {
  /** "0.70" */
  readonly version: string;
  /** The version this one is compared with: the one before it, or the printed rulebook's. */
  readonly comparedWith: string;
  /** One line. */
  readonly summary: string;
  /** In the order a player meets them. */
  readonly themes: readonly RuleTheme[];
}
