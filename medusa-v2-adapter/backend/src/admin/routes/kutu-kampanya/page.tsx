import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Sparkles } from "@medusajs/icons"

const BundleCampaignAdminPage = () => {
  const studioUrl = process.env.MEDUSA_ADMIN_BUNDLE_STUDIO_URL || "/admin-bundle-studio"

  return (
    <div style={{ height: "calc(100vh - 64px)", width: "100%", display: "flex", flexDirection: "column" }}>
      <iframe
        src={studioUrl}
        title="Çoklu Kutu Kampanya & Vitrin Yönetimi"
        style={{ flex: 1, width: "100%", border: "none", borderRadius: "12px" }}
      />
    </div>
  )
}

export const config = defineRouteConfig({
  label: "Kutu Kampanya & Vitrin",
  icon: Sparkles,
})

export default BundleCampaignAdminPage
