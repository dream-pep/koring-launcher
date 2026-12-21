export type BuildMode = "dev" | "beta" | "run";

export const BUILD_MODE: BuildMode = (import.meta.env.VITE_BUILD_MODE as BuildMode) || "dev";
export const DEFAULT_BG = `${import.meta.env.BASE_URL}background.png`;
export const LOGO_SVG = `${import.meta.env.BASE_URL}koring-licon.svg`;

export const isDev = BUILD_MODE === "dev";
