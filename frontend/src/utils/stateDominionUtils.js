export const STATE_DOMINION_MAX_ZOOM = 8.5;
export const NATIONAL_CARD_COMPACT_ZOOM = 6.0;
export const INDIA_CENTER = [22.5, 80.5];
export const INDIA_NATIONAL_ZOOM = 4.8;
export const INDIA_BOUNDS = [
  [6.5, 68.0],
  [36.5, 97.5],
];

/**
 * Determines whether the map is zoomed out to State/National dominion scale.
 */
export function isStateDominionZoom(zoom) {
  return Number(zoom) <= STATE_DOMINION_MAX_ZOOM;
}

/**
 * Determines visual density mode for a state marker to avoid oversized 36-card clutter:
 * - 'unclaimed': compact pill indicator for states with 0 eligible players
 * - 'compact-3d': scaled 3D card at wide national zoom (< 6.0)
 * - 'full-3d': full-size 3D profile card at state zoom (6.0 .. 8.5)
 */
export function getStateCardMode(stateData, zoom) {
  if (!stateData || stateData.status !== 'claimed' || !stateData.leaderboard?.length) {
    return 'unclaimed';
  }
  return Number(zoom) < NATIONAL_CARD_COMPACT_ZOOM ? 'compact-3d' : 'full-3d';
}

export function formatDominancePercent(score) {
  const pct = (Number(score) || 0) * 100;
  return `${pct.toFixed(1)}%`;
}

export function getFactionAccentColor(faction = '') {
  const f = faction.toLowerCase();
  if (f.includes('obsidian')) return '#e11d48';
  if (f.includes('zephyr')) return '#06b6d4';
  if (f.includes('iron')) return '#a855f7';
  if (f.includes('solar')) return '#f59e0b';
  if (f.includes('original')) return '#38bdf8';
  return '#d4af37';
}

export function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

