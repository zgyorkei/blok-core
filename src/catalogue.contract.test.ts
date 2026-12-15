/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// The contract an app keeps with the library's registries: it registers its own item types
// (registerCatalogue), their 3D forms (registerForms) and its plant list (registerPlants), and the
// library's classifier, lists, mount sets, shapes and render prompts then know them.
import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {
  CEILING_MOUNTABLE,
  CategoryDefinition,
  INDUSTRIAL_CATEGORIES,
  ITEM_CATEGORIES,
  LIGHT_CATEGORIES,
  WALL_MOUNTABLE,
  categoriesFor,
  classifyItem,
  getCategory,
  isLight,
  registerCatalogue,
  typeGroups,
} from './data/itemCategories';
import {PlantSpecies, plantById, plantPhotoUrl, registerPlants} from './data/plantLookup';
import {formOf, registerForms} from './three/itemShapes';
import {ScenePart, addSceneParts, partOpenings, uncoveredFixtures} from './three/sceneParts';

const sample = (id: CategoryDefinition['id'], label: string, keywords: string[], extra: Partial<CategoryDefinition> = {}): CategoryDefinition => ({
  id,
  label,
  mode: 'industrial',
  group: 'Sample workshop',
  fallback: {width: 1.2, depth: 0.8, height: 0.9},
  oriented: true,
  keywords,
  ...extra,
});

const SAMPLE = [
  sample('workbench', 'Workbench', ['workbench', 'work bench'], {symbol: 'bench'}),
  sample('boiler', 'Boiler', ['boiler']),
  sample('highBayLight', 'High-bay light', ['high bay', 'highbay']),
];

describe('a registered catalogue', () => {
  it('is not there before it is registered', () => {
    expect(INDUSTRIAL_CATEGORIES).toEqual([]);
    expect(getCategory('workbench').id).toBe('generic');
    expect(categoriesFor('industrial').map((entry) => entry.id)).toEqual(['generic']);
  });

  it('joins the lists, the classifier and the mount and light sets', () => {
    registerCatalogue({
      mode: 'industrial',
      categories: SAMPLE,
      wallMountable: ['boiler'],
      ceilingMountable: ['highBayLight'],
      lights: ['highBayLight'],
    });
    expect(INDUSTRIAL_CATEGORIES.map((entry) => entry.id)).toEqual(['workbench', 'boiler', 'highBayLight']);
    expect(ITEM_CATEGORIES.at(-1)!.id).toBe('generic');
    expect(ITEM_CATEGORIES.some((entry) => entry.id === 'boiler')).toBe(true);
    expect(getCategory('boiler').label).toBe('Boiler');
    expect(categoriesFor('industrial').map((entry) => entry.id)).toEqual(['workbench', 'boiler', 'highBayLight', 'generic']);
    expect(categoriesFor('domestic').some((entry) => entry.id === 'boiler')).toBe(false);
    expect(classifyItem('Heavy steel work bench', 'industrial')).toBe('workbench');
    expect(classifyItem('LED high bay 150 W', 'industrial')).toBe('highBayLight');
    expect(WALL_MOUNTABLE.has('boiler')).toBe(true);
    expect(WALL_MOUNTABLE.has('tv')).toBe(true);
    expect(CEILING_MOUNTABLE.has('highBayLight')).toBe(true);
    expect(LIGHT_CATEGORIES.has('highBayLight')).toBe(true);
    expect(isLight('highBayLight')).toBe(true);
    expect(typeGroups('industrial').map((group) => group.group)).toEqual(['Sample workshop', 'Other']);
  });

  it('may be registered again, replacing its types', () => {
    registerCatalogue({mode: 'industrial', categories: [sample('boiler', 'Wall boiler', ['boiler'])]});
    expect(INDUSTRIAL_CATEGORIES.filter((entry) => entry.id === 'boiler')).toHaveLength(1);
    expect(getCategory('boiler').label).toBe('Wall boiler');
  });

  it('cannot replace a built-in type', () => {
    expect(() => registerCatalogue({mode: 'industrial', categories: [sample('sofa' as CategoryDefinition['id'], 'Sofa', [])]})).toThrow(
      /built in/,
    );
  });

  it('draws its types in their registered forms, or their symbols', () => {
    expect(formOf('boiler')).toBe('box');
    registerForms({boiler: 'cabinet'});
    expect(formOf('boiler')).toBe('cabinet');
    expect(formOf('workbench')).toBe('table');
  });
});

describe('a registered plant list', () => {
  const fern: PlantSpecies = {id: 'fern', en: 'Fern', kind: 'foliage', flower: null, photo: {file: 'fern.jpg'}};

  it('is found by id once registered', () => {
    expect(plantById('fern')).toBeNull();
    registerPlants((id) => (id === fern.id ? fern : null));
    expect(plantById('fern')).toBe(fern);
    expect(plantById(null)).toBeNull();
    expect(plantPhotoUrl(fern)).toContain('fern.jpg');
  });
});

describe('scene parts', () => {
  const track = <T,>(thing: T) => thing;
  const part = (name: string, extra: Partial<ScenePart> = {}): ScenePart => ({
    build: () => Object.assign(new THREE.Group(), {name}),
    ...extra,
  });

  it('leave their openings open and stand for the fixtures they cover, when they draw', () => {
    const doors = part('doors', {layer: 'walls', openings: ['d1', 'd2']});
    const kitchen = part('kitchen', {covers: ['sink']});
    const elsewhere: ScenePart = {build: () => null, covers: ['bath']};
    expect([...partOpenings([doors, kitchen])]).toEqual(['d1', 'd2']);

    const group = new THREE.Group();
    const drawn = addSceneParts(group, [doors, kitchen, elsewhere], {track, scene: 'apartment'});
    expect(group.children.map((child) => child.name)).toEqual(['doors', 'kitchen']);
    const fixtures = [{id: 'sink'}, {id: 'bath'}, {id: 'hob'}];
    expect(uncoveredFixtures(fixtures, drawn).map((fixture) => fixture.id)).toEqual(['bath', 'hob']);

    const walls = new THREE.Group();
    addSceneParts(walls, [doors, kitchen], {track, scene: 'model'}, 'walls');
    expect(walls.children.map((child) => child.name)).toEqual(['doors']);
  });
});
