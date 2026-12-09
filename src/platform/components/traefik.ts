/**
 * Traefik ingress controller deployment.
 *
 * @module platform/components/traefik
 */

import { isIP } from "node:net";
import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import type {
  ICloudFrontTraefikConfig,
  IPlatformComponentConfig,
  ITraefikConfig,
} from "../interfaces";
import { resolvePodDisruptionBudget } from "../../availability";
import { ensureNamespace } from "../../utils/ensure-namespace";
import { chartPodPlacement } from "./scheduling";

const ROBOTS_BLOCK_MIDDLEWARE = "traefik-robots-block@kubernetescrd";

function nativeBudget(
  config: IPlatformComponentConfig,
  replicas: number,
  rawBudget?: unknown
): Record<string, unknown> {
  if (rawBudget !== undefined) {
    if (config.podDisruptionBudget !== undefined) {
      throw new Error("podDisruptionBudget conflicts with Helm values.podDisruptionBudget");
    }
    return rawBudget as Record<string, unknown>;
  }
  const budget = resolvePodDisruptionBudget(config.podDisruptionBudget ?? {}, replicas);
  return budget ? { enabled: true, ...budget } : { enabled: false };
}

function desiredReplicas(
  typed: number | undefined,
  raw: unknown,
  fallback: number,
  path: string
): number {
  const rawCount =
    typeof raw === "number"
      ? raw
      : typeof raw === "string" && /^\d+$/.test(raw)
        ? Number(raw)
        : undefined;
  if (typed !== undefined && rawCount !== undefined && typed !== rawCount) {
    throw new Error(`scheduling.replicas conflicts with Helm values.${path}`);
  }
  return typed ?? rawCount ?? fallback;
}

function validateCloudFrontTrustedCidrs(cidrs: ReadonlyArray<string>): ReadonlyArray<string> {
  if (!Array.isArray(cidrs) || cidrs.length === 0) {
    throw new Error(
      "traefik.cloudFront.trustedCidrs must be a non-empty list. Set trustedCidrs explicitly or use a cluster with Nimbus-owned AWS networking and private subnets."
    );
  }

  for (const cidr of cidrs) {
    const [address, prefix, extra] = typeof cidr === "string" ? cidr.split("/") : [];
    const version = address && !address.includes("%") ? isIP(address) : 0;
    const prefixLength = Number(prefix);
    if (
      !version ||
      !prefix ||
      /\D/.test(prefix) ||
      extra !== undefined ||
      prefixLength > (version === 4 ? 32 : 128)
    ) {
      throw new Error(`traefik.cloudFront.trustedCidrs contains an invalid CIDR: ${cidr}`);
    }
    // Go's net.IPNet.Contains treats the IPv4-mapped /96 as IPv4 /0.
    const isMappedIpv4TrustAll =
      version === 6 &&
      prefixLength === 96 &&
      /^\[::ffff:[0-9a-f]+:[0-9a-f]+\]$/.test(new URL(`http://[${address}]`).hostname);
    if (prefixLength === 0 || isMappedIpv4TrustAll) {
      throw new Error(`traefik.cloudFront.trustedCidrs cannot include a trust-all CIDR: ${cidr}`);
    }
  }
  return cidrs;
}

export function resolveCloudFrontTrustedCidrs(
  config: ICloudFrontTraefikConfig,
  clusterPrivateSubnetCidrs?: pulumi.Output<ReadonlyArray<string>>
): pulumi.Output<ReadonlyArray<string>> {
  if (config.trustedCidrs !== undefined) {
    return pulumi.output(validateCloudFrontTrustedCidrs(config.trustedCidrs));
  }
  if (clusterPrivateSubnetCidrs) {
    return clusterPrivateSubnetCidrs.apply(validateCloudFrontTrustedCidrs);
  }
  throw new Error(
    "Set traefik.cloudFront.trustedCidrs explicitly or use a cluster with Nimbus-owned AWS networking and private subnets."
  );
}

function withCloudFrontPort(
  cloudFront: ICloudFrontTraefikConfig,
  ports: pulumi.Input<Readonly<Record<string, unknown>>>,
  clusterPrivateSubnetCidrs?: pulumi.Output<ReadonlyArray<string>>,
  robotsBlock = false
): pulumi.Output<Record<string, unknown>> {
  const { port = 8081 } = cloudFront;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("traefik.cloudFront.port must be an integer between 1 and 65535");
  }
  const trustedIPs = resolveCloudFrontTrustedCidrs(cloudFront, clusterPrivateSubnetCidrs);
  return pulumi.output(ports).apply<Record<string, unknown>>((resolvedPorts) => {
    // An entrypoint is enabled by default. Older charts reject an explicit enabled key.
    const { enabled: _enabled, ...rawCloudFront } = (resolvedPorts?.cloudfront ?? {}) as Record<
      string,
      unknown
    >;
    // CloudFront connects over plain HTTP. Keep compatible entrypoint options such as middleware.
    const rawHttp = rawCloudFront.http;
    if (rawHttp && typeof rawHttp === "object" && "tls" in rawHttp) {
      const { tls: _tls, ...http } = rawHttp;
      rawCloudFront.http = http;
    }
    if (robotsBlock) {
      const http = (rawCloudFront.http ?? {}) as Record<string, unknown>;
      const middlewares = Array.isArray(http.middlewares) ? http.middlewares : [];
      rawCloudFront.http = {
        ...http,
        middlewares: middlewares.includes(ROBOTS_BLOCK_MIDDLEWARE)
          ? middlewares
          : [...middlewares, ROBOTS_BLOCK_MIDDLEWARE],
      };
    }
    const rawExpose = rawCloudFront.expose as Record<string, unknown> | undefined;
    return {
      ...resolvedPorts,
      cloudfront: {
        ...rawCloudFront,
        port,
        exposedPort: port,
        containerPort: port,
        targetPort: "cloudfront",
        protocol: "TCP",
        expose: { ...rawExpose, default: true },
        forwardedHeaders: { trustedIPs },
      },
    };
  });
}

export function deployTraefik(
  name: string,
  config: ITraefikConfig | undefined,
  provider: k8s.Provider,
  defaultVersion: string | undefined,
  robotsBlock?: boolean,
  dependsOn?: ReadonlyArray<pulumi.Resource>,
  clusterPrivateSubnetCidrs?: pulumi.Output<ReadonlyArray<string>>
): k8s.helm.v3.Release {
  ensureNamespace("traefik", provider);

  const instance = `${name}-traefik`;
  const selector = { "app.kubernetes.io/name": "traefik", "app.kubernetes.io/instance": instance };
  const rawDeployment = config?.values?.deployment as Record<string, unknown> | undefined;
  const replicas = desiredReplicas(
    config?.scheduling?.replicas,
    rawDeployment?.replicas,
    1,
    "deployment.replicas"
  );
  const defaultPorts = {
    metrics: { expose: { default: true } },
    web: { http: { redirections: { entryPoint: { to: "websecure", scheme: "https" } } } },
    ...(robotsBlock && {
      websecure: { http: { middlewares: [ROBOTS_BLOCK_MIDDLEWARE] } },
    }),
  };
  const cloudFront = config?.cloudFront;
  const rawPorts = config?.values?.ports as pulumi.Input<Record<string, unknown>> | undefined;
  const values = {
    ingressClass: { enabled: true, isDefaultClass: true, name: "traefik" },
    ingressRoute: { dashboard: { enabled: false } },
    ports: defaultPorts,
    ...config?.values,
    ...(cloudFront?.enabled && {
      ports: withCloudFrontPort(
        cloudFront,
        rawPorts ?? defaultPorts,
        clusterPrivateSubnetCidrs,
        robotsBlock
      ),
    }),
    deployment: {
      ...(rawDeployment ?? {}),
      ...(config?.scheduling?.replicas !== undefined
        ? { replicas: config.scheduling.replicas }
        : {}),
    },
    ...chartPodPlacement(config?.scheduling?.spread, selector, config?.values ?? {}, "Traefik"),
    podDisruptionBudget: nativeBudget(config ?? {}, replicas, config?.values?.podDisruptionBudget),
  };
  const release = new k8s.helm.v3.Release(
    `${name}-traefik`,
    {
      chart: "traefik",
      repositoryOpts: { repo: "https://traefik.github.io/charts" },
      version: config?.version ?? defaultVersion,
      namespace: "traefik",
      createNamespace: false,
      values,
    },
    { provider, dependsOn: [...(dependsOn ?? [])] }
  );
  return release;
}
