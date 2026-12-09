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

Leave `traefik.cloudFront` unset to keep your current setup. To move an existing distribution
managed by Nimbus `createCdn` to the dedicated port, start from the
[private NLB VPC Origin example](examples/aws.md#shared-private-traefik-nlb-with-http-vpc-origin),
which uses port `80`.

1. Deploy the Traefik entrypoint and expose the matching Kubernetes Service port. For each route
   with explicit `entryPoints`, add `cloudfront` alongside the entrypoints it already uses. Add
   a TCP listener on the new port and keep the existing listener during the cutover. If you manage
   the Traefik Service yourself, add a matching Service port with `targetPort: cloudfront`.
2. Keep the original NLB security group attached. Create a temporary security group in the same
   VPC that allows inbound TCP on the new port only from `CloudFront-VPCOrigins-Service-SG`.
   Attach the temporary group to the NLB. For a Service managed by the AWS Load Balancer Controller,
   set these annotations using your group IDs.

   ```yaml
   service.beta.kubernetes.io/aws-load-balancer-security-groups: "sg-original,sg-temporary"
   service.beta.kubernetes.io/aws-load-balancer-manage-backend-security-group-rules: "true"
   ```

   Confirm both groups are attached and the new NLB targets are healthy. Stage access in the
   temporary group so Nimbus can create its rule on the original group when you change the origin
   port.

3. In `createCdn`, set `vpcOrigin.nlbSecurityGroupIds` to select only the original group and set
   `vpcOrigin.httpPort` to the new port (`8081` in this example). If you set
   `vpcOrigin.securityGroupPort` explicitly, update it to the new port or remove it so the rule uses
   `httpPort`. Apply the change. The temporary group covers the interval between the VPC Origin
   update and the Nimbus-managed rule. The CloudFront distribution depends on the new rule.
4. Wait for the apply and CloudFront distribution deployment to finish. Confirm the Nimbus-managed
   rule is present on the original group and verify traffic through CloudFront. Then remove the
   temporary group ID from the Service annotation (or detach the group directly if you manage the
   NLB yourself). Delete the temporary group after it detaches.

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
