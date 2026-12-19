import { cleanScores, type ScoreMap } from './constants';

const PBKDF2_ITERATIONS = 100_000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(length);
  const bytes = new Uint8Array(buffer);
  crypto.getRandomValues(bytes);
  return bytes;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function deriveAesAndVerifier(
  password: string,
  saltBytes: Uint8Array<ArrayBuffer>
): Promise<{ aesKey: CryptoKey; verifier: string }> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    512
  );
  const allBytes = new Uint8Array(derivedBits);
  const keySlice = allBytes.slice(0, 32);
  const verifierSlice = allBytes.slice(32, 64);

  const aesKey = await crypto.subtle.importKey(
    'raw',
    keySlice,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  return {
    aesKey,
    verifier: bytesToBase64(verifierSlice),
  };
}

async function deriveAesKeyOnly(
  password: string,
  saltBytes: Uint8Array<ArrayBuffer>
): Promise<CryptoKey> {
  const { aesKey } = await deriveAesAndVerifier(password, saltBytes);
  return aesKey;
}

export interface GeneratedOrganizerKeys {
  salt: string;
  verifier: string;
  publicKeySpki: string;
  wrappedPrivateKey: string;
  wrapIv: string;
  privateKey: CryptoKey;
  publicKey: CryptoKey;
}

export async function createOrganizerKeyBundle(
  password: string
): Promise<GeneratedOrganizerKeys> {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'RSA-OAEP',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['encrypt', 'decrypt']
  );

  const publicSpki = new Uint8Array(await crypto.subtle.exportKey('spki', keyPair.publicKey));
  const privatePkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', keyPair.privateKey));

  const saltBytes = randomBytes(16);
  const wrapIvBytes = randomBytes(12);
  const { aesKey, verifier } = await deriveAesAndVerifier(password, saltBytes);

  const wrappedPrivate = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: wrapIvBytes },
      aesKey,
      privatePkcs8
    )
  );

  return {
    salt: bytesToBase64(saltBytes),
    verifier,
    publicKeySpki: bytesToBase64(publicSpki),
    wrappedPrivateKey: bytesToBase64(wrappedPrivate),
    wrapIv: bytesToBase64(wrapIvBytes),
    privateKey: keyPair.privateKey,
    publicKey: keyPair.publicKey,
  };
}

export async function importOrganizerPublicKey(publicKeySpki: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'spki',
    base64ToBytes(publicKeySpki),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt']
  );
}

export async function unlockOrganizerPrivateKey(
  password: string,
  config: {
    salt: string;
    verifier: string;
    wrappedPrivateKey: string;
    wrapIv: string;
  }
): Promise<CryptoKey | null> {
  const saltBytes = base64ToBytes(config.salt);
  const { aesKey, verifier } = await deriveAesAndVerifier(password, saltBytes);
  if (!constantTimeEqual(verifier, config.verifier)) {
    return null;
  }
  try {
    const pkcs8Bytes = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(config.wrapIv) },
      aesKey,
      base64ToBytes(config.wrappedPrivateKey)
    );
    return crypto.subtle.importKey(
      'pkcs8',
      pkcs8Bytes,
      { name: 'RSA-OAEP', hash: 'SHA-256' },
      false,
      ['decrypt']
    );
  } catch {
    return null;
  }
}

export async function encryptScoresForJudge(
  scores: ScoreMap,
  judgePassword: string
): Promise<{ judgeCipher: string; judgeIv: string; judgeSalt: string }> {
  const saltBytes = randomBytes(16);
  const ivBytes = randomBytes(12);
  const aesKey = await deriveAesKeyOnly(judgePassword, saltBytes);
  const plaintext = new TextEncoder().encode(JSON.stringify(cleanScores(scores)));
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivBytes }, aesKey, plaintext)
  );
  return {
    judgeCipher: bytesToBase64(cipher),
    judgeIv: bytesToBase64(ivBytes),
    judgeSalt: bytesToBase64(saltBytes),
  };
}

export async function decryptScoresForJudge(
  payload: { judgeCipher: string; judgeIv: string; judgeSalt: string },
  judgePassword: string
): Promise<ScoreMap> {
  if (!payload.judgeCipher || !payload.judgeIv || !payload.judgeSalt) {
    return {};
  }
  const aesKey = await deriveAesKeyOnly(judgePassword, base64ToBytes(payload.judgeSalt));
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(payload.judgeIv) },
    aesKey,
    base64ToBytes(payload.judgeCipher)
  );
  const parsed: unknown = JSON.parse(new TextDecoder().decode(decrypted));
  return cleanScores(parsed);
}

export async function encryptScoresForOrganizer(
  scores: ScoreMap,
  organizerPublicKey: CryptoKey
): Promise<{ organizerCipher: string; organizerIv: string; organizerWrappedKey: string }> {
  const contentKey = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt']
  );
  const rawContentKey = new Uint8Array(await crypto.subtle.exportKey('raw', contentKey));
  const ivBytes = randomBytes(12);
  const plaintext = new TextEncoder().encode(JSON.stringify(cleanScores(scores)));

  const cipherBytes = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivBytes }, contentKey, plaintext)
  );
  const wrappedKeyBytes = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, organizerPublicKey, rawContentKey)
  );

  return {
    organizerCipher: bytesToBase64(cipherBytes),
    organizerIv: bytesToBase64(ivBytes),
    organizerWrappedKey: bytesToBase64(wrappedKeyBytes),
  };
}

export async function decryptScoresForOrganizer(
  payload: { organizerCipher: string; organizerIv: string; organizerWrappedKey: string },
  organizerPrivateKey: CryptoKey
): Promise<ScoreMap> {
  const rawContentKey = await crypto.subtle.decrypt(
    { name: 'RSA-OAEP' },
    organizerPrivateKey,
    base64ToBytes(payload.organizerWrappedKey)
  );
  const contentKey = await crypto.subtle.importKey(
    'raw',
    rawContentKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(payload.organizerIv) },
    contentKey,
    base64ToBytes(payload.organizerCipher)
  );
  const parsed: unknown = JSON.parse(new TextDecoder().decode(decrypted));
  return cleanScores(parsed);
}
