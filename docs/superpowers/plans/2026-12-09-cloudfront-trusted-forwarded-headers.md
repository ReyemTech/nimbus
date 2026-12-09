# CloudFront Trusted Forwarded Headers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an opt-in Traefik CloudFront entrypoint that trusts forwarded headers only from explicitly configured or Nimbus-derived private subnet CIDRs.

**Architecture:** Expose private subnet CIDRs through AWS network and EKS cluster results, then resolve them for a typed Traefik CloudFront option. Configure a separate Traefik entrypoint and Service port, validating CIDRs and keeping `web` and `websecure` behavior unchanged.

**Tech Stack:** TypeScript, Pulumi AWS/Kubernetes, Traefik Helm chart, Vitest, Markdown documentation.

**Spec:** `docs/superpowers/specs/2026-12-09-cloudfront-trusted-forwarded-headers-design.md`

## Global Constraints

- The feature is opt-in; when unset, generated chart values and Service ports remain unchanged.
- `cloudfront` is a dedicated Traefik entrypoint with a default port of `8081`.
- Explicit `trustedCidrs` takes precedence; otherwise derive CIDRs from Nimbus-owned AWS private subnets when available.
- Fail with an actionable error if enabled with no resolvable trusted CIDRs; reject empty lists, malformed CIDRs, `0.0.0.0/0`, and `::/0`.
- Never enable forwarded-header `insecure` trust or broaden trust on `web` or `websecure`.
- The feature configures Traefik only; callers still manage CloudFront VPC Origin HTTP port, NLB listener, and NLB security-group access.
- Do not make live cluster changes.

## Review Focus

- CIDR validation must reject malformed, empty, and trust-all ranges; test each class.
- Explicit CIDRs must win over derived subnet CIDRs; assert the emitted values contain only the explicit list.
- Existing or externally managed clusters have no inferred subnet CIDRs; assert enabled configuration fails with actionable guidance.
- The separate listener must not change existing listeners; assert default values are byte-for-byte structurally unchanged and opt-in values leave `web`/`websecure` without trusted IP settings.
- The custom port must appear consistently in Traefik's entrypoint and exposed Service port; assert both use 8081 by default and the supplied port when overridden.

---

### Task 1: Expose private subnet CIDRs through AWS result types

**Files:**

- Modify: `src/network/interfaces.ts`
- Modify: `src/aws/network.ts`
- Modify: `src/cluster/interfaces.ts`
- Modify: `src/aws/cluster.ts`
- Test: `tests/unit/aws-network.test.ts`
- Test: `tests/unit/aws-cluster.test.ts`

**Interfaces:**

- Produces: optional `INetwork.privateSubnetCidrs?: pulumi.Output<ReadonlyArray<string>>` and optional `ICluster.privateSubnetCidrs?: pulumi.Output<ReadonlyArray<string>>`.
- `createAwsNetwork()` derives the output from the private `aws.ec2.Subnet` resources' `cidrBlock` values, following the same readiness/dependency path as `privateSubnetIds`.
- `createEksCluster()` forwards `network.privateSubnetCidrs` to the returned cluster object. Other providers and externally supplied cluster/network objects remain source-compatible because both fields are optional.

- [ ] **Step 1: Add network output assertions**

Add `exposes private subnet CIDRs in the configured subnet order` in `tests/unit/aws-network.test.ts`. Create an AWS network with two explicit private subnets and assert `privateSubnetCidrs` resolves to those two CIDR strings in order. Configure the subnet mock to expose each resource's `cidrBlock`; retain the current readiness behavior.

- [ ] **Step 2: Run the focused network test**

Run: `npx vitest run tests/unit/aws-network.test.ts`
Expected: the new assertion fails because `INetwork` and the factory do not expose `privateSubnetCidrs`.

- [ ] **Step 3: Add typed CIDR outputs**

Add the optional output to `INetwork` and calculate it from the subnet resources in `createAwsNetwork()`. Ensure the output is based on the same `privateSubnets` collection used for private subnet IDs.

- [ ] **Step 4: Add EKS cluster propagation assertion**

Add `exposes network private subnet CIDRs on the EKS cluster result` in `tests/unit/aws-cluster.test.ts`. Create an EKS cluster with a network whose `privateSubnetCidrs` is a mocked output and assert the returned cluster contains those CIDRs. Update the test's AWS subnet mocks if required to expose `cidrBlock`.

- [ ] **Step 5: Propagate the output through the cluster result**

Add the optional field to `ICluster` and set `privateSubnetCidrs: network.privateSubnetCidrs` in the object passed to `withClusterFluentOperations()` in `src/aws/cluster.ts`.

- [ ] **Step 6: Run focused tests and typecheck**

Run: `npx vitest run tests/unit/aws-network.test.ts tests/unit/aws-cluster.test.ts`
Run: `npm run typecheck`
Expected: both commands pass.

### Task 2: Add the typed CloudFront Traefik entrypoint and safe CIDR resolution

**Files:**

- Modify: `src/platform/interfaces.ts`
- Modify: `src/platform/index.ts`
- Modify: `src/index.ts`
- Modify: `src/platform/components/traefik.ts`
- Modify: `src/platform/stack.ts`
- Test: `tests/unit/platform-stack.test.ts`

**Interfaces:**

- Produces: `ICloudFrontTraefikConfig` with `enabled?: boolean`, `port?: number`, and `trustedCidrs?: ReadonlyArray<string>`; default `enabled` is false and default `port` is 8081.
- Produces: `ITraefikConfig extends IPlatformComponentConfig` with `cloudFront?: ICloudFrontTraefikConfig`; `IPlatformStackConfig.traefik` uses `ITraefikConfig`.
- Export both new interfaces through the platform barrel and package root so consumers can import the typed option.
- Produces: `resolveCloudFrontTrustedCidrs(config: ICloudFrontTraefikConfig, clusterPrivateSubnetCidrs?: pulumi.Output<ReadonlyArray<string>>): pulumi.Output<ReadonlyArray<string>>` in `src/platform/components/traefik.ts`. It validates explicit lists synchronously, otherwise validates resolved subnet CIDRs in `.apply()` and throws if that output is empty.
- Consumes: `ICluster.privateSubnetCidrs` from Task 1. Append `clusterPrivateSubnetCidrs?: pulumi.Output<ReadonlyArray<string>>` as the final `deployTraefik()` parameter to preserve current argument order.

- [ ] **Step 1: Add focused failing configuration tests**

In `tests/unit/platform-stack.test.ts`, add these named cases and assertions:

- `leaves Traefik chart values unchanged when cloudFront is omitted`: no `ports.cloudfront` key and existing `web`/`websecure` values match their prior defaults.
- `configures a dedicated CloudFront entrypoint and exposed port`: `ports.cloudfront.port` and `exposedPort` are 8081, `expose.default` is true, and `forwardedHeaders.trustedIPs` equals the configured trusted CIDRs.
- `uses explicit CloudFront trusted CIDRs before derived subnet CIDRs`: output trusted IPs equal the explicit list and do not include derived CIDRs.
- `derives CloudFront trusted CIDRs from cluster private subnets`: output trusted IPs equal the cluster's `privateSubnetCidrs` output.
- `rejects CloudFront entrypoint when no trusted CIDRs are available`: the error mentions `trustedCidrs` and Nimbus-owned AWS networking.
- `rejects empty or invalid CloudFront trusted CIDRs`: empty list and malformed CIDR input throw a clear validation error.
- `rejects trust-all CloudFront trusted CIDRs`: `0.0.0.0/0` and `::/0` each throw a trust-all validation error.
- `allows a custom CloudFront entrypoint port`: the supplied port appears as both `port` and `exposedPort`.
- `rejects an invalid CloudFront entrypoint port`: zero, a fractional number, and a number above 65535 throw a clear validation error.
- `does not configure forwarded-header trust on web or websecure`: neither existing entrypoint has a trusted IP or insecure forwarded-header setting.

- [ ] **Step 2: Run focused platform tests to verify the failures**

Run: `npx vitest run tests/unit/platform-stack.test.ts`
Expected: the new assertions fail because the typed option and entrypoint are not implemented.

- [ ] **Step 3: Add the public types and resolve trusted CIDRs**

In `src/platform/interfaces.ts`, define the CloudFront option types and make Traefik config extend the existing component config. In `src/platform/stack.ts`, pass `cluster.privateSubnetCidrs` to `deployTraefik`. Implement `resolveCloudFrontTrustedCidrs()` in `src/platform/components/traefik.ts`: use `node:net` `isIP()` to validate IPv4/IPv6 CIDR addresses and prefix lengths, reject empty CIDRs and trust-all ranges, validate explicit port as an integer from 1 through 65535, and throw an actionable error when no source exists. Do not require AWS-specific resource lookups for external clusters.

- [ ] **Step 4: Configure the dedicated Traefik entrypoint**

Update `deployTraefik()` to accept `ITraefikConfig` and `clusterPrivateSubnetCidrs`. When enabled, add the dedicated chart values under `ports.cloudfront`, with `port` and `exposedPort` defaulting to 8081, `expose.default: true`, and `forwardedHeaders.trustedIPs` set to the validated CIDRs. Merge the typed `ports.cloudfront` values after caller `values` so raw values cannot broaden or replace the typed trust configuration. Do not set `forwardedHeaders.insecure` and do not write trusted IP settings under `web` or `websecure`.

- [ ] **Step 5: Run platform tests and typecheck**

Run: `npx vitest run tests/unit/platform-stack.test.ts`
Run: `npm run typecheck`
Expected: focused tests and typecheck pass.

### Task 3: Document CloudFront/NLB configuration and upgrade sequence

**Files:**

- Modify: `docs/api-reference.md`
- Modify: `docs/examples.md`

**Interfaces:**

- Consumes: `ITraefikConfig.cloudFront` from Task 2.

- [ ] **Step 1: Add an API example**

Document the typed option with `enabled: true`, derived subnet CIDRs for Nimbus-owned AWS networking, and explicit `trustedCidrs` for existing/external networking. Show `port: 8081` and explain how to select a custom port.

Include this TypeScript example:

```typescript
const platform = createPlatformStack("platform", {
  cluster,
  domain: "reyem.tech",
  traefik: {
    cloudFront: { enabled: true }, // derives trusted CIDRs for Nimbus-owned AWS networking
  },
});
```

Also show or describe explicit `trustedCidrs` for an existing cluster or external network.

- [ ] **Step 2: Explain network and upgrade requirements**

State that trusted CIDRs are NLB source addresses as observed by Traefik in the caller's topology; CloudFront viewer IP remains in forwarded headers. Require the CloudFront VPC Origin HTTP port, NLB listener, and Traefik `cloudFront.port` to match. Explain that callers must restrict NLB ingress to CloudFront's service-managed VPC Origin security group. Document that users can leave the option unset for no migration. Explain that an associated Nimbus-managed origin cannot be updated in place. Stage the new port using a separate VPC Origin, a staging distribution and a temporary additional NLB security group. The caller must coordinate Pulumi ownership and remove the old origin from every distribution before updating or deleting it. Nimbus cannot adopt a caller-created origin ID. Keep the original group selected for Nimbus's rule and remove temporary access after verifying the cutover and permanent rule. Explain that an explicit `vpcOrigin.securityGroupPort` override takes precedence over `httpPort` and must be updated or removed.

Explain that routes explicitly bound to entrypoints must include `cloudfront` to accept traffic through this listener; enabling the entrypoint does not change existing router entrypoint selection.

- [ ] **Step 3: Check documentation examples and links**

Review the code examples against the public types from Task 2 and ensure any links to AWS private DNS / CloudFront VPC Origin guidance resolve.

### Task 4: Final verification and release handoff

**Files:**

- Verify only: implementation and documentation files listed above.

**Interfaces:**

- Consumes: all prior task outputs.

- [ ] **Step 1: Run complete relevant verification**

Run: `npx vitest run tests/unit/aws-network.test.ts tests/unit/aws-cluster.test.ts tests/unit/platform-stack.test.ts`
Run: `npm run typecheck`
Run: `npm run lint`
Expected: all commands pass.

- [ ] **Step 2: Review the diff against the design**

Confirm opt-in defaults, explicit-over-derived precedence, missing-source failure, trust-all rejection, port alignment, no forwarded-header trust on `web`/`websecure`, and unchanged caller behavior when disabled. Report a Nimbus package release is required before IAC can consume the public typed API; no cluster deployment is part of this change.
