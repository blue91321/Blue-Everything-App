/**
 * Manga's two kinds of nudge, for Settings → Notifications (`nudge-kinds.ts`
 * in the server): a new chapter, and more chapters on another source.
 *
 * Both already had a switch on Manga → More, so each hands its own over and
 * the Settings row is that switch rather than a second one.
 */
import { and, isNull, like, or, eq } from 'drizzle-orm';
import { db, nudges, provideNudgeKind } from '@everything/server/module-api';
import { read, write } from './library.js';
import { catalogueSettings, ELSEWHERE_KIND, setCatalogueSettings } from './catalogue.js';

export const RELEASE_KIND = 'manga-release';

export async function registerMangaNudgeKinds(): Promise<void> {
  provideNudgeKind({
    id: RELEASE_KIND,
    label: 'New chapters',
    about: 'A chapter comes out of a series you follow.',
    group: 'Manga',
    isOn: () => read().releaseNudges,
    setOn: (on) => {
      const store = read();
      store.releaseNudges = on;
      write(store);
    },
  });
  provideNudgeKind({
    id: ELSEWHERE_KIND,
    label: 'More chapters elsewhere',
    about: 'Another source is ahead of yours. At most once a day.',
    group: 'Manga',
    isOn: () => catalogueSettings().nudge,
    setOn: (on) => void setCatalogueSettings({ nudge: on }),
  });

  /*
   * Rows from before nudges had a kind, told apart by what they say, so this
   * week's count includes them. Matches nothing once they are tagged.
   */
  await db
    .update(nudges)
    .set({ kind: ELSEWHERE_KIND })
    .where(
      and(
        isNull(nudges.kind),
        or(eq(nudges.title, '📚 More chapters on other sources'), like(nudges.body, 'More chapters elsewhere:%'))
      )
    );
  await db
    .update(nudges)
    .set({ kind: RELEASE_KIND })
    .where(and(isNull(nudges.kind), like(nudges.body, 'Chapter % is out')));
}
