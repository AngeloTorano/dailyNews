import Parser from 'rss-parser';
import https from 'https';
import { pool } from './db.js';
import { config } from './config.js';

const agent = new https.Agent({ keepAlive: true });

const parser = new Parser({
  requestOptions: { agent },
  // Ensure media namespace fields are parsed and exposed
  customFields: {
    item: [
      ['media:thumbnail', 'mediaThumbnail', { keepArray: false }],
      ['media:content', 'mediaContent', { keepArray: true }],
      ['media:group', 'mediaGroup', { keepArray: true }],
      ['content:encoded', 'contentEncoded'],
      // Some WordPress-based feeds (e.g., Rappler) expose <image>
      ['image', 'image', { keepArray: false }]
    ]
  }
});

export async function ingestFeeds() {
  const feeds = config.rssFeeds;

  // Load topics once and map by lowercase name for fast lookups
  const topicsRes = await pool.query('select id, name from topics');
  const topicMap = new Map(
    topicsRes.rows.map(r => [String(r.name).toLowerCase(), Number(r.id)])
  );

  for (const url of feeds) {
    try {
      // Try standard parse first; on failure, manual fetch + parseString
      let feed;
      try {
        feed = await parser.parseURL(url);
      } catch (inner) {
        const text = await fetchRssText(url);
        feed = await parser.parseString(text);
      }

      for (const item of feed.items) {
        const title = item.title ?? 'Untitled';
        const link = item.link ?? item.guid;
        const pubDate =
          item.isoDate
            ? new Date(item.isoDate)
            : item.pubDate
            ? new Date(item.pubDate)
            : null;

        const source = feed.title ?? 'RSS';
        // Extract image URL from common RSS fields and HTML content
        // Prefer the largest media:content image if available
        let image = null;
        if (item.enclosure && item.enclosure.url) {
          image = item.enclosure.url;
        } else if (item.mediaContent && Array.isArray(item.mediaContent) && item.mediaContent.length > 0) {
          let best = null;
          let bestWidth = -1;
          for (const mc of item.mediaContent) {
            const url = mc?.url || mc?.$?.url || null;
            const widthRaw = mc?.width || mc?.$?.width || null;
            const width = Number(widthRaw ?? -1);
            if (url && (width > bestWidth)) {
              best = url;
              bestWidth = width;
            }
          }
          image = best;
        } else if (item.mediaThumbnail) {
          image = item.mediaThumbnail.url || item.mediaThumbnail?.$?.url || item.mediaThumbnail;
        }
        // Rappler and some WordPress feeds provide a direct <image> field
        if (!image && item.image) {
          image = typeof item.image === 'string' ? item.image : (item.image.url || item.image?.$?.url || null);
        }
        // Normalize object-shaped image values to a plain URL string
        if (image && typeof image === 'object') {
          image = image.url || image?.$?.url || null;
        }
        if (!image) {
          const html = item.contentEncoded || item['content:encoded'] || item.content || '';
          const match = String(html).match(/<img[^>]+src=["']([^"'>]+)["']/i);
          if (match && match[1]) {
            image = match[1];
          }
        }

        // Extract tags from RSS categories if present
        let tags = null;
        if (Array.isArray(item.categories) && item.categories.length > 0) {
          tags = item.categories
            .map(c => {
              if (typeof c === 'string') return c;
              if (c && typeof c === 'object') {
                return String(c.label ?? c.domain ?? '').trim();
              }
              return '';
            })
            .filter(s => s && s.trim().length > 0);
        } else if (typeof item.category === 'string' && item.category.trim().length > 0) {
          tags = item.category.split(',').map(s => s.trim()).filter(Boolean);
        }

        // Map the first tag/category to a topic_id if available
        let topicId = null;
        if (tags && tags.length > 0) {
          const key = String(tags[0]).toLowerCase();
          if (topicMap.has(key)) {
            topicId = topicMap.get(key);
          } else {
            // Auto-create missing topic and update map
            try {
              const ins = await pool.query('insert into topics(name) values($1) on conflict (name) do nothing returning id', [tags[0]]);
              if (ins.rows[0]?.id) {
                topicId = ins.rows[0].id;
                topicMap.set(key, topicId);
              } else {
                // fetch id if it existed
                const q = await pool.query('select id from topics where lower(name)=lower($1) limit 1', [tags[0]]);
                if (q.rows[0]?.id) {
                  topicId = q.rows[0].id;
                  topicMap.set(key, topicId);
                }
              }
            } catch {}
          }
        }

        // If no tags, infer topic from URL path (bbc, cnn common paths)
        if (!topicId && link) {
          const lc = String(link).toLowerCase();
          const inferred =
            lc.includes('/sport/') ? 'Sports' :
            lc.includes('/business/') ? 'Business' :
            lc.includes('/science/') ? 'Science' :
            lc.includes('/technology/') ? 'Technology' :
            lc.includes('/entertainment/') ? 'Entertainment' :
            lc.includes('/health/') ? 'Health' :
            'World';
          const key = inferred.toLowerCase();
          if (topicMap.has(key)) {
            topicId = topicMap.get(key);
          } else {
            try {
              const ins = await pool.query('insert into topics(name) values($1) on conflict (name) do nothing returning id', [inferred]);
              if (ins.rows[0]?.id) {
                topicId = ins.rows[0].id;
                topicMap.set(key, topicId);
              } else {
                const q = await pool.query('select id from topics where lower(name)=lower($1) limit 1', [inferred]);
                if (q.rows[0]?.id) {
                  topicId = q.rows[0].id;
                  topicMap.set(key, topicId);
                }
              }
            } catch {}
          }
        }

        if (!link) continue;

        // Upsert: insert new or update missing fields for existing URL
        await pool.query(
          `INSERT INTO articles(title, url, source, published_at, image_url, topic_id, tags)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (url) DO UPDATE SET
             title = EXCLUDED.title,
             source = COALESCE(articles.source, EXCLUDED.source),
             published_at = COALESCE(articles.published_at, EXCLUDED.published_at),
             image_url = COALESCE(articles.image_url, EXCLUDED.image_url),
             topic_id = COALESCE(articles.topic_id, EXCLUDED.topic_id),
             tags = COALESCE(articles.tags, EXCLUDED.tags)`,
          [title, link, source, pubDate, image, topicId, Array.isArray(tags) ? tags : null]
        );
      }
    } catch (e) {
      console.error('RSS error', url, e.message);
    }
  }
}

// Manual HTTPS fetch with headers; resolve redirects
function fetchRssText(url, attempt = 1) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      agent,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
        'Accept': 'application/rss+xml, application/xml;q=0.9, */*;q=0.8'
      },
      timeout: 15000
    }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        // Follow redirects
        fetchRssText(res.headers.location, attempt).then(resolve).catch(reject);
        return;
      }
      const chunks = [];
      res.on('data', (d) => chunks.push(d));
      res.on('end', () => {
        try {
          let buffer = Buffer.concat(chunks);
          // Handle gzip/deflate
          const enc = (res.headers['content-encoding'] || '').toLowerCase();
          if (enc.includes('gzip')) {
            try {
              const zlib = require('zlib');
              buffer = zlib.gunzipSync(buffer);
            } catch {}
          } else if (enc.includes('deflate')) {
            try {
              const zlib = require('zlib');
              buffer = zlib.inflateSync(buffer);
            } catch {}
          }
          let text = buffer.toString('utf8');
          // Remove any non-XML preamble (BOM or stray characters) before first '<'
          const firstLt = text.indexOf('<');
          if (firstLt > 0) text = text.slice(firstLt);
          resolve(text);
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('timeout', () => {
      req.destroy(new Error('Request timeout'));
    });
    req.on('error', (err) => {
      // Retry transient TLS/socket errors up to 3 attempts
      const transient = ['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN'];
      if (attempt < 3 && (transient.includes(err.code) || /TLS|socket/i.test(String(err.message)))) {
        setTimeout(() => {
          fetchRssText(url, attempt + 1).then(resolve).catch(reject);
        }, 500 * attempt);
      } else {
        reject(err);
      }
    });
  });
}
