/**
 * Access gateway interfaces for @reyemtech/nimbus.
 *
 * Provider-agnostic remote access to Kubernetes cluster services
 * via Tailscale, WireGuard, or future providers.
 *
 * @module access/interfaces
 */

import type * as pulumi from "@pulumi/pulumi";
import type * as k8s from "@pulumi/kubernetes";
import type { ICluster } from "../cluster";
import type { IExposedService } from "../types";
import type { IPodDisruptionBudgetConfig, IPodSchedulingConfig } from "../availability";

/** Built-in Kubernetes roles supported by the access factory. */
export type ServiceAccountBuiltinRole = "cluster-admin" | "admin" | "edit" | "view";

/** Permission scope bound to a generated ServiceAccount. */
export type IServiceAccountAccessScope =
  | { readonly type: "cluster"; readonly role: "cluster-admin" | "view" }
  | {
      readonly type: "namespace";
      readonly namespace: string;
      readonly role: "admin" | "edit" | "view";
    }
  | {
      readonly type: "custom";
      readonly namespace?: string;
      readonly roleRef: { readonly kind: "Role" | "ClusterRole"; readonly name: string };
    };

/** Configuration for a portable ServiceAccount kubeconfig. */
export interface IServiceAccountAccessConfig {
  readonly cluster: ICluster;
  readonly scope: IServiceAccountAccessScope;
  /** Namespace in which to create the ServiceAccount. Default: nimbus-access. */
  readonly namespace?: string;
  /** API endpoint override for attached clusters without a known endpoint. */
  readonly server?: pulumi.Input<string>;
}

/** Resources and kubeconfig created for a ServiceAccount identity. */
export interface IServiceAccountAccess {
  readonly name: string;
  readonly namespace: string;
  readonly serviceAccount: k8s.core.v1.ServiceAccount;
  readonly tokenSecret: k8s.core.v1.Secret;
  readonly binding: k8s.rbac.v1.RoleBinding | k8s.rbac.v1.ClusterRoleBinding;
  /** Secret output; export using Pulumi's secret-output mechanism. */
  readonly kubeconfig: pulumi.Output<string>;
}

/** Access gateway provider type. */
export type AccessGatewayProvider = "tailscale" | "wireguard";

/** Typed constant map for AccessGatewayProvider string literals. */
export const ACCESS_GATEWAY_PROVIDERS = {
  TAILSCALE: "tailscale" as const,
  WIREGUARD: "wireguard" as const,
} satisfies Record<string, AccessGatewayProvider>;

/** Split DNS configuration for service discovery. */
export interface IAccessDnsConfig {
  /** Enable split DNS for service discovery. Default: false. */
  readonly enabled: boolean;
  /** Top-level domain for service names. Default: "internal". */
  readonly tld?: string;
  readonly podDisruptionBudget?: IPodDisruptionBudgetConfig;
  readonly scheduling?: IPodSchedulingConfig;
}

/** Tailscale-specific configuration. */
export interface ITailscaleConfig {
  /** Staged Argo delivery. Confirm CRD establishment and application health before ready. */
  readonly delivery?: {
    readonly mode: "argocd";
    readonly stage: "bootstrap" | "ready";
    /** Bootstrap omits dependent resources and can delete them from an existing stack. */
    readonly acknowledgeBootstrapMayDeleteExistingResources?: true;
    /** Existing physical Helm release name when adopting an installation. */
    readonly releaseName?: string;
    readonly oauthSecretName: string;
    readonly argocdRelease: pulumi.Resource;
    readonly automated?: boolean;
  };
  readonly podDisruptionBudget?: IPodDisruptionBudgetConfig;
  readonly scheduling?: IPodSchedulingConfig;
  /** OAuth client ID (generate at Tailscale admin → Settings → OAuth). */
  readonly oauthClientId: pulumi.Input<string>;
  /** OAuth client secret. */
  readonly oauthClientSecret: pulumi.Input<string>;
  /** Subnet routes to advertise to the tailnet (e.g., ["10.0.0.0/8"]). */
  readonly routes: ReadonlyArray<string>;
  /** Tags for the operator node (e.g., ["tag:k8s-operator"]). Default: ["tag:k8s-operator"]. */
  readonly tags?: ReadonlyArray<string>;
  /** Services to expose as Tailscale devices. Collect from module .exposedServices outputs. */
  readonly services?: ReadonlyArray<IExposedService>;
  /** Tailscale Operator Helm chart version override. */
  readonly version?: string;
  /** Additional Helm values. */
  readonly values?: Readonly<Record<string, unknown>>;
}

/** WireGuard peer (client) configuration. */
export interface IWireGuardPeer {
  /** Peer display name (used for config file naming). */
  readonly name: string;
  /** Peer's WireGuard public key. */
  readonly publicKey: string;
  /** IP addresses assigned to this peer within the VPN CIDR. */
  readonly allowedIps: ReadonlyArray<string>;
}

/** WireGuard-specific configuration. */
export interface IWireGuardConfig {
  readonly podDisruptionBudget?: IPodDisruptionBudgetConfig;
  readonly scheduling?: IPodSchedulingConfig;
  /** Public DNS name or IP for the WireGuard endpoint. */
  readonly endpoint: string;
  /** UDP listen port. Default: 51820. */
  readonly listenPort?: number;
  /** VPN tunnel CIDR (e.g., "10.100.0.0/24"). */
  readonly serverCidr: string;
  /** Subnet routes to push to clients (e.g., ["10.0.0.0/8"]). */
  readonly routes: ReadonlyArray<string>;
  /** Client peers. */
  readonly peers: ReadonlyArray<IWireGuardPeer>;
  /** WireGuard Helm chart version override. */
  readonly version?: string;
  /** Additional Helm values. */
  readonly values?: Readonly<Record<string, unknown>>;
}

/** Tailscale access gateway config. */
export interface ITailscaleGatewayConfig {
  readonly cluster: ICluster;
  readonly hostnamePrefix?: string;
  readonly dns?: IAccessDnsConfig;
  readonly provider: "tailscale";
  readonly tailscale: ITailscaleConfig;
}

/** WireGuard access gateway config. */
export interface IWireGuardGatewayConfig {
  readonly cluster: ICluster;
  readonly hostnamePrefix?: string;
  readonly dns?: IAccessDnsConfig;
  readonly provider: "wireguard";
  readonly wireguard: IWireGuardConfig;
}

/** Access gateway config — discriminated union on provider. */
export type IAccessGatewayConfig = ITailscaleGatewayConfig | IWireGuardGatewayConfig;

/** Access gateway output. */
export interface IAccessGateway {
  readonly name: string;
  readonly provider: AccessGatewayProvider;
  readonly namespace: string;
  readonly helmRelease: k8s.helm.v3.Release;
  readonly argoApplication?: undefined;
  readonly serverPublicKey?: pulumi.Output<string>;
  readonly clientConfigs?: pulumi.Output<Record<string, string>>;
}

/** Access gateway delivered by Argo CD instead of Helm. */
export interface IArgoAccessGateway extends Omit<
  IAccessGateway,
  "helmRelease" | "argoApplication"
> {
  readonly helmRelease?: undefined;
  readonly argoApplication: k8s.apiextensions.CustomResource;
}

export type IAccessGatewayResult = IAccessGateway | IArgoAccessGateway;
export type IHelmTailscaleGatewayConfig = ITailscaleGatewayConfig & {
  readonly tailscale: ITailscaleConfig & { readonly delivery?: undefined };
};
export type IArgoTailscaleGatewayConfig = ITailscaleGatewayConfig & {
  readonly tailscale: ITailscaleConfig & {
    readonly delivery: NonNullable<ITailscaleConfig["delivery"]>;
  };
};
