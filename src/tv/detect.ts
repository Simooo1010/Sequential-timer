/** The TV app (a WebView shell around the website) appends this to its user agent. */
const TV_MARK = /\bStepClockTV\/\d+/;

export function isTvUserAgent(userAgent: string): boolean {
  return TV_MARK.test(userAgent);
}

export function isTv(): boolean {
  return typeof navigator !== 'undefined' && isTvUserAgent(navigator.userAgent);
}
