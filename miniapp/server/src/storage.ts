/**
 * Слой хранилища (Этап 7). Два драйвера с одинаковым интерфейсом:
 *  - PostgresDb — PostgreSQL (через `postgres`), для прода; включается env DATABASE_URL.
 *  - MemoryDb   — in-memory + JSON-снимок на диске, для разработки/тестов без базы.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import type { SyncPayload } from './shared/types.js';

export interface UserRow {
  id: string; // uuid / текстовый id
  tgId: number;
  username: string | null;
  firstName: string;
}

export interface Storage {
  upsertUser(tgId: number, username: string | null, firstName: string): Promise<UserRow>;
  getState(userId: string): Promise<SyncPayload | null>;
  putState(userId: string, state: SyncPayload, expected: number | null): Promise<boolean>;
  createSession(tokenHash: string, userId: string): Promise<void>;
  getSessionUserId(tokenHash: string): Promise<string | null>;
}

/* ---------------- Memory driver (dev) ---------------- */

interface MemShape {
  users: Record<string, UserRow & { tgId: number }>;
  byTgId: Record<string, string>;
  states: Record<string, SyncPayload>;
  sessions: Record<string, string>; // tokenHash -> userId
}

export class MemoryDb implements Storage {
  private data: MemShape = { users: {}, byTgId: {}, states: {}, sessions: {} };
  constructor(private snapshotPath: string) {
    if (existsSync(snapshotPath)) {
      this.data = JSON.parse(readFileSync(snapshotPath, 'utf8'));
    }
  }

  private persist() {
    mkdirSync(this.snapshotPath.slice(0, this.snapshotPath.lastIndexOf('/')), { recursive: true });
    writeFileSync(this.snapshotPath + '.tmp', JSON.stringify(this.data));
    renameSync(this.snapshotPath + '.tmp', this.snapshotPath);
  }

  async upsertUser(tgId: number, username: string | null, firstName: string): Promise<UserRow> {
    const existingId = this.data.byTgId[String(tgId)];
    if (existingId) {
      const u = this.data.users[existingId];
      u.username = username;
      u.firstName = firstName;
      this.persist();
      return u;
    }
    const id = `u_${tgId}`;
    const row: UserRow = { id, tgId, username, firstName };
    this.data.users[id] = row;
    this.data.byTgId[String(tgId)] = id;
    this.persist();
    return row;
  }

  async getState(userId: string): Promise<SyncPayload | null> {
    return this.data.states[userId] ?? null;
  }

  async putState(userId: string, state: SyncPayload, expected: number | null): Promise<boolean> {
    const old = this.data.states[userId];
    if ((old ? old.revision ?? 0 : null) !== expected) return false;
    this.data.states[userId] = state;
    try {
      this.persist();
      return true;
    } catch (error) {
      if (old) this.data.states[userId] = old;
      else delete this.data.states[userId];
      throw error;
    }
  }

  async createSession(tokenHash: string, userId: string): Promise<void> {
    this.data.sessions[tokenHash] = userId;
    this.persist();
  }

  async getSessionUserId(tokenHash: string): Promise<string | null> {
    return this.data.sessions[tokenHash] ?? null;
  }
}

/* ---------------- Postgres driver (prod) ---------------- */

export class PostgresDb implements Storage {
  constructor(private sql: import('postgres').Sql) {}

  static readonly SCHEMA = `
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      tg_id BIGINT UNIQUE NOT NULL,
      username TEXT,
      first_name TEXT NOT NULL DEFAULT 'Пользователь',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS user_states (
      user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      state JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `;

  async upsertUser(tgId: number, username: string | null, firstName: string): Promise<UserRow> {
    const rows = await this.sql<{ id: string }[]>`
      INSERT INTO users (tg_id, username, first_name) VALUES (${tgId}, ${username}, ${firstName})
      ON CONFLICT (tg_id) DO UPDATE SET username=${username}, first_name=${firstName}
      RETURNING id`;
    return { id: String(rows[0].id), tgId, username, firstName };
  }

  async getState(userId: string): Promise<SyncPayload | null> {
    const rows = await this.sql<{ state: SyncPayload }[]>`SELECT state FROM user_states WHERE user_id=${userId}`;
    return rows[0]?.state ?? null;
  }

  async putState(userId: string, state: SyncPayload, expected: number | null): Promise<boolean> {
    // Check and write in one SQL statement, also for the first concurrent insert.
    const json = JSON.stringify(state);
    const rows = expected === null
      ? await this.sql`INSERT INTO user_states (user_id, state)
          VALUES (${userId}, ${json}::text::jsonb)
          ON CONFLICT (user_id) DO NOTHING RETURNING user_id`
      : await this.sql`UPDATE user_states SET state=${json}::text::jsonb, updated_at=now()
          WHERE user_id=${userId} AND COALESCE((state->>'revision')::bigint, 0)=${expected}
          RETURNING user_id`;
    return rows.length === 1;
  }

  async createSession(tokenHash: string, userId: string): Promise<void> {
    await this.sql`INSERT INTO sessions (token_hash, user_id) VALUES (${tokenHash}, ${userId})
      ON CONFLICT DO NOTHING`;
  }

  async getSessionUserId(tokenHash: string): Promise<string | null> {
    const rows = await this.sql<{ user_id: string }[]>`SELECT user_id FROM sessions WHERE token_hash=${tokenHash}`;
    return rows[0] ? String(rows[0].user_id) : null;
  }
}
