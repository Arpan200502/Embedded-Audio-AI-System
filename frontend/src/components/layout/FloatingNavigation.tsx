import { useState } from "react";
import { motion } from "motion/react";
import {
  AudioLines,
  ChevronDown,
  History,
  Library,
  Mic,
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

  const meetingFilter =
    location.search.includes("Uploads")
      ? "Uploads"
      : location.search.includes("Interrupted")
        ? "Interrupted"
        : "All meetings";

  function navigateSafely(destination: string) {
    if (location.pathname === "/record") {
      return;
    }
    navigate(destination);
  }

  return (
    <>
      <motion.nav
        className="vox-floating-nav"
        aria-label="Primary navigation"
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      >
        <Link
          to="/"
          className="vox-floating-brand"
          aria-label="Vox meetings"
          onClick={(event) => {
            if (location.pathname === "/record") {
              event.preventDefault();
              navigate("/");
            }
          }}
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
          <motion.div
            className="vox-meetings-popover"
            initial={{ opacity: 0, scale: 0.98, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          >
            <button
              type="button"
              data-active={meetingFilter === "All meetings"}
              onClick={() => navigateSafely("/")}
            >
              <Library size={16} strokeWidth={1.75} aria-hidden="true" />
              All meetings
            </button>
            <button
              type="button"
              data-active={meetingFilter === "Uploads"}
              onClick={() => navigateSafely("/?filter=Uploads")}
            >
              <Upload size={16} strokeWidth={1.75} aria-hidden="true" />
              Uploads
            </button>
            <button
              type="button"
              data-active={meetingFilter === "Interrupted"}
              onClick={() => navigateSafely("/?filter=Interrupted")}
            >
              <History size={16} strokeWidth={1.75} aria-hidden="true" />
              Interrupted
            </button>
          </motion.div>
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
          onClick={() => navigateSafely("/")}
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
      </motion.nav>

      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />
    </>
  );
}
