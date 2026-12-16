# Headlamp Argo CD delivery

Headlamp can opt into Argo CD with `headlamp: { enabled: true, version: "0.46.0", expose: false, delivery: { mode: "argocd", automated: true } }`. Bootstrap Argo CD in the same platform stack first. Omit `automated` to sync manually. This mode only supports chart 0.46.0; inspect and test another version before extending support. Raw chart values are rejected to keep credentials out of the Application. The Application appears under `providerResources.headlamp`, rather than the Helm `components.headlamp` output. It is created after the Argo Helm release, but its creation does not wait for sync or workload readiness. Expose the Service separately only after confirming it is synced and healthy.

For an existing Helm installation, do not simply switch the setting: Pulumi would uninstall its Helm release. Back up Pulumi state and Helm release metadata, record the existing chart version and values, and test migration in a disposable cluster. Detach the Helm release from Pulumi state without deleting its Kubernetes resources, then enable the Application with matching values and manually sync. Argo may report shared-resource conflicts; resolve ownership only after verifying the rendered resources and their names. The existing Helm release metadata becomes stale once Argo takes ownership. This procedure is not verified for production; retain direct Helm until rehearsed.

For rollback, stop Argo reconciliation and delete the Application without cascading deletion or pruning, then restore ownership to Helm and import the release into Pulumi state. Verify Helm's stored release and live resources agree before any upgrade. Rehearse this separately: deleting the Application or release with cascading deletion can remove the dashboard.

Tailscale has a separate staged Argo delivery setting; see [Tailscale Argo CD delivery](tailscale-argocd.md).

Chart reference: https://artifacthub.io/packages/helm/headlamp/headlamp/0.46.0

The downloaded 0.46.0 chart was searched for hooks, `lookup`, random functions and CRDs; none were found. Two local `helm template` renders matched byte-for-byte. The default chart renders an empty OIDC Secret. A limited live Argo sync was tested as described below.

A disposable OrbStack rehearsal used Nimbus's default chart values without plugins. After detaching the Helm release from Pulumi state, Argo synced the Application healthy; the Deployment UID stayed unchanged. Deleting the Application without cascading and importing the release into a separate Pulumi stack preserved the Deployment. Import with `skipAwait: true` also performed a Helm update; inspect the preview and reconcile Helm metadata before importing. The rehearsal used an isolated namespace and an explicitly named Helm release; set `delivery.releaseName` to the existing physical Helm release name before adopting it. Real workloads and plugin configurations remain unverified.

An earlier installation using chart defaults had different resource names. Those obsolete resources kept the Application OutOfSync until removed separately. Match values and names before migration, and investigate unexpected resources before deleting them.
