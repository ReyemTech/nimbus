/**
 * Unit tests for observability stack deploy logic.
 *
 * Tests the createObservabilityStack function's component routing for
 * Prometheus, Grafana, Loki, Alloy, and Alertmanager.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockOutput = (val: unknown): any => ({
  apply: (fn: (v: unknown) => unknown) => mockOutput(fn(val)),
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockProvider = (): any => ({});

// Track created resources
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let createdReleases: Array<{ name: string; args: any; opts: any; resource: any }>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let createdPvcPatches: Array<{ name: string; args: any; opts: any }>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let createdNamespaces: Array<{ name: string; args: any; resource: any }>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let createdCustomResources: Array<{ name: string; args: any; opts: any }>;

// Mock @pulumi/kubernetes
vi.mock("@pulumi/kubernetes", () => {
  const mockRelease = class {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    status: any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    constructor(name: string, args: any, opts?: any) {
      createdReleases.push({ name, args, opts, resource: this });
      this.status = mockOutput({ namespace: "mock-ns" });
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-extraneous-class
  const mockNamespace = class {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    constructor(name: string, args: any, _opts?: any) {
      createdNamespaces.push({ name, args, resource: this });
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-extraneous-class
  const mockConfigMap = class {};

  // eslint-disable-next-line @typescript-eslint/no-extraneous-class
  const mockCustomResource = class {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    constructor(name: string, args: any, opts: any) {
      createdCustomResources.push({ name, args, opts });
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-extraneous-class
  const mockSecret = class {};
  // eslint-disable-next-line @typescript-eslint/no-extraneous-class
  const mockPodDisruptionBudget = class {};
  // eslint-disable-next-line @typescript-eslint/no-extraneous-class
  const mockPersistentVolumeClaimPatch = class {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    constructor(name: string, args: any, opts: any) {
      createdPvcPatches.push({ name, args, opts });
    }
  };

  return {
    helm: { v3: { Release: mockRelease } },
    core: {
      v1: {
        Namespace: mockNamespace,
        ConfigMap: mockConfigMap,
        Secret: mockSecret,
        PersistentVolumeClaimPatch: mockPersistentVolumeClaimPatch,
      },
    },
    policy: { v1: { PodDisruptionBudget: mockPodDisruptionBudget } },
    apiextensions: { CustomResource: mockCustomResource },
    // eslint-disable-next-line @typescript-eslint/no-extraneous-class
    Provider: class {},
  };
});

// Mock @pulumi/pulumi
vi.mock("@pulumi/pulumi", () => ({
  output: (val: unknown) => mockOutput(val),
  all: (vals: unknown[]) => ({
    apply: (fn: (...args: unknown[]) => unknown) => mockOutput(fn(vals)),
  }),
}));

import { createObservabilityStack } from "../../src/observability/stack";
import type { ICluster } from "../../src/cluster";

function makeCluster(name: string): ICluster {
  return {
    name,
    cloud: { provider: "aws", region: "us-east-1" },
    endpoint: mockOutput("https://mock"),
    kubeconfig: mockOutput("{}"),
    version: mockOutput("1.32"),
    nodePools: [],
    nativeResource: {} as ICluster["nativeResource"],
    provider: mockProvider(),
  };
}

beforeEach(() => {
  createdReleases = [];
  createdPvcPatches = [];
  createdNamespaces = [];
  createdCustomResources = [];
});

function findPrometheusRelease() {
  const release = createdReleases.find((r) => r.name.includes("kube-prometheus-stack"));
  if (!release) throw new Error("kube-prometheus-stack release was not created");
  return release;
}

describe("observability stack — kube-prometheus-stack", () => {
  it("orders Traefik alerts after its namespace and Prometheus release", () => {
    createObservabilityStack("test", {
      cluster: makeCluster("test"),
      domain: "example.com",
      prometheus: { enabled: true },
    });
    const namespace = createdNamespaces[0];
    if (!namespace) throw new Error("Observability namespace was not created");
    const prometheus = createdReleases.find((release) =>
      release.name.includes("kube-prometheus-stack")
    );
    expect(prometheus?.opts.dependsOn).toContain(namespace.resource);
    const rule = createdCustomResources.find((resource) =>
      resource.name.includes("traefik-alerts")
    );
    expect(rule?.opts.dependsOn).toContain(namespace.resource);
    expect(rule?.opts.dependsOn).toContain(prometheus?.resource);
    expect(rule?.args.metadata.namespace).toBe("observability");
  });

  it("deploys kube-prometheus-stack when prometheus enabled", () => {
    const cluster = makeCluster("test");
    createObservabilityStack("very-long-observability-stack-name-that-would-break-helm-release", {
      cluster,
      domain: "example.com",
      prometheus: { enabled: true },
    });

    const release = createdReleases.find((r) => r.name.includes("kube-prometheus-stack"));
    expect(release).toBeDefined();
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(release!.args.chart).toBe("kube-prometheus-stack");
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(release!.args.namespace).toBe("observability");
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(release!.args.name).toBeDefined();
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(release!.args.name.length).toBeLessThanOrEqual(53);
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(release!.args.values.prometheus.enabled).toBe(true);
  });

  it("preserves generated Prometheus settings with partial custom prometheusSpec values", () => {
    createObservabilityStack("test", {
      cluster: makeCluster("test"),
      domain: "example.com",
      prometheus: {
        enabled: true,
        retention: "7d",
        retentionSize: "4GB",
        storageGb: 5,
        values: {
          prometheus: { prometheusSpec: { additionalScrapeConfigs: [{ name: "custom" }] } },
        },
      },
    });

    const release = findPrometheusRelease();
    const spec = release.args.values.prometheus.prometheusSpec;
    expect(spec.retention).toBe("7d");
    expect(spec.retentionSize).toBe("4GB");
    expect(spec.storageSpec.volumeClaimTemplate.spec.resources.requests.storage).toBe("5Gi");
    expect(spec.additionalScrapeConfigs).toEqual([{ name: "custom" }]);
    expect(spec.paused).toBeUndefined();
  });

  it("preserves effective Prometheus overrides supplied through other chart values", () => {
    createObservabilityStack("test", {
      cluster: makeCluster("test"),
      domain: "example.com",
      prometheus: { enabled: true },
      grafana: {
        enabled: true,
        values: { prometheus: { externalLabels: { owner: "platform" } } },
      },
    });

    const release = findPrometheusRelease();
    expect(release.args.values.prometheus.externalLabels).toEqual({ owner: "platform" });
    expect(release.args.values.prometheus.prometheusSpec.retention).toBeUndefined();
    expect(release.args.values.prometheus.prometheusSpec.storageSpec).toBeUndefined();
  });

  it("preserves Helm selector defaults omitted by a partial custom prometheusSpec", () => {
    createObservabilityStack("test", {
      cluster: makeCluster("test"),
      domain: "example.com",
      prometheus: {
        enabled: true,
        values: {
          prometheus: { prometheusSpec: { additionalScrapeConfigs: [{ name: "custom" }] } },
        },
      },
    });

    const spec = findPrometheusRelease().args.values.prometheus.prometheusSpec;
    expect(spec.serviceMonitorSelectorNilUsesHelmValues).toBeUndefined();
    expect(spec.podMonitorSelectorNilUsesHelmValues).toBeUndefined();
    expect(spec.ruleSelectorNilUsesHelmValues).toBeUndefined();
    expect(spec.retention).toBeUndefined();
    expect(spec.additionalScrapeConfigs).toEqual([{ name: "custom" }]);
  });

  it("does not add generated Prometheus ingress when a custom chart override omits it", () => {
    createObservabilityStack("test", {
      cluster: makeCluster("test"),
      domain: "example.com",
      prometheus: {
        enabled: true,
        expose: false,
        values: { prometheus: { prometheusSpec: { retention: "7d" } } },
      },
    });

    expect(findPrometheusRelease().args.values.prometheus.ingress).toBeUndefined();
  });

  it("keeps the custom chart enabled override for Prometheus", () => {
    createObservabilityStack("test", {
      cluster: makeCluster("test"),
      domain: "example.com",
      prometheus: { enabled: true },
      grafana: {
        enabled: true,
        values: { prometheus: { enabled: false } },
      },
    });

    const release = findPrometheusRelease();
    expect(release.args.values.prometheus.enabled).toBe(false);
  });

  it("preserves custom non-PVC Prometheus storage instead of adding a claim template", () => {
    createObservabilityStack("test", {
      cluster: makeCluster("test"),
      domain: "example.com",
      prometheus: {
        enabled: true,
        values: { prometheus: { prometheusSpec: { storageSpec: { emptyDir: {} } } } },
      },
    });

    const release = findPrometheusRelease();
    expect(release.args.values.prometheus.prometheusSpec.storageSpec).toEqual({ emptyDir: {} });
  });

  it("preserves an explicitly empty Prometheus storage specification", () => {
    createObservabilityStack("test", {
      cluster: makeCluster("test"),
      domain: "example.com",
      prometheus: {
        enabled: true,
        values: { prometheus: { prometheusSpec: { storageSpec: {} } } },
      },
    });

    expect(findPrometheusRelease().args.values.prometheus.prometheusSpec.storageSpec).toEqual({});
  });

  it("preserves omitted fields in a custom PVC claim template", () => {
    createObservabilityStack("test", {
      cluster: makeCluster("test"),
      domain: "example.com",
      prometheus: {
        enabled: true,
        values: {
          prometheus: {
            prometheusSpec: {
              storageSpec: { volumeClaimTemplate: { spec: { accessModes: ["ReadWriteOnce"] } } },
            },
          },
        },
      },
    });

    const claimSpec =
      findPrometheusRelease().args.values.prometheus.prometheusSpec.storageSpec.volumeClaimTemplate
        .spec;
    expect(claimSpec.storageClassName).toBeUndefined();
    expect(claimSpec.resources?.requests?.storage).toBeUndefined();
    expect(claimSpec.accessModes).toEqual(["ReadWriteOnce"]);
  });

  it("keeps PVC mount settings while applying storage resize", () => {
    createObservabilityStack("test", {
      cluster: makeCluster("test"),
      domain: "example.com",
      prometheus: {
        enabled: true,
        storageGb: 10,
        storageResize: { phase: "prepare" },
        values: {
          prometheus: {
            prometheusSpec: {
              storageSpec: {
                disableMountSubPath: true,
                volumeClaimTemplate: {
                  spec: {
                    storageClassName: "gp3",
                    resources: { requests: { storage: "5Gi" } },
                  },
                },
              },
            },
          },
        },
      },
    });

    const storageSpec = findPrometheusRelease().args.values.prometheus.prometheusSpec.storageSpec;
    expect(storageSpec.disableMountSubPath).toBe(true);
    expect(storageSpec.volumeClaimTemplate.spec.storageClassName).toBe("gp3");
    expect(storageSpec.volumeClaimTemplate.spec.resources.requests.storage).toBe("10Gi");
  });

  it("rejects PVC resizing with custom non-PVC storage", () => {
    expect(() =>
      createObservabilityStack("test", {
        cluster: makeCluster("test"),
        domain: "example.com",
        prometheus: {
          enabled: true,
          storageGb: 10,
          storageResize: { phase: "prepare" },
          values: { prometheus: { prometheusSpec: { storageSpec: { emptyDir: {} } } } },
        },
      })
    ).toThrow("requires prometheusSpec.storageSpec.volumeClaimTemplate");
  });

  it("rejects staged PVC resizing when custom chart values disable Prometheus", () => {
    expect(() =>
      createObservabilityStack("test", {
        cluster: makeCluster("test"),
        domain: "example.com",
        prometheus: {
          enabled: true,
          storageGb: 10,
          storageResize: { phase: "prepare" },
          values: { prometheus: { enabled: false } },
        },
      })
    ).toThrow("storageResize cannot be used when values.prometheus.enabled is false");
  });

  it("pauses Prometheus and patches named PVCs during staged expansion", () => {
    createObservabilityStack("test", {
      cluster: makeCluster("test"),
      domain: "example.com",
      prometheus: {
        enabled: true,
        storageGb: 10,
        storageResize: {
          phase: "expand",
          pvcNames: ["prometheus-data-test-0"],
          allowVolumeExpansion: true,
        },
      },
    });

    const release = findPrometheusRelease();
    expect(release.args.values.prometheus.prometheusSpec.paused).toBe(true);
    expect(
      release.args.values.prometheus.prometheusSpec.storageSpec.volumeClaimTemplate.spec.resources
        .requests.storage
    ).toBe("10Gi");
    expect(createdPvcPatches).toHaveLength(1);
    const pvcPatch = createdPvcPatches[0];
    expect(pvcPatch?.args).toEqual({
      metadata: {
        name: "prometheus-data-test-0",
        namespace: "observability",
        annotations: { "pulumi.com/patchForce": "true" },
      },
      spec: { resources: { requests: { storage: "10Gi" } } },
    });
    expect(pvcPatch?.opts.dependsOn).toContain(release.resource);
  });

  it("prepares a target size without patching PVCs until the expand stage", () => {
    createObservabilityStack("test", {
      cluster: makeCluster("test"),
      domain: "example.com",
      prometheus: {
        enabled: true,
        storageGb: 10,
        storageResize: { phase: "prepare" },
      },
    });

    const release = findPrometheusRelease();
    const spec = release.args.values.prometheus.prometheusSpec;
    expect(spec.paused).toBe(true);
    expect(spec.storageSpec.volumeClaimTemplate.spec.resources.requests.storage).toBe("10Gi");
    expect(createdPvcPatches).toHaveLength(0);
  });

  it("resumes Prometheus only in the resume stage", () => {
    createObservabilityStack("test", {
      cluster: makeCluster("test"),
      domain: "example.com",
      prometheus: {
        enabled: true,
        storageGb: 10,
        storageResize: {
          phase: "resume",
          pvcNames: ["prometheus-data-test-0"],
          allowVolumeExpansion: true,
          statefulSetOrphanDeleted: true,
        },
      },
    });

    const release = findPrometheusRelease();
    expect(release.args.values.prometheus.prometheusSpec.paused).toBe(false);
    expect(createdPvcPatches).toHaveLength(1);
  });

  it("requires a valid target and expansion preflight for PVC resize", () => {
    expect(() =>
      createObservabilityStack("test", {
        cluster: makeCluster("test"),
        domain: "example.com",
        prometheus: { enabled: true, storageGb: 0, storageResize: { phase: "prepare" } },
      })
    ).toThrow("positive storageGb target");

    expect(() =>
      createObservabilityStack("test", {
        cluster: makeCluster("test"),
        domain: "example.com",
        prometheus: {
          enabled: true,
          storageGb: 10,
          storageResize: { phase: "expand", pvcNames: ["prometheus-data-test-0"] },
        },
      })
    ).toThrow("allowVolumeExpansion: true");

    expect(() =>
      createObservabilityStack("test", {
        cluster: makeCluster("test"),
        domain: "example.com",
        prometheus: {
          enabled: true,
          storageGb: 10,
          storageResize: {
            phase: "resume",
            pvcNames: ["prometheus-data-test-0"],
            allowVolumeExpansion: true,
          },
        },
      })
    ).toThrow("statefulSetOrphanDeleted: true");
  });

  it("keeps existing PVC patch size unchanged while preparing a later expansion", () => {
    createObservabilityStack("test", {
      cluster: makeCluster("test"),
      domain: "example.com",
      prometheus: {
        enabled: true,
        storageGb: 15,
        storageResize: {
          phase: "prepare",
          pvcNames: ["prometheus-data-test-0"],
          pvcStorageGb: 10,
          allowVolumeExpansion: true,
        },
      },
    });

    const release = findPrometheusRelease();
    expect(release.args.values.prometheus.prometheusSpec.paused).toBe(true);
    expect(
      release.args.values.prometheus.prometheusSpec.storageSpec.volumeClaimTemplate.spec.resources
        .requests.storage
    ).toBe("15Gi");
    expect(createdPvcPatches[0]?.args.spec.resources.requests.storage).toBe("10Gi");
  });

  it("disables community add-on dependencies using the chart condition keys", () => {
    const cluster = {
      ...makeCluster("test"),
      eksAddons: ["prometheus-node-exporter", "kube-state-metrics"],
    };
    createObservabilityStack("test", {
      cluster,
      domain: "example.com",
      prometheus: { enabled: true },
    });

    const release = createdReleases.find((r) => r.name.includes("kube-prometheus-stack"));
    expect(release?.args.values.nodeExporter.enabled).toBe(false);
    expect(release?.args.values.kubeStateMetrics.enabled).toBe(false);
    expect(release?.args.values["prometheus-node-exporter"]).toBeUndefined();
    expect(release?.args.values["kube-state-metrics"]).toBeUndefined();
  });

  it("deploys grafana with sidecar when dashboardPersistence is configmap", () => {
    const cluster = makeCluster("test");
    createObservabilityStack("test", {
      cluster,
      domain: "example.com",
      grafana: { enabled: true, dashboardPersistence: "configmap" },
    });

    const release = createdReleases.find((r) => r.name.includes("kube-prometheus-stack"));
    expect(release).toBeDefined();
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const grafanaValues = release!.args.values.grafana;
    expect(grafanaValues.enabled).toBe(true);
    expect(grafanaValues.sidecar.dashboards.enabled).toBe(true);
    expect(grafanaValues.sidecar.dashboards.searchNamespace).toBe("ALL");
    expect(grafanaValues.sidecar.dashboards.label).toBe("grafana_dashboard");
  });

  it("uses custom subdomain for prometheus", () => {
    const cluster = makeCluster("test");
    createObservabilityStack("test", {
      cluster,
      domain: "example.com",
      prometheus: { enabled: true, subdomain: "metrics" },
    });

    const release = createdReleases.find((r) => r.name.includes("kube-prometheus-stack"));
    expect(release).toBeDefined();
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(release!.args.values.prometheus.ingress.hosts).toEqual(["metrics.example.com"]);
  });
});

describe("observability stack — loki", () => {
  it("deploys loki in single-binary mode", () => {
    const cluster = makeCluster("test");
    createObservabilityStack("test", {
      cluster,
      domain: "example.com",
      loki: { enabled: true, mode: "single-binary" },
    });

    const release = createdReleases.find((r) => r.name.includes("loki"));
    expect(release).toBeDefined();
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(release!.args.chart).toBe("loki");
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(release!.args.values.deploymentMode).toBe("SingleBinary");
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(release!.args.values.singleBinary.replicas).toBe(1);
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(release!.args.values.loki.storage.type).toBe("filesystem");
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(release!.args.values.gateway.enabled).toBe(false);
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(release!.args.values.chunksCache.enabled).toBe(false);
  });
});

describe("observability stack — alloy", () => {
  it("deploys alloy when enabled", () => {
    const cluster = makeCluster("test");
    createObservabilityStack("test", {
      cluster,
      domain: "example.com",
      alloy: { enabled: true },
    });

    const release = createdReleases.find((r) => r.name.includes("alloy"));
    expect(release).toBeDefined();
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(release!.args.chart).toBe("alloy");
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(release!.args.namespace).toBe("observability");
  });
});

describe("observability stack — skipped components", () => {
  it("skips components when nothing enabled", () => {
    const cluster = makeCluster("test");
    const result = createObservabilityStack("test", {
      cluster,
      domain: "example.com",
    });

    expect(createdReleases).toHaveLength(0);
    expect(Object.keys(result.components)).toHaveLength(0);
  });
});
