// Graphics quality presets (instruction.md step 12.4).
//
// Three presets change the few settings that actually cost frame time on a
// mid-range laptop: render resolution (pixel ratio), the shadow pass (off, 1k
// or 2k map) and how far the fog pushes the draw distance. Everything else is
// already cheap: one atlas material, instanced meshes, chunk streaming.
//
// Pure data and pure functions, no Three.js and no DOM, so the presets stay
// headless-testable.

export type QualityLevel = 'Low' | 'Medium' | 'High';

export const QUALITY_LEVELS: readonly QualityLevel[] = ['Low', 'Medium', 'High'];

export interface QualityPreset {
  /** Renderer pixel ratio cap; the device's own ratio still applies below it. */
  readonly pixelRatio: number;
  /** Whether the directional sun casts shadows at all. */
  readonly shadows: boolean;
  /** Shadow map edge in texels. */
  readonly shadowMapSize: number;
  /** Multiplier on the weather's fog distances; under 1 hides the draw edge. */
  readonly fogScale: number;
}

export const QUALITY_PRESETS: Record<QualityLevel, QualityPreset> = {
  Low: { pixelRatio: 1, shadows: false, shadowMapSize: 512, fogScale: 0.8 },
  Medium: { pixelRatio: 1.5, shadows: true, shadowMapSize: 1024, fogScale: 1 },
  High: { pixelRatio: 2, shadows: true, shadowMapSize: 2048, fogScale: 1.25 },
};

/** Low is the default (CLAUDE.md §5): it must hold 60 fps on a mid laptop. */
export const DEFAULT_QUALITY: QualityLevel = 'Low';

/** Half-width of the shadow camera's box, metres: shadows only near Alex. */
export const SHADOW_RANGE = 40;

/** How far the sun sits from its focus point, metres (unchanged from step 1.2). */
export const SUN_DIST = 60;

export function isQualityLevel(value: unknown): value is QualityLevel {
  return value === 'Low' || value === 'Medium' || value === 'High';
}

/** A stored preference, or the default when the string is missing or wrong. */
export function parseQuality(raw: string | null): QualityLevel {
  return isQualityLevel(raw) ? raw : DEFAULT_QUALITY;
}

/** Next preset in the cycle, wrapping High back to Low. */
export function nextQuality(current: QualityLevel): QualityLevel {
  const index = QUALITY_LEVELS.indexOf(current);
  return QUALITY_LEVELS[(index + 1) % QUALITY_LEVELS.length]!;
}
