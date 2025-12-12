import dotenv from 'dotenv';
dotenv.config();

export const config = {
  port: process.env.PORT ? Number(process.env.PORT) : 3000,
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/newsdb',
  aiProvider: process.env.AI_PROVIDER ?? 'anthropic',
  anthropic: {
    apiKey: process.env.ANTHROPIC_API_KEY ?? '',
    model: process.env.ANTHROPIC_MODEL ?? 'claude-3.5-sonnet-20241022'
  },
  rssFeeds: (process.env.RSS_FEEDS ?? '').split(',').filter(Boolean)
};
