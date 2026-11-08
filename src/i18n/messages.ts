/**
 * Message catalogs for English and Italian. These are message keys with
 * working text, not final product copy (final copy comes with the UI in step 3).
 */
import { uiEn, uiIt } from './ui';

export const en = {
  ui: uiEn,
  app: {
    placeholder: 'Sequential timer — the app screens arrive in a later build step.',
  },
  validation: {
    invalid: 'This value is not valid.',
    id: { invalid: 'The record ID is not valid.' },
    timestamp: { invalid: 'The date is not valid.' },
    name: {
      required: 'Enter a name for the activity.',
      tooLong: 'Use 120 characters or fewer for the name.',
      invalidCharacters: 'The name cannot contain line breaks or control characters.',
    },
    title: {
      required: 'Enter a title for the sequence.',
      tooLong: 'Use 120 characters or fewer for the title.',
      invalidCharacters: 'The title cannot contain line breaks or control characters.',
    },
    note: {
      invalid: 'The note is not valid.',
      tooLong: 'Use 2,000 characters or fewer for the note.',
      invalidCharacters: 'The note contains characters that are not allowed.',
    },
    duration: {
      invalid: 'Enter a duration.',
      wholeSeconds: 'Use whole seconds for the duration.',
      tooShort: 'The duration must be at least 1 second.',
      tooLong: 'The duration must be 24 hours or less.',
    },
    kind: { invalid: 'Choose work or break.' },
    transitionMode: { invalid: 'Choose manual or automatic transitions.' },
    activities: {
      invalid: 'The activity list is not valid.',
      empty: 'Add at least one activity.',
      tooMany: 'A sequence can have up to 100 activities.',
      duplicateId: 'Two activities have the same ID.',
    },
    session: {
      invalidIndex: 'The session points to an activity that does not exist.',
      invalidState: 'The session state is not valid.',
    },
  },
} as const;

type Shape<T> = { [K in keyof T]: T[K] extends string ? string : Shape<T[K]> };

export const it: Shape<typeof en> = {
  ui: uiIt,
  app: {
    placeholder: 'Sequential timer — le schermate dell’app arrivano in una fase successiva.',
  },
  validation: {
    invalid: 'Questo valore non è valido.',
    id: { invalid: 'L’ID del record non è valido.' },
    timestamp: { invalid: 'La data non è valida.' },
    name: {
      required: 'Inserisci un nome per l’attività.',
      tooLong: 'Usa al massimo 120 caratteri per il nome.',
      invalidCharacters: 'Il nome non può contenere a capo o caratteri di controllo.',
    },
    title: {
      required: 'Inserisci un titolo per la sequenza.',
      tooLong: 'Usa al massimo 120 caratteri per il titolo.',
      invalidCharacters: 'Il titolo non può contenere a capo o caratteri di controllo.',
    },
    note: {
      invalid: 'La nota non è valida.',
      tooLong: 'Usa al massimo 2.000 caratteri per la nota.',
      invalidCharacters: 'La nota contiene caratteri non consentiti.',
    },
    duration: {
      invalid: 'Inserisci una durata.',
      wholeSeconds: 'Usa secondi interi per la durata.',
      tooShort: 'La durata deve essere di almeno 1 secondo.',
      tooLong: 'La durata deve essere di 24 ore o meno.',
    },
    kind: { invalid: 'Scegli lavoro o pausa.' },
    transitionMode: { invalid: 'Scegli transizioni manuali o automatiche.' },
    activities: {
      invalid: 'L’elenco delle attività non è valido.',
      empty: 'Aggiungi almeno un’attività.',
      tooMany: 'Una sequenza può avere al massimo 100 attività.',
      duplicateId: 'Due attività hanno lo stesso ID.',
    },
    session: {
      invalidIndex: 'La sessione punta a un’attività che non esiste.',
      invalidState: 'Lo stato della sessione non è valido.',
    },
  },
};

export const resources = {
  en: { translation: en },
  it: { translation: it },
} as const;

export type Language = keyof typeof resources;
export const supportedLanguages: readonly Language[] = ['en', 'it'];
