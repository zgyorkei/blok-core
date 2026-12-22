/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The desktop shell an app starts on: its data folder, the app:// scheme its
 * page and media are served on, the menu, the window, one copy running at a
 * time, the assistant's MCP server (`--mcp`), and every IPC channel its page
 * reaches the main process through. The app's main.cjs is a few lines:
 *
 *   const {registerAppIdentity} = require('blok-core/electron/identity.cjs');
 *   registerAppIdentity(require('./identity.json'));
 *   const shell = require('blok-core/electron/shell.cjs');
 *   shell.registerModule(require('./sites/module.cjs'));   // the app's own channels
 *   shell.start({appDir: path.join(__dirname, '..')});
 *
 * A module is what an app (or the library) adds to the shell:
 *
 *   id            its name, once
 *   bridge        what the page gets of it, under window.desktop: a tree of
 *                 invoke('channel'), send, sendSync, listen, url(prefix) and
 *                 plain values (see bridge below); merged with the others'
 *   setup(ctx)    registers its channels (ctx.handle, ctx.on) and its hooks
 *   protocol      [{prefix: 'plan-jobs/', serve(rest) => a file or null}], served on app://local/
 *   reports       {kind: (request) => {subject, body, jobs, local}}, for diagnostics:report
 *   toolSets      the assistant's tool sets it adds (mcp/tools.cjs registerToolSet)
 *   beforeWindow  run once the app is ready, before the window opens
 *   ready         run once the window is open
 *   quit          run as the app quits
 *
 * The library's own modules (electron/modules/) are always registered first,
 * in that order, so an app's module can add to a library module's bridge (a
 * method under desktop.blender, say) but never take its channel.
 */

'use strict';

const path = require('node:path');
const {appIdentity, env, hasAppIdentity} = require('./identity.cjs');
const {setAppPaths, distDir} = require('./paths.cjs');

const APP_SCHEME = 'app';
const APP_ORIGIN = `${APP_SCHEME}://local`;
/** The channel the preload asks for the page's bridge on. */
const BRIDGE_CHANNEL = 'blok-core:bridge';

/* ---------- the bridge (bridgeSpec.cjs) ---------- */

const {invoke, send, sendSync, listen, url, mergeBridge, bridgeChannels} = require('./bridgeSpec.cjs');

/* ---------- modules ---------- */

const registered = [];
let started = false;

/** Adds an app's module to the shell; before start. */
function registerModule(module) {
  if (started) throw new Error('Modules are registered before the shell starts.');
  if (!module || typeof module.id !== 'string' || !module.id) throw new TypeError('A module needs its id.');
  if (registered.some((other) => other.id === module.id)) throw new Error(`A module ${module.id} is registered already.`);
  registered.push(module);
  return module;
}

/** The library's own modules, in the order they are set up. */
function libraryModules() {
  return ['app', 'items', 'ai', 'blender', 'models', 'projects', 'vendors', 'mcp', 'planDocuments', 'streetview', 'diagnostics'].map((name) =>
    require(`./modules/${name}.cjs`),
  );
}

/** Every module, the library's first, then the app's in the order registered. */
function allModules() {
  return [...libraryModules(), ...registered];
}

/** The page's bridge: every module's merged. */
function bridgeOf(modules) {
  const tree = {};
  for (const module of modules) mergeBridge(tree, module.bridge);
  return tree;
}

/* ---------- hooks ---------- */

/** What one module tells the others: hooks.on(name, fn); await hooks.emit(name, ...args). */
function createHooks() {
  const listeners = new Map();
  return {
    on(name, fn) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(fn);
      return () => listeners.set(name, listeners.get(name).filter((other) => other !== fn));
    },
    async emit(name, ...args) {
      return Promise.all((listeners.get(name) ?? []).map((fn) => fn(...args)));
    },
    /** For a hook nothing waits on: its failures go to the log, not the caller. */
    fire(name, ...args) {
      for (const fn of listeners.get(name) ?? []) {
        try {
          Promise.resolve(fn(...args)).catch((error) => console.error(`${name}: ${error.message}`));
        } catch (error) {
          console.error(`${name}: ${error.message}`);
        }
      }
    },
  };
}

/* ---------- the page's files ---------- */

const MIME_TYPES = {
  '.css': 'text/css',
  '.gif': 'image/gif',
  '.glb': 'model/gltf-binary',
  '.html': 'text/html',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.map': 'application/json',
  '.mjs': 'text/javascript',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

// Everything the renderer needs ships inside the bundle, so the document is
// locked to its own origin. 'unsafe-inline' is only granted to styles, which
// React needs for the style={{...}} attributes throughout the CAD views.
// blob: may be fetched as well as shown: three.js reads the textures packed
// inside a 3D model through blob URLs the page makes of them itself.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

/**
 * The app:// scheme's privileges. corsEnabled: while developed, the page is on
 * the dev server (http://localhost:3000) and its media are on app://local, so
 * three.js's loaders (a piece's 3D model, a photo as a texture) read them
 * across origins, which Chromium refuses for a scheme that is not CORS-enabled,
 * and the views quietly drew the shapes instead (BLOK.AXO.3D-MODELS). The
 * packaged page is on app://local itself, a read of its own origin.
 */
const APP_SCHEME_PRIVILEGES = Object.freeze({standard: true, secure: true, supportFetchAPI: true, corsEnabled: true});

/** A file's headers; `allowOrigin`, the dev page's origin, may read it across origins. */
function headersFor(contentType, allowOrigin = null) {
  const headers = {'content-type': contentType};
  if (contentType === 'text/html') headers['content-security-policy'] = CONTENT_SECURITY_POLICY;
  if (allowOrigin) headers['access-control-allow-origin'] = allowOrigin;
  return headers;
}

const typeOf = (file) => MIME_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';

// Product images collected by the item collector. Kept outside the bundle
// because they are user data, and served back over app:// so the renderer can
// show them without loosening its content security policy.
const MEDIA_PREFIX = 'media/';

/** The dev page's origin (http://localhost:3000), the one the app:// files are read from while developed; null if it is no URL. */
function originOf(address) {
  try {
    const {origin} = new URL(address);
    return origin && origin !== 'null' ? origin : null;
  } catch {
    return null;
  }
}

/**
 * What answers app://local/: a module's route (routes, [{prefix, serve(rest)}]),
 * a media file (media/ in mediaDir()), else the built page's file (distDir),
 * an app route falling through to its index.html. `allowOrigin` is the dev
 * page's origin, given every answer as access-control-allow-origin, a 404 and
 * a 403 too, so the page sees the status rather than a CORS error; null in the
 * packaged app. `readFile` reads a file to a buffer (fs/promises' by default).
 */
function appProtocolHandler({routes = [], mediaDir, distDir: root, allowOrigin = null, readFile = require('node:fs/promises').readFile}) {
  const answer = (body, contentType, status = 200) => new Response(body, {status, headers: headersFor(contentType, allowOrigin)});
  return async (request) => {
    const {pathname} = new URL(request.url);
    const relative = path.normalize(decodeURIComponent(pathname)).replace(/^[\\/]+/, '');
    const forward = relative.replace(/\\/g, '/');

    for (const route of routes) {
      if (!forward.startsWith(route.prefix)) continue;
      try {
        const file = await route.serve(forward.slice(route.prefix.length));
        if (!file) throw new Error('none');
        return answer(await readFile(file), typeOf(file));
      } catch {
        return answer('Not found', 'text/plain', 404);
      }
    }

    // Cached product images live outside the bundle.
    const isMedia = forward.startsWith(MEDIA_PREFIX);
    const base = isMedia ? mediaDir() : root;
    const rest = isMedia ? relative.slice(MEDIA_PREFIX.length) : relative;
    const target = rest ? path.join(base, rest) : path.join(root, 'index.html');

    if (target !== base && !target.startsWith(base + path.sep)) return answer('Forbidden', 'text/plain', 403);

    // readFile (unlike net.fetch on a file:// URL) reads transparently out of
    // the packaged app.asar archive.
    try {
      return answer(await readFile(target), typeOf(target));
    } catch {
      // A missing image is a missing image; only app routes fall through to
      // the single-page shell.
      if (isMedia) return answer('Not found', 'text/plain', 404);
      return answer(await readFile(path.join(root, 'index.html')), 'text/html');
    }
  };
}

/* ---------- start ---------- */

// The CAD views want room, but never more than the display actually has:
// a window taller than the work area pushes the drawing off-screen.
const PREFERRED_SIZE = {width: 1440, height: 900};
const MINIMUM_SIZE = {width: 1024, height: 700};

/**
 * Starts the app: call once, at the end of main.cjs, after its identity and
 * its modules are registered.
 *
 *   appDir          the app's folder, the one with its package.json (required)
 *   distDir         its built page (<appDir>/dist)
 *   devServerUrl    its page while developed (VITE_DEV_SERVER_URL, else localhost on its identity's port)
 *   mcpLauncher     its MCP launcher, relative to appDir (electron/mcp/stdio.cjs)
 *   backgroundColor the window's colour before the page paints ('#020617', slate-950)
 */
function start(options = {}) {
  if (started) throw new Error('The shell is started once.');
  if (!hasAppIdentity()) appIdentity();
  started = true;
  const {app, BrowserWindow, ipcMain, Menu, protocol, screen, session, shell} = require('electron');
  const {readFile} = require('node:fs/promises');
  const identity = appIdentity();
  const {appDir} = setAppPaths({appDir: options.appDir, distDir: options.distDir});
  const DIST_DIR = distDir();

  // Started by an assistant as its MCP server (mcp/server.cjs): stdout is the
  // protocol's from the first line, so whatever is said goes to stderr.
  const asMcpServer = process.argv.includes('--mcp');
  if (asMcpServer) {
    const toStderr = (...args) => process.stderr.write(`${require('node:util').format(...args)}\n`);
    Object.assign(console, {log: toStderr, info: toStderr, warn: toStderr, debug: toStderr});
  }

  // Pinned rather than left to Electron's default, which follows the package
  // name: the projects live here, and a rename must not quietly hide them. It
  // is %APPDATA%\<its dataFolder>, moved into from a folder it had under an
  // earlier name on the first start (see dataFolder.cjs). The installed app
  // and the dev build share it. Set before the single-instance lock, which is
  // tied to this folder. Tests point it somewhere disposable: <PREFIX>_USER_DATA.
  const userDataOverride = env('USER_DATA');
  const dataFolder = (() => {
    if (userDataOverride) return userDataOverride;
    const {resolveDataFolder, legacyFolder} = require('./dataFolder.cjs');
    try {
      const {dir, moved} = resolveDataFolder(app.getPath('appData'));
      if (moved) console.log(`Data moved in from ${moved.from}: ${moved.copied.join(', ')}${moved.skipped.length ? `; not ${moved.skipped.join(', ')}` : ''}`);
      return dir;
    } catch (error) {
      // Better the old folder than an empty one: the projects are where they were.
      console.error(`The data folder could not be moved in, so the old one is used: ${error.message}`);
      return path.join(app.getPath('appData'), legacyFolder() ?? identity.dataFolder);
    }
  })();
  app.setPath('userData', dataFolder);

  const mediaDir = () => path.join(app.getPath('userData'), 'media');
  const scraperProfileDir = () => path.join(app.getPath('userData'), 'scraper-profile');
  /** The Gemini key a shop's size recipe is taught with: the image key, when it is for Google's own endpoint. */
  const sizeTeachingKey = () => {
    const settings = require('./settings.cjs');
    return settings.getConfig().baseUrl ? null : settings.getApiKey();
  };
  /** The AI routes: Claude Code's own sign-in, the setting that allows it, and the AI log (ai/appAi.cjs). */
  const appAi = () => require('./ai/appAi.cjs');

  const isDev = process.argv.includes('--dev');
  const devServerUrl = process.env.VITE_DEV_SERVER_URL || options.devServerUrl || `http://localhost:${identity.port ?? 3000}`;

  const modules = allModules();
  // The assistant's tool sets the modules add, registered in both modes: the server lists them.
  const {registerToolSet} = require('./mcp/tools.cjs');
  for (const module of modules) for (const set of module.toolSets ?? []) registerToolSet(set);

  if (asMcpServer) {
    // No window and no single-instance lock: it runs beside the open app, and reaches it through the bridge.
    // The item designer's Gemini key comes from the getter the window's designer and the size recipe use.
    require('./mcp/server.cjs').start(app, {geminiKey: sizeTeachingKey});
    return {asMcpServer: true};
  }

  // The built bundle is served over a custom standard scheme rather than
  // file://, so the renderer gets a real origin. That keeps the clipboard,
  // blob downloads and fetch behaving exactly as they do in the browser build.
  // corsEnabled (APP_SCHEME_PRIVILEGES): the dev page, on localhost, reads its media across origins.
  protocol.registerSchemesAsPrivileged([{scheme: APP_SCHEME, privileges: {...APP_SCHEME_PRIVILEGES}}]);

  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return {quit: true};
  }
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.setAppUserModelId(identity.appId);

  const assertTrusted = (event) => {
    const from = event.senderFrame?.url ?? '';
    if (!from.startsWith(isDev ? devServerUrl : APP_ORIGIN)) throw new Error('Not allowed from this page.');
  };
  const windowOf = (event) => BrowserWindow.fromWebContents(event.sender) ?? undefined;
  const hooks = createHooks();

  const routes = [];
  const reports = {};
  const bridge = bridgeOf(modules);
  const answered = new Set();
  const ctx = {
    app,
    identity,
    isDev,
    devServerUrl,
    appOrigin: APP_ORIGIN,
    appDir,
    distDir: DIST_DIR,
    mediaDir,
    scraperProfileDir,
    userData: () => app.getPath('userData'),
    sizeTeachingKey,
    appAi,
    assertTrusted,
    windowOf,
    hooks,
    /** Answers the page's invoke(channel). */
    handle(channel, fn) {
      answered.add(channel);
      ipcMain.handle(channel, fn);
    },
    /** Takes the page's send(channel) or sendSync(channel). */
    on(channel, fn) {
      answered.add(channel);
      ipcMain.on(channel, fn);
    },
    /** The reports diagnostics:report makes, by kind. */
    reports,
    mcpLauncher: () =>
      app.isPackaged
        ? path.join(process.resourcesPath, 'app.asar', options.mcpLauncher ?? path.join('electron', 'mcp', 'stdio.cjs'))
        : path.join(appDir, options.mcpLauncher ?? path.join('electron', 'mcp', 'stdio.cjs')),
    createWindow: () => createWindow(),
  };

  for (const module of modules) {
    for (const route of module.protocol ?? []) routes.push(route);
    Object.assign(reports, module.reports ?? {});
  }
  for (const module of modules) module.setup?.(ctx);
  for (const {kind, channel} of bridgeChannels(bridge)) {
    if (!answered.has(channel) && kind !== 'listen') console.warn(`The page is offered ${channel}, which no module answers.`);
  }

  // The page's bridge, asked for once by the preload as the window loads.
  ipcMain.on(BRIDGE_CHANNEL, (event) => {
    event.returnValue = {bridge};
  });

  function registerAppProtocol() {
    // While developed, the page on the dev server reads these files across origins (APP_SCHEME_PRIVILEGES).
    const allowOrigin = isDev ? originOf(devServerUrl) : null;
    protocol.handle(APP_SCHEME, appProtocolHandler({routes, mediaDir, distDir: DIST_DIR, allowOrigin, readFile}));
  }

  function buildMenu() {
    const template = [
      ...(process.platform === 'darwin' ? [{role: 'appMenu'}] : []),
      {label: '&File', submenu: [process.platform === 'darwin' ? {role: 'close'} : {role: 'quit'}]},
      {
        label: '&View',
        submenu: [
          {role: 'reload'},
          {role: 'forceReload'},
          {role: 'toggleDevTools'},
          {type: 'separator'},
          {role: 'resetZoom'},
          {role: 'zoomIn'},
          {role: 'zoomOut'},
          {type: 'separator'},
          {role: 'togglefullscreen'},
        ],
      },
      {role: 'windowMenu'},
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  }

  function windowSize() {
    const {width: availableWidth, height: availableHeight} = screen.getPrimaryDisplay().workAreaSize;
    const width = Math.min(PREFERRED_SIZE.width, availableWidth);
    const height = Math.min(PREFERRED_SIZE.height, availableHeight);
    return {width, height, minWidth: Math.min(MINIMUM_SIZE.width, width), minHeight: Math.min(MINIMUM_SIZE.height, height)};
  }

  function createWindow() {
    const win = new BrowserWindow({
      ...windowSize(),
      center: true,
      show: false,
      // The app shell's colour, so there is no white flash on launch.
      backgroundColor: options.backgroundColor ?? '#020617',
      title: identity.title,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    win.once('ready-to-show', () => win.show());
    // The window's errors and crashes, in the log (diagnostics.cjs).
    require('./diagnostics.cjs').watchWindow(win);

    // Anything the app tries to open in a new window goes to the real browser.
    win.webContents.setWindowOpenHandler(({url: target}) => {
      if (/^https?:$/.test(new URL(target).protocol)) shell.openExternal(target);
      return {action: 'deny'};
    });

    // Keep the window itself pinned to the app; no navigating away from the shell.
    win.webContents.on('will-navigate', (event, target) => {
      const allowedPrefix = isDev ? devServerUrl : APP_ORIGIN;
      if (!target.startsWith(allowedPrefix)) {
        event.preventDefault();
        if (/^https?:/.test(target)) shell.openExternal(target);
      }
    });

    if (isDev) {
      win.loadURL(devServerUrl);
      win.webContents.openDevTools({mode: 'detach'});
    } else {
      win.loadURL(`${APP_ORIGIN}/index.html`);
    }
    return win;
  }

  app.on('before-quit', () => {
    for (const module of modules) {
      try {
        module.quit?.();
      } catch {
        /* never loaded */
      }
    }
  });

  app.whenReady().then(async () => {
    const diagnostics = require('./diagnostics.cjs');
    diagnostics.watchProcess();
    diagnostics.log('app', {event: 'start', ...diagnostics.about()});
    registerAppProtocol();
    buildMenu();

    // A page's download (a generated blob) gets a save dialog instead of
    // dropping the file somewhere silently.
    session.defaultSession.on('will-download', (_event, item) => {
      item.setSaveDialogOptions({title: `Save ${item.getFilename()}`});
    });

    for (const module of modules) await runStep(module, 'beforeWindow', diagnostics);
    createWindow();
    for (const module of modules) await runStep(module, 'ready', diagnostics);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  return {ctx, bridge};
}

/** A module's start step; one that fails is logged and the app goes on. */
async function runStep(module, step, diagnostics) {
  if (!module[step]) return;
  try {
    await module[step]();
  } catch (error) {
    console.error(`${module.id} ${step}: ${error.message}`);
    diagnostics.log('module', {id: module.id, step, outcome: 'failed', why: error.message});
  }
}

module.exports = {
  registerModule,
  start,
  invoke,
  send,
  sendSync,
  listen,
  url,
  mergeBridge,
  bridgeChannels,
  bridgeOf,
  createHooks,
  libraryModules,
  allModules,
  appProtocolHandler,
  originOf,
  APP_ORIGIN,
  APP_SCHEME_PRIVILEGES,
  BRIDGE_CHANNEL,
};
