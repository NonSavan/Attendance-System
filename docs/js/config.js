/**
 * config.js
 * Public, non-secret frontend configuration.
 *
 * PROD_API_URL is the deployed Google Apps Script Web App for the REAL
 * Google Sheets database. It is public by design (it is the API endpoint) and
 * contains NO credentials — authentication uses short-lived session tokens.
 *
 * By default the app ALWAYS uses the live backend, even when running on
 * localhost. To use the offline mock from local-dev/server.js instead, add
 * `?api=local` to the URL (localhost only) — see README.
 */
const PROD_API_URL = 'https://script.google.com/macros/s/AKfycbyZhj_ceCQn_Y_l9YbkkMpvSm3EqKWRDUjuYqZlh1lMoqbPdRbx_-uuEhhoIxtvdKDw/exec';

function useLocalMock() {
  try {
    const h = window.location.hostname;
    const isLocal = h === 'localhost' || h === '127.0.0.1';
    if (!isLocal) return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('api') === 'local' || localStorage.getItem('uams.api') === 'local';
  } catch (e) {
    return false;
  }
}

export const CONFIG = {
  APP_NAME: 'University Attendance Management System',
  APP_SHORT: 'NPIC',
  UNIVERSITY_NAME: 'NPIC',
  UNIVERSITY_FULL_NAME: 'National Polytechnic Institute of Cambodia',
  FACULTY_NAME: 'Computer Science',
  API_URL: useLocalMock() ? '/exec' : PROD_API_URL,
  STORAGE_KEY: 'uams.session.v1',
  REQUEST_TIMEOUT_MS: 30000
};
