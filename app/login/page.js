// The sign-in page.
import { redirect } from "next/navigation";
import LoginForm from "@/components/LoginForm";
import { userFromCookies } from "@/lib/auth";
import { config } from "@/lib/config";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  // Already signed in? Skip the form.
  if (await userFromCookies()) redirect("/");

  return <LoginForm appName={config.appName} orgName={config.orgName} />;
}
