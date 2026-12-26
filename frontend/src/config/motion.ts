// Match --vox-ease in index.css. Motion durations use seconds.
const ease: [number, number, number, number] = [0.25, 0.78, 0.3, 1];
const glide = (duration: number) => ({ duration, ease });

export const voxMotion = {
  press: glide(0.19),
  menu: glide(0.28),
  panel: glide(0.34),
  page: glide(0.44),
  wallpaper: { duration: 0.62, ease: "easeInOut" as const },
  tab: { type: "spring" as const, stiffness: 285, damping: 31, mass: 1 },
  dock: { type: "spring" as const, stiffness: 210, damping: 27, mass: 1 },
};
