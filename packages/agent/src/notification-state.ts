/**
 * Windows' answer to "is now a good time to interrupt?", as numbers.
 *
 * The values of `QUERY_USER_NOTIFICATION_STATE`, kept apart from `win32.ts`
 * so the attention model can read them on a machine with no Windows to ask:
 * Linux answers in the same terms (`sense-linux.ts`), quiet time when the
 * desktop's Do Not Disturb is on and "accepts notifications" otherwise.
 */
export const NotificationState = {
  NOT_PRESENT: 1,
  BUSY: 2,
  RUNNING_D3D_FULL_SCREEN: 3,
  PRESENTATION_MODE: 4,
  ACCEPTS_NOTIFICATIONS: 5,
  QUIET_TIME: 6,
  APP_FULL_SCREEN: 7,
} as const;

export const notificationStateName = (v: number): string =>
  Object.entries(NotificationState).find(([, n]) => n === v)?.[0] ?? `UNKNOWN(${v})`;
