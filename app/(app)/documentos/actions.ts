"use server";

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CLINIC_NAME, CLINIC_TAGLINE } from "@/lib/config/clinic";
import { isValidDateKey } from "@/lib/agenda/dates";
import { parseClinicDocumentDateTime } from "@/lib/documents/date";
import { DOCUMENT_LAYOUT_VERSION } from "@/lib/documents/theme";
import { renderPatientDocumentPdf } from "@/lib/operational/pdf";
import { PATIENT_STORAGE_BUCKET, reconcileFailedMetadata, verifyStoredUpload } from "@/lib/operational/storage-integrity";
import { isValidUuid } from "@/lib/patients/validation";
import type { DomainActionState, DocumentAuthorAttendance, NewDocumentType } from "@/lib/operational/types";

const validTypes: NewDocumentType[] = ["atestado", "declaracao_comparecimento", "declaracao_acompanhamento"];
const response = (error: string, fieldErrors?: Record<string, string>): DomainActionState => ({ success: false, error, fieldErrors });
const optional = (form: FormData, name: string) => String(form.get(name) ?? "").trim() || null;

function friendlyDocumentError(message: string) {
  if (message.includes("registro profissional")) return "Complete o registro profissional do cirurgião-dentista antes de emitir este documento.";
  if (message.includes("CID")) return "A inclusão do CID exige a autorização registrada do paciente ou responsável.";
  if (message.includes("Somente o dentista")) return "Somente o dentista relacionado ao atendimento pode emitir este atestado.";
  if (message.includes("Atendimento")) return "O atendimento selecionado não corresponde ao paciente e profissional autor.";
  return "Não foi possível salvar o documento. Revise os dados e tente novamente.";
}
export async function createDocument(_: DomainActionState, form: FormData): Promise<DomainActionState> {
  const user = await requireUser();
  const patientId = String(form.get("patientId") ?? form.get("pacienteId") ?? "");
  const attendanceId = String(form.get("attendanceId") ?? "");
  const professionalId = String(form.get("professionalId") ?? "");
  const type = String(form.get("type") ?? "") as NewDocumentType;
  const issuedAt = String(form.get("issuedAt") ?? "");
  const purpose = optional(form, "purpose");
  const attendanceStartInput = optional(form, "attendanceStart");
  const attendanceEndInput = optional(form, "attendanceEnd");
  const attendanceStart = attendanceStartInput ? parseClinicDocumentDateTime(attendanceStartInput) : null;
  const attendanceEnd = attendanceEndInput ? parseClinicDocumentDateTime(attendanceEndInput) : null;
  const absenceRaw = optional(form, "absenceQuantity");
  const absenceQuantity = absenceRaw ? Number(absenceRaw) : null;
  const absenceUnit = optional(form, "absenceUnit") as "horas" | "dias" | null;
  const companionName = optional(form, "companionName");
  const companionIdentification = optional(form, "companionIdentification");
  const companionRelationship = optional(form, "companionRelationship");
  const additionalText = optional(form, "additionalText");
  const cidCode = optional(form, "cidCode")?.toUpperCase() ?? null;
  const cidAuthorized = form.get("cidAuthorized") === "on";
  const cidAuthorizerType = optional(form, "cidAuthorizerType") as "paciente" | "responsavel" | null;

  if (!isValidUuid(patientId) || !isValidUuid(attendanceId) || !isValidUuid(professionalId) || !validTypes.includes(type)) {
    return response("Revise paciente, atendimento e tipo do documento.");
  }
  if (!isValidDateKey(issuedAt) || !purpose || purpose.length > 300) return response("Informe data e finalidade válidas.");
  if (user.perfil !== "dentista" && type === "atestado") return response("Somente dentistas podem emitir atestados.");
  if ((attendanceStartInput && !attendanceStart) || (attendanceEndInput && !attendanceEnd)) return response("Informe datas e horários válidos no horário da clínica.");
  if (type !== "atestado" && (!attendanceStart || !attendanceEnd)) return response("Informe o início e o fim do comparecimento.");
  if (attendanceStart && attendanceEnd && attendanceEnd <= attendanceStart) return response("O fim do comparecimento deve ser posterior ao início.");
  if (absenceQuantity !== null && (!Number.isInteger(absenceQuantity) || absenceQuantity <= 0 || !absenceUnit)) return response("Informe um afastamento válido.");
  if (type !== "atestado" && (absenceQuantity !== null || absenceUnit)) return response("Afastamento é permitido somente em atestado.");
  if (type === "declaracao_acompanhamento" && !companionName) return response("Informe o nome do acompanhante.");
  if (cidCode && (!cidAuthorized || !cidAuthorizerType)) return response("Confirme quem autorizou a inclusão do CID.");
  if (type !== "atestado" && cidCode) return response("CID é permitido somente no atestado clínico.");

  const supabase = await createSupabaseServerClient();
  const [{ data: patient }, { data: attendanceRows, error: attendanceError }] = await Promise.all([
    supabase.from("pacientes").select("nome").eq("id", patientId).maybeSingle(),
    supabase.rpc("list_document_author_attendances", { p_paciente_id: patientId }),
  ]);
  const attendance = (attendanceRows ?? []).find((row: DocumentAuthorAttendance) => row.id === attendanceId && row.profissional_id === professionalId) as DocumentAuthorAttendance | undefined;
  if (!patient || attendanceError || !attendance) return response("Paciente ou atendimento indisponível para este documento.");
  if (!attendance.registro_profissional?.trim()) return response("Complete o registro profissional do cirurgião-dentista antes de emitir este documento.");

  const bytes = await renderPatientDocumentPdf({
    clinicName: CLINIC_NAME,
    clinicTagline: CLINIC_TAGLINE,
    patientName: patient.nome,
    professionalName: attendance.profissional_nome,
    professionalRegistration: attendance.registro_profissional,
    type,
    issuedAt,
    purpose,
    attendanceStart: attendanceStart ?? attendance.iniciado_em,
    attendanceEnd: attendanceEnd ?? attendance.finalizado_em,
    absenceQuantity,
    absenceUnit,
    companionName,
    companionIdentification,
    companionRelationship,
    additionalText,
    cidCode,
    preparedForPhysicalSignature: user.perfil !== "dentista",
  });
  const path = `${patientId.toLowerCase()}/documentos/${randomUUID()}.pdf`;
  const fileName = `${type}-${issuedAt}.pdf`;
  const admin = createSupabaseAdminClient();
  const storage = admin.storage.from(PATIENT_STORAGE_BUCKET);
  const upload = await storage.upload(path, bytes, { contentType: "application/pdf", upsert: false });
  if (upload.error) return response("Não foi possível armazenar o PDF privado.");

  const verified = await verifyStoredUpload({
    patientId,
    purpose: `document:${type}`,
    path,
    expectedBytes: bytes,
    mimeType: "application/pdf",
    readInfo: () => storage.info(path),
    readBytes: () => storage.download(path, {}, { cache: "no-store" }),
  });
  if (!verified) {
    try {
      const removal = await storage.remove([path]);
      if (removal.error) console.error("Falha na compensacao de upload documental.");
    } catch { console.error("Falha na compensacao de upload documental."); }
    return response("Nao foi possivel verificar o PDF privado.");
  }

  const uploadToken = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(uploadToken).digest("hex");
  let proof;
  try {
    proof = await admin.rpc("prepare_upload_attestation", {
    p_actor_id: user.id,
    p_paciente_id: patientId,
    p_purpose: `document:${type}`,
    p_bucket_id: PATIENT_STORAGE_BUCKET,
    p_storage_path: path,
    p_sha256: verified.sha256,
    p_tamanho_bytes: verified.size,
    p_mime_type: verified.mimeType,
    p_token_hash: tokenHash,
    });
  } catch {
    try { await admin.rpc("cancel_upload_attestation", { p_token_hash: tokenHash }); } catch { /* TTL expires the proof. */ }
    try {
      const removal = await storage.remove([path]);
      if (removal.error) console.error("Falha na compensacao de upload documental.");
    } catch { console.error("Falha na compensacao de upload documental."); }
    return response("Nao foi possivel verificar o PDF privado.");
  }
  if (proof.error) {
    try { await admin.rpc("cancel_upload_attestation", { p_token_hash: tokenHash }); } catch { /* TTL expires the proof. */ }
    try {
      const removal = await storage.remove([path]);
      if (removal.error) console.error("Falha na compensacao de upload documental.");
    } catch { console.error("Falha na compensacao de upload documental."); }
    return response("Nao foi possivel verificar o PDF privado.");
  }

  let metadata;
  try {
    metadata = await supabase.rpc("create_official_document_verified", {
    p_paciente_id: patientId,
    p_atendimento_id: attendanceId,
    p_profissional_autor_id: professionalId,
    p_tipo: type,
    p_emitido_em: issuedAt,
    p_finalidade: purpose,
    p_comparecimento_inicio: attendanceStart,
    p_comparecimento_fim: attendanceEnd,
    p_afastamento_quantidade: absenceQuantity,
    p_afastamento_unidade: absenceUnit,
    p_acompanhante_nome: companionName,
    p_acompanhante_identificacao: companionIdentification,
    p_acompanhante_relacao: companionRelationship,
    p_texto_adicional: additionalText,
    p_cid_codigo: cidCode,
    p_cid_autorizado: cidAuthorized,
    p_cid_autorizador_tipo: cidAuthorizerType,
    p_storage_path: path,
    p_nome_arquivo: fileName,
    p_tamanho_bytes: verified.size,
    p_layout_version: DOCUMENT_LAYOUT_VERSION,
    p_pdf_sha256: verified.sha256,
    p_upload_token: uploadToken,
    });
  } catch {
    console.error("Falha inconclusiva ao registrar metadados documentais; reconciliacao necessaria.");
    return response("Nao foi possivel confirmar o documento. Verifique a lista antes de reenviar.");
  }
  if (metadata.error) {
    const outcome = await reconcileFailedMetadata({
      rpcError: metadata.error,
      metadataForPath: () => admin.from("documentos").select("id").eq("storage_path", path).maybeSingle(),
      cancelProof: () => admin.rpc("cancel_upload_attestation", { p_token_hash: tokenHash }),
      removeObject: () => storage.remove([path]),
    });
    if (outcome === "preserved") console.error("Falha inconclusiva ao registrar metadados documentais; reconciliacao necessaria.");
    return response(friendlyDocumentError(metadata.error.message));
  }
  revalidatePath(`/pacientes/${patientId}`);
  revalidatePath("/documentos");
  redirect(`/pacientes/${patientId}?aba=documentos`);
}
