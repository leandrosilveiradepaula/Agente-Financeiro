import { AlertCircle } from "lucide-react";

type ErrorMessageProps = {
  message: string;
};

type ErrorPresentation = {
  message: string;
  guidance: string;
};

// Messages can also come from services or pasted results. Only display known,
// fixed messages; an arbitrary service response may contain technical details.
const knownErrors: Record<string, string> = {
  "Seu perfil não possui permissão para gerar consultas neste agente financeiro.": "Solicite acesso ao responsável pelo seu perfil.",
  "Seu perfil não possui permissão para executar consultas.": "Solicite acesso ao responsável pelo seu perfil.",
  "Seu perfil não possui permissão para gerar consultas SQL.": "Solicite acesso ao responsável pelo seu perfil.",
  "Seu perfil não possui permissão para executar consultas SQL.": "Solicite acesso ao responsável pelo seu perfil.",
  "Seu perfil não possui permissão para consultar esse tipo de informação.": "Revise a pergunta ou solicite acesso ao responsável pelo seu perfil.",
  "Seu perfil não possui permissão para consultar uma das tabelas solicitadas.": "Revise a pergunta ou solicite acesso ao responsável pelo seu perfil.",
  "Não foi encontrada uma política ativa para o seu perfil.": "Solicite ajuda ao responsável pelo seu perfil.",
  "Não foi possível validar as tabelas da consulta para o seu perfil.": "Revise a pergunta ou solicite ajuda ao responsável pelo seu perfil.",
  "Gere uma SQL antes de executar no Watson.": "Gere e revise a SQL antes de tentar novamente.",
  "Informe a pergunta original para executar no Watson.": "Informe a pergunta original e tente novamente.",
  "Execução automática ainda não configurada. Use o modo manual para colar o retorno do Watson.": "Use a aba de retorno manual para carregar o resultado.",
  "JSON inválido. Verifique o conteúdo colado.": "Revise o conteúdo colado e tente carregar novamente.",
  "Formato inesperado no retorno do Watson.": "Revise o conteúdo colado e tente carregar novamente.",
  "A quantidade de linhas informada é menor que os dados recebidos.": "Revise o conteúdo colado e tente carregar novamente.",
  "Nenhum dado encontrado no retorno.": "Revise o conteúdo colado e tente carregar novamente.",
  "As colunas informadas contêm nomes duplicados. Corrija o JSON antes de carregar.": "Revise o conteúdo colado e tente carregar novamente.",
  "As colunas informadas não incluem todos os campos dos dados. Corrija o JSON antes de carregar.": "Revise o conteúdo colado e tente carregar novamente."
};

function presentError(message: string): ErrorPresentation {
  if (Object.hasOwn(knownErrors, message)) {
    return { message, guidance: knownErrors[message] };
  }

  return {
    message: "Não foi possível concluir esta etapa.",
    guidance: "Tente novamente ou revise a pergunta."
  };
}

export function ErrorMessage({ message }: ErrorMessageProps) {
  const presentation = presentError(message);

  return (
    <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-800">
      <div className="flex items-start gap-2">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="min-w-0 break-words">
          <p>{presentation.message}</p>
          <p className="mt-1">{presentation.guidance}</p>
        </div>
      </div>
    </div>
  );
}
