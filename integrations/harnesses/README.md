# Memória do Bordo nos quatro harnesses

O servidor MCP local roda por stdio. Cada processo recebe a lista explícita de projetos permitidos em `BORDO_KNOWLEDGE_PROJECTS`. O valor `1` de `BORDO_KNOWLEDGE_WRITE` permite registrar decisões, resultados e revisões no escopo, com chave de idempotência. O escopo da memória é independente de eventuais ferramentas tradicionais autenticadas do caderno. Instalações existentes do Codex, Hermes e Antigravity preservam suas credenciais. Claude usa somente a memória local.

O arquivo pessoal `~/Library/Application Support/BordoNext/harnesses/scope.json` contém uma lista de IDs revisados. Não inclua segredos, dados de clientes ou diretórios compartilhados. Ao alterar a lista, reaplique com `python3 -B integrations/harnesses/install.py` na raiz de bordo-next, usando Python 3.11+ e PyYAML. A instalação pressupõe o conjunto de configurações do Mac de Ravi e não gera credenciais. Abra sessões novas para carregar os servidores e os hooks atualizados.

## Briefing na abertura

O script instalado em `~/Library/Application Support/BordoNext/harnesses/briefing.py` identifica o projeto pelo diretório em uma única consulta local. Envia o ID e o nome do MCP. Hermes e Antigravity recebem também a orientação curta que Codex e Claude já têm nas instruções globais. Não injeta títulos ou mensagens. Em caso de ambiguidade, falha ou ausência de escopo, devolve um objeto vazio. Para um ensaio sem contexto real, inicie o processo com `BORDO_SKIP_BRIEFING=1`.

- Codex usa SessionStart em `~/.codex/hooks.json` e instruções de retomada em AGENTS.md. A confiança de novos hooks continua sob controle do usuário.
- Claude usa SessionStart em `~/.claude/settings.json`, instruções em CLAUDE.md e MCP de usuário em `~/.claude.json`.
- Hermes usa pre_llm_call somente no primeiro turno do perfil principal em ambientes locais. Os canais de mensagens ficam fora do hook.
- Antigravity usa [PreInvocation](https://antigravity.google/docs/hooks/) na primeira invocação e o plugin migrated-settings. O identificador real no cliente é `migrated-settings_bordo`. Em modo não interativo, conceda apenas a leitura necessária na sessão, com `--settings '{"permissions":{"allow":["mcp(migrated-settings_bordo/knowledge_handoff)"]}}'`. A configuração do desktop é separada. Confira a lista de servidores do plugin com `agy plugin list --json`. O comando `agy mcp list` pode mostrar só servidores avulsos.

O Bordo captura as sessões em segundo plano. A consulta ao histórico é opcional. Quando fizer diferença, use `knowledge_handoff` ou `knowledge_briefing` com o ID autorizado em `projects`. Reserve registros manuais para decisões e pendências importantes que ainda faltem. Para atualizar só essa orientação e o hook, use `python3 -B integrations/harnesses/install.py --context-only`. O comando preserva permissões, servidores, escopos e seções personalizadas.

## Verificação

Use `python3 -B integrations/harnesses/check.py --live` para abrir e fechar os quatro servidores individualmente, conferir os contratos, testar recusa fora de escopo, ler o briefing de Bordo Next e validar os formatos dos hooks. O teste não faz inferência nem grava dados de projeto. Ele usa as configurações reais e reproduz os eventos localmente, sem iniciar quatro conversas. Para verificar o interpretador do Hermes, rode `hermes hooks test pre_llm_call` na pasta do projeto.

## Conferir uma passagem entre agentes

Na raiz de bordo-next, rode `python3 -B integrations/harnesses/continuity.py bordo-next-63a3b0 memoria-local-20261228`. O teste usa os quatro perfis MCP configurados, exige a mesma revisão da decisão e compara hashes dos trechos sem imprimir seu conteúdo. Não dispara modelos. No retorno JSON, compare `records[0].revision` para identificar o registro. A revisão na raiz representa o conjunto da consulta.

Na validação do build 51 em 28/12/2026, Codex Luna, Claude Haiku, Antigravity Helium e Hermes com Luna recuperaram a porta 3317 e a revisão da decisão bc46148c3bd0. As primeiras três verificações usaram clientes de linha de comando. Hermes usou AIAgent com descoberta nativa do MCP em perfil isolado, limitado a knowledge_handoff. Qwen local recebeu o registro, mas sua resposta textual não foi confiável. Os testes não comprovam o recarregamento automático de conversas já abertas.

Para repetir a jornada visual use `python3 -B tests/shared_desktop.py --installed`. O teste usa o frontend e o runtime de /Applications/Bordo.app com uma ponte de leitura em Chrome offline. Confira Panorama, Retomar, Conexões, Busca semântica, Ver resumo e Abrir no Atlas. Para comparar CLI, MCP e HTTP execute `node apps/mcp/shared-memory-live.mjs bordo-next-63a3b0` a partir de ~/Projects/bordo com o adaptador local ativo. Consulte services/apps/mcp/README.md para iniciar o serviço após reiniciar o Mac.
