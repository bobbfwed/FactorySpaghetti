// How long the introduction takes when Autoplay plays it through, for the buttons that open it. Its
// own small file: the start menu and the lobby say it without loading the introduction.
// __tests__/autoplayTime.test.ts plays the whole introduction with a fake clock and checks this number.

/** Minutes, rounded (the version outside a game). */
export const INTRO_MINUTES = 9;

/** "about 9 minutes". */
export const INTRO_TIME_TEXT = `about ${INTRO_MINUTES} minutes`;
