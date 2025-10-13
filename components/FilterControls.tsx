/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/

import React from 'react';
import type { FilterType } from '../types';

interface FilterControlsProps {
  activeFilter: FilterType;
  onFilterChange: (filter: FilterType) => void;
  disabled: boolean;
}

const filters: { name: string; type: FilterType }[] = [
  { name: 'None', type: 'none' },
  { name: 'Gray', type: 'grayscale' },
  { name: 'Sepia', type: 'sepia' },
  { name: 'Invert', type: 'invert' },
];

export const FilterControls: React.FC<FilterControlsProps> = ({ activeFilter, onFilterChange, disabled }) => {
  return (
    <div className="flex items-center gap-1 border-l border-green-500/30 pl-2" onMouseDownCapture={(e) => e.stopPropagation()}>
      <span className="text-xs text-green-400 select-none pr-1">Filter:</span>
      {filters.map((filter) => (
        <button
          key={filter.type}
          onClick={() => onFilterChange(filter.type)}
          disabled={disabled}
          className={`px-2 py-0.5 text-xs rounded transition-colors disabled:text-gray-500 disabled:cursor-not-allowed ${
            activeFilter === filter.type
              ? 'bg-green-500 text-black font-bold'
              : 'text-green-400 hover:enabled:bg-green-500/20'
          }`}
        >
          {filter.name}
        </button>
      ))}
    </div>
  );
};
