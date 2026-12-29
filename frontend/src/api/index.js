// ===== Centralized API Configuration =====
// Change BASE_URL here when deploying to production.
// In development, Vite proxy handles /api -> localhost:5000

const BASE_URL = import.meta.env.VITE_API_URL || '';

// ── Core fetch wrapper ──
const apiFetch = async (endpoint, options = {}) => {
  const url = `${BASE_URL}${endpoint}`;
  const storedToken = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
  const authHeader = storedToken ? { Authorization: `Bearer ${storedToken}` } : {};

  const finalOptions = {
    ...options,
    headers: {
      ...authHeader,
      ...(options.headers || {}),
    },
    credentials: 'include', // Automatically send cookies
  };
  const response = await fetch(url, finalOptions);

  // If server automatically refreshed the session token, update localStorage silently
  const refreshedToken = response.headers.get('x-refreshed-token');
  if (refreshedToken && typeof window !== 'undefined') {
    localStorage.setItem('token', refreshedToken);
  }

  // If unauthorized on a protected endpoint, notify application state
  if (
    response.status === 401 &&
    !endpoint.includes('/api/v2/auth/login') &&
    !endpoint.includes('/api/v2/auth/register') &&
    !endpoint.includes('/api/v2/auth/verify-email') &&
    !endpoint.includes('/api/v2/auth/forgot-password') &&
    !endpoint.includes('/api/v2/auth/reset-password')
  ) {
    try {
      const cloned = response.clone();
      cloned.json().then((data) => {
        window.dispatchEvent(
          new CustomEvent('auth:unauthorized', {
            detail: {
              sessionExpired: data?.sessionExpired,
              message: (data?.message && data.message !== 'No token provided') ? data.message : 'Please log in to continue.',
            },
          })
        );
      }).catch(() => {
        window.dispatchEvent(
          new CustomEvent('auth:unauthorized', {
            detail: { message: 'Session expired. Please log in again.' },
          })
        );
      });
    } catch {
      // ignore
    }
  }

  return response;
};

// ── Helper to build auth headers ──
const authHeaders = (token, extra = {}) => {
  const t = token || (typeof window !== 'undefined' ? localStorage.getItem('token') : null);
  return {
    ...(t ? { Authorization: `Bearer ${t}` } : {}),
    ...extra,
  };
};

const jsonAuthHeaders = (token, extra = {}) => {
  const t = token || (typeof window !== 'undefined' ? localStorage.getItem('token') : null);
  return {
    'Content-Type': 'application/json',
    ...(t ? { Authorization: `Bearer ${t}` } : {}),
    ...extra,
  };
};

// ===== Auth APIs =====
export const authAPI = {
  login: (email, password) =>
    apiFetch('/api/v2/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    }),

  logout: () =>
    apiFetch('/api/v2/auth/logout', {
      method: 'POST',
    }),

  getMe: () =>
    apiFetch('/api/v2/auth/me'),

  register: (username, email, password) =>
    apiFetch('/api/v2/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, email, password }),
    }),

  updateProfile: (token, { username, profilePicture, faction, motto }) =>
    apiFetch('/api/v2/auth/profile', {
      method: 'PUT',
      headers: jsonAuthHeaders(token),
      body: JSON.stringify({ username, profilePicture, faction, motto }),
    }),

  verifyEmail: (token) =>
    apiFetch(`/api/v2/auth/verify-email?token=${token}`),

  resendVerification: (email) =>
    apiFetch('/api/v2/auth/resend-verification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    }),
  forgotPassword: (email) =>
    apiFetch('/api/v2/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    }),
  verifyResetToken: (token) =>
    apiFetch(`/api/v2/auth/verify-reset-token?token=${encodeURIComponent(token)}`),
  resetPassword: (token, newPassword) =>
    apiFetch('/api/v2/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, newPassword }),
    }),
  requestPasswordChangeOtp: (token, currentPassword) =>
    apiFetch('/api/v2/auth/change-password/request-otp', {
      method: 'POST',
      headers: jsonAuthHeaders(token),
      body: JSON.stringify({ currentPassword }),
    }),
  changePassword: (token, { currentPassword, newPassword, otpCode }) =>
    apiFetch('/api/v2/auth/change-password', {
      method: 'PUT',
      headers: jsonAuthHeaders(token),
      body: JSON.stringify({ currentPassword, newPassword, otpCode }),
    }),
};

// ===== Runs APIs =====
export const runsAPI = {
  getAll: (token) =>
    apiFetch('/api/v2/runs', {
      headers: authHeaders(token),
    }),

  start: (token, { lat, lng }) =>
    apiFetch('/api/v2/runs/start', {
      method: 'POST',
      headers: jsonAuthHeaders(token),
      body: JSON.stringify({ lat, lng }),
    }),

  updateLocation: (token, runId, { lat, lng, duration }) =>
    apiFetch(`/api/v2/runs/${runId}/location`, {
      method: 'PATCH',
      headers: jsonAuthHeaders(token),
      body: JSON.stringify({ lat, lng, duration }),
    }),

  end: (token, runId, options = {}) => {
    const payload = typeof options === 'number' ? { duration: options } : options;
    return apiFetch(`/api/v2/runs/${runId}/end`, {
      method: 'PATCH',
      headers: jsonAuthHeaders(token),
      body: JSON.stringify(payload),
    });
  },

  delete: (token, runId) =>
    apiFetch(`/api/v2/runs/${runId}`, {
      method: 'DELETE',
      headers: authHeaders(token),
    }),

  generateDebrief: (token, runId) =>
    apiFetch(`/api/v2/runs/${runId}/debrief`, {
      method: 'POST',
      headers: jsonAuthHeaders(token),
    }),
};

// ===== Agents APIs =====
export const agentsAPI = {
  getStatus: () =>
    apiFetch('/api/v2/agents/status'),

  getCoachDebrief: (token, telemetry) =>
    apiFetch('/api/v2/agents/coach-debrief', {
      method: 'POST',
      headers: jsonAuthHeaders(token),
      body: JSON.stringify(telemetry),
    }),
};

// ===== Stats APIs =====
export const statsAPI = {
  getRunStats: (token) =>
    apiFetch('/api/v2/stats/runs', {
      headers: authHeaders(token),
    }),

  getGamification: (token) =>
    apiFetch('/api/v2/stats/gamification', {
      headers: authHeaders(token),
    }),

  getGlobalLeaderboard: (token) =>
    apiFetch('/api/v2/stats/leaderboard/global', {
      headers: authHeaders(token),
    }),
};

// ===== Territory APIs =====
export const territoryAPI = {
  getAll: (token, params = null) => {
    const lat = params?.lat !== undefined ? params.lat : params?.latitude;
    const lng = params?.lng !== undefined ? params.lng : params?.longitude;
    const query = (lat !== undefined && lng !== undefined)
      ? `?lat=${lat}&lng=${lng}`
      : '';
    return apiFetch(`/api/v2/territories${query}`, {
      headers: authHeaders(token),
    });
  },

  getMine: (token) =>
    apiFetch('/api/v2/territories/my', {
      headers: authHeaders(token),
    }),

  getMyProgress: (token) =>
    apiFetch('/api/v2/territories/my-progress', {
      headers: authHeaders(token),
    }),

  getDetails: (token, gridId) =>
    apiFetch(`/api/v2/territories/${gridId}`, {
      headers: authHeaders(token),
    }),

  getStateDominion: (token, { includeGeo = true, stateCode = null, refresh = false } = {}) => {
    const params = new URLSearchParams();
    if (includeGeo) params.set('includeGeo', 'true');
    if (stateCode) params.set('stateCode', stateCode);
    if (refresh) params.set('refresh', 'true');
    const qs = params.toString();
    return apiFetch(`/api/v2/territories/state-dominion${qs ? `?${qs}` : ''}`, {
      headers: authHeaders(token),
    });
  },

  nameTerritory: (token, territoryId, name) =>
    apiFetch(`/api/v2/territories/${territoryId}/name`, {
      method: 'PUT',
      headers: jsonAuthHeaders(token),
      body: JSON.stringify({ name }),
    }),
};

// ===== Clan APIs =====
export const clanAPI = {
  getAll: (token) =>
    apiFetch('/api/v2/clans', {
      headers: authHeaders(token),
    }),

  create: (token, { name, description }) =>
    apiFetch('/api/v2/clans', {
      method: 'POST',
      headers: jsonAuthHeaders(token),
      body: JSON.stringify({ name, description }),
    }),

  join: (token, clanId) =>
    apiFetch(`/api/v2/clans/${clanId}/join`, {
      method: 'POST',
      headers: authHeaders(token),
    }),
};

// ===== Notification APIs =====
export const notificationsAPI = {
  getAll: (token, { unreadOnly = false, page = 1, limit = 30 } = {}) =>
    apiFetch(`/api/v2/notifications?unreadOnly=${unreadOnly}&page=${page}&limit=${limit}`, {
      headers: authHeaders(token),
    }),

  markAsRead: (token, id) =>
    apiFetch(`/api/v2/notifications/${id}/read`, {
      method: 'PUT',
      headers: authHeaders(token),
    }),

  markAllAsRead: (token) =>
    apiFetch('/api/v2/notifications/mark-all-read', {
      method: 'PUT',
      headers: authHeaders(token),
    }),

  delete: (token, id) =>
    apiFetch(`/api/v2/notifications/${id}`, {
      method: 'DELETE',
      headers: authHeaders(token),
    }),
};

