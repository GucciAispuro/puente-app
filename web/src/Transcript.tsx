// The conversation: messages, tool calls and turn markers.
import { memo, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import Markdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Bot, Check, ChevronRight, CircleDashed, FilePlus2, FileText, Globe, Layers, ListChecks, Pencil, Plug, Search, Terminal, Wrench, X, Ban, Brain, Square, SquareCheck } from 'lucide-react';
import { fmtBytes, fmtCost, fmtDuration, fmtTokens, shortPath, findCodexModel } from './format';
import { Dialog, Orb } from './ui';
import { get, openModal, useStore, type Item } from './store';
import { t, tc } from './i18n';

const ICON = { size: 16, strokeWidth: 1.5 } as const;

function toolIcon(name: string) {
  if (name === 'Bash' || name === 'BashOutput' || name === 'KillShell') return <Terminal {...ICON} />;
  if (name === 'Read' || name === 'NotebookRead') return <FileText {...ICON} />;
  if (name === 'Write') return <FilePlus2 {...ICON} />;
  if (name === 'Edit' || name === 'MultiEdit' || name === 'NotebookEdit') return <Pencil {...ICON} />;
  if (name === 'Grep' || name === 'Glob' || name === 'ToolSearch') return <Search {...ICON} />;
  if (name === 'WebFetch' || name === 'WebSearch') return <Globe {...ICON} />;
  if (name === 'Agent' || name === 'Task') return <Bot {...ICON} />;
  if (/^Todo|^Task[A-Z]/.test(name)) return <ListChecks {...ICON} />;
  if (name.startsWith('mcp__')) return <Plug {...ICON} />;
  return <Wrench {...ICON} />;
}

function toolTitle(item: Item): { name: string; target: string } {
  const input = item.input || {};
  const name = item.name || '';
  // One engine handing work to the other: say which, and on whose plan.
  if (name === 'mcp__puente__codex') return { name: 'Codex', target: String(input.prompt || '') };
  if (name === 'mcp__puente__claude') return { name: 'Claude Agent', target: String(input.prompt || '') };
  // The project's channel: what the agent took, let go of, or told the others.
  if (name === 'mcp__puente__claim') return { name: t('Claim'), target: [input.what, Array.isArray(input.paths) && input.paths.join('  ')].filter(Boolean).join(' · ') };
  if (name === 'mcp__puente__release') return { name: t('Release'), target: t('what it had claimed') };
  if (name === 'mcp__puente__channel_post') return { name: t('Channel'), target: String(input.text || '') };
  if (name === 'mcp__puente__channel_read') return { name: t('Channel'), target: t('read who has what and the new notices') };
  // The agent naming its conversation, and its helpers.
  if (name === 'mcp__puente__set_title') return { name: t('Name'), target: String(input.title || '') };
  if (name === 'mcp__puente__spawn_agent') return { name: input.engine === 'codex' ? t('New Codex agent') : t('New agent'), target: [input.title, input.task].filter(Boolean).join(' · ') };
  if (name === 'mcp__puente__agent_message') return { name: t('Message to its agent'), target: String(input.message || '') };
  if (name === 'mcp__puente__agents_wait') return { name: t('Wait'), target: t('for the agents it launched to finish') };
  if (name.startsWith('mcp__')) {
    const [, server, ...rest] = name.split('__');
    return { name: rest.join('__') || name, target: server };
  }
  if (name === 'Bash') return { name, target: input.description || input.command || '' };
  if (input.file_path) return { name, target: shortPath(String(input.file_path)) };
  if (name === 'Grep' || name === 'Glob') {
    const where = input.path ? shortPath(String(input.path)) : '';
    return { name, target: input.pattern && where ? t('{pattern} in {path}', { pattern: String(input.pattern), path: where }) : String(input.pattern || where || '') };
  }
  if (name === 'Agent' || name === 'Task') return { name: t('Subagent'), target: input.description || input.subagent_type || '' };
  if (name === 'WebFetch') return { name, target: input.url || '' };
  if (name === 'WebSearch') return { name, target: input.query || '' };
  if (name === 'Skill') return { name, target: input.skill || '' };
  if (name === 'AskUserQuestion' && Array.isArray(input.questions)) {
    const answers = Object.values(item.answers || {}).filter(Boolean);
    return { name: t('Question'), target: answers.length ? answers.join(' · ') : String(input.questions[0]?.question || '') };
  }
  if (name === 'ExitPlanMode') {
    const first = typeof input.plan === 'string' ? input.plan.split('\n').find((l: string) => l.trim()) || '' : '';
    return { name: 'Plan', target: first.replace(/^#+\s*/, '').replace(/[`*_]/g, '') };
  }
  const first = Object.values(input).find((v) => typeof v === 'string') as string | undefined;
  return { name, target: first ? first.slice(0, 120) : '' };
}

function StatusMark({ status }: { status: Item['status'] }) {
  if (status === 'running') return <Orb state="working" label={t('In progress')} />;
  if (status === 'error') return <X {...ICON} className="neg" aria-label={t('Failed')} />;
  if (status === 'denied') return <Ban {...ICON} className="muted" aria-label={t('Denied')} />;
  return <Check {...ICON} className="muted" aria-label={tc('status', 'Done')} />;
}

/** Line diff of an edit: the old lines, then the new ones. */
export function EditDiff({ before, after }: { before: string; after: string }) {
  const a = before === '' ? [] : before.split('\n');
  const b = after.split('\n');
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const ctxBefore = a.slice(Math.max(0, head - 2), head);
  const ctxAfter = tail ? a.slice(a.length - tail, a.length - tail + 2) : [];
  const removed = a.slice(head, a.length - tail);
  const added = b.slice(head, b.length - tail);
  return (
    <pre className="diff">
      {ctxBefore.map((l, i) => (
        <div key={`c${i}`} className="diff-ctx">
          <span>{' '}</span>
          {l}
        </div>
      ))}
      {removed.map((l, i) => (
        <div key={`r${i}`} className="diff-del">
          <span>−</span>
          {l}
        </div>
      ))}
      {added.map((l, i) => (
        <div key={`a${i}`} className="diff-add">
          <span>+</span>
          {l}
        </div>
      ))}
      {ctxAfter.map((l, i) => (
        <div key={`d${i}`} className="diff-ctx">
          <span>{' '}</span>
          {l}
        </div>
      ))}
    </pre>
  );
}

function Todos({ todos }: { todos: { content: string; status: string; activeForm?: string }[] }) {
  return (
    <ul className="todos">
      {todos.map((task, i) => (
        <li key={i} className={`todo todo-${task.status}`}>
          {task.status === 'completed' ? <SquareCheck {...ICON} /> : task.status === 'in_progress' ? <CircleDashed {...ICON} className="spin" /> : <Square {...ICON} />}
          <span>{task.status === 'in_progress' ? task.activeForm || task.content : task.content}</span>
        </li>
      ))}
    </ul>
  );
}

/** Codex reports a tool's answer as its raw content list; a person wants the text inside. */
function consultAnswer(result: string) {
  try {
    const parsed = JSON.parse(result);
    if (Array.isArray(parsed)) return parsed.map((c) => c?.text ?? '').join('\n');
  } catch {
    // already plain text
  }
  return result;
}

function ToolBody({ item }: { item: Item }) {
  const input = item.input || {};
  const name = item.name || '';
  let detail: ReactNode;
  if (name === 'Bash') detail = <pre className="code">{String(input.command || '')}</pre>;
  else if (name === 'Edit' && typeof input.old_string === 'string') detail = <EditDiff before={input.old_string} after={String(input.new_string ?? '')} />;
  else if (name === 'MultiEdit' && Array.isArray(input.edits)) detail = input.edits.map((e: any, i: number) => <EditDiff key={i} before={String(e.old_string ?? '')} after={String(e.new_string ?? '')} />);
  else if (name === 'Write') detail = <EditDiff before="" after={String(input.content ?? '').split('\n').slice(0, 80).join('\n')} />;
  else if (name === 'Agent' || name === 'Task') detail = <pre className="code wrap">{String(input.prompt || '')}</pre>;
  else if (name === 'mcp__puente__codex' || name === 'mcp__puente__claude')
    return (
      <div className="tool-body">
        <div className="ask-plan">
          <Prose text={String(input.prompt || '')} />
        </div>
        {item.result ? (
          <div className="ask-plan">
            <Prose text={consultAnswer(item.result)} />
          </div>
        ) : null}
      </div>
    );
  else if (name === 'ExitPlanMode' && typeof input.plan === 'string')
    return (
      <div className="tool-body">
        <div className="ask-plan">
          <Prose text={input.plan} />
        </div>
      </div>
    );
  else if (name === 'AskUserQuestion' && Array.isArray(input.questions))
    return (
      <div className="tool-body">
        <dl className="answers">
          {input.questions.map((q: any, i: number) => (
            <div key={i}>
              <dt>{String(q.question)}</dt>
              <dd>{item.answers?.[q.question] || (item.status === 'running' ? t('Waiting for you to answer') : t('No answer'))}</dd>
            </div>
          ))}
        </dl>
      </div>
    );
  else if (name.startsWith('mcp__puente__'))
    return (
      <div className="tool-body">
        {Array.isArray(input.paths) && input.paths.length ? <pre className="code wrap">{input.paths.join('\n')}</pre> : null}
        {name === 'mcp__puente__spawn_agent' && input.task ? (
          <div className="ask-plan">
            <Prose text={String(input.task)} />
          </div>
        ) : null}
        {item.result ? <pre className={`code wrap result ${item.status === 'error' ? 'is-error' : ''}`}>{consultAnswer(item.result)}</pre> : null}
      </div>
    );
  else {
    const keys = Object.keys(input);
    detail = keys.length ? <pre className="code wrap">{JSON.stringify(input, null, 2)}</pre> : null;
  }
  return (
    <div className="tool-body">
      {detail}
      {item.children?.length ? (
        <ul className="tool-children">
          {item.children.map((c, i) => (
            <li key={i}>{c}</li>
          ))}
        </ul>
      ) : null}
      {item.result ? <pre className={`code result ${item.status === 'error' ? 'is-error' : ''}`}>{item.result}</pre> : null}
    </div>
  );
}

const ToolRow = memo(function ToolRow({ item }: { item: Item }) {
  const [open, setOpen] = useState(false);
  const codexModels = useStore((s) => s.engines?.codex.models);
  const name = item.name || '';
  if (name === 'TodoWrite' && Array.isArray(item.input?.todos)) {
    return (
      <div className="item tool-plain">
        <Todos todos={item.input!.todos} />
      </div>
    );
  }
  const title = toolTitle(item);
  const edit = name === 'Edit' || name === 'MultiEdit' || name === 'Write';
  // The engine that ran the call and the requested Codex model, when present.
  const asked = name === 'mcp__puente__codex' && item.input?.model ? ` · ${findCodexModel(codexModels, item.input.model)?.name ?? item.input.model}` : '';
  const other = name === 'mcp__puente__codex' ? `Codex${asked}` : name === 'mcp__puente__claude' ? 'Claude Agent' : '';
  const prose = name === 'AskUserQuestion' || name === 'ExitPlanMode' || name.startsWith('mcp__puente__');
  return (
    <div className={`item tool ${open ? 'open' : ''}`}>
      <button className="tool-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="tool-icon">{toolIcon(name)}</span>
        <span className="tool-name">{title.name}</span>
        <span className={`tool-target ${prose || (name === 'Bash' && item.input?.description) ? '' : 'mono'}`}>{title.target}</span>
        {other && <span className="tool-meta engine">{other}</span>}
        {item.childCount ? <span className="tool-meta mono">{item.childCount === 1 ? t('{n} step', { n: item.childCount }) : t('{n} steps', { n: item.childCount })}</span> : null}
        <StatusMark status={item.status} />
        <ChevronRight {...ICON} className="tool-chevron" />
      </button>
      {(open || (edit && item.status === 'running')) && <ToolBody item={item} />}
    </div>
  );
});

const fileDownload = '/api/files/download';
const imageTypes: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif',
};
const previewLimit = 32 * 1024 * 1024;

function transcriptUrl(href: string, key: string) {
  if (key !== 'href') return defaultUrlTransform(href);
  let file = href;
  try {
    if (/^file:\/\//i.test(href)) {
      const url = new URL(href);
      if (url.hostname) return defaultUrlTransform(href);
      file = url.pathname.replace(/^\/(?=[a-z]:\/)/i, '');
    }
    file = decodeURIComponent(file);
  } catch {
    return defaultUrlTransform(href);
  }
  file = file.replace(/(\.[\w-]+):\d+(?::\d+)?$/, '$1');
  const { host, projects } = get();
  const normalized = file.replace(/\\/g, '/');
  const local = /^[a-z]:\//i.test(normalized) ||
    /^\/(?:Users|home|tmp|private|var|mnt|Volumes|workspace)\//.test(normalized) ||
    normalized.startsWith('/') && [host?.home, ...projects.map((p) => p.path)].some((dir) => dir && normalized.startsWith(`${dir.replace(/\/$/, '')}/`));
  if (local) return `${fileDownload}?${new URLSearchParams({ path: file })}`;
  return defaultUrlTransform(href);
}

function ImagePreview({ href, name, contentType, onClose }: { href: string; name: string; contentType: string; onClose: () => void }) {
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);
  const download = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const request = new AbortController();
    let objectUrl: string | undefined;
    download.current?.focus();
    void (async () => {
      try {
        const response = await fetch(href, { signal: request.signal });
        if (!response.ok || Number(response.headers.get('content-length')) > previewLimit) throw new Error();
        const blob = await response.blob();
        if (blob.size > previewLimit) throw new Error();
        if (request.signal.aborted) return;
        objectUrl = URL.createObjectURL(new Blob([blob], { type: contentType }));
        setSrc(objectUrl);
      } catch {
        if (!request.signal.aborted) setFailed(true);
      }
    })();
    return () => {
      request.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [href, contentType]);

  return (
    <Dialog title={name} onClose={onClose} width={960}>
      <div className="dialog-body file-preview">
        {failed ? <p role="status">{t('Could not show the image.')}</p> : src ? <img src={src} alt={name} onError={() => setFailed(true)} /> : <p role="status">{t('Loading image…')}</p>}
        <footer className="dialog-foot">
          <a ref={download} className="btn" href={href} download={name}>{t('Download image')}</a>
        </footer>
      </div>
    </Dialog>
  );
}

/**
 * An image an agent wrote into its answer. It is a link, never loaded by
 * itself: asking another server for it would hand that server whatever the
 * address carries, and an agent can be talked into putting your data there.
 */
function TranscriptImage({ src, alt }: ComponentProps<'img'>) {
  if (!src) return alt ? <>{alt}</> : null;
  let from = '';
  try {
    from = new URL(src).host;
  } catch {
    // a file on this machine
  }
  const name = alt || t('Image');
  return (
    <TranscriptLink href={transcriptUrl(src, 'href')} title={from ? src : undefined}>
      {from ? t('{name} (image at {host})', { name, host: from }) : name}
    </TranscriptLink>
  );
}

function TranscriptLink({ href, ...props }: ComponentProps<'a'>) {
  const [preview, setPreview] = useState(false);
  const trigger = useRef<HTMLAnchorElement>(null);
  if (!href?.startsWith(`${fileDownload}?`)) return <a {...props} href={href} target="_blank" rel="noreferrer" />;
  const file = new URLSearchParams(href.slice(fileDownload.length + 1)).get('path') || '';
  const name = file.split(/[\\/]/).at(-1) || t('File');
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  const contentType = Object.hasOwn(imageTypes, extension) ? imageTypes[extension] : undefined;
  return (
    <>
      <a {...props} ref={trigger} href={href} download={name} onClick={contentType ? (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        setPreview(true);
      } : undefined} />
      {preview && contentType && <ImagePreview href={href} name={name} contentType={contentType} onClose={() => {
        setPreview(false);
        trigger.current?.focus();
      }} />}
    </>
  );
}

const Prose = memo(function Prose({ text }: { text: string }) {
  return (
    <div className="prose">
      <Markdown
        remarkPlugins={[remarkGfm]}
        urlTransform={transcriptUrl}
        components={{
          a: ({ node: _n, ...p }) => <TranscriptLink {...p} />,
          img: ({ node: _n, ...p }) => <TranscriptImage {...p} />,
          table: ({ node: _n, ...p }) => (
            <div className="table-wrap">
              <table {...p} />
            </div>
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  );
});

export { Prose };

// ---- runs of tool calls, folded into one line ----------------------------------

export type Block = { kind: 'item'; item: Item } | { kind: 'tools'; id: string; items: Item[] };

const isPlainTool = (i: Item) => i.kind === 'tool' && !(i.name === 'TodoWrite' && Array.isArray(i.input?.todos)) && i.name !== 'AskUserQuestion' && i.name !== 'ExitPlanMode' && !i.name?.startsWith('mcp__puente__');

/** Three or more tool calls in a row read as one step; fewer stay as they are. */
export function toBlocks(items: Item[]): Block[] {
  const out: Block[] = [];
  let run: Item[] = [];
  const flush = () => {
    if (run.length >= 3) out.push({ kind: 'tools', id: run[0].id, items: run });
    else for (const item of run) out.push({ kind: 'item', item });
    run = [];
  };
  for (const item of items) {
    if (isPlainTool(item)) run.push(item);
    else {
      flush();
      out.push({ kind: 'item', item });
    }
  }
  flush();
  return out;
}

function summarize(tools: Item[]) {
  let read = 0;
  let bash = 0;
  let search = 0;
  let web = 0;
  let sub = 0;
  let other = 0;
  const edited = new Set<string>();
  for (const tool of tools) {
    const name = tool.name || '';
    if (name === 'Read' || name === 'NotebookRead') read++;
    else if (name === 'Edit' || name === 'MultiEdit' || name === 'Write' || name === 'NotebookEdit') edited.add(String(tool.input?.file_path ?? tool.id));
    else if (name === 'Bash' || name === 'BashOutput' || name === 'KillShell') bash++;
    else if (name === 'Grep' || name === 'Glob' || name === 'ToolSearch') search++;
    else if (name === 'WebFetch' || name === 'WebSearch') web++;
    else if (name === 'Agent' || name === 'Task') sub++;
    else other++;
  }
  // Each part is a whole text; the list is joined with commas and starts with a capital.
  const parts = [
    read && (read === 1 ? t('read {n} file', { n: read }) : t('read {n} files', { n: read })),
    edited.size && (edited.size === 1 ? t('edited {n} file', { n: edited.size }) : t('edited {n} files', { n: edited.size })),
    bash && (bash === 1 ? t('ran {n} command', { n: bash }) : t('ran {n} commands', { n: bash })),
    search && (search === 1 ? t('searched once') : t('searched {n} times', { n: search })),
    web && (web === 1 ? t('checked the web once') : t('checked the web {n} times', { n: web })),
    sub && (sub === 1 ? t('launched {n} subagent', { n: sub }) : t('launched {n} subagents', { n: sub })),
    other && (other === 1 ? t('used {n} tool', { n: other }) : t('used {n} tools', { n: other })),
  ].filter(Boolean) as string[];
  const text = parts.join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export const ToolGroup = memo(function ToolGroup({ items }: { items: Item[] }) {
  const [open, setOpen] = useState(false);
  const running = items.find((i) => i.status === 'running');
  const failed = items.filter((i) => i.status === 'error').length;
  const denied = items.filter((i) => i.status === 'denied').length;
  const now = running ? toolTitle(running) : null;
  return (
    <div className={`item tool tool-group ${open ? 'open' : ''}`}>
      <button className="tool-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="tool-icon">
          <Layers {...ICON} />
        </span>
        <span className="tool-name">{summarize(items)}</span>
        <span className="tool-target">{now ? t('now: {name} {target}', { name: now.name, target: now.target }) : ''}</span>
        {failed > 0 && <span className="tool-meta neg">{failed === 1 ? tc('one', '{n} failed', { n: failed }) : tc('many', '{n} failed', { n: failed })}</span>}
        {denied > 0 && <span className="tool-meta">{denied === 1 ? tc('one', '{n} denied', { n: denied }) : tc('many', '{n} denied', { n: denied })}</span>}
        {running ? <Orb state="working" label={t('In progress')} /> : <Check {...ICON} className="muted" aria-label={tc('status', 'Done')} />}
        <ChevronRight {...ICON} className="tool-chevron" />
      </button>
      {open && (
        <div className="tool-group-body">
          {items.map((item) => (
            <ToolRow key={item.id} item={item} />
          ))}
        </div>
      )}
    </div>
  );
});

export const TranscriptItem = memo(function TranscriptItem({ item }: { item: Item }) {
  switch (item.kind) {
    case 'user':
      return (
        <div className="item user">
          {item.images?.length ? (
            <div className="sent-images">
              {item.images.map((name) => (
                <a key={name} href={`/api/upload/${name}`} target="_blank" rel="noreferrer">
                  <img src={`/api/upload/${name}`} alt={t('Attached image')} loading="lazy" />
                </a>
              ))}
            </div>
          ) : null}
          {item.files?.length ? (
            <div className="sent-files">
              {item.files.map((f) => (
                <a key={f.name} className="sent-file" href={`/api/upload/${f.name}`} title={t('Download {name}', { name: f.label })}>
                  <FileText size={16} strokeWidth={1.5} />
                  <span className="file-name">{f.label}</span>
                  <span className="file-size mono">{fmtBytes(f.size)}</span>
                </a>
              ))}
            </div>
          ) : null}
          {item.via === 'mcp' && <span className="via">{t('Written by another agent, via MCP')}</span>}
          {item.via?.startsWith('agent:') && <span className="via">{t('Written by the agent "{name}"', { name: item.via.slice(6) })}</span>}
          {item.text ? <div className="bubble">{item.text}</div> : null}
        </div>
      );
    case 'assistant':
      return (
        <div className="item assistant">
          <Prose text={item.text || ''} />
        </div>
      );
    case 'thinking':
      return <Thinking text={item.text || ''} />;
    case 'tool':
      return <ToolRow item={item} />;
    case 'system':
      return (
        <div className={`item note ${item.tone === 'error' ? 'note-error' : ''}`}>
          <span>{item.text}</span>
          {item.action === 'claude-login' && (
            <button className="btn btn-primary note-action" onClick={() => openModal({ kind: 'subscriptions', signIn: 'claude' })}>
              {t('Sign in again')}
            </button>
          )}
        </div>
      );
    case 'result':
      return (
        <div className="item turn-end mono">
          <span>{fmtDuration(item.durationMs || 0)}</span>
          {item.tokens ? (
            <span title={t('Input and output tokens for the turn, and what they would cost at API prices')}>
              {item.costUsd ? `${fmtCost(item.costUsd)} · ` : ''}
              {fmtTokens(item.tokens.input)} + {fmtTokens(item.tokens.output)} tokens
            </span>
          ) : (
            <span>{fmtCost(item.costUsd || 0)}</span>
          )}
        </div>
      );
    default:
      return null;
  }
});

function Thinking({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`item tool ${open ? 'open' : ''}`}>
      <button className="tool-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="tool-icon">
          <Brain {...ICON} />
        </span>
        <span className="tool-name">{t('Reasoning')}</span>
        <span className="tool-target" />
        <ChevronRight {...ICON} className="tool-chevron" />
      </button>
      {open && (
        <div className="tool-body">
          <pre className="code wrap">{text}</pre>
        </div>
      )}
    </div>
  );
}
