import { redirect } from "next/navigation";

export default function LinkedInRedirectPage() {
  redirect("/accounts?platform=linkedin");
}
