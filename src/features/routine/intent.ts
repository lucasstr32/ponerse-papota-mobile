/**
 * Where the router goes for a URL the system hands to the app. A `content://` URI is a file another
 * app wants opened, so it goes to the import screen; any other URL (the dev client, the scheme of
 * the app, a route) goes where it was going. It never throws: on an error it goes home.
 */
export function routeForSystemPath(path: string): string {
  try {
    if (typeof path !== 'string') return '/';
    if (/^content:/i.test(path)) return `/import?uri=${encodeURIComponent(path)}`;
    return path;
  } catch {
    return '/';
  }
}
