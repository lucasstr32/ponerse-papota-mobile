import { routeForSystemPath } from '@/features/routine/intent';

export const redirectSystemPath = ({ path }: { path: string }) => routeForSystemPath(path);
