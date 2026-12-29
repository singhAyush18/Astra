import React, { useMemo } from 'react';
import { GeoJSON, Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import {
  escapeHtml,
  formatDominancePercent,
  getFactionAccentColor,
  getStateCardMode,
} from '../../utils/stateDominionUtils';
import './StateDominionLayer.css';

const MEDAL_BY_RANK = {
  1: '👑',
  2: '🥈',
  3: '🥉',
};

function createStateMarkerIcon(stateData, mode) {
  if (mode === 'unclaimed') {
    const shortCode = escapeHtml((stateData.stateCode || '').replace('IN-', '') || stateData.name);
    const title = escapeHtml(`${stateData.name} — Unclaimed Territory`);
    return L.divIcon({
      className: 'state-dominion-icon-container',
      html: `
        <div class="sd-unclaimed-pill" title="${title}">
          <span class="sd-unclaimed-dot"></span>
          <span>${shortCode}</span>
          <span class="sd-unclaimed-sub">UNCLAIMED</span>
        </div>
      `,
      iconSize: [90, 20],
      iconAnchor: [45, 10],
      popupAnchor: [0, -10],
    });
  }

  const ruler = stateData.ruler;
  const accentColor = getFactionAccentColor(ruler?.faction);
  const rowsHtml = stateData.leaderboard
    .map((entry) => {
      const medal = MEDAL_BY_RANK[entry.rank] || `#${entry.rank}`;
      return `
        <div class="sd-rank-row rank-${entry.rank}">
          <div class="sd-rank-left">
            <span class="sd-rank-medal">${medal}</span>
            <div class="sd-player-meta">
              <span class="sd-player-name">${escapeHtml(entry.username)}</span>
              <span class="sd-player-role">${escapeHtml(entry.role)}</span>
            </div>
          </div>
          <div class="sd-rank-right">
            <span class="sd-stat-grids">${entry.claimedGrids} ${entry.claimedGrids === 1 ? 'Grid' : 'Grids'}</span>
            <span class="sd-stat-xp">${Number(entry.stateXp || 0).toLocaleString()} XP</span>
          </div>
        </div>
      `;
    })
    .join('');

  const rulerDomPct = ruler ? formatDominancePercent(ruler.dominanceScore) : '0.0%';

  return L.divIcon({
    className: 'state-dominion-icon-container',
    html: `
      <div class="sd-card-scene ${mode === 'compact-3d' ? 'is-compact' : ''}">
        <div class="sd-card-3d" style="border-color: ${accentColor};">
          <div class="sd-card-header">
            <span class="sd-state-title">${escapeHtml(stateData.name)}</span>
            <span class="sd-state-code">${escapeHtml(stateData.stateCode)}</span>
          </div>
          <div class="sd-podium-list">
            ${rowsHtml}
          </div>
          <div class="sd-card-footer">
            <span>${stateData.totalClaimedGrids} Claimed • ${Number(stateData.totalStateXp || 0).toLocaleString()} XP</span>
            <span class="sd-dominance-pill">DOM ${rulerDomPct}</span>
          </div>
        </div>
      </div>
    `,
    iconSize: [224, 150],
    iconAnchor: [112, 75],
    popupAnchor: [0, -68],
  });
}

function StateDominionMarker({ stateData, zoom }) {
  const map = useMap();
  const mode = getStateCardMode(stateData, zoom);

  const icon = useMemo(
    () => createStateMarkerIcon(stateData, mode),
    [stateData, mode]
  );

  const handleZoomToState = () => {
    if (stateData?.bbox && stateData.bbox.length === 4) {
      const [minLng, minLat, maxLng, maxLat] = stateData.bbox;
      map.flyToBounds(
        [
          [minLat, minLng],
          [maxLat, maxLng],
        ],
        { maxZoom: 11, padding: [30, 30], duration: 0.9 }
      );
    } else if (stateData?.center) {
      map.flyTo(stateData.center, 10, { animate: true, duration: 0.9 });
    }
  };

  if (!stateData?.center) return null;

  return (
    <Marker position={stateData.center} icon={icon} zIndexOffset={mode === 'unclaimed' ? 50 : 900}>
      <Popup>
        <div className="territory-popup-content">
          <div className="popup-header">
            <span className="popup-emoji">{stateData.status === 'claimed' ? '👑' : '🗺️'}</span>
            <h4>{stateData.name}</h4>
          </div>
          <div className="popup-details">
            <p><strong>Region:</strong> {stateData.category} ({stateData.stateCode})</p>
            <div className="sd-popup-summary">
              <span><strong>Claimed Grids:</strong> {stateData.totalClaimedGrids}</span>
              <span><strong>State XP:</strong> {Number(stateData.totalStateXp || 0).toLocaleString()}</span>
            </div>
            {stateData.leaderboard?.length > 0 ? (
              <div>
                {stateData.leaderboard.map((entry) => (
                  <div key={entry.userId} className="sd-popup-row">
                    <span>
                      {MEDAL_BY_RANK[entry.rank] || `#${entry.rank}`} <strong>{entry.username}</strong> ({entry.role})
                    </span>
                    <span>
                      {entry.claimedGrids}g • {Number(entry.stateXp || 0).toLocaleString()} XP • {formatDominancePercent(entry.dominanceScore)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p style={{ fontStyle: 'italic', color: '#94a3b8' }}>
                Unclaimed frontier — run inside this {stateData.category.toLowerCase()} to claim dominance.
              </p>
            )}
            <button type="button" className="sd-zoom-state-btn" onClick={handleZoomToState}>
              🔍 Zoom into {stateData.name}
            </button>
          </div>
        </div>
      </Popup>
    </Marker>
  );
}

function StateDominionLayer({ stateDominion, zoom }) {
  const states = useMemo(() => stateDominion?.states || [], [stateDominion]);
  const geojson = stateDominion?.geojson || null;

  const stateByCode = useMemo(() => {
    const map = new Map();
    for (const s of states) {
      map.set(s.stateCode, s);
    }
    return map;
  }, [states]);

  const geoStyle = (feature) => {
    const st = stateByCode.get(feature?.properties?.stateCode);
    const isClaimed = st?.status === 'claimed' && st?.ruler;
    const accent = isClaimed ? getFactionAccentColor(st.ruler.faction) : '#475569';
    return {
      color: accent,
      weight: isClaimed ? 2 : 1,
      opacity: isClaimed ? 0.9 : 0.45,
      fillColor: accent,
      fillOpacity: isClaimed ? 0.22 : 0.07,
      dashArray: isClaimed ? null : '4 4',
    };
  };

  if (!states.length) return null;

  return (
    <React.Fragment>
      {geojson && (
        <GeoJSON
          key={`india-geo-${stateDominion?.summary?.activeStates || 0}-${stateDominion?.summary?.totalClaimedGridsInIndia || 0}`}
          data={geojson}
          style={geoStyle}
        />
      )}
      {states.map((st) => (
        <StateDominionMarker key={st.stateCode} stateData={st} zoom={zoom} />
      ))}
    </React.Fragment>
  );
}

export default StateDominionLayer;
