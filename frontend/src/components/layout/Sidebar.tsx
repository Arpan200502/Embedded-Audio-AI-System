import { motion } from "motion/react";
import { useEffect } from "react";
import {
  AudioLines,
  ChevronLeft,
  FileAudio,
  History,
  Library,
  Plus,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { IconButton } from "../ui/UI";

interface SidebarProps {
  filter: string;
  onFilter: (value: string) => void;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  mobileOpen: boolean;
  onMobileClose: () => void;
}

const navigation = [
  { name: "All meetings", icon: Library },
  { name: "Uploads", icon: FileAudio },
  { name: "Interrupted", icon: History },
] as const;

function SidebarContent({
  filter,
  onFilter,
  collapsed,
  onCollapsedChange,
  mobile,
  onMobileClose,
}: SidebarProps & { mobile?: boolean }) {
  return (
    <>
      <div className="vox-sidebar-top">
        <Link
          to="/"
          className="vox-brand"
          aria-label="Vox meetings"
          onClick={mobile ? onMobileClose : undefined}
        >
          <span className="vox-brand-mark" aria-hidden="true">
            <AudioLines size={23} strokeWidth={1.75} />
          </span>
          <span className="vox-brand-name">Vox</span>
        </Link>

        {mobile ? (
          <IconButton label="Close navigation" onClick={onMobileClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        ) : (
          <IconButton
            label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => onCollapsedChange(!collapsed)}
          >
            <ChevronLeft
              size={17}
              aria-hidden="true"
              style={{ transform: collapsed ? "rotate(180deg)" : undefined }}
            />
          </IconButton>
        )}
      </div>

      <Link
        to="/record"
        className="vox-button vox-button-primary vox-button-medium vox-sidebar-primary"
        onClick={mobile ? onMobileClose : undefined}
      >
        <Plus size={20} strokeWidth={1.75} aria-hidden="true" />
        <span className="vox-primary-label">New recording</span>
      </Link>

      <p className="vox-nav-heading">Workspace</p>

      <nav className="vox-nav" aria-label="Meeting navigation">
        {navigation.map((item) => {
          const Icon = item.icon;
          const active = filter === item.name;

          return (
            <motion.button
              key={item.name}
              type="button"
              onClick={() => {
                onFilter(item.name);
                if (mobile) {
                  onMobileClose();
                }
              }}
              aria-pressed={active}
              className="vox-nav-button"
              data-active={active}
              whileTap={{ scale: 0.98 }}
            >
              {active && (
                <motion.span
                  layoutId="vox-sidebar-active"
                  className="vox-nav-active"
                  transition={{ type: "spring", stiffness: 380, damping: 32, mass: 0.8 }}
                />
              )}
              <Icon size={19} strokeWidth={1.75} aria-hidden="true" />
              <span className="vox-sidebar-label">{item.name}</span>
            </motion.button>
          );
        })}
      </nav>
    </>
  );
}

export default function Sidebar(props: SidebarProps) {
  useEffect(() => {
    if (!props.mobileOpen) {
      return;
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        props.onMobileClose();
      }
    }

    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [props.mobileOpen, props.onMobileClose]);

  return (
    <>
      <aside className="vox-sidebar" aria-label="Vox navigation">
        <SidebarContent {...props} />
      </aside>

      {props.mobileOpen && (
        <div className="vox-mobile-drawer" role="presentation">
          <button
            type="button"
            aria-label="Close navigation"
            className="vox-mobile-backdrop"
            onClick={props.onMobileClose}
          />
          <aside
            className="vox-mobile-drawer-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
          >
            <SidebarContent {...props} mobile />
          </aside>
        </div>
      )}
    </>
  );
}
