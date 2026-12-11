// One agent: header with context and cost, the conversation, permission
// requests and the composer with model, effort and mode.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Archive, ArrowUp, Copy, FileDiff, FileText, GitBranch, History, Menu as MenuIcon, MessagesSquare, MoreHorizontal, Paperclip, Pencil, Power, Shrink, Square, Trash2, X, Plus } from 'lucide-react';
import { BotAvatar } from './BotAvatar';
import { EditDiff, Prose, ToolGroup, TranscriptItem, toBlocks } from './Transcript';
import { ContextReadout, Elapsed, Menu, Picker, askConfirm, askText, type MenuItem, Orb, orbFor } from './ui';
import { Attention, Metal, WritingGlow } from './fx';
import { EFFORT_LABEL, FALLBACK_MODELS, MODES, STATUS_LABEL, fmtBytes, fmtUse, ownUsd, tildePath, CODEX_MODES, CODEX_EFFORTS, AGY_MODES, findCodexModel } from './format';
import { cmd, openModal, set, toast, useStore, type Agent, type Item, type PermissionRequest, type Project, openBoard, selectAgent } from './store';

const ICON = { size: 16, strokeWidth: 1.5 } as const;
const NO_ITEMS: Item[] = [];

export function AgentView({ agent, project }: { agent: Agent; project: Project }) {
  const items = useStore((s) => s.items[agent.id]) ?? NO_ITEMS;
  const home = useStore((s) => s.host?.home);

  // The agent celebrates for a moment, then the "done" mark clears because you saw it.
  useEffect(() => {
    if (agent.status !== 'done') return;
    const clear = () => !document.hidden && cmd('seen', { agentId: agent.id });
    const t = setTimeout(clear, 6000);
    document.addEventListener('visibilitychange', clear);
    return () => {
      clearTimeout(t);
      document.removeEventListener('visibilitychange', clear);
    };
  }, [agent.status, agent.id]);

  return (
    <section className="agent">
      <Header agent={agent} project={project} home={home} />
      <Conversation agent={agent} items={items} />
      <div className="dock">
        <div className="column">
          {agent.pending.map((req) => (
            <Attention key={req.id}>
              <Permission agent={agent} project={project} req={req} />
            </Attention>
          ))}
          <Composer agent={agent} started={!!agent.sessionId || items.length > 0} />
        </div>
      </div>
    </section>
  );
}

// ---- header ------------------------------------------------------------------

/** Taking an agent out of Puente: to the project's history, or for good. Shared by the agent's own menu and its card. */
export function removalItems(agent: Agent): MenuItem[] {
  const keeper = agent.engine === 'codex' ? 'Codex' : agent.engine === 'antigravity' ? 'Antigravity' : 'Claude Agent';
  return [
    {
      label: 'Archivar',
      hint: 'Sale de la lista y queda en el historial del proyecto',
      icon: <Archive {...ICON} />,
      disabled: agent.running,
      onSelect: () => cmd('archiveAgent', { agentId: agent.id, archived: true }),
    },
    {
      label: 'Eliminar agente',
      hint: agent.running ? 'Está trabajando: se detiene y se borra' : undefined,
      icon: <Trash2 {...ICON} />,
      danger: true,
      onSelect: async () => {
        const ok = await askConfirm({
          title: 'Eliminar agente',
          body: `Se borra «${agent.title}» de Puente${agent.running ? ' y se detiene lo que está haciendo' : ''}. ${agent.sessionId ? `La sesión sigue guardada en ${keeper} y puedes reanudarla después.` : 'Todavía no tiene conversación.'}`,
          confirm: 'Eliminar',
          danger: true,
        });
        if (ok) cmd('deleteAgent', { agentId: agent.id });
      },
    },
  ];
}

function Header({ agent, project, home }: { agent: Agent; project: Project; home?: string }) {
  const branch = agent.worktree?.branch || project.git?.branch;
  const channel = useStore((s) => s.channels[project.id]);
  const holding = channel?.claims.find((k) => k.agentId === agent.id);
  const parent = useStore((s) => (agent.parentId ? s.agents.find((a) => a.id === agent.parentId) : undefined));
  const agyReady = useStore((s) => s.engines?.antigravity);
  // Each engine has its own way of picking a conversation up in a terminal.
  const resume = agent.engine === 'codex' ? 'codex resume' : agent.engine === 'antigravity' ? 'agy --conversation' : 'claude --resume';
  const canCompact = !!agent.sessionId && !agent.running && !!agent.context && agent.context.used > 0;
  const menu: MenuItem[] = [
    {
      label: 'Renombrar',
      icon: <Pencil {...ICON} />,
      onSelect: async () => {
        const title = await askText({ title: 'Renombrar agente', label: 'Nombre', initial: agent.title, confirm: 'Guardar' });
        if (title) cmd('renameAgent', { agentId: agent.id, title });
      },
    },
    {
      label: 'Copiar comando para la terminal',
      hint: agent.sessionId ? `Reanuda esta sesión con ${resume}` : 'Disponible después del primer mensaje',
      icon: <Copy {...ICON} />,
      disabled: !agent.sessionId,
      onSelect: () => {
        const dir = agent.cwd || project.path;
        const text = `cd ${JSON.stringify(dir)} && ${resume} ${agent.sessionId}`;
        navigator.clipboard?.writeText(text).then(
          () => toast('Comando copiado'),
          () => toast(text),
        );
      },
    },
    {
      label: 'Apagar el proceso',
      hint: 'La conversación se conserva y se reanuda al escribir',
      icon: <Power {...ICON} />,
      disabled: !agent.live || agent.running,
      onSelect: () => cmd('stop', { agentId: agent.id }),
    },
    { label: 'Historial del proyecto', icon: <History {...ICON} />, onSelect: () => openModal({ kind: 'history', projectId: project.id }) },
    { label: 'Tablero del proyecto', hint: 'Qué tiene tomado cada agente y lo que se avisan', icon: <MessagesSquare {...ICON} />, onSelect: () => openBoard(project.id) },
    ...(agent.engine ? [{ label: 'Nuevo Claude Agent aquí', hint: 'En este mismo proyecto, con tu configuración de Anthropic', icon: <Plus {...ICON} />, onSelect: () => cmd('createAgent', { projectId: project.id }) }] : []),
    ...(agent.engine !== 'codex' ? [{ label: 'Nuevo agente de Codex aquí', hint: 'En este mismo proyecto, con tu cuenta de Codex', icon: <Plus {...ICON} />, onSelect: () => cmd('createAgent', { projectId: project.id, engine: 'codex' }) }] : []),
    ...(agent.engine !== 'antigravity' && agyReady?.available ? [{ label: 'Nuevo agente de Antigravity aquí', hint: 'En este mismo proyecto, con tu cuenta de Google', icon: <Plus {...ICON} />, onSelect: () => cmd('createAgent', { projectId: project.id, engine: 'antigravity' }) }] : []),
    'divider',
    ...removalItems(agent),
  ];
  return (
    <header className="agent-head">
      <button className="icon-btn nav-toggle" aria-label="Abrir navegación" onClick={() => set({ navOpen: true })}>
        <MenuIcon {...ICON} />
      </button>
      <BotAvatar avatar={agent.avatar} status={agent.status} size={40} follow />
      <div className="agent-id">
        <h1 title={agent.title}>{agent.title}</h1>
        <p>
          <span title={tildePath(agent.cwd || project.path, home)}>{project.name}</span>
          {branch && (
            <span className="branch mono">
              <GitBranch size={12} strokeWidth={1.5} />
              {branch}
            </span>
          )}
          {agent.engine === 'codex' && <span className="engine">Codex</span>}
          {agent.engine === 'antigravity' && <span className="engine">Antigravity</span>}
          {parent && (
            <button className="holding" onClick={() => selectAgent(parent.id)} title="Abrir el agente que lo lanzó">
              Lanzado por: {parent.title}
            </button>
          )}
          <span className={`state state-${agent.status}`}>{STATUS_LABEL[agent.status]}</span>
          {holding && (
            <span className="holding" title={holding.paths.length ? holding.paths.join('\n') : 'Sin rutas'}>
              Tiene: {holding.what}
            </span>
          )}
        </p>
      </div>
      <div className="agent-gauges">
        {agent.engine === 'codex' ? (
          <span className="cost mono" title="Uso de Codex. El importe se estima con los precios de API de OpenAI.">
            {fmtUse({ usd: ownUsd(agent), tokens: agent.tokens || 0 })}
          </span>
        ) : agent.engine === 'antigravity' ? (
          <>
            <ContextReadout agent={agent} />
            <span className="cost mono" title="Uso de Antigravity. El importe se estima con los precios de API de Google.">
              {fmtUse({ usd: ownUsd(agent), tokens: agent.tokens || 0 })}
            </span>
          </>
        ) : (
          <>
            <ContextReadout agent={agent} />
            <span className="cost mono" title="Costo y tokens que reporta Claude Code">
              {fmtUse({ usd: agent.costUsd || 0, tokens: agent.tokens || 0 })}
            </span>
          </>
        )}
        {project.git && (
          <button className="btn btn-sm" onClick={() => openModal({ kind: 'changes', agentId: agent.id })} title="Ver lo que cambió en el repositorio">
            <FileDiff {...ICON} />
            <span>Cambios</span>
            {!agent.worktree && project.git.dirty > 0 && <span className="mono btn-count">{project.git.dirty}</span>}
          </button>
        )}
        <button className="btn btn-sm" onClick={() => openBoard(project.id)} title="Tablero del proyecto: qué tiene tomado cada agente y lo que se avisan" aria-label="Tablero del proyecto">
          <MessagesSquare {...ICON} />
          <span>Tablero</span>
          {channel?.claims.length ? <span className="mono btn-count">{channel.claims.length}</span> : null}
        </button>
        {!agent.engine && (
          <button className="btn btn-sm" disabled={!canCompact} onClick={() => cmd('compact', { agentId: agent.id })} title="Resume la conversación para liberar contexto">
            <Shrink {...ICON} />
            <span>Compactar</span>
          </button>
        )}
        <Menu
          items={menu}
          align="end"
          width={300}
          trigger={(p) => (
            <button {...p} className="icon-btn" aria-label="Más acciones">
              <MoreHorizontal {...ICON} />
            </button>
          )}
        />
      </div>
    </header>
  );
}

// ---- conversation ------------------------------------------------------------

function Conversation({ agent, items }: { agent: Agent; items: Item[] }) {
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const last = items[items.length - 1];
  const blocks = useMemo(() => toBlocks(items), [items]);

  useLayoutEffect(() => {
    stick.current = true;
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [agent.id]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [items, agent.running, agent.pending.length, last?.text]);

  const empty = !items.length && !agent.running;
  return (
    <div
      className="scroll"
      ref={scroller}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
    >
      <div className="column transcript">
        {empty ? (
          <div className="blank">
            <BotAvatar avatar={agent.avatar} status="idle" size={96} follow hero />
            <p>Escribe la primera instrucción para este agente</p>
          </div>
        ) : (
          blocks.map((b) => (b.kind === 'tools' ? <ToolGroup key={b.id} items={b.items} /> : <TranscriptItem key={b.item.id} item={b.item} />))
        )}
        {agent.running && !agent.pending.length && (
          <div className="item live">
            <Orb state={orbFor(agent)} label={agent.activity || STATUS_LABEL[agent.status]} color={agent.avatar.color} />
            <span className="live-text">{agent.activity || STATUS_LABEL[agent.status]}</span>
            {agent.turnStartedAt > 0 && <Elapsed since={agent.turnStartedAt} />}
          </div>
        )}
      </div>
    </div>
  );
}

// ---- permission requests -----------------------------------------------------

export function Permission({ agent, project, req }: { agent: Agent; project: Project; req: PermissionRequest }) {
  const [note, setNote] = useState('');
  const codex = useStore((s) => s.engines?.codex);
  const reply = (decision: 'allow' | 'always' | 'deny', extra: Record<string, unknown> = {}) => cmd('permission', { agentId: agent.id, requestId: req.id, decision, ...extra });

  if (req.toolName === 'AskUserQuestion' && Array.isArray(req.input.questions)) return <Question agent={agent} req={req} />;

  const isPlan = req.toolName === 'ExitPlanMode';
  const input = req.input;
  if (req.toolName === 'mcp__puente__codex') {
    // Which model will do it: the one Claude named, or the one Codex has by default.
    const usual = codex?.defaultModel;
    const which = input.model
      ? (findCodexModel(codex?.models, input.model)?.name ?? String(input.model))
      : usual
        ? `${findCodexModel(codex?.models, usual)?.name ?? usual}, el que Codex tiene por defecto`
        : 'el modelo que Codex tiene por defecto';
    const effort = typeof input.effort === 'string' ? ` Esfuerzo: ${(EFFORT_LABEL[input.effort] ?? input.effort).toLowerCase()}.` : '';
    return (
      <div className="ask">
        <div className="ask-head">
          <h3>Claude quiere pasarle esto a Codex</h3>
          <p>
            {input.allow_edits ? 'Codex podrá editar archivos de este proyecto.' : 'Codex solo va a leer y responder, sin cambiar nada.'} Usa la cuenta de Codex configurada en esta máquina. Modelo: {which}.{effort}
          </p>
        </div>
        <div className="ask-plan">
          <Prose text={String(input.prompt || '')} />
        </div>
        <div className="ask-actions">
          <button className="btn btn-primary" onClick={() => reply('allow')}>
            Permitir
          </button>
          <form
            className="ask-deny"
            onSubmit={(e) => {
              e.preventDefault();
              reply('deny', { message: note });
            }}
          >
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Qué hacer en su lugar" aria-label="Mensaje para Claude" />
            <button className="btn" type="submit">
              Rechazar
            </button>
          </form>
        </div>
      </div>
    );
  }
  if (req.toolName === 'mcp__puente__spawn_agent') {
    const withCodex = input.engine === 'codex';
    return (
      <div className="ask">
        <div className="ask-head">
          <h3>Claude quiere lanzar otro agente{input.title ? `: ${String(input.title)}` : ''}</h3>
          <p>
            {withCodex
              ? 'Será un agente de Codex: edita archivos y corre comandos por su cuenta, dentro de la carpeta de este proyecto, con la cuenta de Codex configurada.'
              : 'Será un Claude Agent en este mismo proyecto. Empieza en «Pedir permiso»: te pregunta antes de editar o ejecutar algo.'}{' '}
            Aparece en el tablero, tiene su propio costo y no puede lanzar más agentes.
          </p>
        </div>
        <div className="ask-plan">
          <Prose text={String(input.task || '')} />
        </div>
        <div className="ask-actions">
          <button className="btn btn-primary" onClick={() => reply('allow')}>
            Lanzarlo
          </button>
          <form
            className="ask-deny"
            onSubmit={(e) => {
              e.preventDefault();
              reply('deny', { message: note });
            }}
          >
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Qué hacer en su lugar" aria-label="Mensaje para Claude" />
            <button className="btn" type="submit">
              Rechazar
            </button>
          </form>
        </div>
      </div>
    );
  }
  const root = agent.cwd || project.path;
  const file = typeof input.file_path === 'string' ? (input.file_path.startsWith(root) ? input.file_path.slice(root.length).replace(/^[\\/]/, '') : input.file_path) : '';
  const VERB: Record<string, string> = { Bash: 'ejecutar un comando', Edit: 'editar', MultiEdit: 'editar', Write: 'escribir', Read: 'leer', WebFetch: 'abrir una página', NotebookEdit: 'editar' };
  // The card says who is asking: the engine this agent runs on.
  const who = agent.engine === 'antigravity' ? 'Antigravity' : 'Claude';
  const title = isPlan
    ? 'Claude terminó el plan'
    : req.title || (VERB[req.toolName] ? `${who} quiere ${VERB[req.toolName]}${file ? ` ${file}` : ''}` : `${who} quiere usar ${req.toolName.replace(/^mcp__/, '').replace(/__/g, ' · ')}`);
  let preview: ReactNode = null;
  if (req.toolName === 'Bash') preview = <pre className="code ask-code">{String(input.command || '')}</pre>;
  else if (req.toolName === 'Edit' && typeof input.old_string === 'string') preview = <EditDiff before={input.old_string} after={String(input.new_string ?? '')} />;
  else if (req.toolName === 'MultiEdit' && Array.isArray(input.edits)) preview = input.edits.map((e: any, i: number) => <EditDiff key={i} before={String(e.old_string ?? '')} after={String(e.new_string ?? '')} />);
  else if (req.toolName === 'Write') preview = <EditDiff before="" after={String(input.content ?? '').split('\n').slice(0, 60).join('\n')} />;
  else if (input.url) preview = <pre className="code ask-code">{String(input.url)}</pre>;
  else if (!file && Object.keys(input).length) preview = <pre className="code ask-code">{JSON.stringify(input, null, 2)}</pre>;
  const blurb = req.description || (req.toolName === 'Bash' && input.description ? String(input.description) : req.blockedPath ? `Fuera de la carpeta del proyecto: ${req.blockedPath}` : '');

  return (
    <div className="ask">
      <div className="ask-head">
        <h3>{title}</h3>
        {blurb && <p>{blurb}</p>}
      </div>
      {isPlan && typeof input.plan === 'string' ? (
        <div className="ask-plan">
          <Prose text={input.plan} />
        </div>
      ) : (
        preview
      )}
      <div className="ask-actions">
        <button className="btn btn-primary" onClick={() => reply('allow')}>
          {isPlan ? 'Aprobar el plan' : 'Permitir'}
        </button>
        {req.canAlways && !isPlan && (
          <button className="btn" onClick={() => reply('always')} title={req.alwaysLabel}>
            Permitir siempre
            {req.alwaysLabel && <span className="mono ask-rule">{req.alwaysLabel}</span>}
          </button>
        )}
        <form
          className="ask-deny"
          onSubmit={(e) => {
            e.preventDefault();
            reply('deny', { message: note });
          }}
        >
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={isPlan ? 'Qué cambiar del plan' : 'Qué hacer en su lugar'} aria-label="Mensaje para Claude" />
          <button className="btn" type="submit">
            {isPlan ? 'Seguir planeando' : 'Rechazar'}
          </button>
        </form>
      </div>
    </div>
  );
}

type Q = { question: string; header?: string; multiSelect?: boolean; options: { label: string; description?: string }[] };

function Question({ agent, req }: { agent: Agent; req: PermissionRequest }) {
  const questions = req.input.questions as Q[];
  const [picked, setPicked] = useState<Record<number, string[]>>({});
  const [other, setOther] = useState<Record<number, string>>({});
  const answerOf = (i: number) => [...(picked[i] || []), ...(other[i]?.trim() ? [other[i].trim()] : [])].join(', ');
  const complete = questions.every((_, i) => answerOf(i));
  const submit = () => {
    const answers: Record<string, string> = {};
    questions.forEach((q, i) => (answers[q.question] = answerOf(i)));
    cmd('permission', { agentId: agent.id, requestId: req.id, decision: 'allow', updatedInput: { ...req.input, answers } });
  };
  return (
    <div className="ask">
      {questions.map((q, i) => (
        <fieldset key={i} className="ask-q">
          <legend>
            {q.question}
            {q.multiSelect && <span className="ask-multi">Puedes elegir varias</span>}
          </legend>
          {q.options.map((o) => {
            const on = (picked[i] || []).includes(o.label);
            return (
              <button
                key={o.label}
                type="button"
                className={`option ${q.multiSelect ? 'multi' : ''} ${on ? 'on' : ''}`}
                aria-pressed={on}
                onClick={() =>
                  setPicked((p) => {
                    const cur = p[i] || [];
                    const next = q.multiSelect ? (on ? cur.filter((x) => x !== o.label) : [...cur, o.label]) : on ? [] : [o.label];
                    return { ...p, [i]: next };
                  })
                }
              >
                <span className="option-mark" />
                <span className="option-text">
                  <span>{o.label}</span>
                  {o.description && <span className="option-hint">{o.description}</span>}
                </span>
              </button>
            );
          })}
          <input className="ask-other" value={other[i] || ''} onChange={(e) => setOther((s) => ({ ...s, [i]: e.target.value }))} placeholder="Otra respuesta" />
        </fieldset>
      ))}
      <div className="ask-actions">
        <button className="btn btn-primary" disabled={!complete} onClick={submit}>
          Responder
        </button>
        <button className="btn" onClick={() => cmd('permission', { agentId: agent.id, requestId: req.id, decision: 'deny' })}>
          Omitir
        </button>
      </div>
    </div>
  );
}

// ---- composer ----------------------------------------------------------------

const drafts = new Map<string, string>();

export type Attachment = { mediaType: string; data: string; url: string };

/** Shrink an image to what the model reads anyway and encode it for sending. */
export async function toAttachment(file: File): Promise<Attachment | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1568 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const encode = (type: string) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.86));
    let blob = file.type === 'image/png' ? await encode('image/png') : null;
    if (!blob || blob.size > 1_500_000) blob = await encode('image/jpeg');
    if (!blob) return null;
    const url: string = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob!);
    });
    return { mediaType: blob.type, data: url.slice(url.indexOf(',') + 1), url };
  } catch {
    return null;
  }
}

/** A file that is not an image: sent as it is, for the agent to read from disk. */
export type FileAttachment = { name: string; size: number; data: string };

export const FILE_LIMIT = 20 << 20;
const FILES_LIMIT = 30 << 20;

/** Encode a file for sending. Null for what cannot be read, such as a folder dropped by mistake. */
export async function toFile(file: File): Promise<FileAttachment | null> {
  try {
    const url: string = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const data = url.slice(url.indexOf(',') + 1);
    return data ? { name: file.name || 'archivo', size: file.size, data } : null;
  } catch {
    return null;
  }
}

type Engine = 'claude' | 'codex' | 'antigravity';
const ENGINE_NAME: Record<Engine, string> = { claude: 'Claude Agent', codex: 'Codex', antigravity: 'Antigravity' };

function Composer({ agent, started }: { agent: Agent; started: boolean }) {
  const codexReady = useStore((s) => s.engines?.codex);
  const agyReady = useStore((s) => s.engines?.antigravity);
  const [text, setText] = useState(() => drafts.get(agent.id) ?? '');
  const [images, setImages] = useState<Attachment[]>([]);
  const [files, setFiles] = useState<FileAttachment[]>([]);
  const [pick, setPick] = useState(0);
  // The other engines the first message also goes to, each with an agent of its own.
  const [also, setAlso] = useState<Engine[]>([]);
  const [dragging, setDragging] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const models = useStore((s) => s.models) ?? FALLBACK_MODELS;
  const commands = useStore((s) => s.commands);

  useEffect(() => {
    setText(drafts.get(agent.id) ?? '');
    setAlso([]);
    if (window.matchMedia('(pointer: fine)').matches) area.current?.focus();
  }, [agent.id]);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  const update = (v: string) => {
    setText(v);
    drafts.set(agent.id, v);
  };
  const own: Engine = agent.engine ?? 'claude';
  const usable = (e: Engine) => e === 'claude' || !!(e === 'codex' ? codexReady : agyReady)?.available;
  const extras = started ? [] : also.filter((e) => e !== own && usable(e));
  const send = () => {
    if (!text.trim() && !images.length && !files.length) return;
    cmd('send', { agentId: agent.id, text, images: images.map(({ mediaType, data }) => ({ mediaType, data })), files: files.map(({ name, data }) => ({ name, data })), also: extras });
    if (extras.length) toast(`También salió con ${extras.map((e) => ENGINE_NAME[e]).join(' y ')}: cada uno trabaja en su propio agente, en este proyecto`);
    setAlso([]);
    update('');
    setImages([]);
    setFiles([]);
  };
  // Callers pass a copy of the picker's list: clearing the picker, so the same photo can be chosen again, empties
  // the list it handed out on iPhone, and only the photo already being read would survive.
  const attach = async (picked: Iterable<File>) => {
    const pics: Attachment[] = [];
    const docs: FileAttachment[] = [];
    let room = FILES_LIMIT - files.reduce((n, f) => n + f.size, 0);
    let why = '';
    for (const file of picked) {
      // An image goes as an image, which the agent sees at once. One this browser cannot draw goes as a file.
      const pic = file.type.startsWith('image/') ? await toAttachment(file) : null;
      if (pic) {
        pics.push(pic);
      } else if (file.size > FILE_LIMIT) {
        why = `«${file.name}» pesa más de 20 MB`;
      } else if (file.size > room) {
        why = 'Entre todos los archivos de un mensaje caben 30 MB';
      } else {
        const doc = await toFile(file);
        if (doc) {
          docs.push(doc);
          room -= doc.size;
        } else {
          why = `No se pudo leer «${file.name}»`;
        }
      }
    }
    if (pics.length) setImages((cur) => [...cur, ...pics].slice(0, 8));
    if (docs.length) setFiles((cur) => [...cur, ...docs].slice(0, 8));
    if (why) toast(why);
  };

  // Slash commands: offered while the message is a single word that starts with "/".
  const slash = /^\/[^\s]*$/.test(text) ? text.slice(1).toLowerCase() : null;
  const matches = useMemo(() => {
    if (slash === null || !commands) return [];
    const starts = commands.filter((c) => c.name.toLowerCase().startsWith(slash));
    const rest = commands.filter((c) => !c.name.toLowerCase().startsWith(slash) && c.name.toLowerCase().includes(slash));
    return [...starts, ...rest].slice(0, 8);
  }, [slash, commands]);
  const exact = matches.length > 0 && matches[0].name.toLowerCase() === slash;
  useEffect(() => setPick(0), [slash]);
  // The menu opens above the box, but the dock that holds the box scrolls and would cut it off,
  // so it is placed against the window from where the box is.
  const shell = useRef<HTMLDivElement>(null);
  const [slashAt, setSlashAt] = useState<{ left: number; width: number; bottom: number }>();
  const offering = matches.length > 0 && !exact;
  useLayoutEffect(() => {
    if (!offering) return;
    const place = () => {
      const r = shell.current?.getBoundingClientRect();
      if (r) setSlashAt({ left: r.left, width: r.width, bottom: window.innerHeight - r.top + 8 });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [offering]);
  const accept = (name: string) => {
    update(`/${name} `);
    area.current?.focus();
  };

  const isCodex = agent.engine === 'codex';
  const isAgy = agent.engine === 'antigravity';
  const modes = isCodex ? CODEX_MODES : isAgy ? AGY_MODES : MODES;
  const risky = isCodex ? 'danger-full-access' : isAgy ? 'bypass' : 'bypassPermissions';
  const agyModel = agyReady?.models.find((m) => m.value === agent.model);
  const model = isCodex || isAgy ? undefined : (models.find((m) => m.value === agent.model) ?? models[0]);
  // With Antigravity's own default the model is not known here, so every level it has is offered.
  const efforts = isCodex ? CODEX_EFFORTS : isAgy ? (agyModel?.efforts.length ? agyModel.efforts : agent.model === 'default' ? CODEX_EFFORTS : []) : model?.efforts?.length ? model.efforts : [];
  const mode = modes.find((m) => m.value === agent.permissionMode) ?? modes[isCodex ? 1 : 0];
  const engineName = ENGINE_NAME[own];

  const claudeModels: MenuItem[] = useMemo(
    () => models.map((m) => ({ label: m.name, hint: m.description, selected: m.value === agent.model, onSelect: () => cmd('setModel', { agentId: agent.id, model: m.value }) })),
    [models, agent.model, agent.id],
  );
  // Codex's models are the ones its own CLI last listed for this account. When that list is not there: its default, or a name typed by hand.
  const known = codexReady?.models ?? [];
  const codexModel = findCodexModel(known, agent.model);
  const codexModels: MenuItem[] = [
    {
      label: 'Por defecto',
      hint: codexReady?.defaultModel ? `El que Codex tiene configurado: ${findCodexModel(known, codexReady.defaultModel)?.name ?? codexReady.defaultModel}` : 'El modelo que Codex tiene configurado',
      selected: agent.model === 'default',
      onSelect: () => cmd('setModel', { agentId: agent.id, model: 'default' }),
    },
    ...known.map((m) => ({ label: m.name, hint: m.description, selected: m.value === codexModel?.value, onSelect: () => cmd('setModel', { agentId: agent.id, model: m.value }) })),
    ...(agent.model !== 'default' && !codexModel ? [{ label: agent.model, selected: true, onSelect: () => {} }] : []),
    {
      label: 'Otro modelo',
      hint: 'Escribe su nombre tal como lo usa Codex',
      onSelect: async () => {
        const name = await askText({ title: 'Modelo de Codex', label: 'Nombre del modelo', initial: agent.model === 'default' ? '' : agent.model, confirm: 'Usar' });
        if (name) cmd('setModel', { agentId: agent.id, model: name.trim() });
      },
    },
  ];
  // Antigravity's models are the ones its CLI lists for this account: Gemini, and whatever else the plan includes.
  const agyModels: MenuItem[] = [
    { label: 'Por defecto', hint: 'El modelo que Antigravity tiene configurado', selected: agent.model === 'default', onSelect: () => cmd('setModel', { agentId: agent.id, model: 'default' }) },
    ...(agyReady?.models ?? []).map((m) => ({ label: m.name, hint: m.description, selected: m.value === agent.model, onSelect: () => cmd('setModel', { agentId: agent.id, model: m.value }) })),
    ...(agent.model !== 'default' && !agyModel ? [{ label: agent.model, selected: true, onSelect: () => {} }] : []),
  ];
  const modelItems = isCodex ? codexModels : isAgy ? agyModels : claudeModels;
  // Which subscriptions the work goes to. One or several can be ticked until the first message: this agent runs on
  // one of them and each of the others gets an agent of its own with the same message. After that it is only shown.
  const tick = (e: Engine) => {
    if (e !== own) return setAlso(extras.includes(e) ? extras.filter((x) => x !== e) : [...extras, e]);
    // Unticking the one this agent runs on hands the agent to the next one chosen. The last one stays.
    if (!extras.length) return;
    cmd('setEngine', { agentId: agent.id, engine: extras[0] });
    setAlso(extras.slice(1));
  };
  const chosen = (e: Engine) => e === own || extras.includes(e);
  // Once the conversation has started there is one engine, and it can be handed to another: the new one is told what happened so far.
  const moveTo = async (e: Engine) => {
    if (e === own) return;
    const ok = await askConfirm({
      title: `Continuar con ${ENGINE_NAME[e]}`,
      body: `La conversación sigue aquí mismo. ${ENGINE_NAME[e]} empieza sin memoria de lo anterior, así que Puente le pasa lo que se habló y se hizo con ${ENGINE_NAME[own]} junto con tu siguiente mensaje. Arranca con el modelo y el modo que usaste la última vez con ${ENGINE_NAME[e]}.`,
      confirm: 'Continuar',
    });
    if (ok) cmd('setEngine', { agentId: agent.id, engine: e });
  };
  const busy = agent.running || agent.pending.length > 0;
  const moveItems: MenuItem[] = [
    { heading: busy ? 'Interrumpe al agente para cambiarlo' : 'Continuar esta conversación con' },
    { label: 'Claude Agent', hint: 'Usa la configuración de Anthropic', selected: own === 'claude', disabled: busy, onSelect: () => moveTo('claude') },
    {
      label: 'Codex',
      hint: !codexReady?.available ? 'No está instalado en esta máquina' : !codexReady.loggedIn ? 'Falta iniciar sesión. Abre Cuentas de agentes' : 'Usa la cuenta de Codex configurada',
      selected: own === 'codex',
      disabled: busy || !codexReady?.available,
      onSelect: () => moveTo('codex'),
    },
    {
      label: 'Antigravity',
      hint: !agyReady?.available ? 'No está instalado en esta máquina' : agyReady.loggedIn === false ? 'Falta iniciar sesión. Abre Cuentas de agentes' : 'Usa tu cuenta de Google',
      selected: own === 'antigravity',
      disabled: busy || !agyReady?.available,
      onSelect: () => moveTo('antigravity'),
    },
  ];
  const engineItems: MenuItem[] = [
    { heading: 'Uno o varios · cada uno en su propio agente' },
    { label: 'Claude Agent', hint: 'Usa la configuración de Anthropic', selected: chosen('claude'), keepOpen: true, onSelect: () => tick('claude') },
    {
      label: 'Codex',
      hint: !codexReady?.available ? 'No está instalado en esta máquina' : !codexReady.loggedIn ? 'Falta iniciar sesión. Abre Cuentas de agentes' : 'Usa la cuenta de Codex configurada',
      selected: chosen('codex'),
      disabled: !codexReady?.available,
      keepOpen: true,
      onSelect: () => tick('codex'),
    },
    {
      label: 'Antigravity',
      hint: !agyReady?.available ? 'No está instalado en esta máquina' : agyReady.loggedIn === false ? 'Falta iniciar sesión. Abre Cuentas de agentes' : 'Usa tu cuenta de Google',
      selected: chosen('antigravity'),
      disabled: !agyReady?.available,
      keepOpen: true,
      onSelect: () => tick('antigravity'),
    },
  ];
  const effortItems: MenuItem[] = [
    { label: 'Por defecto', hint: 'El nivel que el modelo trae configurado', selected: !agent.effort, onSelect: () => cmd('setEffort', { agentId: agent.id, effort: null }) },
    ...efforts.map((e) => ({ label: EFFORT_LABEL[e] ?? e, selected: agent.effort === e, onSelect: () => cmd('setEffort', { agentId: agent.id, effort: e }) })),
  ];
  const modeItems: MenuItem[] = modes.map((m) => ({
    label: m.label,
    hint: m.hint,
    danger: m.value === risky,
    selected: m.value === mode.value,
    onSelect: async () => {
      if (m.value === risky) {
        const ok = await askConfirm(
          isCodex
            ? { title: 'Dar acceso total a Codex', body: 'Codex va a trabajar sin aislamiento: puede tocar cualquier archivo de esta máquina y usar la red, sin preguntarte. Úsalo solo en tareas en las que confías.', confirm: 'Dar acceso total', danger: true }
            : { title: 'Trabajar sin permisos', body: isAgy ? 'Antigravity va a editar archivos y ejecutar comandos en esta máquina sin preguntarte: Puente le dice que sí a todo lo que pida. Úsalo solo en proyectos donde confías en la tarea.' : 'El agente va a editar archivos y ejecutar comandos en esta máquina sin preguntarte. Úsalo solo en proyectos donde confías en la tarea.', confirm: 'Activar', danger: true },
        );
        if (!ok) return;
      }
      cmd('setMode', { agentId: agent.id, mode: m.value });
    },
  }));

  return (
    <div className="composer-shell" ref={shell}>
      {offering && (
        <div className="slash" role="listbox" style={slashAt}>
          {matches.map((c, i) => (
            <button key={c.name} role="option" aria-selected={i === pick} className={`slash-item ${i === pick ? 'active' : ''}`} onMouseMove={() => setPick(i)} onClick={() => accept(c.name)}>
              <span className="mono slash-name">/{c.name}</span>
              <span className="slash-hint">{c.description}</span>
            </button>
          ))}
        </div>
      )}
      <WritingGlow agentId={agent.id} on={agent.running && !agent.pending.length} codex={isCodex}>
        <div
          className={`composer ${dragging ? 'dragging' : ''}`}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault();
              setDragging(true);
            }
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            attach([...e.dataTransfer.files]);
          }}
        >
          {(images.length > 0 || files.length > 0) && (
            <div className="attachments">
              {images.map((img, i) => (
                <div key={i} className="attachment">
                  <img src={img.url} alt="" />
                  <button aria-label="Quitar imagen" onClick={() => setImages((cur) => cur.filter((_, j) => j !== i))}>
                    <X size={12} strokeWidth={2} />
                  </button>
                </div>
              ))}
              {files.map((f, i) => (
                <div key={`f${i}`} className="attachment attachment-file" title={f.name}>
                  <FileText {...ICON} />
                  <span className="file-name">{f.name}</span>
                  <span className="file-size mono">{fmtBytes(f.size)}</span>
                  <button aria-label={`Quitar ${f.name}`} onClick={() => setFiles((cur) => cur.filter((_, j) => j !== i))}>
                    <X size={12} strokeWidth={2} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <textarea
            ref={area}
            value={text}
            rows={1}
            placeholder={agent.running ? 'Deja un mensaje en cola' : 'Instrucción para el agente'}
            onChange={(e) => update(e.target.value)}
            onPaste={(e) => {
              // Text pasted as text stays text; a copied file or a screenshot is attached.
              const pasted = [...e.clipboardData.files];
              if (pasted.length) {
                e.preventDefault();
                attach(pasted);
              }
            }}
            onKeyDown={(e) => {
              const menu = matches.length > 0 && !exact;
              if (menu && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                e.preventDefault();
                setPick((i) => (e.key === 'ArrowDown' ? Math.min(i + 1, matches.length - 1) : Math.max(i - 1, 0)));
              } else if (menu && (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey))) {
                e.preventDefault();
                accept(matches[pick].name);
              } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              } else if (e.key === 'Escape' && agent.running) {
                e.preventDefault();
                cmd('interrupt', { agentId: agent.id });
              }
            }}
          />
          <div className="composer-bar">
            <div className="pickers">
              <button className="icon-btn" onClick={() => picker.current?.click()} title="Adjuntar archivos o imágenes" aria-label="Adjuntar archivos o imágenes">
                <Paperclip {...ICON} />
              </button>
              <input
                ref={picker}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  if (e.target.files) attach([...e.target.files]);
                  e.target.value = '';
                }}
              />
              <Picker label="Con" value={extras.length ? `${engineName} +${extras.length}` : engineName} items={started ? moveItems : engineItems} width={300} />
              <Picker
                label="Modelo"
                value={isCodex ? (agent.model === 'default' ? 'Por defecto' : (codexModel?.name ?? agent.model)) : isAgy ? (agent.model === 'default' ? 'Por defecto' : (agyModel?.name ?? agent.model)) : (model?.name ?? agent.model)}
                items={modelItems}
                width={320}
              />
              {efforts.length > 0 && <Picker label="Effort" value={agent.effort ? EFFORT_LABEL[agent.effort] ?? agent.effort : 'Por defecto'} items={effortItems} width={260} />}
              <Picker label="Modo" value={mode.label} items={modeItems} width={300} tone={mode.value === risky ? 'danger' : undefined} />
            </div>
            <div className="composer-actions">
              {agent.running && (
                <button className="btn btn-stop" onClick={() => cmd('interrupt', { agentId: agent.id })} title="Interrumpir (Esc)">
                  <Square size={12} strokeWidth={0} fill="currentColor" />
                  <span>Interrumpir</span>
                </button>
              )}
              <Metal on={(!!text.trim() || images.length > 0 || files.length > 0) && !(agent.running && !agent.pending.length)}>
                <button className="btn btn-primary btn-send" disabled={!text.trim() && !images.length && !files.length} onClick={send} aria-label="Enviar" title="Enviar (Enter)">
                  <ArrowUp size={16} strokeWidth={2} />
                </button>
              </Metal>
            </div>
          </div>
        </div>
      </WritingGlow>
    </div>
  );
}
