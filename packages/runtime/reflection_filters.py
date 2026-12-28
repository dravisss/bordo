import re

bad = re.compile(
    r"(?i)senha|password|token|bearer|privad|segred|confidenc|secret|api.key|credencia|cpf|telefone|@|[a-f0-9]{12,}|[0-9]{6}|/users/|\.env|https?://|\.com\b|ssh |[A-Za-z0-9_-]{32,}|\.org\b|^<|instructions|<\||# AGENTS|<system|workspace|sua responsabilidade|referências locais e respostas|<context|<skill|^you are |<environment|^user message"
)
private = re.compile(
    r"(?i)unimed|novo nordisk|dona\b|privad|shaira|\bfgb\b|seguro[s]?\b|cliente|contratante|confid|pessoal|paciente|salário|pagamento|financeir|fatura|cartão|familia|família|diagnóstic[o]|saúde|médic|cobrança|imposto|eleiç|votaç|porn|sexual|minha (mãe|filha|mulher)|meu (pai|filho)|\bpix\b|orçamento|nascimento|[R$€]|\bcep\b|email|e-mail|celular|endereço|whatsapp|telegram|\bchave\b|autentica|acesso a|login|oauth|\.\w{2,8}/|\w+\.\w{2,7}\b|[/\\~@{}<>\[\]|=]|\d{4,}|api.?key|sistem[a]?:|prompt|instruç|ignore |you (are|must)|answer only|do not|<|\bsk-|password|[a-z0-9_-]{25,}|token|usuário real|\bcnpj|\bcpf|assinatura|credencia|segredo|sessão de acesso".replace(
        "[R$€]", "[$€]"
    )
)


def mask(x):
    return re.sub(
        r"\b(?:[A-ZÁÉÍÓÚÂÊÔÃÇ][a-záéíóúâêôãõç]+(?: +(?:d[aeo]s? +)?[A-ZÁÉÍÓÚÂÊÔÃÇ][a-záéíóúâêôãõç]+)*|[A-Z]{2,})\b",
        "…",
        x,
    ).replace("… …", "…")


ban = re.compile(
    r"(?i)ravi|target.?teal|unimed|nordisk|shaira|donna|dona\b|banc[oá]|\btt\b|\bfgb\b|documentos pessoais|proposta comercial|receita|despesa|investimento|saúde|processo judicial|terapia|psic[oó]|estrat[eé]gia comercial|[a-z]+:[a-z]|[0-9].{0,5}[0-9].{0,5}[0-9]|\b[A-Za-z0-9_-]{20,}\b|instalação residencial|encryption|senhas?|segredo|chaves?|private|chats? de|informações pessoais"
)
