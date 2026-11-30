interface DmspEnvironment {
  condSolar: string | null;
  kp: string | null;
  lat: number | null;
  lt: number | null;
}

export function getDmspEnvironmentId({ condSolar, kp, lat, lt }: DmspEnvironment): string | null {
  const solar = condSolar?.trim();
  const kpCode = kp?.trim();
  if (!solar || !kpCode) return null;
  if (lat === null || !Number.isFinite(lat) || lat < -90 || lat > 90) return null;
  if (lt === null || !Number.isFinite(lt) || lt < 0 || lt >= 24) return null;

  return 'DMSP_ONLY:' + JSON.stringify([solar, kpCode, lat, lt]);
}

export function summarizeDmspEnvironmentGroups(
  groups: ReadonlyArray<DmspEnvironment & { _count: { _all: number } }>,
) {
  const environments = new Set<string>();
  let unidentifiedEnvironmentRowCount = 0;
  for (const group of groups) {
    const id = getDmspEnvironmentId(group);
    if (id === null) unidentifiedEnvironmentRowCount += group._count._all;
    else environments.add(id);
  }
  return { environmentCount: environments.size, unidentifiedEnvironmentRowCount };
}
