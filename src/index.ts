/**
 * @reyemtech/nimbus
 *
 * Cloud-agnostic infrastructure abstractions for Pulumi.
 * Enables BCDR: any client environment fully reproducible from code,
 * cloud migration = change one config value.
 *
 * @packageDocumentation
 */

// Core types
export {
  type CloudProvider,
  type CloudTarget,
  type CloudArg,
  type ResolvedCloudTarget,
  DEFAULT_REGIONS,
  CLOUD_PROVIDERS,
  CLOUD_PROVIDER,
  isCloudProvider,
  isCloudTarget,
  resolveCloudTarget,
} from "./types";

export {
  type ErrorCode,
  ERROR_CODES,
  AnyCloudError,
  CloudValidationError,
  CidrError,
  UnsupportedFeatureError,
  ConfigError,
  assertNever,
} from "./types";

export { type IRequiredTags, normalizeTags, isValidGcpLabel, mergeWithRequiredTags } from "./types";

export {
  type IValidationResult,
  validateFeature,
  isFeatureSupported,
  validateMultiCloud,
  validateResourceName,
  assertValidMultiCloud,
} from "./types";

export { type StorageTier, type StorageTierMap, STORAGE_TIERS, resolveStorageTier } from "./types";
export { type IExposedService } from "./types";

// Workload availability
export {
  type IPodDisruptionBudgetConfig,
  type IPodSchedulingConfig,
  type ResolvedPodDisruptionBudget,
  resolvePodDisruptionBudget,
  buildPodDisruptionBudgetSpec,
} from "./availability";

// Nimbus singleton
export { nimbus } from "./nimbus";
export type {
  INimbusConfig,
  INimbusResource,
  INimbusResourceRef,
  INotificationsConfig,
  INotificationEmailConfig,
  INotificationSlackConfig,
  NimbusResourceType,
} from "./nimbus";

// Cluster
export type {
  INodeTaint,
  IKarpenterDisruptionBudget,
  INodePool,
  IManagedNodePool,
  IKarpenterNodePool,
  IClusterConfig,
  ICluster,
  IClusterFluentOperations,
  IClusterWithFluentOperations,
  IEksClusterExtensions,
  IAksClusterExtensions,
  IGkeClusterExtensions,
  IRackspaceClusterExtensions,
  ProviderClusterExtensions,
} from "./cluster";
export type { IKarpenterRootVolumeOptions } from "./aws/cluster";

// Network
export type { NatStrategy, ISubnetConfig, INetworkConfig, INetwork } from "./network";
export { NAT_STRATEGIES } from "./network";

export {
  parseCidr,
  formatIp,
  cidrsOverlap,
  detectOverlaps,
  validateNoOverlaps,
  autoOffsetCidrs,
  buildCidrMap,
} from "./network";

// DNS
export type { DnsRecordType, IDnsRecord, IDnsConfig, IDns } from "./dns";
export { DNS_RECORD_TYPES } from "./dns";

// CDN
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
} from "./cdn";

// Edge trust
export type {
  EdgeHeaders,
  EdgeProvider,
  IEdgeHeaderNames,
  IEdgeTrustConfig,
  IEdgeTrustVerdict,
  EdgeHeaderPreset,
} from "./edge";
export { EDGE_HEADER_PRESETS, parseEdgeClientIp, verifyEdgeHeaders } from "./edge";

// Secrets
export type { SecretBackend, ISecretRef, ISecretsConfig, ISecrets } from "./secrets";
export { SECRET_BACKENDS } from "./secrets";

// Database
export type {
  DatabaseEngine,
  DatabaseMode,
  DatabaseOperator,
  IDatabaseBackupConfig,
  IDatabaseConfig,
  IDatabase,
} from "./database";
export { DATABASE_ENGINES, DATABASE_MODES, DATABASE_OPERATORS } from "./database";

// Cache
export {
  type CacheEngine,
  type CacheMode,
  type CacheArchitecture,
  type ICacheConfig,
  type ICache,
  createCache,
  CACHE_ENGINES,
  CACHE_MODES,
  CACHE_ARCHITECTURES,
} from "./cache";

// Object Storage
export type { ILifecycleRule, ICorsRule, IObjectStorageConfig, IObjectStorage } from "./storage";

// Backup
export type { IBackupReplicationConfig, IBackupTargetConfig, IBackupTarget } from "./backup";
export { createBackupTarget } from "./backup";

// Operator
export type {
  OperatorType,
  EnvironmentOverrides,
  IBackupDefaults,
  IOperatorConfig,
  IOperatorClusterConfig,
  IOperatorDatabaseConfig,
  IPostgresExtensionConfig,
  IDatabaseInstance,
  IDatabaseGrant,
  IDatabaseRole,
  IDatabaseRoleConfig,
  ReclaimPolicy,
  IClusterInstance,
  IOperator,
  IMinIOOperator,
  IMinIOBucket,
  IMinIOBucketConfig,
  IMinIOIngressConfig,
} from "./operator";
export { createOperator, createMinioIngress, OPERATOR_TYPES } from "./operator";
export type { INeo4jClusterConfig } from "./operator";

// Queue
export type { QueueEngine, QueueMode, QueueType, IQueueConfig, IQueue } from "./queue";
export { QUEUE_ENGINES, QUEUE_MODES, QUEUE_TYPES } from "./queue";

// State Backend
export type {
  StateBackendType,
  IReplicationConfig,
  IStateLockConfig,
  IStateBackendConfig,
  IStateBackend,
} from "./state";
export { STATE_BACKEND_TYPES } from "./state";

// Platform
export {
  type DnsProvider,
  type IPlatformComponentConfig,
  type ICloudFrontTraefikConfig,
  type ITraefikConfig,
  type IExternalDnsConfig,
  type IRoute53ExternalDnsConfig,
  type IRoute53PrivateHostedZoneConfig,
  type IRoute53PrivateZoneCreateConfig,
  type IRoute53PrivateZoneExistingConfig,
  type IHeadlampPluginId,
  type IHeadlampPluginConfig,
  type IHeadlampPluginsConfig,
  type IHeadlampConfig,
  type IVaultConfig,
  type IVaultUserpassUser,
  type IVaultPolicyRule,
  type IVaultPolicyCapability,
  type IAutoUnsealConfig,
  type IAwsKmsUnsealConfig,
  type IAwsSecretsManagerVaultRecoveryStorage,
  type IVaultRecoveryStorageConfig,
  type IAzureKeyVaultUnsealConfig,
  type IGcpCkmsUnsealConfig,
  type IPlatformStackConfig,
  type ITrivyExposureClassifierConfig,
  type IPlatformStack,
  createPlatformStack,
  DNS_PROVIDERS,
} from "./platform";

// Access Gateway
export {
  type AccessGatewayProvider,
  type IAccessDnsConfig,
  type ITailscaleConfig,
  type IWireGuardPeer,
  type IWireGuardConfig,
  type ITailscaleGatewayConfig,
  type IWireGuardGatewayConfig,
  type IAccessGatewayConfig,
  type IAccessGateway,
  type IArgoAccessGateway,
  type IAccessGatewayResult,
  type IHelmTailscaleGatewayConfig,
  type IArgoTailscaleGatewayConfig,
  type IServiceAccountAccess,
  type IServiceAccountAccessConfig,
  type IServiceAccountAccessScope,
  type ServiceAccountBuiltinRole,
  createAccessGateway,
  createServiceAccountAccess,
  ACCESS_GATEWAY_PROVIDERS,
} from "./access";

// ArgoCD
export {
  type ArgoRepoType,
  type IArgoRepoConfig,
  type IArgoRepoRef,
  type IArgoAppSource,
  type IArgoSyncPolicy,
  type IArgoProjectConfig,
  type IArgoAppConfig,
  type IArgoSecretsConfig,
  type IArgoAppSecrets,
  type IArgoCDConfig,
  ArgoCD,
  ArgoProject,
  ArgoApp,
  createArgoCD,
  createAppSecrets,
  createExternalSecrets,
  type IExternalSecretsConfig,
} from "./argocd";

// Global Load Balancer
export {
  type RoutingStrategy,
  type GlbDnsProvider,
  type IHealthCheck,
  type IGlobalLoadBalancerConfig,
  type IClusterHealthStatus,
  type IGlobalLoadBalancer,
  createGlobalLoadBalancer,
} from "./global-lb";

// Observability
export {
  type IPrometheusConfig,
  type IGrafanaConfig,
  type ILokiConfig,
  type IAlloyConfig,
  type IAlertmanagerConfig,
  type IAlertConfig,
  type IAlertEmailConfig,
  type IAlertSlackConfig,
  type IObservabilityStackConfig,
  type IObservabilityStack,
  type IPrometheusRuleGroup,
  type IPrometheusAlertRule,
  createObservabilityStack,
  createPrometheusRule,
  parseDurationToSeconds,
} from "./observability";

// Rackspace
export { createRackspaceSpotCluster } from "./rackspace";

// Azure resource group helper
export { ensureResourceGroup, type IResourceGroupOptions } from "./azure/resource-group";

// Email Transport
export {
  type EmailProvider,
  type IEmailTransportConfig,
  type ISesTransportConfig,
  type ISmtpTransportConfig,
  type IResendTransportConfig,
  type IMailgunTransportConfig,
  type IEmailTransport,
  createEmailTransport,
  EMAIL_PROVIDERS,
} from "./email";

// Utilities
export { ensureNamespace } from "./utils/ensure-namespace";

// Factory functions (primary API)
export {
  createNetwork,
  createCluster,
  createDns,
  createSecrets,
  createStateBackend,
  createCdn,
  type ICreateNetworkConfig,
  type ICreateClusterConfig,
  type ICreateDnsConfig,
  type ICreateSecretsConfig,
  type ICreateStateBackendConfig,
  type IProviderOptions,
  type IAwsProviderOptions,
  type IAzureProviderOptions,
  type IRackspaceProviderOptions,
  extractProvider,
  isMultiCloud,
} from "./factories";
