/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {describe, expect, it} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import type {ScenePart} from '../../three/sceneParts';
import type {Appliance} from '../../types/floorplan';
import type {Item} from '../../types/items';
import {
  designRebuilder,
  inspectorCards,
  itemCardSections,
  registerWorkspaceExtension,
  useProjectListSections,
  usePlanFixtureLook,
  useWorkspaceScene,
  workspaceExtensions,
  workspaceStage,
  workspaceStages,
  workspaceTabs,
  workspaceToolbarButtons,
  type ProjectListContext,
  type WorkspaceContext,
  type WorkspaceStageInput,
} from './extensions';

/** Sample parts an app might add: a garden shed, with its tools and a potting bench. */
const Icon = () => createElement('i');
const shedPart: ScenePart = {layer: 'fixtures', build: () => null, covers: ['bench']};
const rebuilt: string[] = [];

registerWorkspaceExtension({
  id: 'shed',
  tabs: [{id: 'tools', label: 'Tools', icon: Icon, when: ({itemMode}) => itemMode === 'domestic', Panel: () => createElement('p', null, 'Spade')}],
  toolbarButtons: [{id: 'lock', Button: () => createElement('button', null, 'Lock the shed')}],
  itemCardSections: [
    {id: 'oil', place: 'care', Section: ({item}) => createElement('p', null, `Oil ${item.name}`)},
    {id: 'sketch', place: 'afterModel', Section: ({item, selectedCount}) => (selectedCount > 1 ? null : createElement('p', null, `Sketch of ${item.name}`))},
  ],
  stage: workspaceStage<{tools: number}>({phase: 'walls', use: () => ({value: {tools: 3}, content: {shed: {tools: 3}}})}),
  usePlanFixtures: () => (fixture) => (fixture.id === 'bench' ? {kind: 'sink', fill: '#8b5a2b', attributes: {'data-shed': 'bench'}} : null),
  useScene: () => ({parts: [shedPart], blender: {frame: undefined}}),
  useProjectList: ({busy}) => ({tile: createElement('button', {disabled: busy !== null}, 'New shed'), covering: false}),
  rebuildDesign: () => (id, version) => Promise.resolve(rebuilt.push(`${id}@${version}`)),
});
registerWorkspaceExtension({id: 'bench', inspectorCards: [{id: 'bench-card', Card: ({roomId}) => createElement('p', null, `Bench in ${roomId}`)}]});

const item = {id: 'rake', name: 'Rake'} as Item;
const bench = {id: 'bench', name: 'Potting bench'} as Appliance;

describe('workspace extensions registry (the contract an app fills)', () => {
  it('lists extensions in the order registered, and a second registration replaces the first in place', () => {
    expect(workspaceExtensions().map((extension) => extension.id)).toEqual(['shed', 'bench']);
    registerWorkspaceExtension({...workspaceExtensions()[0], toolbarButtons: []});
    expect(workspaceExtensions().map((extension) => extension.id)).toEqual(['shed', 'bench']);
    expect(workspaceToolbarButtons()).toEqual([]);
    registerWorkspaceExtension({...workspaceExtensions()[0], toolbarButtons: [{id: 'lock', Button: () => createElement('button', null, 'Lock the shed')}]});
    expect(renderToStaticMarkup(createElement(workspaceToolbarButtons()[0].Button, {} as never))).toBe('<button>Lock the shed</button>');
  });

  it('flattens each slot, a tab offered only where it says', () => {
    const [tab] = workspaceTabs();
    expect(tab.label).toBe('Tools');
    expect(tab.when?.({itemMode: 'industrial'} as never)).toBe(false);
    expect(inspectorCards().map((card) => renderToStaticMarkup(createElement(card.Card, {roomId: 'garden'})))).toEqual(['<p>Bench in garden</p>']);
  });

  it('gives the item card the sections of one place, each told how many pieces are picked', () => {
    expect(itemCardSections('care').map((section) => section.id)).toEqual(['oil']);
    expect(itemCardSections('model')).toEqual([]);
    const [sketch] = itemCardSections('afterModel');
    expect(renderToStaticMarkup(createElement(sketch.Section, {item, selectedCount: 1, building: false}))).toBe('<p>Sketch of Rake</p>');
    expect(renderToStaticMarkup(createElement(sketch.Section, {item, selectedCount: 2, building: false}))).toBe('');
  });

  it('keeps the stages by phase, and the first way to build a design again', async () => {
    expect(workspaceStages('walls').map((stage) => stage.id)).toEqual(['shed']);
    expect(workspaceStages('plan')).toEqual([]);
    await designRebuilder()?.('table', 2);
    expect(rebuilt).toEqual(['table@2']);
  });

  it('merges the hooks: the fixture looks, the scene and the project list', () => {
    const seen: unknown[] = [];
    const context = {busy: null, deleteGoesToTrash: true, projectCount: 0} as unknown as ProjectListContext;
    const Probe = () => {
      const look = usePlanFixtureLook();
      const scene = useWorkspaceScene();
      seen.push(look(bench), look({...bench, id: 'door'}), scene.parts, scene.roomParts, useProjectListSections(context).map(({id}) => id));
      return null;
    };
    renderToStaticMarkup(createElement(Probe));
    expect(seen).toEqual([{kind: 'sink', fill: '#8b5a2b', attributes: {'data-shed': 'bench'}}, null, [shedPart], [], ['shed']]);
  });
});

describe('a second extension, as the workspace reads them (run last: it registers one more)', () => {
  it('lists its parts after the first extension, each slot in the order registered, and runs the stages', () => {
    registerWorkspaceExtension({
      id: 'pond',
      stage: workspaceStage<number>({phase: 'plan', use: ({plan}) => ({value: 1, plan})}),
      tabs: [{id: 'pond', label: 'Pond', icon: Icon, whileComparing: true, Panel: ({comparing}: WorkspaceContext) => createElement('p', null, comparing ? 'Two ponds' : 'One pond')}],
      toolbarButtons: [{id: 'net', Button: () => null}],
      itemCardSections: [{id: 'algae', place: 'care', Section: () => null}],
    });
    expect(workspaceTabs().map(({id, whileComparing}) => `${id}:${Boolean(whileComparing)}`)).toEqual(['tools:false', 'pond:true']);
    expect(workspaceToolbarButtons().map(({id}) => id)).toEqual(['lock', 'net']);
    expect(itemCardSections('care').map(({id}) => id)).toEqual(['oil', 'algae']);
    expect(workspaceStages().map(({id, phase}) => `${id}:${phase}`)).toEqual(['shed:walls', 'pond:plan']);
    const plan = {rooms: []} as unknown as WorkspaceStageInput['plan'];
    expect(workspaceStages('plan')[0].use({plan} as WorkspaceStageInput)).toEqual({value: 1, plan});
    expect(workspaceStages('walls')[0].use({plan} as WorkspaceStageInput)).toEqual({value: {tools: 3}, content: {shed: {tools: 3}}});
    expect(renderToStaticMarkup(createElement(workspaceTabs()[1].Panel, {comparing: true} as WorkspaceContext))).toBe('<p>Two ponds</p>');
  });
});
