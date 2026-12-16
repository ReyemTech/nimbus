# Nimbus documentation

## Start here

- [README and quick start](../README.md)
- [API reference](api-reference.md)
- [Examples index](examples.md)

## Provider guides

- [AWS and EKS](providers/aws.md): EKS options, add-ons, autoscaling, cost tags, NAT, and CloudFront ALB/NLB VPC Origins.
- [Azure and AKS](providers/azure.md): AKS, networking, node pools, DNS, and Key Vault.
- [Rackspace Spot](providers/rackspace.md): managed and existing-cluster modes, and Pulumi state ownership.

## Guides

- [Kubernetes access and portable ServiceAccount kubeconfigs](guides/kubernetes-access.md)
- [Prometheus retention and PVC expansion](guides/prometheus-storage.md)
- [Alertmanager email templates](alert-email.md): Reyem Tech defaults and caller overrides.
- [Secrets](secrets.md)
- [BCDR runbook](bcdr-runbook.md)
- [Migration guide](migration-guide.md)
- [v3 migration](migrations/v3.md)
- [CNPG declarative databases](cnpg-declarative-databases.md)
- [Cache deployments](cache.md): Redis compatibility and in-cluster Valkey.
- [Utilities](utilities.md)

## Architecture

- [Component diagram](architecture/component-diagram.md)
- [Interfaces](architecture/interfaces.md)
