import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { WALLPAPERS } from "../../config/wallpapers";
import { useAppearance } from "../../hooks/appearance";

export default function WallpaperBackground() {
  const { preferences } = useAppearance();
  const [active, setActive] = useState<string | null>(null);
  const [incoming, setIncoming] = useState<string | null>(null);
  const request = useRef(0);

  useEffect(() => {
    const current = ++request.current;
    const option = WALLPAPERS.find(
      (item) => item.id === preferences.wallpaper
    );

    if (!option?.preview) {
      window.setTimeout(() => {
        if (request.current === current) {
          setIncoming(null);
          setActive(null);
        }
      }, preferences.reduceMotion ? 0 : 400);
      return;
    }

    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      if (request.current !== current) {
        return;
      }

      setIncoming(option.preview);
      window.setTimeout(() => {
        if (request.current === current) {
          setActive(option.preview);
          setIncoming(null);
        }
      }, preferences.reduceMotion ? 0 : 400);
    };
    image.onerror = () => {
      if (request.current === current) {
        setIncoming(null);
        setActive(null);
      }
    };
    image.src = option.preview;
  }, [preferences.wallpaper, preferences.reduceMotion]);

  const blur = `${preferences.backgroundBlur}px`;

  return (
    <div className="vox-wallpaper" aria-hidden="true">
      {active && (
        <motion.div
          key={active}
          className="vox-wallpaper-layer"
          style={{
            backgroundImage: `url("${active}")`,
            filter: `blur(${blur})`,
          }}
          initial={false}
          animate={{ opacity: 1 }}
        />
      )}

      <AnimatePresence>
        {incoming && incoming !== active && (
          <motion.div
            key={incoming}
            className="vox-wallpaper-layer"
            style={{
              backgroundImage: `url("${incoming}")`,
              filter: `blur(${blur})`,
            }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: preferences.reduceMotion ? 0 : 0.4,
              ease: [0.22, 1, 0.36, 1],
            }}
          />
        )}
      </AnimatePresence>

      <div className="vox-wallpaper-overlay" />
    </div>
  );
}
