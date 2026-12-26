export type WallpaperId =
  | "coastal-lake"
  | "misty-forest"
  | "pearl-silk"
  | "ivory-dunes"
  | "monterey"
  | "plain-white";

export type WallpaperOption = {
  id: WallpaperId;
  name: string;
  preview: string | null;
};

export const WALLPAPERS: WallpaperOption[] = [
  {
    id: "coastal-lake",
    name: "Coastal Lake",
    preview: "/wallpapers/Dreamy Alpine Lake at Dawn-1.png",
  },
  {
    id: "misty-forest",
    name: "Misty Forest",
    preview: "/wallpapers/Sage Forest Ridges in Morning Mist.png",
  },
  {
    id: "pearl-silk",
    name: "Digital Lavender",
    preview: "/wallpapers/digital-lavender-natural-landscape.jpg",
  },
  {
    id: "ivory-dunes",
    name: "Ivory Dunes",
    preview: "/wallpapers/Ivory dunes in pastel dawn.png",
  },
  {
    id: "monterey",
    name: "Monterey",
    preview: "/wallpapers/macos-monterey-stock-orange-light-layers-5k-4480x2520-5894.jpg",
  },
  {
    id: "plain-white",
    name: "Plain White",
    preview: null,
  },
];
