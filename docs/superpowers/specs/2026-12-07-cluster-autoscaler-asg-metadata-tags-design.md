# Cluster Autoscaler ASG Metadata Tags

## Intent

Allow Cluster Autoscaler to model zero-sized Nimbus-managed EKS pools using the same Kubernetes labels and taints Nimbus applies to their nodes. This lets CA match pending pods to the right managed node group before any EC2 instances exist.

## Goals

- Mirror effective NodeGroup labels and configured taints onto the backing Auto Scaling Group for each Cluster Autoscaler-managed EKS pool.
- Use the canonical `k8s.io/cluster-autoscaler/node-template/label/<key>` and `.../taint/<key>` ASG tag keys, with label values and `<taint value>:<effect>` values.
- Set `propagateAtLaunch: false` for metadata tags and preserve existing discovery and ownership tags.
- Keep fixed-capacity and Karpenter pools out of this metadata-tag path.
- Validate tag-key lengths and the known Nimbus tag count before registering resources.
- Reject CA-managed pools that declare duplicate taint keys because one ASG tag can represent only one value/effect for each taint key.

## Non-goals

- No new public configuration option; tags are generated from the existing pool configuration.
- No changes to IAC, live AWS resources, node group scaling configuration, node labels, taints, or autoscaler ownership.
- No propagation of these metadata tags to EC2 instances.

## Approaches

1. **ASG tag resources (selected):** Create `aws.autoscaling.Tag` resources for the backing ASG, matching Nimbus's existing pattern for Cluster Autoscaler discovery and ownership tags. This is the data source CA reads while simulating scale-from-zero behavior.
2. **EKS NodeGroup tags:** Not selected because AWS states managed NodeGroup tags do not propagate to the backing ASG.
3. **Launch-template or instance tags:** Not selected because CA must inspect the ASG before instances exist.

## Design

For each pool with `scaling.mode === "cluster-autoscaler"`, derive labels through the same helper Nimbus uses for the EKS NodeGroup: caller-provided labels plus the reserved `nimbus.dev/node-pool=<pool name>` label when controller placement is enabled. For each effective label, create a tag whose key is `k8s.io/cluster-autoscaler/node-template/label/<label key>` and whose value is the label value. For each configured taint, use key `k8s.io/cluster-autoscaler/node-template/taint/<taint key>` and value `<taint value>:<effect>`. Reject duplicate taint keys on CA-managed pools rather than allowing conflicting duplicate ASG tags or silently dropping a taint. All metadata tags use `propagateAtLaunch: false` and depend on their EKS NodeGroup.

AWS Auto Scaling tag keys are limited to 128 characters and values to 256. Generated label/taint values fit Kubernetes value limits, but a long Kubernetes key can exceed the AWS key limit after adding Nimbus's prefix; reject such metadata before registering AWS resources with an error naming the offending pool/key.

Each Auto Scaling group can hold 50 tags. Reject a pool before resource registration when its node-template tags, Nimbus cluster ownership tag, and Cluster Autoscaler discovery tag already exceed that limit. EKS and other ASG tags consume the remaining quota.

The mixed example uses Arm instances in both managed pools with `nodeGroupAmiType: "AL2023_ARM_64_STANDARD"`. Nimbus applies that AMI option to every managed pool in the cluster. Karpenter instance choices continue to come from its pool configuration.

## Constraints

- Preserve current Cluster Autoscaler discovery and Nimbus ownership tags.
- Only CA-managed EKS pools receive node-template metadata tags.
- Keep non-CA pool capacity and metadata behavior unchanged.
- The feature remains fully Pulumi-managed and preview-visible.

## Verification

Use Pulumi mocks to inspect the generated resource graph for a min-zero CA-managed pool with `reyem.tech/node-pool=arm64-medium`, `nimbus.dev/node-pool=arm64-medium`, and `dedicated=burst:NoSchedule`. Assert all expected tag keys/values, `propagateAtLaunch: false`, the backing ASG name output, and dependency on the EKS NodeGroup. Also verify unrelated pool kinds are not tagged and invalid generated tag keys and a known count of 51 tags fail before any resource registration.

## References

- AWS Cluster Autoscaler scale-from-zero guidance: <https://docs.aws.amazon.com/eks/latest/best-practices/cas.html#scaling-from-0>
- EKS managed node group tag behavior: <https://docs.aws.amazon.com/eks/latest/userguide/create-managed-node-group.html>
- AWS Auto Scaling tag limits: <https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-tagging.html>
- Amazon EKS-optimized Arm AMIs. <https://docs.aws.amazon.com/eks/latest/userguide/eks-optimized-ami.html>
