import crypto from 'node:crypto';
import Store from 'electron-store';

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEY_LEN = 32;
const MIN_PASSWORD = 4;
const MAX_PASSWORD = 128;
const MAX_USERNAME = 32;

export interface AuthStatus {
  configured: boolean;
  username: string | null;
  lastLoginAt: string | null;
}

export interface AuthResult {
  ok: boolean;
  error?: string;
}

interface Account {
  username: string;
  /** hex */
  salt: string;
  /** hex scrypt hash of the password */
  hash: string;
  createdAt: string;
  lastLoginAt: string | null;
}

interface AuthStoreShape {
  account: Account | null;
}

/**
 * 本地账号只存在 `%APPDATA%/TodoBa/todoba-auth.json`，密码是 scrypt 加盐哈希，
 * 文件里看不到明文。它只是本机的一个「启动锁」，不参与任何网络校验。
 */
const store = new Store<AuthStoreShape>({
  name: 'todoba-auth',
  defaults: { account: null }
});

function derive(password: string, saltHex: string): Buffer {
  return crypto.scryptSync(
    Buffer.from(password, 'utf8'),
    Buffer.from(saltHex, 'hex'),
    KEY_LEN,
    SCRYPT_PARAMS
  );
}

function readAccount(): Account | null {
  const account = store.get('account');
  if (!account || typeof account !== 'object') return null;
  if (!account.username || !account.salt || !account.hash) return null;
  return account;
}

export function getAuthStatus(): AuthStatus {
  const account = readAccount();
  return {
    configured: !!account,
    username: account?.username ?? null,
    lastLoginAt: account?.lastLoginAt ?? null
  };
}

export function setupAccount(username: string, password: string): AuthResult {
  if (readAccount()) return { ok: false, error: '本地账号已存在，请直接登录或重置账号' };

  const name = String(username ?? '').trim();
  const pass = String(password ?? '');

  if (!name) return { ok: false, error: '请输入用户名' };
  if (name.length > MAX_USERNAME) return { ok: false, error: `用户名不能超过 ${MAX_USERNAME} 个字符` };
  if (pass.length < MIN_PASSWORD) return { ok: false, error: `密码至少 ${MIN_PASSWORD} 位` };
  if (pass.length > MAX_PASSWORD) return { ok: false, error: `密码不能超过 ${MAX_PASSWORD} 位` };

  const salt = crypto.randomBytes(32).toString('hex');
  const account: Account = {
    username: name,
    salt,
    hash: derive(pass, salt).toString('hex'),
    createdAt: new Date().toISOString(),
    lastLoginAt: null
  };
  store.set('account', account);
  return { ok: true };
}

export function login(username: string, password: string): AuthResult {
  const account = readAccount();
  if (!account) return { ok: false, error: '尚未设置本地账号' };

  const name = String(username ?? '').trim();
  const pass = String(password ?? '');

  const sameName = name.toLowerCase() === account.username.toLowerCase();
  const expected = Buffer.from(account.hash, 'hex');
  const actual = derive(pass, account.salt);
  const samePass = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);

  if (!sameName || !samePass) return { ok: false, error: '用户名或密码不正确' };

  const updated: Account = { ...account, lastLoginAt: new Date().toISOString() };
  store.set('account', updated);
  return { ok: true };
}

export function resetAccount(): AuthResult {
  store.set('account', null);
  return { ok: true };
}
