const $ = selector => document.querySelector(selector);
const icons = {
  logo:'<path d="M3 9h18l-2 11H5L3 9Zm4 0 5-6 5 6m-5 4v5m-2.5-2.5h5"/>',
  user:'<circle cx="12" cy="8" r="3.1"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/>',
  bag:'<path d="M4 8h16l1 13H3L4 8Zm5 3V6a3 3 0 0 1 6 0v5"/>',
  search:'<circle cx="10.8" cy="10.8" r="6"/><path d="m15.2 15.2 4.1 4.1"/>',
  sparkle:'<path d="M12 2.5 14.5 9l6.5 3-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-3L12 2.5Z"/>',
  blocks:'<rect x="3" y="12" width="8" height="8" rx="1"/><rect x="13" y="12" width="8" height="8" rx="1"/><path d="M8 3h8v8H8z"/>',
  box:'<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm0 9 8-4.5M12 12 4 7.5m8 4.5v9M8.2 5.2l7.8 4.5"/>',
  truck:'<path d="M3 6h11v11H3V6Zm11 4h3.5l3.5 4v3h-7"/><circle cx="7" cy="18" r="2" fill="white"/><circle cx="17.5" cy="18" r="2" fill="white"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>'
};
const icon = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[name] + '</svg>';
document.querySelectorAll('[data-icon]').forEach(element => { element.innerHTML = icon(element.dataset.icon); });

const roleNames = {customer:'Покупатель',manager:'Менеджер',admin:'Администратор'};
const statusNames = {new:'Новый',processing:'В работе',completed:'Выполнен',cancelled:'Отменён'};
const nextStatuses = {new:['processing','cancelled'],processing:['completed','cancelled'],completed:[],cancelled:[]};
const imageNames = {'':'Без изображения',rainbow:'Радуга',bear:'Мишка',truck:'Самосвал',blocks:'Кубики'};
const money = value => new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:0}).format(value);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const date = value => new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'}).format(new Date(value.replace(' ','T') + 'Z'));
const dialog = $('#dialog');
const content = $('#dialog-content');
const workspace = $('#workspace');
const route = location.pathname;
let products = [];
let categories = [];
let category = '';
let user = null;
let adminTab = 'products';
let adminProducts = [];
let tabVersion = 0;
let cart = {};
let checkout = false;
let orderRequestId = null;
let toastTimer;
try {
  const saved = JSON.parse(localStorage.getItem('igrodom-cart') || '{}');
  cart = Object.fromEntries(Object.entries(saved).filter(([id, quantity]) => /^[a-z0-9-]{1,50}$/.test(id) && Number.isInteger(quantity) && quantity > 0 && quantity <= 20));
} catch {}

async function api(path, method = 'GET', body) {
  const response = await fetch('/api' + path, {method, ...(body ? {headers:{'content-type':'application/json'},body:JSON.stringify(body)} : {})});
  let data;
  try { data = await response.json(); } catch { data = {}; }
  if (!response.ok) throw new Error(data.error || 'Сервис временно недоступен. Попробуйте ещё раз.');
  return data;
}
function toast(message) {
  const element = $('#toast');
  clearTimeout(toastTimer);
  element.textContent = message;
  element.hidden = false;
  toastTimer = setTimeout(() => { element.hidden = true; }, 2800);
}
function display(title, body) {
  content.innerHTML = '<h2 id="dialog-title">' + esc(title) + '</h2>' + body;
  if (!dialog.open) dialog.showModal();
}
const errorBox = '<p class="form-error" role="alert" hidden></p>';
const empty = text => '<p class="empty">' + esc(text) + '</p>';
const button = (text, action, style = 'secondary') => '<button class="button ' + style + '" type="button" data-action="' + action + '">' + text + '</button>';
const option = (value, label, selected) => '<option value="' + esc(value) + '"' + (value === selected ? ' selected' : '') + '>' + esc(label) + '</option>';

function updateHeader() {
  $('#account-label').textContent = user ? 'Аккаунт' : 'Войти';
  $('#account-button').setAttribute('aria-label', user ? 'Аккаунт' : 'Войти');
  const count = Object.values(cart).reduce((sum, quantity) => sum + quantity, 0);
  $('#cart-count').textContent = count;
  $('#cart-button').setAttribute('aria-label','Корзина, товаров: ' + count);
}
function photo(product) {
  return product.image && Object.hasOwn(imageNames,product.image)
    ? '<img src="/assets/' + product.image + '.webp" alt="" loading="lazy">' : icon('blocks');
}
function productCard(product) {
  const id = esc(product.id);
  const title = esc(product.name);
  const stock = product.stock > 0;
  const categoryName = categories.find(item => item.id === product.category)?.name || '';
  return '<article class="product-card"><button class="product-image" data-action="product" data-id="' + id + '" aria-label="' + title + '">'
    + photo(product) + (product.label ? '<span class="badge">' + esc(product.label) + '</span>' : '') + '</button><div class="product-info"><p class="product-meta">'
    + esc(categoryName) + ' · ' + esc(product.age) + '</p><button class="product-name" data-action="product" data-id="' + id + '">' + title
    + '</button><div class="product-bottom"><span class="price">' + money(product.price)
    + '</span><button class="button secondary add-button" data-action="add" data-id="' + id + '"' + (stock ? '' : ' disabled') + '>'
    + (stock ? icon('plus') + 'В корзину' : 'Нет в наличии') + '</button></div></div></article>';
}
function renderCatalog() {
  const query = $('#search').value.toLocaleLowerCase('ru').trim();
  const sort = $('#sort').value;
  const filtered = products.filter(product => (!category || category === product.category)
    && (product.name + ' ' + product.description).toLocaleLowerCase('ru').includes(query));
  if (sort === 'asc') filtered.sort((a,b) => a.price - b.price);
  if (sort === 'desc') filtered.sort((a,b) => b.price - a.price);
  if (sort === 'name') filtered.sort((a,b) => a.name.localeCompare(b.name,'ru'));
  const word = {one:'товар',few:'товара',many:'товаров',other:'товара'}[new Intl.PluralRules('ru').select(filtered.length)];
  $('#catalog-count').textContent = filtered.length + ' ' + word;
  $('#categories').innerHTML = [{id:'',name:'Все игрушки'},...categories].map(item => '<button class="chip" data-action="category" data-id="' + esc(item.id) + '" aria-pressed="' + (category === item.id) + '">' + esc(item.name) + '</button>').join('');
  $('#product-grid').innerHTML = filtered.length ? filtered.map(productCard).join('') : empty('Игрушки по вашему запросу не найдены.');
}
async function loadCatalog() {
  const data = await api('/products');
  products = data.products;
  categories = data.categories;
  if (route === '/') renderCatalog();
}
function showProduct(id) {
  const product = products.find(item => item.id === id);
  if (!product) return;
  display(product.name,'<div class="product-image dialog-product-image">' + photo(product) + '</div>'
    + '<p class="dialog-intro">Возраст ' + esc(product.age) + ' · ' + (product.stock ? 'В наличии' : 'Нет в наличии') + '</p>'
    + '<p class="dialog-intro">' + esc(product.description) + '</p><div class="inline-actions"><span class="button outline">' + money(product.price) + '</span>'
    + (product.stock ? '<button class="button primary" data-action="add" data-id="' + esc(id) + '">В корзину</button>' : '') + '</div>');
}
function setQuantity(id, quantity) {
  if (quantity <= 0) delete cart[id];
  else {
    const product = products.find(item => item.id === id);
    if (!product || quantity > Math.min(20,product.stock)) return false;
    cart[id] = quantity;
  }
  try { localStorage.setItem('igrodom-cart',JSON.stringify(cart)); } catch {}
  updateHeader();
  return true;
}
function renderCart() {
  const lines = Object.entries(cart);
  if (!lines.length) return display('Корзина',empty('В корзине пока нет игрушек.') + '<div class="inline-actions"><a class="button primary" href="/#catalog" data-action="close">В каталог</a></div>');
  let total = 0;
  let ready = true;
  const rows = lines.map(([id,quantity]) => {
    const product = products.find(item => item.id === id);
    const available = product && product.stock >= quantity;
    if (!available) ready = false;
    if (product) total += product.price * quantity;
    return '<div class="cart-row"><div><strong>' + esc(product?.name || 'Товар больше недоступен') + '</strong><small>'
      + (available ? money(product.price) + ' за шт.' : product ? 'Доступно: ' + product.stock + ' шт.' : 'Удалите позицию из корзины')
      + '</small></div><div class="stepper"><button data-action="minus" data-id="' + esc(id) + '" aria-label="Уменьшить количество">−</button><span>' + quantity
      + '</span><button data-action="plus" data-id="' + esc(id) + '" aria-label="Увеличить количество"' + (!product || quantity >= Math.min(product.stock,20) ? ' disabled' : '')
      + '>+</button></div></div>';
  }).join('');
  display('Корзина','<div class="cart-list">' + rows + '</div><div class="cart-total"><span>Итого за товары</span><span>' + money(total) + '</span></div>'
    + '<button class="button primary" data-action="checkout"' + (ready ? '' : ' disabled') + '>Оформить заказ</button>');
}
function showCheckout() {
  if (!user) { checkout = true; return showAuth('login'); }
  checkout = false;
  orderRequestId = crypto.randomUUID();
  display('Оформление заказа','<p class="dialog-intro">Сотрудник свяжется с вами для согласования доставки. Оплата при получении.</p>'
    + '<form class="form" data-form="order"><label>Телефон<input name="phone" type="tel" autocomplete="tel" required minlength="6" maxlength="30"></label>'
    + '<label>Адрес доставки<textarea name="address" autocomplete="street-address" required minlength="8" maxlength="240"></textarea></label>'
    + errorBox + '<button class="button primary">Подтвердить заказ</button></form><div class="dialog-links"><button class="text-button" data-action="cart">Вернуться в корзину</button></div>');
}
function visibilityButton(label) {
  return '<button class="button outline" type="button" data-action="toggle-visibility" data-field-label="' + label
    + '" aria-label="Скрыть ' + label + '">Скрыть</button>';
}
function authForm(mode) {
  const setup = mode === 'setup';
  const register = mode === 'register' || setup;
  return '<form class="form" data-form="' + mode + '">'
    + (register ? '<label>Имя<input name="name" autocomplete="name" required minlength="2" maxlength="80"></label>' : '')
    + '<label>Электронная почта<input type="email" name="email" autocomplete="email" required maxlength="180"></label>'
    + '<div class="visibility-field"><label>Пароль<input type="text" name="password" autocomplete="' + (register ? 'new-password' : 'current-password') + '" autocapitalize="none" autocorrect="off" spellcheck="false" required minlength="10" maxlength="128"'
    + (register ? ' placeholder="От 10 символов"' : '') + '></label>' + visibilityButton('пароль') + '</div>'
    + (setup ? '<div class="visibility-field"><label>Код настройки<input name="code" type="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" required maxlength="256"></label>'
      + visibilityButton('код настройки') + '</div>' : '')
    + errorBox + '<button class="button primary">' + (register ? 'Создать аккаунт' : 'Войти') + '</button></form>';
}
function showAuth(mode) {
  const register = mode === 'register';
  display(register ? 'Регистрация' : 'Вход в аккаунт',
    (checkout ? '<p class="dialog-intro">Войдите или зарегистрируйтесь, чтобы оформить заказ.</p>' : '') + authForm(mode)
    + '<p class="dialog-links">' + (register ? 'Уже есть аккаунт? <button class="text-button" data-action="login">Войти</button>'
    : 'Впервые в «Игродоме»? <button class="text-button" data-action="register">Зарегистрироваться</button>') + '</p>');
}
function showAccount() {
  checkout = false;
  if (!user) return showAuth('login');
  display('Мой аккаунт','<p class="dialog-intro"><strong>' + esc(user.name) + '</strong><br>' + esc(user.email) + '<br>' + roleNames[user.role]
    + '</p><div class="inline-actions"><a class="button secondary" href="/account">Мои заказы</a>'
    + (user.role !== 'customer' ? '<a class="button secondary" href="/admin">Панель сотрудников</a>' : '')
    + button('Выйти','logout','outline') + '</div>');
}

function orderCards(orders, staff = false) {
  if (!orders.length) return empty('Заказов пока нет.');
  return '<div class="order-list">' + orders.map(order => {
    const items = JSON.parse(order.items);
    const statuses = [order.status,...nextStatuses[order.status]];
    return '<article class="order-card"><strong>Заказ ' + esc(order.id.slice(0,8).toUpperCase()) + ' · ' + money(order.total)
      + '</strong><p>' + esc(date(order.created_at)) + ' · ' + esc(statusNames[order.status]) + '</p>'
      + '<p>' + items.map(item => esc(item.name) + ' × ' + item.quantity).join(', ') + '</p><p>' + esc(order.address) + ' · ' + esc(order.phone) + '</p>'
      + (staff ? '<p>' + esc(order.name) + ' · ' + esc(order.email) + '</p>' : '')
      + (staff && statuses.length > 1 ? '<select class="compact-select" aria-label="Статус заказа" data-order="' + esc(order.id) + '">'
        + statuses.map(status => option(status,statusNames[status],order.status)).join('') + '</select>' : '') + '</article>';
  }).join('') + '</div>';
}
async function renderWorkspace() {
  if (route === '/') return;
  $('#store').hidden = true;
  workspace.hidden = false;
  if (route === '/setup') {
    workspace.innerHTML = '<h1>Первый администратор</h1><p>Введите код настройки магазина и создайте аккаунт администратора.</p><div class="panel">' + authForm('setup') + '</div>';
    return;
  }
  if (route === '/account') {
    workspace.innerHTML = '<h1>Мои заказы</h1><div id="order-list">' + (user ? empty('Загружаем заказы…') : empty('Войдите, чтобы просмотреть заказы.')) + '</div>'
      + (user ? '' : '<div class="inline-actions">' + button('Войти','login','primary') + '</div>');
    if (user) {
      const target = $('#order-list');
      try { target.innerHTML = orderCards((await api('/orders')).orders); }
      catch (error) { target.innerHTML = empty(error.message); }
    }
    return;
  }
  if (!user || user.role === 'customer') {
    workspace.innerHTML = '<h1>Панель сотрудников</h1>' + empty(user ? 'Для доступа нужна роль менеджера или администратора.' : 'Войдите в аккаунт сотрудника.')
      + '<div class="inline-actions">' + (user ? '<a class="button secondary" href="/">Вернуться в магазин</a>' : button('Войти','login','primary')) + '</div>';
    return;
  }
  const tabs = {products:'Товары',orders:'Заказы', ...(user.role === 'admin' ? {users:'Пользователи'} : {})};
  if (!tabs[adminTab]) adminTab = 'products';
  workspace.innerHTML = '<h1>Панель сотрудников</h1><p>' + esc(user.name) + ' · ' + roleNames[user.role] + '</p>'
    + '<div class="categories" aria-label="Разделы панели">' + Object.entries(tabs).map(([id,label]) => '<button class="chip" data-action="admin-tab" data-id="' + id + '" aria-pressed="' + (id === adminTab) + '">' + label + '</button>').join('')
    + '</div><div id="admin-view">' + empty('Загружаем данные…') + '</div>';
  const version = ++tabVersion;
  const target = $('#admin-view');
  try {
    const data = await api('/admin/' + adminTab);
    if (version !== tabVersion) return;
    if (adminTab === 'orders') target.innerHTML = orderCards(data.orders,true);
    if (adminTab === 'products') {
      adminProducts = data.products;
      target.innerHTML = '<div class="admin-toolbar"><h2>Товары</h2>' + button('Добавить товар','new-product','primary') + '</div>'
        + '<div class="table-frame"><table><thead><tr><th>Название</th><th>Цена</th><th>Остаток</th><th>В каталоге</th><th>Действие</th></tr></thead><tbody>'
        + data.products.map(product => '<tr><td>' + esc(product.name) + '</td><td>' + money(product.price) + '</td><td>' + product.stock + '</td><td>'
          + (product.active ? 'Да' : 'Скрыт') + '</td><td><button class="text-button" data-action="edit-product" data-id="' + esc(product.id) + '">Изменить</button></td></tr>').join('')
        + '</tbody></table></div>';
    }
    if (adminTab === 'users') {
      target.innerHTML = '<div class="table-frame"><table><thead><tr><th>Имя</th><th>Почта</th><th>Роль</th><th>Дата регистрации</th></tr></thead><tbody>'
        + data.users.map(entry => '<tr><td>' + esc(entry.name) + '</td><td>' + esc(entry.email) + '</td><td>' + (entry.id === user.id ? roleNames[entry.role]
          : '<select class="compact-select" aria-label="Роль пользователя ' + esc(entry.name) + '" data-user="' + esc(entry.id) + '">'
          + Object.entries(roleNames).map(([id,label]) => option(id,label,entry.role)).join('') + '</select>')
          + '</td><td>' + esc(date(entry.created_at)) + '</td></tr>').join('') + '</tbody></table></div>';
    }
  } catch (error) { target.innerHTML = empty(error.message); }
}
async function productForm(id) {
  try { if (!categories.length) await loadCatalog(); }
  catch (error) { return toast(error.message); }
  const product = adminProducts.find(item => item.id === id) || {};
  display(id ? 'Редактировать товар' : 'Добавить товар','<form class="form" data-form="product" data-id="' + esc(id) + '">'
    + '<label>Название<input name="name" required minlength="2" maxlength="100" value="' + esc(product.name) + '"></label>'
    + '<label>Описание<textarea name="description" required minlength="5" maxlength="700">' + esc(product.description) + '</textarea></label>'
    + '<div class="form-grid"><label>Категория<select name="category" required>'
    + categories.map(item => option(item.id,item.name,product.category)).join('') + '</select></label>'
    + '<label>Возраст<input name="age" required maxlength="25" value="' + esc(product.age || '3+') + '"></label>'
    + '<label>Цена в рублях<input name="price" type="number" min="1" max="999999" required value="' + esc(product.price) + '"></label>'
    + '<label>Остаток, шт.<input name="stock" type="number" min="0" max="999999" required value="' + esc(product.stock ?? 0) + '"></label>'
    + '<label>Изображение<select name="image">' + Object.entries(imageNames).map(([value,label]) => option(value,label,product.image || '')).join('') + '</select></label>'
    + '<label>Метка<input name="label" maxlength="24" value="' + esc(product.label) + '"></label></div>'
    + '<label class="checkbox"><input type="checkbox" name="active"' + (product.active === 0 ? '' : ' checked') + '>Показывать в каталоге</label>'
    + errorBox + '<button class="button primary">Сохранить товар</button></form>');
}

$('#account-button').addEventListener('click',showAccount);
$('#cart-button').addEventListener('click',async () => {
  checkout = false;
  try { if (!products.length) await loadCatalog(); renderCart(); }
  catch (error) { toast(error.message); }
});
$('#search').addEventListener('input',renderCatalog);
$('#sort').addEventListener('change',renderCatalog);
dialog.addEventListener('click',event => { if (event.target === dialog) dialog.close(); });
dialog.addEventListener('close',() => { checkout = false; });

document.addEventListener('click',async event => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const { action,id } = target.dataset;
  if (action === 'toggle-visibility') {
    const input = target.closest('.visibility-field').querySelector('input');
    const hide = input.type === 'text';
    input.type = hide ? 'password' : 'text';
    target.textContent = hide ? 'Показать' : 'Скрыть';
    target.setAttribute('aria-label', target.textContent + ' ' + target.dataset.fieldLabel);
    return;
  }
  if (action === 'close') dialog.close();
  if (action === 'category') {
    category = id;
    renderCatalog();
    [...$('#categories').children].find(element => element.dataset.id === id)?.focus();
  }
  if (action === 'product') showProduct(id);
  if (action === 'add') {
    if (setQuantity(id,(cart[id] || 0) + 1)) {
      if (dialog.open) dialog.close();
      toast('Игрушка добавлена в корзину');
    } else {
      if (dialog.open) {
        const previous = content.querySelector('.form-error');
        if (previous) previous.remove();
        content.insertAdjacentHTML('beforeend','<p class="form-error" role="status">Больше товара добавить нельзя.</p>');
      } else toast('Больше товара добавить нельзя');
    }
  }
  if (action === 'cart') renderCart();
  if (action === 'plus' || action === 'minus') {
    const quantity = (cart[id] || 0) + (action === 'plus' ? 1 : -1);
    if (quantity < (cart[id] || 0) && quantity > 0) {
      cart[id] = quantity;
      try { localStorage.setItem('igrodom-cart',JSON.stringify(cart)); } catch {}
      updateHeader();
    } else setQuantity(id,quantity);
    renderCart();
    [...content.querySelectorAll('[data-action="' + action + '"]')].find(element => element.dataset.id === id)?.focus();
  }
  if (action === 'checkout') showCheckout();
  if (action === 'login' || action === 'register') showAuth(action);
  if (action === 'logout') {
    try { await api('/logout','POST'); user = null; updateHeader(); dialog.close(); renderWorkspace(); }
    catch (error) { display('Выход из аккаунта',empty(error.message) + '<div class="inline-actions">' + button('Повторить','logout','primary') + '</div>'); }
  }
  if (action === 'admin-tab') { adminTab = id; renderWorkspace(); }
  if (action === 'new-product' || action === 'edit-product') await productForm(id);
});

document.addEventListener('change',async event => {
  const target = event.target;
  const { order,user: userId } = target.dataset;
  if (!order && !userId) return;
  target.disabled = true;
  try {
    if (order) await api('/admin/orders/' + order,'PATCH',{status:target.value});
    else await api('/admin/users/' + userId,'PATCH',{role:target.value});
    toast('Изменения сохранены');
  } catch (error) { toast(error.message); }
  renderWorkspace();
});
document.addEventListener('submit',async event => {
  const form = event.target;
  const mode = form.dataset.form;
  if (!mode) return;
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  const submit = form.querySelector('button[type="submit"], button:not([type])');
  const errorElement = form.querySelector('.form-error');
  errorElement.hidden = true;
  submit.disabled = true;
  try {
    if (['login','register','setup'].includes(mode)) {
      ({user} = await api('/' + mode,'POST',data));
      updateHeader();
      if (mode === 'setup') return void (location.href = '/admin');
      if (checkout) showCheckout();
      else { dialog.close(); renderWorkspace(); }
      toast('Вы вошли в аккаунт');
    }
    if (mode === 'order') {
      const result = await api('/orders','POST',{ ...data,requestId:orderRequestId,items:Object.entries(cart).map(([id,quantity]) => ({id,quantity})) });
      cart = {};
      try { localStorage.removeItem('igrodom-cart'); } catch {}
      updateHeader();
      display('Заказ оформлен','<p class="dialog-intro">Номер заказа ' + esc(result.id.slice(0,8).toUpperCase())
        + '. Сотрудник свяжется с вами по указанному телефону.</p><a class="button primary" href="/account">Мои заказы</a>');
      loadCatalog().catch(() => {});
      if (route === '/account') renderWorkspace();
    }
    if (mode === 'product') {
      const id = form.dataset.id;
      await api('/admin/products' + (id ? '/' + id : ''),id ? 'PATCH' : 'POST',
        {...data,price:Number(data.price),stock:Number(data.stock),active:data.active === 'on'});
      dialog.close();
      toast('Товар сохранён');
      renderWorkspace();
    }
  } catch (error) {
    errorElement.hidden = false;
    errorElement.textContent = error.message;
    if (mode === 'order') loadCatalog().catch(() => {});
  } finally { submit.disabled = false; }
});

updateHeader();
if (route !== '/') {
  $('#store').hidden = true;
  workspace.hidden = false;
  workspace.innerHTML = empty('Загружаем страницу…');
}
if (route === '/') loadCatalog().catch(error => {
  $('#catalog-count').textContent = '';
  $('#product-grid').innerHTML = empty(error.message);
});
api('/me').then(data => { user = data.user; }).catch(() => {}).finally(() => { updateHeader(); renderWorkspace(); });

