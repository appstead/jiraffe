// Inside Claudestrator the page is told the dashboard's theme: its kind and the values of its tokens (`bg-app`,
// `text-primary`…). jiraffe's own tokens are made from them here, so its look follows the editor's theme.

export interface Theme {
  scheme: 'dark' | 'light';
  vars: Record<string, string>;
}

/** jiraffe's token, by the dashboard's token it takes its value from. */
const SAME: Readonly<Record<string, string>> = {
  '--jf-bg': 'bg-app',
  '--jf-surface': 'bg-surface',
  '--jf-surface-2': 'bg-raised',
  '--jf-row-hover': 'bg-hover',
  '--jf-row-open': 'bg-selected',
  '--jf-border': 'border-default',
  '--jf-border-strong': 'border-strong',
  '--jf-text': 'text-primary',
  '--jf-text-2': 'text-secondary',
  '--jf-text-3': 'text-tertiary',
  '--jf-link': 'text-link',
  '--jf-btn': 'button-secondary-bg',
  '--jf-btn-text': 'button-secondary-fg',
  '--jf-btn-hover': 'button-secondary-hover',
  '--jf-menu': 'menu-bg',
  '--jf-you': 'you',
  '--jf-on-you': 'you-on',
  '--jf-run': 'hue-run',
  '--jf-accent': 'accent-default',
  '--jf-focus': 'border-focus',
  '--jf-on-accent': 'text-on-accent',
  '--jf-ok': 'hue-ok',
  '--jf-warn': 'hue-warn',
  '--jf-danger': 'hue-err',
};

/** A tint of a colour over the background: the -bg of a status. */
const TINTS: Readonly<Record<string, string>> = {
  '--jf-you-bg': 'you',
  '--jf-run-bg': 'hue-run',
  '--jf-ok-bg': 'hue-ok',
  '--jf-warn-bg': 'hue-warn',
  '--jf-danger-bg': 'hue-err',
};

/** A colour as CSS may take it from another page: a hex, rgb(a)/hsl(a), or a colour name; nothing that loads or runs. */
const COLOUR = /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla)\([\d\s.,%/+-]+\)|[a-z]{3,30})$/i;

/** The theme a `claudestrator:theme` message gives, or null for any other message. */
export function themeOf(data: unknown): Theme | null {
  if (data === null || typeof data !== 'object') return null;
  const { type, kind, tokens } = data as { type?: unknown; kind?: unknown; tokens?: unknown };
  if (type !== 'claudestrator:theme' || tokens === null || typeof tokens !== 'object') return null;
  const t = tokens as Record<string, unknown>;
  const colour = (name: string): string | null => {
    const v = t[name];
    return typeof v === 'string' && COLOUR.test(v.trim()) ? v.trim() : null;
  };
  const vars: Record<string, string> = {};
  for (const [gh, cs] of Object.entries(SAME)) {
    const v = colour(cs);
    if (v) vars[gh] = v;
  }
  const bg = colour('bg-app');
  for (const [gh, cs] of Object.entries(TINTS)) {
    const v = colour(cs);
    if (v && bg) vars[gh] = `color-mix(in srgb, ${v} 13%, ${bg})`;
  }
  // A Claudestrator from before these tokens: made of the ones it has.
  const secondary = colour('text-secondary');
  if (secondary && bg) vars['--jf-text-3'] ??= `color-mix(in srgb, ${secondary} 80%, ${bg})`;
  if (vars['--jf-warn']) vars['--jf-you'] ??= vars['--jf-warn'];
  if (bg) vars['--jf-on-you'] ??= bg;
  if (vars['--jf-you'] && bg) vars['--jf-you-bg'] ??= `color-mix(in srgb, ${vars['--jf-you']} 13%, ${bg})`;
  // High contrast tells a card by its edge, not by its ground.
  const edge = colour('border-strong');
  if (kind === 'high-contrast' && edge) vars['--jf-card-edge'] = edge;
  if (kind === 'light') vars['--jf-shadow'] = '0 12px 40px rgb(50 40 70 / 18%)';
  return { scheme: kind === 'light' ? 'light' : 'dark', vars };
}
