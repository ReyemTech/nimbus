# CDN edge management

`createCdn(name, config)` creates CloudFront distributions for public application hostnames.
It can use public custom origins or create one Nimbus-managed CloudFront VPC Origin backed by an
existing private ALB/NLB and shared by the distributions in that call. Callers provide the ALB/NLB
ARN; there is no input for a caller-created CloudFront VPC Origin ID. For private origins, Nimbus
preserves the viewer `Host`, so one Traefik NLB can route several application hostnames. The
ALB/NLB, listener, targets, and Traefik routes remain caller-owned.

## Shared private NLB and hostname routing

```typescript
import * as pulumi from "@pulumi/pulumi";
import * as aws from "@pulumi/aws";
import { createCdn } from "@reyemtech/nimbus";

const config = new pulumi.Config();
const platform = new pulumi.StackReference(config.require("platformStack"));
const cloudFrontProvider = new aws.Provider("cloudfront", { region: "us-east-1" });
const route53Provider = new aws.Provider("public-dns", { region: "us-east-1" });
const disabled = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"; // AWS CachingDisabled

createCdn("apps", {
  cloud: "aws",
  route53Zones: {
    reyem: { hostedZoneId: config.require("publicZoneId"), provider: route53Provider },
  },
  providers: { cloudFront: cloudFrontProvider },
  vpcOrigin: {
    type: "nlb-vpc",
    nlbArn: platform.requireOutput("traefikNlbArn"),
    nlbSecurityGroupIds: [platform.requireOutput("traefikNlbSecurityGroupId")],
    httpPort: 80,
  },
  originAuth: { headerName: "X-Reyem-Origin-Secret", value: config.requireSecret("originSecret") },
  distributions: [
    {
      hostname: "app1.example.com",
      aliases: ["app2.example.com"],
      certificateArn: config.require("certificateArn"),
      dns: { zoneKey: "reyem" },
      cachePolicyId: disabled,
      allowedMethods: ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"],
      cachedMethods: ["GET", "HEAD"],
      viewerProtocolPolicy: "redirect-to-https",
      orderedCacheBehaviors: [
        {
          pathPattern: "/assets/*",
          cachePolicyId: "658327ea-f89d-4fab-a63d-7e88639e58f6", // AWS CachingOptimized; opt in only after verification
          allowedMethods: ["GET", "HEAD"],
          cachedMethods: ["GET", "HEAD"],
        },
      ],
    },
  ],
});
```

The same VPC Origin routes `app1.example.com` and `app2.example.com` through Traefik. Nimbus
forwards viewer `Host` for private origins; ensure Traefik has a route for every hostname and
the certificate covers the primary name and aliases. Nimbus-managed typed private-origin
`originRequestPolicy` definitions preserve `Host` and the configured `clientHostHeader`, adding
them to a whitelist or removing them from an `allExcept` exclusion list as needed. If you supply
an external `originRequestPolicyId`, that policy is opaque to Nimbus and must forward both
headers, plus `viewerIpHeader` when configured. The provider, load balancer, and external policy
stay caller-owned as configured.

## Cache and behavior safety

Omitting `cachePolicyId` preserves the legacy defaults: public custom origins use AWS
`CachingOptimized`; private VPC Origins use AWS `CachingDisabled`. Dynamic, authenticated,
session-dependent, and personalized application routes must stay disabled unless the owner has
verified that the route is safe to cache and that the cache key includes every request value
that changes its response. A path name such as `/assets/*` does not establish that safety.
The example's static path is an explicit opt-in; use a known cache policy and verify its key,
TTL, and response semantics before enabling it.

A cache policy controls the cache key and TTL. An origin request policy controls which viewer
headers, cookies, and query strings are sent to the origin; forwarding a value does not
automatically add it to the cache key. In particular, forwarding viewer IP or identity while
caching a personalized response can serve one user's response to another.

Use distribution-level `cachePolicyId`, `originRequestPolicyId` or typed `originRequestPolicy`,
and `responseHeadersPolicyId` or typed `responseHeadersPolicy` for the default behavior. An
ordered behavior can set the same options, `allowedMethods`, `cachedMethods`, and
`viewerProtocolPolicy`; its values take precedence over distribution values. Cached methods
must be included in allowed methods. Nimbus's legacy method defaults and `redirect-to-https`
viewer protocol are retained when omitted. A caller-supplied policy ID is opaque to Nimbus; for a
private origin it must preserve viewer Host and `clientHostHeader`, and when viewer IP is enabled
it must forward that configured header.

## Preserving settings when adopting a distribution

Set `comment`, `compress`, and `tags` on each distribution to retain existing CloudFront values
when bringing a distribution under `createCdn`. Set `compress` separately on ordered behaviors
when their compression differs from the default behavior. These options are omitted from Pulumi
resource inputs when unset, so existing configurations keep their current behavior. Tags merge in
this order: generated `Name`, global `config.tags`, then per-distribution `tags`; the last value
wins for duplicate keys.

```typescript
const prefix = "reyemtech";

createCdn("apps", {
  // ...shared CDN configuration
  tags: { Environment: "production" },
  distributions: [
    {
      hostname: "app.example.com",
      certificateArn: config.require("certificateArn"),
      comment: `${prefix} production edge for app.example.com`,
      compress: true,
      tags: { Name: `${prefix}-cloudfront-distribution` },
      orderedCacheBehaviors: [
        { pathPattern: "/api/*", compress: false },
        { pathPattern: "/assets/*", compress: true },
      ],
    },
  ],
});
```

Before applying an adoption, compare the preview with the live distribution. Pass the existing
comment, compression settings, and `Name` tag explicitly when they must remain unchanged.

### Public custom origin

For a public custom origin, set `originDomainName` and use a disabled cache policy for dynamic
routes. The legacy public-origin default remains `CachingOptimized` when `cachePolicyId` is
omitted; leave it omitted only when the content is verified cache-safe. Dynamic, authenticated,
and personalized content should explicitly use `CachingDisabled`.

```typescript
createCdn("public-app", {
  cloud: "aws",
  originAuth: {
    headerName: "X-Reyem-Origin-Secret",
    value: config.requireSecret("originSecret"),
  },
  distributions: [
    {
      hostname: "app.example.com",
      originDomainName: config.require("originDomainName"),
      certificateArn: config.require("cloudFrontCertificateArn"),
      dns: { publish: false },
      cachePolicyId: "4135ea2d-6df8-44a3-9df3-4b5a84be39ad", // CachingDisabled
      orderedCacheBehaviors: [
        {
          pathPattern: "/api/*",
          cachePolicyId: "4135ea2d-6df8-44a3-9df3-4b5a84be39ad", // CachingDisabled
        },
      ],
    },
  ],
});
```

## Optional viewer IP header

Set `viewerIpHeader: "X-App-Viewer-IP"` on a distribution to enable a viewer-request CloudFront
Function. It overwrites that header on each request using `event.viewer.ip`; it does not trust
the incoming value, edit `X-Forwarded-For`, or add the header to the cache key. The header name
must be a valid HTTP token and cannot be reserved or collide with Nimbus's client-host or
origin-auth header. Configure the application separately to consume it (for example, through
its supported `CLIENT_IP_HEADER` setting) and keep personalized routes uncached. Nimbus does
not change application versions or configuration. With a caller-owned origin request policy,
the caller must ensure the header is forwarded.

## Custom viewer-request function

Set `viewerRequestFunction.code` on a distribution to run custom JavaScript at viewer-request
time. The code is a function-body snippet with `event` and `request` in scope. Mutate `request`
and let the snippet finish to continue to the origin, or return a CloudFront response to
short-circuit the request. Nimbus wraps the snippet in the CloudFront `handler` and applies the
configured viewer-IP and private client-host headers after the snippet continues. The function
is associated with the default and every ordered behavior on that distribution. Set
`resourceNames.viewerRequestFunction` to preserve a known Pulumi logical name during adoption,
and `viewerRequestFunction.name` to preserve the existing AWS physical function name.

For example, redirect the `www` HivePipe alias to the canonical hostname while retaining the
path, query parameter values, and repeated values:

```typescript
viewerRequestFunction: {
  comment: "Redirect HivePipe aliases to the canonical hostname",
  code: `if (request.headers.host.value === "www.hivepipe.ai") {
  var queryParts = [];
  Object.keys(request.querystring).forEach(function (name) {
    var query = request.querystring[name];
    var values = query.multiValue || [query];
    values.forEach(function (value) {
      queryParts.push(name + "=" + value.value);
    });
  });
  var location = "https://hivepipe.ai" + request.uri;
  if (queryParts.length > 0) location += "?" + queryParts.join("&");
  return {
    statusCode: 301,
    statusDescription: "Moved Permanently",
    headers: { location: { value: location } },
  };
}`,
},
```

Viewer-request redirects happen before origin selection, so the redirect does not require
forwarding all query strings to the origin. CloudFront provides query parameters as a parsed
object, so inter-key order may change and bare flags may serialize as `flag=`. This example
copies names and values without decoding or re-encoding them, preserving existing percent escapes
and repeated values. For Next.js App Router navigation, however, the
origin request policy must preserve `_rsc` and forward the `rsc` and `next-router-prefetch`
headers when those requests reach the origin. If caching App Router responses, include `_rsc`
in the cache key; keep dynamic and personalized routes uncached. See the
[Next.js CDN caching guide](https://nextjs.org/docs/app/guides/cdn-caching).

## Certificates and DNS ownership

Use `certificateArn` for an existing certificate, including certificates whose validation DNS
is owned by another provider or stack. Publish aliases with `dns.zoneKey` referencing a
`route53Zones` entry, or use `hostedZoneId` for the legacy global-zone behavior. Zones may each
select a `provider`; `providers.route53` is the fallback. Per-host overrides go under
`dns.records`, keyed by the primary hostname or one of its aliases. Set `publish: false` to leave
viewer DNS caller-owned. Alias records publish A and AAAA by default; `recordTypes` can select
one family.

For Nimbus-managed ACM, omit `certificateArn` and set `managedCertificate` with a zone key for
each certificate domain:

```typescript
managedCertificate: {
  validationZones: {
    "app1.example.com": "reyem",
    "app2.example.com": "reyem",
  },
}
```

By default the primary domain is `hostname` and SANs are the distribution aliases. ACM is
created in `us-east-1`; Nimbus writes DNS validation records through the selected zone providers
and waits for validation. Explicit `primaryDomain` and `subjectAlternativeNames` are available
for wildcard or shared certificates. Each validation CNAME for a domain and zone must have one
owner: one `createCdn` call must own it. The call rejects duplicate validation-record ownership
inside itself; across separate calls, reuse the existing certificate ARN when domains overlap.
Alias publication and certificate validation are separate choices and can use different zones.

## State-safe adoption

Existing distributions are direct stack-root Pulumi resources. Nimbus does not add a
`ComponentResource` parent, and existing logical names remain the defaults. For an imported or
protected distribution, retain its provider, exact resource names, certificate ARN, aliases,
VPC Origin association, DNS record names and targets, and protection flags. Use
`resourceNames` only when needed to match the actual existing logical names in state; do not
rename resources as part of adoption. Keep each attached VPC Origin and its topology; do not
consolidate origins while adopting distributions.

Different configured hostnames that normalize to the same derived Pulumi resource-name slug
are rejected during validation before resource registration. Choose non-colliding hostnames or
review the hostname set before deployment.

Nimbus preserves its existing derived-name defaults when these fields are omitted. For adoption,
pass the prior physical endpoint name and origin ID when they differ from those defaults. The
Pulumi logical name `resourceNames.vpcOrigin` controls the stack-root URN. The CloudFront VPC
Origin physical name is `vpcOrigin.endpointName`; the CloudFront origin ID referenced by the
distribution and its behaviors is `distributions[].originId`. These identify different resources
and must be matched independently. `tags` also applies to the managed VPC Origin.

An explicit `vpcOrigin.endpointName` must be non-empty and contain only ASCII letters, digits,
hyphens, or underscores. Nimbus passes an explicit value unchanged; it may exceed 64 characters.
Only the omitted, derived default retains Nimbus's legacy 64-character truncation.

### Use caller-owned VPC Origin ingress

By default, Nimbus creates the ingress rules for ALB and NLB VPC Origins. Set
`securityGroupIngress: { mode: "external" }` to use caller-owned rules. Allow TCP traffic from
the AWS-managed CloudFront VPC Origin security group (`CloudFront-VPCOrigins-Service-SG`)
on each selected load-balancer security group and the effective origin port or ports.
Use `httpPort` for an NLB. For an ALB, allow the ports configured for the chosen
`originProtocolPolicy`.

When switching an existing origin from Nimbus-managed ingress to external ingress, Nimbus
stops declaring its existing `aws.ec2.SecurityGroupRule` resources. Pulumi may therefore plan
to delete those rules, which can interrupt origin traffic. Before applying the transition,
preserve or adopt each existing rule under caller ownership while retaining its Pulumi URN
in the same stack, or otherwise keep the existing AWS rule in place while caller-owned rule
resources are established. The external-ingress option does not transfer the rule's Pulumi
state. Inspect the preview and do not apply while it shows an existing ingress rule planned
for deletion; first arrange for that rule to remain managed or otherwise retained.

Pass existing same-stack Pulumi rule resources as `dependencies` so each CloudFront
distribution waits for those rules and the VPC Origin. For example, use the caller's existing
`albIngressRule` in the `vpcOrigin` config.

```typescript
import type { IEdgeVpcAlbOriginConfig } from "@reyemtech/nimbus";

const vpcOrigin: IEdgeVpcAlbOriginConfig = {
  type: "alb-vpc",
  albArn,
  albSecurityGroupIds: [albSecurityGroupId],
  securityGroupIngress: { mode: "external", dependencies: [albIngressRule] },
};
```

For rules provisioned ahead of this deployment, including rules owned by another stack,
omit `dependencies`. This example uses the `platform` stack reference from the shared NLB example.

```typescript
import type { IEdgeVpcNlbOriginConfig } from "@reyemtech/nimbus";

const vpcOrigin: IEdgeVpcNlbOriginConfig = {
  type: "nlb-vpc",
  nlbArn: platform.requireOutput("traefikNlbArn"),
  nlbSecurityGroupIds: [platform.requireOutput("traefikNlbSecurityGroupId")],
  httpPort: 80,
  securityGroupIngress: { mode: "external" },
};
```

### Match existing logical names

`resourceNames` maps directly to the name overrides in the API. For the legacy
`deployPublicCloudFront` helper with `prefix = "signudoc"`, preserve the following Pulumi names
when those resources are present in the consumer stack:

| Existing helper resource name                                   | Nimbus override                                                                  |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `signudoc-cloudfront-vpc-origin` (Pulumi logical name)          | `ICdnConfig.resourceNames.vpcOrigin`                                             |
| `${clusterName}-signudoc-vpc-origin` (CloudFront endpoint name) | `ICdnConfig.vpcOrigin.endpointName`                                              |
| `signudoc-cac-1-traefik-origin` (CloudFront origin ID)          | `IEdgeDistributionConfig.originId`                                               |
| `signudoc-cloudfront-origin-request`                            | `ICdnConfig.resourceNames.originRequestPolicy`                                   |
| `signudoc-cloudfront-certificate`                               | `IEdgeDistributionConfig.resourceNames.managedCertificate`                       |
| `signudoc-cloudfront-certificate-validation`                    | `IEdgeDistributionConfig.resourceNames.certificateValidation`                    |
| `signudoc-cloudfront-certificate-dns`                           | `IEdgeDistributionConfig.resourceNames.certificateValidationRecords[certDomain]` |
| `signudoc-cloudfront-distribution`                              | `IEdgeDistributionConfig.resourceNames.distribution`                             |
| `signudoc-cloudfront-production-dns`                            | `IEdgeDistributionConfig.resourceNames.dnsRecords[host].a`                       |

The DNS helper above creates an A record only. Configure only its `a` override; the AAAA record
remains unpublished and caller-owned. Do not invent an existing AAAA name or create an AAAA
record as part of adoption. The same rule applies to imported ReyemTech DNS records: only
configure overrides for records that actually exist in the stack state. The known names map as
follows:

| Imported record                 | `resourceNames.dnsRecords` override                               |
| ------------------------------- | ----------------------------------------------------------------- |
| `reyemtech-www-reyem-tech-a`    | `{ "www.reyem.tech": { a: "reyemtech-www-reyem-tech-a" } }`       |
| `reyemtech-www-reyem-tech-aaaa` | `{ "www.reyem.tech": { aaaa: "reyemtech-www-reyem-tech-aaaa" } }` |
| `reyemtech-lp-reyem-tech-a`     | `{ "lp.reyem.tech": { a: "reyemtech-lp-reyem-tech-a" } }`         |
| `reyemtech-lp-reyem-tech-aaaa`  | `{ "lp.reyem.tech": { aaaa: "reyemtech-lp-reyem-tech-aaaa" } }`   |

Use these nested maps in the matching configuration fields. `<certDomain>` and `<host>` below
stand for the exact certificate domain and hostname keys, not literal key names:

```typescript
const clusterName = config.require("clusterName");

const signudocResourceNames = {
  vpcOrigin: "signudoc-cloudfront-vpc-origin",
  originRequestPolicy: "signudoc-cloudfront-origin-request",
};

const signudocVpcOrigin = {
  type: "nlb-vpc" as const,
  endpointName: `${clusterName}-signudoc-vpc-origin`,
  nlbArn: platform.requireOutput("traefikNlbArn"),
  nlbSecurityGroupIds: [platform.requireOutput("traefikNlbSecurityGroupId")],
  httpPort: 80,
};

const signudocDistributionResourceNames = {
  managedCertificate: "signudoc-cloudfront-certificate",
  certificateValidation: "signudoc-cloudfront-certificate-validation",
  certificateValidationRecords: {
    "<certDomain>": "signudoc-cloudfront-certificate-dns",
  },
  distribution: "signudoc-cloudfront-distribution",
  dnsRecords: {
    "<host>": { a: "signudoc-cloudfront-production-dns" },
  },
};

const reyemtechDistributionResourceNames = {
  dnsRecords: {
    "www.reyem.tech": {
      a: "reyemtech-www-reyem-tech-a",
      aaaa: "reyemtech-www-reyem-tech-aaaa",
    },
    "lp.reyem.tech": {
      a: "reyemtech-lp-reyem-tech-a",
      aaaa: "reyemtech-lp-reyem-tech-aaaa",
    },
  },
};

const signudocDistributionConfig = {
  originId: "signudoc-cac-1-traefik-origin",
  dns: { recordTypes: ["A"] }, // preserve the helper's A-only publication
  resourceNames: signudocDistributionResourceNames,
};
```

The existing global `hostedZoneId` (or the matching zone configuration) still determines where
that A alias is published. `recordTypes: ["A"]` is required here because the API otherwise
defaults alias publication to both A and AAAA.

Resources or address-family records missing from the legacy helper are caller-owned and must
not be introduced as part of adoption. In particular, the signudoc DNS config publishes A only;
the imported ReyemTech entries above include both existing address families. Apply overrides only after confirming each matching
logical name and physical resource in that consumer stack. Then run `pulumi preview --diff` and
gate apply on preserving existing resource identities, DNS targets, certificate, aliases, and
origin associations; review and resolve any replacement, deletion, or unplanned record first.

Before applying a consumer change, run `pulumi preview --diff` in that consumer stack. Inspect
the full diff for distribution or record replacements/deletions, changed alias targets,
certificate swaps, and VPC Origin changes. Stop and resolve any unintended change before
applying. This preview is a required consumer-side check; it is not run against a live stack by
this package documentation.

Moving from an existing public custom origin to a shared private VPC Origin is a separate,
deliberate migration. Do not combine it with importing existing distributions if it changes
origin identity or associations; stage and review the traffic transition independently.
