/**
 * Whether the PC app may notice what you are doing (`noticeActivity`): asked in
 * onboarding's notifications step, for everyone, and switched later in
 * Settings → Notifications. One wording for both, so the two never describe
 * the same switch differently.
 *
 * Asked because a friend here for the reader, on the Just Manga download
 * included, gets the same agent as everybody else, and may not want the window
 * in front looked at for a feature they did not come for.
 */

/** What it notices, and where that goes. */
export function NoticeActivityExplained() {
  return (
    <p>
      On a PC, Blue Everything can notice what you're doing (which window is in front, and whether a game is running), so a
      reminder waits for the end of a match instead of landing in the middle of it. It never records the screen or what you
      type (a blueprint you make can compare pictures of a window, which are never saved or sent), and window names are kept by this Blue Everything for 90 days and sent nowhere else.
    </p>
  );
}

export const NOTICE_ON = 'Reminders wait during a game or anything fullscreen, and arrive at the next break.';

export const NOTICE_OFF =
  "Only whether you're at the PC is noticed (the keyboard and mouse, and whether sound is playing), so reminders can go to your phone when you're away. They can arrive mid-game.";
