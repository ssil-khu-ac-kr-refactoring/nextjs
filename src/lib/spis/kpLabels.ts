const KP_BELOW_4 = '2 ≤ Kp < 4';
const KP_AT_LEAST_4 = 'Kp ≥ 4';

export const SPIS_KP_LABEL_ORDER = [KP_BELOW_4, KP_AT_LEAST_4];

export function formatSpisKp(code: string): string {
  switch (code) {
    // Both spellings of each bin are already used by the shared filters.
    case '2lt4':
    case '2 ~ 4':
      return KP_BELOW_4;
    case 'ge4':
    case '>= 4':
      return KP_AT_LEAST_4;
    default:
      return `${code} (구간 확인 필요)`;
  }
}
