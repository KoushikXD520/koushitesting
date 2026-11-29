import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

export const now = () => new Date().toISOString();
export const uid = () => randomUUID();
export const stable = (...values) => createHash('sha256').update(JSON.stringify(values)).digest('hex').slice(0, 28);

export class AppError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function required(value, label, limit = 500) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > limit) {
    throw new AppError(`${label} must contain 1–${limit} characters.`);
  }
  return value.trim();
}

export function optional(value, label, limit = 500) {
  return value === undefined || value === null || value === '' ? '' : required(value, label, limit);
}

export function oneOf(value, values, label) {
  if (!values.includes(value)) throw new AppError(`Choose a valid ${label}.`);
  return value;
}

export function find(store, table, id) {
  if (typeof id !== 'string' || !id) throw new AppError('Choose an item first.');
  const row = store.get(`SELECT * FROM ${table} WHERE id = ?`, id);
  if (!row) throw new AppError('That item could not be found.', 404);
  return row;
}

export function openStore(directory) {
  const root = resolve(directory);
  const audioDir = resolve(root, 'audio');
  mkdirSync(audioDir, { recursive: true });
  const db = new DatabaseSync(resolve(root, 'workspace.sqlite'));
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  db.prepare("UPDATE recordings SET status = 'failed', error = 'Processing was interrupted. Retry when ready.' WHERE status = 'processing'").run();
  return {
    audioDir,
    get: (sql, ...args) => db.prepare(sql).get(...args),
    all: (sql, ...args) => db.prepare(sql).all(...args),
    run: (sql, ...args) => db.prepare(sql).run(...args),
    close: () => db.close(),
    tx(task) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = task();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
  };
}

export function touch(store, id) {
  store.run('UPDATE investigations SET updated_at = ? WHERE id = ?', now(), id);
}

export function consent(store, id, scope, decision = true) {
  store.run('INSERT INTO consent_records VALUES (?, ?, ?, ?, ?)', uid(), id, scope, Number(decision), now());
}
