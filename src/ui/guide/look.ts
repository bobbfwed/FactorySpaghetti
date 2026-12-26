// Which look (src/themes) the game guide's pictures have: that of the game on the screen now.

import { THEME_KEY, type AppController } from '../../app/controller';
import { NEW_GAME_THEME, isThemeId, themeOf, type ThemeId } from '../../themes';
import { localStorageStore, type SaveStore } from '../../session/store';

/** What this device's next new game starts with: the look its host chose last here, or the look of new games (AppController.startWithLastTheme). */
export function nextGameLook(stored: string | null | undefined): ThemeId {
  return isThemeId(stored) ? stored : NEW_GAME_THEME;
}

/**
 * The room's look (a game, the lobby, the solo set-up, a saved game about to go on), the replay's
 * while one is watched, else the one a new game would start with.
 */
export function lookOnScreen(ctrl: Pick<AppController, 'screen' | 'room' | 'state'>, storage: Pick<SaveStore, 'get'> = localStorageStore()): ThemeId {
  if (ctrl.screen === 'replay') return themeOf(ctrl.state.replay?.theme);
  const room = ctrl.screen === 'resume-setup' ? ctrl.state.resume?.save.room : ctrl.screen === 'menu' ? null : ctrl.room;
  return room ? themeOf(room.settings.theme) : nextGameLook(storage.get(THEME_KEY));
}
