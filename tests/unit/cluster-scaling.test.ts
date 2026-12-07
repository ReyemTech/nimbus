import { describe, expect, it } from "vitest";
import type { IClusterConfig } from "../../src/cluster";
import { validateEksNodePoolScaling } from "../../src/aws/eks-autoscaling";
import { validateUnsupportedPoolScaling } from "../../src/cluster/scaling";

const legacyPool = { name: "steady", instanceType: "m7i.large", minNodes: 1, maxNodes: 4 } as const;

const base = {
  cloud: "aws",
  nodePools: [legacyPool],
} satisfies IClusterConfig;

describe("EKS node pool scaling validation", () => {
  it("validates typed Cluster Autoscaler controls and custom args", () => {
    const caConfig = {
      ...base,
      nodePools: [
        legacyPool,
        { ...legacyPool, name: "workers", scaling: { mode: "cluster-autoscaler" as const } },
      ],
    } satisfies IClusterConfig;
    const caOptions = { autoscalerControllerNodePoolName: "steady" };
    expect(() =>
      validateEksNodePoolScaling(caConfig, {
        ...caOptions,
        clusterAutoscaler: {
          expander: "least-waste",
          maxNodesTotal: 50,
          maxNodesPerScaleUp: 200,
          scaleUpScanInterval: ".5s",
          scaleDownUtilizationThreshold: 0.6,
          scaleDownUnreadyEnabled: true,
          scaleDownUnneededTime: "1.5h",
          scaleDownUnreadyTime: "0.5s",
          maxScaleDownParallelism: 5,
          scaleDownNonEmptyCandidatesCount: 30,
          extraArgs: { "max-total-unready-percentage": 50, "skip-nodes-with-system-pods": false },
        },
      })
    ).not.toThrow();
    expect(() =>
      validateEksNodePoolScaling(caConfig, {
        ...caOptions,
        clusterAutoscaler: { expander: "unknown" as never },
      })
    ).toThrow(/expander/);
    expect(() =>
      validateEksNodePoolScaling(caConfig, {
        ...caOptions,
        clusterAutoscaler: { maxNodesTotal: 0 },
      })
    ).toThrow(/positive integer/);
    expect(() =>
      validateEksNodePoolScaling(caConfig, {
        ...caOptions,
        clusterAutoscaler: { scaleDownUtilizationThreshold: 1.1 },
      })
    ).toThrow(/between 0 and 1/);
    expect(() =>
      validateEksNodePoolScaling(caConfig, {
        ...caOptions,
        clusterAutoscaler: { maxScaleDownParallelism: 0 },
      })
    ).toThrow(/positive integer/);
    expect(() =>
      validateEksNodePoolScaling(caConfig, {
        ...caOptions,
        clusterAutoscaler: { scaleUpScanInterval: "frequently" },
      })
    ).toThrow(/Go duration/);
    expect(() =>
      validateEksNodePoolScaling(caConfig, {
        ...caOptions,
        clusterAutoscaler: { scaleDownUnneededTime: "1..5s" },
      })
    ).toThrow(/Go duration/);
    expect(() =>
      validateEksNodePoolScaling(caConfig, {
        ...caOptions,
        clusterAutoscaler: { scaleDownUnreadyTime: "1.5" },
      })
    ).toThrow(/Go duration/);
    expect(() =>
      validateEksNodePoolScaling(caConfig, {
        ...caOptions,
        clusterAutoscaler: { scaleDownDelayAfterAdd: "soon" },
      })
    ).toThrow(/Go duration/);
    expect(() =>
      validateEksNodePoolScaling(caConfig, {
        ...caOptions,
        clusterAutoscaler: { extraArgs: { "aws-region": "us-east-1" } },
      })
    ).toThrow(/Nimbus-owned/);
    expect(() =>
      validateEksNodePoolScaling(caConfig, {
        ...caOptions,
        clusterAutoscaler: { extraArgs: { "scale-down-unready-enabled": false } },
      })
    ).toThrow(/Nimbus-owned or already typed/);
    expect(() =>
      validateEksNodePoolScaling(caConfig, {
        ...caOptions,
        clusterAutoscaler: { extraArgs: { "--invalid": true } },
      })
    ).toThrow(/Invalid/);
  });

  it("accepts legacy and fixed managed pools", () => {
    expect(() => validateEksNodePoolScaling(base, {})).not.toThrow();
    expect(() =>
      validateEksNodePoolScaling(
        { ...base, nodePools: [{ ...legacyPool, name: "batch_workers" }] },
        {}
      )
    ).not.toThrow();
    expect(() =>
      validateEksNodePoolScaling(
        {
          ...base,
          nodePools: [{ ...legacyPool, scaling: { mode: "fixed" } }],
        },
        {}
      )
    ).not.toThrow();
  });

  it("rejects malformed managed-pool taints at runtime", () => {
    const configWithTaints = (taints: unknown): IClusterConfig =>
      ({
        ...base,
        nodePools: [{ ...legacyPool, taints }],
      }) as unknown as IClusterConfig;

    const invalidCases: Array<[unknown, RegExp]> = [
      [{}, /taints must be an array/],
      [[null], /taints\[0\] must be an object/],
      [[[]], /taints\[0\] must be an object/],
      [[{ key: 1, value: "gpu", effect: "NoSchedule" }], /key must be a nonblank string/],
      [[{ key: " ", value: "gpu", effect: "NoSchedule" }], /key must be a nonblank string/],
      [[{ key: "dedicated", value: 1, effect: "NoSchedule" }], /value must be a string/],
      [[{ key: "dedicated", value: "gpu", effect: "Unknown" }], /effect must be/],
    ];
    for (const [invalid, expected] of invalidCases) {
      expect(() => validateEksNodePoolScaling(configWithTaints(invalid), {})).toThrow(expected);
    }
  });

  it("requires a stable managed pool for Cluster Autoscaler", () => {
    const config = {
      ...base,
      nodePools: [{ ...legacyPool, scaling: { mode: "cluster-autoscaler" } }],
    } satisfies IClusterConfig;
    expect(() => validateEksNodePoolScaling(config, {})).toThrow(
      /autoscalerControllerNodePoolName/
    );
    expect(() =>
      validateEksNodePoolScaling(config, { autoscalerControllerNodePoolName: "steady" })
    ).not.toThrow();
  });

  it("rejects invalid Karpenter and mixed ownership selections", () => {
    const karpenter = {
      ...base,
      nodePools: [{ name: "burst", scaling: { mode: "karpenter", instanceTypes: [] } }],
    } as unknown as IClusterConfig;
    expect(() => validateEksNodePoolScaling(karpenter, {})).toThrow(/at least one instance type/);

    const mixed = {
      ...base,
      nodePools: [
        legacyPool,
        { name: "burst", scaling: { mode: "karpenter", instanceTypes: ["m7i.large"] } },
      ],
    } satisfies IClusterConfig;
    expect(() =>
      validateEksNodePoolScaling(mixed, {
        autoscalerControllerNodePoolName: "steady",
        autoMode: true,
      })
    ).toThrow(/Auto Mode/);
    expect(() =>
      validateEksNodePoolScaling(
        {
          ...base,
          nodePools: [
            legacyPool,
            { name: "burst", scaling: { mode: "karpenter", instanceTypes: ["m7i.large"] } },
          ],
        },
        { autoscalerControllerNodePoolName: "steady", authenticationMode: "CONFIG_MAP" }
      )
    ).toThrow(/API authentication/);
  });

  it("rejects invalid Karpenter consolidation settings", () => {
    const invalidPolicy = {
      ...base,
      nodePools: [
        {
          name: "burst",
          scaling: {
            mode: "karpenter",
            instanceTypes: ["m7i.large"],
            consolidationPolicy: "WhenBusy",
          },
        },
      ],
    } as unknown as IClusterConfig;
    expect(() => validateEksNodePoolScaling(invalidPolicy, {})).toThrow(
      /consolidationPolicy.*WhenEmpty/
    );

    for (const consolidateAfter of ["soon", "1.5m", "500ms", "0.5s"]) {
      const invalidDelay = {
        ...base,
        nodePools: [
          {
            name: "burst",
            scaling: {
              mode: "karpenter",
              instanceTypes: ["m7i.large"],
              consolidateAfter,
            },
          },
        ],
      } as unknown as IClusterConfig;
      expect(() => validateEksNodePoolScaling(invalidDelay, {})).toThrow(
        /consolidateAfter.*integer seconds, minutes, or hours.*Never/
      );
    }

    const validDelay = {
      ...base,
      nodePools: [
        legacyPool,
        {
          name: "burst",
          scaling: {
            mode: "karpenter",
            instanceTypes: ["m7i.large"],
            consolidateAfter: "1h30m",
          },
        },
      ],
    } satisfies IClusterConfig;
    expect(() =>
      validateEksNodePoolScaling(validDelay, { autoscalerControllerNodePoolName: "steady" })
    ).not.toThrow();

    const neverDelay = {
      ...base,
      nodePools: [
        legacyPool,
        {
          name: "burst",
          scaling: {
            mode: "karpenter",
            instanceTypes: ["m7i.large"],
            consolidateAfter: "Never",
          },
        },
      ],
    } satisfies IClusterConfig;
    expect(() =>
      validateEksNodePoolScaling(neverDelay, { autoscalerControllerNodePoolName: "steady" })
    ).not.toThrow();
  });

  it("rejects malformed Karpenter disruption budgets", () => {
    const cases = [
      { nodes: "101%" },
      { nodes: "-1" },
      { nodes: "0", schedule: "@daily" },
      { nodes: "0", duration: "10m" },
      { nodes: "0", schedule: "@daily", duration: "10s" },
      { nodes: "0", schedule: "   ", duration: "10m" },
      { nodes: "0", reasons: ["Scaling"] },
    ];
    for (const budget of cases) {
      const config = {
        ...base,
        nodePools: [
          legacyPool,
          {
            name: "burst",
            scaling: {
              mode: "karpenter",
              instanceTypes: ["m7i.large"],
              disruptionBudgets: [budget],
            },
          },
        ],
      } as unknown as IClusterConfig;
      expect(() =>
        validateEksNodePoolScaling(config, { autoscalerControllerNodePoolName: "steady" })
      ).toThrow(/disruption budget/i);
    }
  });

  it.each([1, 16384])("accepts the Karpenter root volume size boundary of %i GiB", (sizeGiB) => {
    const config = {
      ...base,
      nodePools: [
        legacyPool,
        { name: "burst", scaling: { mode: "karpenter", instanceTypes: ["m7i.large"] } },
      ],
    } satisfies IClusterConfig;

    expect(() =>
      validateEksNodePoolScaling(config, {
        autoscalerControllerNodePoolName: "steady",
        karpenter: { rootVolume: { sizeGiB } },
      })
    ).not.toThrow();
  });

  it("requires a stable on-demand pool for controller placement", () => {
    const config = {
      ...base,
      nodePools: [{ ...legacyPool, spot: true, scaling: { mode: "cluster-autoscaler" } }],
    } satisfies IClusterConfig;
    expect(() =>
      validateEksNodePoolScaling(config, { autoscalerControllerNodePoolName: "steady" })
    ).toThrow(/on-demand/);
  });

  it("rejects a fixed controller pool whose effective desired count is zero", () => {
    const config = {
      ...base,
      nodePools: [
        { ...legacyPool, desiredNodes: 0, scaling: { mode: "fixed" } },
        { name: "burst", scaling: { mode: "karpenter", instanceTypes: ["m7i.large"] } },
      ],
    } satisfies IClusterConfig;
    expect(() =>
      validateEksNodePoolScaling(config, { autoscalerControllerNodePoolName: "steady" })
    ).toThrow(/autoscalerControllerNodePoolName/);
  });

  it("rejects duplicate names and reserved label collisions", () => {
    expect(() =>
      validateEksNodePoolScaling(
        {
          ...base,
          nodePools: [legacyPool, { ...legacyPool }],
        },
        {}
      )
    ).toThrow(/Duplicate/);
    expect(() =>
      validateEksNodePoolScaling(
        {
          ...base,
          nodePools: [
            {
              ...legacyPool,
              scaling: { mode: "cluster-autoscaler" },
              labels: { "nimbus.dev/node-pool": "other" },
            },
          ],
        },
        { autoscalerControllerNodePoolName: "steady" }
      )
    ).toThrow(/reserved/);
  });

  it("rejects EKS-only autoscalers on other providers", () => {
    const karpenter = {
      cloud: "azure",
      nodePools: [{ name: "burst", scaling: { mode: "karpenter", instanceTypes: ["m7i.large"] } }],
    } as unknown as IClusterConfig;
    expect(() => validateUnsupportedPoolScaling("Azure AKS", karpenter)).toThrow(/only on AWS EKS/);
  });
});
