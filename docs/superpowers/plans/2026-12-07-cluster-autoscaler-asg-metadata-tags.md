# Cluster Autoscaler ASG Metadata Tags Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publish each Cluster Autoscaler-managed EKS pool's effective labels and taints as node-template tags on its backing ASG.

**Architecture:** Extend the existing `createEksAutoscaling` ASG-tag resource path. Share the effective-label helper used by EKS NodeGroup generation, add one non-propagating `aws.autoscaling.Tag` per effective label and configured taint, and validate generated tag key lengths, the known ASG tag count, and duplicate taint keys before resource registration. This is cluster graph behavior; it requires no new public option.

**Tech Stack:** TypeScript, Pulumi AWS provider, Vitest, Pulumi mocks.

**Spec:** `docs/superpowers/specs/2026-12-07-cluster-autoscaler-asg-metadata-tags-design.md`

## Global Constraints

- Apply node-template ASG tags only to EKS pools with `scaling.mode === "cluster-autoscaler"`.
- Use tag keys `k8s.io/cluster-autoscaler/node-template/label/<key>` and `k8s.io/cluster-autoscaler/node-template/taint/<key>`.
- Label tag values equal the NodeGroup label value; taint tag values are `<value>:<effect>`.
- Set `propagateAtLaunch: false` on every node-template tag.
- Reject CA-managed pools with duplicate taint keys, since an ASG's tag map cannot represent multiple values for one taint key.
- Preserve the existing Cluster Autoscaler discovery and Nimbus ownership tags.
- Make no changes to IAC, live clusters, or unrelated AWS pool behavior.
- Stack on PR #53 (`axl-eb34a6ae`) and target the follow-up PR at PR #53.

## Review Focus

- The generated labels exactly match EKS NodeGroup labels, including Nimbus's stable placement label.
- The Cluster Autoscaler taint value encodes both taint value and effect.
- Every metadata tag binds to the right pool's backing ASG and depends on its NodeGroup.
- Metadata tags never propagate to launched EC2 instances.
- AWS's 128-character tag-key limit and 50-tag limit for known Nimbus ASG tags are validated before resource registration. EKS and other ASG tags consume the remaining quota.
- The mixed example uses Arm managed instances with the cluster-wide `AL2023_ARM_64_STANDARD` AMI.
- Fixed and Karpenter pools are unaffected; existing ownership/discovery tags remain.

## File Structure

- `src/aws/eks-autoscaling.ts`: validate metadata and register ASG tags.
- `src/aws/cluster.ts`: provide the shared effective-label helper used by both NodeGroup and ASG-tag generation.
- `tests/unit/aws-cluster.test.ts`: verify resource graph behavior with Pulumi mocks.
- `docs/providers/aws.md`: explain scale-from-zero metadata tags and constraints.
- `docs/examples/aws.md`: add a scale-from-zero Arm managed pool with labels and taints and use the same Arm AMI for both managed pools.
- `docs/superpowers/specs/2026-12-07-cluster-autoscaler-asg-metadata-tags-design.md`: approved design contract.

## Tasks

### Task 1: Tag CA-managed ASGs with effective labels and taints

**Files:** `src/aws/eks-autoscaling.ts`, `tests/unit/aws-cluster.test.ts`, `docs/providers/aws.md`, `docs/examples/aws.md`.

- [ ] Add Pulumi-mock test for a min-zero CA-managed pool with caller label, Nimbus placement label, and `dedicated=burst:NoSchedule` taint. Assert exact ASG tag keys/values, `propagateAtLaunch: false`, group binding, and dependency.
- [ ] Run the focused test and confirm it fails because node-template ASG tags are not registered.
- [ ] Implement label/taint tag creation with the existing `aws.autoscaling.Tag` pattern; keep discovery and ownership tags as-is.
- [ ] Validate generated tag keys against AWS's 128-character key maximum and reject duplicate CA-managed taint keys before any resource registration; test each failure clearly and assert no resources register.
- [ ] Reject a known Nimbus count above 50 before registering resources. Count node-template tags, including the placement label, together with the cluster ownership and Cluster Autoscaler discovery tags. Verify a 51-tag fixture registers no resources.
- [ ] Add coverage for empty custom metadata, non-CA fixed/Karpenter pools, and preservation of existing ownership/discovery tags.
- [ ] Run focused tests, full unit suite, typecheck, lint, format, and diff checks.
- [ ] Document how scale-from-zero tags work, their `propagateAtLaunch: false` behavior, AWS key and count limits, remaining quota for tags from other sources, the duplicate-taint-key constraint, and the sample Arm label/taint pool.
- [ ] Commit the implementation with a conventional `fix(aws): propagate CA node metadata to ASGs` message.

## Verification

The Pulumi mock test is the offline preview assertion: it checks that preview resource registration for a min-zero CA-managed pool contains both label tags and its taint tag. Do not run IAC previews/applies or change live AWS resources.
