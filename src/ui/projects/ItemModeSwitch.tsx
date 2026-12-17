/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {Factory, Home} from 'lucide-react';
import {choosesItemMode} from '../../app/itemModes';
import {ItemMode} from '../../types/items';

/** The two kinds of project, and what each offers. */
export const ITEM_MODES: {mode: ItemMode; label: string; Icon: typeof Home; hint: string}[] = [
  {mode: 'domestic', label: 'Domestic', Icon: Home, hint: 'A home: furniture, appliances, lighting, plants and the terrace garden.'},
  {mode: 'industrial', label: 'Industrial', Icon: Factory, hint: 'A workplace: machinery, storage, kitchens, labs, offices, retail, services and safety equipment.'},
];

export const itemModeLabel = (mode: ItemMode) => ITEM_MODES.find((entry) => entry.mode === mode)?.label ?? mode;

interface ItemModeSwitchProps {
  value: ItemMode;
  onChange: (mode: ItemMode) => void;
  disabled?: boolean;
  /** What the choice is for, for screen readers. */
  label?: string;
}

/**
 * Domestic or industrial: which item lists and functions a project has. Chosen
 * on the project list, when a project is made or on its card, and fixed while
 * it is open. An app whose identity offers one kind only (`itemModes`) has
 * nothing to choose: the switch is left out.
 */
export function ItemModeSwitch({value, onChange, disabled = false, label = 'Project type'}: ItemModeSwitchProps) {
  if (!choosesItemMode()) return null;
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex items-center p-0.5 bg-slate-950 border border-slate-800 rounded-lg text-[11px] font-medium">
      {ITEM_MODES.map(({mode, label: name, Icon, hint}) => (
        <button
          key={mode}
          type="button"
          role="radio"
          aria-checked={value === mode}
          disabled={disabled}
          title={hint}
          onClick={() => value !== mode && onChange(mode)}
          className={`flex items-center gap-1 px-2 py-0.5 rounded-md transition-colors disabled:opacity-50 ${
            value === mode
              ? 'bg-amber-950/80 text-amber-200 border border-amber-800/80 font-bold'
              : 'text-slate-400 hover:text-slate-200 border border-transparent'
          }`}
        >
          <Icon className="w-3.5 h-3.5" />
          {name}
        </button>
      ))}
    </div>
  );
}
