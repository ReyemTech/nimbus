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

/** Shared private Application Load Balancer origin managed by CloudFront VPC Origins. */
export interface IEdgeVpcAlbOriginConfig {
  readonly type: "alb-vpc";
  /** ARN of an existing internal Application Load Balancer. */
  readonly albArn: pulumi.Input<string>;
  /** CloudFront-to-ALB protocol. Defaults to HTTPS only. */
  readonly originProtocolPolicy?: "http-only" | "https-only" | "match-viewer";
  /** Port used for HTTP when the protocol policy permits HTTP. Defaults to 80. */
  readonly httpPort?: number;
  /** Port used for HTTPS when the protocol policy permits HTTPS. Defaults to 443. */
  readonly httpsPort?: number;
  /** Optional explicit ALB security-group ingress port. Defaults to the origin listener port(s). */
  readonly securityGroupPort?: number;
  /** ALB security groups to update. Required if the ALB has more than one attached security group. */
  readonly albSecurityGroupIds?: ReadonlyArray<pulumi.Input<string>>;
}

/** Shared private Network Load Balancer origin managed by CloudFront VPC Origins. */
export interface IEdgeVpcNlbOriginConfig {
  readonly type: "nlb-vpc";
  /** ARN of an existing internal Network Load Balancer. */
  readonly nlbArn: pulumi.Input<string>;
  /** NLB origins must use HTTP because CloudFront VPC Origins reject TLS listeners. */
  readonly originProtocolPolicy?: "http-only";
  /** Port used for CloudFront-to-NLB HTTP. Defaults to 80. */
  readonly httpPort?: number;
  /** Optional explicit NLB security-group ingress port. Defaults to httpPort. */
  readonly securityGroupPort?: number;
  /** NLB security groups to update. Required if multiple are attached. */
  readonly nlbSecurityGroupIds?: ReadonlyArray<pulumi.Input<string>>;
}

export type IEdgeVpcOriginConfig = IEdgeVpcAlbOriginConfig | IEdgeVpcNlbOriginConfig;

/** An ordered CloudFront behavior for a path with distinct cache semantics. */
export interface IEdgeOrderedCacheBehavior {
  /** CloudFront path pattern, for example `/booking-confirmed*`. */
  readonly pathPattern: string;
  /** Cache policy ID, including an AWS managed policy or an IaC-created custom policy. */
  readonly cachePolicyId?: pulumi.Input<string>;
  /** Optional origin request policy ID. Defaults to the distribution's policy. */
  readonly originRequestPolicyId?: pulumi.Input<string>;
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
  /**
   * Regional provider for VPC origin lookups and ingress rules. For an NLB, Nimbus checks
   * the selected HTTP port through this provider and CloudFront rejects TLS on other ports
   * when it creates the VPC origin. With the default provider Nimbus lists all listeners
   * using the AWS SDK for its preflight check.
   */
  readonly origin?: aws.Provider;
  readonly route53?: aws.Provider;
}

/** Route 53 zone with an optional account-specific provider. */
export interface IEdgeRoute53ZoneConfig {
  readonly hostedZoneId: pulumi.Input<string>;
  /** Overrides the shared Route 53 provider for writes to this zone. */
  readonly provider?: aws.Provider;
}

/** Route 53 alias settings for a distribution or an individual hostname. */
export interface IEdgeDnsRecordConfig {
  readonly hostedZoneId?: pulumi.Input<string>;
  readonly zoneKey?: string;
  readonly publish?: boolean;
  readonly recordTypes?: ReadonlyArray<"A" | "AAAA">;
  readonly protect?: boolean;
}

/** Distribution-wide DNS settings with hostname-specific overrides. */
export interface IEdgeDnsConfig extends IEdgeDnsRecordConfig {
  readonly records?: Readonly<Record<string, IEdgeDnsRecordConfig>>;
}

/** ACM certificate provisioned in us-east-1 and validated through Route 53. */
export interface IEdgeManagedCertificateConfig {
  readonly primaryDomain?: string;
  readonly subjectAlternativeNames?: ReadonlyArray<string>;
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
  readonly managedCertificate?: string;
  readonly certificateValidation?: string;
  readonly responseHeadersPolicy?: string;
  readonly originRequestPolicy?: string;
  readonly dnsRecords?: Readonly<Record<string, { readonly a: string; readonly aaaa: string }>>;
}

/** A hostname-specific CloudFront distribution configuration. */
export interface IEdgeDistributionConfig {
  /** Public hostname served by this distribution. */
  readonly hostname: string;
  /** HTTPS public custom-origin hostname, normally the cluster-only origin hostname. */
  readonly originDomainName?: string;
  /** Existing ACM certificate ARN. Mutually exclusive with managedCertificate. */
  readonly certificateArn?: pulumi.Input<string>;
  /** Manage a certificate instead of supplying an existing ARN. */
  readonly managedCertificate?: IEdgeManagedCertificateConfig;
  /** Optional Route 53 alias publication settings. */
  readonly dns?: IEdgeDnsConfig;
  /** Overrides for stack-root Pulumi logical names. */
  readonly resourceNames?: IEdgeDistributionResourceNames;
  /** Pulumi protection for this distribution. */
  readonly protect?: boolean;
  /** Additional CloudFront aliases served by this distribution. */
  readonly aliases?: ReadonlyArray<string>;
  /** Optional default cache policy. Defaults vary by origin type. */
  readonly cachePolicyId?: pulumi.Input<string>;
  /** Optional default origin request policy. Defaults vary by origin type. */
  readonly originRequestPolicyId?: pulumi.Input<string>;
  /** Optional allowed viewer methods. */
  readonly allowedMethods?: ReadonlyArray<CloudFrontAllowedMethod>;
  /** Optional methods CloudFront may cache. */
  readonly cachedMethods?: ReadonlyArray<CloudFrontCachedMethod>;
  /** Optional viewer protocol policy. */
  readonly viewerProtocolPolicy?: CloudFrontViewerProtocolPolicy;
  /** Path-specific CloudFront behaviors evaluated before the default behavior. */
  readonly orderedCacheBehaviors?: ReadonlyArray<IEdgeOrderedCacheBehavior>;
}

/** Configuration for the trusted-edge CloudFront distributions. */
export interface ICdnConfig {
  /** Cloud provider target. CloudFront is currently AWS-only. */
  readonly cloud: CloudArg;
  /** Legacy Route 53 public hosted zone for aliases without DNS settings. */
  readonly hostedZoneId?: pulumi.Input<string>;
  /** AWS providers used for edge resources, regional origin reads, and DNS writes. */
  readonly providers?: IEdgeProviders;
  /** Route 53 zones available for alias publication and certificate validation. */
  readonly route53Zones?: Readonly<Record<string, IEdgeRoute53ZoneConfig>>;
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
  /** Tags applied to every CloudFront distribution. */
  readonly tags?: Readonly<Record<string, string>>;
}

/** Route 53 alias records for one public CloudFront hostname. */
export interface IEdgeAliasRecords {
  /** IPv4 Route 53 alias record FQDN. */
  readonly a: pulumi.Output<string>;
  /** IPv6 Route 53 alias record FQDN. */
  readonly aaaa: pulumi.Output<string>;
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
  /** Escape hatch: the shared CloudFront origin request policy. */
  readonly nativeResource: pulumi.Resource;
}
