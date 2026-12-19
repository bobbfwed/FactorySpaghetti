// Public surface of the session layer.

export type {
  ActivationOutcome, LogEntry, Room, RoomSettings, Seat, SeatColor, TableEvent,
} from './room';
export {
  NAME_MAX, RECENT_PER_SEAT, SEAT_COLORS, STAND_IN_BOT, activeSeat, defaultSettings, introPending, introWaitingSeats, isBotControlled,
  isHumanControlled, isPaused,
} from './room';
export type { ClientMsg, ClosedWhy, HostMsg, SessionErrorCode, WireError } from './protocol';
export { CLOSED_WHY, PROTOCOL } from './protocol';
export type { Preview } from './preview';
export { PREVIEW_INTERVAL_MS, PREVIEW_MAX_BYTES, mayPreview, normalizePreview } from './preview';
export { chooseSuccessor } from './seating';
export type { HostOptions } from './hostSession';
export { HostSession, INTRO_DONE_TEXT, INTRO_PENDING_TEXT, SessionError } from './hostSession';
export type { ActResult, ClientOptions, PendingMove, RefusedMove } from './clientSession';
export { ClientSession, promoteToHost } from './clientSession';
export type { Scheduler } from './scheduler';
export { realScheduler, randomId } from './scheduler';
export { MemoryConn, memoryPair } from './memoryConn';
export { describeAction, BUILDING_NAME, CARD_NAME, MATERIAL_NAME } from './describe';
export { diceRngFromSeed, rollDice } from './dice';
export type { ShownRound } from './rounds';
export { roundFileTag, roundLabel, shownRound } from './rounds';
export type { SaveEnvelope, SaveErrorKind } from './save';
export {
  MAX_LINK_CHARS, MAX_SAVE_BYTES, RULES_REVISION, SaveError, packLink, parseSaveFile, rulesFingerprint, sameRules, saveFromHash, saveSummary,
  serializeSaveFile, toSave, unpackLink, validateSave,
} from './save';
export type { SaveListing, SaveStore } from './store';
export { listSaves, localStorageStore, memoryStore, readJournal, saveKey, writeJournal, writeSave } from './store';
export type { JournalData, ReplayStart } from './journal';
export { MAX_JOURNAL_MOVES, journalEnd, journalFrom, journalMatches, parseJournal, replayTo } from './journal';
export type { RefusedReplayMove, ReplayFile, ReplayPlayer } from './replay';
export { MAX_REPLAY_BYTES, ReplayCursor, ReplayError, makeReplay, serializeReplay, validateReplay, verifyReplay } from './replay';
export type { OpenedFile, ReportFile } from './report';
export { makeReport, openPlaytestText, serializeReport } from './report';
