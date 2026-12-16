import { localDatabase } from './settings.mjs';
import { getMigrations } from 'better-auth/db/migration';
import pg from 'pg';
if (process.env.DATABASE_URL !== localDatabase) throw new Error('This example only migrates the local portal database');
const database = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
try {
  const migration = await getMigrations({ database }, { throwOnUnsafe: true });
  await migration.runMigrations();
  await database.query(`
 CREATE TABLE IF NOT EXISTS portal_member (
   user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
   administrator boolean NOT NULL DEFAULT false,
   applications jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(applications)='array'),
   revision integer NOT NULL DEFAULT 0
 );
 CREATE TABLE IF NOT EXISTS portal_access_log (
   actor text NOT NULL,
   member text NOT NULL,
   revision integer NOT NULL,
   changed_at timestamptz NOT NULL DEFAULT now(),
   previous_access jsonb NOT NULL,
   new_access jsonb NOT NULL,
   PRIMARY KEY(member,revision)
 );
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
 `);
} finally {
  await database.end();
}
