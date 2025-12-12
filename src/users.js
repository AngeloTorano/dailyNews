import { pool } from './db.js';

export async function getProfile(req, res) {
  const r = await pool.query('select id, email, created_at, fist_name, last_name, birthdate, age from users where id=$1', [req.userId]);
  const user = r.rows[0];
  res.json({ user });
}

export async function updateProfile(req, res) {
  const { email, fist_name, last_name, birthdate, age } = req.body ?? {};
  if (!email) return res.status(400).json({ error: 'email required' });
  try {
    const r = await pool.query(
      `update users set email=$1, fist_name=$2, last_name=$3, birthdate=$4, age=$5
       where id=$6
       returning id, email, created_at, fist_name, last_name, birthdate, age`,
      [email, fist_name ?? null, last_name ?? null, birthdate ?? null, age ?? null, req.userId]
    );
    res.json({ user: r.rows[0] });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}

// Create profile details for the authenticated user (post-registration)
export async function createProfile(req, res) {
  const { fist_name, last_name, birthdate, age } = req.body ?? {};
  try {
    const r = await pool.query(
      `update users set fist_name=$1, last_name=$2, birthdate=$3, age=$4
       where id=$5
       returning id, email, created_at, fist_name, last_name, birthdate, age`,
      [fist_name ?? null, last_name ?? null, birthdate ?? null, age ?? null, req.userId]
    );
    res.json({ user: r.rows[0] });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}

export async function getUserTopics(req, res) {
  const r = await pool.query(
    `select t.id, t.name, coalesce(ut.weight, 0) as weight
     from topics t
     left join user_topics ut on ut.topic_id=t.id and ut.user_id=$1
     order by t.name`,
    [req.userId]
  );
  res.json({ topics: r.rows });
}

export async function setUserTopics(req, res) {
  const { topics } = req.body ?? {};
  if (!Array.isArray(topics)) return res.status(400).json({ error: 'topics array required' });
  try {
    await pool.query('begin');
    await pool.query('delete from user_topics where user_id=$1', [req.userId]);
    for (const { topic_id, weight } of topics) {
      await pool.query('insert into user_topics(user_id, topic_id, weight) values($1, $2, $3)', [req.userId, topic_id, weight ?? 1]);
    }
    await pool.query('commit');
    res.json({ ok: true });
  } catch (e) {
    await pool.query('rollback');
    res.status(500).json({ error: e.message });
  }
}

export async function seedTopics(req, res) {
  const { names } = req.body ?? {};
  const list = Array.isArray(names) ? names : ['Technology','Sports','Business','World','Entertainment','Science','Health','Local'];
  try {
    for (const name of list) {
      await pool.query('insert into topics(name) values($1) on conflict (name) do nothing', [name]);
    }
    res.json({ ok: true, count: list.length });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}

export async function personalizedFeed(req, res) {
  const { limit = 20, offset = 0 } = req.query;
  const weights = await pool.query('select topic_id, weight from user_topics where user_id=$1', [req.userId]);
  const map = new Map(weights.rows.map(r => [r.topic_id, Number(r.weight)]));
  const selectedTopicIds = new Set(weights.rows.map(r => r.topic_id));
  const recent = await pool.query(
    `select id, title, url, source, published_at, topic_id, image_url
     from articles
     where published_at > now() - interval '7 days'
     order by published_at desc
     limit $1 offset $2`,
    [Number(limit) * 5, Number(offset)]
  );
  const scoredAll = recent.rows.map(a => {
    const w = map.get(a.topic_id) ?? 1;
    const ageHours = (Date.now() - new Date(a.published_at).getTime()) / 3600000;
    const recency = Math.max(0.1, 1 / (1 + ageHours / 12));
    return { ...a, score: w * recency };
  });

  // Blend: prioritize selected topics but still include diversity
  const preferred = scoredAll.filter(a => a.topic_id != null && selectedTopicIds.has(a.topic_id))
    .sort((x, y) => y.score - x.score);
  const others = scoredAll.filter(a => !selectedTopicIds.has(a.topic_id))
    .sort((x, y) => y.score - x.score);

  const L = Number(limit);
  const preferredCount = Math.min(L, Math.max(Math.floor(L * 0.7), 1));
  const othersCount = L - preferredCount;

  const blended = [...preferred.slice(0, preferredCount), ...others.slice(0, othersCount)]
    .sort((x, y) => y.score - x.score);

  res.json({ feed: blended });
}

export async function addFavorite(req, res) {
  const { article_id } = req.body ?? {};
  if (!article_id) return res.status(400).json({ error: 'article_id required' });
  try {
    await pool.query('insert into favorites(user_id, article_id) values($1, $2) on conflict do nothing', [req.userId, article_id]);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}

export async function removeFavorite(req, res) {
  const { article_id } = req.body ?? {};
  if (!article_id) return res.status(400).json({ error: 'article_id required' });
  try {
    await pool.query('delete from favorites where user_id=$1 and article_id=$2', [req.userId, article_id]);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}

export async function listFavorites(req, res) {
  const r = await pool.query(
    `select a.id, a.title, a.url, a.source, a.published_at, a.image_url
     from favorites f
     join articles a on a.id=f.article_id
     where f.user_id=$1
     order by f.created_at desc`,
    [req.userId]
  );
  res.json({ favorites: r.rows });
}
