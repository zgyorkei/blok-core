/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * What an app adds to the workspace's views: its own parts of a project (a
 * fitted kitchen, doors, lamps, a garden), drawn and offered where the views
 * leave room for them. The app registers each extension once at start, before
 * the first render; the views know no part of their own.
 *
 * Most slots render an app component; the plan's fixtures and the 3D scenes
 * take data, as the views draw those themselves.
 */

import {useMemo} from 'react';
import type {ComponentType, ReactNode} from 'react';
import type {BlenderSceneInput} from '../blender/builder';
import type {UseFlooringResult} from '../hooks/useFlooring';
import type {UseItemsResult} from '../hooks/useItems';
import type {PlaceState} from '../hooks/usePlace';
import type {ScenePart} from '../../three/sceneParts';
import type {CeilingHeights} from '../../types/ceilings';
import type {Appliance, FloorPlanModel} from '../../types/floorplan';
import type {Item, ItemMode, ReportRequest} from '../../types/items';
import type {McpApplyAnswer} from '../../types/bridge';
import type {ProjectDocument} from '../../types/project';
import type {Surroundings} from '../../types/surroundings';
import type {Balustrade} from '../../types/terrace';

/** What a stage of the open project starts from. */
export interface WorkspaceStageInput {
  project: ProjectDocument;
  /** The plan at its phase: as drawn ('plan'), or with the walls as changed here ('walls'). */
  plan: FloorPlanModel;
  ceilings: CeilingHeights;
  registry: UseItemsResult;
  itemMode: ItemMode;
  surroundings: Surroundings;
  balustrade: Balustrade;
  /** Another project's pieces are shown beside these: the plan is looked at, not changed. */
  comparing: boolean;
  /** Opens a view tab by its id. */
  openTab: (id: string) => void;
}

export interface WorkspaceStageResult<V = unknown> {
  /** What its Provider passes down. */
  value: V;
  /** The plan with its own change laid over, for the stages after. */
  plan?: FloorPlanModel;
  /** Its fields of the project's content, saved with the rest. */
  content?: Record<string, unknown>;
  /**
   * Takes some of its `content` fields as another program set them (a phone's lamps, through the relay and the bridge's
   * `project.apply`): given only its own fields, each as the project's file keeps it, it sets its state to them at once (a
   * state setter, not later), so they are shown and saved with the rest. It throws, with a sentence for that program, on a
   * value it cannot take. A stage without it takes none: such a request is refused whole.
   */
  take?: (fields: Record<string, unknown>) => void;
  /** Where the building is, for the sun; the first stage's that gives one. */
  place?: PlaceState;
}

/** An app part's state in the open project: kept by `use`, passed down by `Provider`. */
export interface WorkspaceStage<V = unknown> {
  phase: 'plan' | 'walls';
  use: (input: WorkspaceStageInput) => WorkspaceStageResult<V>;
  Provider?: ComponentType<{value: V; children?: ReactNode}>;
}

/** A stage with its own value type, as a registration takes it. */
export function workspaceStage<V>(stage: WorkspaceStage<V>): WorkspaceStage {
  return stage as unknown as WorkspaceStage;
}

/** What the workspace's tabs, panels and buttons are given. */
export interface WorkspaceContext {
  project: ProjectDocument;
  registry: UseItemsResult;
  itemMode: ItemMode;
  /** The pieces shown: this project's, or while comparing, those chosen of both. */
  items: Item[];
  /** Another project's pieces are shown beside these: the plan is looked at, not changed. */
  comparing: boolean;
  flooring: UseFlooringResult;
  balustrade: Balustrade;
  ceilings: CeilingHeights;
  surroundings: Surroundings;
  onSurroundingsChange: (next: Surroundings) => void;
  /** The plan with every stage's change and the walls as changed here. */
  plan: FloorPlanModel;
  /** Opens a view tab by its id. */
  openTab: (id: string) => void;
  /**
   * The id of the room selected on the plan, or null when none is: the workspace's one selection, which the plan, the 3D
   * view, the Room Inspector and the items panel show and set, heard here whichever of them set it.
   */
  selectedRoom: string | null;
  /**
   * Selects a room by its id, as a press on it on the plan does, or none with null; an id the open plan has no room of
   * selects none (`roomToSelect`). The same function from render to render.
   */
  selectRoom: (id: string | null) => void;
}

/**
 * The room `selectRoom` selects: the plan's room of that id, or null for null or for an id the plan has no room of, so the
 * selection is cleared rather than left on a room that is not there.
 */
export function roomToSelect<R extends {id: string}>(rooms: readonly R[], id: string | null): R | null {
  return id === null ? null : (rooms.find((room) => room.id === id) ?? null);
}

/** A view beside the plan and the 3D view, with its button after theirs. */
export interface WorkspaceTab {
  id: string;
  label: string;
  icon: ComponentType<{className?: string}>;
  /** Whether this project offers it; always when not given. */
  when?: (context: WorkspaceContext) => boolean;
  /** Offered while comparing, as the 3D view is. */
  whileComparing?: boolean;
  Panel: ComponentType<WorkspaceContext>;
}

/** A side panel, with its button after the items panel's. */
export interface WorkspacePanel {
  id: string;
  label: string;
  icon: ComponentType<{className?: string}>;
  /** The classes its button takes while it is open. */
  accent: string;
  testId?: string;
  /** Whether this project offers it; always when not given. */
  when?: (context: WorkspaceContext) => boolean;
  Panel: ComponentType<WorkspaceContext>;
}

export interface WorkspaceToolbarButton {
  id: string;
  Button: ComponentType<WorkspaceContext>;
}

/** A dialog the app's part opens itself (its own context says when). */
export interface WorkspaceDialog {
  id: string;
  Dialog: ComponentType;
}

/**
 * Where on the selected piece's card a section sits: 'care' after its
 * replacements, 'model' at the foot of its 3D model card, 'afterModel' right
 * after that card.
 */
export type ItemCardPlace = 'care' | 'model' | 'afterModel';

export interface ItemCardSectionProps {
  item: Item;
  /** How many pieces are selected, this one among them. */
  selectedCount: number;
  /** The design's model is being built again ('model' only). */
  building: boolean;
}

export interface ItemCardSection {
  id: string;
  place: ItemCardPlace;
  Section: ComponentType<ItemCardSectionProps>;
}

export interface ItemsPanelCardProps {
  registry: UseItemsResult;
  /** Shows a notice in the panel, in place of any error. */
  notify: (message: string) => void;
}

/** A card at the head of the items panel's list, after the item list's own. */
export interface ItemsPanelCard {
  id: string;
  Card: ComponentType<ItemsPanelCardProps>;
}

/** A card in a room's inspector, after the balustrade's. */
export interface InspectorCard {
  id: string;
  Card: ComponentType<{roomId: string}>;
}

/** How the plan draws one of its fixtures, where an app part stands for it. */
export interface PlanFixtureLook {
  /** What a small one is, marked on it. */
  kind?: 'hob' | 'sink' | 'fridge';
  /** Its fill, nearly opaque; the room's colour, faint, when not given. */
  fill?: string;
  /** The colour its kind is marked in; the room's colour when not given. */
  mark?: string;
  /** Data attributes on its group. */
  attributes?: Record<`data-${string}`, string>;
  /** What a press on it does, and the title it then shows. */
  open?: {title: string; run: () => void};
}

export type PlanFixtureLookup = (fixture: Appliance) => PlanFixtureLook | null;

/** What an app part adds to the 3D views. */
export interface WorkspaceScene {
  /** Parts the flat's views draw. */
  parts?: readonly ScenePart[];
  /** Parts a room's own view draws (the visualiser's). */
  roomParts?: readonly ScenePart[];
  /** Its fields of a Blender still's input. */
  blender?: Partial<BlenderSceneInput>;
}

/** What the project list gives a section of it. */
export interface ProjectListContext {
  /** What an action runs on: 'list', a project's id, or null when none runs. */
  busy: string | null;
  /** Runs an action, shows the notice it returns or its error, and reads the list again. */
  act: (target: string, action: () => Promise<string | null | void>) => Promise<void>;
  /** Opens a document of a kind (blok-core/projects/kinds) as `load` reads it; on an error the list is read again. */
  open: (target: string, kind: string, load: () => Promise<unknown>) => Promise<void>;
  deleteGoesToTrash: boolean;
  /** Shows a report for the developers; absent where none can be made. */
  report?: (request: ReportRequest) => void;
  /** How many projects the list holds; null while it is read. */
  projectCount: number | null;
}

/** An app's own part of the project list. */
export interface ProjectListSection {
  /** A tile among the ways into a new project. */
  tile?: ReactNode;
  /** Cards after the projects'. */
  cards?: ReactNode;
  /** Drawn over the list; `covered` while a dialog covers it. */
  overlay?: (covered: boolean) => ReactNode;
  /** Its dialog, when open. */
  dialog?: ReactNode;
  /** Whether that dialog covers the list. */
  covering?: boolean;
  /** Reads its own entries again, with the list. */
  refresh?: () => Promise<void>;
}

export interface WorkspaceExtension {
  id: string;
  stage?: WorkspaceStage;
  tabs?: readonly WorkspaceTab[];
  panels?: readonly WorkspacePanel[];
  toolbarButtons?: readonly WorkspaceToolbarButton[];
  dialogs?: readonly WorkspaceDialog[];
  itemCardSections?: readonly ItemCardSection[];
  itemsPanelCards?: readonly ItemsPanelCard[];
  inspectorCards?: readonly InspectorCard[];
  /** A hook: how the plan draws the fixtures this part stands for. */
  usePlanFixtures?: () => PlanFixtureLookup;
  /** A hook: what this part adds to the 3D views; the same object while it is unchanged. */
  useScene?: () => WorkspaceScene;
  /** A hook: this part's section of the project list, or null where it has none. */
  useProjectList?: (context: ProjectListContext) => ProjectListSection | null;
  /** Builds a designed piece's model again from its version; null where it cannot be. */
  rebuildDesign?: () => ((id: string, version: number) => Promise<unknown>) | null;
}

const extensions = new Map<string, WorkspaceExtension>();

/** Registers an extension; a second registration of an id replaces the first. */
export function registerWorkspaceExtension(extension: WorkspaceExtension): void {
  extensions.set(extension.id, extension);
}

/** The extensions registered, in the order they were registered. */
export function workspaceExtensions(): WorkspaceExtension[] {
  return [...extensions.values()];
}

const every = <T>(pick: (extension: WorkspaceExtension) => readonly T[] | undefined): T[] =>
  workspaceExtensions().flatMap((extension) => pick(extension) ?? []);

/** The stages, of one phase or all, each with its extension's id. */
export function workspaceStages(phase?: WorkspaceStage['phase']): Array<WorkspaceStage & {id: string}> {
  return workspaceExtensions().flatMap(({id, stage}) => (stage && (!phase || stage.phase === phase) ? [{...stage, id}] : []));
}

/** One stage's share of the fields another program sets: its `take`, and only its own fields. */
export interface StageTake {
  id: string;
  take: (fields: Record<string, unknown>) => void;
  fields: Record<string, unknown>;
}

/**
 * Hands each field another program sets (the bridge's `project.apply`) to the stage whose `content` has it, as the stages
 * ran this render. Nothing is taken unless every field is: the fields must be a plain object of one field or more, each
 * kept by a stage that gives `take`; else it throws, naming the field. An item's change is not a field here: it goes
 * through `project.change`, which keeps the item rules.
 */
export function stageTakes(runs: ReadonlyArray<{id: string; result: WorkspaceStageResult}>, fields: unknown): StageTake[] {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new Error('The fields to set must be an object of field names and values.');
  const names = Object.keys(fields);
  if (!names.length) throw new Error('No field to set was given.');
  const byStage = new Map<string, StageTake>();
  for (const name of names) {
    const value = (fields as Record<string, unknown>)[name];
    if (value === undefined) throw new Error(`The field ${name} has no value.`);
    const run = runs.find(({result}) => result.content && Object.prototype.hasOwnProperty.call(result.content, name));
    if (!run) {
      if (name === 'items') throw new Error('The items are not set as a field: change an item through project.change.');
      throw new Error(`This window keeps no field ${name}.`);
    }
    const {take} = run.result;
    if (!take) throw new Error(`This window's ${run.id} part does not take its field ${name} from another program.`);
    const share = byStage.get(run.id) ?? {id: run.id, take, fields: {}};
    share.fields[name] = value;
    byStage.set(run.id, share);
  }
  return [...byStage.values()];
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * Another program's fields applied in the open window, as the workspace does for the bridge's `project.apply`: handed to
 * the stages (`stageTakes`: refused whole when one is not kept or not taken), then, once the render that shows them is
 * committed (`committed`, so the autosave has the new content), saved (`save`, the autosave's flush). The answer names the
 * fields taken and saved. Where a part's `take` throws, the parts before it keep what they took, which is saved, and the
 * error names those fields.
 */
export async function applyStageFields(
  runs: ReadonlyArray<{id: string; result: WorkspaceStageResult}>,
  fields: unknown,
  o: {committed: () => Promise<void>; save: () => Promise<void>},
): Promise<McpApplyAnswer> {
  let shares: StageTake[];
  try {
    shares = stageTakes(runs, fields);
  } catch (error) {
    return {ok: false, error: messageOf(error)};
  }
  const taken: string[] = [];
  let refused: string | null = null;
  for (const share of shares) {
    try {
      share.take(share.fields);
    } catch (error) {
      refused = messageOf(error);
      break;
    }
    taken.push(...Object.keys(share.fields));
  }
  if (!taken.length) return {ok: false, error: refused ?? 'No field was taken.'};
  try {
    await o.committed();
    await o.save();
  } catch (error) {
    return {ok: false, error: `The window took ${taken.join(', ')} but could not save the project: ${messageOf(error)}`};
  }
  return refused === null ? {ok: true, fields: taken} : {ok: false, error: `${refused} (taken and saved before it: ${taken.join(', ')})`};
}

export const workspaceTabs = (): WorkspaceTab[] => every((extension) => extension.tabs);
export const workspacePanels = (): WorkspacePanel[] => every((extension) => extension.panels);
export const workspaceToolbarButtons = (): WorkspaceToolbarButton[] => every((extension) => extension.toolbarButtons);
export const workspaceDialogs = (): WorkspaceDialog[] => every((extension) => extension.dialogs);
export const itemsPanelCards = (): ItemsPanelCard[] => every((extension) => extension.itemsPanelCards);
export const inspectorCards = (): InspectorCard[] => every((extension) => extension.inspectorCards);

/** The item card's sections at one place. */
export function itemCardSections(place: ItemCardPlace): ItemCardSection[] {
  return every((extension) => extension.itemCardSections).filter((section) => section.place === place);
}

/** The first way registered to build a design's model again, or null. */
export function designRebuilder(): ((id: string, version: number) => Promise<unknown>) | null {
  for (const extension of workspaceExtensions()) {
    const rebuild = extension.rebuildDesign?.();
    if (rebuild) return rebuild;
  }
  return null;
}

// The hooks below call each extension's own hook in registration order; the list is fixed before the first render.

const NO_LOOK: PlanFixtureLookup = () => null;

/** How the plan draws a fixture: the first extension's look for it, or null. */
export function usePlanFixtureLook(): PlanFixtureLookup {
  const lookups = workspaceExtensions().flatMap((extension) => (extension.usePlanFixtures ? [extension.usePlanFixtures()] : []));
  return useMemo(
    () => (lookups.length ? (fixture) => lookups.reduce<PlanFixtureLook | null>((look, lookup) => look ?? lookup(fixture), null) : NO_LOOK),
    lookups,
  );
}

/** Every extension's additions to the 3D views, each field the same while its parts are unchanged. */
export function useWorkspaceScene(): Required<WorkspaceScene> {
  const scenes = workspaceExtensions().flatMap((extension) => (extension.useScene ? [extension.useScene()] : []));
  const parts = scenes.map((scene) => scene.parts);
  const roomParts = scenes.map((scene) => scene.roomParts);
  const blender = scenes.map((scene) => scene.blender);
  return {
    parts: useMemo(() => parts.flatMap((list) => list ?? []), parts),
    roomParts: useMemo(() => roomParts.flatMap((list) => list ?? []), roomParts),
    blender: useMemo(() => Object.assign({}, ...blender) as Partial<BlenderSceneInput>, blender),
  };
}

/** The project list's sections, each with its extension's id. */
export function useProjectListSections(context: ProjectListContext): Array<{id: string; section: ProjectListSection}> {
  return workspaceExtensions().flatMap(({id, useProjectList}) => {
    const section = useProjectList?.(context);
    return section ? [{id, section}] : [];
  });
}
