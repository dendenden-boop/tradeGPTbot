// PAPER POSTEXECUTION migration72 acceptance.
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { readFile } from 'node:fs/promises';
import {
  integrationProof,
  isOwnerProofScope,
  isSharedNativeScope,
  requireDatabaseProofReport,
} from './integration-proof.mjs';
// BEGIN CERTIFIED CLUSTER PARENT_IMPORT
import { createOwnedSecondaryPostgres } from './owned-native-secondary.mjs';
// END CERTIFIED CLUSTER PARENT_IMPORT
import {
  nativeWindowIdentity,
  readNativeWindow,
  remainingNativeBudget,
} from './native-proof-window.mjs';
import {
  composeArgs,
  localPort,
  report,
  requireDocker,
  run,
  sanitize,
  testEnvironment,
} from './docker-test-utils.mjs';

const proof = integrationProof(process.argv.slice(2));
const nativeWindow = isSharedNativeScope(proof.mode)
  ? readNativeWindow(process.env.CTP_NATIVE_WINDOW, nativeWindowIdentity())
  : undefined;
const test = testEnvironment('integration');
const file = 'infra/compose.test.yml';
const options = { env: test.env, secrets: test.secrets };
const startedAt = new Date().toISOString();
let resourcesMayExist = false;
// BEGIN CERTIFIED CLUSTER PARENT_STATE
let secondaryPostgres, secondaryIdentity;
const needsSecondary = ['full', 'database', 'cohorts'].includes(proof.mode);
// END CERTIFIED CLUSTER PARENT_STATE
let outcome = {
  status: 'FAIL',
  startedAt,
  project: test.project,
  proofScope: proof.mode,
  nativeWindow,
};

async function selectPorts() {
  const reservations = [];
  try {
    for (const field of ['CTP_TEST_POSTGRES_PORT', 'CTP_TEST_REDIS_PORT']) {
      const server = createServer();
      reservations.push(server);
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen({ host: '127.0.0.1', port: 0, exclusive: true }, resolve);
      });
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Expected a loopback port');
      test.env[field] = String(address.port);
    }
  } finally {
    await Promise.all(
      reservations.map((server) => new Promise((resolve) => server.close(resolve))),
    );
  }
  // Docker fails the run if another process takes a selected port before up.
  // Explicit per-run bindings survive stop/start; Docker's port=0 bindings do not.
}

try {
  await requireDocker(options);
  await selectPorts();
  await run('docker', composeArgs(file, test.project, ['config', '--quiet']), options);
  await run('docker', composeArgs(file, test.project, ['pull', 'postgres', 'redis']), {
    ...options,
    timeoutMs: 600_000,
  });
  resourcesMayExist = true;
  await run(
    'docker',
    composeArgs(file, test.project, ['up', '-d', '--wait', '--wait-timeout', '60']),
    options,
  );
  const postgresPort = localPort(
    await run('docker', composeArgs(file, test.project, ['port', 'postgres', '5432']), options),
  );
  const redisPort = localPort(
    await run('docker', composeArgs(file, test.project, ['port', 'redis', '6379']), options),
  );
  // BEGIN CERTIFIED CLUSTER PARENT_START
  if (needsSecondary) {
    secondaryPostgres = createOwnedSecondaryPostgres({
      project: test.project,
      env: test.env,
      secrets: test.secrets,
    });
    secondaryIdentity = await secondaryPostgres.start();
  }
  // END CERTIFIED CLUSTER PARENT_START
  if (proof.dependencies)
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.dependencies.config.ts',
      ],
      {
        ...options,
        echo: true,
        env: {
          ...test.env,
          NODE_ENV: 'test',
          CTP_TEST_PROJECT: test.project,
          DATABASE_URL: `postgresql://ctp_test:${test.env.POSTGRES_PASSWORD}@127.0.0.1:${postgresPort}/ctp_test`,
          REDIS_URL: `redis://:${test.env.REDIS_PASSWORD}@127.0.0.1:${redisPort}/0`,
        },
      },
    );
  await run(process.execPath, ['scripts/test-database.mjs', ...proof.databaseArgs], {
    ...options,
    echo: true,
    // Default/legacy full runs retain the 1020s serial parent. CI delegates
    // Auth explicitly into a separate owned cluster with its own 360s parent;
    // the native 480s and Auth 120/180s child deadlines remain unchanged.
    timeoutMs: nativeWindow ? remainingNativeBudget(nativeWindow) : proof.timeoutMs,
    env: {
      ...test.env,
      NODE_ENV: 'test',
      CTP_TEST_PROJECT: test.project,
      DATABASE_MIGRATION_URL: `postgresql://ctp_test:${test.env.POSTGRES_PASSWORD}@127.0.0.1:${postgresPort}/ctp_test`,
      REDIS_URL: `redis://:${test.env.REDIS_PASSWORD}@127.0.0.1:${redisPort}/0`,
      // BEGIN CERTIFIED CLUSTER PARENT_ENV
      ...(secondaryIdentity
        ? {
            CTP_TEST_SECONDARY_PROJECT: secondaryIdentity.project,
            CTP_TEST_SECONDARY_POSTGRES_PORT: String(secondaryIdentity.port),
            CTP_TEST_SECONDARY_IDENTITY: JSON.stringify(secondaryIdentity),
          }
        : {}),
      // END CERTIFIED CLUSTER PARENT_ENV
    },
  });
  const databaseReport = JSON.parse(
    await readFile(
      new URL(
        `../test-results/${proof.mode === 'auth' ? 'database-auth' : isOwnerProofScope(proof.mode) ? 'database-owners' : 'database'}.json`,
        import.meta.url,
      ),
      'utf8',
    ),
  );
  requireDatabaseProofReport(databaseReport, proof.mode);
  for (const field of ['ownerSuites', 'populatedUpgrades', 'nativeCohorts', 'isolatedReset'])
    outcome[field] = databaseReport[field];
  // BEGIN CERTIFIED CLUSTER PARENT_REPORT
  if (needsSecondary) {
    if (
      databaseReport.nativeClusterIsolation?.status !== 'PASS' ||
      databaseReport.nativeClusterIsolation?.actors !== 32 ||
      // BEGIN PAPER EXECUTED VALUATION MIGRATION_COUNT
      // BEGIN PAPER HISTORICAL INVENTORY MIGRATION_COUNT
      // BEGIN PAPER CURRENT RISK MIGRATION_COUNT
      // BEGIN PAPER CURRENT ORDER RISK MIGRATION_COUNT
      databaseReport.nativeClusterIsolation?.migrations !== 83 ||
      // END PAPER CURRENT ORDER RISK MIGRATION_COUNT
      // END PAPER CURRENT RISK MIGRATION_COUNT
      // END PAPER HISTORICAL INVENTORY MIGRATION_COUNT
      // END PAPER EXECUTED VALUATION MIGRATION_COUNT
      ['admission', 'startedExecution', 'nativeAdmission'].some(
        (key) => databaseReport.nativeClusterIsolation?.secondaryResets?.[key] !== 'PASS',
      ) ||
      databaseReport.nativeClusterIsolation?.primary?.project !== test.project ||
      databaseReport.nativeClusterIsolation?.secondary?.project !== secondaryIdentity.project ||
      databaseReport.nativeClusterIsolation?.secondary?.containerId !==
        secondaryIdentity.containerId
    )
      throw Error('NATIVE_CLUSTER_ISOLATION_REPORT');
    outcome.nativeClusterIsolation = databaseReport.nativeClusterIsolation;
    await secondaryPostgres.identity();
  }
  // END CERTIFIED CLUSTER PARENT_REPORT
  outcome.status = nativeWindow ? 'PARTIAL' : 'PASS';
} catch (error) {
  const message = error instanceof Error ? error.message : 'Integration runner failed';
  console.error(message);
  outcome = { ...outcome, status: 'FAIL', reason: message };
  if (resourcesMayExist) {
    const diagnostics = {};
    for (const [name, args] of [
      ['services', ['ps', '--all', '--format', 'json']],
      ['logs', ['logs', '--no-color', '--tail', '120']],
    ]) {
      try {
        diagnostics[name] = sanitize(
          await run('docker', composeArgs(file, test.project, args), {
            ...options,
            timeoutMs: 10_000,
          }),
          test.secrets,
        );
      } catch {
        diagnostics[name] = 'Unavailable';
      }
    }
    outcome.diagnostics = diagnostics;
  }
  process.exitCode = 1;
} finally {
  // BEGIN CERTIFIED CLUSTER PARENT_CLEANUP
  if (secondaryPostgres) {
    try {
      await secondaryPostgres.close();
      outcome.secondaryCleanup = 'PASS';
    } catch {
      outcome = { ...outcome, status: 'FAIL', secondaryCleanup: 'FAIL' };
      process.exitCode = 1;
    }
  }
  // END CERTIFIED CLUSTER PARENT_CLEANUP
  if (resourcesMayExist) {
    try {
      await run(
        'docker',
        composeArgs(file, test.project, ['down', '--volumes', '--remove-orphans']),
        options,
      );
    } catch {
      console.error(
        `Cleanup failed for owned test project ${test.project}; inspect it before another run.`,
      );
      outcome = { ...outcome, status: 'FAIL', cleanup: 'FAIL' };
      process.exitCode = 1;
    }
  }
  if (nativeWindow) {
    try {
      remainingNativeBudget(nativeWindow);
    } catch {
      outcome = { ...outcome, status: 'FAIL', reason: 'NATIVE_WINDOW_EXPIRED' };
      process.exitCode = 1;
    }
  }
  await report('integration', { ...outcome, completedAt: new Date().toISOString() });
}
