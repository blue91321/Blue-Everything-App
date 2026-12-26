/**
 * The filters themselves: a row for each thing asked, and a menu that adds one.
 *
 * Used by the Library's Filter panel and wherever a shelf that fills itself is
 * made or changed (`Shelves.tsx`), so there is one way to say "weekly, not Romance". What
 * a rule means is `rules.ts`; this only fills one in.
 *
 * Rows rather than a form of every field, because there are seventeen and a
 * filter uses two or three: what is on screen is what is being asked. A row
 * with nothing chosen yet is ignored, and says so.
 */
import { useMemo, useState } from 'react';
import type { SeriesSummary } from './manga-api';
import {
  blankRule,
  CHOICES,
  choiceLabel,
  completeRules,
  FIELDS,
  howLabel,
  isComplete,
  MAX_RULES,
  NO_SOURCE,
  shelfMark,
  wouldLoop,
  type Field,
  type Rule,
  type RuleSet,
  type ShelfDef,
} from './rules';
import { sourceLabel } from './shelf';

/** How many tags are offered before anything is typed. */
const FIRST_TAGS = 14;

type Choice = { value: string; label: string; count?: number; off?: string };

export function RuleEditor({
  set,
  onChange,
  series,
  shelves,
  shelfId = null,
}: {
  set: RuleSet;
  onChange: (next: RuleSet) => void;
  series: SeriesSummary[];
  shelves: ShelfDef[];
  /** The shelf these belong to, which its own rules cannot ask about. */
  shelfId?: string | null;
}) {
  const tally = (of: (s: SeriesSummary) => string[]): Choice[] => {
    const n = new Map<string, number>();
    for (const s of series) for (const v of of(s)) n.set(v, (n.get(v) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value, count]) => ({ value, label: value, count }));
  };
  const tags = useMemo(() => tally((s) => s.tags ?? []), [series]);
  const sources = useMemo(
    () => tally((s) => [s.source ? sourceLabel(s.source.sourceName) : NO_SOURCE]).map((c) => (c.value === NO_SOURCE ? { ...c, label: 'No source yet' } : c)),
    [series]
  );

  const change = (at: number, rule: Rule) => onChange({ ...set, rules: set.rules.map((r, i) => (i === at ? rule : r)) });
  const drop = (at: number) => onChange({ ...set, rules: set.rules.filter((_, i) => i !== at) });

  /** Every choice of a list field, with the chosen ones the library no longer has, so they can still be taken off. */
  const choicesFor = (r: Rule): Choice[] => {
    const base: Choice[] =
      r.on === 'tags'
        ? tags
        : r.on === 'sources'
          ? sources
          : r.on === 'shelves'
            ? shelves
                .filter((l) => l.id !== shelfId)
                .map((l) => ({
                  value: l.id,
                  label: `${shelfMark(l)}${l.name}`,
                  // Said rather than refused on saving: two shelves cannot each wait for the other.
                  ...(shelfId && wouldLoop(shelfId, { match: 'all', rules: [{ on: 'shelves', how: 'any', list: [l.id] }] }, shelves)
                    ? { off: 'This shelf’s own filters already ask about the one you are changing' }
                    : {}),
                }))
            : (CHOICES[r.on] ?? []).map(([value, label]) => ({ value, label }));
    const known = new Set(base.map((c) => c.value));
    return [...base, ...(r.list ?? []).filter((v) => !known.has(v)).map((value) => ({ value, label: choiceLabel(r.on, value, shelves) }))];
  };

  const groups = [...new Set(Object.values(FIELDS).map((f) => f.group))];

  return (
    <div className="manga-rules">
      {set.rules.length > 1 && (
        <label className="manga-rules-match meta">
          Show series matching{' '}
          <select value={set.match} onChange={(e) => onChange({ ...set, match: e.target.value === 'any' ? 'any' : 'all' })}>
            <option value="all">all of these</option>
            <option value="any">any of these</option>
          </select>
        </label>
      )}
      {set.rules.map((rule, i) => (
        <RuleRowEditor key={`${i}:${rule.on}`} rule={rule} choices={FIELDS[rule.on].kind === 'list' ? choicesFor(rule) : []} onChange={(r) => change(i, r)} onRemove={() => drop(i)} />
      ))}
      <select
        className="manga-rules-add"
        value=""
        aria-label="Add a filter"
        disabled={set.rules.length >= MAX_RULES}
        onChange={(e) => {
          if (e.target.value) onChange({ ...set, rules: [...set.rules, blankRule(e.target.value as Field)] });
        }}
      >
        <option value="">+ Add a filter…</option>
        {groups.map((g) => (
          <optgroup key={g} label={g}>
            {(Object.keys(FIELDS) as Field[])
              // Nothing to choose from until there is a shelf besides this one.
              .filter((f) => FIELDS[f].group === g && (f !== 'shelves' || shelves.some((l) => l.id !== shelfId)))
              .map((f) => (
                <option key={f} value={f}>
                  {FIELDS[f].label}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

function RuleRowEditor({ rule, choices, onChange, onRemove }: { rule: Rule; choices: Choice[]; onChange: (r: Rule) => void; onRemove: () => void }) {
  const { label, kind, hows, hint } = FIELDS[rule.on];
  const number = (key: 'min' | 'max' | 'days', name: string, low: number, high?: number) => (
    <input
      type="number"
      inputMode="numeric"
      min={low}
      max={high}
      aria-label={`${label}: ${name}`}
      value={rule[key] ?? ''}
      onChange={(e) => {
        const n = e.target.value === '' ? undefined : Number(e.target.value);
        const next = { ...rule };
        if (n === undefined || !Number.isFinite(n)) delete next[key];
        else next[key] = high === undefined ? Math.max(low, n) : Math.min(high, Math.max(low, n));
        onChange(next);
      }}
    />
  );
  const how = hows.length > 1 && (
    <select value={rule.how} aria-label={`${label}: how`} onChange={(e) => onChange({ ...rule, how: e.target.value as Rule['how'] })}>
      {hows.map((h) => (
        <option key={h} value={h}>
          {howLabel(rule.on, h)}
        </option>
      ))}
    </select>
  );
  const backwards = rule.min !== undefined && rule.max !== undefined && rule.min > rule.max;

  return (
    <div className="manga-rule">
      <div className="manga-rule-head">
        <span className="title">{label}</span>
        {kind !== 'days' && how}
        <button className="btn subtle manga-rule-remove" onClick={onRemove} aria-label={`Remove the ${label.toLowerCase()} filter`} title="Remove this filter">
          ✕
        </button>
      </div>
      {(kind === 'number' || (kind === 'rating' && rule.how === 'range')) && (
        <div className="manga-rule-range">
          <label className="meta">At least {number('min', 'at least', kind === 'rating' ? 1 : 0, kind === 'rating' ? 10 : undefined)}</label>
          <label className="meta">At most {number('max', 'at most', kind === 'rating' ? 1 : 0, kind === 'rating' ? 10 : undefined)}</label>
        </div>
      )}
      {kind === 'days' && (
        <div className="manga-rule-range">
          {how}
          <label className="meta">
            {number('days', 'days', 1)} {rule.how === 'over' && rule.on !== 'lastRead' ? 'days ago' : 'days'}
          </label>
        </div>
      )}
      {kind === 'text' && (
        <input value={rule.text ?? ''} maxLength={100} placeholder="Words in its title" aria-label={`${label}: words`} onChange={(e) => onChange({ ...rule, text: e.target.value })} />
      )}
      {kind === 'list' && <Choices rule={rule} choices={choices} onChange={onChange} />}
      {backwards ? (
        <p className="meta urgent">Nothing is at least {rule.min} and at most {rule.max}.</p>
      ) : !isComplete(rule) ? (
        <p className="meta">Nothing chosen yet, so this is left out.</p>
      ) : (
        hint && <p className="meta">{hint}</p>
      )}
    </div>
  );
}

/** The choices of a list rule, as chips that tick. Tags run past a hundred, so those are the chosen ones, the commonest, and a box that finds the rest. */
function Choices({ rule, choices, onChange }: { rule: Rule; choices: Choice[]; onChange: (r: Rule) => void }) {
  const [find, setFind] = useState('');
  const chosen = new Set(rule.list);
  const many = choices.length > FIRST_TAGS + 6;
  const words = find.trim().toLowerCase();
  const shown = !many
    ? choices
    : [
        ...choices.filter((c) => chosen.has(c.value)),
        ...choices.filter((c) => !chosen.has(c.value) && (!words || c.label.toLowerCase().includes(words))).slice(0, words ? 30 : FIRST_TAGS),
      ];
  return (
    <>
      {many && (
        <input type="search" value={find} placeholder={`Find among ${choices.length}`} aria-label={`Find a ${FIELDS[rule.on].label.toLowerCase()} choice`} onChange={(e) => setFind(e.target.value)} />
      )}
      <div className="manga-shelf-chips">
        {shown.map((c) => {
          const on = chosen.has(c.value);
          return (
            <button
              key={c.value}
              className={`manga-shelf-chip${on ? ' on' : ''}`}
              aria-pressed={on}
              disabled={Boolean(c.off) && !on}
              title={c.off}
              onClick={() => onChange({ ...rule, list: on ? (rule.list ?? []).filter((v) => v !== c.value) : [...(rule.list ?? []), c.value] })}
            >
              {c.label}
              {c.count !== undefined && <span className="count"> {c.count}</span>}
            </button>
          );
        })}
        {many && words && shown.length === chosen.size && <span className="meta">Nothing called that.</span>}
      </div>
    </>
  );
}

/** How many filters are doing something: the number on the Filter button. */
export const activeCount = (set: RuleSet | null): number => completeRules(set).length;
