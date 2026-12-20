import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

export type TokenKeyMap = Record<string, string>;

export class TokenCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TokenCryptoError';
  }
}

function decodeKey(base64Key: string): Buffer {
  const key = Buffer.from(base64Key.trim(), 'base64');
  if (key.length !== 32) {
    throw new TokenCryptoError('La clave de cifrado debe tener 32 bytes en base64 (AES-256).');
  }
  return key;
}

/** Genera una clave de 32 bytes aleatorios en base64 para GOOGLE_TOKEN_ENCRYPTION_KEY. */
export function generateEncryptionKey(): string {
  return randomBytes(32).toString('base64');
}

/**
 * Cifra un refresh token con AES-256-GCM.
 * Formato guardado: `<version>:<iv_base64>:<tag_base64>:<ciphertext_base64>`.
 */
export function encryptToken(plainText: string, base64Key: string, version = 'v1'): string {
  if (!plainText) throw new TokenCryptoError('No se puede cifrar un token vacío.');
  if (!/^v\d+$/.test(version)) throw new TokenCryptoError('La versión de clave debe tener el formato v1, v2, ...');
  const key = decodeKey(base64Key);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  const ciphertext = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${version}:${iv.toString('base64')}:${tag.toString('base64')}:${ciphertext.toString('base64')}`;
}

/**
 * Descifra un token cifrado. Acepta una clave única (asume v1) o un mapa { v1: key, v2: key }
 * para rotación: la versión viene en el propio texto cifrado.
 */
export function decryptToken(payload: string, keys: string | TokenKeyMap): string {
  const parts = String(payload ?? '').split(':');
  if (parts.length !== 4) throw new TokenCryptoError('Formato de token cifrado inválido.');
  const [version, ivB64, tagB64, ciphertextB64] = parts;
  if (!version || !ivB64 || !tagB64 || !ciphertextB64) {
    throw new TokenCryptoError('Formato de token cifrado inválido.');
  }
  const keyMap: TokenKeyMap = typeof keys === 'string' ? { v1: keys } : keys;
  const base64Key = keyMap[version];
  if (!base64Key) throw new TokenCryptoError(`No hay clave de cifrado configurada para la versión ${version}.`);
  const key = decodeKey(base64Key);
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const ciphertext = Buffer.from(ciphertextB64, 'base64');
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
    throw new TokenCryptoError('Formato de token cifrado inválido.');
  }
  try {
    const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new TokenCryptoError('No se pudo descifrar el token: clave incorrecta o dato alterado.');
  }
}

/** Indica la versión de clave con la que fue cifrado un token. */
export function tokenKeyVersion(payload: string): string | null {
  const version = String(payload ?? '').split(':')[0];
  return /^v\d+$/.test(version ?? '') ? (version as string) : null;
}
