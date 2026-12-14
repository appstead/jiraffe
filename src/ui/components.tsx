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
  pull: 'M6 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM6 9v12M18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 15V8a2 2 0 0 0-2-2h-5M13 3l-3 3 3 3',
  x: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12l5 5 9-10',
  stop: 'M7 7h10v10H7z',
  spark: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6',
  down: 'M6 9l6 6 6-6',
  code: 'M8 8l-4 4 4 4M16 8l4 4-4 4',
  jira: 'M11.5 2 4 9.5l3.5 3.5L15 5.5zM12.5 22l7.5-7.5-3.5-3.5L9 18.5z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  filter: 'M4 5h16l-6 8v5l-4 2v-7z',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  comment: 'M4 5h16v11H9l-5 4z',
  clip: 'M16 7l-7.5 7.5a2.1 2.1 0 0 0 3 3L19 10a4.2 4.2 0 0 0-6-6l-7.5 7.5a6.4 6.4 0 0 0 9 9L20 15',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  plus: 'M12 5v14M5 12h14',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  history: 'M3 12a9 9 0 1 0 3-6.7M3 4v5h5M12 7v5l3 2',
  more: 'M5 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2zM12 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2zM19 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2z',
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
export function Menu({ label, children, title, compact = false }: { label: ComponentChildren; children: (close: () => void) => ComponentChildren; title?: string; compact?: boolean }) {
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
      <button class={compact ? 'btn sm ghost icon' : 'btn sm'} onClick={toggle} aria-expanded={open} aria-haspopup="menu" title={title} aria-label={compact ? title : undefined}>
        {label}
        {!compact && <Icon name="down" size={13} />}
      </button>
      {open && (
        <div class={`menu ${compact ? 'float' : ''} ${up ? 'up' : ''} ${left ? 'left' : ''}`} role="menu" ref={panel} style={compact ? (at ? { top: `${at.top}px`, left: `${at.left}px` } : { visibility: 'hidden' }) : undefined}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function MenuItem({ title, hint, disabled = false, onClick }: { title: string; hint?: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button class="menu-item" role="menuitem" disabled={disabled} onClick={onClick}>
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

/** A run of an agent started: the runs panel opens and follows it. */
export const runStarted = channel<string>();
/** An issue to open in the detail, by its key. */
export const openIssue = channel<string>();
/** An issue changed in Jira by this page: the board and an open detail read it again. */
export const issueChanged = channel<string>();

const HUES = [210, 160, 28, 280, 340, 120, 190, 45];

/** A person as their initials on a colour of their own: nothing is loaded from Atlassian. */
export function Avatar({ name, size = 22, title }: { name: string | null; size?: number; title?: string }) {
  if (!name) {
    return (
      <span class="avatar none" style={{ width: `${size}px`, height: `${size}px` }} title={title ?? 'Unassigned'}>
        <Icon name="user" size={Math.round(size * 0.6)} />
      </span>
    );
  }
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <span class="avatar" style={{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.42)}px`, background: `hsl(${HUES[h % HUES.length]} 45% 42%)` }} title={title ?? name}>
      {initials}
    </span>
  );
}

export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`;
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
