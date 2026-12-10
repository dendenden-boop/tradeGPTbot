// PAPER POSTEXECUTION migration72 acceptance.
import {
  verifyCompiledPaperPostexecution,
  verifyPaperPostexecutionStorage,
  verifyPaperPostexecutionUpgrade,
} from './paper-postexecution-upgrade.mjs';
import {
  verifyPaperPostexecutionBasisStorage,
  verifyPaperPostexecutionBasisUpgrade,
} from './paper-postexecution-basis-upgrade.mjs';
import {
  verifyCompiledPaperPostexecutionPreparedUpgrade,
  verifyPaperPostexecutionPreparedUpgrade,
} from './paper-postexecution-prepared-upgrade.mjs';
import {
  verifyCompiledPaperPostexecutionStartUpgrade,
  verifyPaperPostexecutionStartUpgrade,
} from './paper-postexecution-start-upgrade.mjs';
import {
  verifyCompiledPaperPostexecutionStopUpgrade,
  verifyPaperPostexecutionStopUpgrade,
} from './paper-postexecution-not-sent-upgrade.mjs';
import {
  verifyCompiledPaperPostexecutionUnknownUpgrade,
  verifyPaperPostexecutionUnknownUpgrade,
} from './paper-postexecution-unknown-upgrade.mjs';
import {
  verifyCompiledPaperPostexecutionStartAmbiguityUpgrade,
  verifyPaperPostexecutionStartAmbiguityUpgrade,
} from './paper-postexecution-start-ambiguity-upgrade.mjs';
import { verifyPaperPostexecutionStartOriginUpgrade } from './paper-postexecution-start-origin-upgrade.mjs';
import { verifyPaperSuccessorExecutionSourceUpgrade } from './paper-successor-execution-source-upgrade.mjs';
import {
  verifyPaperPostexecutionReauthorizationStorage,
  verifyPaperPostexecutionReauthorizationUpgrade,
} from './paper-postexecution-reauthorization-upgrade.mjs';
import {
  verifyPaperSuccessorExecutionCommitStorage,
  verifyPaperSuccessorExecutionCommitUpgrade,
} from './paper-successor-execution-commit-upgrade.mjs';
import {
  verifyPaperSuccessorTerminalReleaseReset,
  verifyPaperSuccessorTerminalReleaseUpgrade,
} from './paper-successor-terminal-release-upgrade.mjs';
// BEGIN WRITER OWNER PARTITIONS IMPORT
import { performance } from 'node:perf_hooks';
import { prepareWriterOwnerClone, runWriterOwnerSuite } from './writer-owner-suite.mjs';
// END WRITER OWNER PARTITIONS IMPORT
// BEGIN PAPER CURRENT ORDER RISK IMPORT
import {
  verifyPaperCurrentOrderRiskStorage,
  verifyPaperCurrentOrderRiskUpgrade,
  verifyCompiledCurrentOrderRisk,
} from './paper-current-order-risk-upgrade.mjs';
// END PAPER CURRENT ORDER RISK IMPORT
// BEGIN PAPER CURRENT RISK IMPORT
// BEGIN PAPER CURRENT RISK MARKET IMPORT
import {
  verifyPaperCurrentRiskMarketStorage,
  verifyPaperCurrentRiskMarketUpgrade,
} from './paper-current-risk-market-upgrade.mjs';
// END PAPER CURRENT RISK MARKET IMPORT
import {
  verifyPaperCurrentRiskStorage,
  verifyPaperCurrentRiskUpgrade,
  verifyCompiledCurrentRisk,
} from './paper-current-risk-upgrade.mjs';
// END PAPER CURRENT RISK IMPORT
// REGISTRY_DOMAIN_EARLY_NATIVE: new profile requires actual owned registry role proof.
// BEGIN PAPER HISTORICAL INVENTORY IMPORT
import {
  verifyPaperHistoricalInventoryStorage,
  verifyPaperHistoricalInventoryUpgrade,
  verifyCompiledHistoricalInventory,
} from './paper-historical-inventory-upgrade.mjs';
// BEGIN PAPER EXECUTED VALUATION IMPORT
// END PAPER HISTORICAL INVENTORY IMPORT
import {
  verifyPaperExecutedValuationStorage,
  verifyPaperExecutedValuationUpgrade,
  verifyCompiledExecutedValuation,
} from './paper-executed-valuation-upgrade.mjs';
// END PAPER EXECUTED VALUATION IMPORT
// BEGIN PAPER STARTED PREVIEW IMPORT
import { verifyStartedPreviewParallelFiles } from './database-cohorts.mjs';
// END PAPER STARTED PREVIEW IMPORT
// BEGIN ROLE SCOPED NATIVE IMPORT
import { planRoleScopedCohorts, runRoleScopedCohorts } from './role-scoped-cohorts.mjs';
import { scopedMainDatabaseName, verifyScopedMainFiles } from './native-main-scopes.mjs';
// END ROLE SCOPED NATIVE IMPORT
// BEGIN CERTIFIED CLUSTER DATABASE_IMPORT
import { bootstrapNativeCluster } from './native-cluster-bootstrap.mjs';
import {
  planRegistryIsolatedCohorts,
  runRegistryIsolatedCohorts,
} from './cluster-isolated-cohorts.mjs';
const retainedRoleScopedRunner = runRoleScopedCohorts;
// END CERTIFIED CLUSTER DATABASE_IMPORT
import assert from 'node:assert/strict';
import {
  verifyPaperExecutionCommitStorage,
  verifyPaperExecutionCommitUpgrade,
} from './paper-execution-commit-upgrade.mjs';
// BEGIN PAPER STARTED RISK IMPORT
import {
  verifyPaperStartedRiskUpgrade,
  verifyPaperStartedRiskStorage,
} from './paper-started-risk-upgrade.mjs';
import { verifyStartedRiskParallelFiles } from './database-cohorts.mjs';
// END PAPER STARTED RISK IMPORT
// BEGIN PAPER STARTED SOURCE IMPORT
import {
  verifyPaperStartedSourceUpgrade,
  verifyPaperStartedSourceStorage,
} from './paper-started-source-upgrade.mjs';
import { verifyStartedSourceParallelFiles } from './database-cohorts.mjs';
// END PAPER STARTED SOURCE IMPORT
// BEGIN PAPER EXECUTION START IMPORT
import {
  capturePaperExecutionStartUpgrade,
  verifyPaperExecutionStartUpgrade,
  verifyPaperExecutionStartStorage,
} from './paper-execution-start-upgrade.mjs';
// END PAPER EXECUTION START IMPORT
import { databaseProof, isOwnerProofScope, isSharedNativeScope } from './integration-proof.mjs';
// BEGIN NATIVE PARTITION IMPORT
import {
  nativeWindowIdentity,
  readNativeWindow,
  remainingNativeBudget,
} from './native-proof-window.mjs';
// END NATIVE PARTITION IMPORT
import { randomBytes, randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, writeFile, unlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { run, report, workspace } from './docker-test-utils.mjs';
import {
  discoverDatabaseFiles,
  planDatabaseCohorts,
  // BEGIN ROLE SCOPED NATIVE RUNNER_IMPORT
  // END ROLE SCOPED NATIVE RUNNER_IMPORT
  mergeDatabaseReports,
  verifyAdmissionParallelFiles,
  // BEGIN PAPER EXECUTION START OVERLAP_IMPORT
  verifyExecutionStartParallelFiles,
  // END PAPER EXECUTION START OVERLAP_IMPORT
} from './database-cohorts.mjs';
import { prepareAuditUpgrade, verifyAuditUpgrade } from './test-database-audit-upgrade.mjs';
import { exerciseAuthDatabaseHardening } from './test-auth-database-hardening.mjs';
import { preparePortfolioUpgrade, verifyPortfolioUpgrade } from './portfolio-upgrade.mjs';
import {
  capturePaperAdmissionUpgrade,
  verifyPaperAdmissionUpgrade,
} from './paper-admission-upgrade.mjs';
import { verifyPaperUnknownUpgrade } from './paper-unknown-upgrade.mjs';
import { verifyPaperWithdrawalUpgrade } from './paper-withdrawal-upgrade.mjs';
// BEGIN PAPER RELEASE IMPORT
import { verifyPaperWithdrawalReleaseUpgrade } from './paper-withdrawal-release-upgrade.mjs';
// END PAPER RELEASE IMPORT
// BEGIN PAPER CANCEL IMPORT
import {
  preparePaperUnsentCancellationUpgrade,
  verifyPaperUnsentCancellationUpgrade,
} from './paper-unsent-cancellation-upgrade.mjs';
// END PAPER CANCEL IMPORT
// BEGIN PAPER EXECUTION SOURCE IMPORT
import { verifyPaperExecutionSourceUpgrade } from './paper-execution-source-upgrade.mjs';
// END PAPER EXECUTION SOURCE IMPORT
// BEGIN PAPER ATTEMPT JOURNAL IMPORT
import { verifyPaperAttemptJournalUpgrade } from './paper-attempt-journal-upgrade.mjs';
// END PAPER ATTEMPT JOURNAL IMPORT
// BEGIN PAPER EXECUTION RISK IMPORT
import { verifyPaperExecutionRiskUpgrade } from './paper-execution-risk-upgrade.mjs';
// END PAPER EXECUTION RISK IMPORT
// BEGIN PAPER PREPARATION INVENTORY IMPORT
import { verifyPreparationInventoryUpgrade } from './preparation-inventory-upgrade.mjs';
// END PAPER PREPARATION INVENTORY IMPORT
// BEGIN BOOK UPGRADE RECOVERY IMPORT
import { bookUpgradeFixtureOperation } from '../packages/database/test/fixtures/book-upgrade-recovery.ts';
// END BOOK UPGRADE RECOVERY IMPORT

const proof = databaseProof(process.argv.slice(2));
// BEGIN NATIVE PARTITION WINDOW
const nativeWindow = isSharedNativeScope(proof.mode)
  ? readNativeWindow(process.env.CTP_NATIVE_WINDOW, nativeWindowIdentity())
  : undefined;
// END NATIVE PARTITION WINDOW

const expectedMigrations = [
  '202609070001_initial',
  '202609070002_integrity',
  '202609090001_audit_integrity',
  '202609140001_authentication',
  '202609200001_auth_hardening',
  '202610040001_market_data',
  '202610040002_portfolio',
  '202610050001_portfolio_hold_ordering',
  '202610050002_order_engine',
  '202610050003_risk_controls',
  '202610050004_risk_policies',
  '202610060001_risk_loss_journal',
  '202610060002_market_snapshots',
  '202610070001_deferred_transport_permit',
  '202610070002_risk_portfolio_source',
  '202610070003_runtime_instrument_registry',
  '202610070004_portfolio_capture_inventory',
  '202610070005_risk_snapshot_certification',
  '202610080001_atomic_risk_admission',
  '202610080002_risk_reservation_lifecycle',
  '202610080003_risk_residual_collateral',
  '202610080004_current_risk_dispatch',
  '202610080005_issued_hold_authority',
  '202610080006_legacy_native_evidence_recovery',
  '202610080007_bounded_registry_recovery',
  '202610080008_require_certified_dispatch',
  '202610080009_immutable_amend_intent',
  '202610080010_native_identity_authority',
  '202610080011_certified_native_controls',
  '202610080012_native_amend_dispatch',
  '202610080013_native_amend_application',
  '202610080014_native_amend_identity_type',
  '202610090001_native_amend_source_clock',
  '202610090002_certified_native_cancel',
  '202610090003_paper_configuration',
  '202610090004_paper_configuration_seal',
  '202610090005_paper_initial_funding',
  '202610100001_paper_initial_portfolio',
  '202610110001_public_trade_journal',
  '202610120001_paper_order_binding',
  '202610120002_paper_portfolio_bootstrap',
  '202610130001_paper_book_source',
  '202610130002_paper_risk_portfolio',
  '202610140001_paper_risk_valuation',
  '202610140002_paper_risk_cash_loss',
  '202610140003_paper_order_risk_source',
  '202610150001_paper_risk_authority',
  '202610150002_paper_runtime_observations',
  '202610160001_paper_risk_context',
  '202610160002_paper_tenant_risk_context',
  '202610190001_paper_reservation_vectors',
  '202610190002_paper_reservation_state',
  '202610200001_paper_atomic_admission',
  '202610210001_paper_reservation_unknown',
  '202610210002_paper_withdrawal_barrier',
  // BEGIN PAPER RELEASE MIGRATION
  '202610220001_paper_withdrawal_release',
  // END PAPER RELEASE MIGRATION
  // BEGIN PAPER CANCEL MIGRATION
  '202610250001_paper_unsent_cancellation',
  // END PAPER CANCEL MIGRATION
  // BEGIN PAPER EXECUTION SOURCE MIGRATION
  '202610270001_paper_execution_source',
  // END PAPER EXECUTION SOURCE MIGRATION
  // BEGIN PAPER ATTEMPT JOURNAL MIGRATION
  '202610270002_paper_attempt_journal',
  // END PAPER ATTEMPT JOURNAL MIGRATION
  // BEGIN PAPER EXECUTION RISK MIGRATION
  '202610280001_paper_execution_risk_source',
  // END PAPER EXECUTION RISK MIGRATION
  // BEGIN PAPER PREPARATION INVENTORY MIGRATION
  '202610290001_paper_preparation_inventory',
  // END PAPER PREPARATION INVENTORY MIGRATION
  // BEGIN PAPER EXECUTION START MIGRATION
  '202611020001_paper_execution_start',
  // END PAPER EXECUTION START MIGRATION
  // BEGIN PAPER STARTED SOURCE MIGRATION
  '202611030001_paper_started_execution_source',
  // END PAPER STARTED SOURCE MIGRATION
  // BEGIN PAPER STARTED RISK MIGRATION
  '202611030002_paper_started_risk_source',
  // END PAPER STARTED RISK MIGRATION
  '202611060001_paper_execution_math',
  // BEGIN PAPER EXECUTED VALUATION MIGRATION
  '202611060002_paper_execution_commit',
  // BEGIN PAPER HISTORICAL INVENTORY MIGRATION
  '202611120001_paper_executed_valuation',
  '202611130001_paper_historical_inventory',
  // BEGIN PAPER CURRENT RISK MIGRATION
  '202611140001_paper_current_risk',
  // BEGIN PAPER CURRENT RISK MARKET MIGRATION
  '202611140002_paper_current_risk_market_coherence',
  // BEGIN PAPER CURRENT ORDER RISK MIGRATION
  '202611150001_paper_current_order_risk',
  '202611240001_paper_postexecution_reservation',
  '202611250001_paper_postexecution_preparation_basis',
  '202611290001_paper_postexecution_prepared',
  '202611290002_paper_postexecution_start',
  '202611300001_paper_postexecution_not_sent',
  '202611300002_paper_postexecution_unknown',
  '202612030001_paper_postexecution_start_ambiguity',
  '202612080001_paper_postexecution_start_origin',
  '202612080002_paper_successor_execution_source',
  '202612090001_paper_postexecution_reauthorization',
  '202612090002_paper_successor_execution_commit',
  '202612100001_paper_successor_terminal_release',
  // END PAPER CURRENT ORDER RISK MIGRATION
  // END PAPER CURRENT RISK MARKET MIGRATION
  // END PAPER CURRENT RISK MIGRATION
  // END PAPER HISTORICAL INVENTORY MIGRATION
  // END PAPER EXECUTED VALUATION MIGRATION
];

const project = process.env.CTP_TEST_PROJECT;
if (
  process.env.NODE_ENV !== 'test' ||
  !project ||
  !/^ctp-integration-\d{1,16}-[a-f0-9]{12}$/.test(project)
) {
  throw new Error('Database tests require the isolated integration runner');
}
let adminUrl;
try {
  adminUrl = new URL(process.env.DATABASE_MIGRATION_URL);
} catch {
  throw new Error('Database runner requires the owned loopback PostgreSQL service');
}
if (
  !['postgres:', 'postgresql:'].includes(adminUrl.protocol) ||
  adminUrl.hostname !== '127.0.0.1' ||
  adminUrl.pathname !== '/ctp_test' ||
  adminUrl.username !== 'ctp_test' ||
  !/^[a-f0-9]{48}$/.test(adminUrl.password) ||
  !/^\d{1,5}$/.test(adminUrl.port) ||
  Number(adminUrl.port) < 1 ||
  Number(adminUrl.port) > 65535 ||
  adminUrl.search !== '' ||
  adminUrl.hash !== ''
) {
  throw new Error('Database runner requires the owned loopback PostgreSQL service');
}
const databaseRequire = createRequire(
  new URL('../packages/database/package.json', import.meta.url),
);
const { Pool } = databaseRequire('pg');
const password = randomBytes(24).toString('hex');
const ownerPassword = randomBytes(24).toString('hex');
const authPassword = randomBytes(24).toString('hex');
const ingestPassword = randomBytes(24).toString('hex');
const portfolioPassword = randomBytes(24).toString('hex');
const executionPassword = randomBytes(24).toString('hex');
const riskControlPassword = randomBytes(24).toString('hex');
const riskOperatorPassword = randomBytes(24).toString('hex');
const policyOperatorPassword = randomBytes(24).toString('hex');
const policyControllerPassword = randomBytes(24).toString('hex');
const evidencePassword = randomBytes(24).toString('hex');
const snapshotPassword = randomBytes(24).toString('hex');
const riskSnapshotPassword = randomBytes(24).toString('hex');
const registryPassword = randomBytes(24).toString('hex');
const registryCohortPassword = randomBytes(24).toString('hex');
const certificationPassword = randomBytes(24).toString('hex');
const observationPassword = randomBytes(24).toString('hex');
const admissionPassword = randomBytes(24).toString('hex');
const paperAdmissionPassword = randomBytes(24).toString('hex');
const paperConfigurationPassword = randomBytes(24).toString('hex');
const paperFundingPassword = randomBytes(24).toString('hex');
const paperPortfolioPassword = randomBytes(24).toString('hex');
const paperBookPassword = randomBytes(24).toString('hex');
const paperBookSourcePassword = randomBytes(24).toString('hex');
const paperRiskPortfolioPassword = randomBytes(24).toString('hex');
const paperRiskValuationPassword = randomBytes(24).toString('hex');
const paperRiskLossPassword = randomBytes(24).toString('hex');
const paperOrderRiskPassword = randomBytes(24).toString('hex');
const paperTenantRiskContextPassword = randomBytes(24).toString('hex');
const paperRiskContextPassword = randomBytes(24).toString('hex');
const paperRiskAuthorityPassword = randomBytes(24).toString('hex');
const paperRuntimeObserverPassword = randomBytes(24).toString('hex');
const paperRuntimeReaderPassword = randomBytes(24).toString('hex');
const marketTradePassword = randomBytes(24).toString('hex');
const secrets = [
  decodeURIComponent(adminUrl.password),
  password,
  ownerPassword,
  authPassword,
  ingestPassword,
  portfolioPassword,
  executionPassword,
  riskControlPassword,
  riskOperatorPassword,
  policyOperatorPassword,
  policyControllerPassword,
  evidencePassword,
  snapshotPassword,
  riskSnapshotPassword,
  registryPassword,
  registryCohortPassword,
  certificationPassword,
  observationPassword,
  admissionPassword,
  paperAdmissionPassword,
  paperConfigurationPassword,
  paperFundingPassword,
  paperPortfolioPassword,
  paperBookPassword,
  paperBookSourcePassword,
  paperRiskPortfolioPassword,
  paperRiskValuationPassword,
  paperRiskLossPassword,
  paperOrderRiskPassword,
  paperRiskContextPassword,
  paperTenantRiskContextPassword,
  paperRiskAuthorityPassword,
  paperRuntimeObserverPassword,
  paperRuntimeReaderPassword,
  marketTradePassword,
];
const suffix = randomBytes(6).toString('hex');
const databases = [
  `ctp_p2_fresh_${suffix}`,
  `ctp_p2_upgrade_${suffix}`,
  `ctp_p2_owner_${suffix}`,
  `ctp_p2_lifecycle_${suffix}`,
  `ctp_p2_paper_upgrade_${suffix}`,
  `ctp_p2_registry_cohort_${suffix}`,
  `ctp_p2_admission_cohort_${suffix}`,
  // BEGIN PAPER EXECUTION START DB_NAME
  `ctp_p2_execution_start_cohort_${suffix}`,
  // END PAPER EXECUTION START DB_NAME
  // BEGIN ROLE SCOPED NATIVE DB_NAME
  scopedMainDatabaseName(`ctp_p2_fresh_${suffix}`),
  // END ROLE SCOPED NATIVE DB_NAME
];
const runtimeRole = `ctp_p2_runtime_${suffix}`;
const ownerRole = `ctp_p2_owner_${suffix}`;
const authRole = `ctp_p2_auth_${suffix}`;
const ingestRole = `ctp_p2_ingest_${suffix}`;
const portfolioRole = `ctp_p2_portfolio_${suffix}`;
const executionRole = `ctp_p2_execution_${suffix}`;
const riskControlRole = `ctp_p2_risk_control_${suffix}`;
const riskOperatorRole = `ctp_p2_risk_operator_${suffix}`;
const policyOperatorRole = `ctp_p2_policy_operator_${suffix}`;
const policyControllerRole = `ctp_p2_policy_controller_${suffix}`;
const evidenceRole = `ctp_p2_evidence_${suffix}`;
const snapshotRole = `ctp_p2_snapshot_${suffix}`;
const riskSnapshotRole = `ctp_p2_risk_snapshot_${suffix}`;
const registryRole = `ctp_p2_registry_${suffix}`;
const registryCohortRole = `ctp_p2_registry_cohort_${suffix}`;
const certificationRole = `ctp_p2_certification_${suffix}`;
const observationRole = `ctp_p2_observation_${suffix}`;
const admissionRole = `ctp_p2_admission_${suffix}`;
const paperAdmissionRole = `ctp_p2_paper_admission_${suffix}`;
const paperFundingRole = `ctp_p2_paper_funding_${suffix}`;
const paperPortfolioRole = `ctp_p2_paper_portfolio_${suffix}`;
const paperBookRole = `ctp_p2_paper_book_${suffix}`;
const paperBookSourceRole = `ctp_p2_paper_book_source_${suffix}`;
const paperRiskPortfolioRole = `ctp_p2_paper_risk_portfolio_${suffix}`;
const paperRiskValuationRole = `ctp_p2_paper_risk_valuation_${suffix}`;
const paperRiskLossRole = `ctp_p2_paper_risk_loss_${suffix}`;
const paperOrderRiskRole = `ctp_p2_paper_order_risk_${suffix}`;
const paperTenantRiskContextRole = `ctp_p2_paper_tenant_risk_context_${suffix}`;
const paperRiskContextRole = `ctp_p2_paper_risk_context_${suffix}`;
const paperRiskAuthorityRole = `ctp_p2_paper_risk_authority_${suffix}`;
const paperRuntimeObserverRole = `ctp_p2_paper_runtime_observer_${suffix}`;
const paperRuntimeReaderRole = `ctp_p2_paper_runtime_reader_${suffix}`;
const marketTradeRole = `ctp_p2_market_trade_${suffix}`;
const paperConfigurationRole = `ctp_p2_paper_config_${suffix}`;
const identifier = (name) => {
  if (!/^ctp_p2_[a-z0-9_]+$/.test(name)) throw new Error('Refusing unrelated database object');
  return `"${name}"`;
};
const prisma = databaseRequire.resolve('prisma/build/index.js');
const config = 'packages/database/prisma.config.ts';
const startedAt = new Date().toISOString();
let outcome = { status: 'FAIL', startedAt, project, proofScope: proof.mode };
const pools = new Set();
const connect = (url, maintenance = false) => {
  const pool = new Pool({
    connectionString: url,
    max: 1,
    connectionTimeoutMillis: 1000,
    // CREATE/DROP DATABASE can wait for a physical checkpoint on persistent storage.
    // Bound maintenance on the server as well; runtime/query acceptance budgets stay separate.
    query_timeout: maintenance ? 31_000 : 5000,
    ...(maintenance ? { statement_timeout: 30_000 } : {}),
  });
  pool.on('error', () => {});
  pools.add(pool);
  return pool;
};
const admin = connect(adminUrl.href, true);
// BEGIN CERTIFIED CLUSTER DATABASE_STATE
let nativeSecondary;
// END CERTIFIED CLUSTER DATABASE_STATE
const dbUrl = (
  name,
  runtime = false,
  owner = false,
  auth = false,
  ingest = false,
  portfolio = false,
  execution = false,
) => {
  const url = new URL(adminUrl);
  // BEGIN CERTIFIED CLUSTER DATABASE_URL
  if (nativeSecondary && [databases[6], databases[7], databases[8]].includes(name))
    url.port = String(nativeSecondary.port);
  // END CERTIFIED CLUSTER DATABASE_URL
  url.pathname = '/' + name;
  if (runtime) {
    url.username = runtimeRole;
    url.password = password;
  }
  if (owner) {
    url.username = ownerRole;
    url.password = ownerPassword;
  }
  if (auth) {
    url.username = authRole;
    url.password = authPassword;
  }
  if (ingest) {
    url.username = ingestRole;
    url.password = ingestPassword;
  }
  if (portfolio) {
    url.username = portfolioRole;
    url.password = portfolioPassword;
  }
  if (execution) {
    url.username = executionRole;
    url.password = executionPassword;
  }
  return url.href;
};
const controlUrl = (name, global = false) => {
  const url = new URL(dbUrl(name));
  url.username = global ? riskOperatorRole : riskControlRole;
  url.password = global ? riskOperatorPassword : riskControlPassword;
  return url.href;
};
const policyUrl = (name, platform = false) => {
  const url = new URL(dbUrl(name));
  url.username = platform ? policyOperatorRole : policyControllerRole;
  url.password = platform ? policyOperatorPassword : policyControllerPassword;
  return url.href;
};
const evidenceUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = evidenceRole;
  url.password = evidencePassword;
  return url.href;
};
const snapshotUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = snapshotRole;
  url.password = snapshotPassword;
  return url.href;
};
const marketTradeUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = marketTradeRole;
  url.password = marketTradePassword;
  return url.href;
};
const riskSnapshotUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = riskSnapshotRole;
  url.password = riskSnapshotPassword;
  return url.href;
};
const registryUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = registryRole;
  url.password = registryPassword;
  return url.href;
};
const registryCohortUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = registryCohortRole;
  url.password = registryCohortPassword;
  return url.href;
};
const certificationUrl = (name, observer = false) => {
  const url = new URL(dbUrl(name));
  url.username = observer ? observationRole : certificationRole;
  url.password = observer ? observationPassword : certificationPassword;
  return url.href;
};
const admissionUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = admissionRole;
  url.password = admissionPassword;
  return url.href;
};
const paperAdmissionUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = paperAdmissionRole;
  url.password = paperAdmissionPassword;
  return url.href;
};
const paperAdmissionEnvironment = (name) => ({
  ...Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('DATABASE_')),
  ),
  NODE_ENV: 'test',
  DATABASE_MIGRATION_URL: dbUrl(name),
  DATABASE_EXECUTION_URL: dbUrl(name, false, false, false, false, false, true),
  DATABASE_PAPER_ADMISSION_URL: paperAdmissionUrl(name),
  DATABASE_PAPER_CONFIGURATION_URL: paperConfigurationUrl(name),
  DATABASE_PAPER_FUNDING_URL: paperFundingUrl(name),
  DATABASE_PAPER_BOOK_URL: paperBookUrl(name),
  DATABASE_PAPER_RUNTIME_OBSERVER_URL: paperRuntimeObserverUrl(name),
  DATABASE_PAPER_TENANT_RISK_CONTEXT_URL: paperTenantRiskContextUrl(name),
  DATABASE_MARKET_SNAPSHOT_URL: snapshotUrl(name),
  DATABASE_MARKET_TRADE_URL: marketTradeUrl(name),
  DATABASE_RISK_CONTROL_URL: controlUrl(name),
  DATABASE_RISK_OPERATOR_URL: controlUrl(name, true),
  DATABASE_RISK_POLICY_OPERATOR_URL: policyUrl(name, true),
  DATABASE_RISK_POLICY_CONTROLLER_URL: policyUrl(name),
});
const paperFundingUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = paperFundingRole;
  url.password = paperFundingPassword;
  return url.href;
};
const paperRiskPortfolioUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = paperRiskPortfolioRole;
  url.password = paperRiskPortfolioPassword;
  return url.href;
};
const paperRiskValuationUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = paperRiskValuationRole;
  url.password = paperRiskValuationPassword;
  return url.href;
};
const paperRiskLossUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = paperRiskLossRole;
  url.password = paperRiskLossPassword;
  return url.href;
};
const paperOrderRiskUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = paperOrderRiskRole;
  url.password = paperOrderRiskPassword;
  return url.href;
};
const paperRiskContextUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = paperRiskContextRole;
  url.password = paperRiskContextPassword;
  return url.href;
};
const paperTenantRiskContextUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = paperTenantRiskContextRole;
  url.password = paperTenantRiskContextPassword;
  return url.href;
};
const paperRiskAuthorityUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = paperRiskAuthorityRole;
  url.password = paperRiskAuthorityPassword;
  return url.href;
};
const paperRuntimeObserverUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = paperRuntimeObserverRole;
  url.password = paperRuntimeObserverPassword;
  return url.href;
};
const paperRuntimeReaderUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = paperRuntimeReaderRole;
  url.password = paperRuntimeReaderPassword;
  return url.href;
};
const paperBookSourceUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = paperBookSourceRole;
  url.password = paperBookSourcePassword;
  return url.href;
};
const paperBookUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = paperBookRole;
  url.password = paperBookPassword;
  return url.href;
};
const paperPortfolioUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = paperPortfolioRole;
  url.password = paperPortfolioPassword;
  return url.href;
};
const paperConfigurationUrl = (name) => {
  const url = new URL(dbUrl(name));
  url.username = paperConfigurationRole;
  url.password = paperConfigurationPassword;
  return url.href;
};
const migrate = async (name, selectedConfig = config, owner = false) => {
  try {
    return await run(process.execPath, [prisma, 'migrate', 'deploy', '--config', selectedConfig], {
      env: { ...process.env, DATABASE_MIGRATION_URL: dbUrl(name, false, owner) },
      secrets,
      echo: true,
    });
  } catch (error) {
    // Prisma can mask a script error after BEGIN with "transaction is aborted".
    // Diagnose the failed SQL only on this disposable DB, then ALWAYS roll it back.
    const diagnostic = connect(dbUrl(name));
    try {
      const failed = await diagnostic.query(
        'SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL ORDER BY started_at DESC LIMIT 1',
      );
      const migration = failed.rows[0]?.migration_name;
      if (!expectedMigrations.includes(migration)) throw error;
      const script = (
        await readFile(
          path.join(workspace, 'packages/database/prisma/migrations', migration, 'migration.sql'),
          'utf8',
        )
      )
        .replace(/^BEGIN;$/m, '')
        .replace(/COMMIT;\s*$/, '');
      await diagnostic.query('BEGIN');
      try {
        await diagnostic.query(script);
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : 'SQL migration error';
        console.error(
          secrets.reduce(
            (s, secret) => s.replaceAll(secret, '[REDACTED]'),
            `Migration diagnostic: ${message}`,
          ),
        );
      } finally {
        await diagnostic.query('ROLLBACK');
      }
    } catch {
      /* Preserve the original migration failure when diagnostics are unavailable. */
    }
    throw error;
  }
};

async function prepareDatabaseProof() {
  if (proof.mode !== 'auth')
    await report('auth-database-hardening', { status: 'RUNNING', startedAt, project });
  // Verify the destination port against the exact owned Compose project before creating any DB.
  const port = await run(
    'docker',
    [
      'compose',
      '--env-file',
      '.env.example',
      '-f',
      'infra/compose.test.yml',
      '--project-name',
      project,
      'port',
      'postgres',
      '5432',
    ],
    { secrets },
  );
  assert.equal(port.trim(), `127.0.0.1:${adminUrl.port}`);
  await admin.query(
    `CREATE ROLE ${identifier(ownerRole)} LOGIN NOSUPERUSER NOCREATEDB CREATEROLE NOBYPASSRLS PASSWORD '${ownerPassword}'`,
  );
  for (const name of databases) {
    await admin.query(
      `CREATE DATABASE ${identifier(name)}${name === databases[2] || name === databases[4] ? ` OWNER ${identifier(ownerRole)}` : ''}`,
    );
  }
  await migrate(databases[0]);
  await migrate(databases[0]);
  await admin.query(
    `CREATE ROLE ${identifier(runtimeRole)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${password}'`,
  );
  await admin.query(`GRANT ctp_api TO ${identifier(runtimeRole)}`);
  await admin.query(
    `CREATE ROLE ${identifier(authRole)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${authPassword}'`,
  );
  await admin.query(`GRANT ctp_auth TO ${identifier(authRole)}`);
  await admin.query(
    `CREATE ROLE ${identifier(ingestRole)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${ingestPassword}'`,
  );
  await admin.query(`GRANT ctp_ingest TO ${identifier(ingestRole)}`);
  await admin.query(
    `CREATE ROLE ${identifier(portfolioRole)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${portfolioPassword}'`,
  );
  await admin.query(`GRANT ctp_portfolio TO ${identifier(portfolioRole)}`);
  await admin.query(
    `CREATE ROLE ${identifier(executionRole)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${executionPassword}'`,
  );
  await admin.query(`GRANT ctp_execution TO ${identifier(executionRole)}`);
  for (const [role, secret, group] of [
    [riskControlRole, riskControlPassword, 'ctp_risk_control'],
    [riskOperatorRole, riskOperatorPassword, 'ctp_risk_operator'],
    [policyOperatorRole, policyOperatorPassword, 'ctp_risk_policy_operator'],
    [policyControllerRole, policyControllerPassword, 'ctp_risk_policy_controller'],
    [evidenceRole, evidencePassword, 'ctp_risk_evidence_collector'],
    [snapshotRole, snapshotPassword, 'ctp_market_snapshot'],
    [riskSnapshotRole, riskSnapshotPassword, 'ctp_risk_snapshot_reader'],
    [registryRole, registryPassword, 'ctp_instrument_registry'],
    [registryCohortRole, registryCohortPassword, 'ctp_instrument_registry'],
    [certificationRole, certificationPassword, 'ctp_risk_certifier'],
    [observationRole, observationPassword, 'ctp_risk_observer'],
    [admissionRole, admissionPassword, 'ctp_risk_admission'],
    [paperAdmissionRole, paperAdmissionPassword, 'ctp_paper_risk_admission'],
    [paperConfigurationRole, paperConfigurationPassword, 'ctp_paper_configuration'],
    [paperFundingRole, paperFundingPassword, 'ctp_paper_funding'],
    [paperPortfolioRole, paperPortfolioPassword, 'ctp_paper_portfolio_reader'],
    [paperBookRole, paperBookPassword, 'ctp_paper_book_initializer'],
    [paperBookSourceRole, paperBookSourcePassword, 'ctp_paper_book_source'],
    [paperRiskPortfolioRole, paperRiskPortfolioPassword, 'ctp_paper_risk_portfolio'],
    [paperRiskValuationRole, paperRiskValuationPassword, 'ctp_paper_risk_valuation'],
    [paperRiskLossRole, paperRiskLossPassword, 'ctp_paper_risk_loss'],
    [paperOrderRiskRole, paperOrderRiskPassword, 'ctp_paper_order_risk'],
    [paperRuntimeObserverRole, paperRuntimeObserverPassword, 'ctp_paper_runtime_observer'],
    [paperRuntimeReaderRole, paperRuntimeReaderPassword, 'ctp_paper_runtime_reader'],
    [paperRiskAuthorityRole, paperRiskAuthorityPassword, 'ctp_paper_risk_authority'],
    [paperRiskContextRole, paperRiskContextPassword, 'ctp_paper_risk_context'],
    [paperTenantRiskContextRole, paperTenantRiskContextPassword, 'ctp_paper_tenant_risk_context'],
    [marketTradeRole, marketTradePassword, 'ctp_market_trade'],
  ]) {
    await admin.query(
      `CREATE ROLE ${identifier(role)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '${secret}'`,
    );
    await admin.query(`GRANT ${group} TO ${identifier(role)}`);
  }
  // Cluster roles outlive databases. PostgreSQL 17 requires existing role SET
  // membership before a different non-super DDL owner can transfer functions.
  await admin.query(`GRANT ctp_auth_owner TO ${identifier(ownerRole)}`);
}

async function runDatabaseProof() {
  const fresh = connect(dbUrl(databases[0]));
  assert.deepEqual((await fresh.query('SELECT state,epoch::text FROM ctp_risk.global_head')).rows, [
    { state: 'PAUSED', epoch: '1' },
  ]);
  assert.equal(
    (await fresh.query('SELECT count(*)::int n FROM ctp_risk.policy_head')).rows[0].n,
    0,
  );
  assert.equal((await fresh.query('SELECT count(*)::int n FROM ctp_risk.loss_head')).rows[0].n, 0);
  assert.equal(
    (await fresh.query('SELECT count(*)::int n FROM ctp_market.snapshot_head')).rows[0].n,
    0,
  );
  assert.equal(
    (
      await fresh.query(
        'SELECT count(*)::int n FROM _prisma_migrations WHERE finished_at IS NOT NULL',
      )
    ).rows[0].n,
    expectedMigrations.length,
  );

  await mkdir(path.join(workspace, '.cache'), { recursive: true });
  const prior = await mkdtemp(path.join(workspace, '.cache', 'db-upgrade-'));
  const previousMigrations = path.join(prior, 'migrations');
  await mkdir(previousMigrations);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations/202609070001_initial'),
    path.join(previousMigrations, '202609070001_initial'),
    { recursive: true },
  );
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations/migration_lock.toml'),
    path.join(previousMigrations, 'migration_lock.toml'),
  );
  const previousConfig = path.join(prior, 'prisma.config.mjs');
  await writeFile(
    previousConfig,
    `import {defineConfig} from ${JSON.stringify(pathToFileURL(databaseRequire.resolve('prisma/config')).href)};\nexport default defineConfig({schema:${JSON.stringify(path.join(workspace, 'packages/database/prisma/schema.prisma'))},migrations:{path:${JSON.stringify(previousMigrations)}},datasource:{url:process.env.DATABASE_MIGRATION_URL}});\n`,
  );
  await migrate(databases[1], previousConfig);
  const upgrade = connect(dbUrl(databases[1]));
  const marker = randomUUID();
  const upgradeAccount = randomUUID();
  const upgradePosting = randomUUID();
  await upgrade.query(
    'INSERT INTO "user" (id,"emailNormalized",status,"updatedAt") VALUES ($1,$2,\'SUSPENDED\',now())',
    [marker, 'upgrade@example.invalid'],
  );
  // These records were committed using migration 001, before deferred ledger
  // validation existed. Migration 002 must preserve and seal the old posting.
  await upgrade.query(
    `INSERT INTO exchange_account
      (id,"tenantId",exchange,mode,"externalAccountId",region,"accountMode",status,
       "clientIdEpoch","updatedAt")
     VALUES ($1::uuid,$2,'BINANCE','PAPER',$1::text,'development','SIMULATED','DISABLED',
       'upgrade-fixture',now())`,
    [upgradeAccount, marker],
  );
  await upgrade.query('BEGIN');
  try {
    await upgrade.query(
      `INSERT INTO ledger_transaction
        (id,"tenantId","accountId",mode,cause,"causeIdentity","effectiveAt","descriptionCode")
       VALUES ($1::uuid,$2,$3,'PAPER','ADJUSTMENT',$1::text,now(),'upgrade-fixture')`,
      [upgradePosting, marker, upgradeAccount],
    );
    await upgrade.query(
      `INSERT INTO ledger_entry
        ("tenantId","transactionId","accountId",mode,"entryIndex",asset,bucket,amount)
       VALUES ($1,$2,$3,'PAPER',0,'USDT','AVAILABLE',1.000000000000000001),
         ($1,$2,$3,'PAPER',1,'USDT','EQUITY',-1.000000000000000001)`,
      [marker, upgradePosting, upgradeAccount],
    );
    await upgrade.query('COMMIT');
  } catch (error) {
    await upgrade.query('ROLLBACK');
    throw error;
  }
  // First upgrade the original data with the exact published migration 002.
  // Then exercise 002 -> 003 using both valid and deliberately invalid old links.
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations/202609070002_integrity'),
    path.join(previousMigrations, '202609070002_integrity'),
    { recursive: true },
  );
  await migrate(databases[1], previousConfig);
  const auditUpgradeIds = await prepareAuditUpgrade(
    upgrade,
    path.join(
      workspace,
      'packages/database/prisma/migrations/202609090001_audit_integrity/migration.sql',
    ),
  );
  // Reproduce the original auth behavior using the exact published 003/004 SQL,
  // before deploying 005 to this independent owned upgrade database.
  const authPrior = await mkdtemp(path.join(workspace, '.cache', 'db-auth-upgrade-'));
  const authPreviousMigrations = path.join(authPrior, 'migrations');
  await cp(previousMigrations, authPreviousMigrations, { recursive: true });
  const authPreviousConfig = path.join(authPrior, 'prisma.config.mjs');
  await writeFile(
    authPreviousConfig,
    `import {defineConfig} from ${JSON.stringify(pathToFileURL(databaseRequire.resolve('prisma/config')).href)};\nexport default defineConfig({schema:${JSON.stringify(path.join(workspace, 'packages/database/prisma/schema.prisma'))},migrations:{path:${JSON.stringify(authPreviousMigrations)}},datasource:{url:process.env.DATABASE_MIGRATION_URL}});\n`,
  );
  for (const migration of ['202609090001_audit_integrity', '202609140001_authentication']) {
    await cp(
      path.join(workspace, 'packages/database/prisma/migrations', migration),
      path.join(authPreviousMigrations, migration),
      { recursive: true },
    );
  }
  await migrate(databases[1], authPreviousConfig);
  const authHardeningBefore = await exerciseAuthDatabaseHardening({
    admin: upgrade,
    adminUrl: dbUrl(databases[1]),
    authUrl: dbUrl(databases[1], false, false, true),
    stage: 'published004',
  });
  for (const migration of [
    '202609200001_auth_hardening',
    '202610040001_market_data',
    '202610040002_portfolio',
  ]) {
    await cp(
      path.join(workspace, 'packages/database/prisma/migrations', migration),
      path.join(authPreviousMigrations, migration),
      { recursive: true },
    );
  }
  await migrate(databases[1], authPreviousConfig);
  const portfolioUpgrade = await preparePortfolioUpgrade(upgrade, marker, upgradeAccount);
  await cp(
    path.join(
      workspace,
      'packages/database/prisma/migrations/202610050001_portfolio_hold_ordering',
    ),
    path.join(authPreviousMigrations, '202610050001_portfolio_hold_ordering'),
    { recursive: true },
  );
  await migrate(databases[1], authPreviousConfig);
  await verifyPortfolioUpgrade(upgrade, portfolioUpgrade);
  const priorCounter = (
    await upgrade.query(
      'SELECT "clientIdHighWatermark"::text AS counter FROM exchange_account WHERE id=$1',
      [upgradeAccount],
    )
  ).rows[0].counter;
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations/202610050002_order_engine'),
    path.join(authPreviousMigrations, '202610050002_order_engine'),
    { recursive: true },
  );
  await migrate(databases[1], authPreviousConfig);
  assert.equal(
    (await upgrade.query("SELECT to_regnamespace('ctp_risk') IS NULL AS missing")).rows[0].missing,
    true,
  );
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations/202610050003_risk_controls'),
    path.join(authPreviousMigrations, '202610050003_risk_controls'),
    { recursive: true },
  );
  await migrate(databases[1], authPreviousConfig);
  await upgrade.query('BEGIN');
  try {
    await upgrade.query("SELECT set_config('app.tenant_id',$1,true)", [marker]);
    await upgrade.query('SELECT ctp_risk.update_tenant($1::jsonb)', [
      JSON.stringify({
        scope: { kind: 'USER', tenantId: marker, targetId: marker },
        kind: 'KILL_SWITCH',
        key: 'kill',
        state: 'PAUSED',
        eventId: randomUUID(),
        expectedEpoch: '0',
        reason: 'POLICY_UPGRADE_PROOF',
        evidenceHash: 'a'.repeat(64),
      }),
    ]);
    await upgrade.query('COMMIT');
  } finally {
    await upgrade.query('ROLLBACK').catch(() => {});
  }
  const priorControlHeads = (
    await upgrade.query(
      'SELECT * FROM ctp_risk.tenant_head ORDER BY "tenantId",scope,target,kind,key',
    )
  ).rows;
  const priorControlEvents = (
    await upgrade.query('SELECT * FROM ctp_risk.tenant_event ORDER BY "tenantId",id')
  ).rows;
  // Exercise exactly the previously published PHASE 12 boundary before quote evidence.
  for (const migration of ['202610050004_risk_policies', '202610060001_risk_loss_journal']) {
    await cp(
      path.join(workspace, 'packages/database/prisma/migrations', migration),
      path.join(authPreviousMigrations, migration),
      { recursive: true },
    );
  }
  await migrate(databases[1], authPreviousConfig);
  assert.equal(
    (
      await upgrade.query(
        "SELECT to_regprocedure('ctp_market.publish_snapshot(text,text)') IS NULL AS missing",
      )
    ).rows[0].missing,
    true,
  );
  const upgradeLossAt = Date.now(),
    upgradeLossDay = Math.floor(upgradeLossAt / 86400000) * 86400000;
  await upgrade.query('BEGIN');
  try {
    await upgrade.query("SELECT set_config('app.tenant_id',$1,true)", [marker]);
    await upgrade.query('SELECT ctp_risk.append_loss_batch($1::jsonb)', [
      JSON.stringify({
        scope: { tenantId: marker, mode: 'TESTNET', valuationAsset: 'USDT' },
        dayStart: upgradeLossDay,
        id: randomUUID(),
        expectedSequence: '0',
        opening: {
          at: upgradeLossDay,
          equity: '1000',
          sourceId: randomUUID(),
          sourceHash: 'a'.repeat(64),
        },
        coveredThrough: upgradeLossAt,
        events: [{ id: randomUUID(), at: upgradeLossAt, kind: 'EQUITY', amount: '990' }],
        coverage: {
          from: upgradeLossDay,
          through: upgradeLossAt,
          sourceId: randomUUID(),
          sourceHash: 'b'.repeat(64),
        },
      }),
    ]);
    await upgrade.query('COMMIT');
  } finally {
    await upgrade.query('ROLLBACK').catch(() => {});
  }
  const priorLossBatches = (
    await upgrade.query('SELECT * FROM ctp_risk.loss_batch ORDER BY "tenantId",id')
  ).rows;
  const priorLossEvents = (
    await upgrade.query('SELECT * FROM ctp_risk.loss_event_identity ORDER BY "tenantId",id')
  ).rows;
  const priorLossHeads = (
    await upgrade.query('SELECT * FROM ctp_risk.loss_head ORDER BY "tenantId",mode,asset,day')
  ).rows;
  // The new permit protocol must preserve every historical timestamp and command at
  // the exact published thirteen-migration boundary, including unresolved attempts.
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations/202610060002_market_snapshots'),
    path.join(authPreviousMigrations, '202610060002_market_snapshots'),
    { recursive: true },
  );
  await migrate(databases[1], authPreviousConfig);
  const priorAttempts = (
    await upgrade.query(
      'SELECT to_jsonb(t) AS evidence FROM public.submission_attempt t ORDER BY id',
    )
  ).rows;
  assert.ok(priorAttempts.length > 0, 'Upgrade requires actual historical attempt evidence');
  await cp(
    path.join(
      workspace,
      'packages/database/prisma/migrations/202610070001_deferred_transport_permit',
    ),
    path.join(authPreviousMigrations, '202610070001_deferred_transport_permit'),
    { recursive: true },
  );
  await migrate(databases[1], authPreviousConfig);
  assert.equal(
    (
      await upgrade.query(
        'SELECT count(*)::int n FROM _prisma_migrations WHERE finished_at IS NOT NULL',
      )
    ).rows[0].n,
    14,
  );
  const portfolioAuthorityTables = [
    'ctp_portfolio.book',
    'ctp_portfolio.evidence',
    'ctp_portfolio.hold_watermark',
    'public.ledger_transaction',
    'public.ledger_entry',
    'public.risk_reservation',
    'public.submission_attempt',
  ];
  const previousPortfolioAuthority = [];
  for (const table of portfolioAuthorityTables)
    previousPortfolioAuthority.push(
      (
        await upgrade.query(
          `SELECT to_jsonb(t) AS evidence FROM ${table} t ORDER BY to_jsonb(t)::text`,
        )
      ).rows,
    );
  // Exercise the immediate predecessor (15 migrations) before the additive
  // registry upgrade, preserving all existing Portfolio/Order monetary evidence.
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations/202610070002_risk_portfolio_source'),
    path.join(authPreviousMigrations, '202610070002_risk_portfolio_source'),
    { recursive: true },
  );
  await migrate(databases[1], authPreviousConfig);
  assert.equal(
    (
      await upgrade.query(
        'SELECT count(*)::int n FROM _prisma_migrations WHERE finished_at IS NOT NULL',
      )
    ).rows[0].n,
    15,
  );
  await cp(
    path.join(
      workspace,
      'packages/database/prisma/migrations/202610070003_runtime_instrument_registry',
    ),
    path.join(authPreviousMigrations, '202610070003_runtime_instrument_registry'),
    { recursive: true },
  );
  await migrate(databases[1], authPreviousConfig);
  assert.equal(
    (
      await upgrade.query(
        'SELECT count(*)::int n FROM _prisma_migrations WHERE finished_at IS NOT NULL',
      )
    ).rows[0].n,
    16,
  );
  const beforeCaptureDefinition = (
    await upgrade.query(
      "SELECT pg_get_functiondef('ctp_risk.capture_portfolio(jsonb)'::regprocedure) AS definition",
    )
  ).rows[0].definition;
  assert.ok(!beforeCaptureDefinition.includes('inventory_ids'));
  await cp(
    path.join(
      workspace,
      'packages/database/prisma/migrations/202610070004_portfolio_capture_inventory',
    ),
    path.join(authPreviousMigrations, '202610070004_portfolio_capture_inventory'),
    { recursive: true },
  );
  await migrate(databases[1], authPreviousConfig);
  assert.equal(
    (
      await upgrade.query(
        'SELECT count(*)::int n FROM _prisma_migrations WHERE finished_at IS NOT NULL',
      )
    ).rows[0].n,
    17,
  );
  const published17Capture = (
    await upgrade.query(
      "SELECT pg_get_functiondef('ctp_risk.capture_portfolio(jsonb)'::regprocedure) AS definition",
    )
  ).rows[0].definition;
  assert.ok(published17Capture.includes('inventory_ids'));
  await cp(
    path.join(
      workspace,
      'packages/database/prisma/migrations/202610070005_risk_snapshot_certification',
    ),
    path.join(authPreviousMigrations, '202610070005_risk_snapshot_certification'),
    { recursive: true },
  );
  await migrate(databases[1], authPreviousConfig);
  assert.equal(
    (
      await upgrade.query(
        'SELECT count(*)::int n FROM _prisma_migrations WHERE finished_at IS NOT NULL',
      )
    ).rows[0].n,
    18,
  );
  const beforeAdmissionUpgrade = [];
  for (const table of [
    ...portfolioAuthorityTables,
    'ctp_certification.identity',
    'ctp_certification.certificate',
    'ctp_certification.observation',
  ])
    beforeAdmissionUpgrade.push(
      (
        await upgrade.query(
          `SELECT to_jsonb(t) AS evidence FROM ${table} t ORDER BY to_jsonb(t)::text`,
        )
      ).rows,
    );
  await migrate(databases[1]);
  // The historical full-row assertions below still compare every original
  // value. Add only the exact new migration-51 metadata to their expectations;
  // do not omit columns or normalize actual rows after the upgrade.
  for (const snapshots of [previousPortfolioAuthority, beforeAdmissionUpgrade]) {
    const reservations = snapshots[portfolioAuthorityTables.indexOf('public.risk_reservation')];
    assert.ok(reservations.length > 0, 'Upgrade requires retained reservation evidence');
    for (const { evidence } of reservations) {
      assert.equal(Object.hasOwn(evidence, 'paperLegacy'), false);
      assert.equal(Object.hasOwn(evidence, 'vectorSize'), false);
      Object.assign(evidence, { paperLegacy: evidence.mode === 'PAPER', vectorSize: null });
    }
  }
  for (const [index, table] of [
    ...portfolioAuthorityTables,
    'ctp_certification.identity',
    'ctp_certification.certificate',
    'ctp_certification.observation',
  ].entries())
    assert.deepEqual(
      (
        await upgrade.query(
          `SELECT to_jsonb(t) AS evidence FROM ${table} t ORDER BY to_jsonb(t)::text`,
        )
      ).rows,
      beforeAdmissionUpgrade[index],
    );
  assert.equal(
    (await upgrade.query('SELECT count(*)::int n FROM ctp_admission.issuance')).rows[0].n,
    0,
  );
  const afterCaptureDefinition = (
    await upgrade.query(
      "SELECT pg_get_functiondef('ctp_risk.capture_portfolio(jsonb)'::regprocedure) AS definition",
    )
  ).rows[0].definition;
  assert.ok(afterCaptureDefinition.includes('inventory_ids'));
  // Migration 29 adds exact durable hold-resolution proof. All prior inventory
  // and locking guards must remain byte-identical in the deployed body.
  const oldWatermark = "'released',w.released,'unknown',w.unknown)";
  assert.equal(published17Capture.split(oldWatermark).length, 2);
  assert.equal(
    afterCaptureDefinition,
    published17Capture.replace(
      oldWatermark,
      "'released',w.released,'unknown',w.unknown,'resolution',ctp_admission.hold_resolution_event(t,b.id,w.\"holdId\"))",
    ),
  );
  assert.equal(
    (await upgrade.query('SELECT count(*)::int n FROM ctp_certification.certificate_head')).rows[0]
      .n,
    0,
  );
  assert.equal(
    (await upgrade.query('SELECT count(*)::int n FROM ctp_certification.observation_head')).rows[0]
      .n,
    0,
  );
  assert.equal(
    (await upgrade.query('SELECT count(*)::int n FROM ctp_registry.current_record')).rows[0].n,
    0,
  );
  for (const [index, table] of portfolioAuthorityTables.entries())
    assert.deepEqual(
      (
        await upgrade.query(
          `SELECT to_jsonb(t) AS evidence FROM ${table} t ORDER BY to_jsonb(t)::text`,
        )
      ).rows,
      previousPortfolioAuthority[index],
    );
  assert.deepEqual(
    (
      await upgrade.query(
        `SELECT to_jsonb(t)-'permitProtocolVersion' AS evidence FROM public.submission_attempt t ORDER BY id`,
      )
    ).rows,
    priorAttempts,
  );
  assert.equal(
    (
      await upgrade.query(
        'SELECT count(*)::int n FROM public.submission_attempt WHERE "permitProtocolVersion"<>1',
      )
    ).rows[0].n,
    0,
  );
  assert.deepEqual(
    (await upgrade.query('SELECT * FROM ctp_risk.loss_batch ORDER BY "tenantId",id')).rows,
    priorLossBatches,
  );
  assert.deepEqual(
    (await upgrade.query('SELECT * FROM ctp_risk.loss_event_identity ORDER BY "tenantId",id')).rows,
    priorLossEvents,
  );
  assert.deepEqual(
    (await upgrade.query('SELECT * FROM ctp_risk.loss_head ORDER BY "tenantId",mode,asset,day'))
      .rows,
    priorLossHeads,
  );
  assert.equal(
    (await upgrade.query('SELECT count(*)::int n FROM ctp_market.snapshot_head')).rows[0].n,
    0,
  );
  assert.deepEqual(
    (
      await upgrade.query(
        'SELECT * FROM ctp_risk.tenant_head ORDER BY "tenantId",scope,target,kind,key',
      )
    ).rows,
    priorControlHeads,
  );
  assert.deepEqual(
    (await upgrade.query('SELECT * FROM ctp_risk.tenant_event ORDER BY "tenantId",id')).rows,
    priorControlEvents,
  );
  assert.equal(
    (await upgrade.query('SELECT count(*)::int n FROM ctp_risk.policy_head')).rows[0].n,
    0,
  );
  assert.deepEqual(
    (await upgrade.query('SELECT state,epoch::text FROM ctp_risk.global_head')).rows,
    [{ state: 'PAUSED', epoch: '1' }],
  );
  await verifyPortfolioUpgrade(upgrade, portfolioUpgrade);
  assert.equal(
    (
      await upgrade.query(
        'SELECT "clientIdHighWatermark"::text AS counter FROM exchange_account WHERE id=$1',
        [upgradeAccount],
      )
    ).rows[0].counter,
    priorCounter,
  );
  assert.equal(
    (await upgrade.query('SELECT count(*)::int AS n FROM ctp_execution.command')).rows[0].n,
    0,
  );
  const authHardeningAfter = await exerciseAuthDatabaseHardening({
    admin: upgrade,
    adminUrl: dbUrl(databases[1]),
    authUrl: dbUrl(databases[1], false, false, true),
    stage: 'hardened005',
  });
  await report('auth-database-hardening', {
    status: 'PASS',
    startedAt,
    completedAt: new Date().toISOString(),
    before: authHardeningBefore,
    after: authHardeningAfter,
    notes:
      'One user/session, actual auth SQL and pool max3. Latencies include pool queue. WAL/dead-tuple deltas are approximate cluster statistics; sampled lock counts may miss short waits.',
  });
  await verifyAuditUpgrade(upgrade, auditUpgradeIds);
  await migrate(databases[1]);
  assert.equal(
    (await upgrade.query('SELECT "emailNormalized" FROM "user" WHERE id=$1', [marker])).rows[0]
      .emailNormalized,
    'upgrade@example.invalid',
  );
  assert.equal(
    (
      await upgrade.query(
        'SELECT count(*)::int n FROM _prisma_migrations WHERE finished_at IS NOT NULL',
      )
    ).rows[0].n,
    expectedMigrations.length,
  );
  assert.deepEqual(
    (
      await upgrade.query(
        `SELECT "entryIndex",amount::text FROM ledger_entry
         WHERE "transactionId"=$1 ORDER BY "entryIndex"`,
        [upgradePosting],
      )
    ).rows,
    [
      { entryIndex: 0, amount: '1.000000000000000001' },
      { entryIndex: 1, amount: '-1.000000000000000001' },
    ],
  );
  assert.deepEqual(
    (
      await upgrade.query(
        `SELECT "tenantId" FROM ctp_internal.ledger_seal WHERE "transactionId"=$1`,
        [upgradePosting],
      )
    ).rows,
    [{ tenantId: marker }],
  );
  await upgrade.query('BEGIN');
  try {
    await upgrade.query("SELECT set_config('app.tenant_id',$1,true)", [marker]);
    await assert.rejects(
      upgrade.query(
        `INSERT INTO ledger_entry
          ("tenantId","transactionId","accountId",mode,"entryIndex",asset,bucket,amount)
         VALUES ($1,$2,$3,'PAPER',2,'USDT','AVAILABLE',1)`,
        [marker, upgradePosting, upgradeAccount],
      ),
      (error) => error?.code === '23514',
    );
  } finally {
    await upgrade.query('ROLLBACK');
  }

  // Reproduce the documented migration contract with a DDL owner that cannot bypass RLS.
  await migrate(databases[2], previousConfig, true);
  const ownerDatabase = connect(dbUrl(databases[2]));
  const ownerLegacy = await prepareAuditUpgrade(
    ownerDatabase,
    path.join(
      workspace,
      'packages/database/prisma/migrations/202609090001_audit_integrity/migration.sql',
    ),
  );
  await migrate(databases[2], config, true);
  await verifyAuditUpgrade(ownerDatabase, ownerLegacy);
  const { createPostgresControls, createPostgresPolicies, createPostgresLossJournal } =
    await import('../packages/risk-engine/dist/index.js');
  const controlTenant = randomUUID();
  await ownerDatabase.query(
    'INSERT INTO public."user"(id,"emailNormalized","updatedAt") VALUES($1,$2,now())',
    [controlTenant, controlTenant + '@example.invalid'],
  );
  const nonBypassControls = await createPostgresControls({
    connectionString: controlUrl(databases[2]),
    environment: 'test',
    authority: 'TENANT',
  });
  try {
    const result = await nonBypassControls.update(
      {
        scope: { kind: 'USER', tenantId: controlTenant, targetId: controlTenant },
        kind: 'KILL_SWITCH',
        key: 'kill',
        state: 'PAUSED',
        eventId: randomUUID(),
        expectedEpoch: '0',
        reason: 'NON_BYPASS_OWNER_PROOF',
        evidenceHash: 'a'.repeat(64),
      },
      { signal: new AbortController().signal, deadline: Date.now() + 2500 },
    );
    assert.equal(result.epoch, '1');
    assert.equal(result.state, 'PAUSED');
  } finally {
    await nonBypassControls.close();
  }
  const nonBypassPolicyOperator = await createPostgresPolicies({
    connectionString: policyUrl(databases[2], true),
    environment: 'test',
    authority: 'PLATFORM',
  });
  const nonBypassPolicyController = await createPostgresPolicies({
    connectionString: policyUrl(databases[2]),
    environment: 'test',
    authority: 'USER',
  });
  const restrictiveLimits = {
    valuationAsset: 'USDT',
    maxOrderNotional: '0',
    maxInstrumentExposure: '0',
    maxAssetExposure: '0',
    maxAccountExposure: '0',
    maxUserExposure: '0',
    maxConcurrentPositions: 0,
    maxOpenOrders: 0,
    maxLeverage: '1',
    maxDailyRealizedLoss: '0',
    maxDailyTotalLoss: '0',
    maxDrawdownRate: '0',
    maxOrdersPerMinute: 0,
    minAvailableBalance: '0',
    maxPriceDeviationRate: '0',
    maxSpreadRate: '0',
    minLiquidityNotional: '0',
    maxEvidenceAgeMs: 1000,
  };
  const policyRequest = {
    mode: 'TESTNET',
    eventId: randomUUID(),
    expectedVersion: '0',
    reason: 'NON_BYPASS_POLICY_PROOF',
    limits: restrictiveLimits,
  };
  const policyIo = () => ({ signal: new AbortController().signal, deadline: Date.now() + 2500 });
  try {
    assert.equal(
      (
        await nonBypassPolicyOperator.update(
          { ...policyRequest, scope: { kind: 'PLATFORM' } },
          policyIo(),
        )
      ).version,
      '1',
    );
    assert.equal(
      (
        await nonBypassPolicyController.update(
          {
            ...policyRequest,
            eventId: randomUUID(),
            scope: { kind: 'USER', tenantId: controlTenant },
          },
          policyIo(),
        )
      ).version,
      '1',
    );
    const heads = await nonBypassPolicyController.read(controlTenant, 'TESTNET', policyIo());
    assert.equal(heads.length, 2);
    assert.deepEqual(
      heads.map((h) => h.limits),
      [restrictiveLimits, restrictiveLimits],
    );
  } finally {
    await nonBypassPolicyOperator.close();
    await nonBypassPolicyController.close();
  }
  const nonBypassLoss = await createPostgresLossJournal({
    connectionString: evidenceUrl(databases[2]),
    environment: 'test',
  });
  const lossAt = Date.now(),
    lossDay = Math.floor(lossAt / 86400000) * 86400000;
  const lossBatch = {
    scope: { tenantId: controlTenant, mode: 'TESTNET', valuationAsset: 'USDT' },
    dayStart: lossDay,
    id: randomUUID(),
    expectedSequence: '0',
    opening: { at: lossDay, equity: '1000', sourceId: randomUUID(), sourceHash: 'a'.repeat(64) },
    coveredThrough: lossAt,
    events: [{ id: randomUUID(), at: lossAt, kind: 'EQUITY', amount: '1000' }],
    coverage: {
      from: lossDay,
      through: lossAt,
      sourceId: randomUUID(),
      sourceHash: 'b'.repeat(64),
    },
  };
  try {
    const head = await nonBypassLoss.append(lossBatch, policyIo());
    assert.equal(head.sequence, '2');
    assert.deepEqual(await nonBypassLoss.read(lossBatch.scope, lossDay, policyIo()), head);
  } finally {
    await nonBypassLoss.close();
  }
  const { createPostgresMarketSnapshots, createPostgresInstrumentRegistry } =
    await import('../packages/market-data/dist/index.js');
  const registryScope = {
    exchange: 'BINANCE',
    region: 'global',
    market: 'SPOT',
    environment: 'TESTNET',
  };
  const registryAt = Date.now();
  const registryRecord = {
    instrument: {
      id: 'BTCUSDT',
      scope: registryScope,
      exchangeSymbol: 'BTCUSDT',
      displaySymbol: 'BTC/USDT',
      baseAsset: 'BTC',
      quoteAsset: 'USDT',
      settlementAsset: null,
      contract: null,
      expiryAt: null,
      status: 'TRADING',
      metadataVersion: 'owner-registry-v1',
    },
    rules: {
      instrumentId: 'BTCUSDT',
      scope: registryScope,
      version: 'owner-registry-v1',
      effectiveAt: registryAt,
      expiresAt: registryAt + 60000,
      tickSize: '0.05',
      stepSize: '0.001',
      minQuantity: '0.001',
      maxQuantity: '100',
      marketMinQuantity: '0.001',
      marketMaxQuantity: '100',
      minNotional: '5',
      maxNotional: '1000000',
      minPrice: '0.05',
      maxPrice: '1000000',
      quantityUnit: 'BASE',
      pricePrecision: 2,
      quantityPrecision: 3,
      orderTypes: ['LIMIT'],
      timeInForce: ['GTC'],
      leverageTiers: [],
    },
  };
  const ownerRegistry = await createPostgresInstrumentRegistry({
    connectionString: registryUrl(databases[2]),
    environment: 'test',
    scope: registryScope,
    instrumentIds: ['BTCUSDT'],
  });
  try {
    assert.equal((await ownerRegistry.put(registryRecord, Date.now(), policyIo())).ok, true);
    assert.deepEqual(
      (await ownerRegistry.readCurrent(registryScope, 'BTCUSDT', Date.now(), policyIo())).value,
      registryRecord,
    );
  } finally {
    await ownerRegistry.close();
  }
  assert.equal(
    (await ownerDatabase.query('SELECT count(*)::int n FROM ctp_registry.version_history')).rows[0]
      .n,
    2,
  );
  assert.equal(
    (
      await ownerDatabase.query(
        `SELECT count(*)::int n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='ctp_registry' AND c.relrowsecurity AND c.relforcerowsecurity`,
      )
    ).rows[0].n,
    3,
  );
  const nonBypassSnapshots = await createPostgresMarketSnapshots({
    connectionString: snapshotUrl(databases[2]),
    environment: 'test',
  });
  const missingMarketKey = {
    scope: { exchange: 'BINANCE', region: 'global', market: 'SPOT', environment: 'TESTNET' },
    instrumentId: 'not-collected',
    dbInstrumentId: randomUUID(),
    dbRuleId: randomUUID(),
  };
  try {
    assert.equal(
      (
        await nonBypassSnapshots.publish(
          {
            id: randomUUID(),
            key: missingMarketKey,
            expectedRevision: '0',
            timestamp: Date.now(),
            kind: 'GAP',
            reason: 'NO_NATIVE_EVIDENCE',
          },
          policyIo(),
        )
      ).revision,
      '1',
    );
    await assert.rejects(
      nonBypassSnapshots.read(missingMarketKey, policyIo()),
      /MARKET_EVIDENCE_RESYNC_REQUIRED/,
    );
  } finally {
    await nonBypassSnapshots.close();
  }
  const { createPostgresRiskPortfolioReader } =
    await import('../packages/risk-engine/dist/index.js');
  const { createPostgresPortfolioStore } = await import('../packages/portfolio/dist/index.js');
  const sourceAccount = randomUUID(),
    sourceConnection = randomUUID();
  await ownerDatabase.query(
    `INSERT INTO public.exchange_account(id,"tenantId",exchange,mode,"externalAccountId",region,"accountMode",status,"clientIdEpoch","updatedAt") VALUES($1,$2,'BINANCE','TESTNET',$3,'global','SPOT','DISABLED','source-owner',now())`,
    [sourceAccount, controlTenant, sourceAccount],
  );
  await ownerDatabase.query(
    `INSERT INTO public.exchange_connection(id,"tenantId","accountId",mode,label,status,permissions,"updatedAt") VALUES($1,$2,$3,'TESTNET','source-owner','DISABLED','{}',now())`,
    [sourceConnection, controlTenant, sourceAccount],
  );
  const sourcePortfolio = await createPostgresPortfolioStore({
    connectionString: dbUrl(databases[2], false, false, false, false, true),
    environment: 'test',
  });
  const nonBypassSource = await createPostgresRiskPortfolioReader({
    connectionString: riskSnapshotUrl(databases[2]),
    environment: 'test',
  });
  try {
    const sourceBinding = {
      tenantId: controlTenant,
      accountId: sourceAccount,
      connectionId: sourceConnection,
      externalAccountId: sourceAccount,
      mode: 'TESTNET',
      walletId: 'primary',
      scope: { exchange: 'BINANCE', region: 'global', market: 'SPOT', environment: 'TESTNET' },
    };
    await sourcePortfolio.apply(
      sourceBinding,
      {
        type: 'SNAPSHOT',
        id: randomUUID(),
        timestamp: Date.now(),
        proof: 'RECONCILED_HISTORY',
        covered: [],
        balances: [],
        positions: [],
      },
      0,
      policyIo(),
    );
    const source = await nonBypassSource.read(
      {
        tenantId: controlTenant,
        targetAccountId: sourceAccount,
        mode: 'TESTNET',
        maxEvidenceAgeMs: 5000,
      },
      policyIo(),
    );
    assert.equal(source.books.length, 1);
    assert.equal(source.books[0].state.status, 'RECONCILED');
    assert.equal(source.accounts[0].id, sourceAccount);
    assert.equal(source.books[0].revision, '1');
  } finally {
    await nonBypassSource.close();
    await sourcePortfolio.close();
  }
  assert.deepEqual(
    (await admin.query('SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=$1', [ownerRole]))
      .rows,
    [{ rolsuper: false, rolbypassrls: false }],
  );
  assert.equal(
    (
      await ownerDatabase.query(`SELECT count(*)::int n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN ('fee','submission_attempt','order','risk_reservation','fill','ledger_transaction','order_intent')
      AND c.relrowsecurity AND c.relforcerowsecurity`)
    ).rows[0].n,
    7,
  );

  // BEGIN NATIVE PARTITION OWNER_WRAPPER
  if (proof.mode !== 'cohorts' && proof.mode !== 'owner-upgrades') {
    // Run the complete physical certification contract against SECURITY DEFINER
    // functions owned by the non-BYPASSRLS migration owner as well as the fresh DB.
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/risk-certification.integration.test.ts',
        '--outputFile.json=test-results/risk-certification-owner-tests.json',
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_MIGRATION_URL: dbUrl(databases[2]),
          DATABASE_PORTFOLIO_URL: dbUrl(databases[2], false, false, false, false, true),
          DATABASE_EXECUTION_URL: dbUrl(databases[2], false, false, false, false, false, true),
          DATABASE_RISK_POLICY_OPERATOR_URL: policyUrl(databases[2], true),
          DATABASE_RISK_POLICY_CONTROLLER_URL: policyUrl(databases[2]),
          DATABASE_RISK_EVIDENCE_URL: evidenceUrl(databases[2]),
          DATABASE_MARKET_SNAPSHOT_URL: snapshotUrl(databases[2]),
          DATABASE_INSTRUMENT_REGISTRY_URL: registryUrl(databases[2]),
          DATABASE_RISK_CERTIFICATION_URL: certificationUrl(databases[2]),
          DATABASE_RISK_OBSERVATION_URL: certificationUrl(databases[2], true),
        },
        secrets,
        echo: true,
        timeoutMs: 120000,
      },
    );
    const certificationOwner = JSON.parse(
      await readFile(
        new URL('../test-results/risk-certification-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(certificationOwner.success, true);
    assert.equal(certificationOwner.numPendingTests, 0);
    assert.ok(certificationOwner.numPassedTests >= 14);
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/risk-admission.integration.test.ts',
        '--outputFile.json=test-results/risk-admission-owner-tests.json',
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_MIGRATION_URL: dbUrl(databases[2]),
          DATABASE_PORTFOLIO_URL: dbUrl(databases[2], false, false, false, false, true),
          DATABASE_EXECUTION_URL: dbUrl(databases[2], false, false, false, false, false, true),
          DATABASE_RISK_POLICY_OPERATOR_URL: policyUrl(databases[2], true),
          DATABASE_RISK_POLICY_CONTROLLER_URL: policyUrl(databases[2]),
          DATABASE_RISK_EVIDENCE_URL: evidenceUrl(databases[2]),
          DATABASE_MARKET_SNAPSHOT_URL: snapshotUrl(databases[2]),
          DATABASE_INSTRUMENT_REGISTRY_URL: registryUrl(databases[2]),
          DATABASE_RISK_CERTIFICATION_URL: certificationUrl(databases[2]),
          DATABASE_RISK_OBSERVATION_URL: certificationUrl(databases[2], true),
          DATABASE_RISK_OPERATOR_URL: controlUrl(databases[2], true),
          DATABASE_RISK_CONTROL_URL: controlUrl(databases[2]),
          DATABASE_RISK_ADMISSION_URL: admissionUrl(databases[2]),
        },
        secrets,
        echo: true,
        timeoutMs: 120000,
      },
    );
    const admissionOwner = JSON.parse(
      await readFile(
        new URL('../test-results/risk-admission-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(admissionOwner.success, true);
    assert.equal(admissionOwner.numPendingTests, 0);
    assert.ok(admissionOwner.numPassedTests >= 28);

    // The additive PAPER receipt must also work with a non-BYPASSRLS DDL owner.
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-configuration.integration.test.ts',
        '--outputFile.json=test-results/paper-configuration-owner-tests.json',
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_MIGRATION_URL: dbUrl(databases[2]),
          DATABASE_PAPER_CONFIGURATION_URL: paperConfigurationUrl(databases[2]),
          DATABASE_PAPER_FUNDING_URL: paperFundingUrl(databases[2]),
        },
        secrets,
        echo: true,
        timeoutMs: 90000,
      },
    );
    const paperConfigurationOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-configuration-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(paperConfigurationOwner.success, true);
    assert.equal(paperConfigurationOwner.numPendingTests, 0);
    assert.ok(paperConfigurationOwner.numPassedTests >= 30);

    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-funding.integration.test.ts',
        '--outputFile.json=test-results/paper-funding-owner-tests.json',
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_MIGRATION_URL: dbUrl(databases[2]),
          DATABASE_PAPER_CONFIGURATION_URL: paperConfigurationUrl(databases[2]),
          DATABASE_PAPER_FUNDING_URL: paperFundingUrl(databases[2]),
          DATABASE_RISK_OPERATOR_URL: controlUrl(databases[2], true),
        },
        secrets,
        echo: true,
        timeoutMs: 90000,
      },
    );
    const paperFundingOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-funding-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(paperFundingOwner.success, true);
    assert.equal(paperFundingOwner.numPendingTests, 0);
    assert.ok(paperFundingOwner.numPassedTests >= 40);
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-initial-portfolio.integration.test.ts',
        '--outputFile.json=test-results/paper-portfolio-owner-tests.json',
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_MIGRATION_URL: dbUrl(databases[2]),
          DATABASE_PAPER_CONFIGURATION_URL: paperConfigurationUrl(databases[2]),
          DATABASE_PAPER_FUNDING_URL: paperFundingUrl(databases[2]),
          DATABASE_PAPER_PORTFOLIO_URL: paperPortfolioUrl(databases[2]),
          DATABASE_PORTFOLIO_URL: dbUrl(databases[2], false, false, false, false, true),
        },
        secrets,
        echo: true,
        timeoutMs: 90000,
      },
    );
    const paperPortfolioOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-portfolio-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(paperPortfolioOwner.success, true);
    assert.equal(paperPortfolioOwner.numPendingTests, 0);
    assert.ok(paperPortfolioOwner.numPassedTests >= 35);
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/market-trades.integration.test.ts',
        '--outputFile.json=test-results/market-trades-owner-tests.json',
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_MIGRATION_URL: dbUrl(databases[2]),
          DATABASE_MARKET_TRADE_URL: marketTradeUrl(databases[2]),
        },
        secrets,
        echo: true,
        timeoutMs: 120000,
      },
    );
    const marketTradesOwner = JSON.parse(
      await readFile(
        new URL('../test-results/market-trades-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(marketTradesOwner.success, true);
    assert.equal(marketTradesOwner.numFailedTests, 0);
    assert.equal(marketTradesOwner.numPendingTests, 0);
    assert.equal(marketTradesOwner.numPassedTests, 40);
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-market-frames.integration.test.ts',
        '--outputFile.json=test-results/paper-market-frames-owner-tests.json',
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_MIGRATION_URL: dbUrl(databases[2]),
          DATABASE_PAPER_CONFIGURATION_URL: paperConfigurationUrl(databases[2]),
          DATABASE_MARKET_SNAPSHOT_URL: snapshotUrl(databases[2]),
          DATABASE_MARKET_TRADE_URL: marketTradeUrl(databases[2]),
          DATABASE_PAPER_FUNDING_URL: paperFundingUrl(databases[2]),
        },
        secrets,
        echo: true,
        timeoutMs: 90000,
      },
    );
    const paperFramesOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-market-frames-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(paperFramesOwner.success, true);
    assert.equal(paperFramesOwner.numFailedTests, 0);
    assert.equal(paperFramesOwner.numPendingTests, 0);
    assert.equal(paperFramesOwner.numPassedTests, 14);
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-order-drafts.integration.test.ts',
        '--outputFile.json=test-results/paper-order-drafts-owner-tests.json',
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_MIGRATION_URL: dbUrl(databases[2]),
          DATABASE_EXECUTION_URL: dbUrl(databases[2], false, false, false, false, false, true),
          DATABASE_PAPER_CONFIGURATION_URL: paperConfigurationUrl(databases[2]),
        },
        secrets,
        echo: true,
        timeoutMs: 90000,
      },
    );
    const paperDraftsOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-order-drafts-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(paperDraftsOwner.success, true);
    assert.equal(paperDraftsOwner.numFailedTests, 0);
    assert.equal(paperDraftsOwner.numPendingTests, 0);
    assert.equal(paperDraftsOwner.numPassedTests, 29);
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-portfolio-bootstrap.integration.test.ts',
        '--outputFile.json=test-results/paper-book-owner-tests.json',
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_MIGRATION_URL: dbUrl(databases[2]),
          DATABASE_EXECUTION_URL: dbUrl(databases[2], false, false, false, false, false, true),
          DATABASE_PORTFOLIO_URL: dbUrl(databases[2], false, false, false, false, true),
          DATABASE_PAPER_CONFIGURATION_URL: paperConfigurationUrl(databases[2]),
          DATABASE_PAPER_FUNDING_URL: paperFundingUrl(databases[2]),
          DATABASE_PAPER_PORTFOLIO_URL: paperPortfolioUrl(databases[2]),
          DATABASE_PAPER_BOOK_URL: paperBookUrl(databases[2]),
        },
        secrets,
        echo: true,
        timeoutMs: 90000,
      },
    );
    const paperBookOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-book-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(paperBookOwner.success, true);
    assert.equal(paperBookOwner.numFailedTests, 0);
    assert.equal(paperBookOwner.numPendingTests, 0);
    assert.equal(paperBookOwner.numPassedTests, 32);
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-book-source.integration.test.ts',
        '--outputFile.json=test-results/paper-book-source-owner-tests.json',
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_MIGRATION_URL: dbUrl(databases[2]),
          DATABASE_EXECUTION_URL: dbUrl(databases[2], false, false, false, false, false, true),
          DATABASE_PORTFOLIO_URL: dbUrl(databases[2], false, false, false, false, true),
          DATABASE_PAPER_CONFIGURATION_URL: paperConfigurationUrl(databases[2]),
          DATABASE_PAPER_FUNDING_URL: paperFundingUrl(databases[2]),
          DATABASE_PAPER_PORTFOLIO_URL: paperPortfolioUrl(databases[2]),
          DATABASE_PAPER_BOOK_URL: paperBookUrl(databases[2]),
          DATABASE_PAPER_BOOK_SOURCE_URL: paperBookSourceUrl(databases[2]),
        },
        secrets,
        echo: true,
        timeoutMs: 90000,
      },
    );
    const paperBookSourceOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-book-source-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(paperBookSourceOwner.success, true);
    assert.equal(paperBookSourceOwner.numFailedTests, 0);
    assert.equal(paperBookSourceOwner.numPendingTests, 0);
    assert.equal(paperBookSourceOwner.numPassedTests, 37);
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-risk-portfolio.integration.test.ts',
        '--outputFile.json=test-results/paper-risk-portfolio-owner-tests.json',
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_MIGRATION_URL: dbUrl(databases[2]),
          DATABASE_EXECUTION_URL: dbUrl(databases[2], false, false, false, false, false, true),
          DATABASE_PAPER_CONFIGURATION_URL: paperConfigurationUrl(databases[2]),
          DATABASE_PAPER_FUNDING_URL: paperFundingUrl(databases[2]),
          DATABASE_PAPER_BOOK_URL: paperBookUrl(databases[2]),
          DATABASE_PAPER_BOOK_SOURCE_URL: paperBookSourceUrl(databases[2]),
          DATABASE_PAPER_RISK_PORTFOLIO_URL: paperRiskPortfolioUrl(databases[2]),
          DATABASE_PAPER_RISK_VALUATION_URL: paperRiskValuationUrl(databases[2]),
          DATABASE_MARKET_SNAPSHOT_URL: snapshotUrl(databases[2]),
        },
        secrets,
        echo: true,
        timeoutMs: 90000,
      },
    );
    const paperRiskPortfolioOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-risk-portfolio-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(paperRiskPortfolioOwner.success, true);
    assert.equal(paperRiskPortfolioOwner.numPassedTests, 44);
    assert.equal(paperRiskPortfolioOwner.numFailedTests, 0);
    assert.equal(paperRiskPortfolioOwner.numPendingTests, 0);
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-risk-loss.integration.test.ts',
        '--outputFile.json=test-results/paper-risk-loss-owner-tests.json',
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_MIGRATION_URL: dbUrl(databases[2]),
          DATABASE_EXECUTION_URL: dbUrl(databases[2], false, false, false, false, false, true),
          DATABASE_PAPER_CONFIGURATION_URL: paperConfigurationUrl(databases[2]),
          DATABASE_PAPER_FUNDING_URL: paperFundingUrl(databases[2]),
          DATABASE_PAPER_BOOK_URL: paperBookUrl(databases[2]),
          DATABASE_PAPER_BOOK_SOURCE_URL: paperBookSourceUrl(databases[2]),
          DATABASE_PAPER_RISK_PORTFOLIO_URL: paperRiskPortfolioUrl(databases[2]),
          DATABASE_PAPER_RISK_LOSS_URL: paperRiskLossUrl(databases[2]),
          DATABASE_PAPER_RISK_VALUATION_URL: paperRiskValuationUrl(databases[2]),
          DATABASE_MARKET_SNAPSHOT_URL: snapshotUrl(databases[2]),
        },
        secrets,
        echo: true,
        timeoutMs: 90000,
      },
    );
    const paperRiskLossOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-risk-loss-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(paperRiskLossOwner.success, true);
    assert.equal(paperRiskLossOwner.numPassedTests, 26);
    assert.equal(paperRiskLossOwner.numFailedTests, 0);
    assert.equal(paperRiskLossOwner.numPendingTests, 0);

    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-order-risk.integration.test.ts',
        '--outputFile.json=test-results/paper-order-risk-owner-tests.json',
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_MIGRATION_URL: dbUrl(databases[2]),
          DATABASE_EXECUTION_URL: dbUrl(databases[2], false, false, false, false, false, true),
          DATABASE_PAPER_CONFIGURATION_URL: paperConfigurationUrl(databases[2]),
          DATABASE_PAPER_FUNDING_URL: paperFundingUrl(databases[2]),
          DATABASE_PAPER_BOOK_URL: paperBookUrl(databases[2]),
          DATABASE_PAPER_ORDER_RISK_URL: paperOrderRiskUrl(databases[2]),
          DATABASE_MARKET_SNAPSHOT_URL: snapshotUrl(databases[2]),
          DATABASE_MARKET_TRADE_URL: marketTradeUrl(databases[2]),
        },
        secrets,
        echo: true,
        timeoutMs: 90000,
      },
    );
    const paperOrderRiskOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-order-risk-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(paperOrderRiskOwner.success, true);
    assert.equal(paperOrderRiskOwner.numPassedTests, 19);
    assert.equal(paperOrderRiskOwner.numFailedTests, 0);
    assert.equal(paperOrderRiskOwner.numPendingTests, 0);

    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-risk-authority.integration.test.ts',
        '--outputFile.json=test-results/paper-risk-authority-owner-tests.json',
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_MIGRATION_URL: dbUrl(databases[2]),
          DATABASE_EXECUTION_URL: dbUrl(databases[2], false, false, false, false, false, true),
          DATABASE_PAPER_CONFIGURATION_URL: paperConfigurationUrl(databases[2]),
          DATABASE_PAPER_FUNDING_URL: paperFundingUrl(databases[2]),
          DATABASE_PAPER_BOOK_URL: paperBookUrl(databases[2]),
          DATABASE_PAPER_RISK_AUTHORITY_URL: paperRiskAuthorityUrl(databases[2]),
          DATABASE_PAPER_RISK_CONTEXT_URL: paperRiskContextUrl(databases[2]),
          DATABASE_PAPER_TENANT_RISK_CONTEXT_URL: paperTenantRiskContextUrl(databases[2]),
          DATABASE_PAPER_RUNTIME_OBSERVER_URL: paperRuntimeObserverUrl(databases[2]),
          DATABASE_MARKET_SNAPSHOT_URL: snapshotUrl(databases[2]),
          DATABASE_MARKET_TRADE_URL: marketTradeUrl(databases[2]),
          DATABASE_RISK_POLICY_OPERATOR_URL: policyUrl(databases[2], true),
          DATABASE_RISK_POLICY_CONTROLLER_URL: policyUrl(databases[2]),
          DATABASE_RISK_OPERATOR_URL: controlUrl(databases[2], true),
          DATABASE_RISK_CONTROL_URL: controlUrl(databases[2]),
        },
        secrets,
        echo: true,
        timeoutMs: 90000,
      },
    );
    const paperRiskAuthorityOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-risk-authority-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(paperRiskAuthorityOwner.success, true);
    assert.equal(paperRiskAuthorityOwner.numPassedTests, 78);
    assert.equal(paperRiskAuthorityOwner.numFailedTests, 0);
    assert.equal(paperRiskAuthorityOwner.numPendingTests, 0);

    // Separate bounded PAPER calculation owner proof; preserve the original 78-case invocation.
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-risk-evaluation.integration.test.ts',
        '--outputFile.json=test-results/paper-risk-evaluation-owner-tests.json',
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_MIGRATION_URL: dbUrl(databases[2]),
          DATABASE_EXECUTION_URL: dbUrl(databases[2], false, false, false, false, false, true),
          DATABASE_PAPER_CONFIGURATION_URL: paperConfigurationUrl(databases[2]),
          DATABASE_PAPER_FUNDING_URL: paperFundingUrl(databases[2]),
          DATABASE_PAPER_BOOK_URL: paperBookUrl(databases[2]),
          DATABASE_PAPER_RISK_AUTHORITY_URL: paperRiskAuthorityUrl(databases[2]),
          DATABASE_PAPER_RISK_CONTEXT_URL: paperRiskContextUrl(databases[2]),
          DATABASE_PAPER_TENANT_RISK_CONTEXT_URL: paperTenantRiskContextUrl(databases[2]),
          DATABASE_PAPER_RUNTIME_OBSERVER_URL: paperRuntimeObserverUrl(databases[2]),
          DATABASE_MARKET_SNAPSHOT_URL: snapshotUrl(databases[2]),
          DATABASE_MARKET_TRADE_URL: marketTradeUrl(databases[2]),
          DATABASE_RISK_POLICY_OPERATOR_URL: policyUrl(databases[2], true),
          DATABASE_RISK_POLICY_CONTROLLER_URL: policyUrl(databases[2]),
          DATABASE_RISK_OPERATOR_URL: controlUrl(databases[2], true),
          DATABASE_RISK_CONTROL_URL: controlUrl(databases[2]),
        },
        secrets,
        echo: true,
        timeoutMs: 30000,
      },
    );
    const paperRiskEvaluationOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-risk-evaluation-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(paperRiskEvaluationOwner.success, true);
    assert.equal(paperRiskEvaluationOwner.numPassedTests, 3);
    assert.equal(paperRiskEvaluationOwner.numFailedTests, 0);
    assert.equal(paperRiskEvaluationOwner.numPendingTests, 0);

    // End separate PAPER calculation owner proof.

    // Initial PAPER vector storage against the actual non-BYPASSRLS DDL owner.
    // This remains independent of all 17 earlier owner reports and assertions.
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-reservation-storage.integration.test.ts',
        '--outputFile.json=test-results/paper-reservation-storage-owner-tests.json',
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_MIGRATION_URL: dbUrl(databases[2], false, true),
        },
        secrets,
        echo: true,
        timeoutMs: 30000,
      },
    );
    const paperReservationOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-reservation-storage-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(paperReservationOwner.success, true);
    assert.equal(paperReservationOwner.numPassedTests, 30);
    assert.equal(paperReservationOwner.numFailedTests, 0);
    assert.equal(paperReservationOwner.numPendingTests, 0);

    // Separate conservative reservation-state proof; all 18 prior owner reports stay mandatory.
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-reservation-state.integration.test.ts',
        '--outputFile.json=test-results/paper-reservation-state-owner-tests.json',
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_MIGRATION_URL: dbUrl(databases[2], false, true),
        },
        secrets,
        echo: true,
        timeoutMs: 30000,
      },
    );
    const paperReservationStateOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-reservation-state-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(paperReservationStateOwner.success, true);
    assert.equal(paperReservationStateOwner.numPassedTests, 34);
    assert.equal(paperReservationStateOwner.numFailedTests, 0);
    assert.equal(paperReservationStateOwner.numPendingTests, 0);

    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-runtime.integration.test.ts',
        '--outputFile.json=test-results/paper-runtime-owner-tests.json',
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          DATABASE_MIGRATION_URL: dbUrl(databases[2]),
          DATABASE_PAPER_CONFIGURATION_URL: paperConfigurationUrl(databases[2]),
          DATABASE_PAPER_RUNTIME_OBSERVER_URL: paperRuntimeObserverUrl(databases[2]),
          DATABASE_PAPER_RUNTIME_READER_URL: paperRuntimeReaderUrl(databases[2]),
        },
        secrets,
        echo: true,
        timeoutMs: 90000,
      },
    );
    const paperRuntimeOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-runtime-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(paperRuntimeOwner.success, true);
    assert.equal(paperRuntimeOwner.numPassedTests, 49);
    assert.equal(paperRuntimeOwner.numFailedTests, 0);
    assert.equal(paperRuntimeOwner.numPendingTests, 0);

    // Real atomic admission under functions created by the original restricted
    // DDL owner. Every previous owner report/assertion remains mandatory above.
    const withdrawalOwner = connect(dbUrl(databases[2]));
    assert.deepEqual(
      (
        await withdrawalOwner.query(
          `SELECT count(*)::int count,bool_and(NOT r.rolsuper AND NOT r.rolbypassrls) safe
         FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner
         WHERE n.nspname='ctp_paper' AND p.proname=ANY($1::text[])`,
          [
            [
              'evaluate_and_reserve',
              'reconcile_admission',
              'withdraw_before_dispatch',
              'guard_withdrawal',
              'check_withdrawal_cause',
            ],
          ],
        )
      ).rows,
      [{ count: 5, safe: true }],
    );
    await withdrawalOwner.end();
    pools.delete(withdrawalOwner);
    // BEGIN PAPER RELEASE OWNER
    const releaseOwner = connect(dbUrl(databases[2]));
    assert.deepEqual(
      (
        await releaseOwner.query(
          `SELECT count(*)::int count,bool_and(NOT r.rolsuper AND NOT r.rolbypassrls) safe
     FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner
     WHERE n.nspname='ctp_paper' AND p.proname=ANY($1::text[])`,
          [
            [
              'evaluate_and_reserve',
              'reconcile_admission',
              'admission_book',
              'admission_inventory',
              'check_admission_book',
              'validate_withdrawal_release',
              'release_withdrawn',
            ],
          ],
        )
      ).rows,
      [{ count: 7, safe: true }],
    );
    await releaseOwner.end();
    pools.delete(releaseOwner);
    // END PAPER RELEASE OWNER
    // BEGIN PAPER CANCEL OWNER
    const cancellationOwner = connect(dbUrl(databases[2]));
    assert.deepEqual(
      (
        await cancellationOwner.query(
          `SELECT count(*)::int count,bool_and(NOT r.rolsuper AND NOT r.rolbypassrls) safe
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner
    WHERE n.nspname='ctp_paper' AND p.proname=ANY($1::text[])`,
          [
            [
              'evaluate_and_reserve',
              'reconcile_admission',
              'admission_inventory',
              'guard_withdrawal',
              'unsent_cancel_state',
              'unsent_cancel_after',
              'validate_unsent_cancel_origin',
              'validate_unsent_cancellation',
              'check_unsent_cancellation',
              'cancel_unsent',
            ],
          ],
        )
      ).rows,
      [{ count: 10, safe: true }],
    );
    await cancellationOwner.end();
    pools.delete(cancellationOwner);
    // END PAPER CANCEL OWNER
    // BEGIN PAPER EXECUTION SOURCE OWNER
    const executionSourceOwner = connect(dbUrl(databases[2]));
    assert.deepEqual(
      (
        await executionSourceOwner.query(
          `SELECT count(*)::int count,bool_and(NOT r.rolsuper AND NOT r.rolbypassrls) safe
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner
      WHERE n.nspname='ctp_paper' AND p.proname=ANY($1::text[])`,
          [['capture_execution_candidates', 'reconcile_admission_v57']],
        )
      ).rows,
      [{ count: 2, safe: true }],
    );
    await executionSourceOwner.end();
    pools.delete(executionSourceOwner);
    // END PAPER EXECUTION SOURCE OWNER
    // BEGIN PAPER ATTEMPT JOURNAL OWNER
    const attemptJournalOwner = connect(dbUrl(databases[2]));
    assert.deepEqual(
      (
        await attemptJournalOwner.query(
          `SELECT count(*)::int count,bool_and(NOT r.rolsuper AND NOT r.rolbypassrls) safe
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner
      WHERE n.nspname='ctp_paper' AND p.proname=ANY($1::text[])`,
          [
            [
              'prepared_attempt',
              'check_attempt_journal_cause',
              'attempt_journal',
              'evaluate_and_reserve_v58',
              'reconcile_admission_v58',
            ],
          ],
        )
      ).rows,
      [{ count: 5, safe: true }],
    );
    await attemptJournalOwner.end();
    pools.delete(attemptJournalOwner);
    // END PAPER ATTEMPT JOURNAL OWNER
    // BEGIN PAPER EXECUTION RISK OWNER
    const executionRiskOwner = connect(dbUrl(databases[2]));
    assert.deepEqual(
      (
        await executionRiskOwner.query(
          `SELECT count(*)::int count,bool_and(NOT r.rolsuper AND NOT r.rolbypassrls) safe
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner
        WHERE n.nspname='ctp_paper' AND p.proname=ANY($1::text[])`,
          [['capture_execution_risk', 'reconcile_admission_v59']],
        )
      ).rows,
      [{ count: 2, safe: true }],
    );
    await executionRiskOwner.end();
    pools.delete(executionRiskOwner);
    // END PAPER EXECUTION RISK OWNER
    // BEGIN PAPER PREPARATION INVENTORY OWNER
    const preparationInventoryOwner = connect(dbUrl(databases[2]));
    assert.deepEqual(
      (
        await preparationInventoryOwner.query(
          `SELECT count(*)::int count,bool_and(NOT r.rolsuper AND NOT r.rolbypassrls) safe
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner
      WHERE n.nspname='ctp_paper' AND p.proname=ANY($1::text[])`,
          [['capture_preparation_inventory', 'reconcile_admission_v60']],
        )
      ).rows,
      [{ count: 2, safe: true }],
    );
    await preparationInventoryOwner.end();
    pools.delete(preparationInventoryOwner);
    // END PAPER PREPARATION INVENTORY OWNER
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-admission.integration.test.ts',
        '--outputFile.json=test-results/paper-admission-owner-tests.json',
      ],
      { env: paperAdmissionEnvironment(databases[2]), secrets, echo: true, timeoutMs: 90000 },
    );
    const paperAdmissionOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-admission-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(paperAdmissionOwner.success, true);
    assert.equal(paperAdmissionOwner.numPassedTests, 69);
    assert.equal(paperAdmissionOwner.numFailedTests, 0);
    assert.equal(paperAdmissionOwner.numPendingTests, 0);
    // BEGIN PAPER EXECUTION START OWNER
    const executionStartDb = connect(dbUrl(databases[2]));
    await verifyPaperExecutionStartStorage(executionStartDb, { ownership: 'REQUIRE_NON_BYPASS' });
    await executionStartDb.end();
    pools.delete(executionStartDb);
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-execution-start.integration.test.ts',
        '--outputFile.json=test-results/paper-execution-start-owner-tests.json',
      ],
      { env: paperAdmissionEnvironment(databases[2]), secrets, echo: true, timeoutMs: 90000 },
    );
    const executionStartOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-execution-start-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(executionStartOwner.success, true);
    assert.equal(executionStartOwner.numPassedTests, 9);
    assert.equal(executionStartOwner.numFailedTests, 0);
    assert.equal(executionStartOwner.numPendingTests, 0);
    // END PAPER EXECUTION START OWNER
    // BEGIN PAPER STARTED SOURCE OWNER
    const startedSourceDb = connect(dbUrl(databases[2]));
    await verifyPaperStartedSourceStorage(startedSourceDb, { ownership: 'REQUIRE_NON_BYPASS' });
    await startedSourceDb.end();
    pools.delete(startedSourceDb);
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-started-source.integration.test.ts',
        '--outputFile.json=test-results/paper-started-source-owner-tests.json',
      ],
      { env: paperAdmissionEnvironment(databases[2]), secrets, echo: true, timeoutMs: 90000 },
    );
    const startedSourceOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-started-source-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(startedSourceOwner.success, true);
    assert.equal(startedSourceOwner.numPassedTests, 9);
    assert.equal(startedSourceOwner.numFailedTests, 0);
    assert.equal(startedSourceOwner.numPendingTests, 0);
    // END PAPER STARTED SOURCE OWNER
    // BEGIN PAPER STARTED RISK OWNER
    const startedRiskDb = connect(dbUrl(databases[2]));
    await verifyPaperStartedRiskStorage(startedRiskDb, { ownership: 'REQUIRE_NON_BYPASS' });
    await startedRiskDb.end();
    pools.delete(startedRiskDb);
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-started-risk.integration.test.ts',
        '--outputFile.json=test-results/paper-started-risk-owner-tests.json',
      ],
      { env: paperAdmissionEnvironment(databases[2]), secrets, echo: true, timeoutMs: 90000 },
    );
    const startedRiskOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-started-risk-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(startedRiskOwner.success, true);
    assert.equal(startedRiskOwner.numPassedTests, 8);
    assert.equal(startedRiskOwner.numFailedTests, 0);
    assert.equal(startedRiskOwner.numPendingTests, 0);
    // END PAPER STARTED RISK OWNER
    // BEGIN PAPER STARTED PREVIEW OWNER
    const startedPreviewDb = connect(dbUrl(databases[2]));
    await verifyPaperStartedRiskStorage(startedPreviewDb, { ownership: 'REQUIRE_NON_BYPASS' });
    await startedPreviewDb.end();
    pools.delete(startedPreviewDb);
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-started-preview.integration.test.ts',
        '--outputFile.json=test-results/paper-started-preview-owner-tests.json',
      ],
      { env: paperAdmissionEnvironment(databases[2]), secrets, echo: true, timeoutMs: 90000 },
    );
    const startedPreviewOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-started-preview-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(startedPreviewOwner.success, true);
    assert.equal(startedPreviewOwner.numPassedTests, 6);
    assert.equal(startedPreviewOwner.numFailedTests, 0);
    assert.equal(startedPreviewOwner.numPendingTests, 0);
    // END PAPER STARTED PREVIEW OWNER
    // BEGIN PAPER EXECUTION COMMIT OWNER
    const executionCommitDb = connect(dbUrl(databases[2]));
    // BEGIN PAPER EXECUTED VALUATION OWNER_PROOF
    await verifyPaperExecutionCommitStorage(executionCommitDb, { ownership: 'REQUIRE_NON_BYPASS' });
    await verifyPaperExecutedValuationStorage(executionCommitDb, {
      ownership: 'REQUIRE_NON_BYPASS',
    });
    // END PAPER EXECUTED VALUATION OWNER_PROOF
    // BEGIN PAPER HISTORICAL INVENTORY OWNER_PROOF
    await verifyPaperHistoricalInventoryStorage(executionCommitDb, {
      ownership: 'REQUIRE_NON_BYPASS',
    });
    // BEGIN PAPER CURRENT RISK OWNER_PROOF
    await verifyPaperCurrentRiskStorage(executionCommitDb, { ownership: 'REQUIRE_NON_BYPASS' });
    // BEGIN PAPER CURRENT RISK MARKET OWNER_PROOF
    await verifyPaperCurrentRiskMarketStorage(executionCommitDb, {
      ownership: 'REQUIRE_NON_BYPASS',
    });
    // END PAPER CURRENT RISK MARKET OWNER_PROOF
    // BEGIN PAPER CURRENT ORDER RISK OWNER_PROOF
    await verifyPaperCurrentOrderRiskStorage(executionCommitDb, {
      ownership: 'REQUIRE_NON_BYPASS',
    });
    // END PAPER CURRENT ORDER RISK OWNER_PROOF
    // END PAPER CURRENT RISK OWNER_PROOF
    await executionCommitDb.end();
    // END PAPER HISTORICAL INVENTORY OWNER_PROOF
    pools.delete(executionCommitDb);
    // BEGIN WRITER OWNER PARTITIONS SETUP
    const writerOwnerBudget = { wall: Date.now(), monotonic: performance.now() };
    // The idle template connection closes normally; no backend is terminated.
    await ownerDatabase.end();
    pools.delete(ownerDatabase);
    const writerOwnerClone = `ctp_p2_writer_owner_${suffix}`;
    databases.push(writerOwnerClone);
    const writerOwnership = await prepareWriterOwnerClone({
      admin,
      source: databases[2],
      clone: writerOwnerClone,
      ownerRole,
      connect: (database) => {
        const client = connect(dbUrl(database));
        return {
          query: (...args) => client.query(...args),
          end: async () => {
            await client.end();
            pools.delete(client);
          },
        };
      },
      verify: async (client) => {
        await verifyPaperExecutionCommitStorage(client, { ownership: 'REQUIRE_NON_BYPASS' });
        await verifyPaperExecutedValuationStorage(client, { ownership: 'REQUIRE_NON_BYPASS' });
        await verifyPaperHistoricalInventoryStorage(client, { ownership: 'REQUIRE_NON_BYPASS' });
        await verifyPaperCurrentRiskStorage(client, { ownership: 'REQUIRE_NON_BYPASS' });
        await verifyPaperCurrentRiskMarketStorage(client, { ownership: 'REQUIRE_NON_BYPASS' });
        await verifyPaperCurrentOrderRiskStorage(client, { ownership: 'REQUIRE_NON_BYPASS' });
      },
    });
    // END WRITER OWNER PARTITIONS SETUP
    await runWriterOwnerSuite(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        'packages/database/test/paper-execution-commit.integration.test.ts',
        '--outputFile.json=test-results/paper-execution-commit-owner-tests.json',
      ],
      {
        env: paperAdmissionEnvironment(databases[2]),
        secondaryEnv: paperAdmissionEnvironment(writerOwnerClone),
        ownership: writerOwnership,
        budgetStarted: writerOwnerBudget,
        window: nativeWindow,
        secrets,
        echo: true,
        timeoutMs: 90000,
      },
    );
    const executionCommitOwner = JSON.parse(
      await readFile(
        new URL('../test-results/paper-execution-commit-owner-tests.json', import.meta.url),
        'utf8',
      ),
    );
    assert.equal(executionCommitOwner.success, true);
    // BEGIN PAPER EXECUTED VALUATION OWNER_COUNT
    // BEGIN PAPER EXECUTED BOOK OWNER_COUNT
    // BEGIN PAPER HISTORICAL INVENTORY OWNER_COUNT
    // BEGIN PAPER CURRENT RISK OWNER_COUNT
    // BEGIN PAPER CURRENT ORDER RISK OWNER_COUNT
    assert.equal(executionCommitOwner.numPassedTests, 49);
    // END PAPER CURRENT ORDER RISK OWNER_COUNT
    // END PAPER CURRENT RISK OWNER_COUNT
    // END PAPER HISTORICAL INVENTORY OWNER_COUNT
    // END PAPER EXECUTED BOOK OWNER_COUNT
    // END PAPER EXECUTED VALUATION OWNER_COUNT
    assert.equal(executionCommitOwner.numFailedTests, 0);
    assert.equal(executionCommitOwner.numPendingTests, 0);
    // END PAPER EXECUTION COMMIT OWNER
  }
  // END NATIVE PARTITION OWNER_WRAPPER

  if (proof.mode === 'owner-suites') {
    remainingNativeBudget(nativeWindow);
    outcome = {
      ...outcome,
      status: 'PARTIAL',
      ownerSuites: 'COMPLETE',
      populatedUpgrades: 'DELEGATED',
      nativeCohorts: 'DELEGATED',
      isolatedReset: 'DELEGATED',
      requiredNativeJob: 'Native PostgreSQL and real services',
      authenticatedRuntime: 'DELEGATED',
      authenticationHardening: 'DELEGATED',
      requiredAuthJob: 'Auth runtime and faults',
    };
    return;
  }

  // Preserve a genuine published-35 receipt while a non-BYPASSRLS owner
  // backfills its immutable seal. FORCE RLS must not silently hide legacy rows.
  const paperPrior = await mkdtemp(path.join(workspace, '.cache', 'db-paper-upgrade-'));
  const paperMigrations = path.join(paperPrior, 'migrations');
  await mkdir(paperMigrations);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations/migration_lock.toml'),
    path.join(paperMigrations, 'migration_lock.toml'),
  );
  for (const migration of expectedMigrations.slice(0, 35))
    await cp(
      path.join(workspace, 'packages/database/prisma/migrations', migration),
      path.join(paperMigrations, migration),
      { recursive: true },
    );
  const paperConfig = path.join(paperPrior, 'prisma.config.ts');
  await writeFile(
    paperConfig,
    `import {defineConfig} from ${JSON.stringify(databaseRequire.resolve('prisma/config'))};
export default defineConfig({schema:${JSON.stringify(path.join(workspace, 'packages/database/prisma/schema.prisma'))},migrations:{path:${JSON.stringify(paperMigrations)}},datasource:{url:process.env.DATABASE_MIGRATION_URL}});\n`,
  );
  await migrate(databases[4], paperConfig, true);
  const paperUpgrade = connect(dbUrl(databases[4]));
  const paperInput = {
    id: randomUUID(),
    owner: { tenantId: randomUUID(), accountId: randomUUID(), mode: 'PAPER' },
    source: { exchange: 'BINANCE', region: 'global', market: 'SPOT', environment: 'LIVE' },
    valuationAsset: 'USDT',
    model: {
      version: 'spot-l2-taker-v1',
      seed: '9007199254740993',
      takerFeeRate: '0.001',
      maxSlippageRate: '0',
      latencyMs: 100,
      latencyJitterMs: 0,
      participationRate: '0.5',
      maxEvidenceAgeMs: 5000,
    },
  };
  await paperUpgrade.query(
    'INSERT INTO public."user"(id,"emailNormalized",status,"emailVerifiedAt","updatedAt") VALUES($1,$2,\'ACTIVE\',now(),now())',
    [paperInput.owner.tenantId, `${paperInput.owner.tenantId}@example.invalid`],
  );
  await paperUpgrade.query(
    `INSERT INTO public.exchange_account(id,"tenantId",exchange,mode,"externalAccountId",region,"accountMode",status,"clientIdEpoch","updatedAt") VALUES($1,$2,'BINANCE','PAPER',$3,'global','SIMULATED','ACTIVE','paper-upgrade',now())`,
    [paperInput.owner.accountId, paperInput.owner.tenantId, `paper:${paperInput.owner.accountId}`],
  );
  const { createPostgresPaperConfiguration } = await import(
    pathToFileURL(path.join(workspace, 'packages/paper-engine/dist/configuration.js'))
  );
  const legacyPaperStore = await createPostgresPaperConfiguration({
    connectionString: paperConfigurationUrl(databases[4]),
    environment: 'test',
  });
  let legacyPaperReceipt;
  try {
    legacyPaperReceipt = await legacyPaperStore.register(paperInput, {
      signal: new AbortController().signal,
      deadline: Date.now() + 2500,
    });
  } finally {
    await legacyPaperStore.close();
  }
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[35]),
    path.join(paperMigrations, expectedMigrations[35]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  const sealedPaperStore = await createPostgresPaperConfiguration({
    connectionString: paperConfigurationUrl(databases[4]),
    environment: 'test',
  });
  try {
    assert.deepEqual(
      await sealedPaperStore.read(paperInput.owner, {
        signal: new AbortController().signal,
        deadline: Date.now() + 2500,
      }),
      legacyPaperReceipt,
    );
  } finally {
    await sealedPaperStore.close();
  }
  assert.equal(
    (await paperUpgrade.query('SELECT count(*)::int n FROM ctp_paper.configuration_seal')).rows[0]
      .n,
    1,
  );
  assert.equal(
    (
      await paperUpgrade.query(
        "SELECT count(*)::int n FROM pg_policies WHERE policyname IN('paper_seal_upgrade_read','paper_seal_upgrade_write')",
      )
    ).rows[0].n,
    0,
  );

  // Published-36 populated configuration survives the additive funding upgrade.
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[36]),
    path.join(paperMigrations, expectedMigrations[36]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  const { createPostgresPaperFunding } = await import(
    pathToFileURL(path.join(workspace, 'packages/paper-engine/dist/funding.js'))
  );
  const upgradedFunding = await createPostgresPaperFunding({
    connectionString: paperFundingUrl(databases[4]),
    environment: 'test',
  });
  const initialFunding = {
    id: randomUUID(),
    owner: paperInput.owner,
    configurationId: paperInput.id,
    balances: [{ asset: 'USDT', amount: '1000' }],
  };
  let fundingReceipt;
  try {
    fundingReceipt = await upgradedFunding.initialize(initialFunding, {
      signal: new AbortController().signal,
      deadline: Date.now() + 2500,
    });
  } finally {
    await upgradedFunding.close();
  }
  await migrate(databases[4], paperConfig, true);
  const restartedFunding = await createPostgresPaperFunding({
    connectionString: paperFundingUrl(databases[4]),
    environment: 'test',
  });
  try {
    assert.deepEqual(
      await restartedFunding.read(paperInput.owner, {
        signal: new AbortController().signal,
        deadline: Date.now() + 2500,
      }),
      fundingReceipt,
    );
  } finally {
    await restartedFunding.close();
  }
  assert.equal(
    (
      await paperUpgrade.query(
        'SELECT count(*)::int n FROM public.ledger_entry WHERE "transactionId"=$1',
        [initialFunding.id],
      )
    ).rows[0].n,
    2,
  );
  assert.deepEqual(
    JSON.parse(
      (
        await paperUpgrade.query('SELECT receipt_text FROM ctp_paper.configuration WHERE id=$1', [
          paperInput.id,
        ])
      ).rows[0].receipt_text,
    ),
    legacyPaperReceipt,
  );
  // Initial-funding provenance from published 37 survives read-only capture.
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[37]),
    path.join(paperMigrations, expectedMigrations[37]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  const { createPostgresPaperInitialPortfolio } = await import(
    pathToFileURL(path.join(workspace, 'packages/paper-engine/dist/portfolio.js'))
  );
  const initialPortfolio = await createPostgresPaperInitialPortfolio({
    connectionString: paperPortfolioUrl(databases[4]),
    environment: 'test',
  });
  let initialSource;
  try {
    initialSource = await initialPortfolio.read(paperInput.owner, {
      signal: new AbortController().signal,
      deadline: Date.now() + 2500,
    });
    assert.deepEqual(initialSource.funding, fundingReceipt);
    assert.deepEqual(initialSource.configuration, legacyPaperReceipt);
    assert.equal(initialSource.state.binding.connectionId, null);
    assert.equal(initialSource.state.balances[0].total, '1000');
  } finally {
    await initialPortfolio.close();
  }
  await migrate(databases[4], paperConfig, true);
  const restartedPortfolio = await createPostgresPaperInitialPortfolio({
    connectionString: paperPortfolioUrl(databases[4]),
    environment: 'test',
  });
  try {
    const source = await restartedPortfolio.read(paperInput.owner, {
      signal: new AbortController().signal,
      deadline: Date.now() + 2500,
    });
    assert.deepEqual(source.funding, fundingReceipt);
    assert.deepEqual(source.state.balances, initialSource.state.balances);
  } finally {
    await restartedPortfolio.close();
  }
  // Published-38 populated funding/configuration survive the isolated public
  // journal migration. No Portfolio book or monetary journal is introduced.
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[38]),
    path.join(paperMigrations, expectedMigrations[38]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await migrate(databases[4], paperConfig, true);
  const postTradePortfolio = await createPostgresPaperInitialPortfolio({
    connectionString: paperPortfolioUrl(databases[4]),
    environment: 'test',
  });
  try {
    const source = await postTradePortfolio.read(paperInput.owner, {
      signal: new AbortController().signal,
      deadline: Date.now() + 2500,
    });
    assert.deepEqual(source.configuration, legacyPaperReceipt);
    assert.deepEqual(source.funding, fundingReceipt);
    assert.deepEqual(source.state.balances, initialSource.state.balances);
  } finally {
    await postTradePortfolio.close();
  }
  const { createPostgresMarketTrades } = await import(
    pathToFileURL(path.join(workspace, 'packages/market-data/dist/index.js'))
  );
  const upgradedTrades = await createPostgresMarketTrades({
    connectionString: marketTradeUrl(databases[4]),
    environment: 'test',
  });
  try {
    const emptyKey = {
      scope: paperInput.source,
      instrumentId: 'BINANCE:SPOT:BTCUSDT',
      dbInstrumentId: randomUUID(),
      dbRuleId: randomUUID(),
    };
    assert.deepEqual(
      await upgradedTrades.head(emptyKey, {
        signal: new AbortController().signal,
        deadline: Date.now() + 2500,
      }),
      { revision: '0', gap: false },
    );
    await assert.rejects(
      upgradedTrades.read(emptyKey, {
        signal: new AbortController().signal,
        deadline: Date.now() + 2500,
      }),
      /MARKET_TRADE_MISSING/u,
    );
  } finally {
    await upgradedTrades.close();
  }
  // Published-39 population: retain the original configuration/funding/initial
  // Portfolio receipt while adding the read-only common order binding proof.
  const beforePaperDraftUpgrade = (
    await paperUpgrade.query('SELECT receipt_text FROM ctp_paper.configuration WHERE id=$1', [
      paperInput.id,
    ])
  ).rows[0].receipt_text;
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[39]),
    path.join(paperMigrations, expectedMigrations[39]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await migrate(databases[4], paperConfig, true);
  const { createPostgresOrderStore } = await import('../packages/order-engine/dist/index.js');
  const upgradedPaperOrders = await createPostgresOrderStore({
    connectionString: dbUrl(databases[4], false, false, false, false, false, true),
    environment: 'test',
  });
  try {
    const binding = {
      ...paperInput.owner,
      connectionId: null,
      externalAccountId: `paper:${paperInput.owner.accountId}`,
      profile: {
        ...paperInput.source,
        accountMode: 'SIMULATED',
        endpointProfileId: 'paper-spot-v1',
        profileVersion: paperInput.model.version,
      },
    };
    assert.equal(
      await upgradedPaperOrders.findCreate(
        binding,
        {
          key: 'upgrade-missing',
          dbInstrumentId: randomUUID(),
          dbRuleId: randomUUID(),
          positionSide: 'NET',
          bucket: 'CROSS',
          order: {
            instrumentId: 'BTCUSDT',
            ruleVersion: 'v1',
            side: 'BUY',
            type: 'MARKET',
            size: { kind: 'BASE_QUANTITY', value: '1', asset: 'BTC' },
            limitPrice: null,
            trigger: null,
            timeInForce: null,
            reduceOnly: false,
          },
        },
        { signal: new AbortController().signal, deadline: Date.now() + 2500 },
      ),
      null,
    );
  } finally {
    await upgradedPaperOrders.close();
  }
  assert.equal(
    (
      await paperUpgrade.query('SELECT receipt_text FROM ctp_paper.configuration WHERE id=$1', [
        paperInput.id,
      ])
    ).rows[0].receipt_text,
    beforePaperDraftUpgrade,
  );
  const retainedPaper = await createPostgresPaperInitialPortfolio({
    connectionString: paperPortfolioUrl(databases[4]),
    environment: 'test',
  });
  try {
    const retained = await retainedPaper.read(paperInput.owner, {
      signal: new AbortController().signal,
      deadline: Date.now() + 2500,
    });
    assert.deepEqual(retained.configuration, legacyPaperReceipt);
    assert.deepEqual(retained.funding, fundingReceipt);
    assert.deepEqual(retained.state.balances, initialSource.state.balances);
  } finally {
    await retainedPaper.close();
  }
  assert.equal(
    (
      await paperUpgrade.query(
        'SELECT count(*)::int n FROM public.ledger_entry WHERE "transactionId"=$1',
        [initialFunding.id],
      )
    ).rows[0].n,
    2,
  );
  assert.equal(
    (
      await paperUpgrade.query(
        'SELECT count(*)::int n FROM ctp_portfolio.book WHERE "accountId"=$1',
        [paperInput.owner.accountId],
      )
    ).rows[0].n,
    0,
  );
  // Published-40 populated upgrade retains the original conserved seed and
  // initial-only guard. New checkpoint authority is isolated and adds no money.
  const beforePaperBookUpgrade = (
    await paperUpgrade.query('SELECT receipt_text FROM ctp_paper.initial_funding WHERE id=$1', [
      initialFunding.id,
    ])
  ).rows[0].receipt_text;
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[40]),
    path.join(paperMigrations, expectedMigrations[40]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await migrate(databases[4], paperConfig, true);
  const { createPostgresPaperPortfolioBootstrap } =
    await import('../packages/paper-engine/dist/portfolio.js');
  const upgradedBook = await createPostgresPaperPortfolioBootstrap({
    connectionString: paperBookUrl(databases[4]),
    environment: 'test',
  });
  // BEGIN BOOK UPGRADE RECOVERY STATE
  const paperBookUpgradeEvidence = [];
  outcome.paperBookUpgradeEvidence = paperBookUpgradeEvidence;
  const bookUpgradeIo = () => ({
    signal: new AbortController().signal,
    deadline: Date.now() + 2500,
  });
  const recordBookUpgrade = (event) => {
    assert.ok(paperBookUpgradeEvidence.length < 9);
    paperBookUpgradeEvidence.push(event);
  };
  const verifyOriginalBook = (receipt) => {
    assert.equal(receipt.kind, 'INITIAL_BOOK');
    assert.equal(receipt.bookId, initialFunding.id);
    assert.equal(receipt.revision, '1');
    assert.deepEqual(receipt.configuration, initialSource.configuration);
    assert.deepEqual(receipt.funding, initialSource.funding);
    assert.deepEqual(receipt.state.balances, initialSource.state.balances);
  };
  // END BOOK UPGRADE RECOVERY STATE
  try {
    await assert.rejects(
      upgradedBook.read(paperInput.owner, {
        signal: new AbortController().signal,
        deadline: Date.now() + 2500,
      }),
      /PAPER_BOOK_MISSING/,
    );
    // BEGIN BOOK UPGRADE RECOVERY INITIALIZE
    const initialBook = await bookUpgradeFixtureOperation({
      stage: 'INITIALIZE',
      port: upgradedBook,
      owner: paperInput.owner,
      io: bookUpgradeIo,
      verify: verifyOriginalBook,
      record: recordBookUpgrade,
    });
    // END BOOK UPGRADE RECOVERY INITIALIZE
    assert.equal(initialBook.bookId, initialFunding.id);
    assert.equal(initialBook.revision, '1');
    assert.deepEqual(initialBook.state.balances, initialSource.state.balances);
    assert.deepEqual(
      // BEGIN BOOK UPGRADE RECOVERY REPLAY
      await bookUpgradeFixtureOperation({
        stage: 'REPLAY',
        port: upgradedBook,
        owner: paperInput.owner,
        io: bookUpgradeIo,
        verify: (receipt) => {
          verifyOriginalBook(receipt);
          assert.deepEqual(receipt, initialBook);
        },
        record: recordBookUpgrade,
      }),
      // END BOOK UPGRADE RECOVERY REPLAY
      initialBook,
    );
    assert.deepEqual(
      // BEGIN BOOK UPGRADE RECOVERY READ
      await bookUpgradeFixtureOperation({
        stage: 'READ',
        port: upgradedBook,
        owner: paperInput.owner,
        io: bookUpgradeIo,
        verify: (receipt) => {
          verifyOriginalBook(receipt);
          assert.deepEqual(receipt, initialBook);
        },
        record: recordBookUpgrade,
      }),
      // END BOOK UPGRADE RECOVERY READ
      initialBook,
    );
  } finally {
    await upgradedBook.close();
  }
  // BEGIN BOOK UPGRADE RECOVERY VERIFY
  assert.deepEqual(
    paperBookUpgradeEvidence
      .filter((e) => ['ACKNOWLEDGED', 'RECOVERED_READ_ONLY'].includes(e.outcome))
      .map((e) => e.stage),
    ['INITIALIZE', 'REPLAY', 'READ'],
  );
  assert.ok(!paperBookUpgradeEvidence.some((e) => ['FAILED', 'UNRESOLVED'].includes(e.outcome)));
  // END BOOK UPGRADE RECOVERY VERIFY
  assert.equal(
    (
      await paperUpgrade.query('SELECT receipt_text FROM ctp_paper.initial_funding WHERE id=$1', [
        initialFunding.id,
      ])
    ).rows[0].receipt_text,
    beforePaperBookUpgrade,
  );
  assert.equal(
    (
      await paperUpgrade.query(
        'SELECT count(*)::int n FROM public.ledger_transaction WHERE "accountId"=$1',
        [paperInput.owner.accountId],
      )
    ).rows[0].n,
    1,
  );
  assert.equal(
    (
      await paperUpgrade.query(
        'SELECT count(*)::int n FROM public.ledger_entry WHERE "transactionId"=$1',
        [initialFunding.id],
      )
    ).rows[0].n,
    2,
  );
  for (const table of ['ctp_portfolio.book', 'ctp_portfolio.evidence', 'ctp_portfolio.outbox'])
    assert.equal(
      (
        await paperUpgrade.query('SELECT count(*)::int n FROM ' + table + ' WHERE "accountId"=$1', [
          paperInput.owner.accountId,
        ])
      ).rows[0].n,
      1,
    );
  // Genuine populated published-41 book survives additive capture-only 42.
  const { createPostgresPaperBookSource } =
    await import('../packages/paper-engine/dist/portfolio.js');
  await assert.rejects(
    createPostgresPaperBookSource({
      connectionString: paperBookSourceUrl(databases[4]),
      environment: 'test',
    }),
    /PAPER_BOOK_SOURCE_ROLE_UNSAFE/,
  );
  const retainedBookBefore42 = (
    await paperUpgrade.query(
      'SELECT id,revision::text,state,state_hash FROM ctp_portfolio.book WHERE "accountId"=$1',
      [paperInput.owner.accountId],
    )
  ).rows;
  const retainedOriginBefore42 = (
    await paperUpgrade.query('SELECT receipt_text FROM ctp_paper.book_origin WHERE account_id=$1', [
      paperInput.owner.accountId,
    ])
  ).rows;
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[41]),
    path.join(paperMigrations, expectedMigrations[41]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await migrate(databases[4], paperConfig, true);
  const upgradedBookSource = await createPostgresPaperBookSource({
    connectionString: paperBookSourceUrl(databases[4]),
    environment: 'test',
  });
  try {
    const source = await upgradedBookSource.read(paperInput.owner, {
      signal: new AbortController().signal,
      deadline: Date.now() + 2500,
    });
    assert.equal(source.kind, 'PAPER_BOOK_SOURCE');
    assert.equal(source.bookId, initialFunding.id);
    assert.equal(source.revision, '1');
    assert.deepEqual(source.state.balances, initialSource.state.balances);
    assert.deepEqual(source.drafts, []);
    assert.equal(source.state.snapshotAt, source.origin.createdAt);
    assert.ok(source.asOf >= source.origin.createdAt);
    assert.deepEqual(
      (
        await paperUpgrade.query(
          'SELECT id,revision::text,state,state_hash FROM ctp_portfolio.book WHERE "accountId"=$1',
          [paperInput.owner.accountId],
        )
      ).rows,
      retainedBookBefore42,
    );
    assert.deepEqual(
      (
        await paperUpgrade.query(
          'SELECT receipt_text FROM ctp_paper.book_origin WHERE account_id=$1',
          [paperInput.owner.accountId],
        )
      ).rows,
      retainedOriginBefore42,
    );
    assert.equal(
      (
        await paperUpgrade.query(
          'SELECT count(*)::int n FROM public.ledger_transaction WHERE "accountId"=$1',
          [paperInput.owner.accountId],
        )
      ).rows[0].n,
      1,
    );
    assert.equal(
      (
        await paperUpgrade.query(
          'SELECT count(*)::int n FROM public.ledger_entry WHERE "transactionId"=$1',
          [initialFunding.id],
        )
      ).rows[0].n,
      2,
    );
  } finally {
    await upgradedBookSource.close();
  }

  // Genuine populated published-42 source remains unchanged by capture-only 43.
  const { createPostgresPaperRiskPortfolioSource } =
    await import('../packages/paper-engine/dist/portfolio.js');
  await assert.rejects(
    createPostgresPaperRiskPortfolioSource({
      connectionString: paperRiskPortfolioUrl(databases[4]),
      environment: 'test',
    }),
    /PAPER_RISK_PORTFOLIO_ROLE_UNSAFE/,
  );
  const bookBefore43 = (
    await paperUpgrade.query(
      'SELECT id,revision::text,state,state_hash FROM ctp_portfolio.book WHERE "accountId"=$1',
      [paperInput.owner.accountId],
    )
  ).rows;
  const originBefore43 = (
    await paperUpgrade.query('SELECT receipt_text FROM ctp_paper.book_origin WHERE account_id=$1', [
      paperInput.owner.accountId,
    ])
  ).rows;
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[42]),
    path.join(paperMigrations, expectedMigrations[42]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await migrate(databases[4], paperConfig, true);
  const inventory = await createPostgresPaperRiskPortfolioSource({
    connectionString: paperRiskPortfolioUrl(databases[4]),
    environment: 'test',
  });
  try {
    const r = await inventory.read(paperInput.owner, {
      signal: new AbortController().signal,
      deadline: Date.now() + 2500,
    });
    assert.equal(r.kind, 'PAPER_RISK_PORTFOLIO_SOURCE');
    assert.deepEqual(r.accountIds, [paperInput.owner.accountId]);
    assert.equal(r.accounts.length, 1);
    assert.deepEqual(r.accounts[0].state.balances, initialSource.state.balances);
    assert.deepEqual(
      (
        await paperUpgrade.query(
          'SELECT id,revision::text,state,state_hash FROM ctp_portfolio.book WHERE "accountId"=$1',
          [paperInput.owner.accountId],
        )
      ).rows,
      bookBefore43,
    );
    assert.deepEqual(
      (
        await paperUpgrade.query(
          'SELECT receipt_text FROM ctp_paper.book_origin WHERE account_id=$1',
          [paperInput.owner.accountId],
        )
      ).rows,
      originBefore43,
    );
    assert.equal(
      (
        await paperUpgrade.query(
          'SELECT count(*)::int n FROM public.ledger_transaction WHERE "accountId"=$1',
          [paperInput.owner.accountId],
        )
      ).rows[0].n,
      1,
    );
    assert.equal(
      (
        await paperUpgrade.query(
          'SELECT count(*)::int n FROM public.ledger_entry WHERE "transactionId"=$1',
          [initialFunding.id],
        )
      ).rows[0].n,
      2,
    );
  } finally {
    await inventory.close();
  }

  // Populated published-43 -> additive 44: original quote seed/book/draft.
  const { createPostgresPaperRiskValuationSource } =
    await import('../packages/paper-engine/dist/portfolio.js');
  await assert.rejects(
    createPostgresPaperRiskValuationSource({
      connectionString: paperRiskValuationUrl(databases[4]),
      environment: 'test',
    }),
    /PAPER_RISK_VALUATION_ROLE_UNSAFE/,
  );
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[43]),
    path.join(paperMigrations, expectedMigrations[43]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await migrate(databases[4], paperConfig, true);
  const valuationSource = await createPostgresPaperRiskValuationSource({
    connectionString: paperRiskValuationUrl(databases[4]),
    environment: 'test',
  });
  try {
    const r = await valuationSource.read(paperInput.owner, {
      signal: new AbortController().signal,
      deadline: Date.now() + 2500,
    });
    assert.equal(r.kind, 'PAPER_RISK_VALUATION_SOURCE');
    assert.equal(r.valuation.equity, '1000');
    assert.deepEqual(r.markets, []);
    assert.equal(
      r.inventory.accounts[0].state.snapshotAt,
      JSON.parse(bookBefore43[0].state).snapshotAt,
    );
    assert.deepEqual(
      (
        await paperUpgrade.query(
          'SELECT id,revision::text,state,state_hash FROM ctp_portfolio.book WHERE "accountId"=$1',
          [paperInput.owner.accountId],
        )
      ).rows,
      bookBefore43,
    );
    assert.deepEqual(
      (
        await paperUpgrade.query(
          'SELECT receipt_text FROM ctp_paper.book_origin WHERE account_id=$1',
          [paperInput.owner.accountId],
        )
      ).rows,
      originBefore43,
    );
    assert.equal(
      (
        await paperUpgrade.query(
          'SELECT count(*)::int n FROM public.ledger_transaction WHERE "accountId"=$1',
          [paperInput.owner.accountId],
        )
      ).rows[0].n,
      1,
    );
    assert.equal(
      (
        await paperUpgrade.query(
          'SELECT count(*)::int n FROM public.ledger_entry WHERE "transactionId"=$1',
          [initialFunding.id],
        )
      ).rows[0].n,
      2,
    );
  } finally {
    await valuationSource.close();
  }
  // Populated published-44 -> additive 45: original quote seed/book/draft.
  const { createPostgresPaperRiskLossSource } =
    await import('../packages/paper-engine/dist/portfolio.js');
  await assert.rejects(
    createPostgresPaperRiskLossSource({
      connectionString: paperRiskLossUrl(databases[4]),
      environment: 'test',
    }),
    /PAPER_RISK_LOSS_ROLE_UNSAFE/,
  );
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[44]),
    path.join(paperMigrations, expectedMigrations[44]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await migrate(databases[4], paperConfig, true);
  const lossSource = await createPostgresPaperRiskLossSource({
    connectionString: paperRiskLossUrl(databases[4]),
    environment: 'test',
  });
  try {
    const r = await lossSource.read(paperInput.owner, {
      signal: new AbortController().signal,
      deadline: Date.now() + 2500,
    });
    assert.equal(r.kind, 'PAPER_RISK_LOSS_SOURCE');
    assert.equal(r.actualEquity, '1000');
    assert.equal(
      r.inventory.accounts[0].state.snapshotAt,
      JSON.parse(bookBefore43[0].state).snapshotAt,
    );
    assert.deepEqual(
      (
        await paperUpgrade.query(
          'SELECT id,revision::text,state,state_hash FROM ctp_portfolio.book WHERE "accountId"=$1',
          [paperInput.owner.accountId],
        )
      ).rows,
      bookBefore43,
    );
    assert.deepEqual(
      (
        await paperUpgrade.query(
          'SELECT receipt_text FROM ctp_paper.book_origin WHERE account_id=$1',
          [paperInput.owner.accountId],
        )
      ).rows,
      originBefore43,
    );
    assert.equal(
      (
        await paperUpgrade.query(
          'SELECT count(*)::int n FROM public.ledger_transaction WHERE "accountId"=$1',
          [paperInput.owner.accountId],
        )
      ).rows[0].n,
      1,
    );
    assert.equal(
      (
        await paperUpgrade.query(
          'SELECT count(*)::int n FROM public.ledger_entry WHERE "transactionId"=$1',
          [initialFunding.id],
        )
      ).rows[0].n,
      2,
    );
  } finally {
    await lossSource.close();
  }
  // Populated published-45 -> additive 46 retains the original seed/book/draft.
  // Earlier upgrades only checked a missing idempotency key. Provision an
  // actual common draft under published 45; never infer it from an empty lookup.
  const retainedDraftBinding = {
    ...paperInput.owner,
    connectionId: null,
    externalAccountId: `paper:${paperInput.owner.accountId}`,
    profile: {
      ...paperInput.source,
      accountMode: 'SIMULATED',
      endpointProfileId: 'paper-spot-v1',
      profileVersion: paperInput.model.version,
    },
  };
  const retainedInstrument = randomUUID(),
    retainedRule = randomUUID(),
    retainedAt = Date.now();
  const retainedRules = {
    ...registryRecord.rules,
    scope: paperInput.source,
    version: 'paper-upgrade-source-v1',
    effectiveAt: retainedAt - 1000,
    expiresAt: retainedAt + 60000,
  };
  await paperUpgrade.query(
    "INSERT INTO public.instrument(id,exchange,market,mode,\"exchangeSymbol\",\"baseAsset\",\"quoteAsset\",active,\"updatedAt\") VALUES($1,'BINANCE','SPOT','LIVE',$2,'BTC','USDT',true,now())",
    [retainedInstrument, 'PAPER-UPGRADE-' + retainedInstrument],
  );
  await paperUpgrade.query(
    'INSERT INTO public.instrument_rule_version(id,"instrumentId",version,"isCurrent","effectiveAt","fetchedAt","sourceHash","priceTick","quantityStep","minQuantity","maxQuantity","minNotional",rules) VALUES($1,$2,1,true,$3,now(),$4,$5,$6,$7,$8,$9,$10::jsonb)',
    [
      retainedRule,
      retainedInstrument,
      new Date(retainedRules.effectiveAt),
      Buffer.alloc(32, 1),
      retainedRules.tickSize,
      retainedRules.stepSize,
      retainedRules.minQuantity,
      retainedRules.maxQuantity,
      retainedRules.minNotional,
      JSON.stringify(retainedRules),
    ],
  );
  const retainedDraft = {
    key: 'published-45-real-draft',
    dbInstrumentId: retainedInstrument,
    dbRuleId: retainedRule,
    positionSide: 'NET',
    bucket: 'CROSS',
    order: {
      instrumentId: 'BTCUSDT',
      ruleVersion: retainedRules.version,
      side: 'BUY',
      type: 'LIMIT',
      size: { kind: 'BASE_QUANTITY', asset: 'BTC', value: '1' },
      limitPrice: '10',
      timeInForce: 'GTC',
      trigger: null,
      reduceOnly: false,
    },
  };
  const retainedOrders = await createPostgresOrderStore({
    connectionString: dbUrl(databases[4], false, false, false, false, false, true),
    environment: 'test',
  });
  let retainedOrder;
  try {
    retainedOrder = await retainedOrders.create(retainedDraftBinding, retainedDraft, policyIo());
    assert.equal(retainedOrder.command.clientOrderId, '1');
  } finally {
    await retainedOrders.close();
  }
  const { createPostgresPaperOrderRiskSource } =
    await import('../packages/paper-engine/dist/portfolio.js');
  await assert.rejects(
    createPostgresPaperOrderRiskSource({
      connectionString: paperOrderRiskUrl(databases[4]),
      environment: 'test',
    }),
    /PAPER_ORDER_RISK_ROLE_UNSAFE/,
  );
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[45]),
    path.join(paperMigrations, expectedMigrations[45]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await migrate(databases[4], paperConfig, true);
  const orderRiskUpgrade = await createPostgresPaperOrderRiskSource({
    connectionString: paperOrderRiskUrl(databases[4]),
    environment: 'test',
  });
  try {
    const replayOrders = await createPostgresOrderStore({
      connectionString: dbUrl(databases[4], false, false, false, false, false, true),
      environment: 'test',
    });
    try {
      assert.deepEqual(
        await replayOrders.findCreate(retainedDraftBinding, retainedDraft, policyIo()),
        retainedOrder,
      );
    } finally {
      await replayOrders.close();
    }
    // This populated historical fixture deliberately has no market heads. A
    // new source must reject missing evidence without renewing the original seed.
    await assert.rejects(
      orderRiskUpgrade.read(
        { owner: paperInput.owner, intentId: retainedOrder.intentId },
        { signal: new AbortController().signal, deadline: Date.now() + 2500 },
      ),
      /PAPER_ORDER_RISK_MARKET/,
    );
    assert.deepEqual(
      (
        await paperUpgrade.query(
          'SELECT id,revision::text,state,state_hash FROM ctp_portfolio.book WHERE "accountId"=$1',
          [paperInput.owner.accountId],
        )
      ).rows,
      bookBefore43,
    );
    assert.deepEqual(
      (
        await paperUpgrade.query(
          'SELECT receipt_text FROM ctp_paper.book_origin WHERE account_id=$1',
          [paperInput.owner.accountId],
        )
      ).rows,
      originBefore43,
    );
    assert.equal(
      (
        await paperUpgrade.query(
          'SELECT count(*)::int n FROM public.ledger_transaction WHERE "accountId"=$1',
          [paperInput.owner.accountId],
        )
      ).rows[0].n,
      1,
    );
    assert.equal(
      (
        await paperUpgrade.query(
          'SELECT count(*)::int n FROM public.ledger_entry WHERE "transactionId"=$1',
          [initialFunding.id],
        )
      ).rows[0].n,
      2,
    );
  } finally {
    await orderRiskUpgrade.close();
  }
  // Populated published-46 -> additive 47: retain the real immutable draft,
  // original funding/book, and the old RPC definition/authority unchanged.
  const originalOrderRiskDefinition = (
    await paperUpgrade.query(
      "SELECT pg_get_functiondef('ctp_paper.capture_order_risk(jsonb)'::regprocedure) definition",
    )
  ).rows[0].definition;
  const { createPostgresPaperRiskAuthoritySource } =
    await import('../packages/paper-engine/dist/risk.js');
  await assert.rejects(
    createPostgresPaperRiskAuthoritySource({
      connectionString: paperRiskAuthorityUrl(databases[4]),
      environment: 'test',
    }),
    /PAPER_RISK_AUTHORITY_ROLE_UNSAFE/,
  );
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[46]),
    path.join(paperMigrations, expectedMigrations[46]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await migrate(databases[4], paperConfig, true);
  assert.equal(
    (
      await paperUpgrade.query(
        "SELECT pg_get_functiondef('ctp_paper.capture_order_risk(jsonb)'::regprocedure) definition",
      )
    ).rows[0].definition,
    originalOrderRiskDefinition,
  );
  const authorityUpgrade = await createPostgresPaperRiskAuthoritySource({
    connectionString: paperRiskAuthorityUrl(databases[4]),
    environment: 'test',
  });
  try {
    // This populated fixture has deliberately no public market heads: source
    // composition cannot manufacture them or renew the original snapshot.
    await assert.rejects(
      authorityUpgrade.read(
        { owner: paperInput.owner, intentId: retainedOrder.intentId },
        {
          signal: new AbortController().signal,
          deadline: Date.now() + 2500,
        },
      ),
      /PAPER_RISK_AUTHORITY_MARKET/,
    );
    const retained = await createPostgresOrderStore({
      connectionString: dbUrl(databases[4], false, false, false, false, false, true),
      environment: 'test',
    });
    try {
      assert.deepEqual(
        await retained.findCreate(retainedDraftBinding, retainedDraft, policyIo()),
        retainedOrder,
      );
    } finally {
      await retained.close();
    }
    assert.deepEqual(
      (
        await paperUpgrade.query(
          'SELECT id,revision::text,state,state_hash FROM ctp_portfolio.book WHERE "accountId"=$1',
          [paperInput.owner.accountId],
        )
      ).rows,
      bookBefore43,
    );
    assert.deepEqual(
      (
        await paperUpgrade.query(
          'SELECT receipt_text FROM ctp_paper.book_origin WHERE account_id=$1',
          [paperInput.owner.accountId],
        )
      ).rows,
      originBefore43,
    );
    assert.equal(
      (
        await paperUpgrade.query(
          'SELECT count(*)::int n FROM public.ledger_transaction WHERE "accountId"=$1',
          [paperInput.owner.accountId],
        )
      ).rows[0].n,
      1,
    );
    assert.equal(
      (
        await paperUpgrade.query(
          'SELECT count(*)::int n FROM public.ledger_entry WHERE "transactionId"=$1',
          [initialFunding.id],
        )
      ).rows[0].n,
      2,
    );
  } finally {
    await authorityUpgrade.close();
  }
  // Published-47 -> additive 48 must preserve retained native/draft/book state.
  const beforeRuntimeAuthority = (
    await paperUpgrade.query(
      "SELECT pg_get_functiondef('ctp_paper.capture_risk_authority(jsonb)'::regprocedure) definition",
    )
  ).rows[0].definition;
  const { createPostgresPaperRuntimeObservations, createPostgresPaperRuntimeSource } =
    await import('../packages/paper-engine/dist/runtime.js');
  await assert.rejects(
    createPostgresPaperRuntimeObservations({
      connectionString: paperRuntimeObserverUrl(databases[4]),
      environment: 'test',
    }),
    /PAPER_RUNTIME_ROLE_UNSAFE/,
  );
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[47]),
    path.join(paperMigrations, expectedMigrations[47]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await migrate(databases[4], paperConfig, true);
  assert.equal(
    (
      await paperUpgrade.query(
        "SELECT pg_get_functiondef('ctp_paper.capture_risk_authority(jsonb)'::regprocedure) definition",
      )
    ).rows[0].definition,
    beforeRuntimeAuthority,
  );
  const runtimeObserverUpgrade = await createPostgresPaperRuntimeObservations({
    connectionString: paperRuntimeObserverUrl(databases[4]),
    environment: 'test',
  });
  const runtimeReaderUpgrade = await createPostgresPaperRuntimeSource({
    connectionString: paperRuntimeReaderUrl(databases[4]),
    environment: 'test',
  });
  try {
    assert.equal(await runtimeObserverUpgrade.head(paperInput.owner, policyIo()), null);
    assert.equal(
      (await runtimeObserverUpgrade.context(paperInput.owner, policyIo())).configuration
        .configuration.id,
      paperInput.id,
    );
    await assert.rejects(
      runtimeReaderUpgrade.read(paperInput.owner, policyIo()),
      /PAPER_RUNTIME_MISSING/,
    );
    assert.deepEqual(
      (
        await paperUpgrade.query(
          'SELECT id,revision::text,state,state_hash FROM ctp_portfolio.book WHERE "accountId"=$1',
          [paperInput.owner.accountId],
        )
      ).rows,
      bookBefore43,
    );
    assert.deepEqual(
      (
        await paperUpgrade.query(
          'SELECT receipt_text FROM ctp_paper.book_origin WHERE account_id=$1',
          [paperInput.owner.accountId],
        )
      ).rows,
      originBefore43,
    );
    const retained = await createPostgresOrderStore({
      connectionString: dbUrl(databases[4], false, false, false, false, false, true),
      environment: 'test',
    });
    try {
      assert.deepEqual(
        await retained.findCreate(retainedDraftBinding, retainedDraft, policyIo()),
        retainedOrder,
      );
    } finally {
      await retained.close();
    }
  } finally {
    await runtimeObserverUpgrade.close();
    await runtimeReaderUpgrade.close();
  }
  // Published-48 -> additive49 retains every old ctp function definition and
  // populated private/public table row. No financial migration or data rewrite.
  const contextObservationWriter = await createPostgresPaperRuntimeObservations({
    connectionString: paperRuntimeObserverUrl(databases[4]),
    environment: 'test',
  });
  let retainedContextReceipt;
  try {
    const ctx = await contextObservationWriter.context(paperInput.owner, policyIo());
    retainedContextReceipt = await contextObservationWriter.publish(
      {
        id: randomUUID(),
        expectedRevision: '0',
        observation: {
          owner: paperInput.owner,
          configurationId: paperInput.id,
          configurationHash: ctx.configurationHash,
          permissionEpoch: ctx.current.permissionEpoch,
          userSessionEpoch: ctx.current.userSessionEpoch,
          accountVersion: ctx.current.accountVersion,
          health: Object.fromEntries(
            [
              'database',
              'limiter',
              'authentication',
              'publicMarket',
              'executor',
              'clock',
              'latency',
              'rejectRate',
              'maintenance',
            ].map((key) => [
              key,
              { sourceId: key + ':upgrade-fixture:v1', asOf: Date.now(), status: 'UNKNOWN' },
            ]),
          ),
        },
      },
      policyIo(),
    );
  } finally {
    await contextObservationWriter.close();
  }
  const contextBeforeFunctions = (
    await paperUpgrade.query(`SELECT n.nspname,p.proname,oidvectortypes(p.proargtypes) args,pg_get_functiondef(p.oid) definition
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE left(n.nspname,4)='ctp_' ORDER BY n.nspname,p.proname,args`)
  ).rows;
  const retainedTables = [
    'public.ledger_transaction',
    'public.ledger_entry',
    'public.order_intent',
    'public.order_event',
    'public.exchange_account',
    'ctp_execution.command',
    'ctp_portfolio.book',
    'ctp_paper.book_origin',
    'ctp_paper.configuration',
    'ctp_paper.initial_funding',
    'ctp_paper.funding_seal',
    'ctp_paper.configuration_seal',
    'ctp_paper.book_origin_seal',
    'ctp_paper.runtime_observation',
    'ctp_paper.runtime_observation_seal',
    'ctp_paper.runtime_observation_head',
  ];
  const captureRetained = async () =>
    Promise.all(
      retainedTables.map(async (table) => ({
        table,
        rows: (
          await paperUpgrade.query(
            `SELECT to_jsonb(t) row FROM ${table} t ORDER BY to_jsonb(t)::text`,
          )
        ).rows,
      })),
    );
  const retainedBeforeContext = await captureRetained();
  const { createPostgresPaperRiskContextSource } =
    await import('../packages/paper-engine/dist/risk.js');
  await assert.rejects(
    createPostgresPaperRiskContextSource({
      connectionString: paperRiskContextUrl(databases[4]),
      environment: 'test',
    }),
    /PAPER_RISK_CONTEXT_ROLE_UNSAFE/,
  );
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[48]),
    path.join(paperMigrations, expectedMigrations[48]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await migrate(databases[4], paperConfig, true);
  const contextAfterFunctions = (
    await paperUpgrade.query(`SELECT n.nspname,p.proname,oidvectortypes(p.proargtypes) args,pg_get_functiondef(p.oid) definition
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE left(n.nspname,4)='ctp_' ORDER BY n.nspname,p.proname,args`)
  ).rows;
  for (const prior of contextBeforeFunctions)
    assert.deepEqual(
      contextAfterFunctions.find(
        (f) => f.nspname === prior.nspname && f.proname === prior.proname && f.args === prior.args,
      ),
      prior,
    );
  assert.deepEqual(await captureRetained(), retainedBeforeContext);
  assert.ok(
    retainedBeforeContext
      .filter((t) => t.table.startsWith('ctp_paper.runtime_'))
      .every((t) => t.rows.length === 1),
  );
  const preservedRuntimeWriter = await createPostgresPaperRuntimeObservations({
    connectionString: paperRuntimeObserverUrl(databases[4]),
    environment: 'test',
  });
  try {
    assert.deepEqual(await preservedRuntimeWriter.head(paperInput.owner, policyIo()), {
      ...retainedContextReceipt,
      replayed: true,
    });
  } finally {
    await preservedRuntimeWriter.close();
  }
  const contextUpgrade = await createPostgresPaperRiskContextSource({
    connectionString: paperRiskContextUrl(databases[4]),
    environment: 'test',
  });
  try {
    await assert.rejects(
      contextUpgrade.read(
        { owner: paperInput.owner, intentId: retainedOrder.intentId },
        policyIo(),
      ),
      /PAPER_RISK_CONTEXT_(MISSING|STALE|MARKET)/,
    );
  } finally {
    await contextUpgrade.close();
  }
  // Published-49 -> additive50: preserve all 173 prior functions and populated
  // original ledger/order/book/configuration/funding/runtime rows, twice applied.
  const tenantBeforeFunctions = (
    await paperUpgrade.query(`SELECT n.nspname,p.proname,oidvectortypes(p.proargtypes) args,pg_get_functiondef(p.oid) definition
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE left(n.nspname,4)='ctp_' ORDER BY n.nspname,p.proname,args`)
  ).rows;
  assert.equal(tenantBeforeFunctions.length, 173);
  const retainedBeforeTenant = await captureRetained();
  const { createPostgresPaperTenantRiskContextSource } =
    await import('../packages/paper-engine/dist/risk.js');
  await assert.rejects(
    createPostgresPaperTenantRiskContextSource({
      connectionString: paperTenantRiskContextUrl(databases[4]),
      environment: 'test',
    }),
    /PAPER_TENANT_RISK_CONTEXT_ROLE_UNSAFE/,
  );
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[49]),
    path.join(paperMigrations, expectedMigrations[49]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await migrate(databases[4], paperConfig, true);
  const tenantAfterFunctions = (
    await paperUpgrade.query(`SELECT n.nspname,p.proname,oidvectortypes(p.proargtypes) args,pg_get_functiondef(p.oid) definition
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE left(n.nspname,4)='ctp_' ORDER BY n.nspname,p.proname,args`)
  ).rows;
  assert.equal(tenantAfterFunctions.length, 176);
  for (const prior of tenantBeforeFunctions)
    assert.deepEqual(
      tenantAfterFunctions.find(
        (f) => f.nspname === prior.nspname && f.proname === prior.proname && f.args === prior.args,
      ),
      prior,
    );
  assert.deepEqual(await captureRetained(), retainedBeforeTenant);
  const tenantUpgrade = await createPostgresPaperTenantRiskContextSource({
    connectionString: paperTenantRiskContextUrl(databases[4]),
    environment: 'test',
  });
  try {
    await assert.rejects(
      tenantUpgrade.read({ owner: paperInput.owner, intentId: retainedOrder.intentId }, policyIo()),
      /PAPER_TENANT_RISK_CONTEXT_(MISSING|STALE|MARKET)/,
    );
  } finally {
    await tenantUpgrade.close();
  }
  const retainedInitialGuard = await createPostgresPaperInitialPortfolio({
    connectionString: paperPortfolioUrl(databases[4]),
    environment: 'test',
  });
  try {
    await assert.rejects(
      retainedInitialGuard.read(paperInput.owner, {
        signal: new AbortController().signal,
        deadline: Date.now() + 2500,
      }),
      /PAPER_PORTFOLIO_INCOMPLETE/,
    );
  } finally {
    await retainedInitialGuard.close();
  }
  // Published50 -> additive51 must retain existing scalar PAPER data without
  // guessing cash vectors. Quarantine is durable, read-only and never credit.
  const { createPaperReservationFixture } =
    await import('../packages/database/test/fixtures/paper-reservation.ts');
  const vectorOwnerPool = connect(dbUrl(databases[4], false, true)),
    vectorOwner = await vectorOwnerPool.connect();
  try {
    assert.deepEqual(
      (
        await vectorOwner.query(
          'SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user',
        )
      ).rows,
      [{ rolsuper: false, rolbypassrls: false }],
    );
    await vectorOwner.query('BEGIN');
    const legacyVector = await createPaperReservationFixture(vectorOwner),
      legacyBudget = randomUUID();
    await vectorOwner.query(
      `INSERT INTO public.risk_budget(id,"tenantId","accountId","profileId",mode,scope,"scopeKey",asset,"windowStart","windowEnd","limitAmount","updatedAt") VALUES($1,$2,$3::uuid,$4,'PAPER','ACCOUNT',$3::text,'USDT',now(),now()+interval '1 day',1000,now())`,
      [legacyBudget, legacyVector.tenant, legacyVector.account, legacyVector.profile],
    );
    await vectorOwner.query(
      `INSERT INTO public.risk_reservation(id,"tenantId","decisionId","intentId","accountId",mode,"budgetId",asset,amount,"expiresAt","updatedAt") VALUES($1,$2,$3,$4,$5,'PAPER',$6,'USDT',100,now()+interval '1 hour',now())`,
      [
        legacyVector.reservation,
        legacyVector.tenant,
        legacyVector.decision,
        legacyVector.intent,
        legacyVector.account,
        legacyBudget,
      ],
    );
    // A distinct same-tenant account/intent must also be blocked while any
    // unknown legacy liability remains; no account-local zero exposure guess.
    const blocked = {
      account: randomUUID(),
      state: randomUUID(),
      intent: randomUUID(),
      decision: randomUUID(),
      reservation: randomUUID(),
    };
    await vectorOwner.query(
      `INSERT INTO public.exchange_account(id,"tenantId",exchange,mode,"externalAccountId",region,"accountMode","clientIdEpoch","updatedAt") VALUES($1::uuid,$2,'BINANCE','PAPER',$1::text,'global','SIMULATED','legacy-quarantine',now())`,
      [blocked.account, legacyVector.tenant],
    );
    await vectorOwner.query(
      `INSERT INTO public.account_state_version(id,"tenantId","accountId",mode,version,"sourceCursor","sourceAt","receivedAt","reconciliationEpoch","stateHash") VALUES($1,$2,$3,'PAPER',0,'legacy-quarantine',now(),now(),0,$4)`,
      [blocked.state, legacyVector.tenant, blocked.account, Buffer.alloc(32, 9)],
    );
    await vectorOwner.query(
      `INSERT INTO public.order_intent(id,"tenantId","accountId",mode,"instrumentId","ruleVersionId",origin,destination,operation,"idempotencyKey","commandHash",side,"orderType","quantityAsset","priceAsset",quantity,"limitPrice") SELECT $1::uuid,"tenantId",$2::uuid,mode,"instrumentId","ruleVersionId",origin,destination,operation,$1::text,"commandHash",side,"orderType","quantityAsset","priceAsset",quantity,"limitPrice" FROM public.order_intent WHERE id=$3`,
      [blocked.intent, blocked.account, legacyVector.intent],
    );
    await vectorOwner.query(
      `INSERT INTO public.risk_decision(id,"tenantId","intentId","accountId",mode,"profileId","stateVersionId","ruleVersionId","capabilitySnapshotId",verdict,"policyVersion","commandHash","permissionEpoch","expiresAt") SELECT $1::uuid,"tenantId",$2::uuid,$3::uuid,mode,"profileId",$4::uuid,"ruleVersionId","capabilitySnapshotId",verdict,"policyVersion","commandHash","permissionEpoch","expiresAt" FROM public.risk_decision WHERE id=$5`,
      [blocked.decision, blocked.intent, blocked.account, blocked.state, legacyVector.decision],
    );
    await vectorOwner.query('COMMIT');
    const legacyBefore = (
      await paperUpgrade.query(
        'SELECT to_jsonb(r) row FROM public.risk_reservation r WHERE id=$1',
        [legacyVector.reservation],
      )
    ).rows;
    assert.equal(legacyBefore.length, 1);
    const vectorBefore = await captureRetained();
    const vectorBeforeFunctions = (
      await paperUpgrade.query(
        `SELECT n.nspname,p.proname,oidvectortypes(p.proargtypes) args,pg_get_functiondef(p.oid) definition FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE left(n.nspname,4)='ctp_' ORDER BY n.nspname,p.proname,args`,
      )
    ).rows;
    assert.equal(vectorBeforeFunctions.length, 176);
    await cp(
      path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[50]),
      path.join(paperMigrations, expectedMigrations[50]),
      { recursive: true },
    );
    await migrate(databases[4], paperConfig, true);
    await migrate(databases[4], paperConfig, true);
    const vectorAfterFunctions = (
      await paperUpgrade.query(
        `SELECT n.nspname,p.proname,oidvectortypes(p.proargtypes) args,pg_get_functiondef(p.oid) definition FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE left(n.nspname,4)='ctp_' ORDER BY n.nspname,p.proname,args`,
      )
    ).rows;
    assert.equal(vectorAfterFunctions.length, 178);
    for (const prior of vectorBeforeFunctions)
      assert.deepEqual(
        vectorAfterFunctions.find(
          (f) =>
            f.nspname === prior.nspname && f.proname === prior.proname && f.args === prior.args,
        ),
        prior,
      );
    assert.deepEqual(await captureRetained(), vectorBefore);
    assert.deepEqual(
      (
        await paperUpgrade.query(
          `SELECT to_jsonb(r)-'paperLegacy'-'vectorSize' row FROM public.risk_reservation r WHERE id=$1`,
          [legacyVector.reservation],
        )
      ).rows,
      legacyBefore,
    );
    assert.deepEqual(
      (
        await paperUpgrade.query(
          `SELECT "paperLegacy","vectorSize" FROM public.risk_reservation WHERE id=$1`,
          [legacyVector.reservation],
        )
      ).rows,
      [{ paperLegacy: true, vectorSize: null }],
    );
    assert.deepEqual(
      (
        await paperUpgrade.query(
          `SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid='public.risk_reservation'::regclass`,
        )
      ).rows,
      [{ relrowsecurity: true, relforcerowsecurity: true }],
    );
    const denied = async (sql, params, message) => {
      await vectorOwner.query('BEGIN');
      await vectorOwner.query("SELECT set_config('app.tenant_id',$1,true)", [legacyVector.tenant]);
      try {
        await assert.rejects(
          (async () => {
            await vectorOwner.query(sql, params);
            await vectorOwner.query('SET CONSTRAINTS ALL IMMEDIATE');
          })(),
          (e) => e.code === '23514' && e.message === message,
        );
      } finally {
        await vectorOwner.query('ROLLBACK');
      }
    };
    await denied(
      'UPDATE public.risk_reservation SET amount=200 WHERE id=$1',
      [legacyVector.reservation],
      'PAPER_RESERVATION_IMMUTABLE',
    );
    await denied(
      'DELETE FROM public.risk_reservation WHERE id=$1',
      [legacyVector.reservation],
      'PAPER_RESERVATION_IMMUTABLE',
    );
    await denied(
      `INSERT INTO ctp_paper.reservation_debit(tenant_id,reservation_id,intent_id,account_id,mode,ordinal,asset,amount,hold_id) VALUES($1,$2,$3,$4,'PAPER',1,'BTC',1,$5)`,
      [
        legacyVector.tenant,
        legacyVector.reservation,
        legacyVector.intent,
        legacyVector.account,
        randomUUID(),
      ],
      'PAPER_RESERVATION_LEGACY_VECTOR_FORBIDDEN',
    );
    await denied(
      `INSERT INTO public.risk_reservation(id,"tenantId","decisionId","intentId","accountId",mode,"vectorSize","expiresAt","updatedAt") VALUES($1,$2,$3,$4,$5,'PAPER',1,now()+interval '1 hour',now())`,
      [blocked.reservation, legacyVector.tenant, blocked.decision, blocked.intent, blocked.account],
      'PAPER_RESERVATION_LEGACY_SCOPE',
    );
    assert.equal(
      (await paperUpgrade.query('SELECT count(*)::int n FROM ctp_paper.reservation_debit')).rows[0]
        .n,
      0,
    );
    assert.deepEqual(
      (
        await paperUpgrade.query(
          `SELECT to_jsonb(r)-'paperLegacy'-'vectorSize' row FROM public.risk_reservation r WHERE id=$1`,
          [legacyVector.reservation],
        )
      ).rows,
      legacyBefore,
    );
  } finally {
    try {
      await vectorOwner.query('ROLLBACK');
    } finally {
      vectorOwner.release();
      try {
        await vectorOwnerPool.end();
      } finally {
        pools.delete(vectorOwnerPool);
      }
    }
  }

  // Published51 -> additive52 retains exact original vectors and legacy quarantine.
  // No state is inferred/backfilled; these are owner-only storage fixtures, not approvals.
  const stateOwnerPool = connect(dbUrl(databases[4], false, true)),
    stateOwner = await stateOwnerPool.connect();
  try {
    assert.deepEqual(
      (
        await stateOwner.query(
          'SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user',
        )
      ).rows,
      [{ rolsuper: false, rolbypassrls: false }],
    );
    await stateOwner.query('BEGIN');
    const stateSeed = await createPaperReservationFixture(stateOwner);
    await stateOwner.query(
      `INSERT INTO public.risk_reservation(id,"tenantId","decisionId","intentId","accountId",mode,"vectorSize","expiresAt","updatedAt") VALUES($1,$2,$3,$4,$5,'PAPER',2,now()+interval '1 hour',now())`,
      [
        stateSeed.reservation,
        stateSeed.tenant,
        stateSeed.decision,
        stateSeed.intent,
        stateSeed.account,
      ],
    );
    for (const [ordinal, asset, amount] of [
      [1, 'BTC', '1.000000000000000001'],
      [2, 'USDT', '0.010000000000000001'],
    ])
      await stateOwner.query(
        `INSERT INTO ctp_paper.reservation_debit(tenant_id,reservation_id,intent_id,account_id,mode,ordinal,asset,amount,hold_id) VALUES($1,$2,$3,$4,'PAPER',$5,$6,$7::numeric,$8)`,
        [
          stateSeed.tenant,
          stateSeed.reservation,
          stateSeed.intent,
          stateSeed.account,
          ordinal,
          asset,
          amount,
          randomUUID(),
        ],
      );
    await stateOwner.query('COMMIT');
    const stateRows = async () => ({
      parents: (
        await paperUpgrade.query(
          'SELECT to_jsonb(r)::text raw FROM public.risk_reservation r ORDER BY id',
        )
      ).rows,
      debits: (
        await paperUpgrade.query(
          'SELECT to_jsonb(d)::text raw FROM ctp_paper.reservation_debit d ORDER BY tenant_id,reservation_id,ordinal',
        )
      ).rows,
    });
    const stateBefore = await stateRows(),
      applicationBeforeState = await captureRetained();
    const stateFunctions = async () =>
      (
        await paperUpgrade.query(
          `SELECT n.nspname,p.proname,oidvectortypes(p.proargtypes) args,pg_get_functiondef(p.oid) definition FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE left(n.nspname,4)='ctp_' ORDER BY n.nspname,p.proname,args`,
        )
      ).rows;
    const functionsBeforeState = await stateFunctions();
    assert.equal(functionsBeforeState.length, 178);
    await cp(
      path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[51]),
      path.join(paperMigrations, expectedMigrations[51]),
      { recursive: true },
    );
    await migrate(databases[4], paperConfig, true);
    await migrate(databases[4], paperConfig, true);
    const functionsAfterState = await stateFunctions();
    assert.equal(functionsAfterState.length, 180);
    for (const previous of functionsBeforeState)
      assert.deepEqual(
        functionsAfterState.find(
          (f) =>
            f.nspname === previous.nspname &&
            f.proname === previous.proname &&
            f.args === previous.args,
        ),
        previous,
      );
    assert.deepEqual(await stateRows(), stateBefore);
    assert.deepEqual(await captureRetained(), applicationBeforeState);
    assert.equal(
      (await paperUpgrade.query('SELECT count(*)::int n FROM ctp_paper.reservation_state_event'))
        .rows[0].n,
      0,
    );
    assert.deepEqual(
      (
        await paperUpgrade.query(
          `SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid='ctp_paper.reservation_state_event'::regclass`,
        )
      ).rows,
      [{ relrowsecurity: true, relforcerowsecurity: true }],
    );
    const legacyState = (
      await paperUpgrade.query(
        `SELECT "tenantId",id FROM public.risk_reservation WHERE "paperLegacy" ORDER BY id LIMIT 1`,
      )
    ).rows;
    assert.equal(legacyState.length, 1);
    await stateOwner.query('BEGIN');
    await stateOwner.query("SELECT set_config('app.tenant_id',$1,true)", [legacyState[0].tenantId]);
    await assert.rejects(
      stateOwner.query(
        `SELECT ctp_paper.append_reservation_state($1::uuid,$2::uuid,$3::uuid,0::bigint,'ACTIVE'::text,floor(extract(epoch FROM clock_timestamp())*1000)::bigint)`,
        [legacyState[0].tenantId, legacyState[0].id, randomUUID()],
      ),
      (e) => e.code === '23514' && e.message === 'PAPER_RESERVATION_STATE_SCOPE',
    );
    await stateOwner.query('ROLLBACK');
    await stateOwner.query('BEGIN');
    await stateOwner.query("SELECT set_config('app.tenant_id',$1,true)", [stateSeed.tenant]);
    const seedEvent = randomUUID();
    const seedStamp = (
      await stateOwner.query(
        `SELECT floor(extract(epoch FROM "createdAt")*1000)::text ms FROM public.risk_reservation WHERE id=$1`,
        [stateSeed.reservation],
      )
    ).rows[0].ms;
    const seedReceipt = (
      await stateOwner.query(
        `SELECT ctp_paper.append_reservation_state($1::uuid,$2::uuid,$3::uuid,0::bigint,'ACTIVE'::text,$4::bigint) receipt`,
        [stateSeed.tenant, stateSeed.reservation, seedEvent, seedStamp],
      )
    ).rows[0].receipt;
    assert.equal(seedReceipt.status, 'ACTIVE');
    assert.equal(seedReceipt.revision, '1');
    await stateOwner.query('COMMIT');
    await stateOwner.query('BEGIN');
    await stateOwner.query("SELECT set_config('app.tenant_id',$1,true)", [randomUUID()]);
    assert.equal(
      (
        await stateOwner.query(
          'SELECT count(*)::int n FROM ctp_paper.reservation_state_event WHERE tenant_id=$1',
          [stateSeed.tenant],
        )
      ).rows[0].n,
      0,
    );
    await stateOwner.query('COMMIT');
    assert.deepEqual(await stateRows(), stateBefore);
    assert.deepEqual(await captureRetained(), applicationBeforeState);
  } finally {
    try {
      await stateOwner.query('ROLLBACK');
    } finally {
      stateOwner.release();
      try {
        await stateOwnerPool.end();
      } finally {
        pools.delete(stateOwnerPool);
      }
    }
  }

  // Published52 -> additive53: exact populated rows/180 functions survive a
  // real Prisma deploy/redeploy under the same restricted DDL owner. This
  // includes original legacy/scalar/vector/journal evidence from above.
  const beforePaperAdmission = await capturePaperAdmissionUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[52]),
    path.join(paperMigrations, expectedMigrations[52]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperAdmissionUpgrade(paperUpgrade, beforePaperAdmission);

  // Exercise the original17 real admission contracts on published53 first.
  // Their actual issued vectors/holds/heads must survive additive54 unchanged.
  await run(
    process.execPath,
    [
      fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
      'run',
      '--config',
      'vitest.database.config.ts',
      'packages/database/test/paper-admission.integration.test.ts',
      '-t',
      '^paper-admission:',
      '--outputFile.json=test-results/paper-unknown-upgrade-before-tests.json',
    ],
    { env: paperAdmissionEnvironment(databases[4]), secrets, echo: true, timeoutMs: 90000 },
  );
  const beforeUnknownTests = JSON.parse(
    await readFile(
      new URL('../test-results/paper-unknown-upgrade-before-tests.json', import.meta.url),
      'utf8',
    ),
  );
  assert.equal(beforeUnknownTests.success, true);
  assert.equal(beforeUnknownTests.numPassedTests, 17);
  assert.equal(beforeUnknownTests.numFailedTests, 0);
  assert.equal(beforeUnknownTests.numPendingTests, 52); // Explicitly excluded 9 post54 + 7 post55 contracts only.
  const beforePaperUnknown = await capturePaperAdmissionUpgrade(paperUpgrade);
  assert.ok(
    beforePaperUnknown.rows.find((x) => x.name === '"ctp_paper"."admission_issuance"').rows.length >
      0,
  );
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[53]),
    path.join(paperMigrations, expectedMigrations[53]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperUnknownUpgrade(paperUpgrade, beforePaperUnknown);

  // Populate actual published54 ACTIVE and UNKNOWN authority before55, without
  // invoking any post55 factory or inferring a barrier from historical rows.
  // This is an explicitly filtered upgrade producer; the full33-case owner and
  // cohort invocations above/below must independently pass with zero skips.
  await run(
    process.execPath,
    [
      fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
      'run',
      '--config',
      'vitest.database.config.ts',
      'packages/database/test/paper-admission.integration.test.ts',
      '-t',
      '^paper-unknown: (durable quarantine|MISSING and a pre-aborted)',
      '--outputFile.json=test-results/paper-withdrawal-upgrade-before-tests.json',
    ],
    { env: paperAdmissionEnvironment(databases[4]), secrets, echo: true, timeoutMs: 90000 },
  );
  const beforeWithdrawalTests = JSON.parse(
    await readFile(
      new URL('../test-results/paper-withdrawal-upgrade-before-tests.json', import.meta.url),
      'utf8',
    ),
  );
  assert.equal(beforeWithdrawalTests.success, true);
  assert.equal(beforeWithdrawalTests.numPassedTests, 2);
  assert.equal(beforeWithdrawalTests.numFailedTests, 0);
  assert.equal(beforeWithdrawalTests.numPendingTests, 67);
  const beforePaperWithdrawal = await capturePaperAdmissionUpgrade(paperUpgrade);
  assert.ok(
    beforePaperWithdrawal.rows.find((x) => x.name === '"ctp_paper"."admission_unknown_event"').rows
      .length > 0,
  );
  assert.ok(
    beforePaperWithdrawal.rows.find((x) => x.name === '"ctp_paper"."admission_issuance"').rows
      .length > 1,
  );
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[54]),
    path.join(paperMigrations, expectedMigrations[54]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperWithdrawalUpgrade(paperUpgrade, beforePaperWithdrawal);
  // BEGIN PAPER RELEASE UPGRADE
  // The previous filtered producers additionally exclude the six post56 tests.
  // The full39-case owner/cohort suites have zero exclusions. Populate an actual
  // published55 barrier without invoking any post56 API before the additive deploy.
  await run(
    process.execPath,
    [
      fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
      'run',
      '--config',
      'vitest.database.config.ts',
      'packages/database/test/paper-admission.integration.test.ts',
      '-t',
      '^paper-withdrawal: irreversible NOT_SENT',
      '--outputFile.json=test-results/paper-release-upgrade-before-tests.json',
    ],
    { env: paperAdmissionEnvironment(databases[4]), secrets, echo: true, timeoutMs: 90000 },
  );
  const beforeReleaseTests = JSON.parse(
    await readFile(
      new URL('../test-results/paper-release-upgrade-before-tests.json', import.meta.url),
      'utf8',
    ),
  );
  assert.equal(beforeReleaseTests.success, true);
  assert.equal(beforeReleaseTests.numPassedTests, 1);
  assert.equal(beforeReleaseTests.numFailedTests, 0);
  assert.equal(beforeReleaseTests.numPendingTests, 68);
  const beforePaperRelease = await capturePaperAdmissionUpgrade(paperUpgrade);
  assert.ok(
    beforePaperRelease.rows.find((x) => x.name === '"ctp_paper"."withdrawal_barrier"').rows.length >
      0,
  );
  assert.ok(
    beforePaperRelease.rows.find((x) => x.name === '"ctp_paper"."admission_unknown_event"').rows
      .length > 0,
  );
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[55]),
    path.join(paperMigrations, expectedMigrations[55]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperWithdrawalReleaseUpgrade(paperUpgrade, beforePaperRelease);
  // END PAPER RELEASE UPGRADE
  // BEGIN PAPER CANCEL UPGRADE
  // The eight post57 contracts are excluded only by the existing earlier-schema
  // producers. Complete47-case owner/cohort suites have no exclusions.
  const cancellationUpgradeRuntime = connect(paperAdmissionUrl(databases[4]));
  await preparePaperUnsentCancellationUpgrade(paperUpgrade, cancellationUpgradeRuntime);
  const beforePaperCancellation = await capturePaperAdmissionUpgrade(paperUpgrade);
  assert.ok(
    beforePaperCancellation.rows.find((x) => x.name === '"ctp_paper"."withdrawal_release"').rows
      .length > 0,
  );
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[56]),
    path.join(paperMigrations, expectedMigrations[56]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperUnsentCancellationUpgrade(
    paperUpgrade,
    beforePaperCancellation,
    cancellationUpgradeRuntime,
  );
  await cancellationUpgradeRuntime.end();
  pools.delete(cancellationUpgradeRuntime);
  // END PAPER CANCEL UPGRADE
  // BEGIN PAPER EXECUTION SOURCE UPGRADE
  const beforePaperExecutionSource = await capturePaperAdmissionUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[57]),
    path.join(paperMigrations, expectedMigrations[57]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperExecutionSourceUpgrade(paperUpgrade, beforePaperExecutionSource);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperExecutionSourceUpgrade(paperUpgrade, beforePaperExecutionSource);
  // END PAPER EXECUTION SOURCE UPGRADE
  // BEGIN PAPER ATTEMPT JOURNAL UPGRADE
  const beforePaperAttemptJournal = await capturePaperAdmissionUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[58]),
    path.join(paperMigrations, expectedMigrations[58]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperAttemptJournalUpgrade(paperUpgrade, beforePaperAttemptJournal);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperAttemptJournalUpgrade(paperUpgrade, beforePaperAttemptJournal);
  // END PAPER ATTEMPT JOURNAL UPGRADE
  // BEGIN PAPER EXECUTION RISK UPGRADE
  const beforePaperExecutionRisk = await capturePaperAdmissionUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[59]),
    path.join(paperMigrations, expectedMigrations[59]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperExecutionRiskUpgrade(paperUpgrade, beforePaperExecutionRisk);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperExecutionRiskUpgrade(paperUpgrade, beforePaperExecutionRisk);
  // END PAPER EXECUTION RISK UPGRADE
  // BEGIN PAPER PREPARATION INVENTORY UPGRADE
  const beforePreparationInventory = await capturePaperAdmissionUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[60]),
    path.join(paperMigrations, expectedMigrations[60]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPreparationInventoryUpgrade(paperUpgrade, beforePreparationInventory);
  await migrate(databases[4], paperConfig, true);
  await verifyPreparationInventoryUpgrade(paperUpgrade, beforePreparationInventory);
  // END PAPER PREPARATION INVENTORY UPGRADE
  // BEGIN PAPER EXECUTION START UPGRADE
  const beforeExecutionStart = await capturePaperExecutionStartUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[61]),
    path.join(paperMigrations, expectedMigrations[61]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperExecutionStartUpgrade(paperUpgrade, beforeExecutionStart);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperExecutionStartUpgrade(paperUpgrade, beforeExecutionStart);
  // END PAPER EXECUTION START UPGRADE
  // BEGIN PAPER STARTED SOURCE UPGRADE
  const beforeStartedSource = await capturePaperExecutionStartUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[62]),
    path.join(paperMigrations, expectedMigrations[62]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperStartedSourceUpgrade(paperUpgrade, beforeStartedSource);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperStartedSourceUpgrade(paperUpgrade, beforeStartedSource);
  // END PAPER STARTED SOURCE UPGRADE
  // BEGIN PAPER STARTED RISK UPGRADE
  const beforeStartedRisk = await capturePaperExecutionStartUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[63]),
    path.join(paperMigrations, expectedMigrations[63]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperStartedRiskUpgrade(paperUpgrade, beforeStartedRisk);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperStartedRiskUpgrade(paperUpgrade, beforeStartedRisk);
  // END PAPER STARTED RISK UPGRADE
  // BEGIN PAPER EXECUTION COMMIT UPGRADE
  const beforeExecutionCommit = await capturePaperExecutionStartUpgrade(paperUpgrade);
  for (const index of [64, 65])
    await cp(
      path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[index]),
      path.join(paperMigrations, expectedMigrations[index]),
      { recursive: true },
    );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperExecutionCommitUpgrade(paperUpgrade, beforeExecutionCommit);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperExecutionCommitUpgrade(paperUpgrade, beforeExecutionCommit);
  // BEGIN PAPER EXECUTED VALUATION UPGRADE
  // END PAPER EXECUTION COMMIT UPGRADE
  // Seed a real published66 financial execution through the accepted writer.
  await run(
    process.execPath,
    [
      fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
      'run',
      '--config',
      'vitest.database.config.ts',
      'packages/database/test/paper-execution-commit.integration.test.ts',
      '-t',
      '^paper-executed-book: captures the real committed book and conserved ledger without another monetary effect$',
      '--outputFile.json=test-results/paper-executed-valuation-pre67-tests.json',
    ],
    { env: paperAdmissionEnvironment(databases[4]), secrets, echo: true, timeoutMs: 90000 },
  );
  const executedValuationSeed = JSON.parse(
    await readFile(
      new URL('../test-results/paper-executed-valuation-pre67-tests.json', import.meta.url),
      'utf8',
    ),
  );
  assert.equal(executedValuationSeed.success, true);
  assert.equal(executedValuationSeed.numPassedTests, 1);
  assert.equal(executedValuationSeed.numFailedTests, 0);
  // BEGIN PAPER HISTORICAL INVENTORY PRE67_PENDING
  // BEGIN PAPER CURRENT RISK PRE67_COUNT
  // BEGIN PAPER CURRENT ORDER RISK PRE67_COUNT
  assert.equal(executedValuationSeed.numPendingTests, 48);
  // END PAPER CURRENT ORDER RISK PRE67_COUNT
  // END PAPER CURRENT RISK PRE67_COUNT
  // END PAPER HISTORICAL INVENTORY PRE67_PENDING
  const beforeExecutedValuation = await capturePaperExecutionStartUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[66]),
    path.join(paperMigrations, expectedMigrations[66]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperExecutedValuationUpgrade(paperUpgrade, beforeExecutedValuation);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperExecutedValuationUpgrade(paperUpgrade, beforeExecutedValuation);
  const executedValuationCompiled = await verifyCompiledExecutedValuation(
    paperUpgrade,
    paperAdmissionEnvironment(databases[4]),
  );
  assert.equal(executedValuationCompiled.status, 'PASS');
  // BEGIN PAPER HISTORICAL INVENTORY UPGRADE
  // END PAPER EXECUTED VALUATION UPGRADE
  const beforeHistoricalInventory = await capturePaperExecutionStartUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[67]),
    path.join(paperMigrations, expectedMigrations[67]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperHistoricalInventoryUpgrade(paperUpgrade, beforeHistoricalInventory);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperHistoricalInventoryUpgrade(paperUpgrade, beforeHistoricalInventory);
  const historicalInventoryCompiled = await verifyCompiledHistoricalInventory(
    paperUpgrade,
    paperAdmissionEnvironment(databases[4]),
  );
  assert.equal(historicalInventoryCompiled.status, 'PASS');
  // END PAPER HISTORICAL INVENTORY UPGRADE
  // BEGIN PAPER CURRENT RISK UPGRADE
  const beforeCurrentRisk = await capturePaperExecutionStartUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[68]),
    path.join(paperMigrations, expectedMigrations[68]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperCurrentRiskUpgrade(paperUpgrade, beforeCurrentRisk);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperCurrentRiskUpgrade(paperUpgrade, beforeCurrentRisk);
  const currentRiskCompiled = await verifyCompiledCurrentRisk(
    paperUpgrade,
    paperAdmissionEnvironment(databases[4]),
  );
  assert.equal(currentRiskCompiled.status, 'PASS');
  // END PAPER CURRENT RISK UPGRADE
  // BEGIN PAPER CURRENT RISK MARKET UPGRADE
  const beforeCurrentRiskMarket = await capturePaperExecutionStartUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[69]),
    path.join(paperMigrations, expectedMigrations[69]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperCurrentRiskMarketUpgrade(paperUpgrade, beforeCurrentRiskMarket);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperCurrentRiskMarketUpgrade(paperUpgrade, beforeCurrentRiskMarket);
  const currentRiskMarketCompiled = await verifyCompiledCurrentRisk(
    paperUpgrade,
    paperAdmissionEnvironment(databases[4]),
  );
  assert.equal(currentRiskMarketCompiled.status, 'PASS');
  // END PAPER CURRENT RISK MARKET UPGRADE
  // BEGIN PAPER CURRENT ORDER RISK UPGRADE
  const beforeCurrentOrderRisk = await capturePaperExecutionStartUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[70]),
    path.join(paperMigrations, expectedMigrations[70]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperCurrentOrderRiskUpgrade(paperUpgrade, beforeCurrentOrderRisk);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperCurrentOrderRiskUpgrade(paperUpgrade, beforeCurrentOrderRisk);
  const currentOrderRiskCompiled = await verifyCompiledCurrentOrderRisk(
    paperUpgrade,
    paperAdmissionEnvironment(databases[4]),
  );
  assert.equal(currentOrderRiskCompiled.status, 'PASS');
  // END PAPER CURRENT ORDER RISK UPGRADE
  const beforePostexecution = await capturePaperExecutionStartUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[71]),
    path.join(paperMigrations, expectedMigrations[71]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperPostexecutionUpgrade(paperUpgrade, beforePostexecution);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperPostexecutionUpgrade(paperUpgrade, beforePostexecution);
  const postexecutionCompiled = await verifyCompiledPaperPostexecution(
    paperUpgrade,
    paperAdmissionEnvironment(databases[4]),
    async () => {
      const before = await capturePaperExecutionStartUpgrade(paperUpgrade);
      await cp(
        path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[72]),
        path.join(paperMigrations, expectedMigrations[72]),
        { recursive: true },
      );
      await migrate(databases[4], paperConfig, true);
      await verifyPaperPostexecutionBasisUpgrade(paperUpgrade, before);
      await migrate(databases[4], paperConfig, true);
      await verifyPaperPostexecutionBasisUpgrade(paperUpgrade, before);
    },
  );
  assert.equal(postexecutionCompiled.status, 'PASS');
  assert.equal(postexecutionCompiled.preparationBasis, 'PASS');
  const beforePostexecutionPrepared = await capturePaperExecutionStartUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[73]),
    path.join(paperMigrations, expectedMigrations[73]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperPostexecutionPreparedUpgrade(paperUpgrade, beforePostexecutionPrepared);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperPostexecutionPreparedUpgrade(paperUpgrade, beforePostexecutionPrepared);
  const postexecutionPreparedCompiled = await verifyCompiledPaperPostexecutionPreparedUpgrade(
    paperUpgrade,
    paperAdmissionEnvironment(databases[4]),
  );
  assert.equal(postexecutionPreparedCompiled.status, 'PASS');

  const startSeedReport = 'test-results/paper-postexecution-start-pre75-tests.json';
  await run(
    process.execPath,
    [
      fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
      'run',
      '--config',
      'vitest.postexecution-start.config.ts',
      '-t',
      '^phase13 successor upgrade seed retains a real PREPARED attempt on migration 74$',
      '--outputFile.json=' + startSeedReport,
    ],
    { env: paperAdmissionEnvironment(databases[4]), secrets, echo: true, timeoutMs: 90000 },
  );
  const startSeed = JSON.parse(await readFile(path.join(workspace, startSeedReport), 'utf8'));
  assert.equal(startSeed.success, true);
  assert.equal(startSeed.numPassedTests, 1);
  assert.equal(startSeed.numFailedTests, 0);
  assert.equal(startSeed.numPendingTests, 54);
  const beforePostexecutionStart = await capturePaperExecutionStartUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[74]),
    path.join(paperMigrations, expectedMigrations[74]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperPostexecutionStartUpgrade(paperUpgrade, beforePostexecutionStart);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperPostexecutionStartUpgrade(paperUpgrade, beforePostexecutionStart);
  const postexecutionStartCompiled = await verifyCompiledPaperPostexecutionStartUpgrade(
    paperUpgrade,
    paperAdmissionEnvironment(databases[4]),
  );
  assert.equal(postexecutionStartCompiled.status, 'PASS');

  const stopConfig = 'vitest.postexecution-not-sent.config.ts';
  const runSuccessorFixture = async (config, report, count, total, testName) => {
    await run(
      process.execPath,
      [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        config,
        '--outputFile.json=' + report,
        ...(testName ? ['-t', testName] : []),
      ],
      { env: paperAdmissionEnvironment(databases[4]), secrets, echo: true, timeoutMs: 90000 },
    );
    const reportData = JSON.parse(await readFile(path.join(workspace, report), 'utf8'));
    assert.equal(reportData.success, true);
    assert.equal(reportData.numPassedTests, count);
    assert.equal(reportData.numFailedTests, 0);
    assert.equal(reportData.numPendingTests, total - count);
  };
  await runSuccessorFixture(
    stopConfig,
    'test-results/paper-postexecution-stop-pre76-tests.json',
    1,
    56,
    '^phase13 successor stop upgrade seed retains a genuine START on migration 75$',
  );
  const beforePostexecutionStop = await capturePaperExecutionStartUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[75]),
    path.join(paperMigrations, expectedMigrations[75]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperPostexecutionStopUpgrade(paperUpgrade, beforePostexecutionStop);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperPostexecutionStopUpgrade(paperUpgrade, beforePostexecutionStop);
  const postexecutionStopCompiled = await verifyCompiledPaperPostexecutionStopUpgrade(
    paperUpgrade,
    paperAdmissionEnvironment(databases[4]),
  );
  await runSuccessorFixture(stopConfig, 'test-results/paper-postexecution-stop-tests.json', 6, 56);

  const beforePostexecutionUnknown = await capturePaperExecutionStartUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[76]),
    path.join(paperMigrations, expectedMigrations[76]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperPostexecutionUnknownUpgrade(paperUpgrade, beforePostexecutionUnknown);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperPostexecutionUnknownUpgrade(paperUpgrade, beforePostexecutionUnknown);
  const postexecutionUnknownCompiled = await verifyCompiledPaperPostexecutionUnknownUpgrade(
    paperUpgrade,
    paperAdmissionEnvironment(databases[4]),
  );
  const unknownConfig = 'vitest.postexecution-unknown.config.ts';
  await runSuccessorFixture(
    unknownConfig,
    'test-results/paper-postexecution-unknown-state-tests.json',
    4,
    59,
    '^phase13 successor AFTER_START (?:atomically records|preserves historical|requires an exact|serializes competing)',
  );
  await runSuccessorFixture(
    unknownConfig,
    'test-results/paper-postexecution-unknown-recovery-tests.json',
    4,
    59,
    '^phase13 successor AFTER_START (?:reconciles an uncertain|requires readback|cannot use|rolls back)',
  );

  const startAmbiguityConfig = 'vitest.postexecution-start-request.config.ts';
  const beforeStartAmbiguity = await capturePaperExecutionStartUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[77]),
    path.join(paperMigrations, expectedMigrations[77]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperPostexecutionStartAmbiguityUpgrade(paperUpgrade, beforeStartAmbiguity);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperPostexecutionStartAmbiguityUpgrade(paperUpgrade, beforeStartAmbiguity);
  const postexecutionStartAmbiguityCompiled =
    await verifyCompiledPaperPostexecutionStartAmbiguityUpgrade(
      paperUpgrade,
      paperAdmissionEnvironment(databases[4]),
    );
  if (proof.mode !== 'cohorts') {
    await runSuccessorFixture(
      startAmbiguityConfig,
      'test-results/paper-postexecution-start-request-tests.json',
      5,
      62,
      '^phase13 successor START request ',
    );
    await runSuccessorFixture(
      startAmbiguityConfig,
      'test-results/paper-postexecution-start-ambiguity-state-tests.json',
      3,
      62,
      '^phase13 successor START ambiguity (?:quarantines|serializes|requires)',
    );
    await runSuccessorFixture(
      startAmbiguityConfig,
      'test-results/paper-postexecution-start-ambiguity-recovery-tests.json',
      3,
      62,
      '^phase13 successor START ambiguity (?:refuses|rolls back|reconciles)',
    );
  }

  const beforeStartOrigin = await capturePaperExecutionStartUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[78]),
    path.join(paperMigrations, expectedMigrations[78]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperPostexecutionStartOriginUpgrade(paperUpgrade, beforeStartOrigin);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperPostexecutionStartOriginUpgrade(paperUpgrade, beforeStartOrigin);

  const beforeSuccessorSource = await capturePaperExecutionStartUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[79]),
    path.join(paperMigrations, expectedMigrations[79]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperSuccessorExecutionSourceUpgrade(paperUpgrade, beforeSuccessorSource);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperSuccessorExecutionSourceUpgrade(paperUpgrade, beforeSuccessorSource);

  if (proof.mode !== 'cohorts') {
    await runSuccessorFixture(
      'vitest.successor-execution-source.config.ts',
      'test-results/paper-successor-execution-source-deployed-tests.json',
      1,
      72,
      '^phase13 migrated successor source reads one eligible execution without enabling the writer$',
    );
  }

  const beforeReauthorization = await capturePaperExecutionStartUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[80]),
    path.join(paperMigrations, expectedMigrations[80]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperPostexecutionReauthorizationUpgrade(paperUpgrade, beforeReauthorization);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperPostexecutionReauthorizationUpgrade(paperUpgrade, beforeReauthorization);

  if (proof.mode !== 'cohorts') {
    await runSuccessorFixture(
      'vitest.postexecution-basis.config.ts',
      'test-results/paper-postexecution-reauthorization-tests.json',
      1,
      52,
      '^phase13 successor basis authorization rotation recovers the same ACTIVE hold after both authorization epochs rotate$',
    );
  }

  const beforeSuccessorCommit = await capturePaperExecutionStartUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[81]),
    path.join(paperMigrations, expectedMigrations[81]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperSuccessorExecutionCommitUpgrade(paperUpgrade, beforeSuccessorCommit);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperSuccessorExecutionCommitUpgrade(paperUpgrade, beforeSuccessorCommit);

  if (proof.mode !== 'cohorts') {
    await runSuccessorFixture(
      'vitest.successor-execution-source.config.ts',
      'test-results/paper-successor-execution-commit-deployed-tests.json',
      3,
      72,
      '^phase13 deployed successor writer denies|^phase13 successor execution source commits one eligible',
    );
    await runSuccessorFixture(
      'vitest.successor-execution-source.config.ts',
      'test-results/paper-successor-execution-commit-blocked-tests.json',
      4,
      72,
      '^phase13 deployed successor writer (?:with expired Risk|respects|outer rollback)|^phase13 successor execution source rejects an AFTER_START ambiguity',
    );
  }

  if (proof.mode !== 'cohorts') {
    await runSuccessorFixture(
      'vitest.successor-terminal.config.ts',
      'test-results/paper-successor-terminal-release-upgrade-seed.json',
      1,
      55,
      '^phase13 terminal seed ',
    );
  }
  const beforeTerminalRelease = await capturePaperExecutionStartUpgrade(paperUpgrade);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations', expectedMigrations[82]),
    path.join(paperMigrations, expectedMigrations[82]),
    { recursive: true },
  );
  await migrate(databases[4], paperConfig, true);
  await verifyPaperSuccessorTerminalReleaseUpgrade(paperUpgrade, beforeTerminalRelease);
  await migrate(databases[4], paperConfig, true);
  await verifyPaperSuccessorTerminalReleaseUpgrade(paperUpgrade, beforeTerminalRelease);

  if (proof.mode !== 'cohorts') {
    await runSuccessorFixture(
      'vitest.successor-terminal.config.ts',
      'test-results/paper-successor-terminal-release-tests.json',
      3,
      55,
      '^phase13 successor terminal (?:NOT_SENT|RISK_EXPIRED|unresolved handoff)',
    );
    await runSuccessorFixture(
      'vitest.successor-terminal.config.ts',
      'test-results/paper-successor-terminal-release-unknown-tests.json',
      2,
      55,
      '^phase13 successor terminal UNKNOWN_',
    );
  }

  // Restore a genuinely populated published-19 format before applying any
  // lifecycle migration. The acceptance fixture uses actual atomic issuance;
  // neither its certificates nor its reservations are empty placeholders.
  const lifecyclePrior = await mkdtemp(path.join(workspace, '.cache', 'db-lifecycle-upgrade-'));
  const lifecycleMigrations = path.join(lifecyclePrior, 'migrations');
  await mkdir(lifecycleMigrations);
  await cp(
    path.join(workspace, 'packages/database/prisma/migrations/migration_lock.toml'),
    path.join(lifecycleMigrations, 'migration_lock.toml'),
  );
  for (const migration of expectedMigrations.slice(0, 19))
    await cp(
      path.join(workspace, 'packages/database/prisma/migrations', migration),
      path.join(lifecycleMigrations, migration),
      { recursive: true },
    );
  const lifecycleConfig = path.join(lifecyclePrior, 'prisma.config.ts');
  await writeFile(
    lifecycleConfig,
    `import { defineConfig } from ${JSON.stringify(databaseRequire.resolve('prisma/config'))};
export default defineConfig({schema:${JSON.stringify(path.join(workspace, 'packages/database/prisma/schema.prisma'))},migrations:{path:${JSON.stringify(lifecycleMigrations)}},datasource:{url:process.env.DATABASE_MIGRATION_URL}});\n`,
  );
  await migrate(databases[3], lifecycleConfig);
  await admin.query(`REVOKE ALL ON DATABASE ${identifier(databases[3])} FROM PUBLIC`);
  await admin.query(
    `GRANT CONNECT ON DATABASE ${identifier(databases[3])} TO ${identifier(executionRole)}`,
  );
  await run(
    process.execPath,
    [
      fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
      'run',
      '--config',
      'vitest.upgrade.config.ts',
    ],
    {
      env: {
        ...process.env,
        NODE_ENV: 'test',
        DATABASE_MIGRATION_URL: dbUrl(databases[0]),
        DATABASE_PHASE12_UPGRADE_URL: dbUrl(databases[3]),
        DATABASE_PHASE12_UPGRADE_EXECUTION_URL: dbUrl(
          databases[3],
          false,
          false,
          false,
          false,
          false,
          true,
        ),
        DATABASE_PORTFOLIO_URL: dbUrl(databases[0], false, false, false, false, true),
        DATABASE_EXECUTION_URL: dbUrl(databases[0], false, false, false, false, false, true),
        DATABASE_RISK_POLICY_OPERATOR_URL: policyUrl(databases[0], true),
        DATABASE_RISK_POLICY_CONTROLLER_URL: policyUrl(databases[0]),
        DATABASE_RISK_EVIDENCE_URL: evidenceUrl(databases[0]),
        DATABASE_MARKET_SNAPSHOT_URL: snapshotUrl(databases[0]),
        DATABASE_INSTRUMENT_REGISTRY_URL: registryUrl(databases[0]),
        DATABASE_RISK_OBSERVATION_URL: certificationUrl(databases[0], true),
        DATABASE_RISK_ADMISSION_URL: admissionUrl(databases[0]),
      },
      secrets,
      echo: true,
      timeoutMs: 90000,
    },
  );
  const lifecycleUpgrade = JSON.parse(
    await readFile(
      new URL('../test-results/risk-lifecycle-upgrade-tests.json', import.meta.url),
      'utf8',
    ),
  );
  assert.equal(lifecycleUpgrade.success, true);
  assert.equal(lifecycleUpgrade.numPassedTests, 1);
  assert.equal(lifecycleUpgrade.numPendingTests, 0);

  // BEGIN NATIVE PARTITION OWNER_REPORT
  if (isOwnerProofScope(proof.mode)) {
    remainingNativeBudget(nativeWindow);
    // The upgrade chain has completed. Its independent CI lane delegates the
    // fresh restricted-owner suites to the other runner in the same window.
    outcome = {
      ...outcome,
      status: 'PARTIAL',
      ownerSuites: proof.mode === 'owner-upgrades' ? 'DELEGATED' : 'COMPLETE',
      populatedUpgrades: proof.mode === 'owner-upgrades' ? 'COMPLETE' : undefined,
      nativeCohorts: 'DELEGATED',
      isolatedReset: 'DELEGATED',
      requiredNativeJob: 'Native PostgreSQL and real services',
      paperPostexecutionUpgradePreserved: true,
      paperPostexecutionCompiled: postexecutionCompiled,
      paperPostexecutionPreparedCompiled: postexecutionPreparedCompiled,
      paperPostexecutionStartCompiled: postexecutionStartCompiled,
      paperPostexecutionStopCompiled: postexecutionStopCompiled,
      paperPostexecutionUnknownCompiled: postexecutionUnknownCompiled,
      paperPostexecutionStartAmbiguityCompiled: postexecutionStartAmbiguityCompiled,
      paperPostexecutionStartOriginUpgradePreserved: true,
      paperSuccessorExecutionSourceUpgradePreserved: true,
      authenticatedRuntime: 'DELEGATED',
      authenticationHardening: 'DELEGATED',
      requiredAuthJob: 'Auth runtime and faults',
    };
    return;
  }
  // END NATIVE PARTITION OWNER_REPORT

  // Dedicated DB + login: registry activity/privilege probes cannot observe the
  // legacy cohort. Cluster-wide role mutation tests run only after both settle.
  await migrate(databases[5]);
  await migrate(databases[6]);
  // BEGIN ROLE SCOPED NATIVE MIGRATE
  await migrate(databases[8]);
  // END ROLE SCOPED NATIVE MIGRATE
  // BEGIN PAPER EXECUTION START OVERLAP_SETUP
  await migrate(databases[7]);
  await verifyExecutionStartParallelFiles();
  // END PAPER EXECUTION START OVERLAP_SETUP
  // BEGIN PAPER STARTED SOURCE OVERLAP
  await verifyStartedSourceParallelFiles();
  // END PAPER STARTED SOURCE OVERLAP
  // BEGIN PAPER STARTED RISK OVERLAP
  await verifyStartedRiskParallelFiles();
  // END PAPER STARTED RISK OVERLAP
  // BEGIN PAPER STARTED PREVIEW OVERLAP
  await verifyStartedPreviewParallelFiles();
  // END PAPER STARTED PREVIEW OVERLAP
  // BEGIN PAPER EXECUTION START PLAN
  // BEGIN ROLE SCOPED NATIVE PLAN
  const originalCohortPlan = planDatabaseCohorts(await discoverDatabaseFiles(), {
    executionStartOverlap: true,
  });
  const cohortPlan = await planRoleScopedCohorts(originalCohortPlan);
  // END ROLE SCOPED NATIVE PLAN
  // END PAPER EXECUTION START PLAN
  if (cohortPlan.some(({ id }) => id === 'native-admission')) await verifyAdmissionParallelFiles();
  const nativeEnv = {
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_MIGRATION_URL: dbUrl(databases[0]),
    DATABASE_RUNTIME_URL: dbUrl(databases[0], true),
    DATABASE_INGEST_URL: dbUrl(databases[0], false, false, false, true),
    DATABASE_PORTFOLIO_URL: dbUrl(databases[0], false, false, false, false, true),
    DATABASE_EXECUTION_URL: dbUrl(databases[0], false, false, false, false, false, true),
    DATABASE_RISK_CONTROL_URL: controlUrl(databases[0]),
    DATABASE_RISK_OPERATOR_URL: controlUrl(databases[0], true),
    DATABASE_RISK_POLICY_OPERATOR_URL: policyUrl(databases[0], true),
    DATABASE_RISK_POLICY_CONTROLLER_URL: policyUrl(databases[0]),
    DATABASE_RISK_EVIDENCE_URL: evidenceUrl(databases[0]),
    DATABASE_MARKET_SNAPSHOT_URL: snapshotUrl(databases[0]),
    DATABASE_RISK_SNAPSHOT_URL: riskSnapshotUrl(databases[0]),
    DATABASE_INSTRUMENT_REGISTRY_URL: registryUrl(databases[0]),
    DATABASE_RISK_CERTIFICATION_URL: certificationUrl(databases[0]),
    DATABASE_RISK_OBSERVATION_URL: certificationUrl(databases[0], true),
    DATABASE_RISK_ADMISSION_URL: admissionUrl(databases[0]),
    DATABASE_PAPER_ADMISSION_URL: paperAdmissionUrl(databases[0]),
    DATABASE_AUTH_URL: dbUrl(databases[0], false, false, true),
    DATABASE_PAPER_CONFIGURATION_URL: paperConfigurationUrl(databases[0]),
    DATABASE_PAPER_FUNDING_URL: paperFundingUrl(databases[0]),
    DATABASE_PAPER_PORTFOLIO_URL: paperPortfolioUrl(databases[0]),
    DATABASE_PAPER_BOOK_URL: paperBookUrl(databases[0]),
    DATABASE_PAPER_BOOK_SOURCE_URL: paperBookSourceUrl(databases[0]),
    DATABASE_PAPER_RISK_PORTFOLIO_URL: paperRiskPortfolioUrl(databases[0]),
    DATABASE_PAPER_RISK_VALUATION_URL: paperRiskValuationUrl(databases[0]),
    DATABASE_PAPER_RISK_LOSS_URL: paperRiskLossUrl(databases[0]),
    DATABASE_PAPER_ORDER_RISK_URL: paperOrderRiskUrl(databases[0]),
    DATABASE_PAPER_RUNTIME_OBSERVER_URL: paperRuntimeObserverUrl(databases[0]),
    DATABASE_PAPER_RUNTIME_READER_URL: paperRuntimeReaderUrl(databases[0]),
    DATABASE_PAPER_RISK_AUTHORITY_URL: paperRiskAuthorityUrl(databases[0]),
    DATABASE_PAPER_RISK_CONTEXT_URL: paperRiskContextUrl(databases[0]),
    DATABASE_PAPER_TENANT_RISK_CONTEXT_URL: paperTenantRiskContextUrl(databases[0]),
    DATABASE_MARKET_TRADE_URL: marketTradeUrl(databases[0]),
  };
  // BEGIN CERTIFIED CLUSTER DATABASE_SETUP
  nativeSecondary = await bootstrapNativeCluster({
    project,
    env: process.env,
    nativeEnv,
    databases,
    primaryAdmin: admin,
    connect,
    run,
    prisma,
    config,
    secrets,
    remainingMs: () =>
      nativeWindow
        ? remainingNativeBudget(nativeWindow)
        : Math.max(0, proof.timeoutMs - (Date.now() - Date.parse(startedAt))),
  });
  const certifiedPlan = await planRegistryIsolatedCohorts(
    originalCohortPlan,
    nativeSecondary.certificate,
    nativeSecondary.registryProof,
  );
  // Upgrade the in-memory plan only after actual separate server/role proof.
  // No child has started and the original discovery/partition remains intact.
  cohortPlan.splice(0, cohortPlan.length, ...certifiedPlan);
  const certifiedRoutes = new Map();
  function runRoleScopedCohorts(jobs, options) {
    if (!nativeSecondary) return retainedRoleScopedRunner(jobs, options);
    if (nativeWindow)
      assert(
        remainingNativeBudget(nativeWindow) >= options.timeoutMs,
        'NATIVE_WINDOW_INSUFFICIENT',
      );
    const certified = jobs.map((job) => {
      const primary = ['main', 'registry', 'roles'].includes(job.id),
        env = { ...job.env };
      if (!primary)
        for (const [key, value] of Object.entries(env))
          if (key.startsWith('DATABASE_')) {
            const url = new URL(value);
            url.port = String(nativeSecondary.port);
            env[key] = url.href;
          }
      const identity = primary
        ? nativeSecondary.certificate.primary
        : nativeSecondary.certificate.secondary;
      const descriptor = {
        cluster: primary ? 'PRIMARY' : 'SECONDARY',
        database: new URL(env.DATABASE_MIGRATION_URL).pathname.slice(1),
        port: identity.port,
        systemIdentifier: identity.systemIdentifier,
        containerId: identity.containerId,
      };
      certifiedRoutes.set(job.id, descriptor);
      return { ...job, ...descriptor, env: Object.freeze(env) };
    });
    return runRegistryIsolatedCohorts(certified, {
      ...options,
      isolation: nativeSecondary.certificate,
      registryProof: nativeSecondary.registryProof,
    });
  }
  // END CERTIFIED CLUSTER DATABASE_SETUP
  const registryEnv = {
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_MIGRATION_URL: dbUrl(databases[5]),
    DATABASE_INSTRUMENT_REGISTRY_URL: registryCohortUrl(databases[5]),
  };
  const admissionEnv = paperAdmissionEnvironment(databases[6]);
  for (const [key, value] of Object.entries(admissionEnv))
    if (key.startsWith('DATABASE_')) assert.equal(new URL(value).pathname, '/' + databases[6]);
  const cohortReports = cohortPlan.map(
    // BEGIN ROLE SCOPED NATIVE RAW_REPORTS
    ({ id }) =>
      new URL(
        '../test-results/database-' + (id === 'main' ? 'main-mutators' : id) + '-tests.json',
        import.meta.url,
      ),
    // END ROLE SCOPED NATIVE RAW_REPORTS
  );
  // BEGIN PAPER EXECUTION START COHORT_ENV
  const executionStartEnv = paperAdmissionEnvironment(databases[7]);
  for (const [key, value] of Object.entries(executionStartEnv))
    if (key.startsWith('DATABASE_')) assert.equal(new URL(value).pathname, '/' + databases[7]);
  assert.notEqual(databases[7], databases[6]);
  // END PAPER EXECUTION START COHORT_ENV
  // BEGIN ROLE SCOPED NATIVE ENV
  const scopedEnv = { ...nativeEnv };
  for (const [key, value] of Object.entries(scopedEnv))
    if (key.startsWith('DATABASE_')) {
      const url = new URL(value);
      assert.equal(url.pathname, '/' + databases[0]);
      url.pathname = '/' + databases[8];
      scopedEnv[key] = url.href;
    }
  // END ROLE SCOPED NATIVE ENV
  // Remove only known output files; a prior invocation cannot supply acceptance.
  for (const output of [
    ...cohortReports,
    // BEGIN ROLE SCOPED NATIVE REMOVE_COMPAT
    new URL('../test-results/database-main-tests.json', import.meta.url),
    // END ROLE SCOPED NATIVE REMOVE_COMPAT
    new URL('../test-results/database-tests.json', import.meta.url),
    new URL('../test-results/database-cohorts.json', import.meta.url),
  ]) {
    await unlink(output).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
  // BEGIN ROLE SCOPED NATIVE RUN
  const cohortRun = await runRoleScopedCohorts(
    // END ROLE SCOPED NATIVE RUN
    cohortPlan.map((cohort, index) => ({
      ...cohort,
      binary: process.execPath,
      args: [
        fileURLToPath(new URL('./vitest.mjs', import.meta.resolve('vitest/package.json'))),
        'run',
        '--config',
        'vitest.database.config.ts',
        ...cohort.files,
        '--outputFile.json=' + fileURLToPath(cohortReports[index]),
      ],
      // BEGIN PAPER EXECUTION START ENV
      env:
        cohort.id === 'execution-start'
          ? executionStartEnv
          : cohort.id === 'registry'
            ? registryEnv
            : cohort.id === 'admission'
              ? admissionEnv
              : nativeEnv,
      // END PAPER EXECUTION START ENV
      // BEGIN PAPER STARTED PREVIEW ENV
      // This DB is reused only after START physically settles; the scheduler
      // retains both mutator barriers, two children and final roles isolation.
      ...(cohort.id === 'execution-preview' ? { env: executionStartEnv } : {}),
      // END PAPER STARTED PREVIEW ENV
      // BEGIN ROLE SCOPED NATIVE COHORT_ENV
      ...(cohort.id === 'main-scoped' ? { env: scopedEnv } : {}),
      // END ROLE SCOPED NATIVE COHORT_ENV
      ...(cohort.id === 'execution-commit' ? { env: executionStartEnv } : {}),
    })),
    {
      secrets,
      echo: true,
      // Whole native suite budget; retained as ONE aggregate across all cohorts.
      // No child receives a fresh 480s budget; test/SQL/abort deadlines are unchanged.
      timeoutMs: 480000,
    },
  );
  const tests = mergeDatabaseReports(
    cohortPlan,
    await Promise.all(
      cohortReports.map(async (output) => JSON.parse(await readFile(output, 'utf8'))),
    ),
  );
  // BEGIN ROLE SCOPED NATIVE ORIGINAL_MAIN_REPORT
  // Retain both actual Vitest split reports and an explicitly derived original-main view.
  const originalMainPlan = cohortPlan.filter((c) => ['main', 'main-scoped'].includes(c.id));
  const originalMainReports = await Promise.all(
    originalMainPlan.map(async (c) =>
      JSON.parse(await readFile(cohortReports[cohortPlan.indexOf(c)], 'utf8')),
    ),
  );
  await report('database-main-tests', {
    ...mergeDatabaseReports(originalMainPlan, originalMainReports),
    provenance: {
      kind: 'MERGED_ORIGINAL_MAIN_COVERAGE',
      rawReports: ['database-main-mutators-tests.json', 'database-main-scoped-tests.json'],
    },
  });
  // END ROLE SCOPED NATIVE ORIGINAL_MAIN_REPORT
  await report('database-tests', tests);
  // BEGIN CERTIFIED CLUSTER COHORT_VERIFY
  const clusterEvidence = await nativeSecondary.verify();
  // END CERTIFIED CLUSTER COHORT_VERIFY
  await report('database-cohorts', {
    status: 'PASS',
    // BEGIN CERTIFIED CLUSTER COHORT_REPORT
    nativeClusterIsolation: clusterEvidence,
    // END CERTIFIED CLUSTER COHORT_REPORT
    // BEGIN ROLE SCOPED NATIVE MANIFEST
    roleScopedManifest: (await verifyScopedMainFiles()).manifest,
    // END ROLE SCOPED NATIVE MANIFEST
    ...cohortRun,
    files: cohortPlan.flatMap((cohort) => cohort.files).length,
    tests: tests.numPassedTests,
    cohorts: cohortPlan.map((cohort) => ({
      ...cohort,
      // BEGIN PAPER EXECUTION START DATABASE
      database:
        cohort.id === 'execution-start'
          ? databases[7]
          : cohort.id === 'registry'
            ? databases[5]
            : cohort.id === 'admission'
              ? databases[6]
              : databases[0],
      // END PAPER EXECUTION START DATABASE
      // BEGIN PAPER STARTED PREVIEW DATABASE
      ...(cohort.id === 'execution-preview' ? { database: databases[7] } : {}),
      // END PAPER STARTED PREVIEW DATABASE
      // BEGIN ROLE SCOPED NATIVE COHORT_DATABASE
      ...(cohort.id === 'main-scoped' ? { database: databases[8] } : {}),
      // END ROLE SCOPED NATIVE COHORT_DATABASE
      ...(cohort.id === 'execution-commit' ? { database: databases[7] } : {}),
      registryLogin: cohort.id === 'registry' ? registryCohortRole : registryRole,
      // BEGIN CERTIFIED CLUSTER COHORT_ROUTE
      ...certifiedRoutes.get(cohort.id),
      // END CERTIFIED CLUSTER COHORT_ROUTE
    })),
  });

  // This is destruction/recreation of an owned test DB, NOT application Paper
  // reset or permission to forget a live tenant genesis/history.
  const admissionBeforeReset = connect(dbUrl(databases[6]));
  assert.ok(
    (await admissionBeforeReset.query('SELECT count(*)::int n FROM ctp_paper.admission_issuance'))
      .rows[0].n > 0,
  );
  assert.ok(
    (await admissionBeforeReset.query('SELECT count(*)::int n FROM ctp_paper.admission_genesis'))
      .rows[0].n > 0,
  );
  assert.ok(
    (
      await admissionBeforeReset.query(
        'SELECT count(*)::int n FROM ctp_paper.admission_unknown_event',
      )
    ).rows[0].n > 0,
  );
  assert.ok(
    (await admissionBeforeReset.query('SELECT count(*)::int n FROM ctp_paper.withdrawal_barrier'))
      .rows[0].n > 0,
  );
  await admissionBeforeReset.end();
  // BEGIN PAPER RELEASE RESET_BEFORE
  const releaseBeforeReset = connect(dbUrl(databases[6]));
  assert.ok(
    (await releaseBeforeReset.query('SELECT count(*)::int n FROM ctp_paper.withdrawal_release'))
      .rows[0].n > 0,
  );
  await releaseBeforeReset.end();
  pools.delete(releaseBeforeReset);
  // END PAPER RELEASE RESET_BEFORE
  // BEGIN PAPER CANCEL RESET_BEFORE
  const cancellationBeforeReset = connect(dbUrl(databases[6]));
  assert.ok(
    (
      await cancellationBeforeReset.query(
        'SELECT count(*)::int n FROM ctp_paper.unsent_cancellation',
      )
    ).rows[0].n > 0,
  );
  await cancellationBeforeReset.end();
  pools.delete(cancellationBeforeReset);
  // END PAPER CANCEL RESET_BEFORE
  // BEGIN PAPER EXECUTION SOURCE RESET_BEFORE
  const executionSourceBeforeReset = connect(dbUrl(databases[6]));
  assert.equal(
    (
      await executionSourceBeforeReset.query(
        "SELECT to_regprocedure('ctp_paper.capture_execution_candidates(jsonb)') IS NOT NULL ready",
      )
    ).rows[0].ready,
    true,
  );
  await executionSourceBeforeReset.end();
  pools.delete(executionSourceBeforeReset);
  // END PAPER EXECUTION SOURCE RESET_BEFORE
  // BEGIN PAPER ATTEMPT JOURNAL RESET_BEFORE
  const attemptJournalBeforeReset = connect(dbUrl(databases[6]));
  assert.equal(
    (
      await attemptJournalBeforeReset.query(
        "SELECT to_regclass('ctp_paper.attempt_preparation') IS NOT NULL ready",
      )
    ).rows[0].ready,
    true,
  );
  await attemptJournalBeforeReset.end();
  pools.delete(attemptJournalBeforeReset);
  // END PAPER ATTEMPT JOURNAL RESET_BEFORE
  pools.delete(admissionBeforeReset);
  // BEGIN CERTIFIED CLUSTER RESET_ADMISSION
  const admissionMaintenance = nativeSecondary.maintenanceFor(databases[6]);
  await admissionMaintenance.query(`DROP DATABASE ${identifier(databases[6])} WITH (FORCE)`);
  await admissionMaintenance.query(`CREATE DATABASE ${identifier(databases[6])}`);
  await nativeSecondary.migrate(databases[6]);
  await nativeSecondary.migrate(databases[6]);
  // END CERTIFIED CLUSTER RESET_ADMISSION
  const admissionReset = connect(dbUrl(databases[6]));
  for (const table of [
    'admission_issuance',
    'admission_book_event',
    'admission_book_head',
    'admission_genesis',
    'admission_unknown_event',
    'withdrawal_barrier',
    // BEGIN PAPER RELEASE RESET_AFTER
    'withdrawal_release',
    // END PAPER RELEASE RESET_AFTER
    // BEGIN PAPER CANCEL RESET_AFTER
    'unsent_cancellation',
    // END PAPER CANCEL RESET_AFTER
  ])
    assert.equal(
      (await admissionReset.query(`SELECT count(*)::int n FROM ctp_paper.${table}`)).rows[0].n,
      0,
    );
  assert.deepEqual(
    (await admissionReset.query('SELECT state,epoch::text FROM ctp_risk.global_head')).rows,
    [{ state: 'PAUSED', epoch: '1' }],
  );
  // BEGIN PAPER EXECUTION SOURCE RESET_AFTER
  assert.equal(
    (
      await admissionReset.query(
        "SELECT to_regprocedure('ctp_paper.capture_execution_candidates(jsonb)') IS NOT NULL ready",
      )
    ).rows[0].ready,
    true,
  );
  // END PAPER EXECUTION SOURCE RESET_AFTER
  // BEGIN PAPER ATTEMPT JOURNAL RESET_AFTER
  for (const table of ['attempt_preparation', 'attempt_not_sent'])
    assert.equal(
      (await admissionReset.query(`SELECT count(*)::int n FROM ctp_paper.${table}`)).rows[0].n,
      0,
    );
  assert.equal(
    (
      await admissionReset.query(
        "SELECT to_regprocedure('ctp_paper.attempt_journal(jsonb,boolean)') IS NOT NULL ready",
      )
    ).rows[0].ready,
    true,
  );
  // END PAPER ATTEMPT JOURNAL RESET_AFTER
  // BEGIN PAPER EXECUTION RISK RESET_AFTER
  for (const signature of [
    'ctp_paper.capture_execution_risk(jsonb)',
    'ctp_paper.reconcile_admission_v59(jsonb)',
  ])
    assert.equal(
      (await admissionReset.query('SELECT to_regprocedure($1) IS NOT NULL ready', [signature]))
        .rows[0].ready,
      true,
    );
  // END PAPER EXECUTION RISK RESET_AFTER
  // BEGIN PAPER PREPARATION INVENTORY RESET_AFTER
  for (const signature of [
    'ctp_paper.capture_preparation_inventory(jsonb)',
    'ctp_paper.reconcile_admission_v60(jsonb)',
  ])
    assert.equal(
      (await admissionReset.query('SELECT to_regprocedure($1) IS NOT NULL ready', [signature]))
        .rows[0].ready,
      true,
    );
  // END PAPER PREPARATION INVENTORY RESET_AFTER
  // BEGIN PAPER EXECUTION START RESET_AFTER
  assert.equal(
    (await admissionReset.query('SELECT count(*)::int n FROM ctp_paper.attempt_start')).rows[0].n,
    0,
  );
  await verifyPaperExecutionStartStorage(admissionReset, { ownership: 'STORAGE_ONLY' });
  // END PAPER EXECUTION START RESET_AFTER
  // BEGIN PAPER STARTED SOURCE RESET_AFTER
  await verifyPaperStartedSourceStorage(admissionReset, { ownership: 'STORAGE_ONLY' });
  // END PAPER STARTED SOURCE RESET_AFTER
  // BEGIN PAPER STARTED RISK RESET_AFTER
  await verifyPaperStartedRiskStorage(admissionReset, { ownership: 'STORAGE_ONLY' });
  // BEGIN PAPER EXECUTED VALUATION RESET_ADMISSIONRESET
  await verifyPaperExecutionCommitStorage(admissionReset, { ownership: 'STORAGE_ONLY' });
  // BEGIN PAPER HISTORICAL INVENTORY RESET_UPGRADE
  await verifyPaperExecutedValuationStorage(admissionReset, { ownership: 'STORAGE_ONLY' });
  await verifyPaperHistoricalInventoryStorage(admissionReset, { ownership: 'STORAGE_ONLY' });
  // BEGIN PAPER CURRENT RISK RESET_UPGRADE
  await verifyPaperCurrentRiskStorage(admissionReset, { ownership: 'STORAGE_ONLY', empty: true });
  // BEGIN PAPER CURRENT RISK MARKET RESET_UPGRADE
  await verifyPaperCurrentRiskMarketStorage(admissionReset, {
    ownership: 'STORAGE_ONLY',
    empty: true,
  });
  // END PAPER CURRENT RISK MARKET RESET_UPGRADE
  // BEGIN PAPER CURRENT ORDER RISK RESET_ADMISSIONRESET
  await verifyPaperCurrentOrderRiskStorage(admissionReset, {
    ownership: 'STORAGE_ONLY',
    empty: true,
  });
  // END PAPER CURRENT ORDER RISK RESET_ADMISSIONRESET
  await verifyPaperPostexecutionStorage(admissionReset, { nonBypass: false, empty: true });
  await verifyPaperPostexecutionBasisStorage(admissionReset, false);
  await verifyPaperSuccessorExecutionCommitStorage(admissionReset, false);
  await verifyPaperSuccessorTerminalReleaseReset(admissionReset, false);
  await verifyPaperPostexecutionReauthorizationStorage(admissionReset, false);
  // END PAPER CURRENT RISK RESET_UPGRADE
  // END PAPER HISTORICAL INVENTORY RESET_UPGRADE
  // END PAPER EXECUTED VALUATION RESET_ADMISSIONRESET
  // END PAPER STARTED RISK RESET_AFTER
  await admissionReset.end();
  pools.delete(admissionReset);
  // BEGIN PAPER EXECUTION START POPULATED_RESET
  const startedBeforeReset = connect(dbUrl(databases[7]));
  assert.ok(
    (await startedBeforeReset.query('SELECT count(*)::int n FROM ctp_paper.execution_commit'))
      .rows[0].n > 0,
  );
  assert.ok(
    (await startedBeforeReset.query('SELECT count(*)::int n FROM ctp_paper.attempt_start')).rows[0]
      .n > 0,
  );
  await startedBeforeReset.end();
  pools.delete(startedBeforeReset);
  // Only the explicitly created isolated fixture DB is destroyed; this is not
  // an application Paper reset or authority to discard retained live history.
  // BEGIN CERTIFIED CLUSTER RESET_STARTED
  const startedMaintenance = nativeSecondary.maintenanceFor(databases[7]);
  await startedMaintenance.query(`DROP DATABASE ${identifier(databases[7])} WITH (FORCE)`);
  await startedMaintenance.query(`CREATE DATABASE ${identifier(databases[7])}`);
  await nativeSecondary.migrate(databases[7]);
  await nativeSecondary.migrate(databases[7]);
  // END CERTIFIED CLUSTER RESET_STARTED
  const startedAfterReset = connect(dbUrl(databases[7]));
  assert.equal(
    (await startedAfterReset.query('SELECT count(*)::int n FROM ctp_paper.attempt_start')).rows[0]
      .n,
    0,
  );
  await verifyPaperExecutionStartStorage(startedAfterReset, { ownership: 'STORAGE_ONLY' });
  // BEGIN PAPER STARTED SOURCE POPULATED_RESET
  await verifyPaperStartedSourceStorage(startedAfterReset, { ownership: 'STORAGE_ONLY' });
  // END PAPER STARTED SOURCE POPULATED_RESET
  // BEGIN PAPER STARTED RISK POPULATED_RESET
  await verifyPaperStartedRiskStorage(startedAfterReset, { ownership: 'STORAGE_ONLY' });
  // BEGIN PAPER EXECUTED VALUATION RESET_STARTEDAFTERRESET
  await verifyPaperExecutionCommitStorage(startedAfterReset, { ownership: 'STORAGE_ONLY' });
  // BEGIN PAPER HISTORICAL INVENTORY RESET_POPULATED
  await verifyPaperExecutedValuationStorage(startedAfterReset, { ownership: 'STORAGE_ONLY' });
  await verifyPaperHistoricalInventoryStorage(startedAfterReset, { ownership: 'STORAGE_ONLY' });
  // BEGIN PAPER CURRENT RISK RESET_POPULATED
  await verifyPaperCurrentRiskStorage(startedAfterReset, {
    ownership: 'STORAGE_ONLY',
    empty: true,
  });
  // END PAPER CURRENT RISK RESET_POPULATED
  // BEGIN PAPER CURRENT RISK MARKET RESET_POPULATED
  await verifyPaperCurrentRiskMarketStorage(startedAfterReset, {
    ownership: 'STORAGE_ONLY',
    empty: true,
  });
  // END PAPER CURRENT RISK MARKET RESET_POPULATED
  // BEGIN PAPER CURRENT ORDER RISK RESET_STARTEDAFTERRESET
  await verifyPaperCurrentOrderRiskStorage(startedAfterReset, {
    ownership: 'STORAGE_ONLY',
    empty: true,
  });
  // END PAPER CURRENT ORDER RISK RESET_STARTEDAFTERRESET
  // END PAPER HISTORICAL INVENTORY RESET_POPULATED
  // END PAPER EXECUTED VALUATION RESET_STARTEDAFTERRESET
  for (const table of ['execution_commit', 'execution_liquidity'])
    assert.equal(
      (await startedAfterReset.query('SELECT count(*)::int n FROM ctp_paper.' + table)).rows[0].n,
      0,
    );
  // END PAPER STARTED RISK POPULATED_RESET
  await startedAfterReset.end();
  pools.delete(startedAfterReset);
  // END PAPER EXECUTION START POPULATED_RESET

  // The database-only CI scope delegates these exact scripts to an isolated
  // mandatory Auth job. Default/legacy runs retain their inline execution.
  if (proof.mode === 'full') await runAuthenticationAcceptance();

  // BEGIN CERTIFIED CLUSTER RESET_NATIVE
  await nativeSecondary.resetNativeAdmission();
  // END CERTIFIED CLUSTER RESET_NATIVE
  const resetStorageMs = await resetDatabaseProof(fresh);
  outcome = {
    ...outcome,
    status: 'PASS',
    // BEGIN CERTIFIED CLUSTER DATABASE_FINAL_REPORT
    nativeClusterIsolation: await nativeSecondary.verify(),
    // END CERTIFIED CLUSTER DATABASE_FINAL_REPORT
    fresh: 'PASS',
    upgradePreservesData: 'PASS',
    upgradeSealsExistingLedger: 'PASS',
    upgradeBackfillsEvidenceScope: 'PASS',
    upgradeRejectsInvalidLegacyLinks: 'PASS',
    nonBypassMigrationOwner: 'PASS',
    repeatedDeploy: 'PASS',
    isolatedReset: 'PASS',
    authenticatedRuntime: proof.mode === 'database' ? 'DELEGATED' : 'PASS',
    authenticationHardening: proof.mode === 'database' ? 'DELEGATED' : 'PASS',
    requiredAuthJob: proof.mode === 'database' ? 'Auth runtime and faults' : undefined,
    orderEngineUpgradeFromPhase10: 'PASS',
    riskControlsFreshAndResetPaused: 'PASS',
    riskControlsUpgradePaused: 'PASS',
    riskControlsUpgradeFromPhase11: 'PASS',
    riskControlsNonBypassOwner: 'PASS',
    riskPoliciesFreshAndResetMissing: 'PASS',
    riskPoliciesUpgradeFromPhase12: 'PASS',
    riskPoliciesNonBypassOwner: 'PASS',
    riskLossFreshAndResetMissing: 'PASS',
    riskLossUpgradeFromPhase12: 'PASS',
    riskLossNonBypassOwner: 'PASS',
    marketSnapshotsFreshAndResetMissing: 'PASS',
    marketSnapshotsNonBypassOwner: 'PASS',
    marketSnapshotsUpgradeFromPhase12: 'PASS',
    deferredPermitUpgradeFromPhase12: 'PASS',
    riskPortfolioSourceNonBypassOwner: 'PASS',
    riskPortfolioSourceUpgradeFromPhase12: 'PASS',
    instrumentRegistryFreshAndReset: 'PASS',
    instrumentRegistryUpgradeFromPhase12: 'PASS',
    instrumentRegistryNonBypassOwner: 'PASS',
    portfolioCaptureInventoryUpgradeFromPublished16: 'PASS',
    riskCertificationUpgradeFromPublished17: 'PASS',
    riskAdmissionUpgradeFromPublished18: 'PASS',
    riskAdmissionNonBypassOwner: 'PASS',
    riskLifecyclePopulatedUpgradeFromPublished19: 'PASS',
    paperConfigurationNonBypassOwner: 'PASS',
    paperConfigurationPopulatedUpgradeFromPublished35: 'PASS',
    paperFundingNonBypassOwner: 'PASS',
    paperFundingPopulatedUpgradeFromPublished36: 'PASS',
    paperPortfolioNonBypassOwner: 'PASS',
    paperPortfolioPopulatedUpgradeFromPublished37: 'PASS',
    marketTradesNonBypassOwner: 'PASS',
    paperMarketFramesNonBypassOwner: 'PASS',
    marketTradesPopulatedUpgradeFromPublished38: 'PASS',
    paperOrderDraftsNonBypassOwner: 'PASS',
    paperOrderDraftsPopulatedUpgradeFromPublished39: 'PASS',
    paperBookNonBypassOwner: 'PASS',
    paperBookSourceNonBypassOwner: 'PASS',
    paperRiskPortfolioNonBypassOwner: 'PASS',
    paperRiskPortfolioPopulatedUpgradeFromPublished42: 'PASS',
    paperRiskLossNonBypassOwner: 'PASS',
    paperRiskLossPopulatedUpgradeFromPublished44: 'PASS',
    paperOrderRiskNonBypassOwner: 'PASS',
    paperOrderRiskPopulatedUpgradeFromPublished45: 'PASS',
    paperTenantRiskContextNonBypassOwner: 'PASS',
    paperTenantRiskContextPopulatedUpgradeFromPublished49: 'PASS',
    paperRiskEvaluationNonBypassOwner: 'PASS',
    paperReservationVectorsNonBypassOwner: 'PASS',
    paperReservationVectorsPopulatedUpgradeFromPublished50: 'PASS',
    paperReservationVectorsLegacyQuarantine: 'PASS',
    paperReservationStateNonBypassOwner: 'PASS',
    paperReservationStatePopulatedUpgradeFromPublished51: 'PASS',
    paperReservationStateNoInferredHistory: 'PASS',
    paperAtomicAdmissionNonBypassOwner: 'PASS',
    paperAtomicAdmissionPopulatedUpgradeFromPublished52: 'PASS',
    paperAtomicAdmissionFreshAndPopulatedIsolatedReset: 'PASS',
    paperReservationUnknownNonBypassOwner: 'PASS',
    paperReservationUnknownPopulatedUpgradeFromPublished53: 'PASS',
    paperReservationUnknownNoInferredHistory: 'PASS',
    paperWithdrawalBarrierNonBypassOwner: 'PASS',
    paperWithdrawalBarrierPopulatedUpgradeFromPublished54: 'PASS',
    paperWithdrawalBarrierNoInferredHistory: 'PASS',
    paperWithdrawalBarrierFreshAndPopulatedIsolatedReset: 'PASS',
    // BEGIN PAPER RELEASE FLAGS
    paperWithdrawalReleaseNonBypassOwner: 'PASS',
    paperWithdrawalReleasePopulatedUpgradeFromPublished55: 'PASS',
    paperWithdrawalReleaseNoInferredHistory: 'PASS',
    paperWithdrawalReleaseFreshAndPopulatedIsolatedReset: 'PASS',
    // END PAPER RELEASE FLAGS
    // BEGIN PAPER CANCEL FLAGS
    paperUnsentCancellationNonBypassOwner: 'PASS',
    paperUnsentCancellationPopulatedUpgradeFromPublished56: 'PASS',
    paperUnsentCancellationNoInferredHistory: 'PASS',
    paperUnsentCancellationFreshAndPopulatedIsolatedReset: 'PASS',
    // END PAPER CANCEL FLAGS
    // BEGIN PAPER EXECUTION SOURCE FLAGS
    paperExecutionSourceNonBypassOwner: 'PASS',
    paperExecutionSourcePopulatedUpgradeFromPublished57: 'PASS',
    paperExecutionSourceNoInferredHistory: 'PASS',
    paperExecutionSourceFreshAndPopulatedIsolatedReset: 'PASS',
    // END PAPER EXECUTION SOURCE FLAGS
    // BEGIN PAPER ATTEMPT JOURNAL FLAGS
    paperAttemptJournalNonBypassOwner: 'PASS',
    paperAttemptJournalPopulatedUpgradeFromPublished58: 'PASS',
    paperAttemptJournalNoInferredHistory: 'PASS',
    paperAttemptJournalFreshAndPopulatedIsolatedReset: 'PASS',
    // END PAPER ATTEMPT JOURNAL FLAGS
    // BEGIN PAPER EXECUTION RISK FLAGS
    paperExecutionRiskPopulatedUpgradeFromPublished59: 'PASS',
    paperExecutionRiskNoInferredHistory: 'PASS',
    // END PAPER EXECUTION RISK FLAGS
    // BEGIN PAPER PREPARATION INVENTORY FLAGS
    preparationInventoryPopulatedUpgradeFromPublished60: 'PASS',
    preparationInventoryNoInferredHistory: 'PASS',
    // END PAPER PREPARATION INVENTORY FLAGS
    // BEGIN PAPER EXECUTION START FLAGS
    paperExecutionStartUpgradePreserved: true,
    paperExecutionStartResetValidated: true,
    // END PAPER EXECUTION START FLAGS
    // BEGIN PAPER STARTED SOURCE FLAGS
    paperStartedSourceUpgradePreserved: true,
    paperStartedSourceResetValidated: true,
    // END PAPER STARTED SOURCE FLAGS
    // BEGIN PAPER STARTED RISK FLAGS
    paperStartedRiskUpgradePreserved: true,
    paperStartedRiskResetValidated: true,
    paperExecutionCommitUpgradePreserved: true,
    // BEGIN PAPER EXECUTED VALUATION REPORT
    paperExecutionCommitResetValidated: true,
    paperExecutedValuationUpgradePreserved: true,
    paperExecutedValuationResetValidated: true,
    // BEGIN PAPER HISTORICAL INVENTORY FLAGS
    paperExecutedValuationCompiled: executedValuationCompiled,
    paperHistoricalInventoryUpgradePreserved: true,
    paperHistoricalInventoryResetValidated: true,
    paperHistoricalInventoryCompiled: historicalInventoryCompiled,
    // BEGIN PAPER CURRENT RISK FLAGS
    paperCurrentRiskUpgradePreserved: true,
    paperCurrentRiskResetValidated: true,
    paperCurrentRiskCompiled: currentRiskCompiled,
    // BEGIN PAPER CURRENT RISK MARKET FLAGS
    paperCurrentRiskMarketUpgradePreserved: true,
    paperCurrentRiskMarketResetValidated: true,
    paperCurrentRiskMarketCompiled: currentRiskMarketCompiled,
    // END PAPER CURRENT RISK MARKET FLAGS
    // BEGIN PAPER CURRENT ORDER RISK FLAGS
    paperCurrentOrderRiskUpgradePreserved: true,
    paperCurrentOrderRiskResetValidated: true,
    paperCurrentOrderRiskCompiled: currentOrderRiskCompiled,
    paperPostexecutionUpgradePreserved: true,
    paperPostexecutionResetValidated: true,
    paperPostexecutionCompiled: postexecutionCompiled,
    paperPostexecutionPreparedCompiled: postexecutionPreparedCompiled,
    paperPostexecutionStartCompiled: postexecutionStartCompiled,
    paperPostexecutionStopCompiled: postexecutionStopCompiled,
    paperPostexecutionUnknownCompiled: postexecutionUnknownCompiled,
    paperPostexecutionStartAmbiguityCompiled: postexecutionStartAmbiguityCompiled,
    paperPostexecutionStartOriginUpgradePreserved: true,
    paperPostexecutionStartOriginResetValidated: true,
    paperSuccessorExecutionSourceUpgradePreserved: true,
    paperSuccessorExecutionSourceResetValidated: true,
    // END PAPER CURRENT ORDER RISK FLAGS
    // END PAPER CURRENT RISK FLAGS
    // END PAPER HISTORICAL INVENTORY FLAGS
    // END PAPER EXECUTED VALUATION REPORT
    // END PAPER STARTED RISK FLAGS
    paperRiskContextNonBypassOwner: 'PASS',
    paperRiskContextPopulatedUpgradeFromPublished48: 'PASS',
    paperRuntimeNonBypassOwner: 'PASS',
    paperRuntimePopulatedUpgradeFromPublished47: 'PASS',
    paperRiskAuthorityNonBypassOwner: 'PASS',
    paperRiskAuthorityPopulatedUpgradeFromPublished46: 'PASS',
    paperRiskValuationNonBypassOwner: 'PASS',
    paperRiskValuationPopulatedUpgradeFromPublished43: 'PASS',
    paperBookSourcePopulatedUpgradeFromPublished41: 'PASS',
    paperBookPopulatedUpgradeFromPublished40: 'PASS',
    resetStorageMs,
    maintenanceStatementTimeoutMs: 30_000,
    tests: tests.numPassedTests,
  };
  // BEGIN NATIVE PARTITION COHORT_REPORT
  if (proof.mode === 'cohorts') {
    remainingNativeBudget(nativeWindow);
    outcome.status = 'PARTIAL';
    outcome.ownerSuites = 'DELEGATED';
    outcome.nativeCohorts = 'COMPLETE';
    outcome.requiredOwnerJob = 'Native migration owners';
    outcome.authenticatedRuntime = 'DELEGATED';
    outcome.authenticationHardening = 'DELEGATED';
    outcome.requiredAuthJob = 'Auth runtime and faults';
    for (const key of Object.keys(outcome))
      if (key.endsWith('NonBypassOwner') || key === 'nonBypassMigrationOwner')
        outcome[key] = 'DELEGATED';
  }
  // END NATIVE PARTITION COHORT_REPORT
}

async function resetDatabaseProof(fresh) {
  // Reset ONLY the DB name created above, then reapply the same versioned migrations.
  await fresh.end();
  pools.delete(fresh);
  const resetStorageStarted = Date.now();
  await admin.query(`DROP DATABASE ${identifier(databases[0])} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${identifier(databases[0])}`);
  const resetStorageMs = Date.now() - resetStorageStarted;
  await migrate(databases[0]);
  const reset = connect(dbUrl(databases[0]));
  // BEGIN PAPER EXECUTION START RESET_FRESH
  assert.equal(
    (await reset.query('SELECT count(*)::int n FROM ctp_paper.attempt_start')).rows[0].n,
    0,
  );
  await verifyPaperExecutionStartStorage(reset, { ownership: 'STORAGE_ONLY' });
  // END PAPER EXECUTION START RESET_FRESH
  // BEGIN PAPER STARTED SOURCE RESET_FRESH
  await verifyPaperStartedSourceStorage(reset, { ownership: 'STORAGE_ONLY' });
  // END PAPER STARTED SOURCE RESET_FRESH
  // BEGIN PAPER STARTED RISK RESET_FRESH
  await verifyPaperStartedRiskStorage(reset, { ownership: 'STORAGE_ONLY' });
  // BEGIN PAPER EXECUTED VALUATION RESET_RESET
  await verifyPaperExecutionCommitStorage(reset, { ownership: 'STORAGE_ONLY' });
  // BEGIN PAPER HISTORICAL INVENTORY RESET_FRESH
  await verifyPaperExecutedValuationStorage(reset, { ownership: 'STORAGE_ONLY' });
  await verifyPaperHistoricalInventoryStorage(reset, { ownership: 'STORAGE_ONLY' });
  // BEGIN PAPER CURRENT RISK RESET_FRESH
  await verifyPaperCurrentRiskStorage(reset, { ownership: 'STORAGE_ONLY', empty: true });
  // BEGIN PAPER CURRENT RISK MARKET RESET_FRESH
  await verifyPaperCurrentRiskMarketStorage(reset, { ownership: 'STORAGE_ONLY', empty: true });
  // END PAPER CURRENT RISK MARKET RESET_FRESH
  // BEGIN PAPER CURRENT ORDER RISK RESET_RESET
  await verifyPaperCurrentOrderRiskStorage(reset, { ownership: 'STORAGE_ONLY', empty: true });
  // END PAPER CURRENT ORDER RISK RESET_RESET
  await verifyPaperPostexecutionStorage(reset, { nonBypass: false, empty: true });
  await verifyPaperPostexecutionBasisStorage(reset, false);
  await verifyPaperSuccessorExecutionCommitStorage(reset, false);
  await verifyPaperSuccessorTerminalReleaseReset(reset, false);
  await verifyPaperPostexecutionReauthorizationStorage(reset, false);
  // END PAPER CURRENT RISK RESET_FRESH
  // END PAPER HISTORICAL INVENTORY RESET_FRESH
  // END PAPER EXECUTED VALUATION RESET_RESET
  // END PAPER STARTED RISK RESET_FRESH
  assert.equal((await reset.query('SELECT count(*)::int n FROM "user"')).rows[0].n, 0);
  for (const table of [
    'admission_issuance',
    'admission_book_event',
    'admission_book_head',
    'admission_genesis',
    'admission_unknown_event',
  ])
    assert.equal(
      (await reset.query(`SELECT count(*)::int n FROM ctp_paper.${table}`)).rows[0].n,
      0,
    );
  assert.equal(
    (await reset.query('SELECT count(*)::int n FROM ctp_paper.reservation_state_event')).rows[0].n,
    0,
  );
  assert.equal(
    (await reset.query('SELECT count(*)::int n FROM ctp_paper.reservation_debit')).rows[0].n,
    0,
  );
  assert.deepEqual((await reset.query('SELECT state,epoch::text FROM ctp_risk.global_head')).rows, [
    { state: 'PAUSED', epoch: '1' },
  ]);
  assert.equal(
    (await reset.query('SELECT count(*)::int n FROM ctp_risk.policy_head')).rows[0].n,
    0,
  );
  assert.equal((await reset.query('SELECT count(*)::int n FROM ctp_risk.loss_head')).rows[0].n, 0);
  assert.equal(
    (await reset.query('SELECT count(*)::int n FROM ctp_market.snapshot_head')).rows[0].n,
    0,
  );
  assert.equal(
    (await reset.query('SELECT count(*)::int n FROM ctp_registry.current_record')).rows[0].n,
    0,
  );
  assert.equal(
    (await reset.query('SELECT count(*)::int n FROM ctp_registry.version_history')).rows[0].n,
    0,
  );
  assert.equal(
    (await reset.query('SELECT count(*)::int n FROM ctp_paper.configuration')).rows[0].n,
    0,
  );
  assert.equal(
    (await reset.query('SELECT count(*)::int n FROM ctp_paper.configuration_seal')).rows[0].n,
    0,
  );
  assert.equal(
    (await reset.query('SELECT count(*)::int n FROM ctp_paper.initial_funding')).rows[0].n,
    0,
  );
  assert.equal(
    (await reset.query('SELECT count(*)::int n FROM ctp_paper.funding_seal')).rows[0].n,
    0,
  );
  for (const table of ['trade_event', 'trade_seal', 'native_trade_seen', 'trade_head'])
    assert.equal(
      (await reset.query(`SELECT count(*)::int n FROM ctp_market.${table}`)).rows[0].n,
      0,
    );
  return resetStorageMs;
}

async function runAuthenticationAcceptance() {
  const invokedAt = Date.now();
  await run(process.execPath, ['scripts/test-auth-runtime.mjs'], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_MIGRATION_URL: dbUrl(databases[0]),
      DATABASE_URL: dbUrl(databases[0], true),
      DATABASE_AUTH_URL: dbUrl(databases[0], false, false, true),
    },
    secrets,
    echo: true,
    timeoutMs: 120000,
  });
  const authRuntime = JSON.parse(
    await readFile(new URL('../test-results/auth-runtime.json', import.meta.url), 'utf8'),
  );
  assert.equal(authRuntime.status, 'PASS');

  await run(process.execPath, ['scripts/test-auth-hardening.mjs'], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_MIGRATION_URL: dbUrl(databases[0]),
      DATABASE_URL: dbUrl(databases[0], true),
      DATABASE_AUTH_URL: dbUrl(databases[0], false, false, true),
    },
    secrets,
    echo: true,
    // Includes fixed-window mail capacity recovery and paced enumeration.
    timeoutMs: 180000,
  });

  const authHardening = JSON.parse(
    await readFile(new URL('../test-results/auth-hardening-load.json', import.meta.url), 'utf8'),
  );
  assert.equal(authHardening.status, 'PASS');
  for (const report of [authRuntime, authHardening]) {
    assert.ok(
      Date.parse(report.startedAt) >= invokedAt,
      'Auth report must belong to this invocation',
    );
    assert.ok(Date.parse(report.completedAt) >= Date.parse(report.startedAt));
    assert.ok(Date.parse(report.completedAt) <= Date.now());
  }
}

async function runIsolatedAuthenticationProof() {
  const fresh = connect(dbUrl(databases[0]));
  assert.equal((await fresh.query('SELECT count(*)::int n FROM "user"')).rows[0].n, 0);
  assert.equal(
    (
      await fresh.query(
        'SELECT count(*)::int n FROM _prisma_migrations WHERE finished_at IS NOT NULL',
      )
    ).rows[0].n,
    expectedMigrations.length,
  );
  await runAuthenticationAcceptance();
  const authUsersBeforeReset = (await fresh.query('SELECT count(*)::int n FROM "user"')).rows[0].n;
  assert.ok(authUsersBeforeReset >= 100, 'Auth proof must populate real users before reset');
  const resetStorageMs = await resetDatabaseProof(fresh);
  outcome = {
    ...outcome,
    status: 'PASS',
    fresh: 'PASS',
    repeatedDeploy: 'PASS',
    isolatedReset: 'PASS',
    authUsersBeforeReset,
    resetStorageMs,
    migrations: expectedMigrations.length,
    authenticatedRuntime: 'PASS',
    authenticationHardening: 'PASS',
  };
}

try {
  await prepareDatabaseProof();
  if (proof.mode === 'auth') await runIsolatedAuthenticationProof();
  else await runDatabaseProof();
} catch (error) {
  const reason =
    error instanceof Error
      ? secrets.reduce((s, value) => s.replaceAll(value, '[REDACTED]'), error.message)
      : 'Database tests failed';
  console.error(reason);
  outcome = { ...outcome, reason };
  process.exitCode = 1;
} finally {
  for (const pool of pools) await pool.end().catch(() => {});
  // The parent runner removes the entire owned Compose project, even after partial setup.
  // BEGIN NATIVE PARTITION REPORT_NAME
  const reportName =
    proof.mode === 'auth'
      ? 'database-auth'
      : isOwnerProofScope(proof.mode)
        ? 'database-owners'
        : 'database';
  // END NATIVE PARTITION REPORT_NAME
  await report(reportName, {
    ...outcome,
    // BEGIN NATIVE PARTITION REPORT_WINDOW
    nativeWindow,
    // END NATIVE PARTITION REPORT_WINDOW
    completedAt: new Date().toISOString(),
  });
}
