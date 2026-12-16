/**
 * Alerting module — PrometheusRule CRD helpers, Alertmanager config builder,
 * and global alert rules for cross-cutting concerns (PVC, certs).
 *
 * Per-instance alerts (CNPG, MariaDB, Neo4j, MinIO, Redis, Traefik) are
 * created by their respective module factories, not here.
 *
 * @module observability/alerts
 */

import * as k8s from "@pulumi/kubernetes";
import type * as pulumi from "@pulumi/pulumi";
import type { IAlertConfig } from "./interfaces";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A single Prometheus alert rule. */
export interface IPrometheusAlertRule {
  readonly alert: string;
  readonly expr: string;
  readonly for: string;
  readonly labels: Record<string, string>;
  readonly annotations: Record<string, string>;
}

/** A group of Prometheus alert rules. */
export interface IPrometheusRuleGroup {
  readonly name: string;
  readonly interval?: string;
  readonly rules: IPrometheusAlertRule[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Parse a human-readable duration to seconds for PromQL expressions.
 * Supports: "30s", "5m", "2h", "14d".
 */
export function parseDurationToSeconds(duration: string): number {
  const match = duration.match(/^(\d+)(s|m|h|d)$/);
  if (!match || !match[1] || !match[2]) throw new Error(`Invalid duration: ${duration}`);
  const value = parseInt(match[1], 10);
  switch (match[2]) {
    case "s":
      return value;
    case "m":
      return value * 60;
    case "h":
      return value * 3600;
    case "d":
      return value * 86400;
    default:
      throw new Error(`Unknown unit: ${match[2]}`);
  }
}

/**
 * Create a PrometheusRule CRD with the given alert groups.
 *
 * Used by both global rules (this module) and per-instance rules
 * (operator modules, cache, platform).
 */
export function createPrometheusRule(
  name: string,
  namespace: string,
  groups: IPrometheusRuleGroup[],
  provider: k8s.Provider,
  dependsOn: pulumi.Resource[]
): void {
  if (groups.length === 0) return;

  new k8s.apiextensions.CustomResource(
    `${name}-prometheus-rule`,
    {
      apiVersion: "monitoring.coreos.com/v1",
      kind: "PrometheusRule",
      metadata: {
        name,
        namespace,
        labels: {
          "app.kubernetes.io/managed-by": "nimbus",
          "prometheus.io/rule": "true",
        },
      },
      spec: { groups },
    },
    { provider, dependsOn }
  );
}

// ---------------------------------------------------------------------------
// Global alert rules (PVC + cert-manager)
// ---------------------------------------------------------------------------

/**
 * Create global PrometheusRule for cross-cutting alerts.
 * Called from createObservabilityStack() when alerts are configured.
 */
export function createGlobalAlertRules(
  name: string,
  namespace: string,
  provider: k8s.Provider,
  dependsOn: pulumi.Resource[]
): void {
  createPrometheusRule(
    `${name}-global-alerts`,
    namespace,
    [
      // PVC disk usage (all namespaces)
      {
        name: "nimbus.pvc",
        interval: "60s",
        rules: [
          {
            alert: "PvcDiskUsageCritical",
            expr: `(kubelet_volume_stats_used_bytes / kubelet_volume_stats_capacity_bytes) > 0.9`,
            for: "5m",
            labels: { severity: "critical" },
            annotations: {
              summary:
                "PVC {{ $labels.persistentvolumeclaim }} in {{ $labels.namespace }} is {{ $value | humanizePercentage }} full",
              description: "PVC disk usage exceeds 90%. Pod may crash if storage fills completely.",
            },
          },
          {
            alert: "PvcDiskUsageWarning",
            expr: `(kubelet_volume_stats_used_bytes / kubelet_volume_stats_capacity_bytes) > 0.75`,
            for: "10m",
            labels: { severity: "warning" },
            annotations: {
              summary:
                "PVC {{ $labels.persistentvolumeclaim }} in {{ $labels.namespace }} is {{ $value | humanizePercentage }} full",
              description: "PVC disk usage exceeds 75%. Plan capacity expansion.",
            },
          },
        ],
      },
      // Certificate expiry (cert-manager)
      {
        name: "nimbus.certmanager",
        rules: [
          {
            alert: "CertificateExpiryCritical",
            expr: `(certmanager_certificate_expiration_timestamp_seconds - time()) < ${parseDurationToSeconds("7d")}`,
            for: "1h",
            labels: { severity: "critical" },
            annotations: {
              summary:
                "Certificate {{ $labels.name }} in {{ $labels.namespace }} expires in less than 7 days",
              description: "cert-manager should auto-renew. This alert means renewal failed.",
            },
          },
        ],
      },
    ],
    provider,
    dependsOn
  );
}

// ---------------------------------------------------------------------------
// Alertmanager config builder
// ---------------------------------------------------------------------------

const DEFAULT_EMAIL_SUBJECT = `[{{ .Status | toUpper }} · {{ len .Alerts }}] {{ with .CommonLabels.alertname }}{{ . }}{{ else }}Cluster alerts{{ end }} — Reyem Tech`;

const DEFAULT_EMAIL_HTML = `<!doctype html>
<html>
  <body style="margin:0;background:#ECF0F1;color:#34495E;font-family:Arial,Helvetica,sans-serif">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#ECF0F1;padding:24px 12px">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:#ffffff;border-top:4px solid #00BC7D">
          <tr><td style="padding:24px 28px;background:#0C2333;color:#ffffff">
            <div style="font-size:20px;font-weight:bold;letter-spacing:.3px">Reyem Tech</div>
            <div style="padding-top:5px;font-size:13px;color:#ECF0F1">Infrastructure alert</div>
          </td></tr>
          <tr><td style="padding:22px 28px 10px">
            {{ if eq .Status "resolved" }}
            <div style="display:inline-block;padding:7px 10px;background:#E6F6EF;color:#087A52;font-size:13px;font-weight:bold">RESOLVED · {{ len .Alerts }} {{ if eq (len .Alerts) 1 }}alert{{ else }}alerts{{ end }}</div>
            {{ else }}
            <div style="display:inline-block;padding:7px 10px;background:#FDECEC;color:#A32626;font-size:13px;font-weight:bold">FIRING · {{ len .Alerts }} {{ if eq (len .Alerts) 1 }}alert{{ else }}alerts{{ end }}</div>
            {{ end }}
          </td></tr>
          {{ range .Alerts }}
          <tr><td style="padding:12px 28px">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #D8E0E5;border-radius:4px">
              <tr><td style="padding:18px 20px">
                <div style="font-size:17px;font-weight:bold;color:#0C2333">{{ .Labels.alertname }} <span style="font-size:12px;color:#34495E">· {{ .Labels.severity | toUpper }} · {{ .Status | toUpper }}</span></div>
                {{ with .Annotations.summary }}<p style="margin:12px 0 6px;font-size:15px;font-weight:bold;color:#0C2333">{{ . }}</p>{{ end }}
                {{ with .Annotations.description }}<p style="margin:6px 0 14px;line-height:1.5">{{ . }}</p>{{ end }}
                <table role="presentation" cellspacing="0" cellpadding="0" style="font-size:13px;line-height:1.7">
                  {{ with .Labels.namespace }}<tr><td style="padding-right:10px;color:#667784">Namespace</td><td>{{ . }}</td></tr>{{ end }}
                  {{ with .Labels.pod }}<tr><td style="padding-right:10px;color:#667784">Pod</td><td>{{ . }}</td></tr>{{ end }}
                  {{ with .Labels.deployment }}<tr><td style="padding-right:10px;color:#667784">Deployment</td><td>{{ . }}</td></tr>{{ end }}
                  {{ with .Labels.statefulset }}<tr><td style="padding-right:10px;color:#667784">StatefulSet</td><td>{{ . }}</td></tr>{{ end }}
                  {{ with .Labels.daemonset }}<tr><td style="padding-right:10px;color:#667784">DaemonSet</td><td>{{ . }}</td></tr>{{ end }}
                  {{ with .Labels.job }}<tr><td style="padding-right:10px;color:#667784">Job</td><td>{{ . }}</td></tr>{{ end }}
                  {{ with .Labels.node }}<tr><td style="padding-right:10px;color:#667784">Node</td><td>{{ . }}</td></tr>{{ end }}
                  <tr><td style="padding-right:10px;color:#667784">Started</td><td>{{ date "2006-01-02 15:04:05 MST" .StartsAt }}</td></tr>
                </table>
                {{ with .Annotations.runbook_url }}<p style="margin:14px 0 0"><a href="{{ . }}" style="color:#006E4A;font-weight:bold">View runbook</a></p>{{ end }}
              </td></tr>
            </table>
          </td></tr>
          {{ end }}
          <tr><td style="padding:18px 28px;background:#ECF0F1;font-size:12px;color:#526675">Reyem Tech · Monitoring</td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;

const DEFAULT_EMAIL_TEXT = `REYEM TECH — INFRASTRUCTURE ALERT
{{ .Status | toUpper }} · {{ len .Alerts }} {{ if eq (len .Alerts) 1 }}alert{{ else }}alerts{{ end }}

{{ range .Alerts }}{{ .Labels.alertname }} · {{ .Labels.severity | toUpper }} ({{ .Status | toUpper }})
{{ with .Annotations.summary }}{{ . }}
{{ end }}{{ with .Annotations.description }}{{ . }}
{{ end }}{{ with .Labels.namespace }}Namespace: {{ . }}
{{ end }}{{ with .Labels.pod }}Pod: {{ . }}
{{ end }}{{ with .Labels.deployment }}Deployment: {{ . }}
{{ end }}{{ with .Labels.statefulset }}StatefulSet: {{ . }}
{{ end }}{{ with .Labels.daemonset }}DaemonSet: {{ . }}
{{ end }}{{ with .Labels.job }}Job: {{ . }}
{{ end }}{{ with .Labels.node }}Node: {{ . }}
{{ end }}Started: {{ date "2006-01-02 15:04:05 MST" .StartsAt }}
{{ with .Annotations.runbook_url }}Runbook: {{ . }}
{{ end }}
{{ end }}`;

/**
 * Build Alertmanager Helm values for receivers and routes.
 *
 * Returns values to deep-merge into the kube-prometheus-stack
 * alertmanager section.
 */
export function buildAlertmanagerConfig(alertConfig: IAlertConfig): Record<string, unknown> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const receivers: any[] = [{ name: "null" }];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const routes: any[] = [];
  const secretNames: string[] = [];

  // Email receivers
  if (alertConfig.email) {
    const transport = alertConfig.email.transport;
    const to = Array.isArray(alertConfig.email.to)
      ? alertConfig.email.to.join(", ")
      : alertConfig.email.to;

    if (transport.secretName) {
      secretNames.push(transport.secretName);
    }

    const emailConfig = {
      to,
      from: transport.fromAddress,
      send_resolved: true,
      headers: { subject: alertConfig.email.subject ?? DEFAULT_EMAIL_SUBJECT },
      html: alertConfig.email.html ?? DEFAULT_EMAIL_HTML,
      text: alertConfig.email.text ?? DEFAULT_EMAIL_TEXT,
      smarthost: `${transport.host}:${transport.port}`,
      auth_username: transport.username,
      auth_password_file: transport.secretName
        ? `/etc/alertmanager/secrets/${transport.secretName}/password`
        : undefined,
      require_tls: true,
    };

    receivers.push({ name: "email-critical", email_configs: [emailConfig] });
    receivers.push({ name: "email-warning", email_configs: [emailConfig] });

    routes.push({
      receiver: "email-critical",
      matchers: ['severity="critical"'],
      group_wait: "10s",
      group_interval: "1m",
      repeat_interval: "1h",
      continue: !!alertConfig.slack,
    });
    routes.push({
      receiver: "email-warning",
      matchers: ['severity="warning"'],
      group_wait: "5m",
      group_interval: "10m",
      repeat_interval: "12h",
      continue: !!alertConfig.slack,
    });
  }

  // Slack receivers
  if (alertConfig.slack) {
    const webhookSecretName = alertConfig.slack.webhookUrlSecret;
    secretNames.push(webhookSecretName);

    const slackBase = {
      api_url_file: `/etc/alertmanager/secrets/${webhookSecretName}/webhook-url`,
      channel: alertConfig.slack.channel,
      username: alertConfig.slack.username ?? "Nimbus Alerts",
      send_resolved: true,
      icon_emoji: ":warning:",
    };

    receivers.push({
      name: "slack-critical",
      slack_configs: [
        {
          ...slackBase,
          color: "danger",
          title: `[CRITICAL] {{ .GroupLabels.alertname }}`,
          text: `{{ range .Alerts }}{{ .Annotations.summary }}\n{{ end }}`,
        },
      ],
    });
    receivers.push({
      name: "slack-warning",
      slack_configs: [
        {
          ...slackBase,
          color: "warning",
          title: `[WARNING] {{ .GroupLabels.alertname }}`,
          text: `{{ range .Alerts }}{{ .Annotations.summary }}\n{{ end }}`,
        },
      ],
    });

    routes.push({
      receiver: "slack-critical",
      matchers: ['severity="critical"'],
      group_wait: "10s",
      group_interval: "1m",
      repeat_interval: "1h",
    });
    routes.push({
      receiver: "slack-warning",
      matchers: ['severity="warning"'],
      group_wait: "5m",
      group_interval: "10m",
      repeat_interval: "12h",
    });
  }

  // Silenced routes — matched first, sent to null receiver.
  // These are alerts that fire on managed K8s but aren't actionable.
  const silencedRoutes = [
    {
      receiver: "null",
      matchers: ['alertname=~"KubeControllerManagerDown|KubeSchedulerDown|KubeProxyDown"'],
      continue: false,
    },
  ];

  return {
    config: {
      global: { resolve_timeout: "5m" },
      route: {
        receiver: "null",
        group_by: ["alertname", "namespace"],
        group_wait: "30s",
        group_interval: "5m",
        repeat_interval: "4h",
        routes: [...silencedRoutes, ...routes],
      },
      receivers,
    },
    alertmanagerSpec: {
      secrets: secretNames,
    },
  };
}
