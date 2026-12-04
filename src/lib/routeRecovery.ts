export const LAST_APP_ROUTE_KEY = "haazir-last-app-route";

const recoverablePath = /^\/(?:cart|orders|notifications|vendor|campus|admin|vendor-application|restaurant\/[^/]+|order\/[^/]+)$/;

export const isRecoverableAppPath = (path: string) => recoverablePath.test(path);

export const getDiscardedRoute = (
  wasDiscardedOrReloaded: boolean,
  currentPath: string,
  savedPath: string | null,
) => wasDiscardedOrReloaded && currentPath === "/" && savedPath && isRecoverableAppPath(savedPath)
  ? savedPath
  : null;
