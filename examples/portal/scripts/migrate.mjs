import { localDatabase } from './settings.mjs';
import { getMigrations } from 'better-auth/db/migration';
import pg from 'pg';
if (process.env.DATABASE_URL !== localDatabase) throw new Error('This example only migrates the local portal database');
const database = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
try {
  const migration = await getMigrations({ database }, { throwOnUnsafe: true });
  await migration.runMigrations();
  await database.query(`
 CREATE TABLE IF NOT EXISTS portal_login (
   digest bytea PRIMARY KEY,
   destination text NOT NULL,
   state_cookie text NOT NULL,
   expires_at timestamptz NOT NULL DEFAULT now() + interval '5 minutes'
 );
 CREATE TABLE IF NOT EXISTS portal_session (
   digest bytea PRIMARY KEY,
   session_id text NOT NULL UNIQUE REFERENCES "session"(id) ON DELETE CASCADE,
   grant_ciphertext text NOT NULL,
   refresh_at timestamptz NOT NULL
 );
 CREATE TABLE IF NOT EXISTS portal_management (
   session_id text PRIMARY KEY REFERENCES portal_session(session_id) ON DELETE CASCADE,
   grant_ciphertext text NOT NULL,
   expires_at timestamptz NOT NULL
 );
 `);
} finally {
  await database.end();
}
