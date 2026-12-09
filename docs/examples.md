# Examples

## Trusted forwarded headers through a private NLB

For a cluster on Nimbus-owned AWS networking, [enable the CloudFront entrypoint](api-reference.md#cloudfront-forwarded-headers-in-traefik)
to derive the trusted CIDRs from its private subnets. For an existing cluster or external network,
supply the CIDRs explicitly. Use the NLB source addresses as seen by Traefik and replace the
example ranges with the ranges for your deployment. The viewer IP is carried in forwarded headers
such as `X-Forwarded-For`.

```typescript
import { createPlatformStack } from "@reyemtech/nimbus";

const platform = createPlatformStack("platform", {
  cluster,
  domain: "reyem.tech",
  traefik: {
    cloudFront: {
      enabled: true,
      port: 8081,
      trustedCidrs: ["10.42.16.0/24", "10.42.17.0/24"],
    },
  },
});
```

Leave `traefik.cloudFront` unset to keep your current setup. To upgrade an existing CloudFront
distribution:

1. Deploy the Traefik entrypoint and expose the matching Kubernetes Service port. For each route
   with explicit `entryPoints`, add `cloudfront` alongside the entrypoints it already uses.
2. Add an NLB TCP listener on that port and point it at the Traefik `cloudfront` port. Allow TCP
   ingress on the new listener port only from the `CloudFront-VPCOrigins-Service-SG` security group.
   Check the NLB targets are healthy before moving traffic.
3. Move CloudFront traffic to the matching VPC Origin HTTP port. With Nimbus `createCdn`, set
   `vpcOrigin.httpPort` to `8081` (or the custom port selected for Traefik and the listener). The
   CloudFront deployment waits for the ingress rule when `createCdn` manages the VPC Origin.

For the NLB Service and CDN configuration, see the
[private NLB VPC Origin example](examples/aws.md#shared-private-traefik-nlb-with-http-vpc-origin).
That example uses port `80`. Set the Service port, NLB listener, and VPC Origin HTTP port to your
`traefik.cloudFront.port` value, and use `cloudfront` as the Service `targetPort` if you manage
the Service yourself.

## Pod disruption protection and maintenance

Nimbus defaults supported single-replica controllers and workloads to `minAvailable: 1`; those with multiple replicas use `maxUnavailable: 1`. This affects voluntary evictions such as node drains and autoscaler scale-in. For maintenance, set `podDisruptionBudget: { enabled: false }` on the component, then restore the policy afterward. Keep existing replica counts unless deliberately changing capacity; for multi-replica services configure `scheduling.spread` using pod anti-affinity or topology spread where the component supports it.

```typescript
const access = cluster.createAccessGateway("private-access", {
  type: "tailscale",
  podDisruptionBudget: { enabled: false }, // permit planned node maintenance
});

const cache = createCache("redis", {
  cluster,
  scheduling: {
    replicas: 3,
    spread: { strategy: "topology-spread", mode: "preferred" },
  },
});
```

See [standalone examples](examples/standalone.md#pod-disruption-budget) for policy fields, scope, ownership, and limits.

Examples are split by provider and use case:

- [AWS](examples/aws.md): EKS, add-ons, autoscaling, tagging, and CloudFront private origins.
- [Azure](examples/azure.md): AKS and Azure resources.
- [Multi-cloud](examples/multi-cloud.md): coordinated AWS and Azure stacks.
- [Standalone](examples/standalone.md): resources without cluster creation and state backend.

For portable ServiceAccount kubeconfigs, see the [Kubernetes access guide](guides/kubernetes-access.md).

For in-cluster Redis and Valkey configurations, see [Cache deployments](cache.md).
