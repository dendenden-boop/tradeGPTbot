import { randomUUID } from 'node:crypto';
import { beforeAll, expect, it } from 'vitest';
import { createPostgresPaperPostexecutionReservation } from '../../../paper-engine/src/postgres-postexecution-reservation.js';
import { currentOrderTargetReady } from '../paper-execution-commit.integration.test.js';
import {
  startFixtureConnection,
  startFixtureEffects,
  startFixturePause,
  startFixturePolicy,
  startFixtureSql,
  startIo,
} from './paper-execution-start.js';
import { registryCommitProxy } from './registry-commit-proxy.js';

beforeAll(async () => {
  const { rows } = await startFixtureSql(`SELECT EXISTS (
    SELECT 1 FROM _prisma_migrations WHERE migration_name='202611250001_paper_postexecution_preparation_basis'
      AND finished_at IS NOT NULL AND rolled_back_at IS NULL
  ) AS deployed,
    has_function_privilege('ctp_paper_risk_admission','ctp_paper.postexecution_preparation_facts(jsonb)','EXECUTE') AS helper_access,
    has_function_privilege('ctp_paper_risk_admission','ctp_paper.reconcile_admission(jsonb)','EXECUTE') AS rpc_access`);
  expect(rows).toEqual([{ deployed: true, helper_access: false, rpc_access: true }]);
});

const open = (connectionString = startFixtureConnection()) =>
  createPostgresPaperPostexecutionReservation({ connectionString, environment: 'test' });

it('phase13 successor prerequisites reads the current policy and the exact durable hold together', async () => {
  const { f, request } = await currentOrderTargetReady();
  const { tenantId } = f.c.owner;
  const input = {
    source: request.source,
    target: request.target,
    key: 'prerequisites-' + randomUUID(),
  };
  const writer = await open();
  let reader: Awaited<ReturnType<typeof open>> | undefined;
  try {
    expect(await writer.readPreparationPrerequisites(input, startIo())).toBeNull();
    const receipt = await writer.reserve(input, startIo());
    const effects = await startFixtureEffects(tenantId);
    const historical = await writer.readPreparationBasis(input, startIo());
    await writer.close();
    await startFixturePolicy(tenantId, 'USER', { maxOrderNotional: '1' });
    reader = await open();
    const facts = await reader.readPreparationPrerequisites(input, startIo());
    expect(facts).toMatchObject({
      kind: 'PAPER_POSTEXECUTION_PREPARATION_PREREQUISITES',
      basis: historical,
      order: { ...request.target, orderVersion: 0 },
      reservation: { id: receipt.reservationId, status: 'ACTIVE' },
      policies: { user: { limits: { maxOrderNotional: '1' } } },
    });
    expect(facts!.validUntil).toBeLessThanOrEqual(historical!.originalValidUntil);
    expect(await startFixtureEffects(tenantId)).toEqual(effects);
  } finally {
    await reader?.close();
    await writer.close();
  }
});

it('phase13 successor prerequisites returns uncertainty after lost COMMIT and rejects changed controls, rules or permission', async () => {
  const { f, request } = await currentOrderTargetReady();
  const { tenantId } = f.c.owner;
  const input = {
    source: request.source,
    target: request.target,
    key: 'prerequisites-' + randomUUID(),
  };
  const writer = await open();
  const proxy = await registryCommitProxy(startFixtureConnection(), 'PAPER_EXECUTION_SOURCE');
  let reader: Awaited<ReturnType<typeof open>> | undefined;
  try {
    const receipt = await writer.reserve(input, startIo());
    const effects = await startFixtureEffects(tenantId);
    reader = await open(proxy.connectionString);
    proxy.arm();
    await expect(reader.readPreparationPrerequisites(input, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_UNCERTAIN',
    );
    expect(proxy.dropped()).toBe(1);
    expect(await writer.readPreparationPrerequisites(input, startIo())).toMatchObject({
      basis: { receipt },
    });
    await startFixturePause(tenantId, 'PAUSED');
    await expect(writer.readPreparationPrerequisites(input, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_LIMIT',
    );
    await startFixturePause(tenantId, 'RUNNING');
    const ruleId = f.f.s.key.dbRuleId;
    await startFixtureSql(
      'UPDATE public.instrument_rule_version SET "isCurrent"=false WHERE id=$1',
      [ruleId],
    );
    await expect(writer.readPreparationPrerequisites(input, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_EVIDENCE',
    );
    await startFixtureSql(
      'UPDATE public.instrument_rule_version SET "isCurrent"=true WHERE id=$1',
      [ruleId],
    );
    await startFixtureSql('UPDATE public."user" SET "sessionEpoch"="sessionEpoch"+1 WHERE id=$1', [
      tenantId,
    ]);
    await expect(writer.readPreparationPrerequisites(input, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_SCOPE',
    );
    expect(await startFixtureEffects(tenantId)).toEqual(effects);
  } finally {
    await reader?.close();
    await proxy.close();
    await writer.close();
  }
});
