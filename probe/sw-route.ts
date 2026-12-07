/** Whether the screen's service worker answers a GET: only the /screen page and the files it loads from this
 *  marketplace. Its calls (/screen/state, /screen/events, …) always go to the network. */
export function handles(url: URL, origin: string): boolean {
  return url.origin === origin && (url.pathname === '/screen' || url.pathname.startsWith('/static/design/'));
}
