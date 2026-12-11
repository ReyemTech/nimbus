/**
 * AWS CloudFront implementation for the trusted application edge.
 *
 * @module aws/cloudfront
 */

import * as aws from "@pulumi/aws";
import * as pulumi from "@pulumi/pulumi";
import { Buffer } from "node:buffer";
import {
  DescribeListenersCommand,
  ElasticLoadBalancingV2Client,
} from "@aws-sdk/client-elastic-load-balancing-v2";
import type {
  ICdn,
  ICdnConfig,
  IEdgeDistributionConfig,
  IEdgeNativeCertificate,
  IEdgeNativeDnsRecords,
  IEdgeRoute53ZoneConfig,
} from "../cdn";
import { ConfigError, resolveCloudTarget } from "../types";

const DEFAULT_CLIENT_HOST_HEADER = "X-Reyem-Client-Host";
const FORWARDED_HEADER_PREFIX = "x-forwarded-";
const RESERVED_HEADER_PREFIX = "x-edge-";
const MANAGED_CACHING_OPTIMIZED_POLICY_ID = "658327ea-f89d-4fab-a63d-7e88639e58f6";
const MANAGED_CACHING_DISABLED_POLICY_ID = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad";
const DEFAULT_ALLOWED_METHODS = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"];
const DEFAULT_CACHED_METHODS = ["GET", "HEAD"];
const ORIGIN_REQUEST_POLICY_MAX_HEADERS = 10;
const CLOUDFRONT_FUNCTION_MAX_CODE_BYTES = 10 * 1024;
const VIEWER_REQUEST_DISALLOWED_HEADERS = new Set([
  "connection",
  "expect",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "trailer",
  "upgrade",
  "x-amzn-auth",
  "x-amzn-cf-billing",
  "x-amzn-cf-id",
  "x-amzn-cf-xff",
  "x-amzn-errortype",
  "x-amzn-fle-profile",
  "x-amzn-header-count",
  "x-amzn-header-order",
  "x-amzn-lambda-integration-tag",
  "x-amzn-requestid",
  "x-cache",
  "x-forwarded-proto",
  "x-real-ip",
  "cloudfront-viewer-cert-pem",
  "client-cert",
  "client-cert-chain",
  "cdn-loop",
  "content-length",
  "host",
  "transfer-encoding",
  "via",
]);
const VIEWER_REQUEST_DISALLOWED_PREFIXES = ["x-accel-", "x-amz-cf-", "x-edge-", "x-forwarded-"];
const VPC_ORIGIN_MANAGED_SECURITY_GROUP = "CloudFront-VPCOrigins-Service-SG";
const VPC_ORIGIN_SUPPORTED_REGIONS = new Set([
  "us-east-1",
  "us-east-2",
  "us-west-1",
  "us-west-2",
  "af-south-1",
  "ap-east-1",
  "ap-east-2",
  "ap-northeast-1",
  "ap-northeast-2",
  "ap-northeast-3",
  "ap-south-1",
  "ap-south-2",
  "ap-southeast-1",
  "ap-southeast-2",
  "ap-southeast-3",
  "ap-southeast-4",
  "ap-southeast-5",
  "ap-southeast-6",
  "ap-southeast-7",
  "ca-central-1",
  "ca-west-1",
  "eu-central-1",
  "eu-central-2",
  "eu-north-1",
  "eu-south-1",
  "eu-south-2",
  "eu-west-1",
  "eu-west-2",
  "eu-west-3",
  "il-central-1",
  "me-central-1",
  "me-south-1",
  "mx-central-1",
  "sa-east-1",
]);
const UNAVAILABLE_AZ_IDS: Readonly<Record<string, string>> = {
  "us-east-1": "use1-az3",
  "us-west-1": "usw1-az2",
  "ap-northeast-1": "apne1-az3",
  "ca-central-1": "cac1-az3",
};

type DnsRecordType = "A" | "AAAA";

interface IAliasPlan extends IEdgeRoute53ZoneConfig {
  readonly hostname: string;
  readonly recordTypes: ReadonlyArray<DnsRecordType>;
  readonly protect?: boolean;
}

interface ICertificateValidationPlan {
  readonly domains: string[];
  readonly zoneKey: string;
  readonly zone: IEdgeRoute53ZoneConfig;
  readonly resourceName?: string;
}

interface IManagedCertificatePlan {
  readonly domainName: string;
  readonly subjectAlternativeNames: string[];
  readonly validationRecords: ReadonlyMap<string, ICertificateValidationPlan>;
  readonly protect?: boolean;
}

type ViewerCertificatePlan = { readonly arn: pulumi.Input<string> } | IManagedCertificatePlan;

interface IVpcOriginResources {
  readonly resource: aws.cloudfront.VpcOrigin;
  readonly originDnsName: pulumi.Output<string>;
  readonly ingressDependencies: ReadonlyArray<pulumi.Resource>;
}

/** Discover all listeners on an NLB, following ELBv2 pagination. */
export async function getNlbListeners(
  region: string,
  loadBalancerArn: string
): Promise<ReadonlyArray<{ protocol: string; port: number }>> {
  const client = new ElasticLoadBalancingV2Client({ region });
  const listeners: Array<{ protocol: string; port: number }> = [];
  let marker: string | undefined;

  do {
    const response = await client.send(
      new DescribeListenersCommand({ LoadBalancerArn: loadBalancerArn, Marker: marker })
    );
    for (const listener of response.Listeners ?? []) {
      if (listener.Protocol !== undefined && listener.Port !== undefined) {
        listeners.push({ protocol: listener.Protocol, port: listener.Port });
      }
    }
    marker = response.NextMarker;
  } while (marker);

  return listeners;
}

/**
 * Create one CloudFront distribution per primary hostname for a trusted edge.
 *
 * Public origins exclude the viewer `Host` header. Private VPC origins preserve it so a shared
 * Traefik ingress can route multiple aliases. The two custom headers are static per distribution.
 *
 * @throws {ConfigError} When configuration contains unsafe header names or duplicate hostnames.
 */
export function createAwsCloudFront(name: string, config: ICdnConfig): ICdn {
  const cloud = Array.isArray(config.cloud) ? (config.cloud[0] ?? "aws") : config.cloud;
  const target = resolveCloudTarget(cloud);
  const clientHostHeader = config.clientHostHeader ?? DEFAULT_CLIENT_HOST_HEADER;

  validateConfig(name, config, clientHostHeader);
  const originAuthHeader = resolveOriginAuthHeader(config, clientHostHeader);
  const distributionPlans = config.distributions.map((distribution) => {
    const hostnames = [distribution.hostname, ...(distribution.aliases ?? [])];
    return {
      distribution,
      hostnames,
      certificate: planViewerCertificate(config, distribution, hostnames),
      aliasRecords: hostnames
        .map((hostname) => planAliasRecords(config, distribution, hostname))
        .filter((plan) => plan !== undefined),
      originRequestPolicy: validateDistributionPolicies(
        distribution,
        config.vpcOrigin !== undefined,
        distribution.viewerIpHeader,
        clientHostHeader
      ),
    };
  });

  validateCertificateRecordOwnership(distributionPlans);

  const cloudFrontProvider = config.providers?.cloudFront;
  const cloudFrontOptions = cloudFrontProvider ? { provider: cloudFrontProvider } : undefined;
  const vpcOrigin = config.vpcOrigin ? createVpcOrigin(name, config.vpcOrigin, config) : undefined;
  const privateClientHostFunction =
    vpcOrigin &&
    config.distributions.some(
      ({ viewerIpHeader, viewerRequestFunction }) => !viewerIpHeader && !viewerRequestFunction
    )
      ? new aws.cloudfront.Function(
          config.resourceNames?.clientHostFunction ?? `${name}-client-host`,
          {
            name: toCloudFrontFunctionName(`${name}-client-host`),
            runtime: "cloudfront-js-2.0",
            publish: true,
            comment: "Bind the trusted client-host header to the viewer Host",
            code: `function handler(event) {\n  var request = event.request;\n  request.headers[${JSON.stringify(clientHostHeader.toLowerCase())}] = { value: request.headers.host.value };\n  return request;\n}`,
          },
          cloudFrontOptions
        )
      : undefined;
  const privateClientHostFunctionAssociations = privateClientHostFunction
    ? [{ eventType: "viewer-request", functionArn: privateClientHostFunction.arn }]
    : undefined;

  const originRequestPolicy = new aws.cloudfront.OriginRequestPolicy(
    config.resourceNames?.originRequestPolicy ?? `${name}-origin-request`,
    {
      cookiesConfig: { cookieBehavior: "all" },
      headersConfig: {
        headerBehavior: vpcOrigin ? "allViewer" : "allExcept",
        headers: vpcOrigin ? undefined : { items: ["Host"] },
      },
      queryStringsConfig: { queryStringBehavior: "all" },
    },
    cloudFrontOptions
  );

  const createdDistributions = distributionPlans.map((plan) => {
    const { distribution, hostnames } = plan;
    const resourceName = `${name}-${toResourceName(distribution.hostname)}`;
    const originId = distribution.originId ?? `${resourceName}-origin`;
    const certificate = createViewerCertificate(
      resourceName,
      distribution,
      config,
      plan.certificate
    );
    const defaultOriginRequestPolicy = plan.originRequestPolicy
      ? new aws.cloudfront.OriginRequestPolicy(
          distribution.resourceNames?.originRequestPolicy ?? `${resourceName}-origin-request`,
          plan.originRequestPolicy,
          cloudFrontOptions
        )
      : originRequestPolicy;
    const defaultResponseHeadersPolicy = distribution.responseHeadersPolicy
      ? new aws.cloudfront.ResponseHeadersPolicy(
          distribution.resourceNames?.responseHeadersPolicy ?? `${resourceName}-response-headers`,
          distribution.responseHeadersPolicy,
          cloudFrontOptions
        )
      : undefined;
    const defaultCachePolicyId =
      distribution.cachePolicyId ??
      (vpcOrigin ? MANAGED_CACHING_DISABLED_POLICY_ID : MANAGED_CACHING_OPTIMIZED_POLICY_ID);
    const defaultOriginRequestPolicyId =
      distribution.originRequestPolicyId ?? defaultOriginRequestPolicy.id;
    const defaultResponseHeadersPolicyId =
      distribution.responseHeadersPolicyId ?? defaultResponseHeadersPolicy?.id;
    const defaultAllowedMethods = distribution.allowedMethods ?? DEFAULT_ALLOWED_METHODS;
    const defaultCachedMethods = distribution.cachedMethods ?? DEFAULT_CACHED_METHODS;
    const defaultViewerProtocolPolicy = distribution.viewerProtocolPolicy ?? "redirect-to-https";
    const customViewerRequestFunction = distribution.viewerRequestFunction;
    const distributionViewerFunction =
      distribution.viewerIpHeader || customViewerRequestFunction
        ? new aws.cloudfront.Function(
            customViewerRequestFunction
              ? (distribution.resourceNames?.viewerRequestFunction ??
                  (distribution.viewerIpHeader
                    ? (distribution.resourceNames?.clientIpFunction ?? `${resourceName}-viewer-ip`)
                    : `${resourceName}-viewer-request`))
              : (distribution.resourceNames?.clientIpFunction ?? `${resourceName}-viewer-ip`),
            {
              name: getViewerRequestFunctionPhysicalName(name, distribution),
              runtime: "cloudfront-js-2.0",
              publish: true,
              comment:
                customViewerRequestFunction?.comment ??
                (customViewerRequestFunction
                  ? "Run custom viewer-request logic"
                  : "Set the configured viewer IP request header"),
              code: customViewerRequestFunction
                ? composeViewerRequestFunctionCode(
                    customViewerRequestFunction.code,
                    vpcOrigin !== undefined,
                    clientHostHeader,
                    distribution.viewerIpHeader
                  )
                : `function handler(event) {\n  var request = event.request;\n${vpcOrigin ? `  request.headers[${JSON.stringify(clientHostHeader.toLowerCase())}] = { value: request.headers.host.value };\n` : ""}  request.headers[${JSON.stringify(distribution.viewerIpHeader?.toLowerCase())}] = { value: event.viewer.ip };\n  return request;\n}`,
            },
            cloudFrontOptions
          )
        : undefined;
    const requestFunctionAssociations = distributionViewerFunction
      ? [{ eventType: "viewer-request", functionArn: distributionViewerFunction.arn }]
      : privateClientHostFunctionAssociations;
    const domainName = vpcOrigin?.originDnsName ?? distribution.originDomainName;
    if (!domainName) {
      throw new ConfigError(
        `Distribution "${distribution.hostname}" requires originDomainName unless a shared vpcOrigin is configured`,
        "CONFIG_MISSING",
        "originDomainName"
      );
    }
    const customHeaders = originAuthHeader ? [originAuthHeader] : [];
    if (!vpcOrigin) {
      customHeaders.push({ name: clientHostHeader, value: distribution.hostname });
    }

    const resource = new aws.cloudfront.Distribution(
      distribution.resourceNames?.distribution ?? resourceName,
      {
        aliases: hostnames,
        ...(distribution.comment !== undefined ? { comment: distribution.comment } : {}),
        enabled: true,
        isIpv6Enabled: true,
        origins: [
          {
            domainName,
            originId,
            customHeaders,
            ...(vpcOrigin
              ? { vpcOriginConfig: { vpcOriginId: vpcOrigin.resource.id } }
              : {
                  customOriginConfig: {
                    httpPort: 80,
                    httpsPort: 443,
                    originProtocolPolicy: "https-only",
                    originSslProtocols: ["TLSv1.2"],
                  },
                }),
          },
        ],
        defaultCacheBehavior: {
          allowedMethods: [...defaultAllowedMethods],
          cachedMethods: [...defaultCachedMethods],
          cachePolicyId: defaultCachePolicyId,
          ...(distribution.compress !== undefined ? { compress: distribution.compress } : {}),
          originRequestPolicyId: defaultOriginRequestPolicyId,
          responseHeadersPolicyId: defaultResponseHeadersPolicyId,
          targetOriginId: originId,
          viewerProtocolPolicy: defaultViewerProtocolPolicy,
          functionAssociations: requestFunctionAssociations,
        },
        orderedCacheBehaviors: distribution.orderedCacheBehaviors?.map((behavior, index) => {
          const behaviorOriginRequestPolicy = behavior.originRequestPolicy
            ? new aws.cloudfront.OriginRequestPolicy(
                `${resourceName}-${index + 1}-origin-request`,
                prepareOriginRequestPolicy(
                  behavior.originRequestPolicy,
                  vpcOrigin !== undefined,
                  distribution.viewerIpHeader,
                  clientHostHeader,
                  `orderedCacheBehaviors.${index}.originRequestPolicy.headersConfig`
                ),
                cloudFrontOptions
              )
            : undefined;
          const behaviorResponseHeadersPolicy = behavior.responseHeadersPolicy
            ? new aws.cloudfront.ResponseHeadersPolicy(
                `${resourceName}-${index + 1}-response-headers`,
                behavior.responseHeadersPolicy,
                cloudFrontOptions
              )
            : undefined;
          return {
            allowedMethods: [...(behavior.allowedMethods ?? defaultAllowedMethods)],
            cachedMethods: [...(behavior.cachedMethods ?? defaultCachedMethods)],
            cachePolicyId: behavior.cachePolicyId ?? defaultCachePolicyId,
            ...(behavior.compress !== undefined ? { compress: behavior.compress } : {}),
            originRequestPolicyId:
              behavior.originRequestPolicyId ??
              behaviorOriginRequestPolicy?.id ??
              defaultOriginRequestPolicyId,
            responseHeadersPolicyId:
              behavior.responseHeadersPolicyId ??
              behaviorResponseHeadersPolicy?.id ??
              defaultResponseHeadersPolicyId,
            pathPattern: behavior.pathPattern,
            targetOriginId: originId,
            viewerProtocolPolicy: behavior.viewerProtocolPolicy ?? defaultViewerProtocolPolicy,
            functionAssociations: requestFunctionAssociations,
          };
        }),
        priceClass: "PriceClass_100",
        restrictions: { geoRestriction: { restrictionType: "none" } },
        webAclId: config.webAclArn,
        viewerCertificate: {
          acmCertificateArn: certificate.arn,
          minimumProtocolVersion: "TLSv1.2_2021",
          sslSupportMethod: "sni-only",
        },
        tags: { Name: resourceName, ...(config.tags ?? {}), ...(distribution.tags ?? {}) },
      },
      {
        ...cloudFrontOptions,
        protect: distribution.protect,
        dependsOn: vpcOrigin ? [vpcOrigin.resource, ...vpcOrigin.ingressDependencies] : undefined,
      }
    );

    return {
      hostname: distribution.hostname,
      hostnames,
      resource,
      certificate,
      aliasRecords: plan.aliasRecords.map(
        (alias) =>
          [
            alias.hostname,
            createAliasRecords(name, alias, distribution, resource.domainName),
          ] as const
      ),
      policies: {
        originRequestPolicy:
          distribution.originRequestPolicyId === undefined ? defaultOriginRequestPolicy : undefined,
        responseHeadersPolicy: defaultResponseHeadersPolicy,
      },
    };
  });

  const nativeDistributions = Object.fromEntries(
    createdDistributions.flatMap(({ hostnames, resource }) =>
      hostnames.map((hostname) => [hostname, resource])
    )
  );
  const nativeDnsRecords = Object.fromEntries(
    createdDistributions.flatMap(({ aliasRecords }) => aliasRecords)
  );

  return {
    name,
    cloud: target,
    distributions: Object.fromEntries(
      Object.entries(nativeDistributions).map(([hostname, resource]) => [
        hostname,
        resource.domainName,
      ])
    ),
    aliases: Object.fromEntries(
      Object.entries(nativeDnsRecords).map(([hostname, { a, aaaa }]) => [
        hostname,
        { ...(a && { a: a.fqdn }), ...(aaaa && { aaaa: aaaa.fqdn }) },
      ])
    ),
    nativeResource: originRequestPolicy,
    nativeDistributions,
    nativeCertificates: Object.fromEntries(
      createdDistributions.map(({ hostname, certificate }) => [hostname, certificate])
    ),
    nativeDnsRecords,
    nativePolicies: Object.fromEntries(
      createdDistributions.map(({ hostname, policies }) => [hostname, policies])
    ),
  };
}

function planViewerCertificate(
  config: ICdnConfig,
  distribution: IEdgeDistributionConfig,
  hostnames: ReadonlyArray<string>
): ViewerCertificatePlan {
  const { certificateArn, managedCertificate } = distribution;
  if (certificateArn !== undefined && !managedCertificate) return { arn: certificateArn };
  if (certificateArn !== undefined || !managedCertificate) {
    throw new ConfigError(
      `Distribution "${distribution.hostname}" requires exactly one of certificateArn or managedCertificate`,
      "CONFIG_INVALID",
      "distributions"
    );
  }

  const domainName = managedCertificate.primaryDomain ?? distribution.hostname;
  const subjectAlternativeNames = [
    ...new Set(managedCertificate.subjectAlternativeNames ?? distribution.aliases),
  ].filter((name) => name !== domainName);
  const domains = [domainName, ...subjectAlternativeNames];
  const uncovered = hostnames.find(
    (hostname) =>
      !domains.some(
        (domain) =>
          domain === hostname ||
          (domain.startsWith("*.") &&
            hostname.includes(".") &&
            hostname.slice(hostname.indexOf(".") + 1) === domain.slice(2))
      )
  );
  if (uncovered) {
    throw new ConfigError(
      `Managed certificate does not cover CloudFront hostname "${uncovered}"`,
      "CONFIG_INVALID",
      "managedCertificate.subjectAlternativeNames"
    );
  }

  const validationRecords = new Map<string, ICertificateValidationPlan>();
  for (const domain of domains) {
    const zoneKey = Object.hasOwn(managedCertificate.validationZones, domain)
      ? managedCertificate.validationZones[domain]
      : undefined;
    if (!zoneKey) {
      throw new ConfigError(
        `managedCertificate.validationZones requires a Route 53 zone key for "${domain}"`,
        "CONFIG_MISSING",
        "managedCertificate.validationZones"
      );
    }
    const zone = resolveRoute53Zone(config, zoneKey, "managedCertificate.validationZones");
    const resourceName = distribution.resourceNames?.certificateValidationRecords?.[domain];
    // ACM publishes the same CNAME for a wildcard and its base domain.
    const recordDomain = validationRecordDomain(domain);
    const existing = validationRecords.get(recordDomain);
    if (
      existing &&
      (existing.zoneKey !== zoneKey ||
        (resourceName !== undefined &&
          existing.resourceName !== undefined &&
          resourceName !== existing.resourceName))
    ) {
      throw new ConfigError(
        `Wildcard and base domain "${recordDomain}" must share a validationZones key and logical record name`,
        "CONFIG_INVALID",
        "managedCertificate.validationZones"
      );
    }
    validationRecords.set(recordDomain, {
      domains: [...(existing?.domains ?? []), domain],
      resourceName: resourceName ?? existing?.resourceName,
      zoneKey,
      zone,
    });
  }

  return {
    domainName,
    subjectAlternativeNames,
    validationRecords,
    protect: managedCertificate.protect,
  };
}

function validateCertificateRecordOwnership(
  plans: ReadonlyArray<{
    readonly distribution: IEdgeDistributionConfig;
    readonly certificate: ViewerCertificatePlan;
  }>
): void {
  const validationOwners = new Map<string, string>();
  for (const { distribution, certificate } of plans) {
    if ("arn" in certificate) continue;

    for (const domain of certificate.validationRecords.keys()) {
      const owner = validationOwners.get(domain);
      if (owner !== undefined) {
        throw new ConfigError(
          `ACM validation record for "${domain}" is claimed by "${owner}" and "${distribution.hostname}". Reuse an existing certificateArn for overlapping domains.`,
          "CONFIG_INVALID",
          "managedCertificate.validationZones"
        );
      }
      validationOwners.set(domain, distribution.hostname);
    }
  }
}

function createViewerCertificate(
  resourceName: string,
  distribution: IEdgeDistributionConfig,
  config: ICdnConfig,
  plan: ViewerCertificatePlan
): IEdgeNativeCertificate {
  if ("arn" in plan) return plan;

  const acmOptions = { provider: config.providers?.cloudFront, protect: plan.protect };
  const certificate = new aws.acm.Certificate(
    distribution.resourceNames?.managedCertificate ?? `${resourceName}-certificate`,
    {
      domainName: plan.domainName,
      subjectAlternativeNames: plan.subjectAlternativeNames,
      validationMethod: "DNS",
      region: "us-east-1",
      tags: config.tags,
    },
    acmOptions
  );
  const records = [...plan.validationRecords].map(([domain, recordPlan]) => {
    const validation = certificate.domainValidationOptions.apply((options) => {
      const option = options.find(
        (candidate) => validationRecordDomain(candidate.domainName) === domain
      );
      if (!option) {
        throw new ConfigError(
          `ACM did not return DNS validation data for "${domain}"`,
          "CONFIG_INVALID",
          "managedCertificate.validationZones"
        );
      }
      return option;
    });
    const record = new aws.route53.Record(
      recordPlan.resourceName ?? `${resourceName}-certificate-dns-${toResourceName(domain)}`,
      {
        zoneId: recordPlan.zone.hostedZoneId,
        name: validation.apply((option) => option.resourceRecordName),
        type: "CNAME",
        records: [validation.apply((option) => option.resourceRecordValue)],
        ttl: 60,
      },
      {
        provider: recordPlan.zone.provider ?? config.providers?.route53,
        protect: plan.protect,
      }
    );
    return { domains: recordPlan.domains, record };
  });
  const validation = new aws.acm.CertificateValidation(
    distribution.resourceNames?.certificateValidation ?? `${resourceName}-certificate-validation`,
    {
      certificateArn: certificate.arn,
      region: "us-east-1",
      validationRecordFqdns: records.map(({ record }) => record.fqdn),
    },
    { ...acmOptions, dependsOn: records.map(({ record }) => record) }
  );
  return {
    arn: validation.certificateArn,
    certificate,
    validation,
    validationRecords: Object.fromEntries(
      records.flatMap(({ domains, record }) => domains.map((domain) => [domain, record]))
    ),
  };
}

function validationRecordDomain(domain: string): string {
  return domain.replace(/^\*\./, "").toLowerCase();
}

function planAliasRecords(
  config: ICdnConfig,
  distribution: IEdgeDistributionConfig,
  hostname: string
): IAliasPlan | undefined {
  const dns = distribution.dns;
  const hostDns = dns?.records?.[hostname];
  const publish = hostDns?.publish ?? dns?.publish ?? true;
  const recordTypes = [
    ...new Set<DnsRecordType>(hostDns?.recordTypes ?? dns?.recordTypes ?? ["A", "AAAA"]),
  ];
  if (!publish || recordTypes.length === 0) return undefined;

  const explicitZone =
    hostDns?.zoneKey !== undefined || hostDns?.hostedZoneId !== undefined ? hostDns : dns;
  const configKey = `distributions.${distribution.hostname}.dns`;
  if (explicitZone?.zoneKey !== undefined && explicitZone.hostedZoneId !== undefined) {
    throw new ConfigError(
      `DNS for "${hostname}" must supply either zoneKey or hostedZoneId`,
      "CONFIG_INVALID",
      configKey
    );
  }
  const zone =
    explicitZone?.zoneKey === undefined
      ? undefined
      : resolveRoute53Zone(config, explicitZone.zoneKey, configKey);
  const hostedZoneId = zone?.hostedZoneId ?? explicitZone?.hostedZoneId ?? config.hostedZoneId;
  if (!hostedZoneId) {
    throw new ConfigError(
      `DNS publication for "${hostname}" requires a hostedZoneId or zoneKey`,
      "CONFIG_MISSING",
      configKey
    );
  }
  return {
    hostname,
    hostedZoneId,
    provider: hostDns?.provider ?? dns?.provider ?? zone?.provider ?? config.providers?.route53,
    protect: hostDns?.protect ?? dns?.protect,
    recordTypes,
  };
}

function resolveRoute53Zone(
  config: ICdnConfig,
  zoneKey: string,
  configKey: string
): IEdgeRoute53ZoneConfig {
  const zone =
    config.route53Zones && Object.hasOwn(config.route53Zones, zoneKey)
      ? config.route53Zones[zoneKey]
      : undefined;
  if (!zone?.hostedZoneId) {
    throw new ConfigError(
      `Route 53 zone key "${zoneKey}" must identify a configured zone with a hostedZoneId`,
      "CONFIG_INVALID",
      configKey
    );
  }
  return zone;
}

function createAliasRecords(
  name: string,
  plan: IAliasPlan,
  distribution: IEdgeDistributionConfig,
  domainName: pulumi.Input<string>
): IEdgeNativeDnsRecords {
  const aliasName = `${name}-${toResourceName(plan.hostname)}`;
  const recordNames = distribution.resourceNames?.dnsRecords?.[plan.hostname];
  const options =
    plan.protect !== undefined || plan.provider
      ? { provider: plan.provider, protect: plan.protect }
      : undefined;
  return Object.fromEntries(
    plan.recordTypes.map((type) => {
      const family = type === "A" ? "a" : "aaaa";
      return [
        family,
        createAliasRecord(
          recordNames?.[family] ?? `${aliasName}-${family}`,
          plan.hostname,
          type,
          plan.hostedZoneId,
          domainName,
          options
        ),
      ];
    })
  );
}

function validateDistributionPolicies(
  distribution: IEdgeDistributionConfig,
  privateOrigin: boolean,
  viewerIpHeader?: string,
  clientHostHeader = DEFAULT_CLIENT_HOST_HEADER
): IEdgeDistributionConfig["originRequestPolicy"] {
  const {
    originRequestPolicy,
    originRequestPolicyId,
    responseHeadersPolicy,
    responseHeadersPolicyId,
  } = distribution;
  if (originRequestPolicy && originRequestPolicyId !== undefined) {
    throw new ConfigError(
      "originRequestPolicy and originRequestPolicyId are mutually exclusive",
      "CONFIG_INVALID",
      "originRequestPolicy"
    );
  }
  if (responseHeadersPolicy && responseHeadersPolicyId !== undefined) {
    throw new ConfigError(
      "responseHeadersPolicy and responseHeadersPolicyId are mutually exclusive",
      "CONFIG_INVALID",
      "responseHeadersPolicy"
    );
  }
  for (const behavior of distribution.orderedCacheBehaviors ?? []) {
    if (behavior.originRequestPolicy && behavior.originRequestPolicyId !== undefined) {
      throw new ConfigError(
        "originRequestPolicy and originRequestPolicyId are mutually exclusive",
        "CONFIG_INVALID",
        "orderedCacheBehaviors.originRequestPolicy"
      );
    }
    if (behavior.responseHeadersPolicy && behavior.responseHeadersPolicyId !== undefined) {
      throw new ConfigError(
        "responseHeadersPolicy and responseHeadersPolicyId are mutually exclusive",
        "CONFIG_INVALID",
        "orderedCacheBehaviors.responseHeadersPolicy"
      );
    }
  }
  return originRequestPolicy
    ? prepareOriginRequestPolicy(
        originRequestPolicy,
        privateOrigin,
        viewerIpHeader,
        clientHostHeader
      )
    : undefined;
}

function prepareOriginRequestPolicy(
  originRequestPolicy: NonNullable<IEdgeDistributionConfig["originRequestPolicy"]>,
  privateOrigin: boolean,
  viewerIpHeader?: string,
  clientHostHeader = DEFAULT_CLIENT_HOST_HEADER,
  configKey = "originRequestPolicy.headersConfig"
): NonNullable<IEdgeDistributionConfig["originRequestPolicy"]> {
  if (!privateOrigin && !viewerIpHeader) return originRequestPolicy;
  const headersConfig = pulumi.output(originRequestPolicy.headersConfig).apply((headers) => {
    const items = [...(headers.headers?.items ?? [])];
    const isHeader = (header: string, name: string) => header.toLowerCase() === name.toLowerCase();
    const listsHost = items.some((header) => isHeader(header, "host"));
    const forwardsHost =
      !privateOrigin ||
      headers.headerBehavior === "allViewer" ||
      headers.headerBehavior === "allViewerAndWhitelistCloudFront" ||
      (headers.headerBehavior === "whitelist" && listsHost) ||
      (headers.headerBehavior === "allExcept" && !items.some((header) => isHeader(header, "host")));
    if (!forwardsHost) {
      throw new ConfigError(
        "A private CloudFront origin requires originRequestPolicy to forward the viewer Host header",
        "CONFIG_INVALID",
        "originRequestPolicy.headersConfig"
      );
    }
    const requiredHeaders = [
      ...(privateOrigin ? [clientHostHeader] : []),
      ...(viewerIpHeader ? [viewerIpHeader] : []),
    ];
    if (headers.headerBehavior === "none") {
      if (privateOrigin) {
        throw new ConfigError(
          "A private CloudFront origin requires originRequestPolicy to forward the viewer Host header",
          "CONFIG_INVALID",
          "originRequestPolicy.headersConfig"
        );
      }
      return { headerBehavior: "whitelist", headers: { items: requiredHeaders } };
    }
    if (headers.headerBehavior === "whitelist") {
      const missingHeaders = requiredHeaders.filter(
        (required) => !items.some((header) => isHeader(header, required))
      );
      if (items.length + missingHeaders.length > ORIGIN_REQUEST_POLICY_MAX_HEADERS) {
        throw new ConfigError(
          `Adding required headers would exceed CloudFront's ${ORIGIN_REQUEST_POLICY_MAX_HEADERS}-header limit`,
          "CONFIG_INVALID",
          `${configKey}.headers.items`
        );
      }
      items.push(...missingHeaders);
    }
    if (headers.headerBehavior === "allExcept") {
      const requiredNames = new Set(requiredHeaders.map((header) => header.toLowerCase()));
      const safeItems = items.filter((header) => !requiredNames.has(header.toLowerCase()));
      if (safeItems.length === items.length) return headers;
      return {
        ...headers,
        headers: { items: safeItems },
      };
    }
    return headers.headerBehavior === "whitelist" ? { ...headers, headers: { items } } : headers;
  });
  return { ...originRequestPolicy, headersConfig };
}

function createVpcOrigin(
  name: string,
  config: NonNullable<ICdnConfig["vpcOrigin"]>,
  options: Pick<ICdnConfig, "providers" | "resourceNames" | "vpcOriginProtect" | "tags">
): IVpcOriginResources {
  const isNlb = config.type === "nlb-vpc";
  const loadBalancerArn = isNlb ? config.nlbArn : config.albArn;
  const resourceLabel = isNlb ? "NLB" : "ALB";
  const arnConfigKey = isNlb ? "vpcOrigin.nlbArn" : "vpcOrigin.albArn";
  const securityGroupConfigKey = isNlb
    ? "vpcOrigin.nlbSecurityGroupIds"
    : "vpcOrigin.albSecurityGroupIds";
  const configuredSecurityGroupInput = isNlb
    ? config.nlbSecurityGroupIds
    : config.albSecurityGroupIds;
  const originProvider = options.providers?.origin;
  const listenerLookup = isNlb && originProvider ? config.listenerLookup : getNlbListeners;
  if (typeof listenerLookup !== "function") {
    throw new ConfigError(
      "vpcOrigin.listenerLookup is required when providers.origin is set for an NLB",
      "CONFIG_MISSING",
      "vpcOrigin.listenerLookup"
    );
  }
  const originLookupOptions = originProvider ? { provider: originProvider } : undefined;
  const loadBalancer = aws.lb.getLoadBalancerOutput({ arn: loadBalancerArn }, originLookupOptions);
  const httpPort = config.httpPort ?? 80;
  const subnets = loadBalancer.apply((metadata) =>
    pulumi.all(
      metadata.subnets.map((id) =>
        aws.ec2.getSubnetOutput({ id, region: metadata.region }, originLookupOptions)
      )
    )
  );
  const routeTables = pulumi.all([loadBalancer, subnets]).apply(([metadata, subnetResults]) =>
    pulumi.all(
      subnetResults.map((subnet) =>
        aws.ec2
          .getRouteTablesOutput(
            {
              filters: [{ name: "association.subnet-id", values: [subnet.id] }],
              vpcId: metadata.vpcId,
              region: metadata.region,
            },
            originLookupOptions
          )
          .apply(({ ids }) => {
            if (ids.length > 1) {
              throw new ConfigError(
                `Subnet "${subnet.id}" has multiple explicit route-table associations`,
                "CONFIG_INVALID",
                arnConfigKey
              );
            }
            const explicitRouteTableId = ids[0];
            return explicitRouteTableId
              ? aws.ec2.getRouteTableOutput(
                  { routeTableId: explicitRouteTableId, region: metadata.region },
                  originLookupOptions
                )
              : aws.ec2.getRouteTableOutput(
                  {
                    filters: [{ name: "association.main", values: ["true"] }],
                    vpcId: metadata.vpcId,
                    region: metadata.region,
                  },
                  originLookupOptions
                );
          })
      )
    )
  );
  const internetGateway = loadBalancer.apply((metadata) =>
    aws.ec2.getInternetGatewayOutput(
      {
        filters: [{ name: "attachment.vpc-id", values: [metadata.vpcId] }],
        region: metadata.region,
      },
      originLookupOptions
    )
  );
  const configuredSecurityGroupIds = pulumi.all<pulumi.Input<string>>([
    ...(configuredSecurityGroupInput ?? []),
  ]);
  const baseValidation = pulumi
    .all([loadBalancer, subnets, routeTables, internetGateway, configuredSecurityGroupIds])
    .apply(([metadata, subnetResults, routeTableResults, gateway, groupIds]) => {
      validateVpcOriginLoadBalancer(
        metadata,
        subnetResults,
        routeTableResults,
        gateway,
        groupIds,
        isNlb ? "network" : "application",
        resourceLabel,
        arnConfigKey,
        securityGroupConfigKey
      );
      if (isNlb && metadata.ipAddressType !== "ipv4") {
        throw new ConfigError(
          `CloudFront VPC Origin NLB "${metadata.arn}" must use IPv4; dual-stack NLBs are not eligible`,
          "CONFIG_INVALID",
          arnConfigKey
        );
      }
      return { arn: metadata.arn };
    });

  const validation = isNlb
    ? pulumi
        .all([baseValidation, loadBalancer.apply(({ region, arn }) => listenerLookup(region, arn))])
        .apply(([validated, listeners]) => {
          const tlsListener = listeners.find(({ protocol }) => protocol.toUpperCase() === "TLS");
          if (tlsListener) {
            throw new ConfigError(
              `CloudFront VPC Origin NLB "${validated.arn}" cannot have a TLS listener (port ${tlsListener.port})`,
              "CONFIG_INVALID",
              arnConfigKey
            );
          }
          const tcpListener = listeners.find(
            ({ protocol, port }) => protocol.toUpperCase() === "TCP" && port === httpPort
          );
          if (!tcpListener) {
            throw new ConfigError(
              `CloudFront VPC Origin NLB "${validated.arn}" must have a TCP listener on HTTP port ${httpPort}`,
              "CONFIG_INVALID",
              arnConfigKey
            );
          }
          return validated;
        })
    : baseValidation;

  const originProtocolPolicy = config.originProtocolPolicy ?? (isNlb ? "http-only" : "https-only");
  const httpsPort = config.type === "alb-vpc" ? (config.httpsPort ?? 443) : 443;
  const resource = new aws.cloudfront.VpcOrigin(
    options.resourceNames?.vpcOrigin ?? `${name}-vpc-origin`,
    {
      vpcOriginEndpointConfig: {
        name: config.endpointName ?? `${name}-vpc-origin`.slice(0, 64),
        arn: validation.apply(({ arn }) => arn),
        httpPort,
        httpsPort,
        originProtocolPolicy,
        originSslProtocols: { items: ["TLSv1.2"], quantity: 1 },
      },
      tags: options.tags,
    },
    { provider: options.providers?.cloudFront, protect: options.vpcOriginProtect }
  );

  const originDnsName = loadBalancer.apply((metadata) => metadata.dnsName);
  const ingress = config.securityGroupIngress;
  if (ingress?.mode === "external") {
    return { resource, originDnsName, ingressDependencies: ingress.dependencies ?? [] };
  }

  const managedSecurityGroupIds = aws.ec2
    .getSecurityGroupsOutput(
      {
        filters: [
          { name: "group-name", values: [VPC_ORIGIN_MANAGED_SECURITY_GROUP] },
          { name: "vpc-id", values: [loadBalancer.apply((metadata) => metadata.vpcId)] },
        ],
        region: loadBalancer.apply((metadata) => metadata.region),
      },
      { ...originLookupOptions, dependsOn: [resource] }
    )
    .apply(({ ids }) => ids)
    .apply((ids) => {
      if (ids.length !== 1) {
        throw new ConfigError(
          `Expected one AWS-managed ${VPC_ORIGIN_MANAGED_SECURITY_GROUP} security group for ${resourceLabel} VPC origin, found ${ids.length}`,
          "CONFIG_INVALID",
          arnConfigKey
        );
      }
      const id = ids[0];
      if (!id) {
        throw new ConfigError(
          `AWS-managed ${VPC_ORIGIN_MANAGED_SECURITY_GROUP} lookup returned no security group ID`,
          "CONFIG_INVALID",
          arnConfigKey
        );
      }
      return id;
    });

  const securityGroupPort = config.securityGroupPort;
  const ports = securityGroupPort
    ? [securityGroupPort]
    : isNlb
      ? [httpPort]
      : originProtocolPolicy === "match-viewer"
        ? [...new Set([httpPort, httpsPort])]
        : [originProtocolPolicy === "http-only" ? httpPort : httpsPort];
  const securityGroupIds: ReadonlyArray<pulumi.Input<string>> = configuredSecurityGroupInput?.length
    ? configuredSecurityGroupInput
    : [
        loadBalancer.apply((metadata) => {
          if (metadata.securityGroups.length !== 1) {
            throw new ConfigError(
              `${resourceLabel} has multiple security groups; provide ${isNlb ? "nlbSecurityGroupIds" : "albSecurityGroupIds"} to select which group receives CloudFront ingress`,
              "CONFIG_INVALID",
              securityGroupConfigKey
            );
          }
          const securityGroupId = metadata.securityGroups[0];
          if (!securityGroupId) {
            throw new ConfigError(
              `${resourceLabel} has no security group to allow CloudFront VPC Origin traffic`,
              "CONFIG_INVALID",
              securityGroupConfigKey
            );
          }
          return securityGroupId;
        }),
      ];
  const securityGroupRules = securityGroupIds.flatMap((securityGroupId, index) =>
    ports.map(
      (port) =>
        new aws.ec2.SecurityGroupRule(
          `${name}-cloudfront-origin-${index}-${port}`,
          {
            type: "ingress",
            protocol: "tcp",
            fromPort: port,
            toPort: port,
            securityGroupId,
            sourceSecurityGroupId: managedSecurityGroupIds,
            description: `Allow CloudFront VPC Origin traffic to the private ${resourceLabel}`,
          },
          { ...originLookupOptions, dependsOn: [resource] }
        )
    )
  );

  return {
    resource,
    originDnsName,
    ingressDependencies: securityGroupRules,
  };
}

function validateVpcOriginLoadBalancer(
  loadBalancer: aws.lb.GetLoadBalancerResult,
  subnets: aws.ec2.GetSubnetResult[],
  routeTables: aws.ec2.GetRouteTableResult[],
  internetGateway: aws.ec2.GetInternetGatewayResult,
  configuredSecurityGroupIds: string[],
  expectedLoadBalancerType: "application" | "network",
  resourceLabel: "ALB" | "NLB",
  arnConfigKey: string,
  securityGroupConfigKey: string
): void {
  const loadBalancerKind =
    resourceLabel === "ALB" ? "Application Load Balancer" : "Network Load Balancer";
  if (loadBalancer.loadBalancerType !== expectedLoadBalancerType) {
    throw new ConfigError(
      `CloudFront VPC Origin ${resourceLabel} ARN "${loadBalancer.arn}" must identify a ${loadBalancerKind}`,
      "CONFIG_INVALID",
      arnConfigKey
    );
  }
  if (!loadBalancer.internal) {
    throw new ConfigError(
      `CloudFront VPC Origin ${resourceLabel} "${loadBalancer.arn}" must be internal; internet-facing load balancers are not eligible`,
      "CONFIG_INVALID",
      arnConfigKey
    );
  }
  if (loadBalancer.securityGroups.length === 0) {
    throw new ConfigError(
      `CloudFront VPC Origin ${resourceLabel} "${loadBalancer.arn}" must have at least one security group`,
      "CONFIG_INVALID",
      arnConfigKey
    );
  }
  if (configuredSecurityGroupIds.length === 0 && loadBalancer.securityGroups.length > 1) {
    throw new ConfigError(
      `${resourceLabel} has multiple security groups; provide ${resourceLabel === "NLB" ? "nlbSecurityGroupIds" : "albSecurityGroupIds"} to select which group receives CloudFront ingress`,
      "CONFIG_INVALID",
      securityGroupConfigKey
    );
  }
  const unattachedSecurityGroup = configuredSecurityGroupIds.find(
    (securityGroupId) => !loadBalancer.securityGroups.includes(securityGroupId)
  );
  if (unattachedSecurityGroup !== undefined) {
    throw new ConfigError(
      `Configured ${resourceLabel} security group "${unattachedSecurityGroup}" is not attached to the ${resourceLabel}`,
      "CONFIG_INVALID",
      securityGroupConfigKey
    );
  }
  if (!VPC_ORIGIN_SUPPORTED_REGIONS.has(loadBalancer.region)) {
    throw new ConfigError(
      `CloudFront VPC Origins are not supported in ${resourceLabel} region "${loadBalancer.region}"`,
      "CONFIG_INVALID",
      arnConfigKey
    );
  }
  if (subnets.length === 0 || subnets.length !== routeTables.length) {
    throw new ConfigError(
      `CloudFront VPC Origin ${resourceLabel} "${loadBalancer.arn}" must use private subnets with route tables`,
      "CONFIG_INVALID",
      arnConfigKey
    );
  }
  for (const [index, subnet] of subnets.entries()) {
    if (subnet.vpcId !== loadBalancer.vpcId) {
      throw new ConfigError(
        `${resourceLabel} subnet "${subnet.id}" is not in the load balancer VPC "${loadBalancer.vpcId}"`,
        "CONFIG_INVALID",
        arnConfigKey
      );
    }
    if (subnet.availableIpAddressCount < 1) {
      throw new ConfigError(
        `${resourceLabel} subnet "${subnet.id}" needs at least one available IPv4 address for a CloudFront VPC Origin`,
        "CONFIG_INVALID",
        arnConfigKey
      );
    }
    const unavailableAz = UNAVAILABLE_AZ_IDS[loadBalancer.region];
    if (subnet.availabilityZoneId === unavailableAz) {
      throw new ConfigError(
        `${resourceLabel} subnet "${subnet.id}" is in unavailable CloudFront VPC Origin AZ "${subnet.availabilityZoneId}" for region "${loadBalancer.region}"`,
        "CONFIG_INVALID",
        arnConfigKey
      );
    }
    const hasInternetGatewayRoute = routeTables[index]?.routes.some(
      (route) =>
        (route.cidrBlock === "0.0.0.0/0" || route.ipv6CidrBlock === "::/0") &&
        route.gatewayId.startsWith("igw-")
    );
    if (hasInternetGatewayRoute) {
      throw new ConfigError(
        `${resourceLabel} subnet "${subnet.id}" must be private for a CloudFront VPC Origin`,
        "CONFIG_INVALID",
        arnConfigKey
      );
    }
  }
  if (!internetGateway.attachments.some((attachment) => attachment.vpcId === loadBalancer.vpcId)) {
    throw new ConfigError(
      `VPC "${loadBalancer.vpcId}" must have an attached internet gateway for a CloudFront VPC Origin`,
      "CONFIG_INVALID",
      arnConfigKey
    );
  }
}

function createAliasRecord(
  resourceName: string,
  hostname: string,
  type: DnsRecordType,
  zoneId: pulumi.Input<string>,
  distributionDomainName: pulumi.Input<string>,
  options?: pulumi.CustomResourceOptions
): aws.route53.Record {
  return new aws.route53.Record(
    resourceName,
    {
      zoneId,
      name: hostname,
      type,
      aliases: [
        {
          name: distributionDomainName,
          zoneId: "Z2FDTNDATAQYW2",
          evaluateTargetHealth: false,
        },
      ],
    },
    options
  );
}

function resolveOriginAuthHeader(
  config: ICdnConfig,
  clientHostHeader: string
): { name: string; value: pulumi.Input<string> } | undefined {
  const { originAuth, originSecretHeader, originSecretValue } = config;
  if (originAuth) {
    if (originSecretHeader !== undefined || originSecretValue !== undefined) {
      throw new ConfigError(
        "originAuth and the legacy origin secret fields are mutually exclusive",
        "CONFIG_INVALID",
        "originAuth"
      );
    }
    validateCustomHeader(originAuth.headerName, "originAuth.headerName");
    if (originAuth.headerName.toLowerCase() === clientHostHeader.toLowerCase()) {
      throw new ConfigError(
        "originAuth.headerName must differ from clientHostHeader",
        "CONFIG_INVALID",
        "originAuth.headerName"
      );
    }
    return { name: originAuth.headerName, value: pulumi.secret(originAuth.value) };
  }
  if (originSecretHeader !== undefined && originSecretValue !== undefined) {
    validateCustomHeader(originSecretHeader, "originSecretHeader");
    return { name: originSecretHeader, value: originSecretValue };
  }
  if (originSecretHeader !== undefined || originSecretValue !== undefined) {
    throw new ConfigError(
      "originSecretHeader and originSecretValue must be supplied together",
      "CONFIG_INVALID",
      "originSecretHeader"
    );
  }
  if (!config.vpcOrigin) {
    throw new ConfigError(
      "A public CloudFront origin requires originAuth or the legacy origin secret fields",
      "CONFIG_MISSING",
      "originAuth"
    );
  }
  return undefined;
}

function validateConfig(name: string, config: ICdnConfig, clientHostHeader: string): void {
  if (config.distributions.length === 0) {
    throw new ConfigError("At least one CloudFront distribution is required", "CONFIG_MISSING");
  }

  validateCustomHeader(clientHostHeader, "clientHostHeader");
  if (config.vpcOrigin) {
    validateVpcOriginEndpointName(config.vpcOrigin.endpointName);
    const ingress = config.vpcOrigin.securityGroupIngress;
    const ingressMode = ingress?.mode;
    if (ingress !== undefined && ingressMode !== "managed" && ingressMode !== "external") {
      throw new ConfigError(
        'CloudFront VPC Origin securityGroupIngress.mode must be "managed" or "external"',
        "CONFIG_INVALID",
        "vpcOrigin.securityGroupIngress.mode"
      );
    }

    const portOptions: ReadonlyArray<readonly [string, number | undefined]> =
      config.vpcOrigin.type === "alb-vpc"
        ? [
            ["httpPort", config.vpcOrigin.httpPort ?? 80],
            ["httpsPort", config.vpcOrigin.httpsPort ?? 443],
            ["securityGroupPort", config.vpcOrigin.securityGroupPort],
          ]
        : [
            ["httpPort", config.vpcOrigin.httpPort ?? 80],
            ["securityGroupPort", config.vpcOrigin.securityGroupPort],
          ];
    const protocol =
      config.vpcOrigin.originProtocolPolicy ??
      (config.vpcOrigin.type === "alb-vpc" ? "https-only" : "http-only");
    if (config.vpcOrigin.type === "nlb-vpc" && protocol !== "http-only") {
      throw new ConfigError(
        `CloudFront VPC Origin NLB must use http-only; got "${protocol}"`,
        "CONFIG_INVALID",
        "vpcOrigin.originProtocolPolicy"
      );
    }
    if (
      config.vpcOrigin.type === "alb-vpc" &&
      !["http-only", "https-only", "match-viewer"].includes(protocol)
    ) {
      throw new ConfigError(
        `Unsupported CloudFront VPC Origin protocol policy "${protocol}"`,
        "CONFIG_INVALID",
        "vpcOrigin.originProtocolPolicy"
      );
    }
    for (const [key, port] of portOptions) {
      if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) {
        throw new ConfigError(
          `CloudFront VPC Origin ${key} must be an integer from 1 to 65535`,
          "CONFIG_INVALID",
          `vpcOrigin.${key}`
        );
      }
    }
  }

  if (!config.vpcOrigin) {
    const missingOrigin = config.distributions.find(({ originDomainName }) => !originDomainName);
    if (missingOrigin) {
      throw new ConfigError(
        `Distribution "${missingOrigin.hostname}" requires originDomainName unless a shared vpcOrigin is configured`,
        "CONFIG_MISSING",
        "originDomainName"
      );
    }
  }

  const hostnames = new Set<string>();
  const hostnameResourceSlugs = new Map<string, string>();
  for (const distribution of config.distributions) {
    if (distribution.viewerRequestFunction && !distribution.viewerRequestFunction.code.trim()) {
      throw new ConfigError(
        `Distribution "${distribution.hostname}" viewerRequestFunction.code must not be empty`,
        "CONFIG_INVALID",
        `distributions.${distribution.hostname}.viewerRequestFunction.code`
      );
    }
    if (distribution.viewerRequestFunction?.name !== undefined) {
      const physicalName = distribution.viewerRequestFunction.name;
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(physicalName)) {
        throw new ConfigError(
          `Distribution "${distribution.hostname}" viewerRequestFunction.name must contain 1-64 letters, numbers, underscores, or hyphens`,
          "CONFIG_INVALID",
          `distributions.${distribution.hostname}.viewerRequestFunction.name`
        );
      }
    }
    if (distribution.viewerRequestFunction) {
      const composedCode = composeViewerRequestFunctionCode(
        distribution.viewerRequestFunction.code,
        config.vpcOrigin !== undefined,
        clientHostHeader,
        distribution.viewerIpHeader
      );
      const composedCodeBytes = Buffer.byteLength(composedCode, "utf8");
      if (composedCodeBytes > CLOUDFRONT_FUNCTION_MAX_CODE_BYTES) {
        throw new ConfigError(
          `Distribution "${distribution.hostname}" composed viewer-request function is ${composedCodeBytes} bytes; CloudFront allows at most ${CLOUDFRONT_FUNCTION_MAX_CODE_BYTES} bytes`,
          "CONFIG_INVALID",
          `distributions.${distribution.hostname}.viewerRequestFunction.code`
        );
      }
    }
    if (distribution.viewerIpHeader !== undefined) {
      validateViewerIpHeader(distribution.viewerIpHeader, clientHostHeader, config);
    }
    const aliases = [distribution.hostname, ...(distribution.aliases ?? [])];
    for (const alias of aliases) {
      const hostname = alias.toLowerCase();
      if (hostname !== alias || hostname.includes(":")) {
        throw new ConfigError(
          `Distribution hostname "${alias}" must be a lowercase hostname without a port`,
          "CONFIG_INVALID",
          "distributions"
        );
      }
      if (hostnames.has(hostname)) {
        throw new ConfigError(
          `CloudFront alias "${alias}" is configured more than once`,
          "CONFIG_INVALID",
          "distributions"
        );
      }
      hostnames.add(hostname);
      const slug = toResourceName(hostname);
      const previousHostname = hostnameResourceSlugs.get(slug);
      if (previousHostname !== undefined && previousHostname !== hostname) {
        throw new ConfigError(
          `CloudFront hostnames "${previousHostname}" and "${hostname}" produce the same derived resource name collision "${slug}"`,
          "CONFIG_INVALID",
          "distributions"
        );
      }
      hostnameResourceSlugs.set(slug, hostname);
    }

    const unknownDnsHostname = Object.keys(distribution.dns?.records ?? {}).find(
      (hostname) => !aliases.includes(hostname)
    );
    if (unknownDnsHostname !== undefined) {
      throw new ConfigError(
        `DNS override "${unknownDnsHostname}" must name a hostname or alias of "${distribution.hostname}"`,
        "CONFIG_INVALID",
        `distributions.${distribution.hostname}.dns.records`
      );
    }

    validateCachedMethods(
      distribution.allowedMethods ?? DEFAULT_ALLOWED_METHODS,
      distribution.cachedMethods ?? DEFAULT_CACHED_METHODS,
      `distributions.${distribution.hostname}`
    );
    for (const behavior of distribution.orderedCacheBehaviors ?? []) {
      validateCachedMethods(
        behavior.allowedMethods ?? distribution.allowedMethods ?? DEFAULT_ALLOWED_METHODS,
        behavior.cachedMethods ?? distribution.cachedMethods ?? DEFAULT_CACHED_METHODS,
        `distributions.${distribution.hostname}.orderedCacheBehaviors.${behavior.pathPattern}`
      );
    }
  }

  validateCloudFrontFunctionNameOwnership(name, config);
}

function validateCloudFrontFunctionNameOwnership(name: string, config: ICdnConfig): void {
  const ownersByPhysicalName = new Map<string, string>();
  const register = (physicalName: string, owner: string, configKey: string): void => {
    const existingOwner = ownersByPhysicalName.get(physicalName);
    if (existingOwner !== undefined) {
      throw new ConfigError(
        `CloudFront Function physical name "${physicalName}" is shared by ${existingOwner} and ${owner}`,
        "CONFIG_INVALID",
        configKey
      );
    }
    ownersByPhysicalName.set(physicalName, owner);
  };

  if (
    config.vpcOrigin &&
    config.distributions.some(
      ({ viewerIpHeader, viewerRequestFunction }) => !viewerIpHeader && !viewerRequestFunction
    )
  ) {
    register(
      toCloudFrontFunctionName(`${name}-client-host`),
      "the shared private client-host function",
      "vpcOrigin"
    );
  }

  for (const distribution of config.distributions) {
    if (!distribution.viewerIpHeader && !distribution.viewerRequestFunction) continue;
    register(
      getViewerRequestFunctionPhysicalName(name, distribution),
      `the viewer-request function for distribution "${distribution.hostname}"`,
      `distributions.${distribution.hostname}.viewerRequestFunction.name`
    );
  }
}

function getViewerRequestFunctionPhysicalName(
  name: string,
  distribution: IEdgeDistributionConfig
): string {
  if (distribution.viewerRequestFunction?.name !== undefined) {
    return distribution.viewerRequestFunction.name;
  }
  const resourceName = `${name}-${toResourceName(distribution.hostname)}`;
  return toCloudFrontFunctionName(
    `${resourceName}-${distribution.viewerIpHeader ? "viewer-ip" : "viewer-request"}`
  );
}

function validateCachedMethods(
  allowedMethods: ReadonlyArray<string>,
  cachedMethods: ReadonlyArray<string>,
  configKey: string
): void {
  const allowed = new Set(allowedMethods);
  const invalidMethod = cachedMethods.find((method) => !allowed.has(method));
  if (invalidMethod) {
    throw new ConfigError(
      `CloudFront cached methods must be included in allowed methods; "${invalidMethod}" is not allowed`,
      "CONFIG_INVALID",
      configKey
    );
  }
}

function validateCustomHeader(header: string, configKey: string): void {
  const normalized = header.toLowerCase();
  if (
    normalized.startsWith(FORWARDED_HEADER_PREFIX) ||
    normalized.startsWith(RESERVED_HEADER_PREFIX)
  ) {
    throw new ConfigError(
      `${configKey} must not use the ${FORWARDED_HEADER_PREFIX} or ${RESERVED_HEADER_PREFIX} prefix`,
      "CONFIG_INVALID",
      configKey
    );
  }
}

function validateVpcOriginEndpointName(endpointName: string | undefined): void {
  if (endpointName === undefined) return;
  if (!/^[A-Za-z0-9_-]+$/.test(endpointName)) {
    throw new ConfigError(
      "vpcOrigin.endpointName must be non-empty and contain only letters, numbers, hyphens, or underscores",
      "CONFIG_INVALID",
      "vpcOrigin.endpointName"
    );
  }
}

function validateViewerIpHeader(
  header: string,
  clientHostHeader: string,
  config: ICdnConfig
): void {
  const normalized = header.toLowerCase();
  const originAuthHeader = config.originAuth?.headerName ?? config.originSecretHeader;
  if (!/^[!#$%&'*+.^_`|~0-9a-z-]+$/i.test(header)) {
    throw new ConfigError(
      "viewerIpHeader must be a valid HTTP header name",
      "CONFIG_INVALID",
      "viewerIpHeader"
    );
  }
  if (
    VIEWER_REQUEST_DISALLOWED_HEADERS.has(normalized) ||
    VIEWER_REQUEST_DISALLOWED_PREFIXES.some((prefix) => normalized.startsWith(prefix)) ||
    normalized === clientHostHeader.toLowerCase() ||
    (originAuthHeader !== undefined && normalized === originAuthHeader.toLowerCase())
  ) {
    throw new ConfigError(
      "viewerIpHeader must not use a reserved header or collide with clientHostHeader/origin authentication",
      "CONFIG_INVALID",
      "viewerIpHeader"
    );
  }
}

function composeViewerRequestFunctionCode(
  customCode: string,
  privateOrigin: boolean,
  clientHostHeader: string,
  viewerIpHeader?: string
): string {
  const customLines = customCode
    .split(/\r?\n/)
    .map((line) => `    ${line}`)
    .join("\n");
  const clientHostAssignment = privateOrigin
    ? `  request.headers[${JSON.stringify(clientHostHeader.toLowerCase())}] = { value: request.headers.host.value };\n`
    : "";
  const viewerIpAssignment = viewerIpHeader
    ? `  request.headers[${JSON.stringify(viewerIpHeader.toLowerCase())}] = { value: event.viewer.ip };\n`
    : "";

  return `function handler(event) {\n  var request = event.request;\n  var customResponse = (function(event, request) {\n${customLines}\n  })(event, request);\n  if (customResponse && customResponse.statusCode !== undefined) return customResponse;\n${clientHostAssignment}${viewerIpAssignment}  return request;\n}`;
}

function toCloudFrontFunctionName(candidate: string): string {
  if (/^[a-zA-Z0-9_-]{1,64}$/.test(candidate)) return candidate;

  const sanitized = candidate.replace(/[^a-zA-Z0-9_-]/g, "-").replace(/^-+/, "") || "nimbus";
  if (sanitized.length <= 64) return sanitized;

  let hash = 2166136261;
  for (const character of candidate) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  const suffix = (hash >>> 0).toString(16).padStart(8, "0");
  return `${sanitized.slice(0, 55)}-${suffix}`;
}

function toResourceName(hostname: string): string {
  return hostname.replaceAll(".", "-");
}
