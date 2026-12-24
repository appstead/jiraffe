// Which board to show: a list to find one in, for the header's menu, its dialog, and the last step of the setup.
import { useEffect, useState } from 'preact/hooks';

import type { BoardRef } from '../shared/api';
import { call } from './api';
import { Icon, Menu, MenuItem } from './components';

export function BoardList({ current, onPick }: { current: number | null; onPick: (b: BoardRef) => void }) {
  const [query, setQuery] = useState('');
  const [boards, setBoards] = useState<BoardRef[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(
      () => {
        call('boards', { query }).then(
          (b) => (setBoards(b), setError(null)),
          (e: unknown) => setError(e instanceof Error ? e.message : String(e))
        );
      },
      query ? 250 : 0
    );
    return () => clearTimeout(t);
  }, [query]);
  return (
    <div class="board-list">
      <label class="search">
        <Icon name="search" size={15} />
        <input placeholder="Find a board" aria-label="Find a board" value={query} onInput={(e) => setQuery(e.currentTarget.value)} autoFocus />
      </label>
      {error && <p class="small bad-text menu-note">{error}</p>}
      {!boards && !error && <p class="small faint menu-note">Loading…</p>}
      {boards && !boards.length && <p class="small faint menu-note">No board found</p>}
      <div class="menu-scroll">
        {boards?.map((b) => (
          <MenuItem key={b.id} title={b.name} hint={`${b.type}${b.project ? ` · ${b.project.key} ${b.project.name}` : ''}`} on={b.id === current} onClick={() => onPick(b)} />
        ))}
      </div>
    </div>
  );
}

export function BoardMenu({ label, current, onPick }: { label: string; current: number | null; onPick: (b: BoardRef) => void }) {
  return (
    <Menu
      look="btn line"
      title="Another board"
      label={
        <>
          <Icon name="kanban" size={15} />
          <span class="ellipsis">{label}</span>
        </>
      }
    >
      {(close) => <BoardList current={current} onPick={(b) => (close(), onPick(b))} />}
    </Menu>
  );
}
