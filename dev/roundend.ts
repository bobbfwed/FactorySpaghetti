// Development page for checking the round end taken together (RULES_CHANGES.md #61) and the hints
// for a Control Module that cannot be rolled any more, in a browser (not part of the production
// build). Each case opens the real game screen, hosted on this page (in-memory transport), for the
// seat named in the case; the other seats are people who are away (the host waits for them: away
// policy "wait", no timers), so the position stays as prepared.
//
// The positions are the hand-made states of src/play/__tests__/roundEndFixtures.ts (also used by the
// tests). A save keeps no record of who has finished: on loading, the players before the engine's
// pointer count as finished and the rest are busy, which is how the "finished" case is made.
//
// Run: npx vite --port 5197, then open /dev/roundend.html (links, plus #save= links for the main
// page), or directly /dev/roundend.html?case=<name>. Sets window.__ready once the game is on screen.
//
// The cases symbols, claimNow, claimWaitsSymbols, teleporterOut and loadFirst show the symbols over
// the lit tiles and "Run and collect" (owner's item 13).

import '../src/app/style.css';
import '../src/ui/app.css';
import type { GameState, PlayerId } from '../src/engine/state';
import { diceRngFromSeed } from '../src/session/dice';
import { createMemoryHub } from '../src/net/memory';
import { memoryStore } from '../src/session/store';
import { AppController, NAME_KEY, type AppDeps } from '../src/app/controller';
import { mountApp } from '../src/ui/mount';
import { packLink, serializeSaveFile, toSave } from '../src/session/save';
import { defaultSettings, SEAT_COLORS, type Room, type Seat } from '../src/session/room';
import type { GameDebug } from '../src/ui/game/tableGameView';
import {
  NAMES, caseClaimNow, caseClaimWaits, caseFinished, caseLoadFirst, caseMineFed, caseMineFedPlant, caseNotFirst, caseSymbols, caseTeleporterOut, caseSkippedCanUpgrade, caseSkippedOutOfReach, caseSkippedTied,
  caseSkippedUsed, caseWinWaits,
} from '../src/play/__tests__/roundEndFixtures';

interface Case { make: () => GameState; me: PlayerId; text: string; needsHost?: boolean }

const CASES: Record<string, Case> = {
  notFirst: { make: caseNotFirst, me: 1, needsHost: true, text: 'Bea is second in round-end order and can act while Ann (first) is busy: the round-end view, "all players … at the same time", Bea\'s own countdown none (timers off), the queue with everyone busy.' },
  claimWaits: { make: caseClaimWaits, me: 1, needsHost: true, text: 'Bea holds Mine credits but Ann may still claim: the note "You can claim once Ann has claimed or finished", the unclaimed buildings stay dark (a tap says why), Finish asks first; the queue marks Bea "Waiting to claim".' },
  winWaits: { make: caseWinWaits, me: 1, needsHost: true, text: 'Bea holds 4 Tesseracts (the Tesseracts to win in this 3-player case) while Ann is busy: "You have 4 Tesseracts. You win when the players before you have finished…"; breaking down a Tesseract is greyed with its reason.' },
  finished: { make: caseFinished, me: 1, text: 'Bea has finished; Ann and Cy are busy: "Waiting for Ann and Cy to finish their round-end steps", Bea ticked in the queue.' },
  // The symbols on the lit tiles and Run and collect (owner's item 13).
  symbols: { make: caseSymbols, me: 1, text: 'Symbols: Bea\'s Plate Factory to the right of the Mine shows "upgrade"; her meeple\'s Plate Factory (Ore in its input) shows "run and collect" and "upgrade". Tap it: "Run and collect" is first in the menu, each entry with its symbol. Choose it: the Plate is made and collected (two moves).' },
  claimNow: { make: caseClaimNow, me: 1, text: 'Symbols: Bea holds Mine credits and may claim now: the two unclaimed buildings show "claim"; her own shows "claim" and "upgrade".' },
  claimWaitsSymbols: { make: caseClaimWaits, me: 1, text: 'Symbols: Bea\'s claim waits for Ann: the unclaimed buildings show a dimmed claim symbol with an hourglass (not lit); her own building shows "upgrade" and the dimmed claim.' },
  teleporterOut: { make: caseTeleporterOut, me: 1, text: 'Symbols: Bea\'s teleporter is on the output of her meeple\'s building, so the Plate comes to her: it shows "run" (no "run and collect"), and the menu has plain "Run it".' },
  loadFirst: { make: caseLoadFirst, me: 1, text: 'Symbols: the input of Bea\'s meeple\'s building is empty: it shows "load" (and "upgrade"); load the Ore, then "run and collect" appears.' },
  // An Ore a Mine brings by itself (src/play/needlessLoad.ts).
  mineFed: { make: caseMineFed, me: 1, text: 'Bea has run her meeple\'s Plate Factory; her belt from the Mine fills it again before the next round. It is not lit and has no symbol; a tap still opens its menu, and "Load 1 Ore" asks first.' },
  mineFedPlant: { make: caseMineFedPlant, me: 1, text: 'The same with a Power Plant, and Bea also holds a Plate: lit with "load" for the Plate; the Ore asks first, the Plate does not.' },
  skippedCanUpgrade: { make: caseSkippedCanUpgrade, me: 0, text: 'Ann\'s 2 on the Power Plant cannot be rolled with 3 Mines but can be upgraded now: pointed out under the instruction; its menu says "Upgrade it now: tap Upgrade with end-of-round upgrades". Use one free upgrade on another building to see "2 free upgrades left (all on the …)".' },
  skippedOutOfReach: { make: () => caseSkippedOutOfReach(0), me: 0, text: '(a) Ann\'s 3 free upgrades reach a 5 at most and her 3, 4 and 5 are on other buildings: tap the Power Plant.' },
  skippedOutOfReachCredit: { make: () => caseSkippedOutOfReach(1), me: 0, text: '(a) as above with 1 Mine credit: the hint adds that upgrading the 5 with Mine credits first puts it back in the tray.' },
  skippedTied: { make: caseSkippedTied, me: 0, text: '(b) Ann\'s free upgrades this round are tied to the Plate Factory: tap the Power Plant.' },
  skippedUsed: { make: caseSkippedUsed, me: 0, text: '(c) Ann has used her free upgrades: tap the Power Plant.' },
};

declare global {
  interface Window { __ready?: boolean; __app?: AppController; __game?: GameDebug }
}

const params = new URLSearchParams(location.search);
const root = document.getElementById('app')!;

/** The room: the case's seat is the person on this device, the others are away (the host waits for them). */
function roomOf(c: Case): Room {
  const g = c.make();
  const settings = { ...defaultSettings(), playerCount: g.playerCount, factoryOpTimeoutMs: 0, roundEndTimeoutMs: 0, awayPolicy: 'wait' as const };
  const seats: Seat[] = Array.from({ length: g.playerCount }, (_, i): Seat => ({
    index: i, kind: 'human', name: NAMES[i]!, color: SEAT_COLORS[i]!,
    botId: null, connected: false, ready: false, awaySince: null, autopilot: false,
  }));
  return {
    v: 2, code: 'ROUND', phase: 'playing', hold: false, hostSeat: c.me, seats, waiting: [], settings,
    game: g, seq: 100, diceRng: diceRngFromSeed(1), recent: [], log: [], lastEvents: [], opDeadline: null, roundEndDeadline: null, chat: [],
  };
}

const SAVE_META = { savedAt: Date.now(), app: '0.2.0' };

async function index(): Promise<void> {
  document.body.style.cssText = 'background:#141416;color:#f3f1ec;font:15px/1.5 system-ui,sans-serif;padding:16px';
  const rows: string[] = [];
  for (const [name, c] of Object.entries(CASES)) {
    let main = '';
    try {
      const link = await packLink(toSave(roomOf(c), SAVE_META, { forLink: true }));
      main = ` · <a style="color:#e8b730" href="${location.origin}${location.pathname.replace(/dev\/roundend\.html$/, '')}#save=${link}">the same position in the main page (#save= link, resume as ${NAMES[c.me]})</a>`;
    } catch (e) { main = ` · (no save link: ${String(e)})`; }
    rows.push(`<li><b>${name}</b> (you are ${NAMES[c.me]}): ${c.text}<br>`
      + `<a style="color:#e8b730" href="dev/roundend.html?case=${name}">open</a>${main}</li>`);
  }
  root.innerHTML = '<h1 style="font-size:20px">Round end taken together, and Control Modules that cannot be rolled: prepared positions</h1>'
    + '<p>Each case opens the game screen hosted on this page; the other players are away and the host waits for them.</p>'
    + `<ul>${rows.join('')}</ul>`;
}

async function open(c: Case): Promise<void> {
  const identity = memoryStore();
  identity.set(NAME_KEY, NAMES[c.me]!);
  const deps: AppDeps = {
    transport: () => createMemoryHub().transport(),
    saves: memoryStore(),
    identity,
    appVersion: 'dev',
    location: { search: '', hash: '', base: location.origin + location.pathname, clearHash: (): void => undefined },
    download: (): void => undefined,
    isOffline: (): boolean => false,
  };
  const ctrl = new AppController(deps);
  window.__app = ctrl;
  mountApp(root, ctrl, 'dev');
  await ctrl.loadSaveText(serializeSaveFile(toSave(roomOf(c), SAVE_META)), 'file');
  ctrl.chooseResumeSeat(c.me);
  await ctrl.hostResume();
  await ctrl.continueGame();
  window.__ready = true;
}

const kind = params.get('case');
const chosen = kind ? CASES[kind] : undefined;
if (chosen) void open(chosen);
else void index();
