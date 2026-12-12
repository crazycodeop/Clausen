export default function robots() {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/security"],
        disallow: [
          "/dashboard",
          "/contracts",
          "/documents",
          "/counterparties",
          "/settings",
          "/login",
          "/external-review/",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
