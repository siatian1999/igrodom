CREATE TABLE roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL
);
--> statement-breakpoint
INSERT INTO roles (id, name) VALUES ('customer','Покупатель'), ('manager','Менеджер'), ('admin','Администратор');
--> statement-breakpoint
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer' REFERENCES roles(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX sessions_expiry ON sessions(expires);
--> statement-breakpoint
CREATE TABLE auth_attempts (
  key TEXT NOT NULL,
  window INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (key, window)
);
--> statement-breakpoint
CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE products (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL REFERENCES categories(id),
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  age TEXT NOT NULL,
  image TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL CHECK (price > 0),
  stock INTEGER NOT NULL CHECK (stock >= 0),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  phone TEXT NOT NULL,
  address TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','processing','completed','cancelled')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE INDEX orders_by_user ON orders(user_id, created_at);
--> statement-breakpoint
CREATE TABLE order_items (
  order_id TEXT NOT NULL REFERENCES orders(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  name TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price > 0),
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  PRIMARY KEY (order_id, product_id)
);
--> statement-breakpoint
CREATE TRIGGER reserve_stock AFTER INSERT ON order_items
BEGIN
  UPDATE products SET stock = stock - NEW.quantity
    WHERE id = NEW.product_id AND active = 1 AND stock >= NEW.quantity;
  SELECT RAISE(ABORT, 'insufficient_stock') WHERE changes() <> 1;
END;
--> statement-breakpoint
CREATE TRIGGER transition_order BEFORE UPDATE OF status ON orders
WHEN OLD.status <> NEW.status AND NOT (
  (OLD.status = 'new' AND NEW.status IN ('processing','cancelled')) OR
  (OLD.status = 'processing' AND NEW.status IN ('completed','cancelled'))
)
BEGIN
  SELECT RAISE(ABORT, 'invalid_transition');
END;
--> statement-breakpoint
CREATE TRIGGER release_stock AFTER UPDATE OF status ON orders
WHEN OLD.status <> 'cancelled' AND NEW.status = 'cancelled'
BEGIN
  UPDATE products SET stock = stock + (SELECT quantity FROM order_items WHERE order_id = NEW.id AND product_id = products.id)
    WHERE id IN (SELECT product_id FROM order_items WHERE order_id = NEW.id);
END;
