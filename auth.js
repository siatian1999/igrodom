const encoder = new TextEncoder();
const day = 86400;
const hex = data => Array.from(new Uint8Array(data), byte => byte.toString(16).padStart(2, '0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export const digest = async value => hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const fail = (status, message) => { throw new HttpError(status, message); };
export function field(value, min, max, label) {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (clean.length < min || clean.length > max) fail(400, 'Проверьте поле «' + label + '».');
  return clean;
}
function equal(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}
async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: encoder.encode(salt), iterations: 100000, hash: 'SHA-256' }, key, 256));
}
const now = () => Math.floor(Date.now() / 1000);
const tokenFrom = request => request.headers.get('cookie')?.match(/(?:^|;\s*)igrodom=([0-9a-f]{64})(?:;|$)/)?.[1];
const cookie = (request, token, age) => 'igrodom=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + age
  + (new URL(request.url).protocol === 'https:' ? '; Secure' : '');

export async function identity(db, request) {
  const token = tokenFrom(request);
  if (!token) return null;
  return db.prepare('SELECT u.id,u.name,u.email,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires>?')
    .bind(await digest(token), now()).first();
}

async function startSession(db, request, user) {
  const token = random();
  const old = tokenFrom(request);
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires<=? OR token_hash=?').bind(now(), old ? await digest(old) : ''),
    db.prepare('INSERT INTO sessions VALUES (?,?,?)').bind(await digest(token), user.id, now() + day * 7)
  ]);
  return { user, header: cookie(request, token, day * 7) };
}

export async function signOut(db, request) {
  const token = tokenFrom(request);
  if (token) await db.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await digest(token)).run();
  return cookie(request, '', 0);
}

async function rateLimit(db, request, action, email) {
  const window = Math.floor(now() / 900);
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  const keys = [await digest(action + ':ip:' + ip), await digest(action + ':email:' + email)];
  const counts = await db.batch([
    db.prepare('DELETE FROM auth_attempts WHERE window < ?').bind(window - 1),
    ...keys.map(key => db.prepare('INSERT INTO auth_attempts VALUES (?,?,1) ON CONFLICT(key,window) DO UPDATE SET count=count+1 RETURNING count').bind(key, window))
  ]);
  if (counts[1].results[0].count > 45 || counts[2].results[0].count > 12) {
    fail(429, 'Слишком много попыток. Попробуйте через несколько минут.');
  }
}

export async function authenticate(db, request, input, action, env) {
  const email = field(input.email, 5, 180, 'Электронная почта').toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Укажите корректную электронную почту.');
  const password = input.password;
  if (typeof password !== 'string' || password.length < 10 || password.length > 128) {
    fail(400, 'Пароль должен содержать от 10 до 128 символов.');
  }
  await rateLimit(db, request, action, email);
  if (action === 'login') {
    const row = await db.prepare('SELECT id,name,email,role,salt,password_hash FROM users WHERE email=?').bind(email).first();
    const computed = await passwordHash(password, row?.salt ?? 'unused-salt-for-missing-user');
    if (!row || !equal(computed, row.password_hash)) fail(401, 'Неверная почта или пароль.');
    const { salt, password_hash, ...user } = row;
    return startSession(db, request, user);
  }
  const name = field(input.name, 2, 80, 'Имя');
  const id = crypto.randomUUID();
  const salt = random();
  const admin = action === 'setup';
  if (admin) {
    const code = typeof input.code === 'string' && input.code.length <= 256 ? input.code.trim() : '';
    if (!env.ADMIN_SETUP_CODE || !equal(await digest(code), await digest(env.ADMIN_SETUP_CODE))) {
      fail(403, 'Неверный код настройки.');
    }
  }
  const role = admin ? 'admin' : 'customer';
  const hash = await passwordHash(password, salt);
  const statement = admin
    ? "INSERT OR IGNORE INTO users (id,name,email,salt,password_hash,role) SELECT ?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM users WHERE role='admin')"
    : "INSERT OR IGNORE INTO users (id,name,email,salt,password_hash,role) VALUES (?,?,?,?,?,?)";
  const user = { id, name, email, role };
  const result = await db.prepare(statement).bind(id, name, email, salt, hash, role).run();
  if (!result.meta.changes) fail(409, admin ? 'Администратор уже создан или эта почта занята.' : 'Аккаунт с такой почтой уже существует.');
  return startSession(db, request, user);
}
