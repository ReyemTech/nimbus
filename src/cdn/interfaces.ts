/**
 * CDN interfaces for @reyemtech/nimbus.
 *
 * @module cdn/interfaces
 */

import type * as aws from "@pulumi/aws";
import type * as pulumi from "@pulumi/pulumi";
import type { CloudArg, ResolvedCloudTarget } from "../types";

export type CloudFrontAllowedMethod =
  | "GET"
  | "HEAD"
  | "OPTIONS"
  | "PUT"
  | "POST"
  | "PATCH"
  | "DELETE";
export type CloudFrontCachedMethod = "GET" | "HEAD" | "OPTIONS";
export type CloudFrontViewerProtocolPolicy = "allow-all" | "https-only" | "redirect-to-https";

/** Ownership of the load balancer security-group ingress for a CloudFront VPC Origin. */
export type CloudFrontVpcOriginSecurityGroupIngress =
  | { readonly mode: "managed" }
  | {
      readonly mode: "external";
      /** Caller-owned same-stack resources that the distributions must wait for. */
      readonly dependencies?: ReadonlyArray<pulumi.Resource>;
    };

/** Shared private Application Load Balancer origin managed by CloudFront VPC Origins. */
export interface IEdgeVpcAlbOriginConfig {
  readonly type: "alb-vpc";
  /**
   * Explicit names must be non-empty ASCII letters, digits, hyphens, or underscores. They are
   * passed unchanged and may exceed 64 characters. If omitted, the derived default retains its
   * legacy 64-character truncation.
   */
  readonly endpointName?: string;
  /** ARN of an existing internal Application Load Balancer. */
  readonly albArn: pulumi.Input<string>;
  /** CloudFront-to-ALB protocol. Defaults to HTTPS only. */
  readonly originProtocolPolicy?: "http-only" | "https-only" | "match-viewer";
  /** Port used for HTTP when the protocol policy permits HTTP. Defaults to 80. */
  readonly httpPort?: number;
  /** Port used for HTTPS when the protocol policy permits HTTPS. Defaults to 443. */
  readonly httpsPort?: number;
  /** Port for managed ingress rules. Defaults to the origin listener port(s). */
  readonly securityGroupPort?: number;
  /** ALB security groups selected for ingress. Required if multiple are attached. */
  readonly albSecurityGroupIds?: ReadonlyArray<pulumi.Input<string>>;
  /** Ingress rule ownership. Defaults to Nimbus-managed rules. */
  readonly securityGroupIngress?: CloudFrontVpcOriginSecurityGroupIngress;
}

/** Shared private Network Load Balancer origin managed by CloudFront VPC Origins. */
export interface IEdgeVpcNlbOriginConfig {
  readonly type: "nlb-vpc";
  /**
   * Explicit names must be non-empty ASCII letters, digits, hyphens, or underscores. They are
   * passed unchanged and may exceed 64 characters. If omitted, the derived default retains its
   * legacy 64-character truncation.
   */
  readonly endpointName?: string;
  /** ARN of an existing internal Network Load Balancer. */
  readonly nlbArn: pulumi.Input<string>;
  /** NLB origins must use HTTP because CloudFront VPC Origins reject TLS listeners. */
  readonly originProtocolPolicy?: "http-only";
  /** Port used for CloudFront-to-NLB HTTP. Defaults to 80. */
  readonly httpPort?: number;
  /** Port for managed ingress rules. Defaults to httpPort. */
  readonly securityGroupPort?: number;
  /** NLB security groups selected for ingress. Required if multiple are attached. */
  readonly nlbSecurityGroupIds?: ReadonlyArray<pulumi.Input<string>>;
  /** Ingress rule ownership. Defaults to Nimbus-managed rules. */
  readonly securityGroupIngress?: CloudFrontVpcOriginSecurityGroupIngress;
  /**
   * Lists every listener, following pagination, using the same AWS identity as providers.origin.
   * Required when providers.origin is set. The default provider path uses the AWS SDK directly.
   */
  readonly listenerLookup?: (
    region: string,
    arn: string
  ) => Promise<ReadonlyArray<{ protocol: string; port: number }>>;
}

export type IEdgeVpcOriginConfig = IEdgeVpcAlbOriginConfig | IEdgeVpcNlbOriginConfig;

/** An ordered CloudFront behavior for a path with distinct cache semantics. */
export interface IEdgeOrderedCacheBehavior {
  /** CloudFront path pattern, for example `/booking-confirmed*`. */
  readonly pathPattern: string;
  /** Whether CloudFront compresses responses for this path. */
  readonly compress?: boolean;
  /** Cache policy ID, including an AWS managed policy or an IaC-created custom policy. */
  readonly cachePolicyId?: pulumi.Input<string>;
  /** Optional origin request policy ID. Caller-owned policies for private origins must forward Host, clientHostHeader, and viewerIpHeader when configured. */
  readonly originRequestPolicyId?: pulumi.Input<string>;
  /** Create an ordered-behavior origin request policy. */
  readonly originRequestPolicy?: Omit<aws.cloudfront.OriginRequestPolicyArgs, "name">;
  /** Optional response headers policy ID. */
  readonly responseHeadersPolicyId?: pulumi.Input<string>;
  /** Create an ordered-behavior response headers policy. */
  readonly responseHeadersPolicy?: Omit<aws.cloudfront.ResponseHeadersPolicyArgs, "name">;
  /** Optional allowed viewer methods. Defaults to the distribution's methods. */
  readonly allowedMethods?: ReadonlyArray<CloudFrontAllowedMethod>;
  /** Optional methods CloudFront may cache. Defaults to the distribution's methods. */
  readonly cachedMethods?: ReadonlyArray<CloudFrontCachedMethod>;
  /** Optional viewer protocol policy. Defaults to the distribution's policy. */
  readonly viewerProtocolPolicy?: CloudFrontViewerProtocolPolicy;
}

/** Shared AWS providers for the edge, its regional origin, and Route 53. */
export interface IEdgeProviders {
  readonly cloudFront?: aws.Provider;
  /** Regional provider for VPC origin lookups and ingress rules. NLBs require listenerLookup. */
  readonly origin?: aws.Provider;
  readonly route53?: aws.Provider;
}

/** An authoritative Route 53 zone and its optional account-specific provider. */
export interface IEdgeRoute53ZoneConfig {
  readonly hostedZoneId: pulumi.Input<string>;
  readonly provider?: aws.Provider;
}

/** Publication settings for a primary or alias hostname. */
export interface IEdgeDnsRecordConfig {
  /** A direct zone ID, in place of a route53Zones key. */
  readonly hostedZoneId?: pulumi.Input<string>;
  /** The key of an authoritative zone in route53Zones. */
  readonly zoneKey?: string;
  readonly provider?: aws.Provider;
  /** Publish alias records for this hostname. Defaults to true. */
  readonly publish?: boolean;
  /** Address families to publish. Defaults to A and AAAA. */
  readonly recordTypes?: ReadonlyArray<"A" | "AAAA">;
  readonly protect?: boolean;
}

/** Default publication settings for a distribution and overrides keyed by hostname. */
export interface IEdgeDistributionDnsConfig extends IEdgeDnsRecordConfig {
  readonly records?: Readonly<Record<string, IEdgeDnsRecordConfig>>;
}

/** A DNS-validated ACM certificate created in us-east-1. */
export interface IEdgeManagedCertificateConfig {
  /** Defaults to the primary CloudFront hostname. */
  readonly primaryDomain?: string;
  /** Defaults to CloudFront aliases. */
  readonly subjectAlternativeNames?: ReadonlyArray<string>;
  /** Maps each certificate domain to an authoritative zone key in route53Zones. */
  readonly validationZones: Readonly<Record<string, string>>;
  readonly protect?: boolean;
}

/** Pulumi logical names for resources shared across distributions. */
export interface IEdgeResourceNames {
  readonly vpcOrigin?: string;
  readonly originRequestPolicy?: string;
  readonly clientHostFunction?: string;
}

/** Pulumi logical names for resources scoped to a distribution. */
export interface IEdgeDistributionResourceNames {
  readonly distribution?: string;
  readonly clientIpFunction?: string;
  /** Pulumi logical name for caller-configured composed viewer-request logic. */
  readonly viewerRequestFunction?: string;
  readonly responseHeadersPolicy?: string;
  readonly originRequestPolicy?: string;
  readonly managedCertificate?: string;
  readonly certificateValidation?: string;
  /** Logical names for ACM DNS validation records, keyed by certificate domain. */
  readonly certificateValidationRecords?: Readonly<Record<string, string>>;
  readonly dnsRecords?: Readonly<Record<string, { readonly a?: string; readonly aaaa?: string }>>;
}

/** A hostname-specific CloudFront distribution configuration. */
export interface IEdgeDistributionConfig {
  /** Public hostname served by this distribution. */
  readonly hostname: string;
  /** Optional CloudFront comment retained when adopting an existing distribution. */
  readonly comment?: string;
  /** Native CloudFront origin ID. Defaults to the existing derived hostname name. */
  readonly originId?: string;
  /** HTTPS public custom-origin hostname, normally the cluster-only origin hostname. */
  readonly originDomainName?: string;
  /** Existing ACM certificate ARN. Supply either this or managedCertificate. */
  readonly certificateArn?: pulumi.Input<string>;
  /** Create an ACM certificate and its Route 53 validation records. */
  readonly managedCertificate?: IEdgeManagedCertificateConfig;
  /** Configure alias publication for this distribution and its hostnames. */
  readonly dns?: IEdgeDistributionDnsConfig;
  /** Overrides for stack-root Pulumi logical names. */
  readonly resourceNames?: IEdgeDistributionResourceNames;
  /** Pulumi protection for this distribution. */
  readonly protect?: boolean;
  /** Additional CloudFront aliases served by this distribution. */
  readonly aliases?: ReadonlyArray<string>;
  /** Optional default cache policy. Defaults vary by origin type. */
  readonly cachePolicyId?: pulumi.Input<string>;
  /** Optional existing default origin request policy. Caller-owned policies for private origins must forward Host, clientHostHeader, and viewerIpHeader when configured. */
  readonly originRequestPolicyId?: pulumi.Input<string>;
  /** Create a default origin request policy. Private origins forward viewer Host and the configured clientHostHeader. */
  readonly originRequestPolicy?: Omit<aws.cloudfront.OriginRequestPolicyArgs, "name">;
  /** Optional existing default response headers policy. */
  readonly responseHeadersPolicyId?: pulumi.Input<string>;
  /** Create a default response headers policy. */
  readonly responseHeadersPolicy?: Omit<aws.cloudfront.ResponseHeadersPolicyArgs, "name">;
  /** Optional allowed viewer methods. */
  readonly allowedMethods?: ReadonlyArray<CloudFrontAllowedMethod>;
  /** Optional methods CloudFront may cache. */
  readonly cachedMethods?: ReadonlyArray<CloudFrontCachedMethod>;
  /** Optional viewer protocol policy. */
  readonly viewerProtocolPolicy?: CloudFrontViewerProtocolPolicy;
  /** Whether CloudFront compresses responses for the default behavior. */
  readonly compress?: boolean;
  /** Tags applied only to this distribution, overriding global tags and generated defaults. */
  readonly tags?: Readonly<Record<string, string>>;
  /** Path-specific CloudFront behaviors evaluated before the default behavior. */
  readonly orderedCacheBehaviors?: ReadonlyArray<IEdgeOrderedCacheBehavior>;
  /** Inject the viewer's IP into this header at the edge. Caller-supplied origin policy IDs must forward it. */
  readonly viewerIpHeader?: string;
  /**
   * Caller logic composed with Nimbus's generated viewer-IP and private client-host handling.
   * The code is a JavaScript function-body snippet with `event` and `request` in scope. Mutate
   * `request` to continue, or return a CloudFront response object to short-circuit the request.
   */
  readonly viewerRequestFunction?: {
    readonly code: string;
    readonly comment?: string;
    /** AWS physical CloudFront Function name, useful when adopting an existing function. */
    readonly name?: string;
  };
}

/** Configuration for the trusted-edge CloudFront distributions. */
export interface ICdnConfig {
  /** Cloud provider target. CloudFront is currently AWS-only. */
  readonly cloud: CloudArg;
  /** Legacy fallback Route 53 public hosted zone ID for published aliases. */
  readonly hostedZoneId?: pulumi.Input<string>;
  /** Authoritative zones for ACM validation and distribution aliases. */
  readonly route53Zones?: Readonly<Record<string, IEdgeRoute53ZoneConfig>>;
  /** AWS providers used for edge resources, regional origin reads, and DNS writes. */
  readonly providers?: IEdgeProviders;
  /** Optional global WAF web ACL ARN associated with every distribution. */
  readonly webAclArn?: pulumi.Input<string>;
  /** Header name used by the origin application to authenticate the edge. */
  readonly originSecretHeader?: string;
  /** Secret injected into every distribution origin request. */
  readonly originSecretValue?: pulumi.Input<string>;
  /** Origin authentication in place of the legacy origin secret pair. */
  readonly originAuth?: { readonly headerName: string; readonly value: pulumi.Input<string> };
  /** Optional shared private ALB or NLB VPC Origin used by every distribution. */
  readonly vpcOrigin?: IEdgeVpcOriginConfig;
  /** Pulumi protection for the shared CloudFront VPC Origin. */
  readonly vpcOriginProtect?: boolean;
  /** Overrides for shared stack-root Pulumi logical names. */
  readonly resourceNames?: IEdgeResourceNames;
  /** Header populated with the distribution's public hostname. */
  readonly clientHostHeader?: string;
  /** One distribution is created for every listed hostname. */
  readonly distributions: ReadonlyArray<IEdgeDistributionConfig>;
  /** Tags applied to supported CloudFront and ACM resources. */
  readonly tags?: Readonly<Record<string, string>>;
}

/** Route 53 alias records for one public CloudFront hostname. */
export interface IEdgeAliasRecords {
  /** IPv4 Route 53 alias record FQDN. */
  readonly a?: pulumi.Output<string>;
  /** IPv6 Route 53 alias record FQDN. */
  readonly aaaa?: pulumi.Output<string>;
}

/** Native resources for published IPv4 and IPv6 aliases. */
export interface IEdgeNativeDnsRecords {
  readonly a?: aws.route53.Record;
  readonly aaaa?: aws.route53.Record;
}

/** The viewer certificate selected for a distribution and its managed resources, if any. */
export interface IEdgeNativeCertificate {
  readonly arn: pulumi.Input<string>;
  readonly certificate?: aws.acm.Certificate;
  readonly validation?: aws.acm.CertificateValidation;
  readonly validationRecords?: Readonly<Record<string, aws.route53.Record>>;
}

/** Nimbus-managed policies attached to a distribution's default behavior. */
export interface IEdgeNativePolicies {
  readonly originRequestPolicy?: aws.cloudfront.OriginRequestPolicy;
  readonly responseHeadersPolicy?: aws.cloudfront.ResponseHeadersPolicy;
}

/** A provisioned trusted-edge CDN. */
export interface ICdn {
  /** Logical resource name. */
  readonly name: string;
  /** Resolved cloud target. */
  readonly cloud: ResolvedCloudTarget;
  /** CloudFront distributions keyed by every primary and alias hostname. */
  readonly distributions: Readonly<Record<string, pulumi.Output<string>>>;
  /** Route 53 public aliases keyed by hostname. */
  readonly aliases: Readonly<Record<string, IEdgeAliasRecords>>;
  /** Native distributions keyed by every primary and alias hostname. */
  readonly nativeDistributions?: Readonly<Record<string, aws.cloudfront.Distribution>>;
  /** Certificate handles keyed by primary hostname. */
  readonly nativeCertificates?: Readonly<Record<string, IEdgeNativeCertificate>>;
  /** Published alias record handles keyed by hostname. */
  readonly nativeDnsRecords?: Readonly<Record<string, IEdgeNativeDnsRecords>>;
  /** Managed default policies keyed by primary hostname. */
  readonly nativePolicies?: Readonly<Record<string, IEdgeNativePolicies>>;
  /** Escape hatch: the shared CloudFront origin request policy. */
  readonly nativeResource: pulumi.Resource;
}
