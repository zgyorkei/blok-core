/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {describe, expect, it} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {projectKind, projectKinds, registerProjectKind} from './kinds';

/** A sample kind an app might add: a garden shed, opened in its own view. */
type Shed = {id: string; name: string};

const opened: string[] = [];

describe('project kinds registry (the contract an app fills)', () => {
  registerProjectKind<Shed>({
    id: 'shed',
    view: ({document, onExit}) => createElement('button', {onClick: onExit}, `Shed: ${document.name}`),
    key: (shed) => shed.id,
    onOpen: (shed) => opened.push(shed.id),
  });

  it('finds a registered kind by its id, and none for an id not registered', () => {
    expect(projectKind('shed')?.id).toBe('shed');
    expect(projectKind('castle')).toBeNull();
    expect(projectKinds().map((kind) => kind.id)).toContain('shed');
  });

  it('opens a document in the kind view, keyed by the document', () => {
    const kind = projectKind('shed')!;
    const shed: Shed = {id: 's1', name: 'Tool shed'};
    kind.onOpen?.(shed);
    expect(opened).toEqual(['s1']);
    expect(kind.key?.(shed)).toBe('s1');
    expect(renderToStaticMarkup(createElement(kind.view, {document: shed, onExit: () => {}}))).toBe('<button>Shed: Tool shed</button>');
  });

  it('replaces a kind registered again under the same id', () => {
    registerProjectKind<Shed>({id: 'shed', view: ({document}) => createElement('p', null, document.name)});
    expect(projectKinds().filter((kind) => kind.id === 'shed')).toHaveLength(1);
    expect(renderToStaticMarkup(createElement(projectKind('shed')!.view, {document: {id: 's2', name: 'Shed'}, onExit: () => {}}))).toBe('<p>Shed</p>');
  });
});
