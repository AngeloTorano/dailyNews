import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { pool, initSchema } from './db.js';
import { ingestFeeds } from './rss.js';
import { generateSummary } from './providers.js';
import { register, login, requireAuth } from './auth.js';
import { getProfile, updateProfile, createProfile, getUserTopics, setUserTopics, personalizedFeed, seedTopics, addFavorite, removeFavorite, listFavorites } from './users.js';

const app = express();
app.use(cors({
  origin: true,
  methods: ['GET','POST','PUT','DELETE','OPTIONS'],
  allowedHeaders: ['Content-Type','Authorization']
}));
app.use(express.json());

app.get('/health', (req, res) => {
  res.json({ ok: true });
});

// Auth
app.post('/api/register', register);
app.post('/api/login', login);

app.get('/api/topics', async (req, res) => {
  const r = await pool.query('select id, name from topics order by name');
  res.json(r.rows);
});

app.get('/api/feed', async (req, res) => {
  const { limit = 20, offset = 0 } = req.query;
  const r = await pool.query(
    `select id, title, url, source, published_at, image_url
     from articles
     where published_at > now() - interval '7 days'
     order by published_at desc
     limit $1 offset $2`,
    [Number(limit), Number(offset)]
  );
  res.json({ feed: r.rows });
});

// Personalized feed (auth required)
app.get('/api/feed/personalized', requireAuth, personalizedFeed);

// Search: simple ILIKE across title, source, and tags
app.get('/api/search', async (req, res) => {
  const { q = '', limit = 20, offset = 0 } = req.query;
  const term = `%${String(q)}%`;
  try {
    const r = await pool.query(
      `select id, title, url, source, published_at, image_url
       from articles
       where (title ilike $1 or source ilike $1
              or exists (select 1 from unnest(tags) t where t ilike $1))
       order by published_at desc
       limit $2 offset $3`,
      [term, Number(limit), Number(offset)]
    );
    res.json({ feed: r.rows });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/article/summary', async (req, res) => {
  const { text } = req.body ?? {};
  if (!text) return res.status(400).json({ error: 'text required' });
  try {
    const summary = await generateSummary({ text });
    res.json({ summary });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// User profile (auth required)
app.get('/api/me', requireAuth, getProfile);
app.put('/api/me', requireAuth, updateProfile);
app.post('/api/me/profile', requireAuth, createProfile);
app.get('/api/me/topics', requireAuth, getUserTopics);
app.post('/api/me/topics', requireAuth, setUserTopics);
app.get('/api/me/favorites', requireAuth, listFavorites);
app.post('/api/me/favorites/add', requireAuth, addFavorite);
app.post('/api/me/favorites/remove', requireAuth, removeFavorite);

app.post('/admin/ingest', async (req, res) => {
  await ingestFeeds();
  res.json({ status: 'ok' });
});

app.post('/admin/seed-topics', async (req, res) => {
  await seedTopics(req, res);
});

const start = async () => {
  await initSchema();
  app.listen(config.port, () => {
    console.log(`Server listening on port ${config.port}`);
  });
};

start();
