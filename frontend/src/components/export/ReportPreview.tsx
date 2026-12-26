import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { Report } from "./report";
import { blocks, duration, filename, sectionNames, staleWarning } from "./report";
import reportStyle from "./report.css?inline";

// A separate print document keeps the workspace, hidden tabs and dialogs out of the PDF.
export default function ReportPreview({ report, onReady }: {
  report: Report; onReady: (frame: HTMLIFrameElement | null) => void;
}) {
  const [doc, setDoc] = useState<Document | null>(null);
  const attach = useCallback((frame: HTMLIFrameElement | null) => {
    const page = frame?.contentDocument;
    if (page) {
      page.documentElement.lang = document.documentElement.lang || "en";
      const style = page.createElement("style");
      style.textContent = reportStyle;
      page.head.replaceChildren(style);
      setDoc(page);
    }
    onReady(frame);
  }, [onReady]);
  const title = filename(report, "pdf").slice(0, -4);
  useEffect(() => {
    if (doc) doc.title = title;
  }, [doc, title]);
  const groups = useMemo(() => blocks(report), [report]);
  return <>
    <iframe title="Meeting report preview" className="vox-report-preview" ref={attach} />
    {doc && createPortal(<>
      <main>
        <header>
          <div className="brand"><span>VOX</span> Meeting report</div>
          <h1 dir="auto">{report.title}</h1>
          <div className="meta">
            <span>{report.dateLabel}</span>
            {duration(report) && <span>Duration {duration(report)}</span>}
            {!!report.tasks?.length && <span>{report.tasks.filter(t => !t.completed).length} open tasks</span>}
          </div>
          {report.stale && <p className="warning">{staleWarning}</p>}
        </header>
        {groups.map(({ key, items }, index) => (
          <section key={key} className={key === "transcript" && index > 0 ? "appendix" : key}>
            <h2><span>{String(index + 1).padStart(2, "0")}</span>{sectionNames[key]}</h2>
            {items.map((item, n) => (
              <article key={n}>
                {item.done !== undefined && <small className={item.done ? "done" : "pending"}>
                  {item.done ? "Completed" : "Pending"}
                </small>}
                {item.title && <h3 dir="auto">{item.title}</h3>}
                <p dir="auto">{item.text}</p>
                {item.detail && <p className="detail" dir="auto">{item.detail}</p>}
              </article>
            ))}
          </section>
        ))}
      </main>
    </>, doc.body)}
  </>;
}
