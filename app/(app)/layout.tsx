import { requireAdminAal2, requireUser } from "@/lib/auth/session";
import { AppChrome } from "@/components/layout/Sidebar";

/**
 * Layout de toda a area autenticada (Dashboard, Usuarios, e os futuros
 * modulos). requireUser() e a segunda camada de protecao de rota - a
 * primeira e o middleware (middleware.ts). Redundante por design: nunca
 * dependemos so de uma unica checagem nem so da UI (ver docs/SECURITY.md).
 */
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const usuario = await requireUser();
  if (usuario.perfil === "administrador") await requireAdminAal2("/dashboard");

  return <AppChrome usuario={usuario}>{children}</AppChrome>;
}
