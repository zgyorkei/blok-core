/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

// The AI settings and calls the page makes: which calls go where (Claude
// Code's sign-in or not), the own keys (AICP.AI-KEYS: typed into Settings,
// kept in the app's locked file, ai/keys.cjs), the image model and endpoint, a
// room's picture generated, and a render put on the clipboard. No key ever
// reaches the page: a key goes in, only whether it is set (and its last four
// characters) comes back.

const path = require('node:path');
const {invoke, listen} = require('../bridgeSpec.cjs');

/** What a change to the keys answers: their state, and what went wrong in words the page shows. */
async function keysAnswer(keys, change) {
  try {
    return {state: await change()};
  } catch (error) {
    return {state: keys.state(), error: error instanceof Error ? error.message : String(error)};
  }
}

module.exports = {
  id: 'ai',
  bridge: {
    ai: {
      /** Whether Claude Code's own sign-in is used for the AI calls that can take it, and what is here of Claude Code. */
      getRoutes: invoke('ai:getRoutes'),
      setRoutes: invoke('ai:setRoutes'),
      /** The image model and endpoint, and whether a key is set (never the key). */
      getConfig: invoke('ai:getConfig'),
      setConfig: invoke('ai:setConfig'),
      /** A PNG data URL put on the clipboard as a picture. */
      copyImage: invoke('ai:copyImage'),
      /** A room's picture generated from a 3D capture or a Blender still, kept in the media folder. */
      generateRoomImage: invoke('ai:generateRoomImage'),
      /** The own keys: each entry's state and fields, never a key. */
      getKeys: invoke('ai:getKeys'),
      /** Opens the locked keys' file with the passphrase, or makes it with that passphrase where there is none. */
      unlockKeys: invoke('ai:unlockKeys'),
      /** Locks the keys' file again: the keys are forgotten from memory until the next unlock. */
      lockKeys: invoke('ai:lockKeys'),
      /** Saves an entry's fields: a key into the locked file (write-only), the rest into the settings. */
      saveKey: invoke('ai:saveKey'),
      /** Deletes an entry's saved key and fields. */
      deleteKey: invoke('ai:deleteKey'),
      /** Deletes the locked keys' file: every saved key (the way out of a forgotten passphrase). */
      deleteAllKeys: invoke('ai:deleteAllKeys'),
      /** One small call to an entry's service: whether it works, never the key. */
      testKey: invoke('ai:testKey'),
      /** The order the own keys' routes are asked in, after Claude Code's sign-in. */
      setKeyOrder: invoke('ai:setKeyOrder'),
      /** "Not now": until the app is closed, calls go on without the locked file. */
      keysNotNow: invoke('ai:keysNotNow'),
      /** A call wants the passphrase ({task, route, label}). Returns the way to stop listening. */
      onKeysWanted: listen('ai:keysWanted'),
    },
  },
  setup(ctx) {
    const {appAi, assertTrusted, mediaDir} = ctx;

    // Which AI calls go where (ai/appAi.cjs): the setting "Use Claude Code's sign-in", and what is here of
    // Claude Code. A plain setting, in a file of its own; nothing of a sign-in or a key is read or reported.
    ctx.handle('ai:getRoutes', () => appAi().config());
    ctx.handle('ai:setRoutes', (event, patch) => {
      assertTrusted(event);
      return appAi().setConfig({useClaudeCode: typeof patch?.useClaudeCode === 'boolean' ? patch.useClaudeCode : undefined});
    });

    // The own keys (ai/keys.cjs, AICP.AI-KEYS). A key goes in through saveKey and never comes back out: the
    // page is told each entry's state, and at most a saved key's last four characters.
    const keys = () => appAi().keys();
    // A call that wants a key from the locked file while it is locked asks the window for the passphrase.
    appAi().keys?.()?.onWanted((request) => {
      const {BrowserWindow} = require('electron');
      const windows = BrowserWindow.getAllWindows().filter((window) => !window.isDestroyed());
      if (!windows.length) throw new Error('No window to ask.');
      for (const window of windows) window.webContents.send('ai:keysWanted', request);
    });
    ctx.handle('ai:getKeys', (event) => {
      assertTrusted(event);
      return keys().state();
    });
    ctx.handle('ai:unlockKeys', (event, passphrase) => {
      assertTrusted(event);
      return keysAnswer(keys(), () => keys().unlock(typeof passphrase === 'string' ? passphrase : ''));
    });
    ctx.handle('ai:lockKeys', (event) => {
      assertTrusted(event);
      return keys().lock();
    });
    ctx.handle('ai:saveKey', (event, request) => {
      assertTrusted(event);
      const values = request?.values && typeof request.values === 'object' ? request.values : {};
      return keysAnswer(keys(), () => keys().save(String(request?.id ?? ''), values));
    });
    ctx.handle('ai:deleteKey', (event, id) => {
      assertTrusted(event);
      return keysAnswer(keys(), () => keys().remove(String(id ?? '')));
    });
    ctx.handle('ai:deleteAllKeys', (event) => {
      assertTrusted(event);
      return keysAnswer(keys(), () => keys().removeAll());
    });
    ctx.handle('ai:testKey', async (event, id) => {
      assertTrusted(event);
      try {
        return await keys().test(String(id ?? ''));
      } catch (error) {
        return {ok: false, message: error instanceof Error ? error.message : String(error)};
      }
    });
    ctx.handle('ai:setKeyOrder', (event, ids) => {
      assertTrusted(event);
      return keys().setOrder(Array.isArray(ids) ? ids.map(String) : []);
    });
    ctx.handle('ai:keysNotNow', (event) => {
      assertTrusted(event);
      return keys().notNow();
    });

    // Image generation. The key comes from the environment or the open keys'
    // file (settings.cjs) and never reaches the renderer: only its presence and
    // the variable's name are reported back. Only the model and the endpoint can
    // be set from the page.
    ctx.handle('ai:getConfig', () => require('../settings.cjs').getConfig());
    ctx.handle('ai:setConfig', (_event, patch) => {
      const settings = require('../settings.cjs');
      settings.setConfig({model: patch?.model, baseUrl: patch?.baseUrl});
      return settings.getConfig();
    });

    // The 3D render a prompt is written for, as a picture on the clipboard: the
    // renderer's own clipboard takes text only, not without focus and a permission.
    ctx.handle('ai:copyImage', async (_event, dataUrl) => {
      const {clipboard, ClipboardItem, nativeImage} = require('electron');
      // From the PNG's bytes: a reference sheet's data URL is megabytes long.
      const png = typeof dataUrl === 'string' && /^data:image\/png;base64,/.test(dataUrl) ? Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64') : null;
      // Read as a picture first, so only a real PNG reaches the clipboard.
      const image = png ? nativeImage.createFromBuffer(png) : null;
      if (!image || image.isEmpty()) return false;
      // Electron 44 took writeImage away: the clipboard takes W3C-style items now.
      await clipboard.write([new ClipboardItem({'image/png': new Blob([png], {type: 'image/png'})})]);
      return true;
    });

    ctx.handle('ai:generateRoomImage', async (_event, request) => {
      const settings = require('../settings.cjs');
      const {generateImage, readReferences} = require('../ai/imagegen.cjs');
      const config = settings.getConfig();
      // A Blender still, by its job: its picture read here, the sheet made of it sent after it.
      const still = typeof request?.blenderJob === 'string' ? require('../blender/jobs.cjs').picture(request.blenderJob, 'full.png') : null;
      const stripped = (dataUrl) => (dataUrl ? String(dataUrl).replace(/^data:image\/\w+;base64,/, '') : null);

      const image = await generateImage({
        // Gemini's key, the window asked for the passphrase first where it is in the locked file, locked.
        apiKey: await appAi().keys().secret('gemini', 'room-image'),
        prompt: String(request?.prompt ?? ''),
        // Strip the data: prefix the canvas capture carries.
        referencePng: still ? (await require('node:fs/promises').readFile(still)).toString('base64') : stripped(request?.referencePng),
        base: still ? 'blender' : 'blockout',
        sheetPng: still ? stripped(request?.sheetPng) : null,
        // The products' cut-outs, read here from the media folder by name; a sheet carries its own.
        references: still && request?.sheetPng ? [] : await readReferences(request?.references, mediaDir()),
        aspectRatio: typeof request?.aspectRatio === 'string' ? request.aspectRatio : undefined,
        model: config.model,
        baseUrl: config.baseUrl,
      });

      const crypto = require('node:crypto');
      const {mkdir, writeFile} = require('node:fs/promises');
      const extension = image.mimeType.includes('jpeg') ? '.jpg' : '.png';
      const file = `render-${crypto.randomUUID()}${extension}`;

      const dir = mediaDir();
      await mkdir(dir, {recursive: true});
      await writeFile(path.join(dir, file), Buffer.from(image.data, 'base64'));

      return {file, mimeType: image.mimeType, model: image.model, usage: image.usage};
    });
  },
};
