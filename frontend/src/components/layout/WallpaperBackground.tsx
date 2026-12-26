import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { voxMotion } from "../../config/motion";
import { WALLPAPERS } from "../../config/wallpapers";
import { useAppearance } from "../../hooks/appearance";

export default function WallpaperBackground() {
  const { preferences } = useAppearance();
  const [active, setActive] = useState<string | null>(null);
  const reduced = useReducedMotion() || preferences.reduceMotion;

  useEffect(() => {
    const preview = WALLPAPERS.find(item => item.id === preferences.wallpaper)?.preview;
    if (!preview) {
      setActive(null);
      return;
    }
    // Keep the previous image visible until the replacement is ready.
    const image = new Image();
    image.decoding = "async";
    image.onload = () => setActive(preview);
    image.onerror = () => setActive(null);
    image.src = preview;
    return () => {
      image.onload = null;
      image.onerror = null;
    };
  }, [preferences.wallpaper]);

  const blur = `${preferences.backgroundBlur}px`;

  return (
    <div className="vox-wallpaper" aria-hidden="true">
      <AnimatePresence>
        {active && (
          <motion.div
            key={active}
            className="vox-wallpaper-layer"
            style={{ backgroundImage: 'url("' + active + '")', filter: `blur(${blur})` }}
            initial={reduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={reduced ? { duration: 0 } : voxMotion.wallpaper}
          />
        )}
      </AnimatePresence>

      <div className="vox-wallpaper-overlay" />
    </div>
  );
}
