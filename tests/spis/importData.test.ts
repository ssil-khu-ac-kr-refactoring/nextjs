import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizeDmspEnvironmentGroups } from '@/lib/spis/dmspEnvironment';
import { parseSpisImport } from '@/lib/spis/importData';
import { formatSpisKp } from '@/lib/spis/kpLabels';

function csvFile(headers: string[], ...rows: Array<Array<string | number>>) {
  return new File([[headers, ...rows].map((row) => row.join(',')).join('\n')], 'unit-test.csv');
}

const dmsp = {
  cond_Solar: 'SOLARmax',
  Kp: '2lt4',
  lat_center: '-81',
  ltime_center: '10.5',
  node0Material: 'Al',
  node2Material: 'KAPT',
  node: 0,
  type: '3U',
  resistance: 'R0',
  Potential: -1,
};

function dmspFile(...changes: Array<Partial<typeof dmsp>>) {
  return csvFile(Object.keys(dmsp), ...changes.map((change) => Object.values({ ...dmsp, ...change })));
}

const environmentChanges = [
  { Kp: 'ge4' },
  { cond_Solar: 'SOLARmin' },
  { lat_center: '-79' },
  { ltime_center: '11.5' },
];
for (const change of environmentChanges) {
  test(`DMSP-only distinguishes environments with different ${Object.keys(change)[0]}`, async () => {
    const { payload, summary, errors } = await parseSpisImport(dmspFile({}, change), 'DMSP_ONLY');
    assert.deepEqual(errors, []);
    assert.equal(summary.environmentCount, 2);
    assert.notEqual(payload[0].envId, payload[1].envId);
    assert.deepEqual(payload.map((row) => row.kp), ['2lt4', change.Kp ?? '2lt4']);
  });
}

test('DMSP-only counts materials and distinguishes node, second material, resistance and form within one environment', async () => {
  const { payload, summary, errors } = await parseSpisImport(dmspFile(
    {}, { node0Material: 'Gold' }, { node2Material: 'Epoxy' }, { node: 1 },
    { type: '6U' }, { resistance: 'infinite' },
  ), 'DMSP_ONLY');
  assert.deepEqual(errors, []);
  assert.equal(summary.validRows, 6);
  assert.equal(summary.environmentCount, 1);
  assert.equal(summary.materialCount, 2);
  assert.equal(summary.minMaterialsPerEnvironment, 2);
  assert.equal(summary.maxMaterialsPerEnvironment, 2);
  assert.equal(new Set(payload.map((row) => row.envId)).size, 1);
  assert.equal(payload[0].env, 'AUR');
  assert.ok(payload[0].envId);
});

test('DMSP-only rejects a duplicate regardless of the potential and numeric formatting', async () => {
  const { summary, errors } = await parseSpisImport(
    dmspFile({}, { Potential: -2, lat_center: '-81.0', ltime_center: '10.50' }), 'DMSP_ONLY',
  );
  assert.equal(summary.validRows, 1);
  assert.deepEqual(errors, ['Row 3: duplicate environment/material result.']);
});

test('DMSP-only environment IDs are stable across file order and independent of source IDs', async () => {
  const first = await parseSpisImport(dmspFile({}, { Kp: 'ge4' }), 'DMSP_ONLY');
  const second = await parseSpisImport(csvFile(
    ['env_id', ...Object.keys(dmsp)],
    ['source-2', ...Object.values({ ...dmsp, Kp: 'ge4' })],
    ['source-1', ...Object.values(dmsp)],
  ), 'DMSP_ONLY');
  assert.deepEqual(second.errors, []);
  assert.deepEqual(second.payload.map((row) => row.envId), first.payload.map((row) => row.envId).reverse());
});

test('DMSP-only reports incomplete environment columns and row values', async () => {
  const missingHeader = csvFile(['node0Material', 'Potential'], ['Al', -1]);
  await assert.rejects(
    parseSpisImport(missingHeader, 'DMSP_ONLY'),
    /Missing required columns: cond_Solar, Kp, lat_center\/Lat, ltime_center\/LT/,
  );
  const { errors, summary } = await parseSpisImport(dmspFile(
    { cond_Solar: '' }, { Kp: '' }, { lat_center: '' }, { ltime_center: 'invalid' },
    { lat_center: '91' }, { ltime_center: '24' },
  ), 'DMSP_ONLY');
  assert.equal(summary.environmentCount, 0);
  for (const message of [
    'cond_Solar is missing', 'Kp is missing', 'latitude is missing or not numeric',
    'LT is missing or not numeric', 'latitude must be in [-90, 90]', 'LT must be in [0, 24)',
  ]) assert.ok(errors.some((error) => error.includes(message)), message);
});

test('admin DMSP-only summary counts the same environments as the importer and flags incomplete legacy rows', async () => {
  const { payload, summary } = await parseSpisImport(dmspFile({}, { Kp: 'ge4' }), 'DMSP_ONLY');
  const groups = payload.map(({ condSolar, kp, lat, lt }) => ({ condSolar, kp, lat, lt, _count: { _all: 7 } }));
  assert.deepEqual(summarizeDmspEnvironmentGroups([
    ...groups,
    { ...groups[0], condSolar: ' SOLARmax ', _count: { _all: 2 } },
    { ...groups[0], kp: null, _count: { _all: 4 } },
    { ...groups[1], lat: null, _count: { _all: 3 } },
  ]), { environmentCount: summary.environmentCount, unidentifiedEnvironmentRowCount: 7 });
});

const plasmaColumns = ['e_n', 'e_T', 'i_n', 'i_T', 'DMSP_e_n', 'DMSP_e_T', 'DMSP_i_n', 'DMSP_i_T',
  'IRI_e_n', 'IRI_e_T', 'IRI_i_n', 'IRI_i_T'];
const plasmaValues = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

test('DMSP+IRI2016 keeps source IDs, env_id/material duplicates and separate plasma columns', async () => {
  const header = ['env_id', ...Object.keys(dmsp), ...plasmaColumns];
  const first = ['external-1', ...Object.values(dmsp), ...plasmaValues];
  const otherEnv = ['external-2', ...Object.values(dmsp), ...plasmaValues];
  const sameEnvAndMaterial = ['external-1', ...Object.values({ ...dmsp, Kp: 'ge4', node: 1 }), ...plasmaValues];
  const file = csvFile(header, first, otherEnv, sameEnvAndMaterial);
  const { payload, errors, summary } = await parseSpisImport(file, 'DMSP_IRI2016');
  assert.deepEqual(payload.map((row) => row.envId), ['external-1', 'external-2']);
  assert.deepEqual(payload.map(({ eN, dmspEN, iriEN }) => [eN, dmspEN, iriEN]), [[1, 5, 9], [1, 5, 9]]);
  assert.equal(summary.environmentCount, 2);
  assert.ok(errors.includes('Row 4: duplicate environment/material result.'));
  assert.ok(errors.includes('Expected 17626 valid rows, found 2.'));
  assert.ok(errors.includes('Expected 2518 environments, found 2.'));
  assert.ok(errors.some((error) => error.startsWith('Expected 7 materials per environment')));
  await assert.rejects(parseSpisImport(file, 'DMSP_ONLY'), /IRI2016 columns cannot be imported into DMSP_ONLY/);
});

test('Kp labels explain known bins, preserve the existing aliases and flag unfamiliar codes', () => {
  assert.equal(formatSpisKp('2lt4'), '2 ≤ Kp < 4');
  assert.equal(formatSpisKp('ge4'), 'Kp ≥ 4');
  assert.equal(formatSpisKp('2 ~ 4'), '2 ≤ Kp < 4');
  assert.equal(formatSpisKp('>= 4'), 'Kp ≥ 4');
  assert.equal(formatSpisKp('SOLARmin_Kpge4'), 'SOLARmin_Kpge4 (구간 확인 필요)');
});
