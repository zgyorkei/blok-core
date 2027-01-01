/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Where the plan came from: the drawing, what was read off it, what was
 * inferred rather than read, and, stage by stage, how: a picture of each step
 * over the drawing, with what it shows and how its data was derived.
 */

import React, {useEffect, useState} from 'react';
import {Compass, FileText, ImageOff, Info, Layers, Maximize2, X} from 'lucide-react';
import {APARTMENT_DATA} from '../../data/floorplanData';
import {isSamplePlan} from '../../data/startingPlan';
import {PlanStage} from '../../types/floorplan';
import {PageRole, PlanDocumentRef} from '../../types/planDocuments';
import {itemsBridge} from '../../app/itemsBridge';
import {planDocumentOpener} from '../../app/planDocumentsBridge';
import {crossOriginFor} from '../crossOriginFor';

const m2 = (value: number | undefined) => (value === undefined ? '—' : `${value.toFixed(2).replace('.', ',')} m²`);

/** A stage's picture, from the media folder; null where there is none to show. */
function pictureUrl(stage: PlanStage): string | null {
  const bridge = itemsBridge();
  return stage.imageFile && bridge ? bridge.mediaUrl(stage.imageFile) : null;
}

const StagePicture: React.FC<{stage: PlanStage; onOpen: () => void}> = ({stage, onOpen}) => {
  const url = pictureUrl(stage);
  const [failed, setFailed] = useState(false);
  if (!url || failed) {
    return (
      <div className="flex items-center gap-2 p-4 rounded-lg bg-slate-950 border border-dashed border-slate-700 text-[11px] text-slate-500">
        <ImageOff className="w-4 h-4 shrink-0" />
        {!stage.imageFile
          ? 'No picture of this stage: the plan the app ships carries none, since they show the architect’s drawing.'
          : !window.desktop
            ? 'The picture is kept in the desktop app’s media folder.'
            : 'The picture is not on this machine: it stays with the projects derived here.'}
      </div>
    );
  }
  return (
    <button
      onClick={onOpen}
      className="group relative block w-full rounded-lg overflow-hidden border border-slate-700 bg-white cursor-zoom-in"
      title="Open it full size"
    >
      <img src={url} alt={stage.title} crossOrigin={crossOriginFor(url)} className="w-full max-h-[34rem] object-contain" onError={() => setFailed(true)} data-testid="stage-image" />
      <span className="absolute top-2 right-2 flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900/80 text-[10px] text-slate-200 opacity-0 group-hover:opacity-100 transition-opacity">
        <Maximize2 className="w-3 h-3" /> Full size
      </span>
    </button>
  );
};

/** One stage picture at its own size, over everything, until closed. */
const Lightbox: React.FC<{stage: PlanStage; onClose: () => void}> = ({stage, onClose}) => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const url = pictureUrl(stage);
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/90 flex flex-col" role="dialog" aria-label={stage.title} data-testid="stage-lightbox">
      <div className="flex items-center justify-between px-4 py-2 border-b border-slate-800 text-sm text-slate-200">
        <span>
          <span className="font-mono text-slate-500 mr-2">Stage {stage.order}</span>
          {stage.title}
        </span>
        <button onClick={onClose} className="p-1.5 rounded-md hover:bg-slate-800" title="Close (Esc)">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 overflow-auto p-4" onClick={onClose}>
        {url && <img src={url} alt={stage.title} crossOrigin={crossOriginFor(url)} className="mx-auto max-w-none bg-white" onClick={(event) => event.stopPropagation()} />}
      </div>
    </div>
  );
};

const Stages: React.FC<{stages: PlanStage[]}> = ({stages}) => {
  const [open, setOpen] = useState<PlanStage | null>(null);
  return (
    <section className="space-y-4" data-testid="plan-stages">
      <div>
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Layers className="w-4 h-4 text-sky-400" /> How the plan was derived
        </div>
        <p className="text-xs text-slate-400 mt-1 leading-relaxed">
          Each step the tool took, in order, as it recorded it: a picture of the step drawn over the drawing, what the picture
          shows, and what was derived at that step and how. The figures are that run&apos;s own.
        </p>
        <div className="flex flex-wrap gap-1.5 mt-2">
          {stages.map((stage) => (
            <a
              key={stage.id}
              href={`#stage-${stage.id}`}
              className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-[11px] text-slate-300 hover:text-white hover:border-slate-600"
            >
              {stage.order}. {stage.title}
            </a>
          ))}
        </div>
      </div>

      {stages.map((stage) => (
        <article
          key={stage.id}
          id={`stage-${stage.id}`}
          data-stage={stage.id}
          className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3 scroll-mt-4"
        >
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-sky-950 border border-sky-800 text-sky-200 text-[11px] font-mono flex items-center justify-center">
              {stage.order}
            </span>
            {stage.title}
          </h2>
          <StagePicture stage={stage} onOpen={() => setOpen(stage)} />
          <div className="grid md:grid-cols-2 gap-4 text-xs leading-relaxed">
            <div>
              <div className="text-[10px] font-mono uppercase text-slate-500 mb-1">What the picture shows</div>
              <p className="text-slate-300">{stage.shows}</p>
            </div>
            <div>
              <div className="text-[10px] font-mono uppercase text-slate-500 mb-1">What was derived, and how</div>
              <p className="text-slate-300">{stage.derived}</p>
            </div>
          </div>
          {stage.figures.length > 0 && (
            <table className="w-full text-[11px]">
              <tbody>
                {stage.figures.map((figure, index) => (
                  <tr key={index} className="border-t border-slate-800">
                    <td className="py-1 pr-3 text-slate-400 align-top whitespace-nowrap">{figure.label}</td>
                    <td className="py-1 text-slate-200 font-mono">{figure.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </article>
      ))}
      {open && <Lightbox stage={open} onClose={() => setOpen(null)} />}
    </section>
  );
};

const ROLE_NAMES: Record<PageRole, string> = {
  floorPlan: 'the floor plan sheet',
  revision: 'a revised sheet',
  electrical: 'the electrical sheet',
  mechanical: 'the mechanical sheet',
  unused: 'not used',
};

/** The plan documents kept with the project, each to open in the system's PDF viewer. */
const PlanDocuments: React.FC<{projectId: string; documents: PlanDocumentRef[]}> = ({projectId, documents}) => {
  const [failure, setFailure] = useState<string | null>(null);
  const openDocument = planDocumentOpener();
  return (
    <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2" data-testid="plan-documents-kept">
      <div className="flex items-center gap-2 text-sm font-bold text-white">
        <FileText className="w-4 h-4 text-sky-400" /> The plan documents it was derived from
      </div>
      <p className="text-[11px] text-slate-400">Kept with the project, and in its export, so it can be derived again from them.</p>
      <ul className="space-y-1.5">
        {documents.map((doc) => (
          <li key={doc.file} className="flex items-center gap-2 text-xs">
            <span className="text-slate-200 truncate">{doc.name}</span>
            <span className="text-[10px] font-mono text-slate-500 shrink-0">{(doc.bytes / 1024 / 1024).toFixed(1)} MB</span>
            <span className="text-[11px] text-slate-400 truncate">
              {doc.pages.map((p) => `page ${p.page}${p.title ? ` (${p.title})` : ''}: ${ROLE_NAMES[p.role]}`).join(' · ')}
            </span>
            {openDocument && (
              <button
                onClick={() => { void openDocument(projectId, doc.file).catch((error: unknown) => setFailure(error instanceof Error ? error.message : String(error))); }}
                className="ml-auto shrink-0 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200"
              >
                Open
              </button>
            )}
          </li>
        ))}
      </ul>
      {failure && <p className="text-[11px] text-rose-300">{failure.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}</p>}
    </div>
  );
};

/** A plan no drawing stands behind, the shipped sample above all: nothing to interpret, so say so. */
const NoDrawing: React.FC = () => {
  const plan = APARTMENT_DATA;
  const sample = isSamplePlan(plan);
  return (
    <div className="w-full h-full bg-slate-950 p-6 overflow-y-auto text-slate-300" data-testid="derived-plan-source">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="pb-4 border-b border-slate-800">
          <span className="font-mono text-xs font-semibold text-amber-300 bg-amber-950/60 px-2 py-0.5 rounded border border-amber-900/60">
            {sample ? 'SAMPLE PLAN' : 'NO DRAWING RECORDED'}
          </span>
          <h1 className="text-2xl font-bold text-white mt-2">{plan.apartmentCode}</h1>
          <p className="text-xs text-slate-400 mt-1">{plan.unitTitle}</p>
        </div>

        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2 text-xs text-slate-400 leading-relaxed">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Info className="w-4 h-4 text-amber-300" /> {sample ? 'A made-up flat' : 'Where this plan came from is not recorded'}
          </div>
          {sample ? (
            <p>
              The app ships this flat so there is something to try every view on. No architect&apos;s drawing stands
              behind it, so there is nothing here to interpret: its rooms, walls, doors and windows were laid out by
              hand, and its areas are measured from its outlines.
            </p>
          ) : (
            <p>This plan does not say which drawing it was derived from.</p>
          )}
          <p>
            For a plan of your own flat, go back to the projects and choose <strong className="text-slate-200">New
            project from plan documents</strong>: add the architect&apos;s PDFs, and the plan is derived from them on this
            computer. The drawing, what was read off it and what was inferred then show here.
          </p>
        </div>

        <table className="w-full text-xs">
          <thead>
            <tr className="text-[10px] font-mono uppercase text-slate-500 text-right">
              <th className="text-left font-normal pb-1">Room</th>
              <th className="font-normal">Finish</th>
              <th className="font-normal">Area</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {plan.rooms.map((room) => (
              <tr key={room.id} className="border-t border-slate-800 text-right">
                <td className="text-left py-1 font-sans">
                  <span className="text-slate-500 font-mono">{room.code}</span> {room.name}
                </td>
                <td className="font-sans text-slate-400">{room.floorFinish}</td>
                <td>{m2(room.calculatedArea)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const DerivedPlanSource: React.FC<{projectId?: string; documents?: PlanDocumentRef[]}> = ({projectId, documents}) => {
  const plan = APARTMENT_DATA;
  const source = plan.source;
  if (!source) return <NoDrawing />;
  const walls = plan.walls.filter((wall) => wall.type !== 'balcony_parapet');
  const byMaterial = walls.reduce<Record<string, number>>((counts, wall) => {
    const key = wall.material ?? 'wall';
    counts[key] = (counts[key] ?? 0) + 1;
    return counts;
  }, {});
  const trades = Object.entries(plan.services ?? {});

  return (
    <div className="w-full h-full bg-slate-950 p-6 overflow-y-auto text-slate-300" data-testid="derived-plan-source">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="pb-4 border-b border-slate-800">
          <span className="font-mono text-xs font-semibold text-sky-300 bg-sky-950/80 px-2 py-0.5 rounded border border-sky-900/60">
            DERIVED FROM A DRAWING
          </span>
          <h1 className="text-2xl font-bold text-white mt-2">{plan.apartmentCode}</h1>
          <p className="text-xs text-slate-400 mt-1">{plan.unitTitle}</p>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
          {[
            ['Drawing', source?.sheet ?? '—'],
            ['Scale', source?.scale ?? '—'],
            ['Floor level', source?.floorLevel !== undefined ? `+${source.floorLevel.toFixed(2).replace('.', ',')} m` : '—'],
            ['North', source?.northBearing !== undefined ? `top of the plan faces ${source.northBearing}°` : '—'],
          ].map(([label, value]) => (
            <div key={label} className="p-3 rounded-lg bg-slate-900 border border-slate-800">
              <div className="text-[10px] font-mono uppercase text-slate-500">{label}</div>
              <div className="text-slate-100 mt-0.5 break-words">{value}</div>
            </div>
          ))}
        </div>

        {projectId && documents && documents.length > 0 && <PlanDocuments projectId={projectId} documents={documents} />}

        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <FileText className="w-4 h-4 text-sky-400" /> What was read off the drawing
          </div>
          <ul className="text-xs text-slate-400 leading-relaxed list-disc pl-5 space-y-1">
            <li>
              <strong className="text-slate-200">{plan.rooms.length} rooms</strong>, each with the code, name, floor finish and
              area its label prints, and an outline traced from the walls around the label.
            </li>
            <li>
              <strong className="text-slate-200">{walls.length} wall segments</strong>, from the cut outlines:{' '}
              {Object.entries(byMaterial)
                .map(([material, count]) => `${count} ${material}`)
                .join(', ')}
              . Concrete is the solid fill; anything 16 cm thick or less is taken as a partition.
            </li>
            <li>
              <strong className="text-slate-200">{plan.openings.length} openings</strong>, sized from their door and window
              tags: width, height and sill as the schedule codes give them.
            </li>
            <li>
              <strong className="text-slate-200">{plan.appliances.length} fixtures</strong> in the kitchen and the wet rooms, by
              size and by what the drawing marks in them: an M for a washing machine, a bowl for a basin or a WC.
            </li>
            <li>
              <strong className="text-slate-200">{plan.dimensions.length} dimension strings</strong>, each kept only where its
              figure agrees with its drawn length; the Dimension Audit checks every one.
            </li>
            {trades.map(([kind, layer]) => (
              <li key={kind}>
                <strong className="text-slate-200">The {kind} sheet</strong> ({layer.sheet}): {layer.paths.length} paths and{' '}
                {layer.labels.length} labels, shown as a layer of the 2D plan.
              </li>
            ))}
          </ul>
        </div>

        <table className="w-full text-xs">
          <thead>
            <tr className="text-[10px] font-mono uppercase text-slate-500 text-right">
              <th className="text-left font-normal pb-1">Room</th>
              <th className="font-normal">Finish</th>
              <th className="font-normal">Drawing says</th>
              <th className="font-normal">Outline measures</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {plan.rooms.map((room) => (
              <tr key={room.id} className="border-t border-slate-800 text-right">
                <td className="text-left py-1 font-sans">
                  <span className="text-slate-500 font-mono">{room.code}</span> {room.name}{' '}
                  <span className="text-slate-500">({room.englishName})</span>
                </td>
                <td className="font-sans text-slate-400">{room.floorFinish}</td>
                <td>{m2(room.statedArea)}</td>
                <td>{m2(room.calculatedArea)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="p-4 rounded-xl bg-amber-950/20 border border-amber-900/50 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-200">
            <Info className="w-4 h-4" /> Inferred rather than read
          </div>
          <ul className="text-xs text-slate-400 leading-relaxed list-disc pl-5 space-y-1">
            <li>Rooms that share one open space, with no line between them on the drawing, are split so each gets the area its label prints.</li>
            <li>The terrace is the balcony slab beside the flat, closed off at the dividers to the neighbours; its balustrade is every side not along the building.</li>
            <li>Ceiling heights are not on a floor plan; {plan.ceilingHeight.toFixed(2)} m is assumed until set.</li>
            <li>Hatch patterns are not read: the geometry is the drawing&apos;s own outlines, to the centimetre.</li>
          </ul>
        </div>

        {source?.stages && source.stages.length > 0 && <Stages stages={source.stages} />}

        <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
          <Compass className="w-3.5 h-3.5" /> Derived {source?.derivedAt ? new Date(source.derivedAt).toLocaleString() : ''}.
        </p>
      </div>
    </div>
  );
};
