/**
 * Message catalogs for English and Italian. These are message keys with
 * working text, not final product copy (final copy comes with the UI in step 3).
 */
export const en = {
  app: {
    placeholder: 'Sequential timer — the app screens arrive in a later build step.',
  },
} as const;

type Shape<T> = { [K in keyof T]: T[K] extends string ? string : Shape<T[K]> };

export const it: Shape<typeof en> = {
  app: {
    placeholder: 'Sequential timer — le schermate dell’app arrivano in una fase successiva.',
  },
};

export const resources = {
  en: { translation: en },
  it: { translation: it },
} as const;

export type Language = keyof typeof resources;
export const supportedLanguages: readonly Language[] = ['en', 'it'];
