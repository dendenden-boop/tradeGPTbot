import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createPostgresPaperPostexecutionReservation } from '../../../paper-engine/src/postgres-postexecution-reservation.js';
import { currentOrderTargetReady, openActual } from '../paper-execution-commit.integration.test.js';
import {
  startFixtureConnection,
  startFixtureEffects,
  startFixturePolicy,
  startFixtureSql,
  startIo,
} from './paper-execution-start.js';
import { registryCommitProxy } from './registry-commit-proxy.js';

beforeAll(async () => {
  const { rows } = await startFixtureSql<{ ready: boolean }>(`SELECT EXISTS (
    SELECT 1 FROM _prisma_migrations WHERE migration_name='202611250001_paper_postexecution_preparation_basis'
      AND finished_at IS NOT NULL AND rolled_back_at IS NULL
  ) AND to_regprocedure('ctp_paper.postexecution_basis(jsonb)') IS NOT NULL AS ready`);
  expect(rows).toEqual([{ ready: true }]);
});

const open = (connectionString = startFixtureConnection()) =>
  createPostgresPaperPostexecutionReservation({ connectionString, environment: 'test' });

it('phase13 successor basis reopens the exact reserved book without renewing Risk or writing effects', async () => {
  const { f, request } = await currentOrderTargetReady();
  const input = { source: request.source, target: request.target, key: 'basis-' + randomUUID() };
  const tenant = f.c.owner.tenantId;
  const writer = await open();
  let reader: Awaited<ReturnType<typeof open>> | undefined;
  try {
    const receipt = await writer.reserve(input, startIo());
    const original = await openActual(startFixtureConnection());
    const executed = await original.read(f.request, startIo());
    expect(executed.kind).toBe('COMMITTED');
    const effects = await startFixtureEffects(tenant);
    const basis = await writer.readPreparationBasis(input, startIo());
    const { rows: expiry } = await startFixtureSql<{ expires_ms: string }>(
      'SELECT floor(extract(epoch FROM "expiresAt")*1000)::text expires_ms FROM public.risk_reservation WHERE id=$1 AND "tenantId"=$2',
      [receipt.reservationId, tenant],
    );
    expect(basis).toMatchObject({
      kind: 'PAPER_POSTEXECUTION_PREPARATION_BASIS',
      receipt,
      target: { ...input.target, status: 'CREATED', orderVersion: 0 },
      book: { id: receipt.bookId, revision: receipt.revision },
      hold: { id: receipt.debits[0].holdId, amount: receipt.debits[0].amount },
      reservationExpiresAt: Number(expiry[0]?.expires_ms),
    });
    expect(basis?.book.state.holds).toContainEqual(basis?.hold);
    await writer.close();
    await startFixturePolicy(tenant, 'USER', { maxOrderNotional: '1' });
    reader = await open();
    expect(await reader.readPreparationBasis(input, startIo())).toEqual(basis);
    expect(await reader.read(input, startIo())).toEqual(receipt);
    expect(await original.read(f.request, startIo())).toEqual(executed);
    expect(await startFixtureEffects(tenant)).toEqual(effects);
    await expect(
      reader.readPreparationBasis({ ...input, key: 'different' }, startIo()),
    ).rejects.toThrow('PAPER_ADMISSION_CONFLICT');
  } finally {
    await reader?.close();
    await writer.close();
  }
});

it('phase13 successor basis exposes neither missing evidence nor an uncertain COMMIT', async () => {
  const { f, request } = await currentOrderTargetReady();
  const input = { source: request.source, target: request.target, key: 'basis-' + randomUUID() };
  const writer = await open();
  const proxy = await registryCommitProxy(startFixtureConnection(), 'PAPER_EXECUTION_SOURCE');
  let reader: Awaited<ReturnType<typeof open>> | undefined;
  try {
    expect(await writer.readPreparationBasis(input, startIo())).toBeNull();
    const receipt = await writer.reserve(input, startIo());
    const effects = await startFixtureEffects(f.c.owner.tenantId);
    reader = await open(proxy.connectionString);
    proxy.arm();
    await expect(reader.readPreparationBasis(input, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_UNCERTAIN',
    );
    expect(proxy.dropped()).toBe(1);
    expect(await writer.readPreparationBasis(input, startIo())).toMatchObject({ receipt });
    expect(await startFixtureEffects(f.c.owner.tenantId)).toEqual(effects);
  } finally {
    await reader?.close();
    await proxy.close();
    await writer.close();
  }
});

async function seedReservedBasis() {
  const writer = await open();
  try {
    const key = 'basis-' + randomUUID();
    const { f, request } = await currentOrderTargetReady();
    const tenant = f.c.owner.tenantId;
    const input = { source: request.source, target: request.target, key };
    const receipt = await writer.reserve(input, startIo());
    const historical = await writer.readPreparationBasis(input, startIo());
    expect(historical).toMatchObject({ receipt });
    const effects = await startFixtureEffects(tenant);
    return { tenant, account: f.c.owner.accountId, input, receipt, historical, effects };
  } finally {
    await writer.close();
  }
}

describe('phase13 successor basis authorization rotation', () => {
  let seeded: Awaited<ReturnType<typeof seedReservedBasis>>;

  beforeAll(async () => {
    seeded = await seedReservedBasis();
  });

  it('recovers the same ACTIVE hold after both authorization epochs rotate', async () => {
    const { tenant, account, input, receipt, historical, effects } = seeded;
    const {
      rows: [epochs],
    } = await startFixtureSql<{ userSessionEpoch: string; permissionEpoch: string }>(
      `WITH rotated_user AS (
        UPDATE public."user" SET "sessionEpoch"="sessionEpoch"+1 WHERE id=$1 RETURNING "sessionEpoch"::text AS "userSessionEpoch"
      ), rotated_account AS (
        UPDATE public.exchange_account SET "permissionEpoch"="permissionEpoch"+1 WHERE "tenantId"=$1 AND id=$2
        RETURNING "permissionEpoch"::text AS "permissionEpoch"
      ) SELECT * FROM rotated_user CROSS JOIN rotated_account`,
      [tenant, account],
    );
    if (!epochs) throw Error('TEST_EPOCH_ROTATION_MISSING');

    const reader = await open();
    try {
      await expect(reader.readPreparationBasis(input, startIo())).rejects.toThrow(
        'PAPER_ADMISSION_SCOPE',
      );
      for (const authorization of [
        { ...input.source.authorization, userSessionEpoch: epochs.userSessionEpoch },
        { ...input.source.authorization, permissionEpoch: epochs.permissionEpoch },
      ]) {
        await expect(
          reader.readPreparationBasis(
            { ...input, source: { ...input.source, authorization } },
            startIo(),
          ),
        ).rejects.toThrow('PAPER_ADMISSION_SCOPE');
      }
      const current = { ...input, source: { ...input.source, authorization: epochs } };
      expect(await reader.read(current, startIo())).toEqual(receipt);
      expect(await reader.readPreparationBasis(current, startIo())).toEqual(historical);
      expect(await startFixtureEffects(tenant)).toEqual(effects);
      expect(
        (
          await startFixtureSql(
            'SELECT status::text FROM public.risk_reservation WHERE "tenantId"=$1 AND id=$2',
            [tenant, receipt.reservationId],
          )
        ).rows,
      ).toEqual([{ status: 'ACTIVE' }]);
    } finally {
      await reader.close();
    }
  });
});
