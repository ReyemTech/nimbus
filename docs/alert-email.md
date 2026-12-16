# Alertmanager email templates

`createObservabilityStack` provides Reyem Tech branded subject, HTML, and plain-text templates when an email receiver is configured. The inline HTML uses the official Brand Dark (`#0C2333`), Accent (`#00BC7D`), Body (`#34495E`), and Clouds (`#ECF0F1`) colors, with email-safe tables and system fonts. It uses no remote images, so client image blocking does not hide the content.

The defaults show notification status and grouped alert count, then a separate card or text section per alert with its own firing or resolved status, alert name, severity, summary, description, allowlisted namespace and workload labels, start time, and the `runbook_url` annotation. Per-alert status keeps mixed firing/resolved groups clear. Arbitrary label and annotation maps are not emitted. Missing fields are omitted. `send_resolved` remains enabled.

Set any of the optional Go template fields on `alerts.email` to override that default:

```ts
alerts: {
  email: {
    to: "ops@example.com",
    transport,
    subject: "[{{ .Status | toUpper }}] {{ .CommonLabels.alertname }}",
    html: "<h1>{{ .CommonLabels.alertname }}</h1>{{ .CommonAnnotations.summary }}",
    text: "{{ .Status }}: {{ .CommonLabels.alertname }} — {{ .CommonAnnotations.summary }}",
  },
}
```

Templates use Alertmanager's notification data. HTML content is rendered with Alertmanager's HTML template engine, which escapes interpolated values. Caller-supplied templates replace the corresponding default field only; other omitted fields retain the defaults. SMTP transport and Slack routing continue to use the existing configuration.

```typescript
import { createObservabilityStack } from "@reyemtech/nimbus";

createObservabilityStack("monitoring", {
  cluster,
  domain: "reyem.tech",
  prometheus: { enabled: true },
  alertmanager: { enabled: true },
  alerts: {
    email: {
      to: "ops@reyem.tech",
      transport,
      subject: "[{{ .Status | toUpper }}] {{ .CommonLabels.alertname }}",
      text: "{{ .Status | toUpper }}: {{ .CommonLabels.alertname }}",
    },
  },
});
```
