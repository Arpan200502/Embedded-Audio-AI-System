import { useState } from "react";

import {
  AudioLines,
  ChevronDown,
  History,
  Library,
  Mic,
  Pin,
  Radio,
  Search,
  Settings2,
  Upload,
} from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import SettingsDialog from "../settings/SettingsDialog";

export default function FloatingNavigation() {
  const navigate = useNavigate();
  const location = useLocation();
  const [settingsOpen, setSettingsOpen] = useState(false);

  const params = new URLSearchParams(location.search);
  const legacyFilter = params.get("filter");
  const requestedView = params.get("view");
  const activeView =
    requestedView && ["all", "recordings", "uploads", "interrupted", "pinned"].includes(requestedView)
      ? requestedView
      : (legacyFilter === "Uploads" ? "uploads" :
      legacyFilter === "Interrupted" ? "interrupted" :
        legacyFilter === "Recordings" ? "recordings" : "all");

  function navigateSafely(destination: string) {
    navigate(destination);
  }

  function focusMeetingSearch() {
    const searchParams = location.pathname === "/"
      ? new URLSearchParams(location.search)
      : new URLSearchParams();
    searchParams.set("focus", "search");
    navigateSafely(`/?${searchParams.toString()}`);
  }

  return (
    <>
      <nav className="vox-floating-nav" aria-label="Primary navigation">
        <Link
          to="/"
          className="vox-floating-brand"
          aria-label="Vox meetings"
        >
          <AudioLines size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>Vox</span>
        </Link>

        <span className="vox-floating-divider" aria-hidden="true" />

        <details className="vox-meetings-menu">
          <summary>
            <Library size={17} strokeWidth={1.75} aria-hidden="true" />
            <span>Meetings</span>
            <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" />
          </summary>
          <div className="vox-meetings-popover">
            <button
              type="button"
              data-active={activeView === "all"}
              onClick={() => navigateSafely("/?view=all")}
            >
              <Library size={16} strokeWidth={1.75} aria-hidden="true" />
              All meetings
            </button>
            <button
              type="button"
              data-active={activeView === "recordings"}
              onClick={() => navigateSafely("/?view=recordings")}
            >
              <Radio size={16} strokeWidth={1.75} aria-hidden="true" />
              Recordings
            </button>
            <button
              type="button"
              data-active={activeView === "uploads"}
              onClick={() => navigateSafely("/?view=uploads")}
            >
              <Upload size={16} strokeWidth={1.75} aria-hidden="true" />
              Uploads
            </button>
            <button
              type="button"
              data-active={activeView === "interrupted"}
              onClick={() => navigateSafely("/?view=interrupted")}
            >
              <History size={16} strokeWidth={1.75} aria-hidden="true" />
              Interrupted
            </button>
            <button
              type="button"
              data-active={activeView === "pinned"}
              onClick={() => navigateSafely("/?view=pinned")}
            >
              <Pin size={16} strokeWidth={1.75} aria-hidden="true" />
              Pinned
            </button>
          </div>
        </details>

        <Link
          to="/record"
          className="vox-floating-icon-button"
          aria-label="New recording"
          title="New recording"
        >
          <Mic size={17} strokeWidth={1.75} aria-hidden="true" />
        </Link>

        <button
          type="button"
          className="vox-floating-icon-button"
          aria-label="Search meetings"
          title="Search meetings"
          onClick={focusMeetingSearch}
        >
          <Search size={17} strokeWidth={1.75} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="vox-floating-icon-button"
          aria-label="Open settings"
          title="Settings"
          onClick={() => setSettingsOpen(true)}
        >
          <Settings2 size={17} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </nav>

      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />
    </>
  );
}
