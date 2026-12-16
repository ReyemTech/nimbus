/**
 * Platform stack interfaces for @reyemtech/nimbus.
 *
 * Cloud-agnostic platform components deployed via Helm to any ICluster.
 * These are the components used across all 3 client environments:
 * Traefik, ArgoCD, cert-manager, External DNS, Vault, External Secrets.
 *
 * @module platform/interfaces
 */

import type * as pulumi from "@pulumi/pulumi";
import type * as k8s from "@pulumi/kubernetes";
import type { ICluster } from "../cluster";
import type { IExposedService } from "../types";
import type { IPodDisruptionBudgetConfig, IPodSchedulingConfig } from "../availability";

/** DNS provider for External DNS integration. */
export type DnsProvider =
  | "route53" // AWS Route 53 (ReyemTech + DoNotCarry)
  | "azure-dns" // Azure DNS Zone (MetrixGroup)
  | "cloud-dns" // GCP Cloud DNS
  | "cloudflare"; // Cloudflare DNS

/** Typed constant map for DnsProvider string literals. */
export const DNS_PROVIDERS = {
  ROUTE53: "route53" as const,
  AZURE_DNS: "azure-dns" as const,
  CLOUD_DNS: "cloud-dns" as const,
  CLOUDFLARE: "cloudflare" as const,
} satisfies Record<string, DnsProvider>;

/** Individual platform component configuration. */
export interface IPlatformComponentConfig {
  readonly podDisruptionBudget?: IPodDisruptionBudgetConfig;
  readonly scheduling?: IPodSchedulingConfig;
  /** Enable or disable this component. Default: true for core components. */
  readonly enabled?: boolean;
  /** Expose via access gateway (Tailscale). Default: true. */
  readonly expose?: boolean;
  /** Helm chart version override. */
  readonly version?: string;
  /** Additional Helm values to merge with defaults. */
  readonly values?: Readonly<Record<string, unknown>>;
  /** Pulumi resources this component must wait for. */
  readonly dependsOn?: ReadonlyArray<pulumi.Resource>;
}

/** Dedicated entrypoint for CloudFront traffic. */
export interface ICloudFrontTraefikConfig {
  /** Enable the CloudFront entrypoint. Default: false. */
  readonly enabled?: boolean;
  /** Traefik entrypoint and exposed Service port. Default: 8081. */
  readonly port?: number;
  /** Trusted immediate proxy CIDRs. Defaults to Nimbus-owned AWS private subnet CIDRs. */
  readonly trustedCidrs?: ReadonlyArray<string>;
}

/** Traefik ingress controller configuration. */
export interface ITraefikConfig extends IPlatformComponentConfig {
  readonly cloudFront?: ICloudFrontTraefikConfig;
}

/** External DNS component configuration with provider-specific auth. */
export interface IExternalDnsConfig extends IPlatformComponentConfig {
  readonly dnsProvider: DnsProvider;
  /** AWS region for Route53. Required when dnsProvider is "route53". */
  readonly awsRegion?: string;
  /** Explicit AWS provider for Route53 IAM resources. If not provided, uses default. */
  readonly awsProvider?: pulumi.ProviderResource;
  /**
   * Manual credentials override. If provided, nimbus uses these instead of
   * creating IAM resources. Useful for non-AWS providers or pre-existing credentials.
   */
  readonly dnsCredentials?: Record<string, pulumi.Input<string>>;
  /** DNS zone filter (e.g., ["reyem.tech"]). */
  readonly domainFilters?: ReadonlyArray<string>;
  /** Route 53 hosted zones authorized by the EKS Pod Identity role. */
  readonly hostedZoneIds?: ReadonlyArray<pulumi.Input<string>>;
  /** EKS community add-on version (separate from the Helm chart version). */
  readonly addonVersion?: pulumi.Input<string>;
  /** AWS Route 53 private-zone and split-Ingress options. Omit to preserve legacy behavior. */
  readonly route53?: IRoute53ExternalDnsConfig;
}

/** A private Route 53 zone created with an association to the cluster VPC. */
export interface IRoute53PrivateZoneCreateConfig {
  readonly mode: "create";
  /** One DNS label prepended to the platform domain. Defaults to `internal`. */
  readonly prefix?: string;
  readonly comment?: string;
}

/** A caller-owned private zone referenced by ID. */
export interface IRoute53PrivateZoneExistingConfig {
  readonly mode: "existing";
  readonly hostedZoneId: pulumi.Input<string>;
  /** Explicit DNS suffix allowed for this zone. */
  readonly domainFilter: string;
  /** Create and own this cluster VPC association. Defaults to false. */
  readonly associateClusterVpc?: boolean;
}

export type IRoute53PrivateHostedZoneConfig =
  | IRoute53PrivateZoneCreateConfig
  | IRoute53PrivateZoneExistingConfig;

/** AWS Route 53 split-DNS options for Ingress publication. */
export interface IRoute53ExternalDnsConfig {
  /** Private zones managed or referenced by this EKS platform stack. */
  readonly privateHostedZones?: ReadonlyArray<IRoute53PrivateHostedZoneConfig>;
  /** Kubernetes annotation selecting `public` or `private`. Defaults to `nimbus.dev/dns-visibility`. */
  readonly ingressVisibilityAnnotation?: string;
  /** Stable private-controller TXT owner. Defaults to `<stack>-private`. */
  readonly privateTxtOwnerId?: string;
  /** Private record policy. Defaults to `upsert-only`. */
  readonly privatePolicy?: "upsert-only" | "sync";
  /** Public recursive DNS servers for cert-manager DNS-01 self-checks in split-horizon mode. */
  readonly dns01RecursiveNameservers?: ReadonlyArray<string>;
  /** Stable Nimbus deployment identity for the public Ingress controller. */
  readonly publicControllerId?: string;
  /** Stable Nimbus deployment identity for the private Ingress controller. */
  readonly privateControllerId?: string;
}

/** Headlamp integrations Nimbus can infer from its cluster and platform configuration. */
export type IHeadlampPluginId = "cert-manager" | "karpenter" | "argocd";

/** Pinned plugin package entry consumed by Headlamp's in-cluster plugin manager. */
export interface IHeadlampPluginConfig {
  readonly name: string;
  readonly source: string;
  readonly version: string;
}

/** Automatic plugin selection overrides and additional trusted Artifact Hub packages. */
export interface IHeadlampPluginsConfig {
  /** Inferred plugins to skip. */
  readonly disabled?: ReadonlyArray<IHeadlampPluginId>;
  /** Additional Artifact Hub plugins, each with an explicit version. */
  readonly additional?: ReadonlyArray<IHeadlampPluginConfig>;
}

/** Headlamp Kubernetes dashboard configuration. */
export interface IHeadlampConfig extends IPlatformComponentConfig {
  /** Deliver via Argo CD. Requires a pinned chart version and Argo CD bootstrap. */
  readonly delivery?: {
    readonly mode: "argocd";
    readonly automated?: boolean;
    readonly releaseName?: string;
  };
  /** Enable the dashboard. Defaults to false. */
  readonly enabled?: boolean;
  /**
   * Authentication model for the dashboard. Defaults to the Headlamp pod's
   * ServiceAccount; use `user-token` to require each user to provide a token.
   * ServiceAccount mode authenticates every viewer as the pod identity and
   * must only be exposed behind a trusted authentication proxy or private network.
   */
  readonly authentication?: "service-account" | "user-token";
  /** Include Headlamp in access-gateway outputs. Defaults to true when enabled. */
  readonly expose?: boolean;
  /** Kubernetes namespace for Headlamp. Defaults to `headlamp`. */
  readonly namespace?: string;
  /** Plugin integrations. Nimbus infers supported plugins by default. */
  readonly plugins?: IHeadlampPluginsConfig;
  /**
   * Use an existing ClusterRole for the Headlamp pod ServiceAccount. By default,
   * Nimbus creates a cluster-wide read-only role (get/list/watch on all API
   * resources) for automatic ServiceAccount authentication, or uses `view`
   * when `authentication` is `user-token`. This includes read access to Secrets.
   */
  readonly serviceAccountClusterRoleName?: string;
}

/** AWS KMS auto-unseal configuration. */
export interface IAwsKmsUnsealConfig {
  readonly provider: "awskms";
  /** AWS region for the KMS key. */
  readonly region: string;
  /** Explicit AWS provider for KMS + IAM resources. */
  readonly awsProvider: pulumi.ProviderResource;
  /** Use an existing KMS key instead of creating one. */
  readonly kmsKeyId?: pulumi.Input<string>;
  /** Keep Nimbus's existing managed key and authorize it for rollback while an external key is active. Requires kmsKeyId. */
  readonly retainManagedKeyForRollback?: boolean;
}

/** Persist Vault initialization recovery shares to AWS Secrets Manager. */
export interface IAwsSecretsManagerVaultRecoveryStorage {
  readonly provider: "aws-secrets-manager";
  /** Name of the metadata-only secret whose first value is written by the Vault bootstrap pod. */
  readonly secretName: pulumi.Input<string>;
}

/** Vault recovery material destination. Currently supported for AWS EKS + AWS KMS auto-unseal. */
export type IVaultRecoveryStorageConfig = IAwsSecretsManagerVaultRecoveryStorage;

/** Azure Key Vault auto-unseal configuration (not yet implemented). */
export interface IAzureKeyVaultUnsealConfig {
  readonly provider: "azurekeyvault";
  readonly tenantId: pulumi.Input<string>;
  readonly vaultName: pulumi.Input<string>;
  readonly keyName: pulumi.Input<string>;
}

/** GCP Cloud KMS auto-unseal configuration (not yet implemented). */
export interface IGcpCkmsUnsealConfig {
  readonly provider: "gcpckms";
  readonly project: pulumi.Input<string>;
  readonly region: string;
  readonly keyRing: pulumi.Input<string>;
  readonly cryptoKey: pulumi.Input<string>;
}

/** Auto-unseal configuration — discriminated union on provider. */
export type IAutoUnsealConfig =
  | IAwsKmsUnsealConfig
  | IAzureKeyVaultUnsealConfig
  | IGcpCkmsUnsealConfig;

/** Vault component configuration. */
export interface IVaultConfig extends IPlatformComponentConfig {
  /** Enable HA mode. Default: false (single node). */
  readonly ha?: boolean;
  /** Storage size for Vault data. Default: "5Gi". */
  readonly storageSize?: string;
  /** Domain for Vault ingress (e.g., "vault.reyem.tech"). */
  readonly ingressHost?: string;
  /** Expose via access gateway (Tailscale). Default: true. */
  readonly expose?: boolean;
  /** Auto-unseal via cloud KMS. AWS KMS credentials use an IAM user unless recoveryStorage is enabled. */
  readonly autoUnseal?: IAutoUnsealConfig;
  /** Optional durable destination for Vault recovery shares; currently AWS EKS only. */
  readonly recoveryStorage?: IVaultRecoveryStorageConfig;
  /** Deploy bootstrap sidecar (init, KV-v2, K8s auth, ESO policy/role). Default: true. */
  readonly bootstrap?: boolean;
  /** KV-v2 mount managed by Nimbus. Default: "secret". */
  readonly secretMount?: string;
  /** Exact KV-v2 paths ESO may read, relative to `secretMount`. Required with ESO. */
  readonly esoSecretPaths?: ReadonlyArray<string>;
  /** Grant ESO read-only access to every KV-v2 data path under `secretMount`. Default: false. */
  readonly esoReadAllSecrets?: boolean;
  /** Audience requested for the ESO ServiceAccount token. Default: "vault". */
  readonly esoKubernetesAuthAudience?: string;
  /** Declaratively managed Vault userpass users. Passwords must be Pulumi secrets. */
  readonly userpassUsers?: ReadonlyArray<IVaultUserpassUser>;
  /** Named ACL policies created by bootstrap. They are never attached automatically. */
  readonly userpassPolicies?: Readonly<Record<string, ReadonlyArray<IVaultPolicyRule>>>;
}

/** A Vault userpass account reconciled by the Vault bootstrap sidecar. */
export interface IVaultUserpassUser {
  /** Vault userpass username. */
  readonly username: string;
  /** Password stored in a Kubernetes Secret; pass `pulumi.secret(...)` or `requireSecret(...)`. */
  readonly password: pulumi.Input<string>;
  /** Explicit Vault ACL policies granted to tokens issued at login. */
  readonly policies: ReadonlyArray<string>;
}

/** One path and its allowed Vault ACL capabilities. */
export interface IVaultPolicyRule {
  readonly path: string;
  readonly capabilities: ReadonlyArray<IVaultPolicyCapability>;
}

/** Vault ACL capabilities accepted in declarative policy rules. */
export type IVaultPolicyCapability =
  | "create"
  | "read"
  | "update"
  | "delete"
  | "list"
  | "sudo"
  | "patch"
  | "deny";

/** Image pull secret configuration for private registries. */
export interface IImagePullSecret {
  readonly registry: string;
  readonly username: pulumi.Input<string>;
  readonly password: pulumi.Input<string>;
  readonly email?: pulumi.Input<string>;
  /** Namespaces to replicate the pull secret into. */
  readonly namespaces?: ReadonlyArray<string>;
}

/** Descheduler configuration for spot/preemptible environments. */
export interface IDeschedulerConfig extends IPlatformComponentConfig {
  /** Strategies to enable. Default: RemoveDuplicates, LowNodeUtilization, RemovePodsViolatingNodeAffinity */
  readonly strategies?: ReadonlyArray<string>;
}

/**
 * Platform stack configuration input.
 *
 * @example
 * ```typescript
 * const config: IPlatformStackConfig = {
 *   cluster,
 *   domain: "reyem.tech",
 *   externalDns: {
 *     dnsProvider: "route53",
 *     domainFilters: ["reyem.tech"],
 *   },
 *   vault: { enabled: true, ingressHost: "vault.reyem.tech" },
 * };
 * ```
 */
export interface IPlatformStackConfig {
  readonly cluster: ICluster | ReadonlyArray<ICluster>;
  readonly domain: string;

  /** Core components (enabled by default). */
  readonly traefik?: ITraefikConfig;
  readonly certManager?: IPlatformComponentConfig;
  readonly externalDns?: IExternalDnsConfig;
  /** Kubernetes dashboard. Disabled by default; included in access-gateway outputs when enabled. */
  readonly headlamp?: IHeadlampConfig;

  /** Optional components. */
  readonly argocd?: IPlatformComponentConfig;
  readonly vault?: IVaultConfig;
  readonly externalSecrets?: IPlatformComponentConfig;
  readonly oauth2Proxy?: IPlatformComponentConfig & {
    readonly provider: "google" | "github" | "azure";
    readonly clientId: pulumi.Input<string>;
    readonly clientSecret: pulumi.Input<string>;
  };

  /** Block robots/crawlers on staging environments. Default: false. */
  readonly robotsBlock?: boolean;

  /** Private registry image pull secrets, replicated to specified namespaces. */
  readonly imagePullSecrets?: ReadonlyArray<IImagePullSecret>;

  /** Descheduler for pod rebalancing on spot instances. */
  readonly descheduler?: IDeschedulerConfig;

  /** Continuous workload image, SBOM, secret, and Kubernetes configuration scanning. */
  readonly trivyOperator?: IPlatformComponentConfig;

  /** Prometheus exporter that labels Trivy findings by Service/Ingress exposure. */
  readonly trivyExposureClassifier?: ITrivyExposureClassifierConfig;

  /** Per-node image cache pruner. Default: { enabled: true, intervalSeconds: 21600 }. */
  readonly imagePruner?: IImagePrunerConfig;

  readonly tags?: Readonly<Record<string, string>>;
}

/** Configuration for the in-cluster Trivy VulnerabilityReport exposure classifier. */
export interface ITrivyExposureClassifierConfig {
  readonly enabled?: boolean;
  readonly namespace?: string;
  readonly image?: string;
  readonly intervalSeconds?: number;
  readonly serviceMonitorLabels?: Readonly<Record<string, string>>;
  readonly podDisruptionBudget?: IPodDisruptionBudgetConfig;
  readonly scheduling?: IPodSchedulingConfig;
}

/**
 * Platform stack output — the deployed platform components.
 *
 * Each component is accessible as a Helm release for further customization.
 */
export interface IPlatformStack {
  readonly name: string;
  readonly cluster: ICluster;
  readonly components: Readonly<Record<string, k8s.helm.v3.Release>>;
  /** Native cloud resources managed alongside Helm components. */
  readonly providerResources?: Readonly<Record<string, pulumi.Resource>>;
  readonly traefikEndpoint: pulumi.Output<string>;
  /** Services available for access gateway exposure. */
  readonly exposedServices: ReadonlyArray<IExposedService>;
}

/**
 * Per-Container LimitRange defaults applied when a pod does not declare its own.
 * Both fields are required to avoid partial-merge ambiguity at admission time.
 */
export interface ILimitRangePolicy {
  readonly defaultRequest: {
    readonly cpu?: string;
    readonly memory?: string;
    readonly ephemeralStorage?: string;
  };
  readonly defaultLimit: {
    readonly cpu?: string;
    readonly memory?: string;
    readonly ephemeralStorage?: string;
  };
}

/**
 * Namespace-scoped policy attached at namespace creation time.
 * Pass `false` (whole policy) or `{ limitRange: false }` to opt out.
 */
export interface INamespacePolicy {
  readonly limitRange?: ILimitRangePolicy | false;
}

/**
 * Default policy applied to every namespace created via ensureNamespace
 * unless explicitly overridden.
 *
 * CPU/memory deliberately omitted: apps already declare these, and silently
 * capping them would cause throttling/OOM with no warning.
 */
export const DEFAULT_NAMESPACE_POLICY: INamespacePolicy = {
  limitRange: {
    defaultRequest: { ephemeralStorage: "100Mi" },
    defaultLimit: { ephemeralStorage: "512Mi" },
  },
};

/**
 * Namespaces that NEVER get a LimitRange, even if a policy is explicitly passed.
 * These are managed by cluster operators and should not be subject to user-tier
 * resource policy.
 */
export const SYSTEM_NAMESPACES: ReadonlySet<string> = new Set([
  "kube-system",
  "kube-public",
  "kube-node-lease",
  "calico-system",
  "calico-apiserver",
  "tigera-operator",
  "projectsveltos",
]);

/** Image-cache pruner DaemonSet configuration. */
export interface IImagePrunerConfig {
  /** Enable the pruner DaemonSet. Default: true. */
  readonly enabled?: boolean;
  /** Check interval in seconds. Default: 300 (5 min). */
  readonly intervalSeconds?: number;
  /** Disk usage % threshold to trigger pruning. Default: 70. */
  readonly highThresholdPercent?: number;
  /** Disk usage % target after pruning. Default: 60. */
  readonly lowThresholdPercent?: number;
  /** Base image. Default: "alpine:3.20" (crictl downloaded at pod start). */
  readonly image?: string;
  /** Namespace for the DaemonSet. Default: "kube-system". */
  readonly namespace?: string;
}
