/** @type {import('next').NextConfig} */
const nextConfig = {
  // "pg" is a plain Node.js package; keep it out of the bundler.
  serverExternalPackages: ["pg"],
};

export default nextConfig;
