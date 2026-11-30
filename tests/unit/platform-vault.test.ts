/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-extraneous-class */
import { afterEach, describe, expect, it, vi } from "vitest";

const resources: Array<{ kind: string; name: string; args: any }> = [];
const mockOutput = (value: unknown): any => ({
  value,
  apply: (fn: (value: unknown) => unknown) => {
    const result = fn(value);
    return result && typeof (result as any).apply === "function" ? result : mockOutput(result);
  },
});

vi.mock("@pulumi/pulumi", () => ({
  output: (value: unknown) => mockOutput(value),
  all: (values: any[]) => mockOutput(values.map((value) => value.value)),
  secret: (value: unknown) => ({ __secret: value }),
}));

vi.mock("@pulumi/aws", () => ({
  kms: {
    Key: class {
      keyId = mockOutput("cac-managed-key-id");
      arn = mockOutput("arn:aws:kms:ca-central-1:111111111111:key/cac-managed-key-id");
      constructor(name: string, args: any) {
        resources.push({ kind: "kms-key", name, args });
      }
    },
  },
  getCallerIdentityOutput: () => ({ accountId: mockOutput("467368615119") }),
  iam: {
    User: class {
      name: any;
      constructor(name: string, args: any) {
        resources.push({ kind: "iam-user", name, args });
        this.name = mockOutput(args.name);
      }
    },
    UserPolicy: class {
      constructor(name: string, args: any) {
        resources.push({ kind: "iam-policy", name, args });
      }
    },
    AccessKey: class {
      id = mockOutput("access-key-id");
      secret = mockOutput("access-key-secret");
      constructor(name: string, args: any) {
        resources.push({ kind: "iam-access-key", name, args });
      }
    },
  },
}));

vi.mock("@pulumi/kubernetes", () => ({
  core: {
    v1: {
      Secret: class {
        constructor(name: string, args: any) {
          resources.push({ kind: "k8s-secret", name, args });
        }
      },
      Namespace: class {},
    },
  },
  helm: {
    v3: {
      Release: class {
        status: any;
        constructor(name: string, args: any) {
          resources.push({ kind: "helm-release", name, args });
          this.status = mockOutput({ name: `${name}-generated` });
        }
      },
    },
  },
  policy: { v1: { PodDisruptionBudget: class {} } },
  rbac: { v1: { ClusterRoleBinding: class {}, Role: class {}, RoleBinding: class {} } },
}));

vi.mock("../../src/utils/ensure-namespace", () => ({ ensureNamespace: () => ({}) }));

import { deployVault } from "../../src/platform/components/vault";

const provider = {} as any;
const awsProvider = {} as any;

function run(autoUnseal: any) {
  return deployVault(
    "cac",
    { autoUnseal, bootstrap: false },
    "cac-1.reyem.tech",
    provider,
    "0.34.0"
  );
}

function recordedPolicy(): any {
  const resource = resources.find((item) => item.kind === "iam-policy");
  if (!resource) throw new Error("Vault KMS IAM policy was not registered");
  return JSON.parse(resource.args.policy.value);
}

afterEach(() => resources.splice(0));

describe("Vault AWS KMS auto-unseal", () => {
  it("retains the generated CAC key while using the external IAD key", () => {
    run({
      provider: "awskms",
      region: "us-east-1",
      awsProvider,
      kmsKeyId: "arn:aws:kms:us-east-1:222222222222:key/iad-source-key",
      retainManagedKeyForRollback: true,
    });

    expect(resources.find((item) => item.kind === "kms-key")?.name).toBe("cac-vault-unseal-key");
    const values = resources.find((item) => item.kind === "helm-release")?.args.values as any;
    expect(values.server.standalone.config.value).toContain('region     = "us-east-1"');
    expect(values.server.standalone.config.value).toContain("iad-source-key");
    expect(values.server.standalone.config.value).not.toContain("cac-managed-key-id");
    expect(recordedPolicy().Statement[0].Resource).toEqual([
      "arn:aws:kms:us-east-1:222222222222:key/iad-source-key",
      "arn:aws:kms:ca-central-1:111111111111:key/cac-managed-key-id",
    ]);
    expect(resources.map((item) => item.name)).toEqual(
      expect.arrayContaining([
        "cac-vault-unseal-user",
        "cac-vault-unseal-policy",
        "cac-vault-unseal-access-key",
        "cac-vault-unseal-creds",
      ])
    );
  });

  it("keeps legacy generated-key behavior when retention is omitted", () => {
    run({ provider: "awskms", region: "ca-central-1", awsProvider });

    expect(resources.find((item) => item.kind === "kms-key")?.name).toBe("cac-vault-unseal-key");
    expect(recordedPolicy().Statement[0].Resource).toEqual([
      "arn:aws:kms:ca-central-1:*:key/cac-managed-key-id",
    ]);
  });

  it("scopes an ID-only external key to the AWS provider account", () => {
    run({
      provider: "awskms",
      region: "us-east-1",
      awsProvider,
      kmsKeyId: "iad-source-key",
      retainManagedKeyForRollback: true,
    });

    expect(recordedPolicy().Statement[0].Resource).toEqual([
      "arn:aws:kms:us-east-1:467368615119:key/iad-source-key",
      "arn:aws:kms:ca-central-1:111111111111:key/cac-managed-key-id",
    ]);
  });

  it("keeps external-key behavior unchanged when retention is omitted", () => {
    run({
      provider: "awskms",
      region: "us-east-1",
      awsProvider,
      kmsKeyId: "arn:aws:kms:us-east-1:222222222222:key/iad-source-key",
    });

    expect(resources.some((item) => item.kind === "kms-key")).toBe(false);
    expect(recordedPolicy().Statement[0].Resource).toEqual([
      "arn:aws:kms:us-east-1:222222222222:key/iad-source-key",
    ]);
  });

  it("rejects retaining the managed key without an external active key", () => {
    expect(() =>
      run({
        provider: "awskms",
        region: "ca-central-1",
        awsProvider,
        retainManagedKeyForRollback: true,
      })
    ).toThrow(/requires an explicit kmsKeyId/);
    expect(resources).toHaveLength(0);
  });
});
