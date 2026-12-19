# Rackspace Spot removal migration

Nimbus no longer supports Rackspace Spot. This is a breaking major-version change: remove `cloud: "rackspace"`, `providerOptions.rackspace`, `createRackspaceSpotCluster`, and Rackspace-specific types from consumers before upgrading. AWS Spot support is unchanged.

Removing code does not remove resources from Pulumi state or safely transfer ownership. The existing IaC `projects/iad-1-deprecated` project is disabled and may still have tracked resources. Inspect its actual stack state and preview, back up state, and plan explicit resource retention, transfer, or destruction before changing that stack. Do not run an update merely to remove this provider. For an existing Kubernetes cluster, configure a Pulumi Kubernetes provider directly.
