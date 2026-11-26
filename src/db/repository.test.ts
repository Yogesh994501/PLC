import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseNotConfiguredError, getDb, isDatabaseConfigured, type DbInstance } from './index.ts';
import { plcProjects } from './schema.ts';
import { upsertUserProject } from './repository.ts';
import { createPaintSprayFX5UProject } from '../core/sample-projects.ts';

test('Lazy DB pool stays unconfigured without SQL env vars and throws DatabaseNotConfiguredError', () => {
  const prevHost = process.env.SQL_HOST;
  const prevUser = process.env.SQL_USER;
  const prevName = process.env.SQL_DB_NAME;
  try {
    delete process.env.SQL_HOST;
    delete process.env.SQL_USER;
    delete process.env.SQL_DB_NAME;
    assert.equal(isDatabaseConfigured(), false);
    assert.throws(() => getDb(), DatabaseNotConfiguredError);
  } finally {
    if (prevHost !== undefined) process.env.SQL_HOST = prevHost;
    if (prevUser !== undefined) process.env.SQL_USER = prevUser;
    if (prevName !== undefined) process.env.SQL_DB_NAME = prevName;
  }
});

test('upsertUserProject uses composite (userId, id) conflict target and throws if 0 rows persist', async () => {
  const sample = createPaintSprayFX5UProject();
  let capturedConflictTarget: unknown[] = [];
  let userInsertCalls = 0;

  const makeMockDb = (projectReturnRows: Array<{ id: string }>): DbInstance =>
    ({
      insert: (table: unknown) => ({
        values: () => ({
          onConflictDoUpdate: (config: { target: unknown[] }) => {
            if (table === plcProjects) {
              capturedConflictTarget = config.target;
            }
            return {
              returning: async () => {
                if (table === plcProjects) {
                  return projectReturnRows;
                }
                userInsertCalls += 1;
                return [{ id: 42, uid: 'uid-a', email: 'a@example.com', displayName: 'Alice' }];
              },
            };
          },
        }),
      }),
    }) as unknown as DbInstance;

  const saved = await upsertUserProject('uid-a', 'a@example.com', 'Alice', sample, {
    database: makeMockDb([{ id: sample.id }]),
  });

  assert.equal(userInsertCalls, 1);
  assert.equal(saved.id, sample.id);
  assert.equal(capturedConflictTarget.length, 2);
  assert.equal(capturedConflictTarget[0], plcProjects.userId);
  assert.equal(capturedConflictTarget[1], plcProjects.id);

  await assert.rejects(
    () =>
      upsertUserProject('uid-a', 'a@example.com', 'Alice', sample, {
        database: makeMockDb([]),
      }),
    /affected 0 rows/i
  );
});
