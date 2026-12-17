import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  pageExtensions: ["ts", "tsx", "js", "jsx"],
  async redirects() {
    // Extension points registered with the bare deployment URL land on the image generator.
    return [{ source: "/", destination: "/pages-image-generator", permanent: false }];
  },
  async headers() {
    return [
      {
        // Chrome Local Network Access: lets the public Cloud Portal origin embed
        // this app from localhost during development. Deliberately NOT applied to
        // /api so the generate / upload routes are never callable cross-origin.
        source: "/((?!api).*)",
        headers: [
          { key: "Access-Control-Allow-Private-Network", value: "true" },
          { key: "Access-Control-Allow-Origin", value: "*" },
          {
            key: "Access-Control-Allow-Methods",
            value: "GET, POST, PUT, DELETE, OPTIONS",
          },
          {
            key: "Access-Control-Allow-Headers",
            value:
              "Content-Type, Authorization, Access-Control-Request-Private-Network",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
