import { definePreset } from '@primeuix/themes';
import Aura from '@primeuix/themes/aura';

/**
 * Aura in FieldOps blue. The primary colour in the light scheme is blue 700, which gives about
 * 6.7:1 for white text on primary buttons and for primary-coloured text on light surfaces (Aura's
 * own 500 shades are below the WCAG AA minimum of 4.5:1 for text).
 */
export const AppPreset = definePreset(Aura, {
  semantic: {
    primary: {
      50: '{blue.50}',
      100: '{blue.100}',
      200: '{blue.200}',
      300: '{blue.300}',
      400: '{blue.400}',
      500: '{blue.500}',
      600: '{blue.600}',
      700: '{blue.700}',
      800: '{blue.800}',
      900: '{blue.900}',
      950: '{blue.950}',
    },
    colorScheme: {
      light: {
        primary: {
          color: '{primary.700}',
          contrastColor: '#ffffff',
          hoverColor: '{primary.800}',
          activeColor: '{primary.900}',
        },
        formField: {
          floatLabelFocusColor: '{primary.color}',
        },
      },
    },
  },
});
