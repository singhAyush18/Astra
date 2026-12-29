import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STATE_DOMINION_MAX_ZOOM,
  NATIONAL_CARD_COMPACT_ZOOM,
  isStateDominionZoom,
  getStateCardMode,
  formatDominancePercent,
  getFactionAccentColor,
} from '../src/utils/stateDominionUtils.js';

test('isStateDominionZoom activates at state/national zoom <= 8.5 and hides at tactical zoom > 8.5', () => {
  assert.equal(isStateDominionZoom(4.8), true);
  assert.equal(isStateDominionZoom(STATE_DOMINION_MAX_ZOOM), true);
  assert.equal(isStateDominionZoom(9), false);
  assert.equal(isStateDominionZoom(14.2), false);
});

test('getStateCardMode returns compact unclaimed indicator for empty states and scales 3D cards at wide zoom', () => {
  assert.equal(getStateCardMode({ status: 'unclaimed', leaderboard: [] }, 5), 'unclaimed');
  assert.equal(getStateCardMode(null, 7), 'unclaimed');

  const claimedState = {
    status: 'claimed',
    leaderboard: [{ rank: 1, username: 'Ruler1', claimedGrids: 2, stateXp: 900, dominanceScore: 1 }],
  };
  assert.equal(getStateCardMode(claimedState, NATIONAL_CARD_COMPACT_ZOOM - 0.5), 'compact-3d');
  assert.equal(getStateCardMode(claimedState, NATIONAL_CARD_COMPACT_ZOOM + 0.5), 'full-3d');
});

test('formatDominancePercent and getFactionAccentColor format cleanly', () => {
  assert.equal(formatDominancePercent(0.57), '57.0%');
  assert.equal(formatDominancePercent(0), '0.0%');
  assert.equal(getFactionAccentColor('The Obsidian Syndicate'), '#e11d48');
  assert.equal(getFactionAccentColor('Vanguard Zephyr'), '#06b6d4');
  assert.equal(getFactionAccentColor('Imperial Vanguard'), '#d4af37');
});

