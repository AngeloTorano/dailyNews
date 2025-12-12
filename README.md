# News Backend (Node + Express + PostgreSQL)

## Setup
1. Create `.env` from `.env.example` and set values:
   - `DATABASE_URL`
   - `RSS_FEEDS`

2. Install dependencies and run:
```bash
cd Backend
npm install
npm run start
```

3. Initialize articles by ingesting RSS:
```bash
curl -X POST http://localhost:3000/admin/ingest
```

## API
- `GET /api/feed?limit=20&offset=0` — recent feed
- `POST /api/article/summary` — summarize article text using the configured provider
- `GET /api/topics` — list topics
- `POST /admin/ingest` — fetch RSS feeds
 - `POST /admin/seed-topics` — seed default topics
 - `POST /api/register` — create user and return JWT
 - `POST /api/login` — login and return JWT
 - `GET /api/me` — get profile
 - `PUT /api/me` — update profile
 - `GET /api/me/topics` — get topic weights
 - `POST /api/me/topics` — save topic weights
 - `GET /api/feed/personalized` — personalized feed (auth)

## Summary implementation (no AI)
`/api/article/summary` performs a local truncation only.

## Notes
- Ensure PostgreSQL is running and `DATABASE_URL` is correct.
- RSS ingestion relies on feed URLs in `RSS_FEEDS`.
 - JWT secret: set `JWT_SECRET` in `.env` for production.
