import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import fs from "fs"
import path from "path"
import os from "os"

const CONFIG_PATH = path.join(os.homedir(), ".atelier-box-bundle-config.json")

export async function GET(_req: MedusaRequest, res: MedusaResponse) {
  if (!fs.existsSync(CONFIG_PATH)) {
    return res.status(200).json({
      siteSettings: {},
      heroBanners: [],
      campaigns: [],
      upsells: [],
      reviews: [],
      faqs: [],
    })
  }
  const data = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"))
  const activeCampaigns = (data.campaigns || [])
    .filter((c: any) => c.active !== false)
    .map((c: any) => ({
      ...c,
      products: (c.products || []).filter((p: any) => p.active !== false),
    }))

  return res.status(200).json({
    siteSettings: data.siteSettings || {},
    heroBanners: (data.heroBanners || []).filter((h: any) => h.active !== false),
    campaigns: activeCampaigns,
    upsells: (data.upsells || []).filter((u: any) => u.active !== false),
    reviews: data.reviews || [],
    faqs: data.faqs || [],
  })
}
