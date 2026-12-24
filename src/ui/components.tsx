// Pieces every part of the page uses: icons, a menu, a dialog, toasts, avatars, relative time.
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

const PATHS: Record<string, string> = {
  chevron: 'M9 6l6 6-6 6',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  external: 'M7 17L17 7M9 7h8v8',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  terminal: 'M4 17l6-5-6-5M12 19h8',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  branch: 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9',
  x: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12l5 5 9-10',
  stop: 'M7 7h10v10H7z',
  spark: 'M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594zM20 2v4M22 4h-4M4 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
  down: 'M6 9l6 6 6-6',
  up: 'M6 15l6-6 6 6',
  code: 'M8 8l-4 4 4 4M16 8l4 4-4 4',
  jira: 'M11.5 2 4 9.5l3.5 3.5L15 5.5zM12.5 22l7.5-7.5-3.5-3.5L9 18.5z',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16M21 21l-4.35-4.35',
  filter: 'M3 6h18M7 12h10M10 18h4',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  comment: 'M4 5h16v11H9l-5 4z',
  clip: 'M16 7l-7.5 7.5a2.1 2.1 0 0 0 3 3L19 10a4.2 4.2 0 0 0-6-6l-7.5 7.5a6.4 6.4 0 0 0 9 9L20 15',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  plus: 'M12 5v14M5 12h14',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  history: 'M3 12a9 9 0 1 0 3-6.7M3 4v5h5M12 7v5l3 2',
  more: 'M12 12h.01M19 12h.01M5 12h.01',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M16 3.128a4 4 0 0 1 0 7.744M22 21v-2a4 4 0 0 0-3-3.87M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8',
  shapes: 'M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1ZM4 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1M17.5 14a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7',
  kanban: 'M5 3v14M12 3v8M19 3v18',
  hand: 'M18 11V6a2 2 0 0 0-4 0M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15',
  ready: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M16 9l-5.5 5.5L8 12',
  failed: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M15 9l-6 6M9 9l6 6',
  todo: 'M10.1 2.18a10 10 0 0 1 3.8 0M13.9 21.82a10 10 0 0 1-3.8 0M17.61 3.72a10 10 0 0 1 2.69 2.7M2.18 13.9a10 10 0 0 1 0-3.8M20.28 17.61a10 10 0 0 1-2.7 2.69M21.82 10.1a10 10 0 0 1 0 3.8M3.72 6.39a10 10 0 0 1 2.7-2.69M6.39 20.28a10 10 0 0 1-2.69-2.7',
  working: 'M12 2v4M16.2 7.8l2.9-2.9M18 12h4M16.2 16.2l2.9 2.9M12 18v4M4.9 19.1l2.9-2.9M2 12h4M4.9 4.9l2.9 2.9',
  paused: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M10 15V9M14 15V9',
  pull: 'M18 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6M6 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6M13 6h3a2 2 0 0 1 2 2v7M6 9v12',
  proposal: 'M9 2h6a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 14l2 2 4-4',
  bug: 'M12 20v-9M14 7a4 4 0 0 1 4 4v3a6 6 0 0 1-12 0v-3a4 4 0 0 1 4-4zM14.12 3.88 16 2M21 21a4 4 0 0 0-3.81-4M21 5a4 4 0 0 1-3.55 3.97M22 13h-4M3 21a4 4 0 0 1 3.81-4M3 5a4 4 0 0 0 3.55 3.97M6 13H2M8 2l1.88 1.88M9 7.13V6a3 3 0 1 1 6 0v1.13',
  story: 'M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z',
  task: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M16 9l-5.5 5.5L8 12',
  epic: 'M15.914 4a1.5 1.5 0 0 0-2.474-1.561l-9 9A1.5 1.5 0 0 0 5.5 14h4.002a.5.5 0 0 1 .471.666L8.086 20a1.5 1.5 0 0 0 2.475 1.56l9-9A1.5 1.5 0 0 0 18.5 10h-3.997a.5.5 0 0 1-.472-.667z',
  subtask: 'M8 5h13M13 12h8M13 19h8M3 10a2 2 0 0 0 2 2h3M3 5v12a2 2 0 0 0 2 2h3',
  key: 'M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4zM16.5 7.5h.01',
};

export function Icon({ name, size = 16 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={PATHS[name] ?? ''} />
    </svg>
  );
}

/**
 * A button that opens a panel under it; a click outside or Escape closes it. `compact`: an icon button whose panel
 * floats over the page, for a menu inside a list that scrolls (a card in its column), which would cut it off.
 */
export function Menu({ label, children, title, look = 'btn', compact = false }: { label: ComponentChildren; children: (close: () => void) => ComponentChildren; title?: string; look?: 'btn' | 'btn line' | 'btn ghost' | 'dots'; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [left, setLeft] = useState(false);
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // Measured once it is drawn: it opens upwards when the window has no room under it and more above, and from its
  // button's left edge when it would run out on the left.
  useLayoutEffect(() => {
    if (!open || !panel.current || !wrap.current) return;
    const at = wrap.current.getBoundingClientRect();
    const box = panel.current.getBoundingClientRect();
    const below = window.innerHeight - at.bottom;
    const goUp = box.height + 12 > below && at.top > below;
    if (compact) {
      setAt({ top: goUp ? at.top - box.height - 4 : at.bottom + 4, left: Math.max(8, Math.min(at.right - box.width, window.innerWidth - box.width - 8)) });
      return;
    }
    setUp(goUp);
    setLeft(at.right - box.width < 8);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent): void => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    // A floating panel stays where it was drawn: what scrolls under it, or a new size of the window, closes it.
    const moved = (e: Event): void => {
      if (!panel.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    if (compact) {
      document.addEventListener('scroll', moved, true);
      window.addEventListener('resize', moved);
    }
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
      document.removeEventListener('scroll', moved, true);
      window.removeEventListener('resize', moved);
    };
  }, [open]);
  const bare = compact || look === 'dots';
  const toggle = (): void => {
    if (!open) {
      setUp(false);
      setLeft(false);
      setAt(null);
    }
    setOpen(!open);
  };
  return (
    <div class="menu-wrap" ref={wrap}>
      <button class={bare ? 'btn sm ghost icon' : `${look} sm`} onClick={toggle} aria-expanded={open} aria-haspopup="menu" title={title} aria-label={bare ? title : undefined}>
        {label}
        {!bare && <Icon name="down" size={14} />}
      </button>
      {open && (
        <div class={`menu ${compact ? 'float' : ''} ${up ? 'up' : ''} ${left ? 'left' : ''}`} role="menu" ref={panel} style={compact ? (at ? { top: `${at.top}px`, left: `${at.left}px` } : { visibility: 'hidden' }) : undefined}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/** `on`: one of several to pick from, and whether it is the one picked. */
export function MenuItem({ title, hint, disabled = false, on, onClick }: { title: string; hint?: string; disabled?: boolean; on?: boolean; onClick: () => void }) {
  return (
    <button class={`menu-item ${on === undefined ? '' : 'pick'}`} role={on === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={on} disabled={disabled} onClick={onClick}>
      {on && <Icon name="check" size={14} />}
      <b>{title}</b>
      {hint && <span>{hint}</span>}
    </button>
  );
}

export function Dialog({ title, children, actions, onClose, wide = false }: { title: string; children: ComponentChildren; actions: ComponentChildren; onClose: () => void; wide?: boolean }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div class="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div class={`dialog ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <header>{title}</header>
        <div class="body">{children}</div>
        <footer>{actions}</footer>
      </div>
    </div>
  );
}

/** What a confirmation asks: shown by the App, answered by `confirm`'s promise. */
export interface Ask {
  title: string;
  body: ComponentChildren;
  ok: string;
  danger?: boolean;
  resolve: (yes: boolean) => void;
}

type Listener<T> = (v: T) => void;
export function channel<T>() {
  const listeners = new Set<Listener<T>>();
  return { emit: (v: T) => listeners.forEach((l) => l(v)), on: (l: Listener<T>) => (listeners.add(l), () => void listeners.delete(l)) };
}

export const asks = channel<Ask>();
export function confirm(a: Omit<Ask, 'resolve'>): Promise<boolean> {
  return new Promise((resolve) => asks.emit({ ...a, resolve }));
}

export interface Toast {
  id: number;
  kind: 'ok' | 'bad' | 'info';
  text: string;
  details?: string[];
}
export const toasts = channel<Toast>();
let toastId = 0;
export function toast(kind: Toast['kind'], text: string, details?: string[]): void {
  toasts.emit({ id: ++toastId, kind, text, ...(details && details.length && { details }) });
}

/** The page on screen is to be read again: the header's button, or the r key. */
export const reload = channel<void>();

/** An agent, or a task of Claudestrator, started: the page looks at once how it is. */
export const runStarted = channel<string>();
/** An issue to open in the detail, by its key. */
export const openIssue = channel<string>();
/** An issue changed in Jira by this page: the board and an open detail read it again. */
export const issueChanged = channel<string>();

/** A person as their initials: nothing is loaded from Atlassian. */
export function Avatar({ name, size = 22 }: { name: string | null; size?: number }) {
  const initials = (name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
  return (
    <span class="avatar" style={{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.45)}px` }} title={name ?? 'Unassigned'}>
      {initials}
    </span>
  );
}

export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 2) return 'yesterday';
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} days ago`;
  return new Date(iso).toLocaleDateString();
}

export const clock = (iso: string): string => new Date(iso).toLocaleTimeString();

export function copy(text: string): void {
  void navigator.clipboard.writeText(text).then(
    () => toast('ok', `Copied ${text}`),
    () => toast('bad', 'The clipboard is not available here')
  );
}

/** Runs an action, its failure a toast: what every button does with the server's answer. */
export async function attempt<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    toast('bad', e instanceof Error ? e.message : String(e));
    return undefined;
  }
}
