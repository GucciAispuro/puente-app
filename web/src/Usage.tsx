// The usage board: what was used, on which model and in which project, by day,
// week, month or since the beginning. The server keeps one line per reading
// and sends them summed per hour; every cut is made here, in this device's
// time zone.
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Menu as MenuIcon, X } from 'lucide-react';
import { Tabs } from './fx';
import { Waiting } from './ui';
import { fmtCost, fmtCostBrief, fmtTokens, fmtTokensBrief } from './format';
import { api, selectAgent, set, useStore } from './store';
import { lang, locale, t } from './i18n';

const ICON = { size: 16, strokeWidth: 1.5 } as const;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

type Plan = 'claude' | 'chatgpt' | 'google';
type Row = { h: number; a: string; plan: Plan; m: string; t: number; i: number; c: number; o: number; usd: number; n: number; est?: 1 };
type Data = { rows: Row[]; agents: Record<string, { title: string; p: string }>; projects: Record<string, string>; exactSince: number };

type Range = 'day' | 'week' | 'month' | 'all';
const RANGES: { id: Range; label: string }[] = [
  { id: 'day', label: t('Today') },
  { id: 'week', label: t('Week') },
  { id: 'month', label: t('Month') },
  { id: 'all', label: t('All time') },
];
/** "+12% vs. yesterday": a change against the stretch of the same length before the range. There is none for 'all'. */
const versus = (range: Range, change: string) => (range === 'day' ? t('{change} vs. yesterday', { change }) : range === 'week' ? t('{change} vs. the previous 7 days', { change }) : t('{change} vs. the previous 30 days', { change }));

type Metric = 'tokens' | 'usd';
type Dim = 'model' | 'project';
type Unit = 'hour' | 'day' | 'week' | 'month';
/** The chart's heading: what is measured and how the time axis is cut. */
const PER: Record<Metric, Record<Unit, string>> = {
  tokens: { hour: t('Tokens per hour'), day: t('Tokens per day'), week: t('Tokens per week'), month: t('Tokens per month') },
  usd: { hour: t('Cost per hour'), day: t('Cost per day'), week: t('Cost per week'), month: t('Cost per month') },
};

const PLAN: Record<Plan, string> = { claude: 'Claude', chatgpt: 'ChatGPT', google: 'Google' };
const cap = (w: string) => (w ? w[0].toUpperCase() + w.slice(1) : w);

/** "claude-opus-5-5" → "Opus 5.5", "gpt-6.2-sol" → "GPT-6.2 Sol". */
function modelName(plan: Plan, m: string) {
  if (m === 'codex?') return t('{engine}, model not recorded', { engine: 'Codex' });
  if (m === 'claude?') return t('{engine}, model not recorded', { engine: 'Claude' });
  if (m === 'unknown' || m === 'default' || !m) return t('{engine}, default model', { engine: plan === 'claude' ? 'Claude' : plan === 'chatgpt' ? 'Codex' : 'Gemini' });
  if (plan === 'claude') {
    const x = m.replace(/^claude-/, '').match(/^([a-z]+)(?:-(\d+))?(?:-(\d+))?/);
    return x ? `${cap(x[1])}${x[2] ? ` ${x[2]}${x[3] ? `.${x[3]}` : ''}` : ''}` : m;
  }
  if (m.startsWith('gpt-')) {
    const [, version, ...rest] = m.split('-');
    return `GPT-${version}${rest.length ? ` ${rest.map(cap).join(' ')}` : ''}`;
  }
  return m.split(/[-_\s]+/).map(cap).join(' ');
}

const modelId = (r: Row) => `${r.plan}:${r.m}`;
const value = (r: Row, metric: Metric) => (metric === 'usd' ? r.usd : r.t);
const sum = (rows: Row[], metric: Metric) => rows.reduce((n, r) => n + value(r, metric), 0);
const fmt = (n: number, metric: Metric) => (metric === 'usd' ? fmtCost(n) : n >= 1e9 ? fmtTokensBrief(Math.round(n)) : fmtTokens(Math.round(n)));
const fmtBrief = (n: number, metric: Metric) => (metric === 'usd' ? fmtCostBrief(n) : fmtTokensBrief(Math.round(n)));
const pct = (part: number, whole: number) => (whole > 0 ? `${part / whole >= 0.1 ? Math.round((part / whole) * 100) : +((part / whole) * 100).toFixed(1)}%` : '—');

const midnight = (ts: number) => {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const daysBefore = (ts: number, days: number) => {
  const d = new Date(ts);
  d.setDate(d.getDate() - days);
  return d.getTime();
};
// "12 dic" in Spanish, "Dec 12" in English. Some systems abbreviate the Spanish month with a period; it goes.
const dayLabel = (ts: number) => new Date(ts).toLocaleDateString(locale, { day: 'numeric', month: 'short' }).replace('.', '');

type Bucket = { label: string; long: string };
/** The window a range covers and how its time axis is cut. `at` gives the bucket of a moment. */
function windowOf(range: Range, now: number, first: number): { start: number; prev: number; unit: Unit; buckets: Bucket[]; at: (ts: number) => number } {
  const today = midnight(now);
  if (range === 'day') {
    return {
      start: today,
      prev: daysBefore(today, 1),
      unit: 'hour',
      buckets: Array.from({ length: 24 }, (_, h) => ({ label: `${h}`, long: t('Today, {from}:00 to {to}:00', { from: h, to: h + 1 }) })),
      at: (ts) => new Date(ts).getHours(),
    };
  }
  const daily = (start: number, n: number, prev: number) => ({
    start,
    prev,
    unit: 'day' as const,
    buckets: Array.from({ length: n }, (_, i) => {
      const ts = daysBefore(start, -i);
      return { label: dayLabel(ts), long: new Date(ts).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' }) };
    }),
    at: (ts: number) => Math.round((midnight(ts) - start) / DAY),
  });
  if (range === 'week') return daily(daysBefore(today, 6), 7, daysBefore(today, 13));
  if (range === 'month') return daily(daysBefore(today, 29), 30, daysBefore(today, 59));
  const start = midnight(first || now);
  const days = Math.round((today - start) / DAY) + 1;
  if (days <= 45) return daily(start, days, start);
  if (days <= 370) {
    const weeks = Math.ceil(days / 7);
    return {
      start,
      prev: start,
      unit: 'week',
      buckets: Array.from({ length: weeks }, (_, i) => ({ label: dayLabel(daysBefore(start, -7 * i)), long: t('Week of {date}', { date: dayLabel(daysBefore(start, -7 * i)) }) })),
      at: (ts) => Math.floor(Math.round((midnight(ts) - start) / DAY) / 7),
    };
  }
  const d0 = new Date(start);
  const months = (new Date(today).getFullYear() - d0.getFullYear()) * 12 + new Date(today).getMonth() - d0.getMonth() + 1;
  return {
    start,
    prev: start,
    unit: 'month',
    buckets: Array.from({ length: months }, (_, i) => {
      const d = new Date(d0.getFullYear(), d0.getMonth() + i, 1);
      // Spanish reads "dic 26". In English "Dec 26" would pass for a day of the month, so the year goes in full: "Dec 2026".
      return { label: d.toLocaleDateString(locale, { month: 'short', year: lang === 'es' ? '2-digit' : 'numeric' }).replace('.', ''), long: d.toLocaleDateString(locale, { month: 'long', year: 'numeric' }) };
    }),
    at: (ts) => {
      const d = new Date(ts);
      return (d.getFullYear() - d0.getFullYear()) * 12 + d.getMonth() - d0.getMonth();
    },
  };
}

/** A round number at or above `n`, so the axis reads 0 / 5M / 10M and not 0 / 4.37M / 8.74M. */
function niceMax(n: number) {
  if (!(n > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(n));
  return [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= n) ?? 10 * p;
}

const SLOTS = 7;
const OTHER = 'other';
type Entity = { id: string; name: string; hint: string; color: string };

/**
 * Who gets which color. The order is by use since the beginning and not by the
 * range on screen, so a model keeps its color when the range or a filter
 * changes. Past the palette's slots the rest share one grey as "Other".
 */
function entities(rows: Row[], dim: Dim, data: Data): Map<string, Entity> {
  const total = new Map<string, { t: number; row: Row }>();
  for (const r of rows) {
    const id = dim === 'model' ? modelId(r) : data.agents[r.a]?.p || '';
    const e = total.get(id);
    if (e) e.t += r.t + r.usd;
    else total.set(id, { t: r.t + r.usd, row: r });
  }
  const out = new Map<string, Entity>();
  [...total.entries()]
    .sort((x, y) => y[1].t - x[1].t)
    .forEach(([id, e], k) => {
      const name = dim === 'model' ? modelName(e.row.plan, e.row.m) : data.projects[id] || t('Deleted project');
      out.set(id, { id, name, hint: dim === 'model' ? PLAN[e.row.plan] : '', color: k < SLOTS ? `var(--series-${k + 1})` : 'var(--series-other)' });
    });
  return out;
}

export function Usage() {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [range, setRange] = useState<Range>(() => (localStorage.getItem('puente-usage-range') as Range) || 'week');
  const [metric, setMetric] = useState<Metric>(() => (localStorage.getItem('puente-usage-metric') as Metric) || 'tokens');
  const [dim, setDim] = useState<Dim>('model');
  const [onlyProject, setOnlyProject] = useState<string | null>(null);
  const [onlyModel, setOnlyModel] = useState<string | null>(null);
  const liveAgents = useStore((s) => s.agents);

  useEffect(() => {
    let alive = true;
    const read = () =>
      api<Data>('/api/usage').then(
        (d) => alive && (setData(d), setFailed(false)),
        () => alive && setFailed(true),
      );
    read();
    const timer = setInterval(() => !document.hidden && read(), 30_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const chooseRange = (r: Range) => {
    localStorage.setItem('puente-usage-range', r);
    setRange(r);
  };
  const chooseMetric = (m: Metric) => {
    localStorage.setItem('puente-usage-metric', m);
    setMetric(m);
  };

  const view = useMemo(() => {
    if (!data) return null;
    const projectOf = (r: Row) => data.agents[r.a]?.p || '';
    const now = Date.now();
    const first = data.rows.reduce((n, r) => Math.min(n, r.h * HOUR), now);
    const win = windowOf(range, now, first);
    const inWindow = data.rows.filter((r) => r.h * HOUR >= win.start);
    const before = range === 'all' ? [] : data.rows.filter((r) => r.h * HOUR >= win.prev && r.h * HOUR < win.start);
    const pass = (r: Row, skip?: Dim) => (skip === 'project' || !onlyProject || projectOf(r) === onlyProject) && (skip === 'model' || !onlyModel || modelId(r) === onlyModel);
    const rows = inWindow.filter((r) => pass(r));
    const models = entities(data.rows, 'model', data);
    const projects = entities(data.rows, 'project', data);
    return { win, rows, before: before.filter((r) => pass(r)), forModels: inWindow.filter((r) => pass(r, 'model')), forProjects: inWindow.filter((r) => pass(r, 'project')), models, projects, projectOf };
  }, [data, range, onlyProject, onlyModel]);

  const head = (
    <header className="page-head">
      <button className="icon-btn nav-toggle" aria-label={t('Open navigation')} onClick={() => set({ navOpen: true })}>
        <MenuIcon {...ICON} />
      </button>
      <div>
        <h1>{t('Usage')}</h1>
        <p>{t('Which models and projects the tokens go to')}</p>
      </div>
    </header>
  );

  if (!data || !view) {
    return (
      <section className="usage">
        {head}
        <div className="page">
          <div className="empty">{failed ? <p>{t('This Puente does not know how to count usage yet. Restart it so it loads the new version.')}</p> : <Waiting text={t('Adding up the usage')} state="connecting" />}</div>
        </div>
      </section>
    );
  }

  const { win, rows, models, projects, projectOf } = view;
  const total = sum(rows, metric);
  const tokens = sum(rows, 'tokens');
  const usd = sum(rows, 'usd');
  const split = rows.reduce((n, r) => ({ i: n.i + r.i, c: n.c + r.c, o: n.o + r.o }), { i: 0, c: 0, o: 0 });
  const splitKnown = tokens > 0 && split.i + split.c + split.o >= tokens * 0.99;
  const delta = (m: Metric) => {
    const was = sum(view.before, m);
    const is = sum(rows, m);
    if (range === 'all' || !(was > 0)) return '';
    const change = (is - was) / was;
    return versus(range, `${change >= 0 ? '+' : '−'}${Math.abs(change) >= 10 ? `${Math.round(Math.abs(change) + 1)}×` : `${Math.round(Math.abs(change) * 100)}%`}`);
  };
  const group = (list: Row[], key: (r: Row) => string) => {
    const by = new Map<string, Row[]>();
    for (const r of list) by.set(key(r), [...(by.get(key(r)) || []), r]);
    return [...by.entries()].map(([id, rs]) => ({ id, rows: rs, tokens: sum(rs, 'tokens'), usd: sum(rs, 'usd'), value: sum(rs, metric) })).sort((x, y) => y.value - x.value);
  };
  const byModel = group(view.forModels, modelId);
  const byProject = group(view.forProjects, projectOf);
  const byAgent = group(rows, (r) => r.a).slice(0, 8);
  const top = (list: { id: string; value: number }[], names: Map<string, Entity>) => (list[0]?.value > 0 ? { name: names.get(list[0].id)?.name || '', share: pct(list[0].value, list.reduce((n, x) => n + x.value, 0)) } : null);
  const topModel = top(group(rows, modelId), models);
  const topProject = top(group(rows, projectOf), projects);
  const shareOf = (share: string) => (metric === 'usd' ? t('{share} of the cost', { share }) : t('{share} of the tokens', { share }));
  const rebuilt = rows.some((r) => r.est);
  const filters = [onlyProject && { label: projects.get(onlyProject)?.name || t('Project'), clear: () => setOnlyProject(null) }, onlyModel && { label: models.get(onlyModel)?.name || t('Model'), clear: () => setOnlyModel(null) }].filter(Boolean) as { label: string; clear: () => void }[];

  return (
    <section className="usage">
      {head}
      <div className="page">
        <div className="use-bar">
          <Tabs tabs={RANGES} value={range} onChange={chooseRange} />
          <Tabs
            tabs={[
              { id: 'tokens', label: 'Tokens' },
              { id: 'usd', label: t('Cost') },
            ]}
            value={metric}
            onChange={chooseMetric}
          />
          {filters.map((f) => (
            <button key={f.label} className="use-filter" onClick={f.clear} title={t('Remove the filter')}>
              <span>{f.label}</span>
              <X size={14} strokeWidth={1.5} />
            </button>
          ))}
        </div>

        {data.rows.length === 0 ? (
          <div className="empty">
            <p>{t('No usage recorded yet. It shows up here as soon as an agent finishes a turn.')}</p>
          </div>
        ) : (
          <>
            <div className="use-tiles">
              <Tile label="Tokens" value={fmtTokensBrief(Math.round(tokens))} note={delta('tokens') || (splitKnown ? t('{tokens} output', { tokens: fmtTokensBrief(split.o) }) : '')} title={splitKnown ? t('{input} input · {cached} read from cache · {output} output', { input: fmtTokens(split.i), cached: fmtTokens(split.c), output: fmtTokens(split.o) }) : undefined} />
              <Tile label={t('Cost at API prices')} value={fmtCostBrief(usd)} note={delta('usd') || t('Estimated for Codex and Antigravity')} title={t('Claude Code reports the amount. Puente estimates it for Codex and Antigravity from public prices. Each provider bills according to the account that is set up.')} />
              <Tile label={t('Most used model')} value={topModel?.name || '—'} note={topModel ? shareOf(topModel.share) : ''} text />
              <Tile label={t('Project that uses the most')} value={topProject?.name || '—'} note={topProject ? shareOf(topProject.share) : ''} text />
            </div>

            <section className="use-card">
              <header className="use-card-head">
                <h2>{PER[metric][win.unit]}</h2>
                <div className="use-seg" role="group" aria-label={t('Split the bars')}>
                  <button className={dim === 'model' ? 'on' : ''} aria-pressed={dim === 'model'} onClick={() => setDim('model')}>
                    {t('By model')}
                  </button>
                  <button className={dim === 'project' ? 'on' : ''} aria-pressed={dim === 'project'} onClick={() => setDim('project')}>
                    {t('By project')}
                  </button>
                </div>
              </header>
              <Timeline rows={rows} win={win} metric={metric} names={dim === 'model' ? models : projects} keyOf={dim === 'model' ? modelId : projectOf} />
            </section>

            <div className="use-split">
              <section className="use-card">
                <header className="use-card-head">
                  <h2>{t('Models')}</h2>
                  <span>{total > 0 ? fmt(sum(view.forModels, metric), metric) : ''}</span>
                </header>
                <Ranking
                  items={byModel.map((x) => ({ ...x, entity: models.get(x.id)!, parts: [{ color: models.get(x.id)!.color, value: x.value }] }))}
                  metric={metric}
                  selected={onlyModel}
                  onPick={(id) => setOnlyModel(onlyModel === id ? null : id)}
                  swatch
                />
              </section>
              <section className="use-card">
                <header className="use-card-head">
                  <h2>{t('Projects')}</h2>
                  <span>{byProject.length > 1 ? t('{n} with usage', { n: byProject.length }) : ''}</span>
                </header>
                <Ranking
                  items={byProject.map((x) => ({
                    ...x,
                    entity: projects.get(x.id)!,
                    // Each project's bar is cut by model, in the models' own colors.
                    parts: mergeOther(group(x.rows, modelId).map((m) => ({ color: models.get(m.id)!.color, value: m.value, name: models.get(m.id)!.name }))),
                  }))}
                  metric={metric}
                  selected={onlyProject}
                  onPick={(id) => setOnlyProject(onlyProject === id ? null : id)}
                />
              </section>
            </div>

            <section className="use-card">
              <header className="use-card-head">
                <h2>{t('Agents that used the most')}</h2>
              </header>
              <ol className="use-rank use-agents">
                {byAgent.map((x) => {
                  const alive = liveAgents.some((a) => a.id === x.id);
                  const body = (
                    <>
                      <span className="use-name">
                        <b>{data.agents[x.id]?.title || t('Deleted agent')}</b>
                        <i>{alive ? projects.get(projectOf(x.rows[0]))?.name : t('{project} · deleted', { project: projects.get(projectOf(x.rows[0]))?.name ?? '' })}</i>
                      </span>
                      <span className="use-val mono">{fmt(x.value, metric)}</span>
                      <span className="use-sub mono">{metric === 'usd' ? `${fmtTokensBrief(Math.round(x.tokens))} tokens` : fmtCost(x.usd)}</span>
                    </>
                  );
                  return <li key={x.id}>{alive ? <button onClick={() => selectAgent(x.id)}>{body}</button> : <div>{body}</div>}</li>;
                })}
              </ol>
            </section>

            <p className="use-note">
              {rebuilt &&
                t("Everything before {date} is a reconstruction: Puente only kept each agent's total, so it was spread across the agent's turns and given the model the agent has set. The totals are exact; the split by day and by model is approximate, and usage by agents deleted before then does not appear. ", { date: dayLabel(data.exactSince || Date.now()) })}
              {t('Tokens include the ones read from cache, which are most of them and the cheapest: that is why tokens and cost do not rank the models the same way.')}
            </p>
          </>
        )}
      </div>
    </section>
  );
}

/** Segments that share the "Other" grey become one. */
function mergeOther<T extends { color: string; value: number }>(parts: T[]): T[] {
  const out: T[] = [];
  for (const p of parts) {
    const same = p.color === 'var(--series-other)' ? out.find((o) => o.color === p.color) : undefined;
    if (same) same.value += p.value;
    else out.push({ ...p, ...(p.color === 'var(--series-other)' ? { name: t('Other') } : {}) });
  }
  return out;
}

function Tile({ label, value, note, title, text }: { label: string; value: string; note: string; title?: string; text?: boolean }) {
  return (
    <div className="use-tile" title={title}>
      <span>{label}</span>
      <b className={text ? 'use-tile-text' : 'mono'}>{value}</b>
      <i>{note || ' '}</i>
    </div>
  );
}

type Ranked = { id: string; entity: Entity; value: number; tokens: number; usd: number; parts: { color: string; value: number; name?: string }[] };

/** A ranked list with a bar per row. Pressing a row keeps only that row's use on the whole board. */
function Ranking({ items, metric, selected, onPick, swatch }: { items: Ranked[]; metric: Metric; selected: string | null; onPick: (id: string) => void; swatch?: boolean }) {
  const max = items[0]?.value || 0;
  const whole = items.reduce((n, x) => n + x.value, 0);
  if (!(max > 0)) return <p className="use-none">{t('No usage in this period')}</p>;
  return (
    <ol className="use-rank">
      {items
        .filter((x) => x.value > 0)
        .map((x) => (
          <li key={x.id}>
            <button className={selected === x.id ? 'on' : selected ? 'off' : ''} aria-pressed={selected === x.id} onClick={() => onPick(x.id)} title={selected === x.id ? t('Remove the filter') : t('Show only {name}', { name: x.entity.name })}>
              <span className="use-name">
                <b>
                  {swatch && <i className="use-dot" style={{ background: x.entity.color }} />}
                  {x.entity.name}
                </b>
                {x.entity.hint && <i>{x.entity.hint}</i>}
              </span>
              <span className="use-val mono">{fmt(x.value, metric)}</span>
              <span className="use-sub mono">{pct(x.value, whole)}</span>
              <span className="use-track" aria-hidden>
                <span style={{ width: `${Math.max(1, (x.value / max) * 100)}%` }}>
                  {x.parts
                    .filter((p) => p.value > 0)
                    .map((p, k) => (
                      <i key={k} style={{ flexGrow: p.value, background: p.color }} title={p.name ? `${p.name}: ${fmt(p.value, metric)}` : undefined} />
                    ))}
                </span>
              </span>
            </button>
          </li>
        ))}
    </ol>
  );
}

/** Use over time: one column per hour, day, week or month, cut by model or by project. */
function Timeline({ rows, win, metric, names, keyOf }: { rows: Row[]; win: ReturnType<typeof windowOf>; metric: Metric; names: Map<string, Entity>; keyOf: (r: Row) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const n = win.buckets.length;
  // Series stack in the palette's order, the grey "Other" on top.
  const order = [...names.values()];
  const series: { color: string; name: string; values: number[] }[] = [];
  const slot = new Map<string, number>();
  for (const e of order) {
    const key = e.color === 'var(--series-other)' ? OTHER : e.id;
    if (!slot.has(key)) {
      slot.set(key, series.length);
      series.push({ color: e.color, name: key === OTHER ? t('Other') : e.name, values: Array(n).fill(0) });
    }
    slot.set(e.id, slot.get(key)!);
  }
  for (const r of rows) {
    const k = win.at(r.h * HOUR);
    const s = slot.get(keyOf(r));
    if (s === undefined || k < 0 || k >= n) continue;
    series[s].values[k] += value(r, metric);
  }
  const shown = series.filter((s) => s.values.some((v) => v > 0));
  const totals = Array.from({ length: n }, (_, k) => shown.reduce((sum, s) => sum + s.values[k], 0));
  const max = niceMax(Math.max(...totals, 0));
  const every = Math.ceil(n / (n > 12 ? 6 : 12));
  const k = hover !== null && totals[hover] > 0 ? hover : null;

  if (!shown.length) return <p className="use-none">{t('No usage in this period')}</p>;
  return (
    <div className="use-chart">
      <ul className="use-legend">
        {shown.map((s) => (
          <li key={s.name}>
            <i className="use-dot" style={{ background: s.color }} />
            {s.name}
          </li>
        ))}
      </ul>
      <div className="use-plot">
        <div className="use-axis mono" aria-hidden>
          <span>{fmtBrief(max, metric)}</span>
          <span>{fmtBrief(max / 2, metric)}</span>
          <span>0</span>
        </div>
        <div className="use-cols" style={{ '--n': n } as CSSProperties} onPointerLeave={() => setHover(null)}>
          {win.buckets.map((b, i) => (
            <div
              key={i}
              className={`use-col ${hover === i ? 'on' : ''}`}
              role="img"
              aria-label={`${b.long}: ${fmt(totals[i], metric)}`}
              onPointerEnter={() => setHover(i)}
              onPointerDown={() => setHover(i)}
            >
              <span className="use-stack">
                {shown
                  .map((s) => ({ s, v: s.values[i] }))
                  .filter((x) => x.v > 0)
                  .reverse()
                  .map((x) => (
                    <i key={x.s.name} style={{ height: `${(x.v / max) * 100}%`, background: x.s.color }} />
                  ))}
              </span>
            </div>
          ))}
          {k !== null && (
            <div className="use-tip" style={{ left: `${((k + 0.5) / n) * 100}%`, transform: `translateX(${k < n * 0.3 ? '-12%' : k > n * 0.7 ? '-88%' : '-50%'})` }}>
              <b>{win.buckets[k].long}</b>
              {shown
                .filter((s) => s.values[k] > 0)
                .sort((x, y) => y.values[k] - x.values[k])
                .map((s) => (
                  <span key={s.name}>
                    <i className="use-dot" style={{ background: s.color }} />
                    <em>{s.name}</em>
                    <span className="mono">{fmt(s.values[k], metric)}</span>
                  </span>
                ))}
              <span className="use-tip-total">
                <em>Total</em>
                <span className="mono">{fmt(totals[k], metric)}</span>
              </span>
            </div>
          )}
        </div>
        <div className="use-x mono" aria-hidden style={{ '--n': n } as CSSProperties}>
          {win.buckets.map((b, i) => (
            <span key={i}>{i % every === 0 ? (win.unit === 'hour' ? t('{hour}:00', { hour: b.label }) : b.label) : ''}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
