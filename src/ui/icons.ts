// Inline SVG icons, drawn after the printed pieces (from the mock-ups). The SVG text is a
// fixed constant of this file; colours come only from the fixed player colour table and the
// fixed material colours (table/materialColors.ts).

import type { Material } from '../engine/config';
import type { SeatColor } from '../session/room';
import { PLAYER_COLOR_HEX, PLAYER_COLOR_NAME } from '../session/playerColors';
import { MATERIAL_COLOR, MATERIAL_EDGE, mixHex } from '../table/materialColors';

/**
 * The body of a won Tesseract's pip: the material ramp's green hue, halfway between Sphere and
 * Plate, so it reads as green at 11-15 px on the dark panels (about 4.5:1) and on the light card
 * labels (about 3.7:1). The printed Tesseract's very dark green would read as a black hole there.
 */
export const TESSERACT_PIP_FILL = mixHex(MATERIAL_COLOR.sphere, MATERIAL_COLOR.plate, 0.5);
/** The gold of the pip's edge (the game's gold). */
export const PIP_GOLD = '#e8b730';

/** The player colours and their names (defined once, in session/playerColors.ts). */
export const COLORS: Readonly<Record<SeatColor, string>> = PLAYER_COLOR_HEX;
export const COLOR_NAME: Readonly<Record<SeatColor, string>> = PLAYER_COLOR_NAME;

/** Fill and edge of a material icon (colours from table/materialColors.ts). */
const mat = (m: Material): string => `fill="${MATERIAL_COLOR[m]}" stroke="${MATERIAL_EDGE[m]}" stroke-width="1.2" stroke-linejoin="round"`;

const svg = (body: string, vb = '0 0 24 24'): string => `<svg viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">${body}</svg>`;

const ICONS = {
  // Materials: the true colour as the fill, with a thin lighter edge so the dark ones show on dark panels.
  ore: (): string => svg(`<path d="M12 3.2c.6 0 1.1.3 1.4.8l8 13.7c.6 1-.1 2.3-1.3 2.3H3.9c-1.2 0-1.9-1.3-1.3-2.3l8-13.7c.3-.5.8-.8 1.4-.8z" ${mat('ore')}/>`),
  plate: (): string => svg(`<path d="M8.2 5.5h13c.9 0 1.4.9 1 1.6l-5.5 10.6c-.2.5-.7.8-1.2.8h-13c-.9 0-1.4-.9-1-1.6L7 6.3c.2-.5.7-.8 1.2-.8z" ${mat('plate')}/>`),
  sphere: (): string => svg(`<circle cx="12" cy="12" r="9" ${mat('sphere')}/><circle cx="12" cy="12" r="6.4" fill="none" stroke="${MATERIAL_EDGE.sphere}" stroke-opacity=".35" stroke-width="1"/>`),
  tess: (): string => svg(`<path d="M12 2.5l2.3 7.2 7.2 2.3-7.2 2.3L12 21.5l-2.3-7.2L2.5 12l7.2-2.3z" ${mat('tesseract')}/>`),
  power: (): string => svg('<circle cx="12" cy="12" r="10" fill="#e1ac36"/><path d="M13.6 4.6 7.6 13h3.6l-1.6 6.4 6.6-9h-3.7l1.9-5.8z" fill="#121214"/>'),
  card: (): string => svg('<rect x="5" y="2.5" width="14" height="19" rx="2.2" fill="#121214" stroke="#e8b730" stroke-width="1.4"/><path d="M8 9c3-3 5 3 8 0M8 14c3-3 5 3 8 0" stroke="#e8b730" stroke-width="1.2" fill="none"/>'),
  meeple: (c: string): string => svg(`<g fill="${c}"><circle cx="12" cy="5.4" r="3.9"/><rect x="2.2" y="8.4" width="19.6" height="5.4" rx="2.7"/><path d="M7.2 10.5h9.6l2.7 9.6c.3 1-.4 1.9-1.4 1.9h-3.3L12 17.6 9.2 22H5.9c-1 0-1.7-.9-1.4-1.9z"/></g>`),
  check: (): string => svg('<path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'),
  cross: (): string => svg('<path d="M6.5 6.5l11 11M17.5 6.5l-11 11" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>'),
  link: (): string => svg('<path d="M10 14a4 4 0 0 0 5.7 0l3.2-3.2a4 4 0 0 0-5.7-5.7l-1.3 1.3M14 10a4 4 0 0 0-5.7 0l-3.2 3.2a4 4 0 0 0 5.7 5.7l1.3-1.3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
  download: (): string => svg('<path d="M12 3.5v11M7.5 10l4.5 4.5 4.5-4.5M4.5 19.5h15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'),
  share: (): string => svg('<circle cx="6" cy="12" r="2.6" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.5" cy="5.5" r="2.6" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.5" cy="18.5" r="2.6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8.3 10.7l6.9-3.9M8.3 13.3l6.9 3.9" stroke="currentColor" stroke-width="2"/>'),
  menu: (): string => svg('<path d="M4.5 7h15M4.5 12h15M4.5 17h15" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'),
  leave: (): string => svg('<path d="M10 4.5H5.5v15H10M14.5 8l4 4-4 4M18.5 12H9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'),
  file: (): string => svg('<path d="M6 3h8l4 4v14H6z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M14 3v4h4M9 13h6M9 17h6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>'),
  copy: (): string => svg('<rect x="8" y="8" width="12" height="12" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M16 5.5V5a1.5 1.5 0 0 0-1.5-1.5h-9A1.5 1.5 0 0 0 4 5v9a1.5 1.5 0 0 0 1.5 1.5H6" fill="none" stroke="currentColor" stroke-width="1.9"/>'),
  install: (): string => svg('<rect x="6" y="2.5" width="12" height="19" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7v7.5M9 11.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'),
  bot: (): string => svg('<rect x="4.5" y="7.5" width="15" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="1.9"/><circle cx="9.5" cy="13" r="1.4" fill="currentColor"/><circle cx="14.5" cy="13" r="1.4" fill="currentColor"/><path d="M12 7.5V4.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="3.6" r="1.3" fill="currentColor"/>'),
  crown: (): string => svg('<path d="M4 17.5 3 7.5l5 4 4-6 4 6 5-4-1 10z" fill="currentColor"/>'),
  wifi: (): string => svg('<path d="M3 9.5a13 13 0 0 1 18 0M6 12.8a8.5 8.5 0 0 1 12 0M9 16a4 4 0 0 1 6 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="19" r="1.4" fill="currentColor"/>'),
  trash: (): string => svg('<path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>'),
  chevron: (): string => svg('<path d="M8 10l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'),
  play: (): string => svg('<path d="M8 5.5v13l10-6.5z" fill="currentColor"/>'),
  pause: (): string => svg('<rect x="6.5" y="5.5" width="4" height="13" rx="1" fill="currentColor"/><rect x="13.5" y="5.5" width="4" height="13" rx="1" fill="currentColor"/>'),
  stepBack: (): string => svg('<path d="M17 5.5v13L8.5 12z" fill="currentColor"/><rect x="5.5" y="5.5" width="2.6" height="13" rx="1" fill="currentColor"/>'),
  stepFwd: (): string => svg('<path d="M7 5.5v13l8.5-6.5z" fill="currentColor"/><rect x="15.9" y="5.5" width="2.6" height="13" rx="1" fill="currentColor"/>'),
  toStart: (): string => svg('<path d="M12.5 6v12L5.5 12zM20 6v12l-7-6z" fill="currentColor"/>'),
  toEnd: (): string => svg('<path d="M4 6v12l7-6zM11.5 6v12l7-6z" fill="currentColor"/>'),
  flag: (): string => svg('<path d="M6 21V4M6 4.5h11l-2.5 4 2.5 4H6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'),
  replay: (): string => svg('<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M4 3.5v4.6h4.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M10.5 8.8v6.4l5-3.2z" fill="currentColor"/>'),
  belt: (c: string): string => svg(`<g fill="${c}"><path d="M1 8h3.4l3 4-3 4H1l3-4z"/><path d="M7.4 8h3.4l3 4-3 4H7.4l3-4z"/><path d="M13.8 8h3.4l3 4-3 4h-3.4l3-4z"/><path d="M19.6 7.2 23.4 12l-3.8 4.8z"/></g>`),
  teleporter: (c: string): string => svg(`<ellipse cx="12" cy="15" rx="8.5" ry="4" fill="none" stroke="${c}" stroke-width="2.6"/><path d="M3.5 15V10M20.5 15V10" stroke="${c}" stroke-width="2.6"/><ellipse cx="12" cy="10" rx="8.5" ry="4" fill="none" stroke="#fff" stroke-opacity=".85" stroke-width="1.4"/>`),
  // The first Mine seen from above, as it lies on the board at rotation 0: two joined hexagons
  // (with the tile's edge under them), the black disc and its rays on the left half, the two black
  // ore tracks into the right half, and the green resource point and blue upgrade point. Wider than
  // tall (its own view box), so in a square box it is centred with room above and below.
  mine: (): string => svg(
    '<g stroke-linejoin="round" stroke-width="1.2"><polygon points="0,5 8.66,0 17.32,5 25.98,0 34.64,5 34.64,15 25.98,20 17.32,15 8.66,20 0,15" transform="translate(0 1.1)" fill="#97928a" stroke="#97928a"/>'
    + '<polygon points="0,5 8.66,0 17.32,5 25.98,0 34.64,5 34.64,15 25.98,20 17.32,15 8.66,20 0,15" fill="#e4e1da" stroke="#e4e1da"/></g>'
    + '<g fill="#161616"><circle cx="8.66" cy="10" r="3.9"/><path d="M10.6 12.6L13.7 16.5L15.9 13.8L11.6 11.5zM8.5 13.3L8.3 18.2L11.8 17.6L10 13zM6.4 12.4L3.1 16.1L6.2 17.8L7.7 13.1zM5.4 10.4L.5 11.1L1.7 14.4L5.9 11.8zM5.9 8.2L1.7 5.6L.5 8.9L5.4 9.6zM7.7 6.9L6.2 2.2L3.1 3.9L6.4 7.6zM10 7L11.8 2.4L8.3 1.8L8.5 6.7zM11.6 8.5L15.9 6.2L13.7 3.5L10.6 7.4z"/></g>'
    + '<path d="M11.5 8.7C14.5 7.6 17 6.2 20.5 5.5S24.6 4.1 24.4 1.5M11.4 11.4C15.5 12 18.5 14.8 23 15.4S30.8 15.2 33.3 12.4" fill="none" stroke="#161616" stroke-width="2.4" stroke-linecap="round"/>'
    + '<path d="M18.6 12.25 20.6 7.85 22.6 12.25zM20.1 12.65 22.2 8.25 24.3 12.65z" fill="#9edb8c" stroke="#9edb8c" stroke-width=".9" stroke-linejoin="round"/>'
    + '<g transform="matrix(1.1 0 0 1.1 -2.865 -1.015)"><g fill="#1690d2"><rect x="26" y="7.7" width="4.2" height="3.8" rx="1"/><rect x="27.1" y="8.8" width="4.2" height="3.8" rx="1"/></g>'
    + '<path d="M29.2 9.45v2.5M27.95 10.7h2.5" stroke="#161616" stroke-width=".85"/></g>'
    + '<path d="M21.5 9.25v2.5M20.25 10.5h2.5" stroke="#161616" stroke-width=".85"/>',
    '-0.9 -0.9 36.44 23'),
  exchange: (): string => svg('<path d="M5 8h13l-3.5-3.5M19 16H6l3.5 3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'),
  undo: (): string => svg('<path d="M9 7 4.5 11.5 9 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 11.5h9.5a5 5 0 0 1 0 10H12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'),
  // A clockwise arrow, and the same arrow mirrored (anticlockwise): the table's two turn buttons.
  rotate: (): string => svg('<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M20 3.5v4.6h-4.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'),
  rotateBack: (): string => svg('<g transform="matrix(-1 0 0 1 24 0)"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M20 3.5v4.6h-4.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></g>'),
  recenter: (): string => svg('<circle cx="12" cy="12" r="3.2" fill="currentColor"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="1.6"/>'),
  topdown: (): string => svg('<polygon points="12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 8v8M8 12h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
  info: (): string => svg('<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="7.8" r="1.3" fill="currentColor"/><path d="M12 11v6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
  book: (): string => svg('<path d="M4 5.5c2.8-1.2 5.5-1.2 8 .5 2.5-1.7 5.2-1.7 8-.5v13c-2.8-1.2-5.5-1.2-8 .5-2.5-1.7-5.2-1.7-8-.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 6v13" stroke="currentColor" stroke-width="1.8"/>'),
  table: (): string => svg('<polygon points="12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5" fill="none" stroke="currentColor" stroke-width="2"/><polygon points="12,8 15.5,10 15.5,14 12,16 8.5,14 8.5,10" fill="currentColor"/>'),
  list: (): string => svg('<path d="M9 7h11M9 12h11M9 17h11" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="4.5" cy="7" r="1.4" fill="currentColor"/><circle cx="4.5" cy="12" r="1.4" fill="currentColor"/><circle cx="4.5" cy="17" r="1.4" fill="currentColor"/>'),
  // A Tesseract won: Tesseract green with a gold edge (the edge keeps the dark green readable on the dark panels).
  // The body is a clearly visible green of the material ramp (between Sphere and Plate, see
  // TESSERACT_PIP_FILL); the gold edge is about 1 px at 15 px; the soft gold glow is CSS.
  pipOn: (): string => svg(`<path d="M12 2.5l2.6 6.9 6.9 2.6-6.9 2.6L12 21.5l-2.6-6.9L2.5 12l6.9-2.6z" fill="${TESSERACT_PIP_FILL}" stroke="${PIP_GOLD}" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 8.4l1.1 2.5 2.5 1.1-2.5 1.1L12 15.6l-1.1-2.5-2.5-1.1 2.5-1.1z" fill="${MATERIAL_COLOR.ore}" fill-opacity=".4"/>`),
  pipOff: (): string => svg('<path d="M12 2.5l2.6 6.9 6.9 2.6-6.9 2.6L12 21.5l-2.6-6.9L2.5 12l6.9-2.6z" fill="none" stroke="#6d6a64" stroke-width="1.8" stroke-linejoin="round"/>'),
  // Chat: a speech bubble; crossed out while chat is muted on this device.
  chat: (): string => svg('<path d="M5 4.5h14A2 2 0 0 1 21 6.5v9a2 2 0 0 1-2 2h-8.2L6 21v-3.5H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M7.5 9.5h9M7.5 13h6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>'),
  chatOff: (): string => svg('<path d="M5 4.5h14A2 2 0 0 1 21 6.5v9a2 2 0 0 1-2 2h-8.2L6 21v-3.5H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M3.5 3.5l17 17" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'),
  dice: (): string => svg('<rect x="3.5" y="3.5" width="17" height="17" rx="3.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="8.5" cy="8.5" r="1.5" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>'),
  // The end of the round: what can be done at a lit tile (owner's item 13; play/tileSymbols.ts).
  // Claim: a Control Module (the tray's rounded square) going down onto the building.
  symClaim: (): string => svg('<rect x="6" y="9.5" width="12" height="11" rx="2.4" fill="currentColor"/><path d="M12 2.5v5M9.6 5.4 12 7.8l2.4-2.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'),
  // Upgrade: a Control Module with an upward arrow (a higher number).
  symUpgrade: (): string => svg('<rect x="4" y="4" width="16" height="16" rx="3.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 16.5v-9M8.3 11 12 7.3l3.7 3.7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'),
  // Run: a start button (a circle with a play triangle): the building runs.
  symRun: (): string => svg('<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10 7.8v8.4l6.4-4.2z" fill="currentColor"/>'),
  // Collect: an arrow out of the building's output into your materials (an open tray).
  symCollect: (): string => svg('<path d="M12 3.5v10M8 9.8l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.5 14.5v4.5h15v-4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'),
  // Run and collect: the play triangle, then the arrow down into the tray (the two symbols in one).
  symRunCollect: (): string => svg('<path d="M1.8 4.5v9l7-4.5z" fill="currentColor"/><path d="M16.5 2.5v10M12.8 8.8l3.7 3.7 3.7-3.7" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.5 15.5v5h19v-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'),
  // Load: a material going into the building's input (an arrow into an open box from the side).
  symLoad: (): string => svg('<path d="M2.5 12h10M9 8.5l3.5 3.5L9 15.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M15 5h5.5v14H15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'),
  // Waiting: an hourglass.
  hourglass: (): string => svg('<path d="M6.5 3.5h11M6.5 20.5h11M8 3.5c0 4.5 8 4.5 8 8.5s-8 4-8 8.5M16 3.5c0 4.5-8 4.5-8 8.5s8 4 8 8.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>'),
  // The spoken voice (ui/voice): a speaker with sound waves, and crossed out when it is off.
  speaker: (): string => svg('<path d="M3.5 9.2h3.6L12 5v14l-4.9-4.2H3.5z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M15.2 9a4.2 4.2 0 0 1 0 6M17.8 6.4a8 8 0 0 1 0 11.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>'),
  speakerOff: (): string => svg('<path d="M3.5 9.2h3.6L12 5v14l-4.9-4.2H3.5z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M15.5 9.5l5 5M20.5 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
};

export type IconName = keyof typeof ICONS;
/** Every icon name (for checks that content names only icons that exist). */
export const ICON_NAMES = Object.keys(ICONS) as IconName[];

export function icon(name: IconName, color?: SeatColor, cls = 'ic'): HTMLElement {
  const el = document.createElement('i');
  el.className = cls;
  // Constant SVG markup from this file; `color` can only be one of the four fixed colours.
  const c = color ? COLORS[color] : name === 'meeple' ? '#75716a' : '#b9b4aa';
  el.innerHTML = name === 'meeple' || name === 'belt' || name === 'teleporter'
    ? ICONS[name](c)
    : (ICONS[name] as () => string)();
  return el;
}

/** The game's mark: a white hexagon with three gold belt chevrons. */
export function mark(cls: string): HTMLElement {
  const el = document.createElement('span');
  el.className = cls;
  el.innerHTML = svg('<polygon points="20,2 36,11 36,29 20,38 4,29 4,11" fill="#efede6"/><g fill="#e8b730"><path d="M9 22h4l3-4-3-4H9l3 4z"/><path d="M16 22h4l3-4-3-4h-4l3 4z"/><path d="M23 22h4l3-4-3-4h-4l3 4z"/></g><path d="M8 27a3 3 0 0 1 6 0z" fill="#141416"/><path d="M26 27a3 3 0 0 1 6 0z" fill="#141416"/>', '0 0 40 40');
  return el;
}
