# Current durable-order Risk source

Accepted baseline for the next change: main `b7ec33cd2c2e742cbe004dc07d27969f52c39805` after PR78. Its own-main CI passed 6,675 unit and 41 HTTP tests per OS, 1,528 PostgreSQL tests, 24 owner suites, and 49 writer/capture cases. Migration 71 upgrade/redeploy, reset, compiled restart, all six artifact sets, and audit zero were verified. [Platform 45060423500](https://github.com/dendenden-boop/tradeGPTbot/actions/runs/45060423500), [CodeQL 45060423501](https://github.com/dendenden-boop/tradeGPTbot/actions/runs/45060423501).

Historical source checkpoint: `764d773eaa0a3fa01d9d77e220ade37caed66eea`. All 13 local commands, both CodeQL workflows and all 19 source/PR checks passed. The reports covered 6,602 unit tests per OS, 1,528 PostgreSQL tests, 24 owners, 49 writer/capture cases, migration 71 populated upgrade/redeploy/reset/compiled restart, twelve clean deployments and audit zero. The twelve ZIP digests and run windows, four raw native logs and prior case identities were verified. Protected publication and independent main CI were pending at this checkpoint. [Source Platform 43815054605](https://github.com/dendenden-boop/tradeGPTbot/actions/runs/43815054605), [PR Platform 43815060638](https://github.com/dendenden-boop/tradeGPTbot/actions/runs/43815060638).

Status: PHASE 13 candidate, **IN_PROGRESS / NOT READY FOR PHASE 14**.
The source supplies server-owned capture/evaluation for a second untouched
durable intent over the accepted single-execution book. Atomic postexecution
admission, Risk grants and dispatch remain outside this reader's authority.

## Request and authentication

The server-only `@ctp/paper-engine/risk` entrypoint provides
`createPostgresPaperCurrentOrderRiskSource(options)`. Its fixed `capture`,
`readCurrent` and `advanceLoss` methods use the existing bounded admission
database transport and restricted `ctp_paper_risk_admission` role. Neither a
backend/SQL callback nor caller command, certificate, clock or role is accepted.

The strict request contains exactly `kind: PAPER_CURRENT_ORDER_RISK_CAPTURE`,
`source` (the existing six-field `PAPER_CURRENT_RISK_CERTIFY` selector for the
original execution) and `target: {orderId, intentId, commandHash}`. Method names
select the fixed SQL operation; callers cannot supply a different operation or
evidence graph. Exact tenant/account/PAPER/profile, user-session and permission
epochs remain mandatory. Returned JSON is evidence content, never portable
authorization for a later transaction.

Additive migration 71 introduces private function siblings and a dispatcher.
Published migrations 1–70, the original historical/current readers and all
financial writers remain unchanged. The original readers continue rejecting an
additional target draft. Only the new inventory path allows exactly one selected
target after independently authenticating its real immutable command, binding,
request/command hashes, public intent/order scope, current metadata, allocated
client identity, initial CREATE event and untouched progress. It requires
`CREATED`, version zero, no dispatch, fills, reservation or other native history.
Another unselected draft or unsupported history rejects the entire capture.

The source retains the accepted GLOBAL → tenant/user → sorted account/book/order
lock boundary and market-key/catalog locks. It captures current policies, rules,
capabilities, runtime health, controls, market/FX/liquidity, complete supported
inventory and durable UTC loss evidence. All existing native-time ticker conflict,
freshness, conservative collateral, bounded catch-up and finite-lease guards stay
in force. A new intent uses current rules; the original execution retains its
historical rules. Missing, stale, conflicting or incomplete evidence fails closed.

## Counting and result

The certificate keeps the actual count of all tenant PAPER intents in its captured
minute bucket, including the new durable target. The internal stored-target
calculator removes exactly this authenticated intent from the policy proposal's
starting count when its durable `createdAt` belongs to that bucket; the common
policy then adds the proposal once. It uses certificate creation time, not a
later read clock. A target newer than its certificate or an impossible zero count
is rejected. An older target outside the captured bucket receives no subtraction.
The public pure calculator for an unpersisted proposal retains its original
semantics; no caller-supplied counter adjustment is exposed by either entrypoint.

The immutable result binds the real target command and scope, finite current
certificate and calculation. `EVALUATED` means arithmetic/policy evaluation only.
Existing position, residual order exposure, reservations and holds are counted
once. Fee coverage remains separate. The atomic writer independently repeats
current capture and evaluation in its own bounded transaction.

The server reader includes an immutable `commitmentBasis` when the result is
`EVALUATED`. It binds the selected order, intent and command hash to the exact
executed Portfolio book ID, revision and canonical state hash, and to the
current certificate ID, hash and evaluation deadline. The reader recomputes
spendable quote from the certified Portfolio balance and existing unreflected
holds, then checks both sides of the proposed debit against Risk. The proposal
describes one unreflected `RESERVED` hold. The reservation transaction assigns
the event and hold identities and owns idempotency, the revision compare-and-set
and all durable effects. A rejected evaluation has `commitmentBasis: null`.
Capture remains read-only for holds, balances, positions and the monetary ledger.

The basis includes the exact `nextRevision` for a possible successor.
PostgreSQL derives the book ID and revision from the locked execution capture,
verifies account ownership, hold identity uniqueness and remaining spendable
quote, then projects one additional hold without an assigned identity. The
TypeScript reader verifies that exact revision and projection before COMMIT.
Balances, positions, prior holds and all other Portfolio fields must match the
authenticated state. An UNKNOWN hold, exhausted revision or insufficient
spendable quote blocks the projection.

The fixed capture query calls the authenticated RPC once. PostgreSQL uses that
same result under the same transaction locks to derive the quote debit from the
durable command, current tick and lot, and certified fee model. It computes the
fee ceiling per lot and subtracts each unreflected quote hold once from the
executed Portfolio cash. Capture and reconciliation both require this result
to match the TypeScript asset, debit, prior availability and remaining cash
before COMMIT. A missing result or a discrepancy fails closed. PostgreSQL uses
`numeric` and the wire uses decimal strings.

PostgreSQL also marks the filled quantity at the current price and values any
active residual at its original price bound and tick. The supported graph has
one executed instrument and pristine siblings, so the same exposure contributes
to the instrument, asset, account, and tenant budgets. The residual contributes
one open order, with at most one existing potential position for the instrument.
The query applies both captured policies to the proposed notional, the four
projected exposures, the remaining cash floor, and the open-order, position, and
minute budgets. It adds the durable target to the minute budget only if the
target falls outside the already captured bucket. A successful capture requires
agreement with the TypeScript budget and affirmative SQL limits before COMMIT.

For the same capture, PostgreSQL independently checks the current executable
price bounds, quote notional, identity valuation, leverage, price deviation,
spread and participation-adjusted liquidity against both policies. It compares
the sealed current UTC loss baseline with both realized-loss, total-loss and
drawdown limits. Equality at a positive loss limit blocks admission. A successful
TypeScript result also requires both SQL verdicts and exact agreement on
liquidity before COMMIT. The query uses the source's authenticated data and
accepts no caller-provided amounts or market facts.

PostgreSQL also checks the runtime publication and trading controls from that
certificate. A successful capture requires the exact target owner, matching
configuration seals, permission and user-session epochs, account revision
and all nine healthy dependencies. Probe timestamps must fit the sealed
runtime interval and the certificate lease. The controls require one
RUNNING global kill switch, no stopped tenant kill switch or active pause,
and closed global, tenant and stored circuit breakers.

An independent order check matches the persisted target's instrument and
rule IDs to the captured market key and validates the exact rule revision,
trading status and validity interval. It checks the supported order type,
time in force, base asset, type-specific quantity bounds, lot and limit
price tick without rounding the command. The synthetic capability must
belong to the same runtime publication and certificate lifetime. Both
verdicts must be affirmative before an evaluated capture can commit.

The read-side capture and the reservation writer each obtain current evidence
under their own transaction locks.

The original execution validator currently requires the first execution's book
revision to be the current head and expects a single issuance and hold
watermark. The reservation transaction must add a causal successor that the
database can authenticate while preserving permanent historical replay of the
original execution. Extending the head or adding an issuance without that
proof would break the accepted replay contract.

Additive [migration 72](../../packages/database/prisma/migrations/202611240001_paper_postexecution_reservation/migration.sql)
installs one such successor. It retains every first-execution fill, ledger and
order check and accepts the next head only with the associated certificate,
active debit and Portfolio evidence. A single migration transaction installs
the cause, constraints, fixed SQL proof and the existing two RPC wrappers.

The writer uses the same fixed PostgreSQL proof on a capture made inside its own
transaction. A new key requires the current affirmative Risk proofs. An exact
key replay reauthenticates the original scope and returns the existing durable
receipt ahead of current Risk admission. The receipt identifies the reservation
and cannot serve as a dispatch permit. The active successor includes one
unreflected quote debit and leaves balances, positions and the ledger intact.
Both operations use the two existing restricted RPC names. The diagnostic
requires a completed Prisma deployment of migration 72. The port supports one direct
successor per execution and exposes no route from the API or dispatch service.

The [private server port](../../packages/paper-engine/src/postgres-postexecution-reservation.ts)
checks a fresh write in the same PostgreSQL transaction. It reruns common
Risk and compares the result with the fixed SQL proof and saved debit. It
applies the exact persisted commitment event through the common Portfolio
reducer and verifies the saved watermark, canonical book and hashes. Any
monetary posting, evidence mismatch or expired certificate causes rollback.
The proof stays inside the port. A successful transaction returns the receipt.
An exact replay or restart read checks the durable receipt and does not
recertify expired or replaced policies. A lost COMMIT gives an uncertain
outcome and leaves recovery to an explicit read by the permanent key.

`capture` may persist only the existing nonfinancial loss checkpoints/certificate.
Exact valid source replay preserves certificate identity, revision and clocks.
`readCurrent` cannot create/renew it. `advanceLoss` exposes bounded durable
progress without a grant. Uncertain COMMIT returns no result; explicit restart
read reconciles the durable nonfinancial outcome. Abort/deadline/physical cleanup
remain bounded; no slot is freed before transport settlement and no blind retry
is introduced.

## Historical preparation basis

The private reader uses the original reservation key, origin request and
stored target selector. It authenticates this selection through the existing
restricted reconciliation path and reads the saved certificate, exact target
command, book revision, commitment event and hold watermark in the same
transaction. Only the original untouched CREATED target is in scope.
The read rejects later attempt or execution evidence. A missing key returns
no basis. A conflicting key, book, hold or certificate fails closed.

The TypeScript port checks the saved Risk and Portfolio calculation at the
original commitment timestamp, including the exact successor and zero
postings. The result includes the original validity deadline and the verified
Portfolio state. Exact replay after policy replacement keeps that historical
deadline. A later preparation transaction must obtain fresh Risk, authority
and source evidence. A lost read COMMIT returns uncertainty and permits only
an explicit read after reconnect.

Additive migration 73 installs the reader in the existing reconciliation RPC.
The helper stays private to the migration owner. The RPC preserves its OID and
privileges. The reader has no path to create attempts, reservations, grants,
permits, dispatch or monetary effects. Publication requires the populated
upgrade, redeploy, compiled restart, isolated reset and independent CI.

[Migration 81](../../packages/database/prisma/migrations/202612090001_paper_postexecution_reauthorization/migration.sql)
allows an authorized caller with current epochs to recover the original
reservation after session or account permission rotation. PostgreSQL verifies
current ownership and locks the current permission epoch. The certificate
keeps its original epochs, and the port verifies its original proof at the
original commitment time. Fresh Risk and START remain separately bounded by
the current evidence and original reservation deadlines.

## Fresh Risk before successor preparation

The private calculator takes a historical basis and a separately captured
current snapshot for the same untouched Spot BUY. The supported book head is
the exact successor revision that contains the original hold. A replaced head,
non-active reservation, changed rule identity, or missing position, order, cash
or hold evidence fails closed. The historical Risk deadline and the database
reservation expiry are checked independently. A fresh calculation cannot
extend either.

The calculator removes the exact matched target only from an in-memory copy
used for the common budget projection. It reconciles the projected exposure,
open orders, positions and spendable cash against the current snapshot that
already includes the target. The common policy then rechecks current limits,
rules, capabilities, loss, health, pauses, circuit state and market evidence.
The retained debit must match the conservative price and rounded fee envelope.
The calculation neither changes the frequency bucket nor writes another hold.

The diagnostic PostgreSQL preflight uses the existing restricted
reconciliation RPC. One bounded transaction holds the admission GLOBAL and
tenant locks while it authenticates the original scope and authorization
epochs. It takes shared locks on the stored execution's snapshot and trade
partitions before locking catalog rows. The port authenticates the selected
order, reservation, book, current policy heads, runtime observation and market
publications while those locks are held. Both publications must bind the
current rule and the same instrument. Missing heads, gaps and conflicting
ticker observations fail closed.

A later equivalent ticker observation leaves the selected book and trade clocks
intact. The result expires at the earliest historical, reservation, rule,
runtime or market deadline. A lost COMMIT returns uncertainty.

The same transaction checks the current UTC loss head against the complete
checkpoint linked to the reservation certificate. It revalidates the original
funding flows and realized fees and folds up to 128 unconsumed snapshot events
in memory. A gap, conflicting native mark, changed economic history, excess
batch or day mismatch fails closed. The TypeScript port independently checks
the projection and reprices the executed quantity. The successor hold leaves
the book's economic balances intact. The result expires with its sources or
at the UTC boundary and leaves the stored loss head and its cursor intact.

The diagnostic now closes the tenant account and book inventory under the same
locks. Each sibling book must match its authenticated pristine inventory, and
the target must have the exact successor book and active hold. It rereads the
intent frequency window and the issued capability, fixed to the model and the
original deadline. A changed account, extra target draft, additional attempt,
unrecognized reservation or replaced capability fails closed.

The private Risk check builds the current snapshot and budget from these facts
before COMMIT. It reprices the retained position, counts the stored successor
order and debit once, subtracts unreflected holds from available cash and uses
the current policy and loss evidence. The result identifies the existing order
and reservation. A tightened policy can reject the check while the original
hold stays active. The original deadline still bounds any result, and an
uncertain COMMIT returns no result.

## Durable successor PREPARED

The PostgreSQL writer repeats the current capture under the same locks.
It runs fixed database Risk arithmetic over current rules, market, loss,
health and both policy heads. It verifies that the recomputed debit and notional
match the original issuance and that the cash after the debit matches the
current book. The proof binds the order, reservation, book revision, policies,
runtime observation, market publications and loss projection. A direct RPC call
through the restricted database role must pass this check too. TypeScript
independently recomputes Risk and validates the `PREPARED` descriptor before
COMMIT. A fresh result expires at the earliest verified deadline.

The writer uses a private append-only journal for the exact reserved successor.
Its `PREPARED` descriptor uses the existing attempt format and retains the
original command, client ID, admission sequence, decision, reservation and
expiry. The preparation key is permanent in this journal, and only one key can
prepare an intent or reservation. Every read and replay reauthenticates current
ownership and epochs. Exact replay returns the immutable descriptor even after
the original rule or lease expires. An uncertain COMMIT returns no descriptor.
The explicit read by the same key can recover a durable result after reconnect.

The journal and its helpers are private to the migration owner. The existing
pristine START and STOP handlers do not read this journal. PREPARED records no
START event, transport permit, cash or Portfolio update. [Additive migration
74](../../packages/database/prisma/migrations/202611290001_paper_postexecution_prepared/migration.sql)
installs the journal and helpers through the two existing RPCs. Existing
reservations gain no PREPARED history during deployment.

## Durable successor START

[Migration 75](../../packages/database/prisma/migrations/202611290002_paper_postexecution_start/migration.sql)
installs an immutable `PREPARED` → `STARTED` transition in a separate journal.
The journal starts empty on existing databases. It takes the
reservation, preparation and START keys with the original order selector. It
locks the same tenant and source data as preparation and reauthenticates the
exact durable attempt. A new START recaptures market, policy, runtime, book and
UTC loss evidence and repeats Risk against the retained reservation in the same
transaction. The START clock must fall inside the original admission window and
both the PREPARED and current proof deadlines. The command, book and debit must
match the original attempt. The port independently verifies the current proof
and derives the same revision-2 state before COMMIT.

One permanent key can START the attempt. Exact replay and explicit read recover
the original event and server clock even after rule retirement or expiry.
Current ownership and authorization are required for either operation. A lost
COMMIT returns uncertainty and requires explicit reconciliation. The START
history carries no dispatch permit.

## Successor NOT_SENT before START

Additive [migration 76](../../packages/database/prisma/migrations/202611300001_paper_postexecution_not_sent/migration.sql)
installs the pre-start barrier and leaves existing PREPARED and START history
intact. It authenticates the exact durable PREPARED attempt and current
ownership and authorization epochs before looking up the stop key. It
records the server time, reason and
revision-2 NOT_SENT state without requiring fresh Risk or a live admission
lease. The reason records why the caller elected to stop this attempt.

START and NOT_SENT use the same GLOBAL → tenant → user lock sequence and
reciprocal insert guards under READ COMMITTED. An existing START blocks a
stop. An existing stop blocks START before current Risk can return a policy or
expiry error. Exact replay retains the original stop event and conflicting
keys or reasons fail closed. Uncertain COMMIT grants no result and requires
an explicit authorized read. The private Paper port independently derives
the stop state from the authenticated PREPARED record before COMMIT. The
reservation, debit and Portfolio hold are retained.

## Successor UNKNOWN after a durable START

[Migration 77](../../packages/database/prisma/migrations/202611300002_paper_postexecution_unknown/migration.sql)
records `STARTED` → revision 3 `UNKNOWN` with reason `AFTER_START`. The request
selects the exact reserved order, preparation key, START key and a permanent
UNKNOWN key. The transaction authenticates the current tenant, target and
authorization epochs and reads the original durable START under the existing
tenant lock. PostgreSQL derives the event identity and timestamp. The original
START time and command are retained. One attempt can record one UNKNOWN.

Exact replay and explicit reconciliation recover the same event after rule
retirement. A changed key or predecessor conflicts. NOT_SENT remains terminal.
A lost START COMMIT reply calls for an exact START read. If it is missing,
the UNKNOWN route returns no outcome and the reservation remains held. A lost
UNKNOWN COMMIT reply calls for an explicit UNKNOWN read with the same key.

The migration couples the attempt event with private reservation revision 2,
the full UNKNOWN hold, the Portfolio evidence and outbox, and the next sealed
book revision in one transaction. The common PAPER reservation row retains
its original ACTIVE envelope and immutable debit. The private journal holds
the operative UNKNOWN status, and the hold watermark fences the funds at the
same event timestamp. The change creates no monetary posting or release.

Historical reserve, preparation and START reads recover their original state.
Historical preparation basis derives the old watermark from the verified
reservation event. Fresh preparation rejects the newer UNKNOWN book head.
The pristine reservation UNKNOWN route remains isolated from this cause.
The private Paper port verifies the historical START and derives revision 3
before COMMIT. Any future execution writer must consult the current journal
state. A historical START replay has no permit.

## Durable request before successor START

Additive migration 78 binds a permanent START key to the authenticated PREPARED attempt before
the worker attempts START. The request uses server time within the original
admission window. Its immutable receipt grants no transport authority. The
START writer rejects a request from its own transaction so the prerequisite
must survive an independent COMMIT. Older attempts without a request retain
the migration-77 behavior. [Migration 78](../../packages/database/prisma/migrations/202612030001_paper_postexecution_start_ambiguity/migration.sql)

The private port's `recordReservedSuccessorStartRequest` writes the request
in its own bounded database transaction. Reconciliation via
`readReservedSuccessorStartRequest` reads the request and the exact durable START under the same
tenant lock at READ COMMITTED. Losing the outbound COMMIT can leave the
request with a missing START. Losing the server reply after COMMIT can leave
the request with a confirmed START. An unresolved request blocks substitution
and NOT_SENT, keeping the original reservation and hold in full. A request
alone cannot establish that START was attempted. The read returns `null`
for a missing request and `started: null` for a saved request with a missing
START. The port validates the requested time inside the original lease,
checks that a returned START follows the recorded request, and compares the
two nested PREPARED packets before returning any state.

## Successor UNKNOWN without a durable START

Migration 78 adds an explicit recovery operation for the authenticated server actor. In
one READ COMMITTED transaction it locks the tenant, verifies the exact
independently committed request and reconciles the selected START key. If
START has already committed, recovery rejects and the AFTER_START path
remains authoritative. If START is missing, the ambiguity operation closes
the handoff. Once it commits, the original START key and NOT_SENT cannot
advance that attempt. A missing START read by itself has no side effects.

The original PREPARED produces attempt revision 2 with `startedAt: null`
and reason `AMBIGUOUS_START_COMMIT`. The same event advances the private
reservation state and the Portfolio hold to UNKNOWN, seals the new book
revision and records one outbox entry. The full debit stays reserved. A
failed write rolls the whole transition back. Exact replay verifies the
stored request, attempt and collateral chain before returning the committed
result. `markReservedSuccessorUnknownWithoutStart` rederives revision 2 from
the same PREPARED and the accepted request clock before COMMIT. An uncertain
COMMIT returns no state. `readReservedSuccessorUnknownWithoutStart` recovers
the durable outcome through a read transaction. Successor execution and
independent CI remain acceptance work.

## Calculation for a direct successor after START

The internal `calculatePaperSuccessorStartedTransition` replays the accepted
first transition at its original clock. It requires that order to be terminal
with its reservation released. The input Portfolio must equal the resulting
book plus exactly the successor's original unreflected quote hold, including
all prior fill identities. It rejects a reused hold ID, insufficient cash,
unknown collateral, and a change of account, instrument or model. The
successor's reservation must follow the predecessor execution, and its
START descriptor must be exact. The two certificates use independent
sequence counters, so equality or ordering between those counters cannot
establish lineage.

The calculation requires an unused frame with a different trade ID and a
strictly newer native book. Reissuing a trade or snapshot under a different
publication cannot reset its allowance. Native sequences compare as integers
without rounding. If both snapshots lack a native sequence, strictly advancing
exchange times are required. The two historical modes cannot mix. A repeated
adapter snapshot label is compatible with a strictly newer native sequence.

The calculation derives new fills, postings, order progress and the exact
remaining or released collateral with the existing Portfolio and debit math.
A latency wait preserves the book and the full hold. The original first-order
calculation retains its pristine-book checks. Scope is one direct Spot BUY on
a new trade after a terminal predecessor. Continued execution after a partial
fill, shared reuse of an existing trade, and further orders require separate
durable inventory and allocation contracts.

The calculation accepts content only. Before persisting any effects, the
private writer must authenticate both attempts, check the exact current book,
verify the committed request and START against the UNKNOWN and NOT_SENT
barriers, re-evaluate current Risk and allocate the trade once. Permanent
replay, postings, order progress, hold changes and recovery must commit in
the same PostgreSQL transaction.

## Native execution source diagnostic

The [migration 80 SQL](../../packages/database/prisma/migrations/202612080002_paper_successor_execution_source/migration.sql)
installs the previously isolated calculation and one read operation in the
existing restricted reconciliation RPC. The existing caller authorization
and lock order apply. The request contains only the durable selector. The operation
requires a separately committed START request and its exact saved START.
NOT_SENT and both UNKNOWN journals block the operation under the tenant lock.

An insert trigger records the full ID of the outer PostgreSQL transaction
alongside the new START event. The source requires that record and rejects
the transaction that wrote it, including when START ran below a released
savepoint. Rolling back START also rolls back the record. Historical STARTs
without a record stay available through the existing reconciliation RPC.
Migration 79 moves this journal and its insert trigger into the deployed
schema. The read operation requires a record from that journal. Existing STARTs
retain their historical read behavior and lack the provenance required for
execution. The migration installs no new RPC.

The read rechecks current Risk with the locked market, policy, runtime and
UTC loss evidence. It reconstructs the sealed predecessor input, the current
Portfolio, the original debit and live watermark, and both the original
certificate market and current unused native trade. It rejects a trade
already allocated by the predecessor writer. The result contains a deadline,
the inputs and the effects derived independently by PostgreSQL. The SQL
replays the predecessor, verifies the exact successor hold and checks native
market sequence progression. It reuses the published Spot BUY calculation for
the incremental fills, postings and reservation. It then adds the new cash
and position amounts to the existing book, retaining its basis, fees and
pending fill history. Waiting keeps the existing book and hold intact.

The read operation conveys no allocation or financial authority. The staging
and writer fixtures remain in isolated PostgreSQL tests and use the read to
check both transaction boundaries before committing liquidity and effects together.

## Successor liquidity claim before COMMIT

The isolated staging fixture takes only the execution key and saved
selectors. It obtains the authenticated source under the existing locks.
A waiting result creates no claim. An eligible result records the execution,
attempt, reservation, previous book revision, expected portfolio hash and
native trade identity. Unique constraints cover the execution key, attempt,
reservation and tenant/account/configuration/trade identity.

The deferred PostgreSQL constraint requires the corresponding execution
commit and the same native allocation, before and after frames, source
clocks and calculated effects. It also invokes the existing financial
validator. A failed check rolls back the claim with the transaction. The
fixture installs after migration 80 in a disposable database. The
claim alone cannot advance the order or consume the trade.

## Atomic direct successor execution in PostgreSQL

The [test-only writer](../../packages/database/test/fixtures/paper-successor-execution-writer.sql)
installs after the claim in a disposable database. It admits one direct
Spot BUY successor of a terminal pristine execution. The existing execution
trigger writes the order history, fills, fees, balanced ledger postings, the
reservation state, the Portfolio revision and the native allocation from the
server-derived effects. The claim and those rows commit together. The
deferred checks verify both executions against the same book history and
match the accounting and allocation rows to the sealed receipts.

The restricted RPC authenticates the current caller and locks the target
before looking up the execution key. An exact replay returns the original
receipt and effects without running live market admission again. A conflicting
selector for the same key fails. Following a lost COMMIT reply, the caller
can use the read RPC on a fresh connection with the exact selector. The
original pristine receipt remains readable after the successor commits.

The internal TypeScript port binds each response to the original selector.
PostgreSQL checks the current authorization and returns the stored semantic
selector without authorization epochs. Before COMMIT the port verifies both
orders, recalculates the effects at the recorded execution time, and compares
the order, reservation, Portfolio, fills, and accounting receipt with the
response. Callers receive the immutable receipt after COMMIT. A lost COMMIT
response returns an uncertain error. The separate read can recover the original
receipt after the market evidence expires without repeating the write.

The fixture proved one eligible fill path. [Migration 82](../../packages/database/prisma/migrations/202612090002_paper_successor_execution_commit/migration.sql)
installs this writer behind the existing restricted server RPC. It seeds
no enabled accounts. Both the activation and claim tables use forced tenant
RLS and deny the runtime role direct access. There is no standalone staging
route. A successful write consumes the unique attempt and reservation claim
in the same transaction as the accounting, and a replay checks current
authorization before reading the exact existing result. The private port
has no application dispatch registration.

[Migration 83](../../packages/database/prisma/migrations/202612100001_paper_successor_terminal_release/migration.sql)
ties a terminal release to the exact original reservation and durable
evidence. It accepts database-observed expiry before handoff, durable
`NOT_SENT`, or a durable `UNKNOWN` with no execution claim or accounting
effects under the admission lock. An unresolved handoff retains its hold.
The terminal receipt and Portfolio tombstone commit together and fence
further execution. The original risk reservation remains sealed history.
An exact readback needs current authorization and makes no monetary write.
Continuation after partial fills and independent CI remain acceptance work.
PAPER/LIVE financial dispatch and positive native collateral credit remain
disabled.

## Acceptance boundary

Tests cover genuine durable target authentication, count-once semantics, current
rule replacement and retirement, original-reader rejection, conflicting selectors,
extra drafts, pause/permission gates, concurrent capture and lost-COMMIT restart
without additional financial effects. Migration 72 acceptance includes populated
71→72 upgrade/redeploy, readback of the original execution, restricted owners,
compiled reopen, reset and full Ubuntu/Windows/native/Docker/CodeQL CI.

LIVE and financial PAPER dispatch, positive native collateral credit and PHASE 14
remain disabled. Native AMEND remains Binance Spot TESTNET only. Real private
exchange acceptance, crash/backup restore and production soak are not claimed.
