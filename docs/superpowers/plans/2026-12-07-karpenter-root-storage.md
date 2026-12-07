# Configurable Karpenter Root Storage Implementation Plan

> **For agentic workers:** Use the subagent-driven workflow; implement only after the Axle plan is approved.

**Goal:** Let AWS EKS callers configure the shared Karpenter EC2NodeClass root volume as encrypted gp3 with a chosen GiB size.

**Architecture:** Add one Karpenter-level root-volume option because Nimbus creates a single EC2NodeClass shared across all Karpenter pools. When omitted, leave `blockDeviceMappings` unset so Karpenter keeps its AL2023 defaults; when supplied, render one `/dev/xvda` root mapping.

**Tech Stack:** TypeScript, Pulumi AWS/Kubernetes resources, Vitest, Karpenter AWS provider v1.15.3 schema.

**Spec:** Axle task `01a24ea5-b74c-733f-a844-ccc2eb34a6ae`.

## Global Constraints

- Only Nimbus AWS EKS Karpenter resources are in scope; do not modify IAC, preview/apply a cluster, or alter live resources.
- Omitted root-volume configuration must preserve the existing EC2NodeClass and Karpenter AL2023 defaults.
- The Karpenter EC2NodeClass is shared by all Karpenter pools in one cluster; this setting is cluster-wide.
- Follow the pinned v1.15.3 CRD: gp3 `volumeSize` accepts `1Gi` through `16384Gi`.

## Review Focus

- Omitted configuration must produce no `blockDeviceMappings` override; test the default NodeClass.
- A configured root volume must be marked as the root and use gp3; test exact generation.
- Sizes outside integer 1–16384 GiB and non-boolean flags must fail before resource registration; test boundaries and invalid values.
- Setting root storage without any Karpenter pool must fail rather than be silently ignored; test zero-resource failure.
- Multiple Karpenter pools share one NodeClass and therefore the same root volume; document this and test that one mapping is emitted.

---

### Task 1: Configure the shared Karpenter root volume

**Files:**
- Modify: `src/aws/cluster.ts` — define/export `IKarpenterRootVolumeOptions` and add `karpenter.rootVolume` to `IEksOptions`.
- Modify: `src/factories/types.ts` — expose the same option on public `IAwsProviderOptions.karpenter`.
- Modify: `src/aws/index.ts` and `src/index.ts` — export the public option type.
- Modify: `src/aws/eks-autoscaling.ts` — validate before resource creation and emit the NodeClass mapping.
- Test: `tests/unit/cluster-scaling.test.ts`, `tests/unit/aws-cluster.test.ts`.
- Docs: `docs/providers/aws.md`, `docs/examples/aws.md`.

**API:**
```ts
export interface IKarpenterRootVolumeOptions {
  readonly sizeGiB: number;
  readonly encrypted?: boolean;
  readonly deleteOnTermination?: boolean;
}
```
Expose as `providerOptions.aws.karpenter.rootVolume`. Emit `volumeType: "gp3"`; default `encrypted` and `deleteOnTermination` to `true` when configured. Omission leaves the NodeClass mapping absent.

- [ ] Add tests for absent defaults, an 80 GiB encrypted gp3 root mapping, optional flag overrides, a single mapping shared by multiple pools, invalid sizes/flags, and configuration without a Karpenter pool.
- [ ] Run focused tests and verify invalid configurations register no resources.
- [ ] Implement the typed option, runtime validation, and conditional EC2NodeClass mapping.
- [ ] Run focused tests, full tests, typecheck, lint, formatting, and `git diff --check`.
- [ ] Document the cluster-wide shared NodeClass scope and that changing its storage can drift/recycle existing Karpenter nodes.
- [ ] Commit the implementation.
