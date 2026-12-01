import { beforeEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const state = vi.hoisted(() => ({
  resources: [] as Array<{
    kind: string;
    name: string;
    args: Record<string, unknown>;
    opts?: unknown;
    resource?: unknown;
  }>,
}));

const output = <T>(value: T) => ({
  value,
  apply: <U>(fn: (resolved: T) => U) => output(fn(value)),
});
const resolve = (value: unknown) =>
  value && typeof value === "object" && "value" in value
    ? (value as { value: unknown }).value
    : value;

vi.mock("@pulumi/pulumi", () => ({
  output: (value: unknown) => output(value),
  all: (values: unknown[]) => ({
    apply: (fn: (resolved: unknown[]) => unknown) => output(fn(values.map(resolve))),
  }),
}));

vi.mock("@pulumi/aws", () => {
  class Resource {
    arn = output("arn:aws:secretsmanager:ca-central-1:123456789012:secret:vault/recovery-AbCd");
    id = output("test-role");
    name = output("test-cluster");
    constructor(kind: string, name: string, args: Record<string, unknown>, opts?: unknown) {
      state.resources.push({ kind, name, args, opts, resource: this });
    }
  }
  class Cluster extends Resource {
    constructor() {
      super("eks.Cluster", "cluster", {});
      this.arn = output("arn:aws:eks:ca-central-1:123456789012:cluster/cac-1");
    }
  }
  return {
    eks: {
      Cluster,
      Addon: class extends Resource {
        constructor(name: string, args: Record<string, unknown>, opts?: unknown) {
          super("eks.Addon", name, args, opts);
        }
      },
      PodIdentityAssociation: class extends Resource {
        constructor(name: string, args: Record<string, unknown>, opts?: unknown) {
          super("eks.PodIdentityAssociation", name, args, opts);
        }
      },
    },
    iam: {
      User: class extends Resource {
        constructor(name: string, args: Record<string, unknown>, opts?: unknown) {
          super("iam.User", name, args, opts);
        }
      },
      UserPolicy: class extends Resource {
        constructor(name: string, args: Record<string, unknown>, opts?: unknown) {
          super("iam.UserPolicy", name, args, opts);
        }
      },
      AccessKey: class extends Resource {
        constructor(name: string, args: Record<string, unknown>, opts?: unknown) {
          super("iam.AccessKey", name, args, opts);
        }
      },
      Role: class extends Resource {
        constructor(name: string, args: Record<string, unknown>, opts?: unknown) {
          super("iam.Role", name, args, opts);
        }
      },
      RolePolicy: class extends Resource {
        constructor(name: string, args: Record<string, unknown>, opts?: unknown) {
          super("iam.RolePolicy", name, args, opts);
        }
      },
    },
    kms: {
      getKeyOutput: () => ({ arn: output("arn:aws:kms:ca-central-1:123456789012:key/key-id") }),
    },
    secretsmanager: {
      Secret: class extends Resource {
        constructor(name: string, args: Record<string, unknown>, opts?: unknown) {
          super("secretsmanager.Secret", name, args, opts);
        }
      },
    },
    getCallerIdentityOutput: () => ({ accountId: output("123456789012") }),
  };
});

vi.mock("@pulumi/kubernetes", () => ({
  core: {
    v1: {
      // eslint-disable-next-line @typescript-eslint/no-extraneous-class
      Secret: class {
        constructor(name: string, args: Record<string, unknown>) {
          state.resources.push({ kind: "kubernetes.Secret", name, args });
        }
      },
    },
  },
}));

import * as aws from "@pulumi/aws";
import type * as k8s from "@pulumi/kubernetes";
import type { ICluster } from "../../src/cluster";
import {
  createAwsVaultRecoveryResources,
  assertVaultRecoveryStorageSupported,
} from "../../src/platform/components/vault-recovery";
import { buildVaultBootstrapScript } from "../../src/platform/components/vault";
import { provisionAwsKmsUnseal } from "../../src/platform/components/vault";

const buildTestBootstrapScript = (secureRecoveryStorage: boolean) =>
  buildVaultBootstrapScript([], "vault", "vault", "secret", [], secureRecoveryStorage);

const provider = {} as aws.Provider;

function makeCluster(cloud: "aws" | "azure" = "aws"): ICluster {
  return {
    name: "cac-1",
    cloud: { provider: cloud, region: "ca-central-1" },
    endpoint: output("https://example.invalid"),
    kubeconfig: output("{}"),
    version: output("1.33"),
    nodePools: [],
    nativeResource: new aws.eks.Cluster("cac-1", {} as aws.eks.ClusterArgs),
    provider: {} as ICluster["provider"],
  } as unknown as ICluster;
}

describe("Vault AWS recovery storage", () => {
  beforeEach(() => {
    state.resources = [];
  });

  it("creates metadata and grants only scoped recovery and KMS permissions", () => {
    createAwsVaultRecoveryResources(
      "cac-1",
      makeCluster(),
      { provider: "aws-secrets-manager", secretName: "vault/cac-1/recovery-shares" },
      ["key-id"],
      provider
    );

    const secret = state.resources.find((resource) => resource.kind === "secretsmanager.Secret");
    expect(secret?.args).toMatchObject({ name: "vault/cac-1/recovery-shares" });
    expect(secret?.args).not.toHaveProperty("secretString");
    expect(secret?.args).not.toHaveProperty("secretBinary");

    const policy = state.resources.find((resource) => resource.kind === "iam.RolePolicy");
    const policyDoc = JSON.parse(resolve(policy?.args.policy) as string) as {
      Statement: Array<{ Action: string[]; Resource: string | string[] }>;
    };
    expect(policyDoc.Statement).toEqual([
      {
        Effect: "Allow",
        Action: ["secretsmanager:PutSecretValue"],
        Resource: "arn:aws:secretsmanager:ca-central-1:123456789012:secret:vault/recovery-AbCd",
      },
      {
        Effect: "Allow",
        Action: ["kms:Encrypt", "kms:Decrypt", "kms:DescribeKey"],
        Resource: ["arn:aws:kms:ca-central-1:123456789012:key/key-id"],
      },
    ]);

    const association = state.resources.find(
      (resource) => resource.kind === "eks.PodIdentityAssociation"
    );
    expect({
      ...association?.args,
      clusterName: resolve(association?.args.clusterName),
    }).toMatchObject({
      clusterName: "test-cluster",
      namespace: "vault",
      serviceAccount: "vault",
    });
  });

  it("rejects recovery storage outside AWS EKS with AWS KMS unseal", () => {
    expect(() =>
      assertVaultRecoveryStorageSupported(
        {
          recoveryStorage: { provider: "aws-secrets-manager", secretName: "vault/recovery" },
          autoUnseal: undefined,
        },
        makeCluster()
      )
    ).toThrow("requires AWS KMS auto-unseal");

    expect(() =>
      assertVaultRecoveryStorageSupported(
        {
          recoveryStorage: { provider: "aws-secrets-manager", secretName: "vault/recovery" },
          autoUnseal: {
            provider: "awskms",
            region: "ca-central-1",
            awsProvider: provider,
          },
        },
        makeCluster("azure")
      )
    ).toThrow("requires an AWS EKS cluster");

    expect(() =>
      assertVaultRecoveryStorageSupported(
        {
          recoveryStorage: { provider: "aws-secrets-manager", secretName: "vault/recovery" },
          autoUnseal: {
            provider: "awskms",
            region: "us-east-1",
            awsProvider: provider,
          },
        },
        makeCluster()
      )
    ).toThrow("region must match the EKS cluster region");
  });

  it("uses workload identity instead of static IAM keys for secure recovery storage", () => {
    const cluster = makeCluster();
    const result = provisionAwsKmsUnseal(
      "cac-1",
      {
        provider: "awskms",
        region: "ca-central-1",
        awsProvider: provider,
        kmsKeyId: "key-id",
      },
      {} as k8s.Provider,
      { provider: "aws-secrets-manager", secretName: "vault/cac-1/recovery-shares" },
      cluster
    );

    expect(result.recoveryResources).toBeDefined();
    expect(state.resources.map((resource) => resource.kind)).not.toContain("iam.User");
    expect(state.resources.map((resource) => resource.kind)).not.toContain("iam.AccessKey");
    expect(state.resources.map((resource) => resource.kind)).not.toContain("kubernetes.Secret");

    const association = state.resources.find(
      (resource) => resource.kind === "eks.PodIdentityAssociation"
    );
    const policy = state.resources.find((resource) => resource.kind === "iam.RolePolicy");
    const agent = state.resources.find((resource) => resource.kind === "eks.Addon");
    const dependencies = (association?.opts as { dependsOn: unknown[] }).dependsOn;
    expect(dependencies).toContain(policy?.resource);
    expect(dependencies).toContain(agent?.resource);
  });

  it("preserves legacy KMS credentials and PVC bootstrap when recovery storage is omitted", () => {
    provisionAwsKmsUnseal(
      "cac-1",
      {
        provider: "awskms",
        region: "ca-central-1",
        awsProvider: provider,
        kmsKeyId: "key-id",
      },
      {} as k8s.Provider
    );

    expect(state.resources.map((resource) => resource.kind)).toContain("iam.User");
    expect(state.resources.map((resource) => resource.kind)).toContain("iam.AccessKey");
    expect(state.resources.map((resource) => resource.kind)).toContain("kubernetes.Secret");
    expect(buildTestBootstrapScript(false)).toContain(
      'INIT_OUTPUT_FILE="/vault/data/.bootstrap-init-output.json"'
    );
  });

  it("uses no persistent root token and waits for a successful recovery-share write", () => {
    const script = buildTestBootstrapScript(true);
    expect(script).toContain("publish_recovery_shares()");
    expect(script).toContain('RECOVERY_DIR="/run/vault-recovery/transfer"');
    expect(script).toContain('chmod 2770 "$RECOVERY_DIR"');
    expect(script).toContain('"$RECOVERY_DIR/payload.json"');
    expect(script).toContain('"$RECOVERY_DIR/stored"');
    expect(script).toContain("vault token revoke");
    expect(script).toContain('INIT_OUTPUT_FILE="/vault/data/.bootstrap-init-output.json"');
    expect(script).toContain(
      "INIT_OUTPUT=$(vault operator init -recovery-shares=5 -recovery-threshold=3 -format=json)"
    );
    expect(script).not.toContain(
      'vault operator init -recovery-shares=5 -recovery-threshold=3 -format=json > "$INIT_OUTPUT_TMP_FILE"'
    );
    expect(script).not.toContain("vault login");
    expect(script).not.toContain('echo "$ROOT_TOKEN" > "$TOKEN_FILE"');
    expect(script).not.toContain("set -x");
    expect(() => execFileSync("/bin/sh", ["-n"], { input: script })).not.toThrow();
  });

  it("publishes legacy recovery shares without requiring a root token", () => {
    const script = buildTestBootstrapScript(true);
    const condition = script.match(/if \[[^\n]+publish_recovery_shares; fi/)?.[0];
    expect(condition).toBe('if [ -n "$RECOVERY_KEYS" ]; then publish_recovery_shares; fi');
    if (!condition) throw new Error("Recovery-share publication guard was not generated");
    expect(script.indexOf(condition)).toBeLessThan(script.indexOf('rm -f "$LEGACY_RECOVERY_FILE"'));

    const called = execFileSync(
      "/bin/sh",
      ["-c", `publish_recovery_shares() { printf called; }\n${condition}`],
      { env: { ...process.env, ROOT_TOKEN: "", RECOVERY_KEYS: "legacy-share" }, encoding: "utf8" }
    );
    expect(called).toBe("called");
  });

  it("parses Vault init arrays formatted across multiple JSON lines", () => {
    const script = buildTestBootstrapScript(true);
    const start = script.indexOf("json_array() {");
    const end = script.indexOf("\n}", start) + 2;
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const jsonArrayFunction = script.slice(start, end);
    const initOutput = JSON.stringify(
      {
        recovery_keys_b64: ["Zmlyc3Q=", "c2Vjb25k=", "dGhpcmQ="],
        root_token: "sensitive-token",
      },
      null,
      2
    );
    const parsed = execFileSync(
      "/bin/sh",
      ["-c", `${jsonArrayFunction}\njson_array "$INIT_OUTPUT" recovery_keys_b64`],
      { env: { ...process.env, INIT_OUTPUT: initOutput }, encoding: "utf8" }
    ).trim();
    expect(parsed).toBe("Zmlyc3Q=,c2Vjb25k=,dGhpcmQ=");
  });

  it("serializes recovery shares as a valid JSON array", () => {
    const script = buildTestBootstrapScript(true);
    const start = script.indexOf("  KEY_VALUES=");
    const end = script.indexOf("\n  REQUEST_TOKEN=", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);

    const directory = mkdtempSync(join(tmpdir(), "nimbus-vault-recovery-"));
    try {
      execFileSync(
        "/bin/sh",
        ["-c", `${script.slice(start, end)}\ncat "$RECOVERY_DIR/payload.json"`],
        {
          env: {
            ...process.env,
            RECOVERY_KEYS: "Zmlyc3Q=,c2Vjb25k=,dGhpcmQ=",
            RECOVERY_DIR: directory,
          },
        }
      );
      const payload = JSON.parse(readFileSync(join(directory, "payload.json"), "utf8")) as {
        recoveryKeysB64: string[];
      };
      expect(payload.recoveryKeysB64).toEqual(["Zmlyc3Q=", "c2Vjb25k=", "dGhpcmQ="]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
