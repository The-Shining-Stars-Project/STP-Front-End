import React from "react";
import Link from "next/link";
import { AlertCircle, AlertTriangle, Info, X } from "lucide-react";

type AlertItem = {
  /** Set when the alert can be dismissed. */
  key: string | null;
  severity: "danger" | "warning" | "info";
  txt: string;
  sub: string;
  act: string;
  href: string;
};

export default function AlertList({
  items,
  onDismiss,
  busy = false,
}: {
  items: AlertItem[];
  onDismiss?: (alert: { key: string; txt: string }) => void;
  /** One is being saved. The rest wait, because the list moves up when it goes. */
  busy?: boolean;
}) {
  return (
    <div>
      {items.map((a) => {
        const Icon = a.severity === "danger" ? AlertCircle : a.severity === "warning" ? AlertTriangle : Info;
        const severityClass = a.severity === "danger" ? "ico--danger" : a.severity === "warning" ? "ico--warning" : "ico--info";
        const { key } = a;
        return (
          <div
            className="alert-row"
            key={key ?? a.txt}
            aria-label={`${a.severity === "danger" ? "Urgent" : a.severity === "warning" ? "Warning" : "Info"}: ${a.txt}`}
          >
            <Icon className={`ico ${severityClass}`} aria-hidden="true" />
            <div className="body">
              <div className="txt">{a.txt}</div>
              <div className="sub">{a.sub}</div>
            </div>
            <Link className="act" href={a.href}>
              {a.act}
            </Link>
            {onDismiss && key && (
              <button type="button" className="dismiss" disabled={busy} onClick={() => onDismiss({ key, txt: a.txt })}
                aria-label={`Dismiss: ${a.txt}`} title="Dismiss for two weeks. Only you stop seeing it.">
                <X aria-hidden="true" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
