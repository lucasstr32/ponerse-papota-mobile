import { routeForSystemPath } from '@/features/routine/intent';

function uriOf(route: string): string | null {
  const [path, query = ''] = route.split('?');
  expect(path).toBe('/import');
  return new URLSearchParams(query).get('uri');
}

describe('routeForSystemPath', () => {
  it.each([
    'content://com.whatsapp.provider.media/item/torso-pierna-4-dias.gymroutine',
    'content://com.google.android.apps.docs.storage/document/acc%3D1%3Bdoc%3Dencoded%3D%3D?x=1&y=2',
    'CONTENT://media/external/file/42',
  ])('sends %s to the import screen with the URI intact', (uri) => {
    expect(uriOf(routeForSystemPath(uri))).toBe(uri);
  });

  it.each([
    'gymtracker-development://expo-development-client/?url=http%3A%2F%2F192.168.0.2%3A8081',
    'gymtracker://backup',
    'gymtracker-preview:///import',
    '/backup',
    '/',
    '',
    'file:///data/user/0/x/y.gymroutine',
  ])('leaves %p as it is', (path) => {
    expect(routeForSystemPath(path)).toBe(path);
  });

  it('never throws', () => {
    expect(routeForSystemPath(undefined as unknown as string)).toBe('/');
    expect(routeForSystemPath(null as unknown as string)).toBe('/');
  });
});
