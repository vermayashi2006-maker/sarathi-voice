import axios from 'axios';

const KEY = 'sarathi.tokens';
export const tokens = {
  get: () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } },
  set: (t) => localStorage.setItem(KEY, JSON.stringify({ accessToken: t.accessToken, refreshToken: t.refreshToken })),
  clear: () => localStorage.removeItem(KEY),
};

export const api = axios.create({ baseURL: `${import.meta.env.VITE_API_URL || ''}/api`, timeout: 20000, headers: { 'Content-Type': 'application/json' } });

api.interceptors.request.use((cfg) => {
  const t = tokens.get();
  if (t?.accessToken) cfg.headers.Authorization = `Bearer ${t.accessToken}`;
  return cfg;
});

let refreshing = null; // single-flight refresh so parallel 401s share one rotation
async function refreshTokens() {
  const t = tokens.get();
  if (!t?.refreshToken) throw new Error('no refresh token');
  const res = await axios.post(`${api.defaults.baseURL}/auth/refresh`, { refreshToken: t.refreshToken });
  tokens.set(res.data.data);
  return res.data.data;
}

const toError = (err) => {
  const e = err.response?.data?.error;
  const out = new Error(e?.message || (err.code === 'ECONNABORTED' ? 'Server ne jawab nahi diya. Dobara try karein.' : 'Network problem. Internet check karein.'));
  out.code = e?.code || 'NETWORK_ERROR';
  out.status = err.response?.status || 0;
  out.details = e?.details;
  out.network = !err.response;
  return out;
};

api.interceptors.response.use(
  (res) => (res.config.responseType === 'blob' ? res.data : res.data?.data),
  async (err) => {
    const cfg = err.config;
    const code = err.response?.data?.error?.code;
    if (err.response?.status === 401 && ['TOKEN_EXPIRED', 'INVALID_TOKEN', 'NO_TOKEN'].includes(code) && cfg && !cfg._retried && !cfg.url.includes('/auth/')) {
      cfg._retried = true;
      try {
        refreshing = refreshing || refreshTokens().finally(() => { refreshing = null; });
        await refreshing;
        return api(cfg);
      } catch {
        tokens.clear();
        window.dispatchEvent(new CustomEvent('sarathi:session-expired')); // AuthContext redirects to login; drafts stay in localStorage
      }
    }
    return Promise.reject(toError(err));
  },
);

const q = (params) => ({ params: Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== '' && v !== null)) });

export const authApi = {
  register: (b) => api.post('/auth/register', b), login: (b) => api.post('/auth/login', b), me: () => api.get('/auth/me'),
  logout: (refreshToken) => api.post('/auth/logout', { refreshToken }), forgot: (email) => api.post('/auth/forgot-password', { email }),
  reset: (b) => api.post('/auth/reset-password', b), change: (b) => api.post('/auth/change-password', b),
};
export const bizApi = {
  get: () => api.get('/business'), update: (b) => api.put('/business', b), settings: () => api.get('/settings'), saveSettings: (b) => api.put('/settings', b),
  loadDemo: () => api.post('/business/demo-data'), clearDemo: () => api.delete('/business/demo-data'), categories: () => api.get('/categories'),
  addCategory: (name) => api.post('/categories', { name }), delCategory: (id) => api.delete(`/categories/${id}`), exportAll: () => api.get('/export'),
  deleteAccount: (b) => api.delete('/account', { data: b }), audit: (p) => api.get('/audit', q(p)),
};
export const dashApi = { summary: (days, lang) => api.get('/dashboard/summary', q({ days, lang })) };
export const custApi = {
  list: (p) => api.get('/customers', q(p)), get: (id) => api.get(`/customers/${id}`), create: (b) => api.post('/customers', b), update: (id, b) => api.put(`/customers/${id}`, b),
  remove: (id) => api.delete(`/customers/${id}`), ledger: (id) => api.get(`/customers/${id}/ledger`), reminder: (id, lang) => api.get(`/customers/${id}/reminder`, q({ lang })),
  ledgerFile: (id, format) => api.get(`/customers/${id}/ledger`, { params: { format }, responseType: 'blob' }), ledgerText: (id) => api.get(`/customers/${id}/ledger`, { params: { format: 'text' } }),
};
export const salesApi = { list: (p) => api.get('/sales', q(p)), create: (b) => api.post('/sales', b) };
export const expApi = { list: (p) => api.get('/expenses', q(p)), create: (b) => api.post('/expenses', b) };
export const creditApi = { list: (p) => api.get('/credits', q(p)), credit: (b) => api.post('/credits', b), repay: (b) => api.post('/credits/repayment', b) };
export const undoApi = (id, kind) => api.post(`/transactions/${id}/undo`, { kind, confirm: true });
export const invApi = {
  list: (p) => api.get('/products', q(p)), create: (b) => api.post('/products', b), update: (id, b) => api.put(`/products/${id}`, b), remove: (id) => api.delete(`/products/${id}`),
  move: (b) => api.post('/inventory/movement', b), movements: (id, p) => api.get(`/products/${id}/movements`, q(p)), low: () => api.get('/inventory/low-stock'),
};
export const voiceApi = {
  understand: (b) => api.post('/voice/understand', b), confirm: (b) => api.post('/voice/confirm', b), cancel: (pendingActionId) => api.post('/voice/cancel', { pendingActionId }),
  edit: (id, b) => api.patch(`/voice/pending/${id}`, b), history: (p) => api.get('/voice/history', q(p)),
};
export const reportApi = {
  daily: (p) => api.get('/reports/daily', q(p)), weekly: (p) => api.get('/reports/weekly', q(p)), monthly: (p) => api.get('/reports/monthly', q(p)),
  range: (p) => api.get('/reports/range', q(p)), file: (p) => api.get('/reports/export', { params: p, responseType: 'blob' }),
};

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
