# Prometheus retention and PVC expansion

Nimbus exposes Prometheus Operator TSDB retention settings through
`IObservabilityStackConfig.prometheus`:

```ts
prometheus: {
  enabled: true,
  retention: "7d",
  retentionSize: "4GB",
  storageGb: 5,
}
```

`retentionSize` becomes Prometheus Operator `spec.retentionSize`; it limits the
TSDB data size and is independent of the PVC capacity. Leave headroom for
compaction and other filesystem use. For example, on a 5 GiB claim, a 4 GB cap
is a reasonable starting point; select a value appropriate to the workload.

Nimbus merges partial `values.prometheus` and `values.prometheus.prometheusSpec`
objects with its generated defaults. Custom values for unrelated chart fields
remain in effect. Explicit custom Prometheus settings remain in effect unless
the matching typed Nimbus option is set; `retention`, `retentionSize`, and an
explicit `storageGb` for a claim template then take precedence. Partial custom
claim-template values retain Nimbus's generated request and other missing
storage fields. If a partial custom Prometheus override omits `retention` and
the typed `retention` option is unset, the Helm chart default is preserved.
Custom non-PVC storage specifications, such as `storageSpec.emptyDir`, remain
unchanged. An explicitly empty `storageSpec: {}` also remains unchanged unless
`storageGb`, `storageTier`, or `storageResize` requests Nimbus-managed PVC
storage. The staged resize workflow requires a volume claim template.

For upgrade safety, if a caller supplies a custom `values.*.prometheus` override
without `prometheusSpec.storageSpec`, Nimbus preserves the prior chart storage
behavior instead of adding a new PVC template implicitly. Set `storageGb`
explicitly when Nimbus should manage a claim template in that configuration.
This avoids introducing an immutable StatefulSet claim template change during
an unrelated chart-values update. An explicit custom `values.prometheus.enabled`
also retains its existing precedence over the typed `prometheus.enabled` flag.

## Expanding existing Prometheus PVCs

Changing `storageGb` alone does not expand existing PVCs. The StatefulSet claim
template managed by Prometheus Operator is immutable, and storage expansion
requires the StorageClass to allow volume expansion. Nimbus cannot infer the
live PVC's previous size from Pulumi configuration, so use the explicit staged
workflow for an existing installation. Do not delete PVCs or use a cascading
StatefulSet deletion.

Before starting:

1. Confirm the target size is larger than every selected Prometheus PVC request.
2. Check every bound PVC's `storageClassName` and confirm that its StorageClass
   has `allowVolumeExpansion: true`:

   ```sh
   kubectl get pvc -n observability -o custom-columns=NAME:.metadata.name,CLASS:.spec.storageClassName,REQUEST:.spec.resources.requests.storage,CAPACITY:.status.capacity.storage
   kubectl get storageclass <class-name> -o jsonpath='{.allowVolumeExpansion}{"\n"}'
   ```

3. Identify the Prometheus PVC names and generated StatefulSet. Do not infer
   either name from the Nimbus stack name:

   ```sh
   kubectl get pvc -n observability
   kubectl get statefulset -n observability -l app.kubernetes.io/name=prometheus --show-labels
   ```

4. Set `storageGb` to the final target size for every stage. If the preflight
   above succeeds, set `allowVolumeExpansion: true` in stages that include PVC
   names. This is an explicit acknowledgement; Nimbus does not independently
   inspect the live StorageClass.

Apply these stages as separate Pulumi updates:

### 1. Pause and update the Prometheus claim template

```ts
prometheus: {
  enabled: true,
  storageGb: 10,
  storageResize: { phase: "prepare" },
}
```

This applies the target claim template and sets `Prometheus.spec.paused: true`.
The Prometheus Operator will not reconcile the generated StatefulSet while it
is paused.

### 2. Expand each existing PVC

```ts
prometheus: {
  enabled: true,
  storageGb: 10,
  storageResize: {
    phase: "expand",
    pvcNames: ["<prometheus-pvc-0>", "<prometheus-pvc-1>"],
    allowVolumeExpansion: true,
  },
}
```

Apply, then wait until each selected PVC reports the requested capacity:

```sh
kubectl get pvc -n observability <prometheus-pvc-0> <prometheus-pvc-1>
```

Do not continue while any claim is still resizing or reports an error.
Nimbus's PVC patch explicitly takes ownership of the storage request field so
server-side apply can update a claim originally created by the StatefulSet.

### 3. Orphan-delete the generated StatefulSet

Recheck that the selector returns the intended Prometheus StatefulSet. If it
returns more than one, stop and identify the correct object before deleting
anything. Use the exact name returned by the command:

```sh
kubectl get statefulset -n observability -l app.kubernetes.io/name=prometheus --show-labels
kubectl delete statefulset -n observability <prometheus-statefulset-name> --cascade=orphan
```

`--cascade=orphan` preserves the pods and PVCs while the Prometheus Operator
recreates the StatefulSet with the new claim template after reconciliation is
resumed. While the Prometheus CR is paused, the StatefulSet is expected to be
absent. Do not add `--force`, delete pods, or delete PVCs. Confirm it is absent
and the PVCs remain:

```sh
kubectl get statefulset -n observability <prometheus-statefulset-name>
kubectl get pvc -n observability <prometheus-pvc-0> <prometheus-pvc-1>
```

### 4. Resume reconciliation

```ts
prometheus: {
  enabled: true,
  storageGb: 10,
  storageResize: {
    phase: "resume",
    pvcNames: ["<prometheus-pvc-0>", "<prometheus-pvc-1>"],
    allowVolumeExpansion: true,
    statefulSetOrphanDeleted: true,
  },
}
```

Apply only after the StatefulSet has been orphan-deleted and the selected PVCs
report the new capacity. Set `statefulSetOrphanDeleted: true` only after this
manual action; Nimbus requires that explicit gate before it unpauses
Prometheus. The operator recreates the StatefulSet after reconciliation
resumes. Wait for it to return, then verify its claim template and pods:

```sh
kubectl get statefulset -n observability <prometheus-statefulset-name> -o yaml
kubectl get pods,pvc -n observability
```

Keep the `resume` configuration and PVC names in the stack configuration so
Pulumi continues to record the patch resources; changing only the phase to
`resume` does not resize a claim again.

For a later expansion, change `storageGb` to the new target and set
`storageResize.phase` to `prepare` while retaining the PVC names and
`allowVolumeExpansion: true`:

```ts
prometheus: {
  enabled: true,
  storageGb: 15,
  storageResize: {
    phase: "prepare",
    pvcNames: ["<prometheus-pvc-0>", "<prometheus-pvc-1>"],
    pvcStorageGb: 10,
    allowVolumeExpansion: true,
  },
}
```

Set `pvcStorageGb` to the previous claim size so Pulumi keeps the existing PVC
patch at its current value while the Prometheus resource is paused. In the
following `expand` and `resume` stages, omit `pvcStorageGb` so the patch changes
to the new `storageGb` target. Continue through the orphan-delete and resume as
above. Do not remove the `storageResize` block or its PVC names during an
update: deleting a Pulumi patch resource undoes its server-side-applied fields.

If a stage fails, leave Prometheus paused and inspect PVC conditions, the
Prometheus CR, and operator logs before proceeding. Do not try to roll back a
PVC to a smaller size; Kubernetes volume expansion is one-way. Once PVCs are
expanded, the safe recovery is to finish recreating the StatefulSet and resume
the operator.

## Pulumi ownership

Nimbus owns the Helm release and the explicit PVC patch resources. The
Prometheus Operator owns its generated StatefulSet. The one orphan-delete
command is an operator action between Pulumi updates because Pulumi does not
own that StatefulSet. The workflow never deletes or replaces PVCs and does not
apply itself to a cluster; each Pulumi update remains an ordinary caller-run
operation.

References: [Prometheus Operator storage guidance](https://prometheus-operator.dev/docs/platform/storage/),
[Kubernetes persistent volume expansion](https://kubernetes.io/docs/concepts/storage/persistent-volumes/),
and [Pulumi Kubernetes server-side apply](https://www.pulumi.com/dev/tutorials/managing-resources-with-server-side-apply/).
