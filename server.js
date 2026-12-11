const path = require('path');
const express = require('express');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'balars-apparel-change-this-secret';
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'admin@balarsapparel.com').toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';

const DATABASE_URL = process.env.DATABASE_URL;
const needsSsl =
  process.env.DATABASE_SSL === 'true' ||
  (DATABASE_URL && DATABASE_URL.includes('rlwy.net'));

const pool = DATABASE_URL
  ? new Pool({
      connectionString: DATABASE_URL,
      ssl: needsSsl ? { rejectUnauthorized: false } : false,
    })
  : null;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'Ballars_Apparel')));

function requireDb(req, res, next) {
  if (!pool) {
    return res.status(503).json({ error: 'Database is not configured (missing DATABASE_URL).' });
  }
  next();
}

function signToken(user) {
  return jwt.sign(
    { id: user.id, name: user.name, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

function getAuthUser(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  try {
    return jwt.verify(header.slice(7), JWT_SECRET);
  } catch {
    return null;
  }
}

function requireAuth(req, res, next) {
  const user = getAuthUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized. Please log in.' });
  }
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required.' });
    }
    next();
  });
}

async function initDb() {
  if (!pool) {
    console.warn('DATABASE_URL not set; skipping database initialization.');
    return;
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'customer',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      customer_name TEXT NOT NULL,
      customer_email TEXT,
      items JSONB NOT NULL,
      total NUMERIC(10, 2) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS messages (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const existingAdmin = await pool.query(
    "SELECT id FROM users WHERE role = 'admin' LIMIT 1"
  );
  if (existingAdmin.rows.length === 0) {
    const hash = await bcrypt.hash(ADMIN_PASSWORD, 10);
    await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, 'admin')
       ON CONFLICT (email) DO NOTHING`,
      ['Admin', ADMIN_EMAIL, hash]
    );
    console.log(`Seeded default admin account: ${ADMIN_EMAIL}`);
  }
}

/* ---------- Health ---------- */
app.get('/api/health', async (req, res) => {
  if (!pool) {
    return res.status(503).json({ ok: false, database: 'not configured' });
  }
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, database: 'connected' });
  } catch (err) {
    console.error('Health check error:', err);
    res.status(500).json({ ok: false, database: 'error' });
  }
});

/* ---------- Auth ---------- */
app.post('/api/auth/signup', requireDb, async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!name || !email || password.length < 6) {
      return res.status(400).json({ error: 'Name, valid email, and password (min 6 characters) are required.' });
    }

    const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const hash = await bcrypt.hash(password, 10);
    const result = await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, 'customer')
       RETURNING id, name, email, role, created_at`,
      [name, email, hash]
    );

    const user = result.rows[0];
    const token = signToken(user);
    res.status(201).json({ token, user });
  } catch (err) {
    console.error('Signup error:', err);
    res.status(500).json({ error: 'Failed to create account.' });
  }
});

app.post('/api/auth/login', requireDb, async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const result = await pool.query(
      'SELECT id, name, email, password_hash, role, created_at FROM users WHERE email = $1',
      [email]
    );
    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const row = result.rows[0];
    const valid = await bcrypt.compare(password, row.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const user = { id: row.id, name: row.name, email: row.email, role: row.role };
    const token = signToken(user);
    res.json({ token, user });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Failed to log in.' });
  }
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

/* ---------- Orders ---------- */
app.post('/api/orders', requireDb, async (req, res) => {
  try {
    const rawItems = Array.isArray(req.body.items) ? req.body.items : [];
    const items = rawItems
      .map((item) => ({
        name: String(item.name || '').trim(),
        price: Number(item.price),
        qty: Math.max(1, parseInt(item.qty, 10) || 1),
      }))
      .filter((item) => item.name && Number.isFinite(item.price) && item.price >= 0);

    if (items.length === 0) {
      return res.status(400).json({ error: 'Cart is empty.' });
    }

    const total = items.reduce((sum, item) => sum + item.price * item.qty, 0);
    const authUser = getAuthUser(req);
    const userId = authUser ? authUser.id : null;
    const customerName = authUser
      ? authUser.name
      : String(req.body.customer_name || 'Guest').trim() || 'Guest';
    const customerEmail = authUser
      ? authUser.email
      : String(req.body.customer_email || '').trim().toLowerCase() || null;

    const result = await pool.query(
      `INSERT INTO orders (user_id, customer_name, customer_email, items, total)
       VALUES ($1, $2, $3, $4::jsonb, $5)
       RETURNING id, customer_name, customer_email, items, total, created_at`,
      [userId, customerName, customerEmail, JSON.stringify(items), total.toFixed(2)]
    );

    res.status(201).json({ order: result.rows[0] });
  } catch (err) {
    console.error('Order error:', err);
    res.status(500).json({ error: 'Failed to place order.' });
  }
});

/* ---------- Contact Messages ---------- */
app.post('/api/messages', requireDb, async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const message = String(req.body.message || '').trim();

    if (!name || !email || !message) {
      return res.status(400).json({ error: 'Name, email, and message are required.' });
    }

    const result = await pool.query(
      `INSERT INTO messages (name, email, message)
       VALUES ($1, $2, $3)
       RETURNING id, name, email, message, created_at`,
      [name, email, message]
    );

    res.status(201).json({ message: result.rows[0] });
  } catch (err) {
    console.error('Message error:', err);
    res.status(500).json({ error: 'Failed to send message.' });
  }
});

/* ---------- Admin Dashboard ---------- */
app.get('/api/admin/dashboard', requireDb, requireAdmin, async (req, res) => {
  try {
    const [usersRes, ordersRes, messagesRes] = await Promise.all([
      pool.query('SELECT id, name, email, role, created_at FROM users ORDER BY created_at DESC'),
      pool.query('SELECT id, customer_name, customer_email, items, total, created_at FROM orders ORDER BY created_at DESC'),
      pool.query('SELECT id, name, email, message, created_at FROM messages ORDER BY created_at DESC'),
    ]);

    const revenue = ordersRes.rows.reduce((sum, o) => sum + Number(o.total || 0), 0);

    res.json({
      stats: {
        users: usersRes.rows.length,
        orders: ordersRes.rows.length,
        revenue,
        messages: messagesRes.rows.length,
      },
      users: usersRes.rows,
      orders: ordersRes.rows,
      messages: messagesRes.rows,
    });
  } catch (err) {
    console.error('Admin dashboard error:', err);
    res.status(500).json({ error: 'Failed to load dashboard data.' });
  }
});

app.delete('/api/admin/users/:id', requireDb, requireAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (id === req.user.id) {
      return res.status(400).json({ error: 'You cannot delete your own account.' });
    }
    await pool.query('DELETE FROM users WHERE id = $1', [id]);
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete user error:', err);
    res.status(500).json({ error: 'Failed to delete user.' });
  }
});

app.delete('/api/admin/orders/:id', requireDb, requireAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    await pool.query('DELETE FROM orders WHERE id = $1', [id]);
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete order error:', err);
    res.status(500).json({ error: 'Failed to delete order.' });
  }
});

app.delete('/api/admin/messages/:id', requireDb, requireAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    await pool.query('DELETE FROM messages WHERE id = $1', [id]);
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete message error:', err);
    res.status(500).json({ error: 'Failed to delete message.' });
  }
});

/* ---------- Start ---------- */
initDb()
  .then(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Balar's Apparel server running on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to initialize database:', err);
    process.exit(1);
  });
