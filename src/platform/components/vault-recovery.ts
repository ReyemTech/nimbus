import * as aws from "@pulumi/aws";
import * as pulumi from "@pulumi/pulumi";
import type { ICluster } from "../../cluster";
import type { IAwsSecretsManagerVaultRecoveryStorage, IVaultConfig } from "../interfaces";

export interface IVaultRecoveryResources {
  readonly secret: aws.secretsmanager.Secret;
  readonly role: aws.iam.Role;
  readonly policy: aws.iam.RolePolicy;
  readonly association: aws.eks.PodIdentityAssociation;
  readonly podIdentityAgent?: pulumi.Resource;
  readonly dependsOn: pulumi.Resource[];
}

export function assertVaultRecoveryStorageSupported(
  config: Pick<IVaultConfig, "recoveryStorage" | "autoUnseal">,
  cluster?: ICluster
): void {
  if (!config.recoveryStorage) return;
  if (config.autoUnseal?.provider !== "awskms") {
    throw new Error("Vault recovery storage requires AWS KMS auto-unseal.");
  }
  if (cluster?.cloud.provider !== "aws" || !(cluster.nativeResource instanceof aws.eks.Cluster)) {
    throw new Error("Vault recovery storage requires an AWS EKS cluster.");
  }
  if (config.autoUnseal.region !== cluster.cloud.region) {
    throw new Error("Vault recovery storage AWS region must match the EKS cluster region.");
  }
}

export function createAwsVaultRecoveryResources(
  name: string,
  cluster: ICluster,
  config: IAwsSecretsManagerVaultRecoveryStorage,
  kmsKeyIds: pulumi.Input<string>[],
  awsProvider: pulumi.ProviderResource,
  existingPodIdentityAgent?: pulumi.Resource
): IVaultRecoveryResources {
  const eks = cluster.nativeResource as aws.eks.Cluster;
  const opts = { provider: awsProvider };
  const tags = cluster.awsResourceTags ?? { "managed-by": "nimbus" };
  const secret = new aws.secretsmanager.Secret(
    `${name}-vault-recovery-secret`,
    {
      name: config.secretName,
      description: `Vault recovery material for ${cluster.name}; value written by the Vault bootstrap pod`,
      recoveryWindowInDays: 30,
      tags,
    },
    opts
  );

  const role = new aws.iam.Role(
    `${name}-vault-recovery-role`,
    {
      assumeRolePolicy: pulumi
        .all([eks.arn, aws.getCallerIdentityOutput({}, opts).accountId])
        .apply(([clusterArn, accountId]) =>
          JSON.stringify({
            Version: "2012-10-17",
            Statement: [
              {
                Effect: "Allow",
                Principal: { Service: "pods.eks.amazonaws.com" },
                Action: ["sts:AssumeRole", "sts:TagSession"],
                Condition: {
                  StringEquals: { "aws:SourceAccount": accountId },
                  ArnEquals: { "aws:SourceArn": clusterArn },
                },
              },
            ],
          })
        ),
      tags,
    },
    opts
  );

  const kmsKeyArns = kmsKeyIds.map((keyId) => aws.kms.getKeyOutput({ keyId }, opts).arn);
  const policy = new aws.iam.RolePolicy(
    `${name}-vault-recovery-policy`,
    {
      role: role.id,
      policy: pulumi.all([secret.arn, ...kmsKeyArns]).apply(([secretArn, ...keyArns]) =>
        JSON.stringify({
          Version: "2012-10-17",
          Statement: [
            {
              Effect: "Allow",
              Action: ["secretsmanager:PutSecretValue"],
              Resource: secretArn,
            },
            {
              Effect: "Allow",
              Action: ["kms:Encrypt", "kms:Decrypt", "kms:DescribeKey"],
              Resource: keyArns,
            },
          ],
        })
      ),
    },
    opts
  );

  const podIdentityAgent =
    existingPodIdentityAgent ??
    cluster.providerResources?.podIdentityAgent ??
    (cluster.eksAddons?.includes("eks-pod-identity-agent")
      ? undefined
      : new aws.eks.Addon(
          `${name}-addon-eks-pod-identity-agent`,
          { clusterName: eks.name, addonName: "eks-pod-identity-agent", tags },
          { ...opts, dependsOn: [eks] }
        ));

  const associationDependencies: pulumi.Resource[] = [eks, policy];
  if (podIdentityAgent) associationDependencies.push(podIdentityAgent);
  const association = new aws.eks.PodIdentityAssociation(
    `${name}-vault-pod-identity`,
    {
      clusterName: eks.name,
      namespace: "vault",
      serviceAccount: "vault",
      roleArn: role.arn,
      tags,
    },
    { ...opts, dependsOn: associationDependencies }
  );

  return {
    secret,
    role,
    policy,
    association,
    podIdentityAgent,
    dependsOn: [secret, role, policy, ...(podIdentityAgent ? [podIdentityAgent] : []), association],
  };
}
