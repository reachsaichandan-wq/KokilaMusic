import { TurboModuleRegistry } from 'react-native';

/**
 * The launch note, fitted to the note in assets/images/icon.png (scripts/fit-splash-note.py fits
 * these numbers; assets/images/splash-note.png is drawn from the same model). 120×120 box.
 */
export const NOTE_BODY =
  'M38.47 97.34 L38.47 41.39 L38.65 38.53 L39.19 35.73 L40.08 33.01 L41.31 30.43 L42.85 28.02 L44.68 25.83 L46.78 23.89 L49.1 22.22 L51.62 20.87 L54.28 19.84 L103.74 4.29 L104.94 4.03 L106.17 4.0 L107.38 4.2 L108.53 4.62 L109.59 5.26 L110.5 6.07 L111.25 7.05 L111.81 8.14 L112.15 9.32 L112.27 10.55 L112.27 84.86 L104.99 84.86 L104.99 35.93 L104.94 35.31 L104.77 34.71 L104.5 34.16 L104.13 33.66 L103.68 33.24 L103.16 32.9 L102.59 32.66 L101.99 32.53 L101.37 32.51 L100.76 32.61 L48.35 45.45 L47.92 45.59 L47.51 45.79 L47.13 46.03 L46.78 46.33 L46.48 46.66 L46.22 47.04 L46.02 47.45 L45.87 47.87 L45.78 48.32 L45.75 48.77 L45.75 97.34 Z';
export const HEAD_L = { cx: 26.6, cy: 97.34, rx: 20.78, ry: 17.78, rot: -31.85 };
export const HEAD_R = { cx: 91.87, cy: 84.86, rx: 22.37, ry: 18.08, rot: -27.52 };

/** react-native-svg is only in builds made after it was added; older builds fall back to plain views. */
export const hasSvg = !!TurboModuleRegistry?.get?.('RNSVGSvgViewModule');
