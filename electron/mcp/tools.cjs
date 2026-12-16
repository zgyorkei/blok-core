/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The tools the MCP server offers an assistant: the app's own services, the
 * same code the window calls. Floor plans from an architect's drawings;
 * products looked for at the preferred vendors and compared, read off their
 * pages, typed and priced; a product's 3D model and a room's render, its
 * prompts and its picture; and the projects, read, and their items changed,
 * through the open window when the app is running.
 *
 * Each tool takes `ctx`, what it calls (electron/mcp/server.cjs makes it; the
 * tests fake it): core (the app's dist/mcp-core.cjs), projects, vendors,
 * findProduct, collector, catalogue, planDocuments, productModels, images,
 * samples, app() (the running app, or null), mediaDir, scraperProfile.
 *
 * An app adds its own tools as a tool set (registerToolSet), listed after
 * these in the order the sets were registered:
 *
 *   id            its name, once
 *   tools(ctx, kit) its tools; kit holds the helpers these tools use (the
 *                 argument checks, a project opened, an item change made
 *                 through the open window, a placement and a price read)
 *   instructions  a sentence for the server's instructions to the assistant
 *   serve(server) in the server, what its tools need: {context, close()},
 *                 context merged into ctx, close() called when the server ends;
 *                 server is {app, dir, mediaDir, jobsDir, geminiKey()}
 *
 * A tool that names a project_id (or lists them all) is told whether the open
 * app wrote what its windows hold first (call.flushed), the app's tools too.
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {InvalidArguments} = require('./protocol.cjs');

/** The tool sets the app added (registerToolSet), in the order they came. */
const TOOL_SETS = [];

/** Adds an app's tool set to the server's tools; see the head of this file for its fields. */
function registerToolSet(set) {
  if (!set || typeof set.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(set.id)) throw new Error('A tool set has an id, lower-case letters, digits and hyphens.');
  if (typeof set.tools !== 'function') throw new Error(`The tool set ${set.id} has no tools(ctx, kit).`);
  if (set.serve !== undefined && typeof set.serve !== 'function') throw new Error(`The tool set ${set.id}'s serve is a function.`);
  if (set.instructions !== undefined && typeof set.instructions !== 'string') throw new Error(`The tool set ${set.id}'s instructions are a sentence.`);
  if (TOOL_SETS.some((known) => known.id === set.id)) throw new Error(`The tool set ${set.id} is registered twice.`);
  TOOL_SETS.push(set);
}

/** The tool sets registered so far. */
const toolSets = () => [...TOOL_SETS];

const MODES = ['domestic', 'industrial'];
const MAX_CATALOGUE_BYTES = 100 * 1024 * 1024;

const text = (value, max = 500) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);
const need = (value, what) => {
  const got = text(value, 2000);
  if (!got) throw new InvalidArguments(`${what} is needed.`);
  return got;
};
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const metres = (value, what) => {
  if (value === undefined || value === null) return undefined;
  if (!finite(value) || value <= 0 || value > 50) throw new InvalidArguments(`${what} is in metres, more than 0 and at most 50.`);
  return value;
};
const ofMode = (value) => (value === undefined ? undefined : MODES.includes(value) ? value : (() => { throw new InvalidArguments('mode is domestic or industrial.'); })());

/** An offer as an assistant is shown it, without the page the search read. */
const offerView = (offer, offerId) => ({
  offer_id: offerId,
  vendor: offer.vendor,
  vendor_id: offer.vendorId,
  source: offer.source,
  name: offer.name,
  brand: offer.brand,
  mpn: offer.mpn,
  gtin: offer.gtin,
  match: offer.match,
  why: offer.why,
  net: offer.net,
  gross: offer.gross,
  currency: offer.price?.currency ?? null,
  availability: offer.availability,
  url: offer.url,
  ...(offer.check ? {check: 'read from a PDF: check it'} : {}),
});

/**
 * The tools, the library's and then those of each tool set.
 * @param {object} ctx what the tools call
 * @param {object[]} [sets] the tool sets, the registered ones unless given (a test names its own)
 */
function createTools(ctx, sets = TOOL_SETS) {
  const {core} = ctx;
  /** The searches made this session, for an offer to be added by its id. */
  const searches = new Map();
  /** Derived plans waiting to be made projects, by job. */
  const derived = new Map();

  const openProject = (projectId) => {
    const id = need(projectId, 'project_id');
    let raw;
    try {
      raw = ctx.projects.read(id);
    } catch {
      throw new Error(`There is no project ${id}. list_projects gives their ids.`);
    }
    return core.openProject(raw, id);
  };

  /** A change to a project's items: through the open app, which shows and saves it, else to the file. */
  async function changeProject(projectId, change) {
    const app = ctx.app();
    if (app) {
      try {
        return await app.request('project.change', {projectId, change});
      } catch (error) {
        if (!error.unreachable) throw error;
      }
    }
    const document = openProject(projectId);
    const {items, item} = core.applyItemChange(document.items, change);
    ctx.projects.update(projectId, {items});
    return {item: item ? core.itemView(item) : null, via: 'file'};
  }

  const placementFrom = (args) => {
    if (text(args.room_id)) {
      const point = core.roomPoint(args.room_id);
      if (!point) throw new InvalidArguments(`The plan has no room ${args.room_id}; its rooms are ${core.roomIds().join(', ')}.`);
      return {x: point.x, y: point.y, rotation: finite(args.rotation) ? args.rotation : 0};
    }
    if (finite(args.x) && finite(args.y)) return {x: args.x, y: args.y, rotation: finite(args.rotation) ? args.rotation : 0};
    return null;
  };

  const priceFrom = (args, fallbackCurrency) => {
    if (args.price === undefined) return undefined;
    if (args.price === null) return null;
    const amount = typeof args.price === 'string' ? core.parsePrice(args.price) : args.price;
    if (!finite(amount) || amount < 0) throw new InvalidArguments('price is a number, 0 for something already owned, or null for none.');
    return {amount, currency: text(args.currency, 3)?.toUpperCase() ?? fallbackCurrency ?? 'HUF'};
  };

  const collect = (url, options = {}) => {
    const address = need(url, 'url');
    if (!/^https?:\/\//i.test(address)) throw new InvalidArguments('url is a web address, http or https.');
    return ctx.collector.fetchItem(address, options);
  };

  const tools = [
    // ---- projects -----------------------------------------------------------
    {
      name: 'list_projects',
      title: 'List projects',
      description: 'The projects on this computer: each one\'s id, name, kind (domestic or industrial), floor plan, net area, number of items and total cost.',
      inputSchema: {type: 'object', properties: {}, additionalProperties: false},
      annotations: {readOnlyHint: true, openWorldHint: false},
      async run() {
        return {
          projects: ctx.projects.list().map((entry) => {
            if (entry.error) return {id: entry.id, error: entry.error};
            try {
              const summary = core.summarizeProject(core.openProject(entry.document, entry.id));
              return {id: summary.id, name: summary.name, kind: summary.itemMode, plan: summary.planLabel, netArea: summary.netArea, items: summary.pieceCount, total: core.formatTotals(summary.totals), unpriced: summary.unpricedCount, updatedAt: summary.updatedAt};
            } catch (error) {
              return {id: entry.id, error: error.message};
            }
          }),
        };
      },
    },
    {
      name: 'get_project',
      title: 'Read a project',
      description:
        'One project as the app shows it: its plan\'s rooms (id, name, area, floor finish), its items (id, name, type, room, size in metres, placement, price, shop link, where it was chosen from) and the subtotal of each room and the total. Item ids are what update_item and remove_item take; room ids what add_item and render_prompt take.',
      inputSchema: {type: 'object', properties: {project_id: {type: 'string'}}, required: ['project_id'], additionalProperties: false},
      annotations: {readOnlyHint: true, openWorldHint: false},
      async run(args, call) {
        const view = core.projectView(openProject(args.project_id));
        // The app saves a project once its user has been still for a while: createTools has it write what its window
        // holds first, and the file is then as the window shows. Only when it could not is there something to say.
        return {...view, ...(ctx.app() && !call?.flushed ? {note: 'The app is open and did not write what its window holds first: a change made in it in the last few seconds may not be saved yet.'} : {})};
      },
    },
    {
      name: 'add_item',
      title: 'Add an item to a project',
      description:
        'Adds an item to a project, from one of three: a product page (url), read in full as the app reads a pasted link, its photo kept; an offer from find_product (offer_id), whose page is read and which keeps the comparison it was chosen from; or a name and its size in metres. It is placed in a room (room_id) or at x, y in metres, or else lined up beside the others as the app does. Its type is recognised from its name for the project\'s kind; give category to set it. With the app open, the change goes through its window.',
      inputSchema: {
        type: 'object',
        properties: {
          project_id: {type: 'string'},
          url: {type: 'string', description: 'A product page.'},
          offer_id: {type: 'string', description: 'An offer find_product returned in this session.'},
          name: {type: 'string', description: 'For an item entered by hand.'},
          width: {type: 'number', description: 'Metres across its front.'},
          depth: {type: 'number', description: 'Metres front to back.'},
          height: {type: 'number', description: 'Metres.'},
          category: {type: 'string', description: 'An item type id, as classify_item gives it.'},
          price: {type: ['number', 'string', 'null'], description: 'Each, as typed: 43070, "43 070 Ft"; 0 for something already owned.'},
          currency: {type: 'string', description: 'ISO code, HUF unless given.'},
          room_id: {type: 'string'},
          x: {type: 'number'},
          y: {type: 'number'},
          rotation: {type: 'number', description: 'Degrees clockwise.'},
        },
        required: ['project_id'],
        additionalProperties: false,
      },
      annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true},
      async run(args, call) {
        const document = openProject(args.project_id);
        const placement = placementFrom(args);
        const category = text(args.category);
        if (category && core.getCategory(category).id !== category) throw new InvalidArguments(`${category} is not an item type; classify_item gives one.`);
        let item;
        let note = null;
        if (text(args.offer_id)) {
          const [searchId] = String(args.offer_id).split(':');
          const search = searches.get(searchId);
          const offer = search?.offers.get(args.offer_id);
          if (!offer) throw new InvalidArguments(`No offer ${args.offer_id} in this session: look for the model with find_product first.`);
          let collected = null;
          if (offer.url) {
            call.progress(0, 1, `Reading ${offer.vendor}'s page`);
            collected = await ctx.collector.fetchItem(offer.url).catch((error) => {
              note = `Its page could not be read again (${error.message.split('\n')[0]}): added from what the search read.`;
              return null;
            });
          }
          item = core.newItem({collected: collected ?? core.collectedFromOffer(offer)}, document.itemMode, document.items);
          item.sourcing = core.sourcingFrom(search.result, offer);
          if (!item.price && offer.price) item.price = offer.price;
        } else if (text(args.url)) {
          call.progress(0, 1, 'Reading the page');
          item = core.newItem({collected: await collect(args.url)}, document.itemMode, document.items);
        } else if (text(args.name)) {
          const width = metres(args.width, 'width');
          const depth = metres(args.depth, 'depth');
          item = core.newItem(
            // A size not given is left out, for the type's own.
            {manual: {name: args.name.trim().slice(0, 200), dimensions: {width, depth, height: metres(args.height, 'height')}, ...(category ? {category} : {})}},
            document.itemMode,
            document.items,
          );
        } else {
          throw new InvalidArguments('Give a url, an offer_id, or a name and its size.');
        }
        if (category && item.category !== category) {
          // Its type said, and its size the type's where the page gave none.
          const {dimensions, estimated} = core.resolveDimensions(category, item.dimensionsEstimated ? {} : item.dimensions);
          Object.assign(item, {category, dimensions, dimensionsEstimated: estimated});
        }
        const price = priceFrom(args, item.price?.currency);
        if (price !== undefined) Object.assign(item, {price, priceSource: price ? 'manual' : null});
        const done = await changeProject(document.id, {kind: 'add', item: {...item, placement}});
        return {...done, ...(note ? {note} : {})};
      },
    },
    {
      name: 'update_item',
      title: 'Change an item',
      description:
        'Changes an item of a project: its name or its price (every copy of the product, as the app does; the price is then the user\'s, kept over a refresh), where it stands (room_id, or x, y in metres, and rotation in degrees), whether it is hidden, its notes. With the app open, the change goes through its window.',
      inputSchema: {
        type: 'object',
        properties: {
          project_id: {type: 'string'},
          item_id: {type: 'string'},
          name: {type: 'string'},
          price: {type: ['number', 'string', 'null']},
          currency: {type: 'string'},
          room_id: {type: 'string'},
          x: {type: 'number'},
          y: {type: 'number'},
          rotation: {type: 'number'},
          hidden: {type: 'boolean'},
          notes: {type: 'string'},
        },
        required: ['project_id', 'item_id'],
        additionalProperties: false,
      },
      annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false},
      async run(args) {
        openProject(args.project_id);
        const at = placementFrom(args);
        const patch = {
          ...(text(args.name) ? {name: args.name} : {}),
          ...(args.price !== undefined ? {price: priceFrom(args)} : {}),
          ...(at ? {placement: at} : finite(args.rotation) ? {placement: {rotation: args.rotation}} : {}),
          ...(typeof args.hidden === 'boolean' ? {hidden: args.hidden} : {}),
          ...(typeof args.notes === 'string' ? {notes: args.notes} : {}),
        };
        if (!Object.keys(patch).length) throw new InvalidArguments('Say what to change.');
        return changeProject(args.project_id, {kind: 'update', itemId: need(args.item_id, 'item_id'), patch});
      },
    },
    {
      name: 'remove_item',
      title: 'Remove an item',
      description: 'Removes one item (one copy of a product) from a project. With the app open, the change goes through its window, where it can be undone by adding it again.',
      inputSchema: {type: 'object', properties: {project_id: {type: 'string'}, item_id: {type: 'string'}}, required: ['project_id', 'item_id'], additionalProperties: false},
      annotations: {readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false},
      async run(args) {
        openProject(args.project_id);
        return changeProject(args.project_id, {kind: 'remove', itemId: need(args.item_id, 'item_id')});
      },
    },

    {
      name: 'compare_projects',
      title: 'Compare two projects',
      description:
        'Switch & check for two projects on the same floor plan: their pieces paired where they are the same kind of thing in much the same place (the ones to switch, and how many are the same in both), the pieces only one has, and what would not fit if the second project\'s pieces were brought into the first, with what would have to move and how far. take_from_project brings pieces over.',
      inputSchema: {type: 'object', properties: {project_id: {type: 'string'}, other_project_id: {type: 'string'}}, required: ['project_id', 'other_project_id'], additionalProperties: false},
      annotations: {readOnlyHint: true, openWorldHint: false},
      async run(args) {
        const other = openProject(args.other_project_id);
        return core.compareProjects(openProject(args.project_id), other);
      },
    },
    {
      name: 'take_from_project',
      title: 'Bring pieces over from another project',
      description:
        'Brings pieces of another project on the same floor plan into this one, where they stand there, each with what stands on or in it (a pot\'s plant), in place of the pieces of this one they are paired with, as switch & check does. Item ids as compare_projects gives them for the other project.',
      inputSchema: {type: 'object', properties: {project_id: {type: 'string'}, other_project_id: {type: 'string'}, item_ids: {type: 'array', items: {type: 'string'}, minItems: 1}}, required: ['project_id', 'other_project_id', 'item_ids'], additionalProperties: false},
      annotations: {readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false},
      async run(args) {
        const other = openProject(args.other_project_id);
        const document = openProject(args.project_id);
        const plan = core.takePlan(document, other, args.item_ids);
        const done = [];
        for (const itemId of plan.remove) done.push(await changeProject(document.id, {kind: 'remove', itemId}));
        for (const item of plan.add) done.push(await changeProject(document.id, {kind: 'add', item}));
        return {removed: plan.remove.length, added: done.filter((d) => d.item).map((d) => d.item), via: done[0]?.via ?? null};
      },
    },

    {
      name: 'list_samples',
      title: 'List the sample projects',
      description: 'The sample projects the app offers to start from: typical places (restaurants, offices, workshops, a station, a park, a family house, a government office), made up and furnished with real products. create_project_from_sample makes one a project.',
      inputSchema: {type: 'object', properties: {}, additionalProperties: false},
      annotations: {readOnlyHint: true, openWorldHint: false},
      async run() {
        const index = ctx.samples.index();
        return {listedOn: index.collectedAt, samples: index.samples.map(({id, title, kind, summary, area, outdoor, rooms, items, total, currency}) => ({id, title, kind, summary, area, outdoor, rooms, items, total, currency}))};
      },
    },
    {
      name: 'create_project_from_sample',
      title: 'Start a project from a sample',
      description: 'Makes a sample (list_samples gives their ids) a project of its own: its plan, its items with ids of their own, its surroundings.',
      inputSchema: {type: 'object', properties: {sample_id: {type: 'string'}, name: {type: 'string'}}, required: ['sample_id'], additionalProperties: false},
      annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false},
      async run(args) {
        const sample = ctx.samples.read(need(args.sample_id, 'sample_id'));
        const input = core.projectFromSample(sample, text(args.name, 120) ?? undefined);
        const document = ctx.projects.create({name: input.name, floorplan: input.floorplan, plan: input.plan, ...input.content});
        return {project_id: document.id, name: document.name, kind: document.itemMode, items: document.items.length, note: ctx.app() ? 'It is on the app\'s project list when the list is next shown.' : undefined};
      },
    },

    // ---- floor plans ----------------------------------------------------------
    {
      name: 'inspect_plan_documents',
      title: 'Inspect plan documents',
      description:
        'Reads an architect\'s PDFs (or a scan or photo of a plan): what each page is (floor plan, revision, electrical, mechanical, other), its title, and the flats it shows. Gives each document an id for derive_floor_plan and read_scanned_plan. Up to 20 files, 100 MB each.',
      inputSchema: {type: 'object', properties: {paths: {type: 'array', items: {type: 'string'}, minItems: 1, maxItems: 20, description: 'Absolute paths on this computer.'}}, required: ['paths'], additionalProperties: false},
      annotations: {readOnlyHint: true, openWorldHint: false},
      async run(args) {
        const paths = (Array.isArray(args.paths) ? args.paths : []).map((entry) => need(entry, 'Each path'));
        for (const file of paths) {
          if (!path.isAbsolute(file)) throw new InvalidArguments(`${file} is not an absolute path.`);
          if (!/\.(pdf|png|jpe?g|tiff?)$/i.test(file)) throw new InvalidArguments(`${path.basename(file)} is not a PDF or a picture.`);
        }
        return {documents: await ctx.planDocuments.addDocuments(paths)};
      },
    },
    {
      name: 'derive_floor_plan',
      title: 'Derive a floor plan',
      description:
        'Derives one flat\'s floor plan from a drawing\'s floor plan page, as the app does: walls by kind, rooms with their areas, doors and windows, fixtures. Revision sheets are read against it, and an electrical or mechanical sheet gives its service layer. Takes a minute or two and reports as it goes. Then create_project_from_plan makes it a project. A scan is read with read_scanned_plan, and traced in the app.',
      inputSchema: {
        type: 'object',
        properties: {
          flat: {type: 'string', description: 'The flat\'s code, as inspect_plan_documents found it on the page.'},
          floor_plan: {type: 'object', properties: {document_id: {type: 'string'}, page: {type: 'integer', minimum: 1}}, required: ['document_id', 'page'], additionalProperties: false},
          revisions: {type: 'array', items: {type: 'object', properties: {document_id: {type: 'string'}, page: {type: 'integer', minimum: 1}}, required: ['document_id', 'page'], additionalProperties: false}},
          service_layers: {
            type: 'array',
            description: 'Electrical or mechanical sheets: the document, its page that lines up with the floor plan, and which page is which layer.',
            items: {
              type: 'object',
              properties: {document_id: {type: 'string'}, base_page: {type: 'integer', minimum: 1}, pages: {type: 'object', additionalProperties: {enum: ['electrical', 'mechanical']}}},
              required: ['document_id', 'base_page', 'pages'],
              additionalProperties: false,
            },
          },
        },
        required: ['flat', 'floor_plan'],
        additionalProperties: false,
      },
      annotations: {readOnlyHint: true, openWorldHint: false},
      async run(args, call) {
        // The tool's steps, each once, as "3 of 9: Reading the walls"; its log lines stay in its log.
        const sender = {
          isDestroyed: () => false,
          send: (_channel, event) => {
            if (event?.event === 'step') call.progress(event.index ?? 0, event.count, event.title ?? event.step);
          },
        };
        const job = await ctx.planDocuments.derive(sender, {
          flat: need(args.flat, 'flat'),
          floorPlan: {document: args.floor_plan?.document_id, page: args.floor_plan?.page},
          revisions: (args.revisions ?? []).map((r) => ({document: r.document_id, page: r.page})),
          trades: (args.service_layers ?? []).map((t) => ({document: t.document_id, basePage: t.base_page, pages: t.pages})),
        });
        derived.set(job.jobId, job);
        const pictures = Object.keys(job.pictures ?? {}).map((file) => ctx.planDocuments.jobPicture(job.jobId, file)).filter(Boolean);
        return {
          job_id: job.jobId,
          flat: job.flat,
          net_area: job.plan?.netLivingArea ?? null,
          rooms: (job.plan?.rooms ?? []).map((room) => ({code: room.code, name: room.englishName || room.name, area: room.statedArea ?? room.calculatedArea, floorFinish: room.floorFinish})),
          walls: job.plan?.walls?.length ?? 0,
          openings: job.plan?.openings?.length ?? 0,
          revisions: job.revisions ?? [],
          warnings: job.warnings ?? [],
          seconds: job.seconds ?? null,
          pictures,
        };
      },
    },
    {
      name: 'create_project_from_plan',
      title: 'Make a derived plan a project',
      description: 'Makes a plan derive_floor_plan derived in this session a new project, with the documents it came from, domestic or industrial.',
      inputSchema: {type: 'object', properties: {job_id: {type: 'string'}, name: {type: 'string'}, kind: {enum: MODES}}, required: ['job_id', 'name', 'kind'], additionalProperties: false},
      annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false},
      async run(args) {
        const job = derived.get(args.job_id);
        if (!job) throw new InvalidArguments('That plan was not derived in this session: derive it again.');
        const document = ctx.planDocuments.commit(args.job_id, {name: need(args.name, 'name').slice(0, 120), plan: job.plan, itemMode: ofMode(args.kind), mediaDir: ctx.mediaDir});
        derived.delete(args.job_id);
        return {project_id: document.id, name: document.name, kind: document.itemMode, note: ctx.app() ? 'It is on the app\'s project list when the list is next shown.' : undefined};
      },
    },
    {
      name: 'read_scanned_plan',
      title: 'Read a scanned plan',
      description:
        'Reads the text on a scanned or photographed plan page on this computer (RapidOCR): the rooms\' labels and areas it finds, the flat, and the scale it suggests. The walls of a scan are traced in the app, by hand.',
      inputSchema: {type: 'object', properties: {document_id: {type: 'string'}, page: {type: 'integer', minimum: 1}}, required: ['document_id', 'page'], additionalProperties: false},
      annotations: {readOnlyHint: true, openWorldHint: false},
      async run(args, call) {
        call.progress(0, 2, 'Preparing the page');
        const prepared = await ctx.planDocuments.prepare(need(args.document_id, 'document_id'), args.page, 'scan');
        try {
          call.progress(1, 2, 'Reading its text');
          const reading = await ctx.planDocuments.read(prepared.prepId, 'local');
          // What it suggests, and the text it read once each, not every box of it.
          return {
            page: args.page,
            image: {width: prepared.image?.width ?? null, height: prepared.image?.height ?? null},
            seconds: reading.seconds,
            flat: reading.flat,
            rooms: (reading.rooms ?? []).map(({code, name, finish, area, terrace}) => ({code, name, finish, area, terrace})),
            scale: reading.scale,
            text: [...new Set((reading.readings ?? []).filter((r) => r.score >= 0.5).map((r) => r.text))].slice(0, 300),
          };
        } finally {
          ctx.planDocuments.dropPrepared(prepared.prepId);
        }
      },
    },

    // ---- vendors and products -------------------------------------------------
    {
      name: 'list_vendors',
      title: 'List vendors',
      description: 'The preferred vendors kept in the app for domestic or industrial projects: websites searched live and imported catalogues, each with its currency and whether its prices include VAT.',
      inputSchema: {type: 'object', properties: {mode: {enum: MODES}}, additionalProperties: false},
      annotations: {readOnlyHint: true, openWorldHint: false},
      async run(args) {
        return {vendors: ctx.vendors.list(ofMode(args.mode)).map(({id, name, kind, mode, url, currency, pricesIncludeVat, vatRate, catalogue, search}) => ({id, name, kind, mode, url, currency, pricesIncludeVat, vatRate, searchKnown: Boolean(search), catalogue: catalogue ? {file: catalogue.file, rows: catalogue.rows, importedAt: catalogue.importedAt} : null}))};
      },
    },
    {
      name: 'add_vendor',
      title: 'Add a vendor',
      description: 'Adds a preferred vendor for every project of a kind: a website by its home page (its search is learnt on its first search), or a catalogue, then imported with import_catalogue.',
      inputSchema: {
        type: 'object',
        properties: {
          name: {type: 'string'},
          kind: {enum: ['website', 'catalogue']},
          mode: {enum: MODES},
          url: {type: 'string'},
          currency: {type: 'string', description: 'ISO code, HUF unless given.'},
          prices_include_vat: {type: 'boolean', description: 'True unless given.'},
          vat_rate: {type: 'number', description: '0.27 unless given.'},
        },
        required: ['name', 'kind', 'mode'],
        additionalProperties: false,
      },
      annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false},
      async run(args) {
        if (args.kind === 'website' && !text(args.url)) throw new InvalidArguments('A website vendor needs its url.');
        return ctx.vendors.save({name: need(args.name, 'name'), kind: args.kind, mode: ofMode(args.mode), url: args.url, currency: args.currency, pricesIncludeVat: args.prices_include_vat, vatRate: args.vat_rate});
      },
    },
    {
      name: 'import_catalogue',
      title: 'Import a vendor\'s catalogue',
      description:
        'Reads a vendor\'s catalogue into rows searched on this computer: a CSV or Excel price list (columns found by their Hungarian, English or German headings), BMEcat XML, or a PDF catalogue (its lines with a part number and a price, each to be checked). Replaces what the vendor had.',
      inputSchema: {type: 'object', properties: {vendor_id: {type: 'string'}, path: {type: 'string', description: 'An absolute path on this computer.'}}, required: ['vendor_id', 'path'], additionalProperties: false},
      annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false},
      async run(args) {
        const vendor = ctx.vendors.get(need(args.vendor_id, 'vendor_id'));
        if (!vendor) throw new InvalidArguments(`There is no vendor ${args.vendor_id}. list_vendors gives their ids.`);
        const file = need(args.path, 'path');
        if (!path.isAbsolute(file)) throw new InvalidArguments('path is an absolute path.');
        if (fs.statSync(file).size > MAX_CATALOGUE_BYTES) throw new InvalidArguments('That file is larger than 100 MB.');
        const catalogue = await ctx.catalogue.importCatalogue(file);
        ctx.vendors.setCatalogue(vendor.id, catalogue);
        return {vendor: vendor.name, format: catalogue.format, rows: catalogue.rows.length, columns: catalogue.columns, warnings: catalogue.warnings, first: catalogue.rows.slice(0, 10)};
      },
    },
    {
      name: 'find_product',
      title: 'Find a product at the vendors',
      description:
        'Looks for one exact model (the maker\'s part number best: "Makita DHP485Z") at the vendors a project ticks (project_id), or those given, or all of a kind\'s. Each website is searched and its best listings read; each catalogue searched here. Offers are matched on brand and part number, then barcode, then name (exact, variant, similar), priced net and gross, and grouped into products, cheapest first on the basis asked. Takes 30 to 120 seconds for websites and reports each vendor as it goes. Each offer has an offer_id for add_item.',
      inputSchema: {
        type: 'object',
        properties: {
          query: {type: 'string'},
          project_id: {type: 'string', description: 'Its vendors, kind and price basis.'},
          mode: {enum: MODES},
          vendor_ids: {type: 'array', items: {type: 'string'}},
          basis: {enum: ['net', 'gross']},
        },
        required: ['query'],
        additionalProperties: false,
      },
      annotations: {readOnlyHint: true, openWorldHint: true},
      async run(args, call) {
        const project = text(args.project_id) ? openProject(args.project_id) : null;
        const mode = ofMode(args.mode) ?? project?.itemMode ?? 'industrial';
        const ids = Array.isArray(args.vendor_ids) ? args.vendor_ids : project?.vendorChoice?.ids ?? null;
        const basis = args.basis ?? project?.vendorChoice?.basis ?? (mode === 'industrial' ? 'net' : 'gross');
        const chosen = ctx.vendors.list(mode).filter((vendor) => !ids || ids.includes(vendor.id));
        if (!chosen.length) throw new InvalidArguments(`No ${mode} vendor to look at: list_vendors gives them.`);
        const states = new Map();
        const result = await ctx.findProduct(
          need(args.query, 'query').slice(0, 200),
          chosen,
          {
            ...ctx.vendorSearch,
            stopped: () => call.signal.aborted,
            onProgress: (p) => {
              if (p.state === 'done' || p.state === 'failed') states.set(p.vendorId, p.state);
              call.progress(states.size, chosen.length, `${p.vendor}: ${p.message}`);
            },
          },
          basis,
        );
        const searchId = `s${searches.size + 1}`;
        const offers = new Map();
        const idOf = new Map();
        let n = 0;
        for (const vendor of result.vendors) {
          for (const offer of vendor.offers) {
            const offerId = `${searchId}:${++n}`;
            offers.set(offerId, offer);
            idOf.set(offer, offerId);
          }
        }
        searches.set(searchId, {result, offers});
        return {
          query: result.query,
          basis,
          vendors: result.vendors.map((vendor) => ({id: vendor.id, name: vendor.name, kind: vendor.kind, status: vendor.status, error: vendor.error, looked: vendor.looked, offers: vendor.offers.map((offer) => offerView(offer, idOf.get(offer)))})),
          products: result.products.map((product) => ({
            name: product.name,
            brand: product.brand,
            mpn: product.mpn,
            match: product.match,
            vendors: product.vendors,
            cheapest: product.cheapest ? {vendor_id: product.cheapest.vendorId, value: product.cheapest.value, currency: product.cheapest.currency} : null,
            spread: product.spread,
            offers: product.offers.map((offer) => idOf.get(offer)),
          })),
        };
      },
    },
    {
      name: 'collect_product',
      title: 'Read a product page',
      description: 'Reads a product page as the app reads a pasted link, in a real browser: its name, price, size (and where each was read from), brand, part number, barcode, stock and photo, and the item type its name reads as.',
      inputSchema: {type: 'object', properties: {url: {type: 'string'}, mode: {enum: MODES}}, required: ['url'], additionalProperties: false},
      annotations: {readOnlyHint: true, openWorldHint: true},
      async run(args, call) {
        call.progress(0, 1, 'Opening the page');
        const collected = await collect(args.url);
        const category = core.classifyItem(collected.name ?? '', ofMode(args.mode) ?? 'domestic', collected.dimensions);
        return {
          name: collected.name,
          price: collected.price,
          dimensions: collected.dimensions,
          dimensionConfidence: collected.dimensionConfidence,
          dimensionEvidence: collected.dimensionEvidence,
          identity: collected.identity ?? null,
          imageUrl: collected.imageUrl,
          imageFile: collected.imageFile ? path.join(ctx.mediaDir, collected.imageFile) : null,
          type: {category, label: core.getCategory(category).label},
          sources: collected.sources,
          url: collected.finalUrl || collected.url,
        };
      },
    },
    {
      name: 'classify_item',
      title: 'Recognise an item type',
      description: 'The item type a product name reads as in a domestic or industrial project, as the app recognises it, and the size it is given when its page gives none.',
      inputSchema: {type: 'object', properties: {name: {type: 'string'}, mode: {enum: MODES}, width: {type: 'number'}, depth: {type: 'number'}}, required: ['name'], additionalProperties: false},
      annotations: {readOnlyHint: true, openWorldHint: false},
      async run(args) {
        const footprint = {...(finite(args.width) ? {width: args.width} : {}), ...(finite(args.depth) ? {depth: args.depth} : {})};
        const category = core.classifyItem(need(args.name, 'name'), ofMode(args.mode) ?? 'domestic', footprint);
        const {dimensions, estimated} = core.resolveDimensions(category, footprint);
        return {category, label: core.getCategory(category).label, dimensions, estimated};
      },
    },
    {
      name: 'parse_price',
      title: 'Read a price',
      description: 'A price as people write it or a shop shows it, as the app reads one: "89 990 Ft", "149.990", "1.299,50", "€12.50".',
      inputSchema: {type: 'object', properties: {text: {type: 'string'}}, required: ['text'], additionalProperties: false},
      annotations: {readOnlyHint: true, openWorldHint: false},
      async run(args) {
        const amount = core.parsePrice(String(args.text ?? ''));
        return amount === undefined ? {amount: null, reading: 'no price'} : {amount, reading: amount === null ? 'empty' : 'price'};
      },
    },

    // ---- 3D and images ---------------------------------------------------------
    {
      name: 'model_from_product_page',
      title: 'Fetch a product\'s 3D model',
      description: 'The 3D model (GLB) a product page publishes of its product, the maker\'s own, as the app looks for one: the page is read, its photo kept, and the model saved beside it in the app\'s media folder. found is false when the page has none.',
      inputSchema: {type: 'object', properties: {url: {type: 'string'}}, required: ['url'], additionalProperties: false},
      annotations: {readOnlyHint: true, openWorldHint: true},
      async run(args, call) {
        call.progress(0, 2, 'Reading the page');
        const collected = await collect(args.url);
        if (!collected.imageFile) return {found: false, reason: 'The page has no photo to keep the model beside.'};
        call.progress(1, 2, 'Looking for its model');
        const model = await ctx.productModels.fromProductPage({url: collected.finalUrl || collected.url, photo: collected.imageFile, mediaDir: ctx.mediaDir, userDataDir: ctx.scraperProfile});
        return model.found ? {found: true, file: path.join(ctx.mediaDir, model.file), publisher: model.publisher, from: model.url, bytes: model.bytes} : {found: false};
      },
    },
    {
      name: 'render_prompt',
      title: 'Render prompts for a room',
      description:
        'The prompts the app asks an image model with for a room of a project (its eight views, a heading each, with the products\' photos as references), or for the whole flat from above without room_id: the room\'s size, finishes, openings, fixtures and every item where it stands.',
      inputSchema: {type: 'object', properties: {project_id: {type: 'string'}, room_id: {type: 'string'}}, required: ['project_id'], additionalProperties: false},
      annotations: {readOnlyHint: true, openWorldHint: false},
      async run(args) {
        return core.renderPrompts(openProject(args.project_id), text(args.room_id));
      },
    },
    {
      name: 'generate_image',
      title: 'Render an image',
      description:
        'Renders a picture with the image model and key set in the app (billed to that key): from a prompt, or from a room of a project (project_id and room_id, and view, 0 to 7, the heading), its products\' photos sent with it. The picture is saved in the app\'s media folder.',
      inputSchema: {
        type: 'object',
        properties: {
          prompt: {type: 'string'},
          project_id: {type: 'string'},
          room_id: {type: 'string'},
          view: {type: 'integer', minimum: 0, maximum: 7},
          aspect_ratio: {enum: ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3']},
        },
        additionalProperties: false,
      },
      annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true},
      async run(args, call) {
        let prompt = text(args.prompt, 20000);
        let references = [];
        if (text(args.project_id)) {
          const set = core.renderPrompts(openProject(args.project_id), text(args.room_id));
          const view = set.prompts[Math.min(set.prompts.length - 1, Math.max(0, args.view ?? 0))];
          prompt = prompt ? `${view.prompt}\n\n${prompt}` : view.prompt;
          references = set.references ?? [];
        }
        if (!prompt) throw new InvalidArguments('Give a prompt, or a project and its room.');
        call.progress(0, 1, 'Rendering');
        const image = await ctx.images.generate({prompt, references, aspectRatio: args.aspect_ratio ?? '16:9'});
        return {
          content: [
            {type: 'image', data: image.data, mimeType: image.mimeType},
            {type: 'text', text: JSON.stringify({file: image.path, model: image.model, usage: image.usage ?? null})},
          ],
        };
      },
    },
  ];

  // The window saves a project once its user has been still for a while, not at each change, so the files a tool reads
  // can be some seconds behind what the window shows. A tool that names a project, or lists them all, first has the open
  // app write what its windows hold of them (a project open nowhere has nothing to write). The app not being there, not
  // answering in time or failing to write is no reason to refuse the tool: it reads the files as they are, and says so.
  const flushOpenProjects = async (projectIds) => {
    const app = ctx.app();
    if (!app) return false;
    try {
      await app.request('project.flush', projectIds ? {projectIds} : {}, 20000);
      return true;
    } catch {
      return false;
    }
  };
  const idsIn = (args) => [...new Set([args?.project_id, args?.other_project_id].map((id) => text(id, 2000)).filter(Boolean))];

  // The app's tools, with the helpers these use; a name offered twice is a mistake to stop at, not a tool to hide.
  const kit = {text, need, finite, metres, ofMode, MODES, InvalidArguments, openProject, changeProject, placementFrom, priceFrom};
  for (const set of sets) {
    for (const tool of set.tools(ctx, kit)) {
      if (tools.some((known) => known.name === tool.name)) throw new Error(`The tool ${tool.name} (tool set ${set.id}) is offered twice.`);
      tools.push(tool);
    }
  }

  return tools.map((tool) => {
    const named = tool.inputSchema?.properties && ('project_id' in tool.inputSchema.properties || 'other_project_id' in tool.inputSchema.properties);
    const all = tool.name === 'list_projects';
    if (!named && !all) return tool;
    return {
      ...tool,
      async run(args, call) {
        const ids = all ? null : idsIn(args);
        const flushed = ids === null || ids.length > 0 ? await flushOpenProjects(ids) : false;
        return tool.run(args, {...call, flushed});
      },
    };
  });
}

module.exports = {createTools, registerToolSet, toolSets};
