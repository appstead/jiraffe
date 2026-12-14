import './dom';

import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { fireEvent, render, screen, waitFor } from '@testing-library/preact';

import { Menu, MenuItem } from '../../src/ui/components';
import { absent, unmountAll } from './view';

// Where things are drawn: happy-dom lays nothing out, so each test says where the button is and how big the panel is.
const realRect = HTMLElement.prototype.getBoundingClientRect;
function layout({ button, panel }: { button: { top: number; left: number; width: number; height: number }; panel: { width: number; height: number } }): void {
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const box = this.classList.contains('menu') ? { top: 0, left: 0, ...panel } : this.classList.contains('menu-wrap') ? button : { top: 0, left: 0, width: 0, height: 0 };
    return { ...box, x: box.left, y: box.top, right: box.left + box.width, bottom: box.top + box.height, toJSON: () => box } as DOMRect;
  };
}
afterEach(async () => {
  HTMLElement.prototype.getBoundingClientRect = realRect;
  await unmountAll();
});
Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 });
Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });

const picked: string[] = [];
function card(compact: boolean): void {
  render(
    <div class="scroller">
      <Menu compact={compact} title="ACME-1: Claudestrator" label={<span>⋯</span>}>
        {(close) => <MenuItem title="Start deliver" onClick={() => (close(), void picked.push('deliver'))} />}
      </Menu>
    </div>
  );
}
const open = async (): Promise<HTMLElement> => (fireEvent.click(screen.getByRole('button', { name: 'ACME-1: Claudestrator' })), screen.findByRole('menu'));

test('menu: a compact one is an icon button named by its title, its panel over the page under it, its right edge at the button\'s', async () => {
  layout({ button: { top: 100, left: 500, width: 24, height: 24 }, panel: { width: 280, height: 120 } });
  card(true);
  const button = screen.getByRole('button', { name: 'ACME-1: Claudestrator' });
  assert.equal(button.className, 'btn sm ghost icon');
  absent(button.querySelector('svg'), 'the chevron of a menu with words');
  const menu = await open();
  assert.match(menu.className, /\bfloat\b/);
  await waitFor(() => assert.deepEqual([menu.style.top, menu.style.left, menu.style.visibility], ['128px', '244px', '']));
  assert.equal(button.getAttribute('aria-expanded'), 'true');
});

test('menu: a compact one with no room under it opens above; near the left edge it stays inside the window', async () => {
  layout({ button: { top: 740, left: 10, width: 24, height: 24 }, panel: { width: 280, height: 120 } });
  card(true);
  const menu = await open();
  await waitFor(() => assert.deepEqual([menu.style.top, menu.style.left], ['616px', '8px']));
});

test('menu: a compact one near the right edge stays inside the window too', async () => {
  layout({ button: { top: 100, left: 1100, width: 24, height: 24 }, panel: { width: 280, height: 120 } });
  card(true);
  const menu = await open();
  await waitFor(() => assert.equal(menu.style.left, '712px'));
});

test('menu: a compact one closes when what is under it scrolls, or the window changes size, but not when its own list scrolls', async () => {
  layout({ button: { top: 100, left: 500, width: 24, height: 24 }, panel: { width: 280, height: 120 } });
  card(true);
  let menu = await open();
  fireEvent.scroll(menu);
  assert.ok(screen.getByRole('menu'), 'its own list scrolled: still open');
  fireEvent.scroll(document.querySelector('.scroller')!);
  await waitFor(() => absent(screen.queryByRole('menu'), 'the menu, after a scroll under it'));

  menu = await open();
  window.dispatchEvent(new Event('resize'));
  await waitFor(() => absent(screen.queryByRole('menu'), 'the menu, after a resize'));
  assert.ok(menu);
});

test('menu: Escape, a click outside, or a pick closes it; the pick is made', async () => {
  layout({ button: { top: 100, left: 500, width: 24, height: 24 }, panel: { width: 280, height: 120 } });
  card(true);
  await open();
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => absent(screen.queryByRole('menu'), 'the menu, after Escape'));
  await open();
  fireEvent.mouseDown(document.body);
  await waitFor(() => absent(screen.queryByRole('menu'), 'the menu, after a click outside'));
  fireEvent.click((await open()).querySelector('.menu-item')!);
  await waitFor(() => absent(screen.queryByRole('menu'), 'the menu, after a pick'));
  assert.deepEqual(picked, ['deliver']);
});

test('menu: one with words keeps its chevron and opens under its button, not over the page', async () => {
  layout({ button: { top: 100, left: 500, width: 80, height: 28 }, panel: { width: 280, height: 120 } });
  card(false);
  const button = screen.getByRole('button', { name: /⋯/ });
  assert.equal(button.className, 'btn sm');
  assert.ok(button.querySelector('svg'), 'its chevron');
  fireEvent.click(button);
  const menu = await screen.findByRole('menu');
  assert.doesNotMatch(menu.className, /\bfloat\b/);
  assert.deepEqual([menu.style.top, menu.style.left], ['', '']);
  fireEvent.scroll(document.querySelector('.scroller')!);
  assert.ok(screen.getByRole('menu'), 'a scroll does not close it');
});
