# Examples

For Alertmanager receiver configuration and branded email template overrides, see the
[Alertmanager email guide](alert-email.md).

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

Leave `traefik.cloudFront` unset to keep your current setup. For a new CDN, set the VPC Origin
HTTP port to the dedicated listener port when you create it.

### Move an existing Nimbus-managed VPC Origin to the dedicated port

**An in-place port change on an associated Nimbus-managed VPC Origin is unsupported.**
Changing `vpcOrigin.httpPort` on the [port 80 example](examples/aws.md#shared-private-traefik-nlb-with-http-vpc-origin)
while a distribution still references the origin results in HTTP 409
`CannotUpdateEntityWhileInUse`. AWS requires you to remove the origin from **every** distribution
before updating or deleting it. See the [AWS VPC Origin update procedure](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html#update-vpc-origin)
and the [UpdateVpcOrigin API](https://docs.aws.amazon.com/cloudfront/latest/APIReference/API_UpdateVpcOrigin.html).

`createCdn` owns the VPC Origin and its distribution associations together. It has no input for
a caller-created VPC Origin ID and cannot adopt a replacement automatically. A staged migration
requires the caller to coordinate the associations and their Pulumi ownership across these steps.

1. Deploy the Traefik entrypoint and matching NLB TCP listener. For routes with explicit
   `entryPoints`, add `cloudfront` alongside the current entrypoints. If you manage the Service
   yourself, expose the new port with `targetPort: cloudfront`. Keep the old listener serving.
2. Keep the original NLB security group attached and select only that group in
   `vpcOrigin.nlbSecurityGroupIds` for Nimbus's managed ingress rule. Stage access on a temporary
   NLB security group in the same VPC. Allow inbound TCP on the new port only from
   `CloudFront-VPCOrigins-Service-SG`. For a Service managed by the AWS Load Balancer Controller,
   set these annotations using your group IDs.

   ```yaml
   service.beta.kubernetes.io/aws-load-balancer-security-groups: "sg-original,sg-temporary"
   service.beta.kubernetes.io/aws-load-balancer-manage-backend-security-group-rules: "true"
   ```

3. Confirm the new targets are healthy and no attached group grants broader access to the port. Create a separate,
   caller-managed VPC Origin using HTTP on the new listener port. Once it is deployed, point
   the relevant cache behaviors in a staging distribution to it. Send an uncached request
   through staging and verify the application receives the expected forwarded headers. See the
   [AWS staging procedure](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html#existing-vpc-origin).
4. Arrange a temporary handoff with the distribution owner before promotion. For example, pause
   automatic CDN stack applies while the caller manages the association changes in CloudFront.
   Promote the tested configuration to production and repeat for every distribution
   using the old origin. Remove the old origin from each distribution's origin list, including
   staging. Wait for all distribution changes to deploy and verify production traffic.
5. To return traffic to the original Nimbus-managed origin, update it **after the last
   association is gone**. Set `vpcOrigin.httpPort` to the new port. If you set
   `vpcOrigin.securityGroupPort`, change it too or remove the override so the rule uses
   `httpPort`. Coordinate the apply so traffic stays on the staged origin until the original
   is deployed and Nimbus's new-port rule exists on the original group. Test the updated
   origin in staging and switch production associations back. Refresh Pulumi state and confirm
   the preview preserves the intended origin and associations before resuming routine applies.
6. After production traffic and the permanent rule are verified, detach the temporary security
   group (remove its ID from the Service annotation if applicable), then delete it. Retire the
   staged VPC Origin once all its distribution associations have been removed and deployed.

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

- [AWS](examples/aws.md): EKS, add-ons, autoscaling, tagging, CloudFront private origins, certificates, cache policies, and safe adoption.
- [Azure](examples/azure.md): AKS and Azure resources.
- [Multi-cloud](examples/multi-cloud.md): coordinated AWS and Azure stacks.
- [Standalone](examples/standalone.md): resources without cluster creation and state backend.

For portable ServiceAccount kubeconfigs, see the [Kubernetes access guide](guides/kubernetes-access.md).

For in-cluster Redis and Valkey configurations, see [Cache deployments](cache.md).
