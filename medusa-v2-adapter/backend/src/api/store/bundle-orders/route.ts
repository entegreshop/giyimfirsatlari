import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import fs from "fs"
import path from "path"
import os from "os"

const CONFIG_PATH = path.join(os.homedir(), ".atelier-box-bundle-config.json")

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const body = (req.body || {}) as Record<string, any>
  const current = fs.existsSync(CONFIG_PATH)
    ? JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"))
    : { orders: [] }

  const order = {
    id: "ATB-" + Math.floor(100000 + Math.random() * 900000),
    createdAt: new Date().toISOString(),
    status: "pending",
    customerName: String(body.customerName || "").trim(),
    customerPhone: String(body.customerPhone || "").trim(),
    city: String(body.city || "").trim(),
    district: String(body.district || "").trim(),
    address: String(body.address || "").trim(),
    campaignId: body.campaignId || "",
    campaignTitle: body.campaignTitle || "",
    paymentMethod: body.paymentMethod || "cod_cash",
    items: Array.isArray(body.items) ? body.items : [],
    upsells: Array.isArray(body.upsells) ? body.upsells : [],
    bundleSubtotal: Number(body.bundleSubtotal) || 0,
    upsellTotal: Number(body.upsellTotal) || 0,
    shippingFee: Number(body.shippingFee) || 0,
    onlineDiscount: Number(body.onlineDiscount) || 0,
    grandTotal: Number(body.grandTotal) || 0,
  }

  if (!Array.isArray(current.orders)) current.orders = []
  current.orders.unshift(order)
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(current, null, 2), "utf8")

  return res.status(201).json({ ok: true, order })
}
