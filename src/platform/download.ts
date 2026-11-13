/**
 * Save text as a file through the browser download flow. In the Windows app
 * (WebView2) the same link download is used; whether WebView2 shows its
 * download prompt there is a device check (step 5a, UNVERIFIED).
 */
export function downloadText(fileName: string, text: string, type = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  // Give the browser time to start the download before the URL is released.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 10_000);
}
