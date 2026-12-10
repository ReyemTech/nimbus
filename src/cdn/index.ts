/**
 * CDN abstractions.
 *
 * @module cdn
 */

export type {
  ICdn,
  ICdnConfig,
  IEdgeVpcAlbOriginConfig,
  IEdgeVpcNlbOriginConfig,
  IEdgeVpcOriginConfig,
  IEdgeAliasRecords,
  IEdgeDistributionConfig,
  IEdgeDistributionDnsConfig,
  IEdgeDnsRecordConfig,
  IEdgeRoute53ZoneConfig,
  IEdgeManagedCertificateConfig,
  IEdgeNativeCertificate,
  IEdgeNativeDnsRecords,
  IEdgeNativePolicies,
  IEdgeDistributionResourceNames,
  IEdgeProviders,
  IEdgeResourceNames,
  IEdgeOrderedCacheBehavior,
  CloudFrontAllowedMethod,
  CloudFrontCachedMethod,
  CloudFrontViewerProtocolPolicy,
  CloudFrontVpcOriginSecurityGroupIngress,
} from "./interfaces";
