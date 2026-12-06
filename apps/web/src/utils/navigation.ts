/**
 * Resolves a single active sidebar route target using longest-prefix matching so
 * nested routes (e.g. `/app/devices/add` vs `/app/devices`) never highlight two
 * navigation buttons simultaneously.
 */
export function resolveActiveNavTarget(
  targets: readonly string[],
  pathname: string,
  indexTarget?: string
): string | null {
  const cleanPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (indexTarget && cleanPath === indexTarget) {
    return indexTarget;
  }

  const matches = targets
    .filter((to) => to !== indexTarget)
    .filter((to) => cleanPath === to || cleanPath.startsWith(`${to}/`))
    .sort((a, b) => b.length - a.length);

  if (matches.length > 0) {
    return matches[0];
  }

  return indexTarget && cleanPath === indexTarget ? indexTarget : null;
}
