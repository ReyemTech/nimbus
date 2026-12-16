/**
 * Tailscale access gateway provider.
 *
 * Deploys the Tailscale K8s Operator + Connector CRD for subnet routing.
 * Optional split DNS via shared CoreDNS.
 *
 * @module access/tailscale
 */

import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { stringify as stringifyYaml } from "yaml";
import type { ITailscaleGatewayConfig, IAccessGatewayResult } from "./interfaces";
import { deployAccessDns } from "./dns";
import { deployAccessProxy } from "./proxy";
import { TailscaleSplitDns } from "./tailscale-dns";
import { ensureNamespace } from "../utils/ensure-namespace";
import { resolvePodDisruptionBudget } from "../availability";

const NAMESPACE = "access";

/**
 * Deploy Tailscale access gateway.
 */
export function deployTailscale(
  name: string,
  config: ITailscaleGatewayConfig
): IAccessGatewayResult {
  const provider = config.cluster.provider;
  const prefix = config.hostnamePrefix ?? name;
  const tags = config.tailscale.tags ?? ["tag:k8s"];
  const releaseName = `${name}-tailscale-operator`;
  if (
    config.tailscale.scheduling?.replicas !== undefined ||
    config.tailscale.scheduling?.spread !== undefined
  ) {
    throw new Error(
      "Tailscale scheduling is not supported by its Helm chart (replicas are fixed at 1 and typed spread is unavailable; use raw chart placement values)"
    );
  }
  const delivery = config.tailscale.delivery;
  if (
    delivery &&
    (config.tailscale.version !== "1.106.6" ||
      config.tailscale.values ||
      (delivery.releaseName !== undefined &&
        (delivery.releaseName.length > 53 ||
          !/^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/.test(
            delivery.releaseName
          ))) ||
      !delivery.oauthSecretName.trim() ||
      !delivery.argocdRelease ||
      !["bootstrap", "ready"].includes(delivery.stage) ||
      (delivery.stage === "bootstrap" &&
        delivery.acknowledgeBootstrapMayDeleteExistingResources !== true))
  ) {
    throw new Error(
      "Tailscale Argo delivery requires chart 1.106.6, an existing OAuth Secret, Argo release dependency, no raw values, and explicit bootstrap deletion acknowledgment."
    );
  }
  const nsResource = ensureNamespace(NAMESPACE, provider);
  const argoApplication = delivery
    ? new k8s.apiextensions.CustomResource(
        `${releaseName}-app`,
        {
          apiVersion: "argoproj.io/v1alpha1",
          kind: "Application",
          metadata: { name: releaseName, namespace: "argocd" },
          spec: {
            project: "default",
            source: {
              repoURL: "https://pkgs.tailscale.com/helmcharts",
              chart: "tailscale-operator",
              targetRevision: "1.106.6",
              helm: {
                releaseName: delivery.releaseName ?? releaseName,
                values: stringifyYaml({
                  oauthSecretVolume: { secret: { secretName: delivery.oauthSecretName } },
                  ...(tags.length > 0 && { operatorConfig: { defaultTags: tags } }),
                }),
              },
            },
            destination: { server: "https://kubernetes.default.svc", namespace: NAMESPACE },
            ...(delivery.automated ? { syncPolicy: { automated: {} } } : {}),
          },
        },
        { provider, dependsOn: [nsResource, delivery.argocdRelease] }
      )
    : undefined;
  if (delivery?.stage === "bootstrap" && argoApplication) {
    return { name, provider: "tailscale", namespace: NAMESPACE, argoApplication };
  }

  // Tailscale Operator Helm chart — uses OAuth client credentials
  const helmRelease = !delivery
    ? new k8s.helm.v3.Release(
        releaseName,
        {
          chart: "tailscale-operator",
          repositoryOpts: { repo: "https://pkgs.tailscale.com/helmcharts" },
          version: config.tailscale.version,
          namespace: NAMESPACE,
          createNamespace: false,
          values: {
            oauth: {
              clientId: config.tailscale.oauthClientId,
              clientSecret: config.tailscale.oauthClientSecret,
            },
            ...(tags.length > 0 && {
              operatorConfig: {
                defaultTags: tags,
              },
            }),
            ...config.tailscale.values,
          },
        },
        { provider, dependsOn: [nsResource] }
      )
    : undefined;
  const operator = helmRelease ?? argoApplication;
  if (!operator) throw new Error("Tailscale operator was not created.");
  const operatorBudget = resolvePodDisruptionBudget(config.tailscale.podDisruptionBudget ?? {}, 1);
  const rawValues = config.tailscale.values ?? {};
  const nameOverride = typeof rawValues.nameOverride === "string" ? rawValues.nameOverride : "";
  const fullnameOverride =
    typeof rawValues.fullnameOverride === "string" ? rawValues.fullnameOverride : "";
  const selectorApp = (
    fullnameOverride
      ? fullnameOverride
      : nameOverride
        ? releaseName.includes(nameOverride)
          ? releaseName
          : `${releaseName}-${nameOverride}`
        : "operator"
  )
    .slice(0, 63)
    .replace(/-$/, "");
  if (operatorBudget)
    new k8s.policy.v1.PodDisruptionBudget(
      `${name}-tailscale-operator-pdb`,
      {
        metadata: { name: "tailscale-operator", namespace: NAMESPACE },
        spec: {
          ...operatorBudget,
          selector: {
            matchLabels: {
              app: selectorApp,
            },
          },
        },
      },
      { provider, dependsOn: [operator] }
    );

  // Connector CRD — advertise subnet routes
  new k8s.apiextensions.CustomResource(
    `${name}-tailscale-connector`,
    {
      apiVersion: "tailscale.com/v1alpha1",
      kind: "Connector",
      metadata: { name: `${name}-subnet-router`, namespace: NAMESPACE },
      spec: {
        hostname: prefix,
        subnetRouter: {
          advertiseRoutes: config.tailscale.routes,
        },
      },
    },
    { provider, dependsOn: [operator] }
  );

  // Expose services via Tailscale — annotate original K8s Services (not aliases)
  if (config.tailscale.services) {
    for (const svc of config.tailscale.services) {
      const targetName = svc.originalName ?? svc.name;
      // ServicePatch requires metadata.name as a plain string at preview time.
      // When targetName is an Output (e.g., derived from Helm release status),
      // resolve it first so the patch is only created once the name is known.
      pulumi.output(targetName).apply((resolvedName) => {
        new k8s.core.v1.ServicePatch(
          `${name}-ts-expose-${svc.label}`,
          {
            metadata: {
              name: resolvedName,
              namespace: svc.namespace,
              annotations: {
                "pulumi.com/patchForce": "true",
                "tailscale.com/expose": "true",
                "tailscale.com/hostname": `${prefix}-${svc.label}`,
              },
            },
          },
          { provider, dependsOn: [operator] }
        );
      });
    }
  }

  // Reverse proxy — port 80 access to all exposed services
  if (config.tailscale.services && config.tailscale.services.length > 0 && config.dns?.enabled) {
    const tld = config.dns.tld ?? "internal";
    const dnsSuffix = `${prefix}.${tld}`;
    deployAccessProxy(
      name,
      config.tailscale.services,
      dnsSuffix,
      NAMESPACE,
      provider,
      [nsResource],
      config.dns
    );
  }

  // Split DNS — deploy CoreDNS + configure Tailscale API
  if (config.dns?.enabled) {
    const dns = deployAccessDns(
      name,
      prefix,
      config.dns,
      NAMESPACE,
      provider,
      config.tailscale.services ?? [],
      [nsResource],
      config.dns
    );

    // Automatically configure Tailscale split DNS via API
    new TailscaleSplitDns(
      `${name}-tailscale-split-dns`,
      {
        oauthClientId: config.tailscale.oauthClientId,
        oauthClientSecret: config.tailscale.oauthClientSecret,
        domain: dns.zone,
        nameservers: [dns.clusterIp],
      },
      { dependsOn: [operator] }
    );
  }

  if (argoApplication)
    return { name, provider: "tailscale", namespace: NAMESPACE, argoApplication };
  if (helmRelease) return { name, provider: "tailscale", namespace: NAMESPACE, helmRelease };
  throw new Error("Tailscale operator was not created.");
}
