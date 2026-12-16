import { describe, expect, it } from "vitest";
import type { IEmailTransport } from "../../src/email/interfaces.js";
import { buildAlertmanagerConfig } from "../../src/observability/alerts.js";

const transport = {
  name: "smtp",
  provider: "smtp" as const,
  fromAddress: "alerts@reyem.tech",
  host: "smtp.reyem.tech",
  port: 587,
  username: "alerts",
  secretName: "smtp-secret",
  nativeResource: {},
} as unknown as IEmailTransport;

describe("Alertmanager email templates", () => {
  const emailConfig = (config: Record<string, unknown>): Record<string, unknown> => {
    const configValue = config.config as {
      receivers: Array<{ name: string; email_configs?: Array<Record<string, unknown>> }>;
    };
    return configValue.receivers.find((receiver) => receiver.name === "email-critical")
      ?.email_configs?.[0] as Record<string, unknown>;
  };

  it("uses Reyem Tech branded defaults with the requested alert details", () => {
    const config = buildAlertmanagerConfig({ email: { to: "ops@reyem.tech", transport } });
    const email = emailConfig(config);
    const subject = (email.headers as { subject: string }).subject;
    const html = email.html as string;
    const text = email.text as string;

    expect(subject).toContain("{{ len .Alerts }}");
    expect(subject).toContain("Reyem Tech");
    expect(html).toContain("#0C2333");
    expect(html).toContain("#00BC7D");
    expect(html).toContain("#ECF0F1");
    expect(html).toContain("FIRING");
    expect(html).toContain("RESOLVED");
    expect(html).toContain("{{ .Status | toUpper }}");
    expect(html).toContain("{{ len .Alerts }}");
    expect(html).toContain(".Labels.pod");
    expect(html).toContain(".Labels.deployment");
    expect(html).toContain(".Labels.node");
    expect(html).toContain(".Annotations.description");
    expect(html).toContain(".StartsAt");
    expect(html).toContain(".Annotations.runbook_url");
    expect(html).not.toContain("range .Labels");
    expect(text).toContain("REYEM TECH");
    expect(text).toContain(".Annotations.summary");
    expect(text).toContain(".Annotations.description");
    expect(text).toContain(".Annotations.runbook_url");
    expect(email.send_resolved).toBe(true);
    expect(email).toMatchObject({
      to: "ops@reyem.tech",
      from: transport.fromAddress,
      smarthost: `${transport.host}:${transport.port}`,
      auth_username: transport.username,
      auth_password_file: "/etc/alertmanager/secrets/smtp-secret/password",
      require_tls: true,
    });
  });

  it("preserves caller overrides and fills omitted fields with defaults", () => {
    const config = buildAlertmanagerConfig({
      email: {
        to: "ops@reyem.tech",
        transport,
        subject: "Custom subject",
        html: "<b>Custom HTML</b>",
      },
    });
    const email = emailConfig(config);

    expect(email.headers).toEqual({ subject: "Custom subject" });
    expect(email.html).toBe("<b>Custom HTML</b>");
    expect(email.text).toContain("REYEM TECH");
  });

  it("preserves all explicit caller template values", () => {
    const email = emailConfig(
      buildAlertmanagerConfig({
        email: {
          to: "ops@reyem.tech",
          transport,
          subject: "Custom subject",
          html: "<b>Custom HTML</b>",
          text: "Custom plain text",
        },
      })
    );

    expect(email.headers).toEqual({ subject: "Custom subject" });
    expect(email.html).toBe("<b>Custom HTML</b>");
    expect(email.text).toBe("Custom plain text");
  });

  it("keeps Slack receiver configuration unchanged when email templates are set", () => {
    const config = buildAlertmanagerConfig({
      email: {
        to: "ops@reyem.tech",
        transport,
        subject: "Custom",
        html: "<b>Custom</b>",
        text: "Custom",
      },
      slack: { webhookUrlSecret: "slack-secret", channel: "#alerts" },
    });
    const receivers = (
      config.config as {
        receivers: Array<{ name: string; slack_configs?: Array<Record<string, unknown>> }>;
      }
    ).receivers;

    expect(
      receivers.find((receiver) => receiver.name === "slack-critical")?.slack_configs?.[0]
    ).toEqual({
      api_url_file: "/etc/alertmanager/secrets/slack-secret/webhook-url",
      channel: "#alerts",
      username: "Nimbus Alerts",
      send_resolved: true,
      icon_emoji: ":warning:",
      color: "danger",
      title: "[CRITICAL] {{ .GroupLabels.alertname }}",
      text: "{{ range .Alerts }}{{ .Annotations.summary }}\n{{ end }}",
    });
  });
});
