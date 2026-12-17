// The player colours: the one place they are defined. Seat order is colour order (seat 1 blue,
// seat 2 red, ...), and the order is part of the save link format (linkCodec.ts writes a colour
// as its place in this list): add a colour at the end, never reorder.
//
// To change a colour's shade or name, change it here; the 3D table, the 2D interface, the lobby and
// the guide read these. Blue, red, orange and green are the printed game's; purple and teal are the
// colours of players 5 and 6 (RULES_CHANGES.md #64).

export const PLAYER_COLORS = [
  { id: 'blue', name: 'Blue', hex: '#2f6fd6' },
  { id: 'red', name: 'Red', hex: '#e0454f' },
  { id: 'orange', name: 'Orange', hex: '#f08a24' },
  { id: 'green', name: 'Green', hex: '#2e9e5b' },
  { id: 'purple', name: 'Purple', hex: '#8a4fd0' },
  { id: 'teal', name: 'Teal', hex: '#12a8b8' },
] as const;

export type PlayerColor = typeof PLAYER_COLORS[number]['id'];

/** The colours in seat order. */
export const PLAYER_COLOR_IDS: readonly PlayerColor[] = PLAYER_COLORS.map(c => c.id);

/** Each colour as a CSS / three.js hex string. */
export const PLAYER_COLOR_HEX: Readonly<Record<PlayerColor, string>> =
  Object.fromEntries(PLAYER_COLORS.map(c => [c.id, c.hex])) as Record<PlayerColor, string>;

/** Each colour's name in interface text ("Blue"). */
export const PLAYER_COLOR_NAME: Readonly<Record<PlayerColor, string>> =
  Object.fromEntries(PLAYER_COLORS.map(c => [c.id, c.name])) as Record<PlayerColor, string>;
