/**
 * Interface text for the app screens (build step 3). Terms follow the
 * glossary in the approved design system (for example "Sospendi" for the
 * Pause action, never "Pausa", which is the break type).
 */
export const uiEn = {
  brand: 'SEQUENTIAL',
  skipToContent: 'Skip to main content',
  nav: {
    main: 'Main',
    home: 'Home',
    brandHome: 'Sequential timer, go to Home',
    history: 'History',
    menu: 'Menu: settings and account',
    settings: 'Settings',
    account: 'Account',
  },
  placeholder: {
    title: 'This screen is not ready yet',
    body: 'It arrives in a later part of this build step.',
    back: 'Go to Home',
  },
  notFound: {
    title: 'Page not found',
    body: 'This address does not match a screen in the app.',
  },
  home: {
    title: 'Home',
  },
  history: {
    title: 'History',
  },
  settings: {
    title: 'Settings',
    lead: 'Settings are saved on this device.',
    language: {
      label: 'Language',
      device: 'Device language',
      deviceHint: 'Now: {{language}}',
      en: 'English',
      it: 'Italiano',
    },
    theme: {
      label: 'Theme',
      body: 'The app follows the light or dark setting of your system.',
    },
    alerts: {
      label: 'Activity end alerts',
      sound: 'Sound',
      soundHint: 'Plays a sound when an activity ends.',
      notifications: 'Notifications',
      notificationsHint:
        'Shows a notification when an activity ends, if your browser allows it. The app asks for permission when a session starts.',
    },
    storageError: 'The setting could not be saved on this device. It applies until you close the app.',
  },
  account: {
    title: 'Account',
    lead: 'Accounts and sync arrive in a later version.',
    body: 'You do not need an account to use the timer. Your sequences and history stay on this device.',
    signIn: 'Sign in',
    unavailable: 'Not available yet',
  },
} as const;

type Widen<T> = { readonly [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };

export const uiIt: Widen<typeof uiEn> = {
  brand: 'SEQUENTIAL',
  skipToContent: 'Vai al contenuto principale',
  nav: {
    main: 'Principale',
    home: 'Home',
    brandHome: 'Sequential timer, vai alla Home',
    history: 'Cronologia',
    menu: 'Menu: impostazioni e account',
    settings: 'Impostazioni',
    account: 'Account',
  },
  placeholder: {
    title: 'Questa schermata non è ancora pronta',
    body: 'Arriva in una parte successiva di questa fase.',
    back: 'Vai alla Home',
  },
  notFound: {
    title: 'Pagina non trovata',
    body: 'Questo indirizzo non corrisponde a una schermata dell’app.',
  },
  home: {
    title: 'Home',
  },
  history: {
    title: 'Cronologia',
  },
  settings: {
    title: 'Impostazioni',
    lead: 'Le impostazioni sono salvate su questo dispositivo.',
    language: {
      label: 'Lingua',
      device: 'Lingua del dispositivo',
      deviceHint: 'Ora: {{language}}',
      en: 'English',
      it: 'Italiano',
    },
    theme: {
      label: 'Tema',
      body: 'L’app segue l’impostazione chiara o scura del sistema.',
    },
    alerts: {
      label: 'Avvisi a fine attività',
      sound: 'Suono',
      soundHint: 'Riproduce un suono quando un’attività finisce.',
      notifications: 'Notifiche',
      notificationsHint:
        'Mostra una notifica quando un’attività finisce, se il browser lo consente. L’app chiede il permesso all’avvio di una sessione.',
    },
    storageError:
      'Non è stato possibile salvare l’impostazione su questo dispositivo. Vale fino alla chiusura dell’app.',
  },
  account: {
    title: 'Account',
    lead: 'Account e sincronizzazione arrivano in una versione successiva.',
    body: 'Non serve un account per usare il timer. Sequenze e cronologia restano su questo dispositivo.',
    signIn: 'Accedi',
    unavailable: 'Non ancora disponibile',
  },
};
