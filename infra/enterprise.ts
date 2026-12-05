import { SECRET } from "./secret"
import { shortDomain } from "./stage"

const storage = new sst.cloudflare.Bucket("EnterpriseStorage")

new sst.cloudflare.x.SolidStart("Teams", {
  domain: shortDomain,
  path: "packages/enterprise",
  buildCommand: "bun run build:cloudflare",
  link: [SECRET.SupportApiKey],
  environment: {
    GHOST_STORAGE_ADAPTER: "r2",
    GHOST_STORAGE_ACCOUNT_ID: sst.cloudflare.DEFAULT_ACCOUNT_ID,
    GHOST_STORAGE_ACCESS_KEY_ID: SECRET.R2AccessKey.value,
    GHOST_STORAGE_SECRET_ACCESS_KEY: SECRET.R2SecretKey.value,
    GHOST_STORAGE_BUCKET: storage.name,
  },
})
