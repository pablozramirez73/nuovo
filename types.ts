/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/

export type FilterType = 'none' | 'grayscale' | 'sepia' | 'invert';

export enum AppState {
  IDLE = 'IDLE',
  LOADING = 'LOADING',
  LOADED = 'LOADED',
  SELECTING = 'SELECTING',
  ENHANCING = 'ENHANCING',
  ENHANCED = 'ENHANCED',
  ANALYZING_FOR_ZOOM = 'ANALYZING_FOR_ZOOM',
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ImageDescription {
    selectionDescription:string;
    prompt?:string;
}

export interface HistoryStep {
  imageSrc: string;
  description: ImageDescription | null;
  originalRect: Rect | null;
}
