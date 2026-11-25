import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * 本地 API Key 的静态加密（AES-256-GCM）。
 *
 * 密文格式：enc:v1:<iv base64>:<auth tag base64>:<ciphertext base64>
 * 密钥文件：data/.secret-key（32 字节随机数，位于已 gitignore 的 data/ 下）。
 *
 * 边界说明：密钥与数据库同处本机，能防的是「数据库文件被单独拷走/误提交」，
 * 防不住已获得本机文件读取权限的攻击者。真正的高强度方案应接入系统钥匙串。
 */

const SECRET_FILE = path.join(process.cwd(), 'data', '.secret-key');
const PREFIX = 'enc:v1:';

let cachedKey: Buffer | null = null;

function getKey(): Buffer {
  if (cachedKey) return cachedKey;

  fs.mkdirSync(path.dirname(SECRET_FILE), { recursive: true });

  try {
    const existing = fs.readFileSync(SECRET_FILE);
    if (existing.length === 32) {
      cachedKey = existing;
      return existing;
    }
  } catch {
    // 文件不存在或不可读，继续生成新密钥。
  }

  const key = crypto.randomBytes(32);
  fs.writeFileSync(SECRET_FILE, key, { mode: 0o600 });
  cachedKey = key;
  return key;
}

export function isEncryptedSecret(value: string): boolean {
  return value.startsWith(PREFIX);
}

export function encryptSecret(plain: string): string {
  if (!plain) return '';

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

/**
 * 解密；历史明文（无前缀）原样返回，便于旧数据平滑迁移。
 * 密钥文件丢失等异常由调用方处理。
 */
export function decryptSecret(stored: string): string {
  if (!stored) return '';
  if (!isEncryptedSecret(stored)) return stored;

  const parts = stored.slice(PREFIX.length).split(':');
  if (parts.length !== 3) {
    throw new Error('无法解密已保存的 API Key（密文格式异常）。');
  }

  const [ivBase64, tagBase64, dataBase64] = parts;
  const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(ivBase64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagBase64, 'base64'));

  return Buffer.concat([
    decipher.update(Buffer.from(dataBase64, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}
