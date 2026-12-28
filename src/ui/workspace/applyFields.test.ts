/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// BLOK.CORE.RELAY-APPLY: another program's fields of the open project (the bridge's project.apply), as the workspace
// takes them: each to the stage whose content has it, refused whole when one is not kept or not taken, then saved once the
// render that shows them is committed. The stages are made-up app parts: a garden's sprinklers, a shed with its door, a
// pond that takes nothing from another program.
import {describe, expect, it} from 'vitest';
import {applyStageFields, stageTakes, type WorkspaceStageResult} from './extensions';

/** The stages as they ran a render, with what each was handed, and the order things happened in. */
function garden() {
  const log: string[] = [];
  const taken: Record<string, Array<Record<string, unknown>>> = {sprinklers: [], shed: []};
  const run = (id: string, result: WorkspaceStageResult) => ({id, result});
  const runs = [
    run('sprinklers', {
      value: null,
      content: {sprinklers: {on: false}},
      take: (fields) => {
        log.push('take sprinklers');
        taken.sprinklers.push(fields);
      },
    }),
    run('shed', {
      value: null,
      content: {shed: {tools: 3}, shedDoor: {angle: 0}},
      take: (fields) => {
        if (fields.shedDoor === 'jammed') throw new Error('The shed door cannot be set to jammed.');
        log.push('take shed');
        taken.shed.push(fields);
      },
    }),
    run('pond', {value: null, content: {pond: {fish: 2}}}),
    run('compass', {value: null}),
  ];
  const o = {
    committed: async () => {
      log.push('committed');
    },
    save: async () => {
      log.push('saved');
    },
  };
  return {runs, taken, log, o};
}

describe('stageTakes', () => {
  it("hands each field to the stage whose content has it, a stage's fields together", () => {
    const {runs} = garden();
    const shares = stageTakes(runs, {shedDoor: {angle: 90}, sprinklers: {on: true}, shed: {tools: 4}});
    expect(shares.map(({id, fields}) => ({id, fields}))).toEqual([
      {id: 'shed', fields: {shedDoor: {angle: 90}, shed: {tools: 4}}},
      {id: 'sprinklers', fields: {sprinklers: {on: true}}},
    ]);
  });

  it('refuses fields that are not an object of one field or more', () => {
    const {runs} = garden();
    for (const fields of [undefined, null, 'sprinklers', [{sprinklers: true}]]) {
      expect(() => stageTakes(runs, fields)).toThrow('The fields to set must be an object of field names and values.');
    }
    expect(() => stageTakes(runs, {})).toThrow('No field to set was given.');
    expect(() => stageTakes(runs, {sprinklers: undefined})).toThrow('The field sprinklers has no value.');
  });

  it('refuses the whole request for a field no stage keeps, the items, or a stage that takes none', () => {
    const {runs} = garden();
    expect(() => stageTakes(runs, {sprinklers: {on: true}, hedge: 'trimmed'})).toThrow('This window keeps no field hedge.');
    expect(() => stageTakes(runs, {items: []})).toThrow('The items are not set as a field: change an item through project.change.');
    expect(() => stageTakes(runs, {pond: {fish: 3}})).toThrow("This window's pond part does not take its field pond from another program.");
  });
});

describe('applyStageFields', () => {
  it('takes the fields, then saves once the render is committed, and names what it took', async () => {
    const {runs, taken, log, o} = garden();
    const answer = await applyStageFields(runs, {sprinklers: {on: true}, shedDoor: {angle: 45}}, o);
    expect(answer).toEqual({ok: true, fields: ['sprinklers', 'shedDoor']});
    expect(taken).toEqual({sprinklers: [{sprinklers: {on: true}}], shed: [{shedDoor: {angle: 45}}]});
    expect(log).toEqual(['take sprinklers', 'take shed', 'committed', 'saved']);
  });

  it('takes nothing and saves nothing when one field is refused', async () => {
    const {runs, taken, log, o} = garden();
    expect(await applyStageFields(runs, {sprinklers: {on: true}, pond: {fish: 0}}, o)).toEqual({
      ok: false,
      error: "This window's pond part does not take its field pond from another program.",
    });
    expect(taken.sprinklers).toEqual([]);
    expect(log).toEqual([]);
  });

  it("answers a part's own refusal, saving what the parts before it took and naming those fields", async () => {
    const {runs, log, o} = garden();
    expect(await applyStageFields(runs, {shedDoor: 'jammed'}, o)).toEqual({ok: false, error: 'The shed door cannot be set to jammed.'});
    expect(log).toEqual([]);
    expect(await applyStageFields(runs, {sprinklers: {on: true}, shedDoor: 'jammed'}, o)).toEqual({
      ok: false,
      error: 'The shed door cannot be set to jammed. (taken and saved before it: sprinklers)',
    });
    expect(log).toEqual(['take sprinklers', 'committed', 'saved']);
  });

  it('says so when the window could not save what it took', async () => {
    const {runs, o} = garden();
    const answer = await applyStageFields(runs, {sprinklers: {on: true}}, {...o, save: () => Promise.reject(new Error('The disk is full.'))});
    expect(answer).toEqual({ok: false, error: 'The window took sprinklers but could not save the project: The disk is full.'});
  });
});
