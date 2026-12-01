import { authenticate, fail, field, HttpError, identity, signOut } from './auth.js';
import { seed } from './seed.js';

const statuses = ['new','processing','completed','cancelled'];
const roles = ['customer','manager','admin'];
const productFields = 'id,category,name,description,age,image,label,price,stock,active';

function json(payload, status = 200, cookie) {
  return Response.json(payload, {status, headers: {'cache-control':'no-store', 'x-content-type-options':'nosniff', ...(cookie ? {'set-cookie': cookie} : {})}});
}
async function payload(request) {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') fail(415,'Ожидается запрос в формате JSON.');
  const content = await request.text();
  if (content.length > 20000) fail(413,'Запрос слишком большой.');
  try {
    const value = JSON.parse(content);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {}
  fail(400,'Проверьте данные запроса.');
}
const all = async (statement) => (await statement.all()).results;
const required = (user, allowed = roles) => {
  if (!user) fail(401,'Войдите в аккаунт, чтобы продолжить.');
  if (!allowed.includes(user.role)) fail(403,'Недостаточно прав для этого действия.');
};

async function listOrders(db, owner) {
  const projection = 'o.id,o.status,o.address,o.phone,o.created_at,u.name,u.email';
  return all(db.prepare(`SELECT ${projection},
    (SELECT SUM(price*quantity) FROM order_items WHERE order_id=o.id) AS total,
    (SELECT json_group_array(json_object('name',name,'quantity',quantity,'price',price)) FROM order_items WHERE order_id=o.id) AS items
    FROM orders o JOIN users u ON u.id=o.user_id
    ${owner ? 'WHERE o.user_id=?' : ''}
    ORDER BY o.created_at DESC,o.id DESC`).bind(...(owner ? [owner] : [])));
}
async function order(db, user, input) {
  const phone = field(input.phone, 6, 30, 'Телефон');
  const address = field(input.address, 8, 240, 'Адрес доставки');
  if (!/^[+\d ()-]+$/.test(phone) || phone.replace(/\D/g,'').length < 6) fail(400,'Укажите корректный телефон.');
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 40) fail(400,'Проверьте товары в корзине.');
  const seen = new Set();
  const id = input.requestId ?? crypto.randomUUID();
  if (typeof id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) fail(400,'Обновите форму заказа и повторите попытку.');
  const entries = input.items.map(item => {
    const productId = item?.id;
    const quantity = item?.quantity;
    if (typeof productId !== 'string' || productId.length > 50 || seen.has(productId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      fail(400,'Проверьте количество товаров.');
    }
    seen.add(productId);
    return db.prepare(`INSERT INTO order_items (order_id,product_id,name,price,quantity)
      VALUES (?,?,(SELECT name FROM products WHERE id=?),(SELECT price FROM products WHERE id=?),?)`)
      .bind(id, productId, productId, productId, quantity);
  });
  try {
    await db.batch([db.prepare('INSERT INTO orders (id,user_id,phone,address) VALUES (?,?,?,?)').bind(id,user.id,phone,address), ...entries]);
  } catch (error) {
    if (/UNIQUE constraint failed: orders.id/i.test(error.message)) {
      if (await db.prepare('SELECT id FROM orders WHERE id=? AND user_id=?').bind(id,user.id).first()) return {id};
      fail(409,'Обновите форму заказа и повторите попытку.');
    }
    if (/insufficient_stock|NOT NULL constraint failed: order_items/i.test(error.message)) fail(409,'Один из товаров закончился или его осталось меньше, чем в корзине.');
    throw error;
  }
  return { id };
}
function integer(value, min, max, label) {
  if (!Number.isInteger(value) || value < min || value > max) fail(400,'Проверьте поле «' + label + '».');
  return value;
}
async function saveProduct(db, input, id) {
  await seed(db);
  const category = field(input.category, 1, 50, 'Категория');
  if (!(await db.prepare('SELECT id FROM categories WHERE id=?').bind(category).first())) fail(400,'Выберите категорию.');
  const image = typeof input.image === 'string' ? input.image : '';
  if (!['','rainbow','bear','truck','blocks'].includes(image)) fail(400,'Выберите изображение из списка.');
  const fields = [category, field(input.name,2,100,'Название'), field(input.description,5,700,'Описание'),
    field(input.age,1,25,'Возраст'), image, field(input.label,0,24,'Метка'),
    integer(input.price,1,999999,'Цена'), integer(input.stock,0,999999,'Остаток'), input.active === false ? 0 : 1];
  if (!id) {
    const newId = crypto.randomUUID();
    await db.prepare('INSERT INTO products (' + productFields + ') VALUES (?,?,?,?,?,?,?,?,?,?)').bind(newId,...fields).run();
    return { id:newId };
  }
  const result = await db.prepare('UPDATE products SET category=?,name=?,description=?,age=?,image=?,label=?,price=?,stock=?,active=? WHERE id=?').bind(...fields,id).run();
  if (!result.meta.changes) fail(404,'Товар не найден.');
  return { id };
}

export async function api(request, env) {
  try {
    const { pathname, origin } = new URL(request.url);
    const method = request.method;
    const db = env.DB;
    if (!db) fail(503, 'База данных недоступна.');
    if (method !== 'GET' && request.headers.get('origin') && request.headers.get('origin') !== origin) fail(403,'Запрос с другого сайта запрещён.');

    if (pathname === '/api/products' && method === 'GET') {
      await seed(db);
      const [products, categories] = await Promise.all([
        all(db.prepare('SELECT ' + productFields + ' FROM products WHERE active=1 ORDER BY rowid')),
        all(db.prepare('SELECT id,name FROM categories ORDER BY sort_order'))
      ]);
      return json({ products, categories });
    }
    const auth = pathname.match(/^\/api\/(login|register|setup)$/)?.[1];
    if (auth && method === 'POST') {
      const session = await authenticate(db, request, await payload(request), auth, env);
      return json({user:session.user}, auth === 'login' ? 200 : 201, session.header);
    }
    if (pathname === '/api/logout' && method === 'POST') return json({},200,await signOut(db,request));
    const user = await identity(db, request);
    if (pathname === '/api/me' && method === 'GET') return json({user});
    if (pathname === '/api/orders') {
      required(user);
      if (method === 'GET') return json({orders:await listOrders(db,user.id)});
      if (method === 'POST') return json(await order(db,user,await payload(request)),201);
    }
    if (pathname.startsWith('/api/admin/')) {
      required(user,['manager','admin']);
      if (pathname === '/api/admin/products') {
        if (method === 'GET') {
          await seed(db);
          return json({products:await all(db.prepare('SELECT ' + productFields + ' FROM products ORDER BY rowid'))});
        }
        if (method === 'POST') return json(await saveProduct(db,await payload(request)),201);
      }
      const productId = pathname.match(/^\/api\/admin\/products\/([a-z0-9-]+)$/)?.[1];
      if (productId && method === 'PATCH') return json(await saveProduct(db,await payload(request),productId));
      if (pathname === '/api/admin/orders' && method === 'GET') return json({orders:await listOrders(db)});
      const orderId = pathname.match(/^\/api\/admin\/orders\/([a-z0-9-]+)$/)?.[1];
      if (orderId && method === 'PATCH') {
        const {status} = await payload(request);
        if (!statuses.includes(status)) fail(400,'Выберите статус заказа.');
        try {
          const result = await db.prepare('UPDATE orders SET status=? WHERE id=?').bind(status,orderId).run();
          if (!result.meta.changes) fail(404,'Заказ не найден.');
        } catch (error) {
          if (/invalid_transition/.test(error.message)) fail(409,'Такое изменение статуса недоступно.');
          throw error;
        }
        return json({});
      }
      if (pathname === '/api/admin/users' && method === 'GET') {
        required(user,['admin']);
        return json({users:await all(db.prepare('SELECT id,name,email,role,created_at FROM users ORDER BY created_at DESC'))});
      }
      const userId = pathname.match(/^\/api\/admin\/users\/([a-z0-9-]+)$/)?.[1];
      if (userId && method === 'PATCH') {
        required(user,['admin']);
        if (user.id === userId) fail(409,'Свою роль изменить нельзя.');
        const {role} = await payload(request);
        if (!roles.includes(role)) fail(400,'Выберите роль.');
        const result = await db.prepare('UPDATE users SET role=? WHERE id=?').bind(role,userId).run();
        if (!result.meta.changes) fail(404,'Пользователь не найден.');
        return json({});
      }
    }
    fail(404,'Страница не найдена.');
  } catch (error) {
    if (error instanceof HttpError) return json({error:error.message},error.status);
    console.error(error);
    return json({error:'Не удалось выполнить запрос. Попробуйте ещё раз.'},500);
  }
}
