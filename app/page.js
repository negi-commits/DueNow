// The home page = the dashboard. If you are not signed in, go to the login page.
import { redirect } from "next/navigation";
import Dashboard from "@/components/Dashboard";
import { userFromCookies } from "@/lib/auth";
import { config } from "@/lib/config";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await userFromCookies();
  if (!user) redirect("/login");

  return <Dashboard userName={user.n} appName={config.appName} orgName={config.orgName} />;
}
