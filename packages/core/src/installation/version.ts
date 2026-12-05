declare global {
  const GHOST_VERSION: string
  const GHOST_CHANNEL: string
}

export const InstallationVersion = typeof GHOST_VERSION === "string" ? GHOST_VERSION : "local"
export const InstallationChannel = typeof GHOST_CHANNEL === "string" ? GHOST_CHANNEL : "local"
export const InstallationLocal = InstallationChannel === "local"
