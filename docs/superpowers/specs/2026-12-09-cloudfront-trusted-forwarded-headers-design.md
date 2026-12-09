# CloudFront Trusted Forwarded Headers Design

> **Status: Approved.** This document describes the approved design. It does not implement changes or modify a live cluster.

## Intent

Allow CloudFront VPC Origin traffic to use Traefik's trusted forwarded headers without trusting arbitrary clients or changing existing Traefik behavior. The feature is opt-in and targets a dedicated CloudFront-to-NLB HTTP path.

## Goals

- Add an optional, dedicated Traefik `cloudfront` entrypoint with a corresponding NLB Service listener, defaulting to port `8081`.
- Configure `ports.<name>.forwardedHeaders.trustedIPs` only on that entrypoint.
- Resolve trusted CIDRs from Nimbus-owned AWS private subnets when available, while accepting explicit CIDRs as an override or fallback.
- Fail with an actionable error if the feature is enabled and no trusted CIDRs can be resolved. Never enable trust-all (`0.0.0.0/0`, `::/0`) implicitly or as a fallback.
- Leave the existing `web` and `websecure` entrypoints and their behavior unchanged.

## Proposed API and behavior

Add an optional CloudFront forwarded-header configuration to the Traefik component options, conceptually:

```ts
cloudFront: {
  enabled: true,
  port?: number, // default 8081
  trustedCidrs?: string[],
}
```

When enabled, Nimbus creates/configures the dedicated Traefik entrypoint and adds its port to the existing NLB Service. The entrypoint's chart values use Traefik's per-entrypoint `ports.<name>.forwardedHeaders.trustedIPs` setting. The feature must not set global `forwardedHeaders.insecure` or broaden trust on `web`/`websecure`.

Trusted CIDR selection is deterministic:

1. If `trustedCidrs` is explicitly supplied, validate and use it as the override.
2. Otherwise, derive CIDRs from the private subnets of Nimbus-owned AWS cluster networking when that information is available.
3. If neither source is available, fail during Pulumi evaluation with a clear message asking the caller to provide `trustedCidrs` or use Nimbus-owned AWS networking.

The current cluster/network result APIs do not expose private subnet CIDRs. Supporting automatic derivation therefore requires making those CIDRs available from Nimbus-owned AWS networking to the Traefik configuration, or resolving them from the owned subnet resources. Existing-cluster mode and externally managed networking cannot safely infer these ranges and require explicit `trustedCidrs`.

The caller must align the CloudFront VPC Origin HTTP port with the configured Traefik/NLB port (default `8081`) and configure the NLB listener and security group so only CloudFront's service-managed VPC Origin security group can reach it. The dedicated listener does not itself create a CloudFront VPC Origin or change NLB security groups.

## Compatibility and lifecycle

- When omitted or disabled, generated chart values and Service ports remain unchanged.
- Enabling the option adds an entrypoint and listener; it must not replace the existing `web`/`websecure` listeners or public ingress path.
- Existing-cluster and non-AWS callers can use the feature only by providing explicit trusted CIDRs. Nimbus must not guess a caller's VPC ranges.
- On upgrade, users opting in must align CloudFront's origin port, NLB listener, and ingress/security-group rules before routing traffic through the new entrypoint. Existing deployments need no migration if they leave the option unset.
- This design makes no live cluster changes; resources change only when a caller opts in and applies the Pulumi update.

## Alternatives considered

1. **Enable insecure forwarded-header trust.** Rejected: any client able to reach the entrypoint could spoof `X-Forwarded-*` values.
2. **Trust CIDRs on the existing `web` or `websecure` entrypoints.** Rejected: it broadens trust to unrelated traffic and couples CloudFront policy to public ingress.
3. **Require explicit CIDRs for every deployment.** Safe, but needlessly duplicates information when Nimbus owns the AWS private subnets; retained as the override and required fallback for external networking.
4. **Automatically infer CIDRs for existing/external clusters.** Rejected: Nimbus cannot reliably identify the intended subnet set or prove it is limited to the CloudFront path.

## Validation and documentation

Implementation should validate CIDR syntax and reject empty or trust-all ranges. Tests should verify opt-in chart values and Service port, unchanged defaults, explicit override precedence, derived private-subnet CIDRs, and a clear error when neither source exists. Documentation should cover CloudFront VPC Origin/NLB port and security-group alignment, existing-cluster setup, upgrade order, and the fact that trusted CIDRs control forwarded-header trust while network access must still be restricted at the NLB.
