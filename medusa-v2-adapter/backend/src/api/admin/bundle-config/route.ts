import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import fs from "fs"
import path from "path"
import os from "os"

const CONFIG_PATH = path.join(os.homedir(), ".atelier-box-bundle-config.json")

function readConfig(fallback: Record<string, unknown> = {}) {
  if (!fs.existsSync(CONFIG_PATH)) return fallback
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"))
  } catch {
    return fallback
  }
}

export async function GET(_req: MedusaRequest, res: MedusaResponse) {
  const data = readConfig({
    siteSettings: { domain: "", brandName: "ATELIER BOX", showTopHeroBanner: true, showBannerOverlayCarousel: true },
    heroBanners: [],
    campaigns: [],
    upsells: [],
    reviews: [],
    faqs: [],
    orders: [],
  })
  return res.status(200).json(data)
}

export async function PUT(req: MedusaRequest, res: MedusaResponse) {
  const current = readConfig({})
  const body = (req.body || {}) as Record<string, unknown>
  const next = {
    ...current,
    ...body,
    updatedAt: new Date().toISOString(),
  }
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), "utf8")
  return res.status(200).json({ ok: true, data: next })
}
