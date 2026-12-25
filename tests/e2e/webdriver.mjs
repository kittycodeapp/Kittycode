/** A minimal W3C WebDriver client, enough to drive the app through tauri-driver. */
import { writeFile } from 'node:fs/promises';

const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';

export const Key = {
  Backspace: '\uE003',
  Tab: '\uE004',
  Enter: '\uE007',
  Shift: '\uE008',
  Control: '\uE009',
  Alt: '\uE00A',
  Escape: '\uE00C',
  End: '\uE010',
  Home: '\uE011',
  Left: '\uE012',
  Up: '\uE013',
  Right: '\uE014',
  Down: '\uE015',
  Delete: '\uE017',
  F2: '\uE032',
  F5: '\uE035',
  F9: '\uE039',
  F10: '\uE03A',
  F11: '\uE03B',
  F12: '\uE03C',
  Meta: '\uE03D',
};

export class Driver {
  constructor(base = 'http://127.0.0.1:4444') {
    this.base = base;
    this.session = null;
  }

  async request(method, path, body) {
    const response = await fetch(`${this.base}${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      // A web view that stops answering must fail the test, not stall the run. Starting a session
      // gets longer than the driver's own limit, so that its error message arrives.
      signal: AbortSignal.timeout(path === '/session' ? 150000 : 60000),
    });
    const { value } = await response.json();
    if (!response.ok)
      throw new Error(
        `${method} ${path}: ${value?.error ?? response.status} ${value?.message ?? ''}`,
      );
    return value;
  }

  async start(application, args = []) {
    const value = await this.request('POST', '/session', {
      capabilities: { alwaysMatch: { 'tauri:options': { application, args } } },
    });
    this.session = value.sessionId;
  }

  async stop() {
    if (this.session) await this.request('DELETE', `/session/${this.session}`);
    this.session = null;
  }

  call(method, path, body) {
    return this.request(method, `/session/${this.session}${path}`, body);
  }

  windows() {
    return this.call('GET', '/window/handles');
  }

  switchTo(handle) {
    return this.call('POST', '/window', { handle });
  }

  execute(script, ...args) {
    return this.call('POST', '/execute/sync', { script, args });
  }

  /** Polls until the script returns something truthy. */
  async waitFor(script, { args = [], timeout = 15000, what = script } = {}) {
    const end = Date.now() + timeout;
    for (;;) {
      const value = await this.execute(script, ...args);
      if (value) return value;
      if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  waitForSelector(selector, options) {
    return this.waitFor('return !!document.querySelector(arguments[0])', {
      args: [selector],
      what: selector,
      ...options,
    });
  }

  /** Clicks the first element matching `selector` whose text contains `text`. */
  async click(selector, text, { button = 0, pointer = false } = {}) {
    const find = `
      const [selector, text] = arguments;
      return [...document.querySelectorAll(selector)]
        .find((el) => !text || el.textContent.replaceAll('\\u00a0', ' ').includes(text)) ?? null;`;
    for (let attempt = 1; ; attempt++) {
      const element = await this.waitFor(find, {
        args: [selector, text ?? null],
        what: `${selector} "${text ?? ''}"`,
      });
      try {
        if (button === 0 && !pointer)
          await this.call('POST', `/element/${element[ELEMENT]}/click`, {});
        else
          await this.actions([
            {
              type: 'pointer',
              id: 'mouse',
              actions: [
                { type: 'pointerMove', origin: element, x: 0, y: 0 },
                { type: 'pointerDown', button },
                { type: 'pointerUp', button },
              ],
            },
          ]);
        return;
      } catch (error) {
        // The view can redraw or still be animating between finding and clicking an element.
        if (attempt === 4 || !/stale element|not interactable|intercepted/.test(error.message))
          throw error;
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }
  }

  /** Clicks a point of the window, in CSS pixels. */
  clickAt(x, y, button = 0) {
    return this.actions([
      {
        type: 'pointer',
        id: 'mouse',
        actions: [
          { type: 'pointerMove', x: Math.round(x), y: Math.round(y) },
          { type: 'pointerDown', button },
          { type: 'pointerUp', button },
        ],
      },
    ]);
  }

  /** Drags with the left button from one point to another. */
  drag([fromX, fromY], [toX, toY]) {
    const move = (x, y) => ({
      type: 'pointerMove',
      duration: 60,
      x: Math.round(x),
      y: Math.round(y),
    });
    return this.actions([
      {
        type: 'pointer',
        id: 'mouse',
        actions: [
          move(fromX, fromY),
          { type: 'pointerDown', button: 0 },
          // A few steps, as a hand would, so that the drag is recognised as one.
          move((fromX + toX) / 2, (fromY + toY) / 2),
          move(toX, toY),
          { type: 'pointerUp', button: 0 },
        ],
      },
    ]);
  }

  async actions(actions) {
    await this.call('POST', '/actions', { actions });
    await this.call('DELETE', '/actions');
  }

  /** Presses a chord such as `press(Key.Control, 's')`. */
  press(...keys) {
    return this.actions([
      {
        type: 'key',
        id: 'keyboard',
        actions: [
          ...keys.map((value) => ({ type: 'keyDown', value })),
          ...[...keys].reverse().map((value) => ({ type: 'keyUp', value })),
        ],
      },
    ]);
  }

  type(text) {
    return this.actions([
      {
        type: 'key',
        id: 'keyboard',
        actions: [...text].flatMap((value) => [
          { type: 'keyDown', value },
          { type: 'keyUp', value },
        ]),
      },
    ]);
  }

  async screenshot(file) {
    const data = await this.call('GET', '/screenshot');
    await writeFile(file, Buffer.from(data, 'base64'));
  }
}
