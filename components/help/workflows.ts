import type { PerfilUsuario } from "@/lib/auth/session";

export type Guide = { id: string; title: string; description: string; steps: readonly string[]; href: string; action: string };

const patient: Guide = {
  id: "paciente", title: "Cadastrar ou localizar paciente", description: "Comece pela ficha certa.",
  steps: ["Busque o paciente pelo nome ou telefone antes de cadastrar.", "Se não existir, abra Novo paciente e informe o nome completo. Os demais dados podem ser completados depois.", "Salve e confira a ficha antes de iniciar outro registro."],
  href: "/pacientes", action: "Abrir pacientes",
};
const appointment: Guide = {
  id: "agenda", title: "Agendar uma consulta", description: "Escolha paciente, profissional e horário.",
  steps: ["Abra Novo agendamento e selecione o paciente na lista.", "Escolha o profissional e confira o início e o fim no horário da clínica.", "Salve e confira o agendamento na agenda. Não confunda o salvamento com a confirmação de presença."],
  href: "/agenda/novo", action: "Novo agendamento",
};
const attendance: Guide = {
  id: "atendimento", title: "Conduzir um atendimento", description: "Acompanhe sua agenda e registre a evolução.",
  steps: ["Abra sua agenda ou a ficha do paciente.", "Revise alergias, intolerâncias e medicamentos antes do atendimento.", "Inicie ou retome o atendimento pela ficha; registre evolução e procedimentos e finalize quando concluir."],
  href: "/agenda", action: "Abrir minha agenda",
};
const budget: Guide = {
  id: "orcamento", title: "Elaborar um orçamento", description: "Revise itens e valores antes de mudar o status.",
  steps: ["Selecione paciente e profissional responsável.", "Informe os itens, quantidades e valores unitários em reais. Confira o total.", "Salve como rascunho ou informe a validade e marque como enviado quando a proposta estiver pronta. Isso não envia uma mensagem automaticamente."],
  href: "/orcamentos/novo", action: "Novo orçamento",
};
const payment: Guide = {
  id: "pagamento", title: "Registrar um pagamento", description: "Vincule o recebimento correto.",
  steps: ["Selecione o paciente e aguarde a consulta das referências.", "Escolha atendimento ou orçamento, quando aplicável. Se não houver vínculo, confirme essa opção.", "Confira valor, data e forma de pagamento antes de registrar. Consulte o financeiro antes de repetir um envio cujo resultado seja incerto."],
  href: "/financeiro/novo", action: "Registrar pagamento",
};
const returns: Guide = {
  id: "retornos", title: "Acompanhar retornos", description: "Verifique os próximos acompanhamentos.",
  steps: ["Abra Retornos e identifique o paciente e a data prevista.", "Consulte o status e o agendamento vinculado, se houver.", "Use somente as ações disponíveis para seu perfil."],
  href: "/retornos", action: "Abrir retornos",
};
const dentistDocument: Guide = {
  id: "documentos", title: "Emitir documentos", description: "Vincule o documento a um atendimento real.",
  steps: ["Selecione paciente, tipo de documento e atendimento elegível.", "Confira autoria, CRO e finalidade. Só inclua CID mediante autorização pertinente.", "Revise os dados e gere o PDF para assinatura. A geração do PDF não equivale a uma assinatura digital."],
  href: "/documentos/novo", action: "Novo documento",
};
const receptionDocument: Guide = {
  ...dentistDocument, title: "Preparar declarações", description: "Prepare o PDF para assinatura do profissional.",
  steps: ["Selecione o paciente e um atendimento elegível.", "Escolha a declaração e confira autoria, CRO, finalidade e período.", "Prepare o PDF para assinatura física do profissional responsável."],
};
const administration: Guide = {
  id: "usuarios", title: "Organizar acessos da equipe", description: "Gerencie usuários e perfis.",
  steps: ["Abra Usuários e confira os cadastros existentes.", "Use o perfil adequado à função de cada colaborador.", "Não compartilhe credenciais; mantenha o acesso administrativo protegido pela autenticação multifator."],
  href: "/usuarios", action: "Abrir usuários",
};
const stock: Guide = {
  id: "estoque", title: "Acompanhar materiais e alertas", description: "Revise as pendências operacionais.",
  steps: ["Consulte Estoque para verificar quantidades e vencimentos.", "Confira os módulos Validade e lotes e Esterilização para suas rotinas específicas.", "Revise os alertas do dashboard e trate as pendências conforme os procedimentos da clínica."],
  href: "/estoque", action: "Abrir estoque",
};

export function guidesForRole(role: PerfilUsuario): Guide[] {
  switch (role) {
    case "dentista": return [attendance, patient, dentistDocument, budget, returns];
    case "recepcao": return [patient, appointment, payment, receptionDocument, budget, returns, stock];
    case "administrador": return [administration, patient, appointment, payment, receptionDocument, budget, returns, stock];
  }
}

export const roleLabels: Record<PerfilUsuario, string> = { administrador: "Administração", recepcao: "Recepção", dentista: "Dentista" };
