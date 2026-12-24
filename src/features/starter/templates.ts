import type { Draft, DraftActivity, TransitionMode } from '../../domain/schema';
import type { Language } from '../../i18n/messages';

/**
 * Ready-made sequences for the first visit. They are plain data: choosing one
 * creates a NEW draft, so nothing the person already has is changed.
 */
interface TemplateStep {
  name: Record<Language, string>;
  kind: 'work' | 'break';
  minutes: number;
}

export interface StarterTemplate {
  id: string;
  title: Record<Language, string>;
  blurb: Record<Language, string>;
  transitionMode: TransitionMode;
  steps: readonly TemplateStep[];
}

const step = (en: string, it: string, kind: 'work' | 'break', minutes: number): TemplateStep => ({
  name: { en, it },
  kind,
  minutes,
});

export const STARTER_TEMPLATES: readonly StarterTemplate[] = [
  {
    id: 'deep-work',
    title: { en: 'Deep work', it: 'Lavoro profondo' },
    blurb: { en: 'Two long focus blocks with real breaks.', it: 'Due blocchi lunghi di concentrazione con pause vere.' },
    transitionMode: 'manual',
    steps: [
      step('Deep focus', 'Concentrazione profonda', 'work', 50),
      step('Break', 'Pausa', 'break', 10),
      step('Deep focus', 'Concentrazione profonda', 'work', 50),
      step('Break', 'Pausa', 'break', 10),
      step('Wrap up and plan next', 'Chiusura e prossimi passi', 'work', 20),
    ],
  },
  {
    id: 'workshop',
    title: { en: 'Workshop or lesson', it: 'Workshop o lezione' },
    blurb: { en: 'Teach, practise, answer questions, on time.', it: 'Spiega, fai esercitare, rispondi alle domande, in orario.' },
    transitionMode: 'manual',
    steps: [
      step('Welcome', 'Accoglienza', 'work', 10),
      step('Teach', 'Spiegazione', 'work', 25),
      step('Exercise', 'Esercizio', 'work', 20),
      step('Break', 'Pausa', 'break', 10),
      step('Teach', 'Spiegazione', 'work', 25),
      step('Questions', 'Domande', 'work', 15),
      step('Wrap up', 'Chiusura', 'work', 5),
    ],
  },
  {
    id: 'workout',
    title: { en: 'Workout', it: 'Allenamento' },
    blurb: { en: 'Warm-up, work, rest, cool-down. Moves on by itself.', it: 'Riscaldamento, lavoro, riposo, defaticamento. Passa da solo al passo dopo.' },
    transitionMode: 'automatic',
    steps: [
      step('Warm-up', 'Riscaldamento', 'work', 5),
      step('Strength', 'Forza', 'work', 12),
      step('Rest', 'Riposo', 'break', 2),
      step('Cardio', 'Cardio', 'work', 10),
      step('Cool-down', 'Defaticamento', 'work', 5),
    ],
  },
  {
    id: 'morning',
    title: { en: 'Morning routine', it: 'Routine del mattino' },
    blurb: { en: 'Get out of the door on time, calmly.', it: 'Esci di casa in orario, con calma.' },
    transitionMode: 'automatic',
    steps: [
      step('Stretch', 'Stretching', 'work', 5),
      step('Shower', 'Doccia', 'work', 10),
      step('Breakfast', 'Colazione', 'work', 15),
      step('Plan the day', 'Pianifica la giornata', 'work', 10),
    ],
  },
  {
    id: 'cooking',
    title: { en: 'Cooking dinner', it: 'Cucinare la cena' },
    blurb: { en: 'Prep, cook, rest, serve.', it: 'Preparazione, cottura, riposo, impiattamento.' },
    transitionMode: 'manual',
    steps: [
      step('Prep ingredients', 'Prepara gli ingredienti', 'work', 10),
      step('Simmer the sauce', 'Cuoci il sugo', 'work', 20),
      step('Cook the pasta', 'Cuoci la pasta', 'work', 10),
      step('Rest', 'Riposo', 'break', 3),
      step('Plate and serve', 'Impiatta e servi', 'work', 5),
    ],
  },
];

export function templateTotalMinutes(template: StarterTemplate): number {
  return template.steps.reduce((sum, s) => sum + s.minutes, 0);
}

/** A new draft from a template, in the given language. */
export function draftFromTemplate(template: StarterTemplate, language: Language, now: number, newId: () => string): Draft {
  const activities: DraftActivity[] = template.steps.map((s) => ({
    id: newId(),
    name: s.name[language],
    kind: s.kind,
    durationSeconds: s.minutes * 60,
  }));
  return {
    schemaVersion: 1,
    id: newId(),
    sequenceId: null,
    title: template.title[language],
    activities,
    transitionMode: template.transitionMode,
    updatedAt: now,
  };
}
