/** Counts the files opened since the process started, so that opening one again is a new route. */
let opened = 0;

/** Whether an address is a `content:` URI, the kind another app hands over to be opened. */
export function isContentUri(value: string): boolean {
  return /^content:/i.test(value);
}

/**
 * Where the router goes for a URL the system hands to the app. A `content://` URI is a file another
 * app wants opened, so it goes to the import screen; any other URL (the dev client, the scheme of
 * the app, a route) goes where it was going. It never throws: on an error it goes home.
 */
export function routeForSystemPath(path: string): string {
  try {
    if (typeof path !== 'string') return '/';
    if (isContentUri(path)) return `/import?uri=${encodeURIComponent(path)}&at=${++opened}`;
    return path;
  } catch {
    return '/';
  }
}
