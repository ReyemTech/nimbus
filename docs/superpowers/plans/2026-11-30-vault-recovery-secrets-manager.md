# Vault Recovery Shares in Secrets Manager Implementation Plan

> **For agentic workers:** Implement the approved Axle plan task by task. Use test-first cycles and record verification before completion.

**Goal:** Persist Vault auto-unseal recovery shares to an explicitly configured AWS Secrets Manager secret without exposing them to Pulumi state/outputs or Kubernetes objects.

**Architecture:** The Vault bootstrap sidecar initializes/configures Vault and hands only the recovery-share payload through a memory-backed pod volume to a small AWS CLI companion container. An EKS Pod Identity role writes that payload to a Pulumi-created secret container. For this opt-in mode, the initial root token is held only in process memory, used for one-time setup, then revoked; later starts skip one-time setup.

**Tech Stack:** TypeScript, Pulumi AWS/Kubernetes, Vault Helm, EKS Pod Identity, AWS CLI v2, Vitest.

**Spec:** Approved Axle task `01a22e7c-a9a3-77f4-bd86-6d5dea855bab`.

## Global Constraints

- Recovery persistence is opt-in; omitted configuration preserves existing behavior.
- Recovery share values and the initial root token must never enter Pulumi inputs/outputs/state, Kubernetes ConfigMaps/Secrets, or logs.
- The runtime role can write only to the configured recovery secret.
- Use EKS workload identity; do not create IAM users or long-lived access keys for this feature.
- No live Vault or AWS operations.

## Review Focus

- Enabling persistence on an already initialized Vault must migrate existing recovery material and revoke the persisted initial root token after setup.
- A partial initialization or failed secret write must not log recovery shares or revoke the only usable root token.
- AWS permission policy must be scoped to the single configured secret and ordered before the pod identity association and Vault release.
- Non-EKS clusters and non-AWS unseal configurations must fail with clear errors when AWS recovery persistence is requested.
- Pod restarts after initialization must not require or recreate the root token.

### Task 1: Typed API and EKS resources

**Files:** `src/platform/interfaces.ts`, `src/platform/index.ts`, `src/index.ts`, `src/platform/stack.ts`, `src/platform/components/vault-recovery.ts`, `src/platform/components/vault.ts`, `tests/unit/vault-recovery.test.ts`, `tests/unit/platform-stack.test.ts`.

- [x] Add `IVaultRecoveryStorageConfig` with an `aws-secrets-manager` variant and explicit `secretName`; add optional `IVaultConfig.recoveryStorage`.
- [x] Add hermetic tests for opt-in validation, secret metadata without a value, exact-resource IAM permissions, and the EKS Pod Identity association.
- [x] Thread `ICluster` into `deployVault`; validate AWS EKS and AWS KMS configuration; create secret metadata, IAM role/policy, Pod Identity Agent dependency, and association.
- [x] Run focused tests and typecheck.

### Task 2: Safe capture and root-token lifecycle

**Files:** `src/platform/components/vault.ts`, `tests/unit/vault-recovery.test.ts`, `tests/unit/platform-stack.test.ts`.

- [x] Test the memory-backed payload handoff, AWS CLI writer, absence of recovery payloads in Pulumi/Kubernetes resources, and root-token revocation order.
- [x] Add the shared memory-backed volume and separate non-root AWS CLI writer. Persist only recovery shares through `PutSecretValue`; suppress command output and never enable shell tracing.
- [x] Keep the initial root token and init response in process memory in secure mode, use it for one-time setup, capture shares, then revoke and clear it. Migrate legacy PVC material before cleanup.
- [x] Preserve the existing bootstrap path when `recoveryStorage` is omitted.
- [x] Run focused Vault tests and typecheck.

### Task 3: Documentation and complete verification

**Files:** `docs/secrets.md`.

- [x] Document the typed configuration, IAM access, safe operator retrieval, recovery-share rotation, root-token lifecycle, migration, restart failure recovery, and manual 1Password escrow.
- [x] Add an EKS usage example without secret values.
- [x] Run focused tests, all 1,109 unit tests (one integration test skipped), typecheck, lint, format check, and build.
- [x] Review the final diff for secret-value paths and confirm acceptance criteria against source and tests.

## Review / implementation rulings

- Secure persistence remains explicitly opt-in to preserve existing stacks and avoid changing Vault initialization during unrelated updates.
- 1Password is not written to from Nimbus because a pre-existing Connect endpoint and credential contract are not available in the current API; document manual secure export instead.
- The AWS CLI companion uses AWS CLI's documented `file://` secret input path and Pod Identity credentials.
