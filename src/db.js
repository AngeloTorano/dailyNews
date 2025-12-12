import pg from 'pg';
import { config } from './config.js';

export const pool = new pg.Pool({ connectionString: config.databaseUrl });

export async function initSchema() {
  await pool.query(`
    create table if not exists topics (
      id serial primary key,
      name text unique not null
    );
    create table if not exists articles (
      id serial primary key,
      title text not null,
      url text not null,
      source text,
      published_at timestamptz,
      topic_id int references topics(id),
      tags text[],
      image_url text
    );
    -- Ensure ON CONFLICT (url) works by adding a unique index
    create unique index if not exists articles_url_unique on articles(url);
    create table if not exists users (
      id serial primary key,
      fist_name varchar(100),
      last_name varchar(100),
      birthdate date,
      age int,
      email text unique not null,
      password_hash text not null,
      created_at timestamptz default now()
    );
    create table if not exists favorites (
      user_id int references users(id) on delete cascade,
      article_id int references articles(id) on delete cascade,
      created_at timestamptz default now(),
      primary key(user_id, article_id)
    );
    create table if not exists user_topics (
      user_id int references users(id) on delete cascade,
      topic_id int references topics(id) on delete cascade,
      weight real default 1,
      primary key(user_id, topic_id)
    );
    create table if not exists user_actions (
      id serial primary key,
      user_id int references users(id) on delete cascade,
      article_id int references articles(id) on delete cascade,
      action_type text not null,
      timestamp timestamptz default now(),
      duration int
    );
  `);
}
