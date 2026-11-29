import { AdminApp } from "@/features/admin/admin-app";

export default async function AdminPage({
  params,
}: {
  params: Promise<{ path?: string[] }>;
}) {
  const { path = [] } = await params;
  return <AdminApp section={path[0] ?? "dashboard"} id={path[1]} />;
}
