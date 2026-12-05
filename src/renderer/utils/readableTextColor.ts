/**
 * Pick whichever candidate color reads best on `background`.
 *
 * The theme has no "text on status color" tokens, so a label on
 * `theme.colors.warning` (etc.) has no single token that works in both light
 * and dark themes. Until those tokens exist, choose between the theme's own
 * text and background colors by WCAG contrast. Non-hex colors cannot be
 * measured here; they are skipped, and the first candidate is the fallback.
 */
function relativeLuminance(color: string): number | null {
  const match = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return null;
  const channel = (offset: number) => {
    const value = parseInt(match[1].slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

export function readableTextColor(
  background: string,
  candidates: [string, ...string[]],
): string {
  const backgroundLuminance = relativeLuminance(background);
  if (backgroundLuminance === null) return candidates[0];

  let best = candidates[0];
  let bestRatio = 0;
  for (const candidate of candidates) {
    const luminance = relativeLuminance(candidate);
    if (luminance === null) continue;
    const ratio =
      (Math.max(luminance, backgroundLuminance) + 0.05) /
      (Math.min(luminance, backgroundLuminance) + 0.05);
    if (ratio > bestRatio) {
      best = candidate;
      bestRatio = ratio;
    }
  }
  return best;
}
