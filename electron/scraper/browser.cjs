/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Owns the single browser instance the collector drives.
 *
 * Product pages render prices and spec tables client-side and usually hide
 * both behind a cookie wall, so a plain HTTP fetch comes back with nothing
 * useful. This drives the user's own installed Edge or Chrome, with a
 * persistent profile so consent choices are remembered between runs.
 *
 * Chromium announces itself when a driver starts it — an automation infobar,
 * a `navigator.webdriver` flag, an `--enable-automation` switch — and those
 * signals get an otherwise ordinary browser blocked. Those tells are removed
 * here, and page interaction is paced irregularly rather than instantly, so a
 * real browser reading one page is treated as what it is.
 *
 * This remains a tool for pulling up the handful of items someone is
 * furnishing a room with, not a crawler: requests to a shop are queued one at a
 * time and spaced at least four seconds apart; different shops' pages may load
 * side by side, as the pot finder's searches across shops do.
 *
 * Where a shop puts a bot check before the page the user pasted, and the shop
 * is one whose check the user passes himself (shops.cjs, the XXXLutz group),
 * the parked window is brought on screen with the check in it, the user
 * passes it, and the window is parked again (letUserPass). Nothing here
 * touches the check, and no check-solving service is used.
 */

'use strict';

const path = require('node:path');

// Preference order: the user's everyday browser first. Playwright's own
// download is the last resort, since it usually is not installed at all.
const CHANNELS = ['msedge', 'chrome', 'chrome-beta', 'msedge-beta'];

const MIN_HOST_INTERVAL_MS = 4000;
const IDLE_SHUTDOWN_MS = 120_000;
const NAVIGATION_TIMEOUT_MS = 45_000;
/** How long a bot check put on screen waits for the user to pass it, and how often it looks. */
const PASS_TIMEOUT_MS = 180_000;
const PASS_POLL_MS = 1500;
/** Where a parked window sits: off every screen. */
const PARKED = {left: -32000, top: -32000};

const LAUNCH_ARGS = [
  // Chromium advertises that it is under automation control unless this is
  // set, which is the single most commonly checked signal.
  '--disable-blink-features=AutomationControlled',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-session-crashed-bubble',
  // The window is parked off-screen, and Chromium throttles timers in windows
  // it believes are hidden. Without these, lazy-loaded prices never render.
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
];

const state = {
  context: null,
  channel: null,
  /** How the running browser was started: headless (no window to show), or headed with its window parked off-screen. */
  headless: false,
  parked: false,
  launching: null,
  idleTimer: null,
  /** Each shop's requests, one after another: one page at a time per host, the hosts side by side. */
  queues: new Map(),
  /** Pages open now, so the browser is not shut down under one. */
  open: 0,
  lastFetchByHost: new Map(),
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Random wait, so repeat visits are not metronomically spaced. */
function jitter(min, max) {
  return sleep(min + Math.random() * (max - min));
}

function requirePlaywright() {
  // Resolved lazily: a missing dependency should surface as a clean message in
  // the UI rather than breaking app startup.
  try {
    return require('playwright-core');
  } catch {
    throw new Error(
      'playwright-core is not installed. Run `npm install` in the app directory to enable URL import.',
    );
  }
}

async function launch({userDataDir, headless, visible}) {
  const {chromium} = requirePlaywright();

  const args = [...LAUNCH_ARGS];
  if (!headless && !visible) {
    // Headed gives a genuine browser fingerprint; parking the window
    // off-screen keeps it from interrupting whatever the user is doing.
    args.push('--window-position=-32000,-32000');
  }

  const failures = [];
  for (const channel of CHANNELS) {
    try {
      const context = await chromium.launchPersistentContext(path.join(userDataDir, channel), {
        channel,
        headless,
        args,
        // Drops "--enable-automation", which otherwise shows the automation
        // infobar and is itself a detectable signal.
        ignoreDefaultArgs: ['--enable-automation'],
        viewport: {width: 1440, height: 900},
        locale: 'hu-HU',
        timezoneId: 'Europe/Budapest',
        colorScheme: 'light',
        serviceWorkers: 'block',
      });
      return {context, channel};
    } catch (error) {
      failures.push(`${channel}: ${String(error.message || error).split('\n')[0]}`);
    }
  }

  throw new Error(
    `Could not start a browser. Install Microsoft Edge or Google Chrome.\n${failures.join('\n')}`,
  );
}

async function getContext(options) {
  if (state.context) return state.context;
  if (state.launching) return state.launching;

  state.launching = (async () => {
    const {context, channel} = await launch(options);
    state.context = context;
    state.channel = channel;
    state.headless = options.headless === true;
    state.parked = !options.headless && !options.visible;

    context.on('close', () => {
      state.context = null;
      state.channel = null;
    });

    // Chromium leaves navigator.webdriver defined when started by a driver.
    // Cleared before any page script runs.
    await context.addInitScript(() => {
      try {
        Object.defineProperty(Navigator.prototype, 'webdriver', {
          get: () => undefined,
          configurable: true,
        });
      } catch {
        /* a page may already have locked the property down */
      }
    });

    state.launching = null;
    return context;
  })();

  try {
    return await state.launching;
  } catch (error) {
    state.launching = null;
    throw error;
  }
}

function scheduleIdleShutdown() {
  if (state.idleTimer) clearTimeout(state.idleTimer);
  if (state.open > 0) return;
  state.idleTimer = setTimeout(() => {
    close().catch(() => {});
  }, IDLE_SHUTDOWN_MS);
  state.idleTimer.unref?.();
}

async function throttleHost(host) {
  const last = state.lastFetchByHost.get(host);
  if (last !== undefined) {
    const elapsed = Date.now() - last;
    if (elapsed < MIN_HOST_INTERVAL_MS) {
      await sleep(MIN_HOST_INTERVAL_MS - elapsed);
    }
  }
  state.lastFetchByHost.set(host, Date.now());
}

/**
 * Lets the page finish rendering, scrolling far enough to trigger the
 * lazy-loaded spec tables most retailers use.
 */
async function settle(page) {
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  await jitter(400, 900);

  await page.mouse.move(300 + Math.random() * 400, 250 + Math.random() * 300).catch(() => {});

  for (const fraction of [0.35, 0.7, 1]) {
    await page
      .evaluate((f) => window.scrollTo({top: document.body.scrollHeight * f, behavior: 'smooth'}), fraction)
      .catch(() => {});
    await jitter(350, 700);
  }

  await page.evaluate(() => window.scrollTo({top: 0, behavior: 'smooth'})).catch(() => {});
  await page.waitForLoadState('networkidle', {timeout: 8000}).catch(() => {});
}

/** Best-effort dismissal of the consent wall that hides prices on first visit. */
async function dismissConsent(page) {
  const labels = [
    'Accept all', 'Accept All', 'Allow all', 'I agree', 'Got it', 'OK',
    'Elfogadom', 'Összes elfogadása', 'Mindet elfogadom', 'Rendben',
    'Alle akzeptieren', 'Tout accepter',
  ];

  for (const label of labels) {
    const button = page.getByRole('button', {name: label, exact: false}).first();
    try {
      if (await button.isVisible({timeout: 400})) {
        await button.click({timeout: 2000});
        await sleep(500);
        return true;
      }
    } catch {
      /* not this one */
    }
  }
  return false;
}

/**
 * Moves the window that holds `page` to `bounds`, through the page's own DevTools session over the pipe Playwright
 * started the browser with (no debugging port is opened).
 */
async function placeWindow(page, bounds) {
  const session = await page.context().newCDPSession(page);
  try {
    const {windowId} = await session.send('Browser.getWindowForTarget');
    await session.send('Browser.setWindowBounds', {windowId, bounds: {windowState: 'normal'}});
    await session.send('Browser.setWindowBounds', {windowId, bounds});
  } finally {
    await session.detach().catch(() => {});
  }
}

/** Brings the window that holds `page` onto the screen it would be nearest, in front, sized to show the page. */
async function showWindow(page) {
  const screen = await page
    .evaluate(() => ({left: window.screen.availLeft ?? 0, top: window.screen.availTop ?? 0, width: window.screen.availWidth, height: window.screen.availHeight}))
    .catch(() => null);
  const area = screen && screen.width > 0 && screen.height > 0 ? screen : {left: 0, top: 0, width: 1536, height: 864};
  await placeWindow(page, {
    left: Math.round(area.left + 40),
    top: Math.round(area.top + 20),
    width: Math.round(Math.min(1480, area.width - 80)),
    height: Math.round(Math.min(1000, area.height - 40)),
  });
  await page.bringToFront();
}

/** Puts the window that holds `page` back off-screen, where the browser was started parked. */
async function parkWindow(page) {
  if (!state.parked || page.isClosed()) return;
  await placeWindow(page, PARKED);
}

/**
 * Waits until `isBlocked` answers false twice running (the page past its check and drawn), looking every `pollMs`;
 * true then, false once `timeoutMs` has gone by or `gone` says the page was closed. A look that fails (the page
 * between two addresses) counts as still blocked.
 *
 * @param {{isBlocked: () => Promise<boolean>, gone?: () => boolean, sleep?: (ms: number) => Promise<void>, now?: () => number, timeoutMs?: number, pollMs?: number}} options
 */
async function waitForPass({isBlocked, gone = () => false, sleep: wait = sleep, now = Date.now, timeoutMs = PASS_TIMEOUT_MS, pollMs = PASS_POLL_MS}) {
  const until = now() + timeoutMs;
  let clear = 0;
  while (now() < until) {
    await wait(pollMs);
    if (gone()) return false;
    let blocked = true;
    try {
      blocked = await isBlocked();
    } catch {
      blocked = true;
    }
    clear = blocked ? 0 : clear + 1;
    if (clear >= 2) return true;
  }
  return false;
}

/**
 * Puts a page that shows a bot check on screen for the user to pass himself, waits until it is passed, lets the page
 * it leads to draw, and parks the window again. Nothing on the check is touched here. `shown` is false where the
 * browser runs headless, so there is no window to show.
 *
 * @param {import('playwright-core').Page} page
 * @param {(page: import('playwright-core').Page) => Promise<boolean>} isBlocked whether the page still shows the check
 * @returns {Promise<{shown: boolean, passed: boolean}>}
 */
async function letUserPass(page, isBlocked, {timeoutMs = PASS_TIMEOUT_MS} = {}) {
  if (state.headless) return {shown: false, passed: false};
  try {
    try {
      await showWindow(page);
    } catch {
      // No window could be put up (the page closed, or the browser would not move it): as with no window at all.
      return {shown: false, passed: false};
    }
    const passed = await waitForPass({isBlocked: () => isBlocked(page), gone: () => page.isClosed(), timeoutMs});
    if (passed) {
      await dismissConsent(page);
      await settle(page);
    }
    return {shown: true, passed};
  } finally {
    await parkWindow(page).catch(() => {});
  }
}

/**
 * Runs `work` against a loaded page, serialised behind every other request to
 * the same host: one page at a time per shop, spaced as throttleHost spaces
 * them, while pages of other shops load beside it.
 *
 * @param {string} url
 * @param {(page: import('playwright-core').Page) => Promise<T>} work
 * @returns {Promise<T>}
 * @template T
 */
function withPage(url, work, options = {}) {
  const run = async () => {
    const target = new URL(url);
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      throw new Error(`Unsupported URL scheme: ${target.protocol}`);
    }

    if (state.idleTimer) clearTimeout(state.idleTimer);
    await throttleHost(target.host);

    const context = await getContext({
      userDataDir: options.userDataDir,
      headless: options.headless === true,
      visible: options.visible === true,
    });

    state.open += 1;
    let page = null;
    try {
      page = await context.newPage();
      page.setDefaultTimeout(NAVIGATION_TIMEOUT_MS);
      await page.goto(url, {waitUntil: 'domcontentloaded', timeout: NAVIGATION_TIMEOUT_MS});
      await dismissConsent(page);
      // A product page is scrolled and waited on for its lazy spec tables; a search results page settles itself (related.cjs).
      if (options.settle !== false) await settle(page);
      return await work(page);
    } finally {
      await page?.close().catch(() => {});
      state.open -= 1;
      scheduleIdleShutdown();
    }
  };

  // Chain onto this host's queue, so a shop never has two pages open at once.
  let host = '';
  try {
    host = new URL(url).host;
  } catch {
    // run() reports the bad address.
  }
  const queue = state.queues.get(host) ?? Promise.resolve();
  const result = queue.then(run, run);
  state.queues.set(
    host,
    result.then(
      () => undefined,
      () => undefined,
    ),
  );
  return result;
}

async function close() {
  if (state.idleTimer) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
  }
  const context = state.context;
  state.context = null;
  state.channel = null;
  if (context) await context.close().catch(() => {});
}

module.exports = {withPage, close, letUserPass, waitForPass, PASS_TIMEOUT_MS, getChannel: () => state.channel};
