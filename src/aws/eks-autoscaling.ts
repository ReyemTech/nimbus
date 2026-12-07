import * as aws from "@pulumi/aws";
import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import type { IClusterConfig, IKarpenterNodePool, IManagedNodePool } from "../cluster";
import type { INetwork } from "../network";
import type { IEksOptions, IKarpenterRootVolumeOptions } from "./cluster";
import { resolvePodDisruptionBudget } from "../availability";
import type { IPodDisruptionBudgetConfig } from "../availability";
import { chartPodPlacement } from "../platform/components/scheduling";

const STABLE_LABEL = "nimbus.dev/node-pool";
const CA_NODE_TEMPLATE_PREFIX = "k8s.io/cluster-autoscaler/node-template/";
const ASG_TAG_KEY_MAX_LENGTH = 128;
const ASG_TAG_MAX_COUNT = 50;
const KARPENTER_VERSION = "1.15.3";
const KARPENTER_GP3_MAX_SIZE_GIB = 16384;
const NODE_TAINT_EFFECTS = new Set(["NoSchedule", "PreferNoSchedule", "NoExecute"]);

export function isKarpenterPool(
  pool: IClusterConfig["nodePools"][number]
): pool is IKarpenterNodePool {
  return pool.scaling?.mode === "karpenter";
}

export function isManagedPool(pool: IClusterConfig["nodePools"][number]): pool is IManagedNodePool {
  return pool.scaling?.mode !== "karpenter";
}

function isClusterAutoscalerPool(
  pool: IClusterConfig["nodePools"][number]
): pool is IManagedNodePool & { readonly scaling: { readonly mode: "cluster-autoscaler" } } {
  return pool.scaling?.mode === "cluster-autoscaler";
}

export function managedNodePoolLabels(
  pool: IManagedNodePool,
  controllerPlacementEnabled: boolean
): Record<string, string> {
  return {
    ...pool.labels,
    ...(controllerPlacementEnabled ? { [STABLE_LABEL]: pool.name } : {}),
  };
}

function clusterAutoscalerNodeTemplateTags(pool: IManagedNodePool): Map<string, string> {
  const tags = new Map<string, string>();
  for (const [key, value] of Object.entries(managedNodePoolLabels(pool, true))) {
    tags.set(`${CA_NODE_TEMPLATE_PREFIX}label/${key}`, value);
  }
  for (const { key, value, effect } of pool.taints ?? []) {
    const tagKey = `${CA_NODE_TEMPLATE_PREFIX}taint/${key}`;
    if (tags.has(tagKey)) {
      throw new Error(
        `Node pool "${pool.name}" has more than one Cluster Autoscaler taint with key "${key}".`
      );
    }
    tags.set(tagKey, `${value}:${effect}`);
  }
  return tags;
}

/** Reject unsafe or ambiguous autoscaler ownership before registering AWS resources. */
export function validateEksNodePoolScaling(config: IClusterConfig, options: IEksOptions): void {
  validateClusterAutoscalerOptions(options.clusterAutoscaler);
  const names = new Set<string>();
  const controllersEnabled = config.nodePools.some(
    (pool) => isClusterAutoscalerPool(pool) || isKarpenterPool(pool)
  );
  for (const pool of config.nodePools) {
    validateNodePoolTaints(pool);
    if (isKarpenterPool(pool) && !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(pool.name)) {
      throw new Error(
        `Karpenter node pool name "${pool.name}" must use lowercase letters, numbers, and hyphens.`
      );
    }
    if (names.has(pool.name)) throw new Error(`Duplicate node pool name "${pool.name}".`);
    names.add(pool.name);
    if (controllersEnabled && pool.labels?.[STABLE_LABEL] !== undefined) {
      throw new Error(`The label "${STABLE_LABEL}" is reserved by Nimbus.`);
    }
    if (isClusterAutoscalerPool(pool)) {
      const metadataTags = clusterAutoscalerNodeTemplateTags(pool);
      // Include the Nimbus cluster ownership and Cluster Autoscaler discovery tags.
      const tagCount = metadataTags.size + 2;
      if (tagCount > ASG_TAG_MAX_COUNT) {
        throw new Error(
          `Node pool "${pool.name}" requires ${tagCount} Nimbus ASG tags, exceeding the AWS limit of ${ASG_TAG_MAX_COUNT}.`
        );
      }
      for (const key of metadataTags.keys()) {
        if ([...key].length > ASG_TAG_KEY_MAX_LENGTH) {
          throw new Error(
            `Node pool "${pool.name}" Cluster Autoscaler ASG tag key "${key}" exceeds ${ASG_TAG_KEY_MAX_LENGTH} characters.`
          );
        }
      }
    }
    if (isKarpenterPool(pool) && pool.scaling.instanceTypes.length === 0) {
      throw new Error(
        `Karpenter node pool "${pool.name}" must specify at least one instance type.`
      );
    }
    if (
      isKarpenterPool(pool) &&
      pool.scaling.consolidationPolicy !== undefined &&
      pool.scaling.consolidationPolicy !== "WhenEmpty" &&
      pool.scaling.consolidationPolicy !== "WhenEmptyOrUnderutilized"
    ) {
      throw new Error(
        `Karpenter node pool "${pool.name}" consolidationPolicy must be "WhenEmpty" or "WhenEmptyOrUnderutilized".`
      );
    }
    if (
      isKarpenterPool(pool) &&
      pool.scaling.consolidateAfter !== undefined &&
      !/^(?:Never|(?:\d+(?:s|m|h))+)$/.test(pool.scaling.consolidateAfter)
    ) {
      throw new Error(
        `Karpenter node pool "${pool.name}" consolidateAfter must use integer seconds, minutes, or hours (for example "30s" or "1h30m"), or "Never".`
      );
    }
    if (isKarpenterPool(pool)) validateKarpenterDisruptionBudgets(pool);
    if (isManagedPool(pool) && (pool.minNodes < 0 || pool.maxNodes < pool.minNodes)) {
      throw new Error(
        `Node pool "${pool.name}" must have nonnegative minNodes and maxNodes >= minNodes.`
      );
    }
    if (isManagedPool(pool) && pool.scaling?.mode === "fixed") {
      const count = pool.desiredNodes ?? pool.minNodes;
      if (count < 0 || count > pool.maxNodes) {
        throw new Error(
          `Fixed node pool "${pool.name}" desiredNodes must be between 0 and maxNodes.`
        );
      }
    }
  }
  const caPools = config.nodePools.filter(isClusterAutoscalerPool);
  const hasKarpenter = config.nodePools.some(isKarpenterPool);
  validateKarpenterRootVolume(options.karpenter?.rootVolume, hasKarpenter);
  const hasController = caPools.length > 0 || hasKarpenter;
  if (options.autoMode && hasController) {
    throw new Error("Cluster Autoscaler and Karpenter cannot be combined with EKS Auto Mode.");
  }
  if (hasKarpenter && options.authenticationMode === "CONFIG_MAP") {
    throw new Error(
      "Karpenter requires EKS API authentication to register its EC2_LINUX node access entry."
    );
  }
  if (hasController) {
    const stable = config.nodePools.find(
      (pool) => pool.name === options.autoscalerControllerNodePoolName
    );
    const stableGuaranteedNodes =
      stable && isManagedPool(stable)
        ? stable.scaling?.mode === "fixed"
          ? (stable.desiredNodes ?? stable.minNodes)
          : stable.minNodes
        : 0;
    if (!stable || !isManagedPool(stable) || stableGuaranteedNodes < 1 || stable.spot === true) {
      throw new Error(
        "autoscalerControllerNodePoolName must name an on-demand managed node pool with at least one guaranteed node."
      );
    }
  }
}

function validateKarpenterRootVolume(
  rootVolume: IKarpenterRootVolumeOptions | undefined,
  hasKarpenter: boolean
): void {
  if (rootVolume === undefined) return;
  if (!hasKarpenter) {
    throw new Error("karpenter.rootVolume requires at least one Karpenter node pool.");
  }
  if (typeof rootVolume !== "object" || rootVolume === null || Array.isArray(rootVolume)) {
    throw new Error("karpenter.rootVolume must be an object.");
  }

  const { sizeGiB } = rootVolume;
  if (!Number.isInteger(sizeGiB) || sizeGiB < 1 || sizeGiB > KARPENTER_GP3_MAX_SIZE_GIB) {
    throw new Error(
      `karpenter.rootVolume.sizeGiB must be an integer between 1 and ${KARPENTER_GP3_MAX_SIZE_GIB}.`
    );
  }
  for (const flag of ["encrypted", "deleteOnTermination"] as const) {
    if (rootVolume[flag] !== undefined && typeof rootVolume[flag] !== "boolean") {
      throw new Error(`karpenter.rootVolume.${flag} must be a boolean.`);
    }
  }
}

function validateKarpenterDisruptionBudgets(pool: IKarpenterNodePool): void {
  const budgets = pool.scaling.disruptionBudgets;
  if (budgets === undefined) return;
  if (!Array.isArray(budgets)) {
    throw new Error(`Karpenter node pool "${pool.name}" disruptionBudgets must be an array.`);
  }
  for (const [index, budget] of budgets.entries()) {
    const label = `Karpenter node pool "${pool.name}" disruption budget ${index}`;
    if (typeof budget !== "object" || budget === null || Array.isArray(budget)) {
      throw new Error(`${label} must be an object.`);
    }
    const nodes = typeof budget.nodes === "string" ? /^(0|[1-9]\d*)(%?)$/.exec(budget.nodes) : null;
    if (
      !nodes ||
      !Number.isSafeInteger(Number(nodes[1])) ||
      (nodes[2] === "%" && Number(nodes[1]) > 100)
    ) {
      throw new Error(
        `${label} nodes must be a nonnegative integer or a percentage from 0% to 100%.`
      );
    }
    if ((budget.schedule === undefined) !== (budget.duration === undefined)) {
      throw new Error(`${label} schedule and duration must be provided together.`);
    }
    if (
      budget.schedule !== undefined &&
      (typeof budget.schedule !== "string" ||
        !budget.schedule.trim() ||
        budget.schedule.trim() !== budget.schedule)
    ) {
      throw new Error(`${label} schedule must be a non-empty cron expression or supported macro.`);
    }
    if (budget.duration !== undefined) {
      const duration =
        typeof budget.duration === "string"
          ? /^(?:(\d+)h)?(?:(\d+)m)?$/.exec(budget.duration)
          : null;
      if (
        !duration ||
        (!duration[1] && !duration[2]) ||
        (Number(duration[1] ?? 0) === 0 && Number(duration[2] ?? 0) === 0)
      ) {
        throw new Error(`${label} duration must be a positive number of hours and/or minutes.`);
      }
    }
    if (
      budget.reasons !== undefined &&
      (!Array.isArray(budget.reasons) ||
        budget.reasons.some(
          (reason: unknown) =>
            reason !== "Empty" &&
            reason !== "Drifted" &&
            reason !== "Underutilized" &&
            reason !== "Unhealthy"
        ))
    ) {
      throw new Error(
        `${label} reasons may contain only Empty, Drifted, Underutilized, or Unhealthy.`
      );
    }
  }
}

function validateNodePoolTaints(pool: IClusterConfig["nodePools"][number]): void {
  const taints = (pool as { readonly taints?: unknown }).taints;
  if (taints === undefined) return;
  if (!Array.isArray(taints)) {
    throw new Error(`Node pool "${pool.name}" taints must be an array.`);
  }

  taints.forEach((taint: unknown, index: number) => {
    if (typeof taint !== "object" || taint === null || Array.isArray(taint)) {
      throw new Error(`Node pool "${pool.name}" taints[${index}] must be an object.`);
    }
    const item = taint as Record<string, unknown>;
    if (typeof item.key !== "string" || item.key.trim().length === 0) {
      throw new Error(`Node pool "${pool.name}" taints[${index}].key must be a nonblank string.`);
    }
    if (typeof item.value !== "string") {
      throw new Error(`Node pool "${pool.name}" taints[${index}].value must be a string.`);
    }
    if (typeof item.effect !== "string" || !NODE_TAINT_EFFECTS.has(item.effect)) {
      throw new Error(
        `Node pool "${pool.name}" taints[${index}].effect must be NoSchedule, PreferNoSchedule, or NoExecute.`
      );
    }
  });
}

const CA_EXPANDERS = new Set(["random", "most-pods", "least-waste", "priority"]);
const CA_RESERVED_ARGS = new Set([
  "aws-region",
  "awsRegion",
  "cloud-provider",
  "cluster-name",
  "clusterName",
  "node-group-auto-discovery",
  "nodeGroupAutoDiscovery",
  "skip-nodes-with-local-storage",
  "skipNodesWithLocalStorage",
  "balance-similar-node-groups",
  "balanceSimilarNodeGroups",
  "expander",
  "max-nodes-total",
  "maxNodesTotal",
  "max-nodes-per-scaleup",
  "maxNodesPerScaleUp",
  "scan-interval",
  "scaleUpScanInterval",
  "scale-down-enabled",
  "scaleDownEnabled",
  "scale-down-unready-enabled",
  "scaleDownUnreadyEnabled",
  "scale-down-utilization-threshold",
  "scaleDownUtilizationThreshold",
  "scale-down-unneeded-time",
  "scaleDownUnneededTime",
  "scale-down-unready-time",
  "scaleDownUnreadyTime",
  "scale-down-delay-after-add",
  "scaleDownDelayAfterAdd",
  "scale-down-delay-after-delete",
  "scaleDownDelayAfterDelete",
  "scale-down-delay-after-failure",
  "scaleDownDelayAfterFailure",
  "max-scale-down-parallelism",
  "maxScaleDownParallelism",
  "scale-down-non-empty-candidates-count",
  "scaleDownNonEmptyCandidatesCount",
]);

function validateClusterAutoscalerOptions(
  options: NonNullable<IEksOptions["clusterAutoscaler"]> | undefined
): void {
  if (!options) return;
  if (options.expander !== undefined && !CA_EXPANDERS.has(options.expander)) {
    throw new Error(`Unsupported Cluster Autoscaler expander "${options.expander}".`);
  }
  if (
    options.maxNodesTotal !== undefined &&
    (!Number.isInteger(options.maxNodesTotal) || options.maxNodesTotal < 1)
  ) {
    throw new Error("Cluster Autoscaler maxNodesTotal must be a positive integer.");
  }
  if (
    options.maxNodesPerScaleUp !== undefined &&
    (!Number.isInteger(options.maxNodesPerScaleUp) || options.maxNodesPerScaleUp < 1)
  ) {
    throw new Error("Cluster Autoscaler maxNodesPerScaleUp must be a positive integer.");
  }
  if (
    options.maxScaleDownParallelism !== undefined &&
    (!Number.isInteger(options.maxScaleDownParallelism) || options.maxScaleDownParallelism < 1)
  ) {
    throw new Error("Cluster Autoscaler maxScaleDownParallelism must be a positive integer.");
  }
  if (
    options.scaleDownNonEmptyCandidatesCount !== undefined &&
    !Number.isInteger(options.scaleDownNonEmptyCandidatesCount)
  ) {
    throw new Error("Cluster Autoscaler scaleDownNonEmptyCandidatesCount must be an integer.");
  }
  if (
    options.scaleDownUtilizationThreshold !== undefined &&
    (!Number.isFinite(options.scaleDownUtilizationThreshold) ||
      options.scaleDownUtilizationThreshold < 0 ||
      options.scaleDownUtilizationThreshold > 1)
  ) {
    throw new Error("Cluster Autoscaler scaleDownUtilizationThreshold must be between 0 and 1.");
  }
  const durationOptions = [
    "scaleUpScanInterval",
    "scaleDownUnneededTime",
    "scaleDownUnreadyTime",
    "scaleDownDelayAfterAdd",
    "scaleDownDelayAfterDelete",
    "scaleDownDelayAfterFailure",
  ] as const;
  for (const name of durationOptions) {
    const value = options[name];
    if (value !== undefined && !isGoDuration(value)) {
      throw new Error(`Cluster Autoscaler ${name} must be a Go duration such as "10m" or "30s".`);
    }
  }
  for (const [key, value] of Object.entries(options.extraArgs ?? {})) {
    if (!/^[a-z][a-zA-Z0-9-]*$/.test(key)) {
      throw new Error(
        `Invalid Cluster Autoscaler extraArgs key "${key}"; use a flag name without leading dashes.`
      );
    }
    if (CA_RESERVED_ARGS.has(key)) {
      throw new Error(
        `Cluster Autoscaler extraArgs key "${key}" is Nimbus-owned or already typed.`
      );
    }
    if (
      !["string", "boolean", "number"].includes(typeof value) ||
      (typeof value === "number" && !Number.isFinite(value))
    ) {
      throw new Error(`Cluster Autoscaler extraArgs value for "${key}" must be a finite scalar.`);
    }
  }
}

function isGoDuration(value: string): boolean {
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:ns|us|µs|μs|ms|s|m|h)(?:(?:\d+(?:\.\d*)?|\.\d+)(?:ns|us|µs|μs|ms|s|m|h))*$/.test(
    value
  );
}

/** Provision cluster-scoped autoscaler controllers and per-pool resources. */
export function createEksAutoscaling(
  name: string,
  cluster: aws.eks.Cluster,
  provider: k8s.Provider,
  network: INetwork,
  pools: IClusterConfig["nodePools"],
  options: IEksOptions,
  nodeGroupsByPool: ReadonlyMap<string, aws.eks.NodeGroup>,
  podIdentityAgent: aws.eks.Addon | undefined,
  kubernetesVersion: pulumi.Input<string>,
  tags: Readonly<Record<string, string>>
): pulumi.Resource[] {
  const resources: pulumi.Resource[] = [];
  const clusterRegion = cluster.arn.apply((arn) => arn.split(":")[3] ?? "us-east-1");
  const caPools = pools.filter(isClusterAutoscalerPool);
  const karpenterPools = pools.filter(isKarpenterPool);
  const stablePool = options.autoscalerControllerNodePoolName;
  const stableSelector = { matchLabels: { [STABLE_LABEL]: stablePool ?? "" } };
  const stablePoolConfig = pools.find((pool) => pool.name === stablePool);
  const stablePoolGuaranteedNodes =
    stablePoolConfig && isManagedPool(stablePoolConfig)
      ? stablePoolConfig.scaling?.mode === "fixed"
        ? (stablePoolConfig.desiredNodes ?? stablePoolConfig.minNodes)
        : stablePoolConfig.minNodes
      : 1;
  const controllerReplicas = stablePoolGuaranteedNodes >= 2 ? 2 : 1;
  const caReplicas = options.clusterAutoscaler?.scheduling?.replicas ?? controllerReplicas;
  const karpenterReplicas = options.karpenter?.scheduling?.replicas ?? controllerReplicas;
  validateControllerReplicas(caReplicas, "Cluster Autoscaler");
  validateControllerReplicas(karpenterReplicas, "Karpenter");
  if (caPools.length) {
    const issuer = cluster.identities.apply((identities) => {
      const url = identities[0]?.oidcs[0]?.issuer;
      if (!url)
        throw new Error("EKS cluster does not expose an OIDC issuer for Cluster Autoscaler.");
      return url;
    });
    const oidcProvider = options.clusterAutoscaler?.oidcProviderArn
      ? undefined
      : new aws.iam.OpenIdConnectProvider(
          `${name}-cluster-autoscaler-oidc-provider`,
          { url: issuer, clientIdLists: ["sts.amazonaws.com"], tags },
          { dependsOn: [cluster] }
        );
    const oidcProviderArn = options.clusterAutoscaler?.oidcProviderArn ?? oidcProvider?.arn;
    if (!oidcProviderArn) {
      throw new Error("Cluster Autoscaler requires an EKS OIDC provider ARN.");
    }
    const role = new aws.iam.Role(
      `${name}-cluster-autoscaler-role`,
      {
        namePrefix: `${name}-cluster-autoscaler-`,
        assumeRolePolicy: pulumi
          .all([issuer, oidcProviderArn])
          .apply(([issuerUrl, providerArn]) => {
            const issuerKey = issuerUrl.replace(/^https?:\/\//, "");
            return JSON.stringify({
              Version: "2012-10-17",
              Statement: [
                {
                  Effect: "Allow",
                  Principal: { Federated: providerArn },
                  Action: "sts:AssumeRoleWithWebIdentity",
                  Condition: {
                    StringEquals: {
                      [`${issuerKey}:aud`]: "sts.amazonaws.com",
                      [`${issuerKey}:sub`]: "system:serviceaccount:kube-system:cluster-autoscaler",
                    },
                  },
                },
              ],
            });
          }),
        tags,
      },
      { dependsOn: [cluster, ...(oidcProvider ? [oidcProvider] : [])] }
    );
    const policy = new aws.iam.RolePolicy(`${name}-cluster-autoscaler-policy`, {
      role: role.name,
      policy: pulumi.all([cluster.name]).apply(([clusterName]) =>
        JSON.stringify({
          Version: "2012-10-17",
          Statement: [
            {
              Effect: "Allow",
              Action: [
                "autoscaling:DescribeAutoScalingGroups",
                "autoscaling:DescribeAutoScalingInstances",
                "autoscaling:DescribeLaunchConfigurations",
                "autoscaling:DescribeScalingActivities",
                "autoscaling:DescribeTags",
                "ec2:DescribeLaunchTemplateVersions",
                "ec2:DescribeInstanceTypes",
                "eks:DescribeNodegroup",
              ],
              Resource: "*",
            },
            {
              Effect: "Allow",
              Action: [
                "autoscaling:SetDesiredCapacity",
                "autoscaling:TerminateInstanceInAutoScalingGroup",
              ],
              Resource: "*",
              Condition: {
                StringEquals: {
                  [`autoscaling:ResourceTag/nimbus.dev/cluster-autoscaler/${clusterName}`]: "owned",
                },
              },
            },
          ],
        })
      ),
    });
    resources.push(role, policy, ...(oidcProvider ? [oidcProvider] : []));
    for (const pool of caPools) {
      const group = nodeGroupsByPool.get(pool.name);
      if (!group)
        throw new Error(`Cluster Autoscaler pool "${pool.name}" has no managed node group.`);
      const autoscalingGroupName = group.resources.apply(
        (items) => items[0]?.autoscalingGroups[0]?.name ?? ""
      );
      resources.push(
        new aws.autoscaling.Tag(
          `${name}-ca-tag-${pool.name}`,
          {
            autoscalingGroupName,
            tag: {
              key: `nimbus.dev/cluster-autoscaler/${name}`,
              value: "owned",
              propagateAtLaunch: false,
            },
          },
          { dependsOn: [group] }
        )
      );
      for (const [key, value] of clusterAutoscalerNodeTemplateTags(pool)) {
        resources.push(
          new aws.autoscaling.Tag(
            `${name}-ca-node-template-${pool.name}/${key.slice(CA_NODE_TEMPLATE_PREFIX.length)}`,
            { autoscalingGroupName, tag: { key, value, propagateAtLaunch: false } },
            { dependsOn: [group] }
          )
        );
      }
    }
    const caNodeGroups = caPools.flatMap((pool) => {
      const group = nodeGroupsByPool.get(pool.name);
      return group ? [group] : [];
    });
    const chart = new k8s.helm.v3.Chart(
      `${name}-cluster-autoscaler`,
      {
        chart: "cluster-autoscaler",
        version:
          options.clusterAutoscaler?.version ??
          pulumi
            .all([kubernetesVersion])
            .apply(([clusterVersion]) => clusterAutoscalerChartVersion(clusterVersion ?? "")),
        namespace: "kube-system",
        fetchOpts: { repo: "https://kubernetes.github.io/autoscaler" },
        values: {
          autoDiscovery: {
            clusterName: name,
            tags: [`nimbus.dev/cluster-autoscaler/${name}`],
          },
          awsRegion: clusterRegion,
          rbac: {
            serviceAccount: {
              create: true,
              name: "cluster-autoscaler",
              annotations: { "eks.amazonaws.com/role-arn": role.arn },
            },
          },
          nodeSelector: stableSelector.matchLabels,
          replicaCount: caReplicas,
          podDisruptionBudget: caPodDisruptionBudget(
            options.clusterAutoscaler?.podDisruptionBudget,
            caReplicas
          ),
          ...chartPodPlacement(
            options.clusterAutoscaler?.scheduling?.spread,
            {
              "app.kubernetes.io/name": "cluster-autoscaler",
              "app.kubernetes.io/instance": `${name}-cluster-autoscaler`,
            },
            {},
            "Cluster Autoscaler"
          ),
          extraArgs: clusterAutoscalerArgs(options.clusterAutoscaler),
        },
      },
      {
        provider,
        dependsOn: [role, policy, ...(oidcProvider ? [oidcProvider] : []), ...caNodeGroups],
      }
    );
    resources.push(chart as unknown as pulumi.Resource);
  }
  if (karpenterPools.length) {
    const rootVolume = options.karpenter?.rootVolume;
    const namespace = options.karpenter?.namespace ?? "karpenter";
    const usesSpot = karpenterPools.some((pool) => pool.scaling.capacityTypes?.includes("spot"));
    const interruptionEnabled = usesSpot && options.karpenter?.interruptionHandling !== false;
    const interruptionQueue = interruptionEnabled
      ? new aws.sqs.Queue(`${name}-karpenter-interruption`, {
          messageRetentionSeconds: 300,
          sqsManagedSseEnabled: true,
          tags,
        })
      : undefined;
    if (interruptionQueue) {
      const patterns = [
        { source: ["aws.ec2"], "detail-type": ["EC2 Spot Instance Interruption Warning"] },
        { source: ["aws.ec2"], "detail-type": ["EC2 Instance Rebalance Recommendation"] },
        {
          source: ["aws.ec2"],
          "detail-type": ["EC2 Instance State-change Notification"],
        },
        { source: ["aws.health"], "detail-type": ["AWS Health Event"] },
        {
          source: ["aws.ec2"],
          "detail-type": ["EC2 Capacity Reservation Instance Interruption Warning"],
        },
      ];
      const rules = patterns.map(
        (pattern, index) =>
          new aws.cloudwatch.EventRule(`${name}-karpenter-interruption-${index}`, {
            eventPattern: JSON.stringify(pattern),
            tags,
          })
      );
      const accountId = cluster.arn.apply((arn) => arn.split(":")[4] ?? "*");
      const queuePolicy = new aws.sqs.QueuePolicy(`${name}-karpenter-interruption-policy`, {
        queueUrl: interruptionQueue.url,
        policy: pulumi.all([interruptionQueue.arn, accountId]).apply(([queueArn, account]) =>
          JSON.stringify({
            Version: "2012-10-17",
            Statement: [
              {
                Effect: "Allow",
                Principal: { Service: "events.amazonaws.com" },
                Action: "sqs:SendMessage",
                Resource: queueArn,
                Condition: {
                  ArnLike: {
                    "aws:SourceArn": `arn:aws:events:*:${account}:rule/${name}-karpenter-interruption-*`,
                  },
                },
              },
            ],
          })
        ),
      });
      const targets = rules.map(
        (rule, index) =>
          new aws.cloudwatch.EventTarget(
            `${name}-karpenter-interruption-target-${index}`,
            {
              rule: rule.name,
              arn: interruptionQueue.arn,
            },
            { dependsOn: [queuePolicy] }
          )
      );
      resources.push(interruptionQueue, queuePolicy, ...rules, ...targets);
    }
    const nodeRole = new aws.iam.Role(`${name}-karpenter-node-role`, {
      namePrefix: `${name}-karpenter-node-`,
      assumeRolePolicy: JSON.stringify({
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Principal: { Service: "ec2.amazonaws.com" },
            Action: "sts:AssumeRole",
          },
        ],
      }),
      tags,
    });
    const role = createPodRole(`${name}-karpenter-controller`, tags);
    const policy = new aws.iam.RolePolicy(`${name}-karpenter-controller-policy`, {
      role: role.name,
      policy: pulumi
        .all([cluster.arn, nodeRole.arn, interruptionQueue?.arn ?? ""])
        .apply(([clusterArn, workerRoleArn, queueArn]) =>
          buildKarpenterControllerPolicy(
            clusterArn,
            workerRoleArn,
            queueArn,
            name,
            interruptionEnabled
          )
        ),
    });
    const association = new aws.eks.PodIdentityAssociation(
      `${name}-karpenter-identity`,
      {
        clusterName: cluster.name,
        namespace,
        serviceAccount: "karpenter",
        roleArn: role.arn,
        tags,
      },
      { dependsOn: [cluster, policy, ...(podIdentityAgent ? [podIdentityAgent] : [])] }
    );
    const nodeAttachments = [
      "arn:aws:iam::aws:policy/AmazonEKSWorkerNodePolicy",
      "arn:aws:iam::aws:policy/AmazonEKS_CNI_Policy",
      "arn:aws:iam::aws:policy/AmazonEC2ContainerRegistryPullOnly",
    ].map(
      (policyArn) =>
        new aws.iam.RolePolicyAttachment(`${name}-karpenter-node-${policyArn.split("/").pop()}`, {
          role: nodeRole.name,
          policyArn,
        })
    );
    const access = new aws.eks.AccessEntry(
      `${name}-karpenter-node-access`,
      {
        clusterName: cluster.name,
        principalArn: nodeRole.arn,
        type: "EC2_LINUX",
        tags,
      },
      { dependsOn: [cluster, nodeRole, ...nodeAttachments] }
    );
    const karpenterRelease = new k8s.helm.v3.Release(
      `${name}-karpenter`,
      {
        chart: "oci://public.ecr.aws/karpenter/karpenter",
        version: options.karpenter?.version ?? KARPENTER_VERSION,
        namespace,
        createNamespace: true,
        values: {
          settings: {
            clusterName: name,
            clusterEndpoint: cluster.endpoint,
            interruptionQueue: interruptionQueue?.name,
            eksControlPlane: true,
          },
          serviceAccount: { create: true, name: "karpenter" },
          nodeSelector: stableSelector.matchLabels,
          controller: {
            env: [{ name: "AWS_REGION", value: clusterRegion }],
          },
          replicas: karpenterReplicas,
          podDisruptionBudget: karpenterPodDisruptionBudget(
            options.karpenter?.podDisruptionBudget,
            karpenterReplicas
          ),
          ...chartPodPlacement(
            options.karpenter?.scheduling?.spread,
            {
              "app.kubernetes.io/name": "karpenter",
              "app.kubernetes.io/instance": `${name}-karpenter`,
            },
            {},
            "Karpenter"
          ),
        },
      },
      {
        provider,
        dependsOn: [
          association,
          access,
          ...nodeAttachments,
          ...(podIdentityAgent ? [podIdentityAgent] : []),
          ...nodeGroupsByPool.values(),
        ],
      }
    );
    resources.push(
      role,
      policy,
      association,
      nodeRole,
      ...nodeAttachments,
      access,
      karpenterRelease as unknown as pulumi.Resource
    );
    const nodeClass = new k8s.apiextensions.CustomResource(
      `${name}-karpenter-nodeclass`,
      {
        apiVersion: "karpenter.k8s.aws/v1",
        kind: "EC2NodeClass",
        metadata: { name: "nimbus-default" },
        spec: {
          role: nodeRole.name,
          amiSelectorTerms: [{ alias: "al2023@latest" }],
          ...(rootVolume && {
            blockDeviceMappings: [
              {
                deviceName: "/dev/xvda",
                rootVolume: true,
                ebs: {
                  volumeSize: `${rootVolume.sizeGiB}Gi`,
                  volumeType: "gp3",
                  encrypted: rootVolume.encrypted ?? true,
                  deleteOnTermination: rootVolume.deleteOnTermination ?? true,
                },
              },
            ],
          }),
          subnetSelectorTerms: pulumi
            .all([
              network.privateSubnetIds,
              network.privateSubnetAvailabilityZones ?? pulumi.output([] as string[]),
            ])
            .apply(([ids, zones]) => {
              const requested = new Set(
                karpenterPools.flatMap((pool) => pool.scaling.availabilityZones ?? [])
              );
              if (requested.size && !network.privateSubnetAvailabilityZones) {
                throw new Error(
                  "Karpenter availabilityZones require a Nimbus AWS network with private-subnet AZ metadata."
                );
              }
              const missing = [...requested].filter((zone) => !zones.includes(zone));
              if (missing.length)
                throw new Error(
                  `Karpenter availability zones are outside Nimbus private subnets: ${missing.join(", ")}.`
                );
              // A NodeClass is shared across pools. Keep every private subnet
              // available here; each NodePool's topology requirement applies
              // its own optional AZ restriction.
              return ids.map((id) => ({ id }));
            }),
          securityGroupSelectorTerms: [
            { id: cluster.vpcConfig.apply((v) => v.clusterSecurityGroupId) },
          ],
          tags,
        },
      },
      { provider, dependsOn: [karpenterRelease, access, network.nativeResource] }
    );
    resources.push(nodeClass);
    for (const pool of karpenterPools) {
      resources.push(
        new k8s.apiextensions.CustomResource(
          `${name}-karpenter-pool-${pool.name}`,
          {
            apiVersion: "karpenter.sh/v1",
            kind: "NodePool",
            metadata: { name: pool.name },
            spec: {
              template: {
                metadata: { labels: { ...(pool.labels ?? {}), [STABLE_LABEL]: pool.name } },
                spec: {
                  nodeClassRef: {
                    group: "karpenter.k8s.aws",
                    kind: "EC2NodeClass",
                    name: "nimbus-default",
                  },
                  taints: pool.taints?.map((taint) => ({
                    ...taint,
                    effect: taint.effect === "NoExecute" ? "NoExecute" : taint.effect,
                  })),
                  requirements: [
                    {
                      key: "node.kubernetes.io/instance-type",
                      operator: "In",
                      values: [...pool.scaling.instanceTypes],
                    },
                    {
                      key: "karpenter.sh/capacity-type",
                      operator: "In",
                      values: [...(pool.scaling.capacityTypes ?? ["on-demand"])],
                    },
                    ...(pool.scaling.availabilityZones
                      ? [
                          {
                            key: "topology.kubernetes.io/zone",
                            operator: "In",
                            values: [...pool.scaling.availabilityZones],
                          },
                        ]
                      : []),
                  ],
                },
              },
              limits: pool.scaling.limits,
              disruption: {
                consolidationPolicy: pool.scaling.consolidationPolicy ?? "WhenEmpty",
                consolidateAfter: pool.scaling.consolidateAfter ?? "1m",
                ...(pool.scaling.disruptionBudgets === undefined
                  ? {}
                  : {
                      budgets: pool.scaling.disruptionBudgets.map((budget) => ({
                        nodes: budget.nodes,
                        ...(budget.schedule === undefined ? {} : { schedule: budget.schedule }),
                        ...(budget.duration === undefined ? {} : { duration: budget.duration }),
                        ...(budget.reasons === undefined ? {} : { reasons: [...budget.reasons] }),
                      })),
                    }),
              },
            },
          },
          { provider, dependsOn: [nodeClass] }
        )
      );
    }
  }
  return resources;
}

function caPodDisruptionBudget(
  policy: IPodDisruptionBudgetConfig | undefined,
  replicas: number
): Record<string, unknown> {
  const budget = resolvePodDisruptionBudget(policy, replicas);
  return budget ? { enabled: true, ...budget } : { enabled: false };
}

function karpenterPodDisruptionBudget(
  policy: IPodDisruptionBudgetConfig | undefined,
  replicas: number
): Record<string, unknown> {
  const budget = resolvePodDisruptionBudget(policy, replicas);
  if (!budget) return { name: "karpenter", maxUnavailable: replicas };
  if ("maxUnavailable" in budget && typeof budget.maxUnavailable === "number") {
    return { name: "karpenter", maxUnavailable: budget.maxUnavailable };
  }
  if ("minAvailable" in budget && typeof budget.minAvailable === "number") {
    if (budget.minAvailable > replicas) {
      throw new Error("Karpenter PDB minAvailable cannot exceed the controller replica count");
    }
    return { name: "karpenter", maxUnavailable: replicas - budget.minAvailable };
  }
  throw new Error("Karpenter Helm chart supports integer PDB values only");
}

function validateControllerReplicas(replicas: number, component: string): void {
  if (!Number.isInteger(replicas) || replicas < 1) {
    throw new Error(`${component} replicas must be a positive integer`);
  }
}

function clusterAutoscalerArgs(
  options: NonNullable<IEksOptions["clusterAutoscaler"]> | undefined
): Record<string, string> {
  const args: Record<string, string> = {
    "skip-nodes-with-local-storage": String(options?.skipNodesWithLocalStorage ?? false),
    "balance-similar-node-groups": String(options?.balanceSimilarNodeGroups ?? true),
  };
  const typed: Array<[string, string | number | boolean | undefined]> = [
    ["expander", options?.expander],
    ["max-nodes-total", options?.maxNodesTotal],
    ["max-nodes-per-scaleup", options?.maxNodesPerScaleUp],
    ["scan-interval", options?.scaleUpScanInterval],
    ["scale-down-enabled", options?.scaleDownEnabled],
    ["scale-down-unready-enabled", options?.scaleDownUnreadyEnabled],
    ["scale-down-utilization-threshold", options?.scaleDownUtilizationThreshold],
    ["scale-down-unneeded-time", options?.scaleDownUnneededTime],
    ["scale-down-unready-time", options?.scaleDownUnreadyTime],
    ["scale-down-delay-after-add", options?.scaleDownDelayAfterAdd],
    ["scale-down-delay-after-delete", options?.scaleDownDelayAfterDelete],
    ["scale-down-delay-after-failure", options?.scaleDownDelayAfterFailure],
    ["max-scale-down-parallelism", options?.maxScaleDownParallelism],
    ["scale-down-non-empty-candidates-count", options?.scaleDownNonEmptyCandidatesCount],
  ];
  for (const [key, value] of typed) if (value !== undefined) args[key] = String(value);
  for (const [key, value] of Object.entries(options?.extraArgs ?? {})) args[key] = String(value);
  return args;
}

function clusterAutoscalerChartVersion(kubernetesVersion: string): string {
  const minor = /^1\.(\d+)(?:\.|$)/.exec(kubernetesVersion)?.[1];
  const versions: Record<string, string> = {
    "29": "9.35.0",
    "30": "9.37.0",
    "31": "9.38.0",
    "32": "9.46.6",
    "33": "9.47.0",
    "34": "9.51.0",
    "35": "9.54.0",
    "36": "9.60.0",
  };
  if (!minor || !versions[minor]) {
    throw new Error(
      `No pinned Cluster Autoscaler chart mapping is available for Kubernetes ${kubernetesVersion}; set clusterAutoscaler.version explicitly.`
    );
  }
  return versions[minor];
}

function createPodRole(name: string, tags: Readonly<Record<string, string>>): aws.iam.Role {
  return new aws.iam.Role(`${name}-role`, {
    namePrefix: `${name}-`,
    assumeRolePolicy: JSON.stringify({
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Principal: { Service: "pods.eks.amazonaws.com" },
          Action: ["sts:AssumeRole", "sts:TagSession"],
        },
      ],
    }),
    tags,
  });
}

function buildKarpenterControllerPolicy(
  clusterArn: string,
  workerRoleArn: string,
  queueArn: string,
  clusterName: string,
  interruptionEnabled: boolean
): string {
  const [, partition = "aws", , region = "us-east-1", account = "*"] = clusterArn.split(":");
  const ec2Arn = `arn:${partition}:ec2:${region}:`;
  const instanceProfileArn = `arn:${partition}:iam::${account}:instance-profile/*`;
  const nodePoolTag = "karpenter.sh/nodepool";
  const resourceTags = {
    StringEquals: { [`aws:ResourceTag/kubernetes.io/cluster/${clusterName}`]: "owned" },
    StringLike: { [`aws:ResourceTag/${nodePoolTag}`]: "*" },
  };
  const requestTags = {
    StringEquals: {
      [`aws:RequestTag/kubernetes.io/cluster/${clusterName}`]: "owned",
      "aws:RequestTag/eks:eks-cluster-name": clusterName,
    },
    StringLike: { [`aws:RequestTag/${nodePoolTag}`]: "*" },
  };
  const profileRequestTags = {
    StringEquals: {
      [`aws:RequestTag/kubernetes.io/cluster/${clusterName}`]: "owned",
      "aws:RequestTag/eks:eks-cluster-name": clusterName,
      "aws:RequestTag/topology.kubernetes.io/region": region,
    },
    StringLike: { "aws:RequestTag/karpenter.k8s.aws/ec2nodeclass": "*" },
  };
  const launchResources = [
    `${ec2Arn}*:fleet/*`,
    `${ec2Arn}*:instance/*`,
    `${ec2Arn}*:volume/*`,
    `${ec2Arn}*:network-interface/*`,
    `${ec2Arn}*:launch-template/*`,
    `${ec2Arn}*:spot-instances-request/*`,
  ];
  const statements: Array<Record<string, unknown>> = [
    {
      Effect: "Allow",
      Action: ["ec2:RunInstances", "ec2:CreateFleet"],
      Resource: [
        `arn:${partition}:ec2:${region}::image/*`,
        `${ec2Arn}*:snapshot/*`,
        `${ec2Arn}*:security-group/*`,
        `${ec2Arn}*:subnet/*`,
        `${ec2Arn}*:capacity-reservation/*`,
        `${ec2Arn}*:placement-group/*`,
      ],
    },
    {
      Effect: "Allow",
      Action: ["ec2:RunInstances", "ec2:CreateFleet"],
      Resource: `${ec2Arn}*:launch-template/*`,
      Condition: resourceTags,
    },
    {
      Effect: "Allow",
      Action: ["ec2:RunInstances", "ec2:CreateFleet", "ec2:CreateLaunchTemplate"],
      Resource: launchResources,
      Condition: requestTags,
    },
    {
      Effect: "Allow",
      Action: "ec2:CreateTags",
      Resource: launchResources,
      Condition: {
        ...requestTags,
        StringEquals: {
          ...requestTags.StringEquals,
          "ec2:CreateAction": ["RunInstances", "CreateFleet", "CreateLaunchTemplate"],
        },
      },
    },
    {
      Effect: "Allow",
      Action: "ec2:CreateTags",
      Resource: `${ec2Arn}*:instance/*`,
      Condition: {
        ...resourceTags,
        StringEqualsIfExists: { "aws:RequestTag/eks:eks-cluster-name": clusterName },
        "ForAllValues:StringEquals": {
          "aws:TagKeys": ["eks:eks-cluster-name", "karpenter.sh/nodeclaim", "Name"],
        },
      },
    },
    {
      Effect: "Allow",
      Action: ["ec2:TerminateInstances", "ec2:RebootInstances", "ec2:DeleteLaunchTemplate"],
      Resource: [`${ec2Arn}*:instance/*`, `${ec2Arn}*:launch-template/*`],
      Condition: resourceTags,
    },
    {
      Effect: "Allow",
      Action: "iam:PassRole",
      Resource: workerRoleArn,
      Condition: {
        StringEquals: { "iam:PassedToService": ["ec2.amazonaws.com", "ec2.amazonaws.com.cn"] },
      },
    },
    {
      Effect: "Allow",
      Action: "iam:CreateInstanceProfile",
      Resource: instanceProfileArn,
      Condition: profileRequestTags,
    },
    {
      Effect: "Allow",
      Action: "iam:TagInstanceProfile",
      Resource: instanceProfileArn,
      Condition: {
        StringEquals: {
          [`aws:ResourceTag/kubernetes.io/cluster/${clusterName}`]: "owned",
          "aws:ResourceTag/topology.kubernetes.io/region": region,
          ...profileRequestTags.StringEquals,
        },
        StringLike: {
          "aws:ResourceTag/karpenter.k8s.aws/ec2nodeclass": "*",
          ...profileRequestTags.StringLike,
        },
      },
    },
    {
      Effect: "Allow",
      Action: [
        "iam:AddRoleToInstanceProfile",
        "iam:RemoveRoleFromInstanceProfile",
        "iam:DeleteInstanceProfile",
      ],
      Resource: instanceProfileArn,
      Condition: {
        StringEquals: {
          [`aws:ResourceTag/kubernetes.io/cluster/${clusterName}`]: "owned",
          "aws:ResourceTag/topology.kubernetes.io/region": region,
        },
        StringLike: { "aws:ResourceTag/karpenter.k8s.aws/ec2nodeclass": "*" },
      },
    },
    { Effect: "Allow", Action: "iam:GetInstanceProfile", Resource: instanceProfileArn },
    { Effect: "Allow", Action: "iam:ListInstanceProfiles", Resource: "*" },
    {
      Effect: "Allow",
      Action: [
        "ec2:DescribeCapacityReservations",
        "ec2:DescribeImages",
        "ec2:DescribeInstances",
        "ec2:DescribeInstanceStatus",
        "ec2:DescribeInstanceTypeOfferings",
        "ec2:DescribeInstanceTypes",
        "ec2:DescribeLaunchTemplates",
        "ec2:DescribePlacementGroups",
        "ec2:DescribeSecurityGroups",
        "ec2:DescribeSpotPriceHistory",
        "ec2:DescribeSubnets",
      ],
      Resource: "*",
      Condition: { StringEquals: { "aws:RequestedRegion": region } },
    },
    {
      Effect: "Allow",
      Action: "ssm:GetParameter",
      Resource: `arn:${partition}:ssm:${region}::parameter/aws/service/*`,
    },
    { Effect: "Allow", Action: "pricing:GetProducts", Resource: "*" },
    { Effect: "Allow", Action: "eks:DescribeCluster", Resource: clusterArn },
  ];
  if (interruptionEnabled) {
    statements.push({
      Effect: "Allow",
      Action: ["sqs:DeleteMessage", "sqs:GetQueueUrl", "sqs:ReceiveMessage"],
      Resource: queueArn,
    });
  }
  return JSON.stringify({ Version: "2012-10-17", Statement: statements });
}
