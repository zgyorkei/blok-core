/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The selected piece's 3D model: the one its product page publishes, the
 * maker's own, where it has one (electron/productModels.cjs); else made from
 * its product photo's cut-out by the model tool on this computer
 * (electron/models.cjs). Drawn in its place in the 3D views, fitted to its
 * measured size. Turned a quarter at a time when its front is guessed wrong,
 * switched off to show the shape of its type again, or got again. Copies of a
 * product share one.
 *
 * Got through the project's queue (src/hooks/useModelQueue.ts), so a piece
 * asked for while a batch runs waits its turn. One made from the photo is in
 * straight lines and flat colours; one made before that, in TripoSR's own
 * clay-like surface, says so and can be made again.
 *
 * A designed piece (placed from the item designer) has its own model, built in
 * Blender from its design: the card shows it first, whatever its photo or its
 * type, and makes it again in Blender from the design's version, never from its
 * preview as a photo. One whose model was removed or replaced offers to take
 * the design's back. The app's own sections follow at its foot (blok-core/ui/workspace/extensions, 'model').
 *
 * A product BLOK has a built-in model of (src/data/brandModels.ts, BLOK.MODELS.AVENT) is drawn by it at once,
 * nothing to make, unless its maker's own model is in use: the card says whose it is and switches it off, for
 * the photo's model or the shape, and on again.
 *
 * The tool and the media folder are on this machine: in the desktop app, or in
 * a browser whose app set a web models bridge (src/app/modelsBridge.ts).
 */

import React from 'react';
import {Box, Image as ImageIcon, Loader2, RotateCw, SkipForward, Trash2, Wand2, X} from 'lucide-react';
import {modelsBridge} from '../../app/modelsBridge';
import {brandFinishOf, brandModelOf, builtInModelOf, describeBrandSize} from '../../data/brandModels';
import {isDesignModel, restoredDesignModel} from '../../data/designModel';
import {currentAnatomy, describeForm} from '../../data/itemForm';
import {getCategory} from '../../data/itemCategories';
import {DRAWN_TYPES, isTodaysOutline, productPage} from '../../data/modelQueue';
import {describeAppearance} from '../../data/renderPrompt';
import {useModelQueueContext} from '../hooks/useModelQueue';
import {UseItemsResult} from '../hooks/useItems';
import {Item, MODEL_STYLE} from '../../types/items';
import {designRebuilder, itemCardSections} from '../workspace/extensions';
import {describeProgress, megabytes} from './ModelQueuePanel';

export const ItemModelCard: React.FC<{
  item: Item;
  applyToPhoto: UseItemsResult['applyToPhoto'];
  /** For a piece without a photo, whose copies share no model: its built-in model switched on or off. */
  update?: UseItemsResult['update'];
  selectedCount: number;
}> = ({item, applyToPhoto, update, selectedCount}) => {
  const queue = useModelQueueContext();
  /** The design's model being built again in Blender, and why it could not be. */
  const [building, setBuilding] = React.useState(false);
  const [buildError, setBuildError] = React.useState<string | null>(null);
  const design = item.design ?? null;
  if (!queue || !modelsBridge()) return null;
  const {status} = queue;

  const photo = item.imageFile;
  const appearance = photo && item.appearance?.source === photo ? item.appearance : null;
  const model = item.model ?? null;
  const job = photo ? queue.jobFor(photo) : undefined;
  const page = productPage(item);
  // What the model shows of its form, read and stored with it as soon as it was made.
  const form = describeForm(currentAnatomy(item), describeAppearance(item, currentAnatomy(item)));
  // Made again, the page is looked at again: it may publish a model since.
  const make = () => photo && queue.enqueue([photo], {force: true});
  const fromPhoto = () => photo && queue.enqueue([photo], {from: 'photo'});

  // BLOK's built-in model of the product, and whether it is the one drawn.
  const builtInMatch = isDesignModel(item) ? null : brandModelOf(item);
  const builtIn = builtInModelOf(item);
  const finish = builtIn && brandFinishOf(item, builtIn);
  const switchBuiltIn = (off: boolean) => (photo ? applyToPhoto(photo, {builtInModelOff: off}) : update?.(item.id, {builtInModelOff: off}));

  const change = (patch: Partial<NonNullable<Item['model']>>) => {
    if (photo && model) applyToPhoto(photo, {model: {...model, ...patch}});
  };

  /** What the model shows of its form, as a line under its controls. */
  const formLine = form && (
    <p className="text-slate-400" data-testid="item-model-form">
      <span className="text-slate-500">For the render prompts, read off the model: </span>
      {form}.
    </p>
  );

  /** Built again in Blender from the design's version, in the files it has; the model then drawn afresh. */
  const rebuild = async () => {
    const rebuildDesign = designRebuilder();
    if (!design || !photo || !rebuildDesign) return;
    setBuilding(true);
    setBuildError(null);
    try {
      await rebuildDesign(design.id, design.version);
      const now = new Date().toISOString();
      const fresh = restoredDesignModel({design, model: null}, now);
      if (fresh) applyToPhoto(photo, {model: {...fresh, turn: model?.turn ?? 0, use: true}});
    } catch (error) {
      setBuildError(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']*': (Error: )?/, '') : 'It could not be built again.');
    } finally {
      setBuilding(false);
    }
  };
  const useDesignModel = () => {
    const restored = restoredDesignModel(item);
    if (photo && restored) applyToPhoto(photo, {model: restored});
  };

  let body: React.ReactNode;
  if (design && building) {
    body = (
      <div className="flex items-center gap-2">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-300 shrink-0" />
        <span className="flex-1">Building it again in Blender from the design, about ten seconds.</span>
      </div>
    );
  } else if (design && model && isDesignModel(item)) {
    body = (
      <div className="space-y-1.5">
        <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
          <input type="checkbox" checked={model.use} onChange={() => change({use: !model.use})} className="accent-sky-500" />
          Draw the 3D model, not the shape of its type
        </label>
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            onClick={() => change({turn: (model.turn + 1) % 4})}
            className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
            title="Turn the model a quarter, when its front is not the piece's front"
          >
            <RotateCw className="w-3 h-3" /> Turn 90°
          </button>
          <button
            onClick={() => { void rebuild(); }}
            className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
            title="Built again in Blender from this version of the design, not from a photo"
          >
            <Wand2 className="w-3 h-3" /> Make again
          </button>
          <button
            onClick={() => photo && applyToPhoto(photo, {model: null})}
            className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-rose-900/70 text-slate-300"
          >
            <Trash2 className="w-3 h-3" /> Remove
          </button>
        </div>
        <p className="text-slate-500" data-testid="item-model-design">
          {`The design's own model, built in Blender (${model.maker}), version ${design.version}, fitted to its measured size.`}
        </p>
        {formLine}
      </div>
    );
  } else if (design) {
    body = (
      <div className="space-y-1.5">
        <p>
          {`${model ? "Its model is not the design's own: it was replaced." : 'It has no model.'} The design's own, built in Blender (version ${design.version}), draws it in the 3D views at its measured size.`}
        </p>
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            onClick={useDesignModel}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-800 hover:bg-sky-700 text-white font-semibold"
          >
            <Box className="w-3.5 h-3.5" /> Use the design model
          </button>
          <button
            onClick={() => { void rebuild(); }}
            className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
            title="Built again in Blender from this version of the design, for a model file that has gone"
          >
            <Wand2 className="w-3 h-3" /> Make again
          </button>
        </div>
      </div>
    );
  } else if (builtIn) {
    body = (
      <div className="space-y-1.5">
        <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
          <input type="checkbox" checked onChange={() => switchBuiltIn(true)} className="accent-sky-500" />
          {"Draw BLOK's built-in model, not "}
          {model?.use && model.file ? 'the one made from its photo' : 'the shape of its type'}
        </label>
        <p className="text-slate-500" data-testid="item-model-built-in">
          {`BLOK's built-in model of the ${builtIn.brand} ${builtIn.name} (${[...builtIn.parts.map((part) => part.replace('#', '')), ...(builtIn.codes ?? [])].join(', ')})${finish ? `, in ${finish.name}` : ''}, built to the ${describeBrandSize(builtIn)} its maker states and fitted to its measured size. Nothing to make: it comes with the app.`}
        </p>
      </div>
    );
  } else if (DRAWN_TYPES.has(item.category)) {
    body = (
      <p>
        Drawn as a {getCategory(item.category).label.toLowerCase()} of its size, whatever the make: no model made from a photo shows a thin stand
        and an open weave well. Its photo and name tell the renders what this one looks like.
      </p>
    );
  } else if (!photo) {
    body = <p>A model is made from the product photo, and this piece has none.</p>;
  } else if (!appearance) {
    body = <p>Reading its photo first.</p>;
  } else if (appearance.kind === 'scene' || !appearance.cutoutFile) {
    body = <p>Its photo shows more than the product, its packaging or a room, so no model can be made from it.</p>;
  } else if (status && !status.tool) {
    body = <p>The 3D model tool is not installed with this copy of the app.</p>;
  } else if (job?.state === 'running') {
    body = (
      <div className="flex items-center gap-2">
        <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-300 shrink-0" />
        <span className="flex-1">{describeProgress(queue.progress)}</span>
        <button
          onClick={queue.skip}
          className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
          title="Stop making this one"
        >
          <SkipForward className="w-3 h-3" /> Stop
        </button>
      </div>
    );
  } else if (job?.state === 'waiting') {
    const ahead = queue.jobs.filter((other) => other.state === 'running' || other.state === 'waiting').findIndex((other) => other.photo === photo);
    body = (
      <div className="flex items-center gap-2">
        <span className="w-3 h-3 rounded-full border border-slate-500 shrink-0" />
        <span className="flex-1">Waiting its turn, {ahead === 1 ? '1 model' : `${ahead} models`} before it.</span>
        <button
          onClick={() => queue.remove(photo)}
          className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
          title="Take it out of the queue"
        >
          <X className="w-3 h-3" /> Take out
        </button>
      </div>
    );
  } else if (model) {
    body = (
      <div className="space-y-1.5">
        <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
          <input type="checkbox" checked={model.use} onChange={() => change({use: !model.use})} className="accent-sky-500" />
          Draw the 3D model, not the shape of its type
        </label>
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            onClick={() => change({turn: (model.turn + 1) % 4})}
            className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
            title="Turn the model a quarter, when its front is not the piece's front"
          >
            <RotateCw className="w-3 h-3" /> Turn 90°
          </button>
          <button
            onClick={make}
            className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
            title={page ? "Its product page's own model if it has one, else made from its photo" : 'Made from its photo'}
          >
            <Wand2 className="w-3 h-3" /> {model.style === 'product' ? 'Get again' : 'Make again'}
          </button>
          {model.style === 'product' && (
            <button
              onClick={fromPhoto}
              className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
              title="A model made from its photo on this computer, in straight lines and flat colours, instead"
            >
              <ImageIcon className="w-3 h-3" /> From its photo
            </button>
          )}
          <button
            onClick={() => photo && applyToPhoto(photo, {model: null})}
            className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-rose-900/70 text-slate-300"
          >
            <Trash2 className="w-3 h-3" /> Remove
          </button>
        </div>
        <p className="text-slate-500">
          {model.style === 'product'
            ? `The maker's own model, published on its product page (${model.maker || 'the shop'}), fitted to its measured size.`
            : `Made by ${model.maker || 'the model tool'} from its photo, fitted to its measured size.`}
          {model.source !== photo ? ' Its photo has changed since: make it again to follow.' : ''}
          {model.source === photo && model.style === 'reconstruction' ? ' It is in the earlier, clay-like style: make it again for straight lines and flat colours.' : ''}
          {model.source === photo && model.style === MODEL_STYLE && !isTodaysOutline(model)
            ? " It was made before models took their photo's colours: make it again for truer colours and a closer outline."
            : ''}
          {model.source === photo && model.style === MODEL_STYLE && page && model.pageChecked ? ' Its product page has no model of its own.' : ''}
          {model.source === photo && model.style === MODEL_STYLE && page && !model.pageChecked
            ? " Its product page may have the maker's own: make it again to look."
            : ''}
          {model.uncertain ? ' It came out too uncertain to show, so the shape of its type is drawn; tick above to draw it anyway.' : ''}
        </p>
        {formLine}
      </div>
    );
  } else {
    body = (
      <div className="space-y-1.5">
        <button
          onClick={make}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-800 hover:bg-sky-700 text-white font-semibold"
        >
          <Wand2 className="w-3.5 h-3.5" /> Make a 3D model
        </button>
        <p className="text-slate-500">
          {page
            ? "The maker's own, if its product page publishes one; else reconstructed from its cut-out on this computer, in about a minute."
            : 'Reconstructed from its cut-out on this computer, in about a minute.'}
          {status && !status.weights ? ` The first time, the reconstruction is downloaded: about ${megabytes(status.download)}, once.` : ''}
        </p>
      </div>
    );
  }

  return (
    <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 text-[11px] text-slate-400 space-y-1.5" data-testid="item-model">
      <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-slate-500">
        <Box className="w-3 h-3" /> 3D model
      </div>
      {builtInMatch && !builtIn && item.builtInModelOff && (
        <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer" data-testid="item-model-built-in-off">
          <input type="checkbox" checked={false} onChange={() => switchBuiltIn(false)} className="accent-sky-500" />
          {`Draw BLOK's built-in model of the ${builtInMatch.brand} ${builtInMatch.name}`}
        </label>
      )}
      {body}
      {job?.state === 'failed' && !design && <p className="text-rose-300">{job.message}</p>}
      {design && buildError && <p className="text-rose-300">{buildError}</p>}
      {itemCardSections('model').map(({id, Section}) => (
        <Section key={id} item={item} selectedCount={selectedCount} building={building} />
      ))}
    </div>
  );
};
