// Helpers de autenticación Google para el spike (OAuth propio + refresh + cifrado).
import { loadEnv, statePath, readJson, writeJson, requireEnv } from './lib.mjs';
import { decryptToken, encryptToken } from './crypto.mjs';

export const GOOGLE_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/drive.file',
];

export function googleConfig() {
  loadEnv();
  requireEnv(['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_TOKEN_ENCRYPTION_KEY']);
  return {
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    redirectUri: process.env.GOOGLE_SPIKE_REDIRECT_URI || 'http://localhost:53682/callback',
    key: process.env.GOOGLE_TOKEN_ENCRYPTION_KEY,
  };
}

export function tokensFile() {
  return statePath('google-tokens.json');
}

export function loadTokens() {
  const tokens = readJson(tokensFile(), null);
  if (!tokens) {
    console.error('No hay sesión guardada. Ejecuta primero: npm run google:login');
    process.exit(1);
  }
  return tokens;
}

export function saveTokens(tokens) {
  writeJson(tokensFile(), tokens, 0o600);
}

export async function requestTokenRefresh(refreshToken) {
  const { clientId, clientSecret } = googleConfig();
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      `No se pudo renovar el access token: ${data.error_description || data.error || 'HTTP ' + res.status}`
    );
    err.code = data.error || 'refresh_failed';
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Devuelve un access token válido, renovándolo con el refresh token cifrado si hace falta. */
export async function getAccessToken() {
  const { key } = googleConfig();
  const tokens = loadTokens();

  if (tokens.access_token && tokens.expires_at && Date.now() < tokens.expires_at - 60_000) {
    return tokens.access_token;
  }

  if (!tokens.refresh_token_encrypted) {
    throw new Error(
      'No hay refresh token guardado. Revoca el acceso de la app en https://myaccount.google.com/permissions y repite: npm run google:login'
    );
  }

  let refreshToken;
  try {
    refreshToken = decryptToken(tokens.refresh_token_encrypted, key);
  } catch (e) {
    throw new Error('No se pudo descifrar el refresh token guardado: ' + e.message);
  }

  const data = await requestTokenRefresh(refreshToken);
  tokens.access_token = data.access_token;
  tokens.expires_at = Date.now() + Number(data.expires_in || 3600) * 1000;
  tokens.last_refreshed_at = new Date().toISOString();
  if (data.refresh_token) {
    tokens.refresh_token_encrypted = encryptToken(data.refresh_token, key);
  }
  if (data.scope) tokens.scopes = String(data.scope).split(/\s+/).filter(Boolean);
  saveTokens(tokens);
  return tokens.access_token;
}
