import { useEffect, useRef } from "react";
import { motion } from "motion/react";
import {
  Check,
  RotateCcw,
  Settings2,
  X,
} from "lucide-react";
import { WALLPAPERS } from "../../config/wallpapers";
import {
  useAppearance,
} from "../../hooks/appearance";
import { IconButton } from "../ui/UI";

type Props = {
  open: boolean;
  onClose: () => void;
};

export default function SettingsDialog({
  open,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { preferences, setPreferences, restoreDefaults } =
    useAppearance();

  useEffect(() => {
    const element = dialog.current;
    if (!element) {
      return;
    }

    if (open && !element.open) {
      element.showModal();
      element
        .querySelector(".vox-settings-content")
        ?.scrollTo({ top: 0 });
    } else if (!open && element.open) {
      element.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="vox-settings-dialog"
      aria-label="Settings"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{
          duration: preferences.reduceMotion ? 0 : 0.24,
          ease: [0.22, 1, 0.36, 1],
        }}
        className="vox-settings-inner"
      >
        <header className="vox-settings-header">
          <div className="vox-settings-title">
            <Settings2 size={18} strokeWidth={1.75} aria-hidden="true" />
            <h2>Settings</h2>
          </div>
          <IconButton label="Close settings" onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        </header>

        <div className="vox-settings-content">
          <section className="vox-settings-section">
            <h3>Appearance</h3>
            <p className="vox-settings-copy">
              Choose a wallpaper and adjust the glass material.
            </p>

            <div className="vox-wallpaper-grid" role="radiogroup">
              {WALLPAPERS.map((wallpaper) => {
                const selected =
                  preferences.wallpaper === wallpaper.id;

                return (
                  <button
                    key={wallpaper.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className="vox-wallpaper-option"
                    data-selected={selected}
                    data-wallpaper={wallpaper.id}
                    onClick={() =>
                      setPreferences((current) => ({
                        ...current,
                        wallpaper: wallpaper.id,
                      }))
                    }
                  >
                    <span
                      className="vox-wallpaper-preview"
                      style={
                        wallpaper.preview
                          ? { backgroundImage: `url("${wallpaper.preview}")` }
                          : undefined
                      }
                      data-white={wallpaper.preview === null}
                    >
                      {selected && (
                        <span className="vox-wallpaper-check" aria-hidden="true">
                          <Check size={14} strokeWidth={2} />
                        </span>
                      )}
                    </span>
                    <span className="vox-wallpaper-name">
                      {wallpaper.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="vox-settings-section">
            <div className="vox-setting-row">
              <div>
                <label htmlFor="glass-opacity">Glass transparency</label>
                <p>Keep text clear while retaining a glass effect.</p>
              </div>
              <span className="vox-setting-value">
                {preferences.glassOpacity}%
              </span>
            </div>
            <input
              id="glass-opacity"
              className="vox-range"
              type="range"
              min={52}
              max={88}
              value={preferences.glassOpacity}
              onChange={(event) =>
                setPreferences((current) => ({
                  ...current,
                  glassOpacity: Number(event.target.value),
                }))
              }
            />

            <div className="vox-setting-row">
              <div>
                <label htmlFor="background-blur">Background blur</label>
                <p>Soften wallpaper detail behind the interface.</p>
              </div>
              <span className="vox-setting-value">
                {preferences.backgroundBlur}px
              </span>
            </div>
            <input
              id="background-blur"
              className="vox-range"
              type="range"
              min={0}
              max={12}
              value={preferences.backgroundBlur}
              onChange={(event) =>
                setPreferences((current) => ({
                  ...current,
                  backgroundBlur: Number(event.target.value),
                }))
              }
            />

            <label className="vox-switch-row">
              <span>
                <strong>Reduce motion</strong>
                <small>Minimize interface animation.</small>
              </span>
              <input
                type="checkbox"
                checked={preferences.reduceMotion}
                onChange={(event) =>
                  setPreferences((current) => ({
                    ...current,
                    reduceMotion: event.target.checked,
                  }))
                }
              />
              <span className="vox-switch" aria-hidden="true" />
            </label>

            <label className="vox-switch-row">
              <span>
                <strong>Reduce transparency</strong>
                <small>Use opaque surfaces for stronger contrast.</small>
              </span>
              <input
                type="checkbox"
                checked={preferences.reduceTransparency}
                onChange={(event) =>
                  setPreferences((current) => ({
                    ...current,
                    reduceTransparency: event.target.checked,
                  }))
                }
              />
              <span className="vox-switch" aria-hidden="true" />
            </label>
          </section>
        </div>

        <footer className="vox-settings-footer">
          <p>Appearance preferences are saved on this device.</p>
          <button
            type="button"
            className="vox-button vox-button-secondary vox-button-small"
            onClick={restoreDefaults}
          >
            <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />
            Restore defaults
          </button>
        </footer>
      </motion.div>
    </dialog>
  );
}
