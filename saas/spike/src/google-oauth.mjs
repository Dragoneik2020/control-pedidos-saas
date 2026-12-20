// Spike OAuth Google: login (Authorization Code + PKCE), estado, refresh, whoami, revoke.
// Uso: node src/google-oauth.mjs <login|status|refresh|whoami|revoke>
import http from 'node:http';
import crypto from 'node:crypto';
import { loadEnv, ok, info, warn } from './lib.mjs';
import {
  GOOGLE_SCOPES,
  googleConfig,
  loadTokens,
  saveTokens,
  tokensFile,
} from './google-auth.mjs';
import { encryptToken, decryptToken } from './crypto.mjs';

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function decodeJwtPayload(jwt) {
  const parts = String(jwt || '').split('.');
  if (parts.length < 2) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

async function login() {
  const cfg = googleConfig();
  const redirect = new URL(cfg.redirectUri);
  const state = crypto.randomBytes(24).toString('base64url');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', cfg.clientId);
  authUrl.searchParams.set('redirect_uri', cfg.redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', GOOGLE_SCOPES.join(' '));
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('prompt', 'consent');
  authUrl.searchParams.set('include_granted_scopes', 'true');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');

  let finished = false;
  let timer = null;

  const server = http.createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url, cfg.redirectUri);
    } catch {
      res.writeHead(400);
      res.end('Bad request');
      return;
    }
    if (url.pathname !== redirect.pathname) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Ruta no encontrada');
      return;
    }
    if (finished) {
      res.writeHead(409, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Este flujo ya terminó.');
      return;
    }

    const send = (code, html) => {
      res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    };
    const finish = (code) => {
      finished = true;
      if (timer) clearTimeout(timer);
      setTimeout(() => {
        server.close(() => process.exit(code));
      }, 150);
    };

    const oauthError = url.searchParams.get('error');
    if (oauthError) {
      send(400, `<h1>Error de autorización</h1><pre>${escapeHtml(oauthError)}</pre>`);
      console.error(`\nGoogle devolvió error: ${oauthError}`);
      finish(1);
      return;
    }
    if (url.searchParams.get('state') !== state) {
      send(400, '<h1>Estado inválido</h1><p>Posible CSRF o pestaña vieja. Repite el login.</p>');
      console.error('\nEl parámetro state no coincide. Se aborta por seguridad.');
      finish(1);
      return;
    }
    const code = url.searchParams.get('code');
    if (!code) {
      send(400, '<h1>Falta el código</h1>');
      console.error('\nNo llegó el código de autorización.');
      finish(1);
      return;
    }

    try {
      const body = new URLSearchParams({
        code,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        redirect_uri: cfg.redirectUri,
        grant_type: 'authorization_code',
        code_verifier: codeVerifier,
      });
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      const tokenData = await tokenRes.json().catch(() => ({}));
      if (!tokenRes.ok) {
        throw new Error(
          tokenData.error_description || tokenData.error || `HTTP ${tokenRes.status}`
        );
      }

      const payload = decodeJwtPayload(tokenData.id_token);
      if (payload) {
        if (payload.aud !== cfg.clientId) {
          console.warn(`[WARN] aud del id_token no coincide con GOOGLE_CLIENT_ID`);
        }
        info(`Cuenta Google: ${payload.email || '(sin email)'} (sub: ${payload.sub || '?'})`);
      } else {
        warn('No se pudo decodificar el id_token (no afecta la prueba de Drive).');
      }

      const scopes = String(tokenData.scope || '').split(/\s+/).filter(Boolean);
      const hasRefresh = Boolean(tokenData.refresh_token);
      let encryptedPreview = null;
      let roundtripOk = null;
      if (hasRefresh) {
        const encrypted = encryptToken(tokenData.refresh_token, cfg.key);
        encryptedPreview = encrypted.slice(0, 28) + '…';
        roundtripOk = decryptToken(encrypted, cfg.key) === tokenData.refresh_token;
      }

      const save = {
        savedAt: new Date().toISOString(),
        email: payload?.email || null,
        sub: payload?.sub || null,
        scopes,
        token_type: tokenData.token_type || null,
        access_token: tokenData.access_token,
        expires_at: Date.now() + Number(tokenData.expires_in || 3600) * 1000,
        refresh_token_encrypted: hasRefresh
          ? encryptToken(tokenData.refresh_token, cfg.key)
          : null,
      };
      saveTokens(save);

      console.log('');
      if (!hasRefresh) {
        warn('Google NO entregó refresh_token. Revisa que la app esté publicada (no en Testing) y que el acceso no esté ya concedido; revócalo en https://myaccount.google.com/permissions y reintenta.');
      } else {
        ok(`Refresh token recibido y guardado CIFRADO en ${tokensFile()}`);
        console.log(`     Vista previa cifrada: ${encryptedPreview}`);
        ok(`Prueba de cifrado/descifrado: ${roundtripOk ? 'OK' : 'FALLÓ'}`);
      }
      console.log(`     Scopes concedidos: ${scopes.join(' ') || '(ninguno)'}`);
      console.log(`     Access token expira: ${new Date(save.expires_at).toISOString()}`);
      console.log('');
      console.log('Siguientes pasos:');
      console.log('  1) npm run google:whoami            (verifica el access token)');
      console.log('  2) npm run sheets:create            (crea hoja y prueba Sheets API)');
      console.log('  3) npm run google:refresh           (fuerza renovación con refresh token)');
      console.log('');

      send(
        200,
        '<!doctype html><html lang="es"><meta charset="utf-8"><title>Spike Google</title>' +
          '<body style="font-family:system-ui;background:#0f172a;color:#e2e8f0;padding:40px;text-align:center">' +
          '<h1>✅ Listo</h1><p>Ya puedes cerrar esta ventana y volver a la terminal.</p></body></html>'
      );
      finish(0);
    } catch (e) {
      console.error('\nERROR en el intercambio de código:', e.message);
      send(500, `<h1>Error</h1><pre>${escapeHtml(e.message)}</pre>`);
      finish(1);
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(Number(redirect.port || 80), '127.0.0.1', resolve);
  }).catch((e) => {
    console.error(`No se pudo abrir el servidor local en ${cfg.redirectUri}: ${e.message}`);
    console.error('¿Está ocupado el puerto? Cambia GOOGLE_SPIKE_REDIRECT_URI y registra la nueva URI en Google Cloud.');
    process.exit(1);
  });

  timer = setTimeout(() => {
    console.error('\nTiempo de espera agotado (5 minutos). No se recibió el callback de Google.');
    finished = true;
    server.close(() => process.exit(1));
  }, 5 * 60 * 1000);

  console.log('');
  console.log('Abre esta URL en tu navegador y autoriza con la cuenta Google de prueba:');
  console.log('');
  console.log(authUrl.toString());
  console.log('');
  console.log(`Esperando el callback en ${cfg.redirectUri} ...`);
}

function status() {
  const tokens = loadTokens();
  console.log(
    JSON.stringify(
      {
        email: tokens.email,
        sub: tokens.sub,
        savedAt: tokens.savedAt,
        scopes: tokens.scopes,
        accessTokenExpiresAt: tokens.expires_at ? new Date(tokens.expires_at).toISOString() : null,
        lastRefreshedAt: tokens.last_refreshed_at || null,
        refreshTokenStored: Boolean(tokens.refresh_token_encrypted),
        revokedAt: tokens.revokedAt || null,
      },
      null,
      2
    )
  );
}

async function refresh() {
  const tokens = loadTokens();
  if (!tokens.refresh_token_encrypted) {
    console.error('Este login no tiene refresh token guardado. Repite: npm run google:login');
    process.exit(1);
  }
  tokens.expires_at = 0; // fuerza el refresh
  saveTokens(tokens);
  try {
    const { getAccessToken } = await import('./google-auth.mjs');
    const access = await getAccessToken();
    ok(`Refresh OK. Access token renovado (largo ${access.length}).`);
    const saved = loadTokens();
    console.log(`     Renovado en: ${saved.last_refreshed_at}`);
  } catch (e) {
    console.error('ERROR al renovar:', e.message);
    if (e.code === 'invalid_grant') {
      console.error('Google respondió invalid_grant: el token fue revocado o expiró. Repite npm run google:login');
    }
    process.exit(1);
  }
}

async function whoami() {
  const { getAccessToken } = await import('./google-auth.mjs');
  const access = await getAccessToken();
  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${access}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`userinfo falló (${res.status}):`, data.error_description || data.error || '');
    process.exit(1);
  }
  ok(`Access token válido para: ${data.email} (${data.name || 'sin nombre'})`);
}

async function revoke() {
  const cfg = googleConfig();
  const tokens = loadTokens();
  if (!tokens.refresh_token_encrypted) {
    console.error('No hay refresh token guardado para revocar.');
    process.exit(1);
  }
  let refreshToken;
  try {
    refreshToken = decryptToken(tokens.refresh_token_encrypted, cfg.key);
  } catch (e) {
    console.error('No se pudo descifrar el refresh token:', e.message);
    process.exit(1);
  }
  const body = new URLSearchParams({ token: refreshToken });
  const res = await fetch('https://oauth2.googleapis.com/revoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) {
    console.error(`Revocación falló (${res.status}): ${await res.text()}`);
    process.exit(1);
  }
  tokens.revokedAt = new Date().toISOString();
  saveTokens(tokens);
  ok('Token revocado en Google.');
  console.log('Ahora ejecuta: npm run google:refresh');
  console.log('Debe fallar con invalid_grant (es lo esperado). Luego repite npm run google:login para reconectar.');
}

const command = process.argv[2];
loadEnv();

const commands = { login, status, refresh, whoami, revoke };
if (!command || !commands[command]) {
  console.log('Uso: node src/google-oauth.mjs <login|status|refresh|whoami|revoke>');
  process.exit(1);
}

Promise.resolve(commands[command]()).catch((e) => {
  console.error('\nERROR:', e.message);
  process.exit(1);
});
