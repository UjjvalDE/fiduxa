// Labels for the light / dark / system colour scheme switch (all areas).
import { defineMessages } from '@/lib/i18n/config';

const de = {
  label: 'Farbschema',
  light: 'Hell',
  dark: 'Dunkel',
  system: 'Wie Gerät',
  current: (mode: string) => `Farbschema: ${mode}. Ändern`,
};

const en: typeof de = {
  label: 'Colour scheme',
  light: 'Light',
  dark: 'Dark',
  system: 'Device setting',
  current: (mode) => `Colour scheme: ${mode}. Change`,
};

const pl: typeof de = {
  label: 'Motyw kolorów',
  light: 'Jasny',
  dark: 'Ciemny',
  system: 'Jak w urządzeniu',
  current: (mode) => `Motyw kolorów: ${mode}. Zmień`,
};

export default defineMessages({ de, en, pl });
