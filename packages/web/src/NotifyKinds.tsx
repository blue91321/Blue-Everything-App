/**
 * The switches for kinds of notification (`server/src/nudge-kinds.ts`), as
 * one card: a heading per group, a row per kind with this week's count and
 * its switch.
 *
 * One component for every place they appear, so they cannot look or read
 * differently: Settings → Notifications shows all of them, and Manga → More →
 * Notifications shows manga's two (`only`). It was a checkbox there and a
 * switch here, for the same setting (asked 2026-11-28 to "look and reflect
 * the same state"). Both read `/api/notifications` and reload on the
 * `nudges` and `settings` scopes, which a switch from either place announces.
 */
import { useState } from 'react';
import { api, type NudgeKindReport } from './api';
import { Toggle } from './controls';
import { useAsync } from './useAsync';

export function useNotifyKinds() {
  return useAsync(() => api.nudges.kinds(), [], ['nudges', 'settings']);
}

export function NotifyKinds({
  only,
  onChanged,
}: {
  /** Just these kinds, by id, without group headings. */
  only?: string[];
  /** After a switch has saved: for a screen whose own data depends on it. */
  onChanged?: () => void;
}) {
  const list = useNotifyKinds();
  const settings = useAsync(() => api.settings.get(), [], ['settings']);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  // A server older than the list answers 404: nothing to offer, rather than switches that go nowhere.
  if (!list.data) return null;
  const kinds = only ? list.data.kinds.filter((k) => only.includes(k.id)) : list.data.kinds;
  if (kinds.length === 0) return null;
  const allOff = settings.data?.remindersEnabled === 0;
  const groups = only ? [null] : [...new Set(kinds.map((k) => k.group))];

  async function flip(kind: NudgeKindReport, on: boolean) {
    setBusy(kind.id);
    setProblem('');
    try {
      await api.nudges.setKind(kind.id, on);
      list.reload();
      onChanged?.();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'that did not save');
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      {allOff && (
        <p className="meta urgent">All reminders are turned off in Settings → Notifications → Reminders, so none of these reach you.</p>
      )}
      {problem && <p className="meta urgent">{problem}</p>}
      <div className="card notify-kinds">
        {groups.map((group) => (
          <div key={group ?? 'all'} className="notify-group">
            {group && <div className="notify-group-name">{group}</div>}
            {kinds
              .filter((k) => group === null || k.group === group)
              .map((kind) => (
                <div key={kind.id} className={`notify-kind${kind.on ? '' : ' off'}`}>
                  <div className="grow">
                    <div className="notify-kind-name">
                      {kind.label}
                      {kind.raised > 0 && (
                        <span className="chip" title={`${kind.raised} raised in the last 7 days, ${kind.shown} reached you`}>
                          {kind.raised} this week
                        </span>
                      )}
                      {kind.waiting > 0 && <span className="chip">{kind.waiting} waiting</span>}
                    </div>
                    <div className="meta">{kind.about}</div>
                  </div>
                  <Toggle on={kind.on} disabled={busy !== null} label={kind.label} onChange={(on) => void flip(kind, on)} />
                </div>
              ))}
          </div>
        ))}
      </div>
    </>
  );
}
