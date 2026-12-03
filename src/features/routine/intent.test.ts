import { isContentUri, routeForSystemPath } from '@/features/routine/intent';

function uriOf(route: string): string | null {
  const [path, query = ''] = route.split('?');
  expect(path).toBe('/import');
  return new URLSearchParams(query).get('uri');
}

describe('isContentUri', () => {
  it.each(['content://a', 'CONTENT://media/1', 'Content:x'])('accepts %p', (value) => {
    expect(isContentUri(value)).toBe(true);
  });

  it.each([
    'file:///data/x',
    'FILE:///x',
    'https://x.y/a',
    '/data/x',
    '',
    ' content://x',
    'contentx://a',
  ])('refuses %p', (value) => {
    expect(isContentUri(value)).toBe(false);
  });
});

describe('routeForSystemPath', () => {
  it.each([
    'content://com.whatsapp.provider.media/item/torso-pierna-4-dias.gymroutine',
    'content://com.google.android.apps.docs.storage/document/acc%3D1%3Bdoc%3Dencoded%3D%3D?x=1&y=2',
    'CONTENT://media/external/file/42',
  ])('sends %s to the import screen with the URI intact', (uri) => {
    expect(uriOf(routeForSystemPath(uri))).toBe(uri);
  });

  it('gives a different route each time the same file arrives', () => {
    const uri = 'content://media/external/file/42';
    const first = routeForSystemPath(uri);
    const second = routeForSystemPath(uri);
    expect(uriOf(first)).toBe(uri);
    expect(uriOf(second)).toBe(uri);
    const at = (route: string) => Number(new URLSearchParams(route.split('?')[1]).get('at'));
    for (const value of [at(first), at(second)]) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThan(0);
    }
    expect(at(second)).not.toBe(at(first));
    expect(second).not.toBe(first);
  });

  it.each([
    'gymtracker-development://expo-development-client/?url=http%3A%2F%2F192.168.0.2%3A8081',
    'gymtracker://backup',
    'gymtracker-preview:///import',
    '/backup',
    '/',
    '',
    'file:///data/user/0/x/y.gymroutine',
    // The import screen is the one that refuses a `file:` address.
    'gymtracker://import?uri=file%3A%2F%2F%2Fdata%2Fx.gymroutine',
  ])('leaves %p as it is', (path) => {
    expect(routeForSystemPath(path)).toBe(path);
  });

  it('never throws', () => {
    expect(routeForSystemPath(undefined as unknown as string)).toBe('/');
    expect(routeForSystemPath(null as unknown as string)).toBe('/');
  });
});
