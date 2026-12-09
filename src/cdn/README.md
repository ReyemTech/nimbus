# CDN edge management

`createCdn(name, config)` creates CloudFront distributions for public application hostnames.
It can use public custom origins or one existing private ALB/NLB VPC Origin shared by the
distributions in that call. For private origins, Nimbus preserves the viewer `Host`, so one
Traefik NLB can route several application hostnames. The ALB/NLB, listener, targets, and Traefik
routes remain caller-owned.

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
the certificate covers the primary name and aliases. If you supply an external
`originRequestPolicyId`, that policy must forward viewer `Host` (and `viewerIpHeader`, if set).
It must also forward `clientHostHeader` when the application's edge-trust middleware consumes
that header. The provider, load balancer, and policy stay caller-owned as configured.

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
viewer protocol are retained when omitted. A caller-supplied policy ID is opaque to Nimbus; for a private origin it
must preserve viewer Host, and when viewer IP is enabled it must forward that configured header.

## Optional viewer IP header

Set `viewerIpHeader: "X-App-Viewer-IP"` on a distribution to enable a viewer-request CloudFront
Function. It overwrites that header on each request using `event.viewer.ip`; it does not trust
the incoming value, edit `X-Forwarded-For`, or add the header to the cache key. The header name
must be a valid HTTP token and cannot be reserved or collide with Nimbus's client-host or
origin-auth header. Configure the application separately to consume it (for example, through
its supported `CLIENT_IP_HEADER` setting) and keep personalized routes uncached. Nimbus does
not change application versions or configuration. With a caller-owned origin request policy,
the caller must ensure the header is forwarded.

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

Before applying a consumer change, run `pulumi preview --diff` in that consumer stack. Inspect
the full diff for distribution or record replacements/deletions, changed alias targets,
certificate swaps, and VPC Origin changes. Stop and resolve any unintended change before
applying. This preview is a required consumer-side check; it is not run against a live stack by
this package documentation.

Moving from an existing public custom origin to a shared private VPC Origin is a separate,
deliberate migration. Do not combine it with importing existing distributions if it changes
origin identity or associations; stage and review the traffic transition independently.
