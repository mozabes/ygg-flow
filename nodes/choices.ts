/** What several kinds let someone choose from. */
import { num, type Setting } from './kinds.ts';

/** How a shape is laid over what is below it. They have the numbers that the ygga format gives them. */
export const BLENDS = [
  'Normal',
  'Multiply',
  'Screen',
  'Overlay',
  'Darken',
  'Lighten',
  'Color dodge',
  'Color burn',
  'Hard light',
  'Soft light',
  'Difference',
  'Exclusion',
  'Hue',
  'Saturation',
  'Color',
  'Luminosity',
];
export const PLACE: Setting[] = [
  num('x', 'Across', 0, -2, 2),
  num('y', 'Up', 0, -2, 2),
  num('turn', 'Turn', 0, -360, 360, 1),
];
/** The fonts that come along, for shapes of words. New ones go at the end, as projects keep the number. */
export const FONTS = [
  'Inter',
  'Inter, bold',
  'Anton',
  'Space Grotesk, bold',
  'Playfair Display, bold',
  'JetBrains Mono, bold',
  'Pacifico',
];
export const FIT = ['Fit inside', 'Fill', 'Stretch'];

/** The types of the Chart node. New ones go at the end, as projects keep the number. */
export const CHARTS = [
  'Bars',
  'Stacked bars',
  'Lollipops',
  'Lines',
  'Areas',
  'Stream',
  'Dots',
  'Honeycomb',
  'Contours',
  'Donut',
  'Rose',
  'Rings',
  'Radar',
  'Gauge',
  'Bubbles',
  'Blocks',
  'Histogram',
  'Violins',
  'Swarm',
  'Ridges',
  'Horizon',
  'Surface',
  'Funnel',
] as const;
