import { type Theme, iceTangerineTheme } from '@principal-ade/industry-theme';

/**
 * Ice Tangerine (the light theme) with app-level corrections.
 *
 * The upstream palette is the right identity but several values do not hold up
 * in the app: borders were the same lightness as the background, the quieter
 * text steps and the on-accent text fell below WCAG AA, and `backgroundDark`
 * was a dark-theme navy that surfaces painted with it (inactive tabs, markdown
 * slides) rendered as a dark slab. Ratios below are against the theme's own
 * `background` (#dff1f5) unless noted. Move these upstream once settled.
 */
const onTangerine = '#06222a'; // 5.8:1 on primary, 4.6:1 on secondary (hover)

export const customIceTangerineTheme: Theme = {
  ...iceTangerineTheme,
  colors: {
    ...iceTangerineTheme.colors,
    // Was #dffff5, indistinguishable from the background.
    border: '#a9cbd4',
    // A slightly deeper ice tint rather than navy, so it reads as "recessed".
    backgroundDark: '#cde4ea',
    // Text ramp: each step stays at or above 4.5:1.
    textSecondary: '#2f5a66', // 6.5:1 (was 5.0)
    textTertiary: '#3e6b77', // 5.0:1 (was 3.3)
    textMuted: '#44707c', // 4.7:1 (was 2.2)
    // White on tangerine was 2.8:1; dark ink keeps the vibrant tangerine.
    textOnPrimary: onTangerine,
    textOnSecondary: onTangerine,
    // Same hue, deeper: white on it is 5.0:1 (was 3.4) and it reads as text
    // on the background at 4.3:1 (was 2.9).
    accent: '#0b76a8',
  },
  buttons: {
    ...iceTangerineTheme.buttons,
    primary: {
      ...iceTangerineTheme.buttons.primary,
      color: onTangerine,
    },
  },
};
