import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Copy, Download, FileDown, Printer, Share2 } from "lucide-react";
import { getMeetingInsights, getMeetingTasks } from "../../api/intelligence";
import { Dialog } from "../ui/Dialog";
import { Button } from "../ui/UI";
import ReportPreview from "./ReportPreview";
import { buildReport, counts, download, filename, makeFile, sectionNames, sections, serialize, staleWarning } from "./report";
import type { Format, Section, Source } from "./report";
import "./export.css";

const formats: { key: Format; label: string }[] = [
  { key: "pdf", label: "PDF" }, { key: "txt", label: "Text" },
  { key: "md", label: "Markdown" }, { key: "json", label: "JSON" }, { key: "csv", label: "CSV" },
];

type Props = Pick<Source, "meeting" | "transcript">;

export default function MeetingExport(props: Props) {
  const [open, setOpen] = useState(false);
  return <>
    <Button size="small" onClick={() => setOpen(true)} aria-haspopup="dialog">
      <FileDown size={15} aria-hidden /> Export
    </Button>
    {open && <ExportDialog {...props} close={() => setOpen(false)} />}
  </>;
}

function ExportDialog({ meeting, transcript, close }: Props & { close: () => void }) {
  const id = meeting.id;
  const insights = useQuery({ queryKey: ["insights", id], queryFn: () => getMeetingInsights(id), retry: false });
  const tasks = useQuery({ queryKey: ["tasks", id], queryFn: () => getMeetingTasks(id), retry: false });
  const [format, setFormat] = useState<Format>("pdf");
  const [choices, setChoices] = useState<Section[] | null>(null);
  const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const source = useMemo(() => ({ meeting, transcript, insights: insights.data, tasks: tasks.data }),
    [meeting, transcript, insights.data, tasks.data]);
  const { sizes, available, notes, selected, report } = useMemo(() => {
    const sizes = counts(source);
    const available = sections.filter(key => sizes[key] > 0);
    const notes = available.filter(key => key !== "transcript");
    // A failed notes refresh must never silently add the full transcript.
    const selected: Section[] = format === "csv" ? available.filter(key => key === "tasks") :
      (choices ?? notes).filter(key => sizes[key] > 0);
    return { sizes, available, notes, selected, report: buildReport(source, selected) };
  }, [source, format, choices]);
  const waiting = tasks.isFetching || (format !== "csv" && insights.isFetching);
  const disabled = busy || waiting || !selected.length;
  const canShare = format !== "pdf" && typeof navigator.share === "function" && typeof navigator.canShare === "function";
  const failed = tasks.isError || (format !== "csv" && insights.isError);

  function reset() {
    setMessage("");
    setError("");
  }
  async function run(action: "copy" | "save" | "share") {
    if (disabled) return;
    reset();
    setBusy(true);
    try {
      if (action === "copy") {
        await navigator.clipboard.writeText(serialize(report, format === "pdf" ? "txt" : format));
        setMessage(format === "pdf" ? "Selected notes copied as text." : "Copied to clipboard.");
      } else if (format === "pdf") {
        if (!frame?.contentWindow || !frame.contentDocument?.querySelector("main")) {
          throw new Error("Preview unavailable");
        }
        frame.contentWindow.focus();
        frame.contentWindow.print();
        setMessage("Choose Save as PDF in the print dialog to keep a copy.");
      } else {
        const file = makeFile(report, format);
        if (action === "share") {
          if (!navigator.canShare({ files: [file] })) {
            setError("File sharing is unavailable for this format. Download the file to share it.");
            return;
          }
          await navigator.share({ files: [file], title: report.title });
          setMessage("File handed to the share menu.");
        } else {
          download(file);
          setMessage("Download started.");
        }
      }
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === "AbortError") return;
      setError(action === "copy" ? "Could not copy. Check clipboard access." :
        action === "share" ? "Could not share this file. Try downloading it." :
        format === "pdf" ? "Could not open print preview. Try again." : "Could not start the download.");
    } finally {
      setBusy(false);
    }
  }

  return <Dialog open title="Export meeting" className="vox-export" onClose={() => { if (!busy) close(); }}>
    <div className="vx-export-body">
      <div className="vx-export-name">{filename(report, format)}</div>
      <div className="vx-formats" role="group" aria-label="File format">
        {formats.map(item => <button key={item.key} type="button" disabled={busy}
          aria-pressed={item.key === format} onClick={() => { reset(); setFormat(item.key); }}>
          {item.label}
        </button>)}
      </div>
      {waiting && <p role="status">Refreshing meeting data…</p>}
      {failed && <div className="vx-export-warning" role="alert">
        Could not refresh {tasks.isError ? "tasks" : "notes"}. Only available data is shown.
        <Button size="small" onClick={() => {
          if (tasks.isError) void tasks.refetch();
          if (insights.isError) void insights.refetch();
        }}>Retry</Button>
      </div>}
      {format === "csv" ? <p>{sizes.tasks ?
        "All " + sizes.tasks + " meeting tasks, including owners, deadlines, priorities and completion status." :
        "No saved tasks to export as CSV."}</p> :
        <fieldset disabled={busy || waiting}>
          <legend>Include in report</legend>
          <div className="vx-sections">
            {sections.map(key => <label key={key}>
              <input type="checkbox" className="vox-checkbox" disabled={!sizes[key]} checked={selected.includes(key)}
                onChange={event => {
                  reset();
                  setChoices(event.target.checked ? [...selected, key] : selected.filter(value => value !== key));
                }} />
              <span>{sectionNames[key]}</span>
              <small>{sizes[key] || "—"}</small>
            </label>)}
          </div>
          <div className="vx-presets">
            <button type="button" disabled={!notes.length} onClick={() => { reset(); setChoices(notes); }}>Notes only</button>
            <button type="button" onClick={() => { reset(); setChoices(available); }}>Select all</button>
            <button type="button" onClick={() => { reset(); setChoices([]); }}>Clear</button>
          </div>
        </fieldset>}
      {format !== "csv" && !waiting && !selected.length && <p>{available.length ?
        "Select at least one available section." : "No saved content is available for this meeting."}</p>}
      {report.stale && <p className="vx-export-warning">{staleWarning}</p>}
      {selected.includes("transcript") && <p>Includes the full corrected transcript across all speakers.</p>}
      {format === "pdf" && !!selected.length && <>
        <p>Choose <strong>Save as PDF</strong> in the print dialog. Turn off browser headers and footers for a clean report.</p>
        <ReportPreview report={report} onReady={setFrame} />
      </>}
    </div>
    <footer>
      {error && <p role="alert" className="vox-form-error">{error}</p>}
      {message && <p role="status"><Check size={14} aria-hidden />{message}</p>}
      <div className="vx-export-actions">
        <Button size="small" disabled={disabled} onClick={() => void run("copy")}>
          <Copy size={14} aria-hidden />{format === "pdf" ? "Copy notes" : "Copy"}
        </Button>
        {canShare && <Button size="small" disabled={disabled} onClick={() => void run("share")}>
          <Share2 size={14} aria-hidden />Share
        </Button>}
        <Button size="small" variant="primary" disabled={disabled || (format === "pdf" && !frame)}
          onClick={() => void run("save")}>
          {format === "pdf" ? <><Printer size={15} aria-hidden />Save as PDF</> :
            <><Download size={15} aria-hidden />Download {format.toUpperCase()}</>}
        </Button>
      </div>
    </footer>
  </Dialog>;
}
