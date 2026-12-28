# Memória contínua do Atlas

O Bordo instalado chama knowledgeRefresh após uma indexação bem-sucedida na abertura e a cada 90 segundos. A cada 15 minutos, ou quando muda a versão instalada ou o arquivo de identidades, um único escritor atualiza a memória. Com o app fechado, a próxima abertura recupera mudanças visíveis nas fontes locais. Não existe serviço separado ou chamada ao Go nessa rotina.

## Operação

Em Atlas → Grafo → Memória, confira a data, fila de leituras e vetores, falhas, projetos com fontes e projetos com hipóteses. A auditoria ali abrange as 37 fichas de dezembro de 2026. A navegação abre a ficha no grafo, onde Conversas recuperadas oferece a leitura na origem local. O mapa original permanece independente.

Em ~/Library/Application Support/BordoNext/intelligence, identity-audit.json relaciona IDs das fichas, aliases, roots, uids e justificativas. Uma lista opcional rejected por ficha exclui IDs nativos com prefixo de harness. Uma pasta compartilhada exige identificação explícita. Pastas e IDs são pessoais e ficam fora do Git. semantic.json mantém a análise anterior. live-memory.json guarda a fila, as revisões e trechos locais filtrados, semantic-e5.sqlite armazena vetores e last-refresh.json registra o lote concluído. As revisões são conferidas novamente na leitura. Uma mudança na lista global de revogações suspende a leitura da base semântica até a revalidação da base. Não edite revoked.sqlite.

O leitor usa uma janela recente de até 64 mensagens de Codex e Claude, 32 de Hermes e uma prévia do Antigravity. O modelo E5 compara uma citação por conversa com suporte lexical. Uma afinidade é uma sugestão. A análise local de uma nova revisão substitui a leitura desatualizada no Atlas e não reproduz a análise aprofundada anterior. Conteúdo privado e excluído continua fora da recuperação. A consulta local usa Qwen quando disponível e o assistente remoto recebe apenas referências estruturais pela ferramenta temporal.

## Verificação

Execute com o supervisor de recursos e uma tarefa por vez. Use python3 -B tests/test_live_memory.py para verificar revisão, fila, idempotência, perda de acesso e ausência de ligação fraca. Com Playwright instalado, ATLAS_LIVE_MEMORY=1 ATLAS_SEMANTIC=1 ATLAS_TEMPORAL=1 python3 -B tests/atlas_universe.py --installed percorre mapa, painel, Kalimba, leitura local, mudanças e relações entre threads em uma projeção isolada. A consulta não envia conteúdo a modelos externos.

## Curadoria a partir do build 57

O índice conserva o catálogo dos harnesses. A classificação roda localmente na leitura do catálogo, inclusive após a atualização automática. Em Sessões, Conversas mostra o trabalho principal. Execuções inclui subagentes e disparos avulsos do Hermes (oneshot). Testes e rotinas reúne ensaios, automações e exclusões manuais. A conferir separa mensagens avulsas, pastas genéricas e alguns conflitos entre o título e o projeto de origem. Histórico completo também inclui arquivadas. A classificação é heurística e não lê todas as mensagens para decidir o tema.

Na ficha da sessão, o controle Uso na memória permite incluir uma conversa, deixá-la fora ou restaurar a classificação automática. Isso não muda as regras de privacidade, revogação ou o arquivamento na origem. O arquivo de estado do Bordo armazena a escolha por UID. Alterar a classificação sinaliza a próxima atualização do grafo. O coletor só liga execuções ao pai quando os identificadores estão disponíveis e ambos pertencem ao mesmo projeto. Em Projetos, Separar cadastros revela todas as fichas. O agrupamento exige um único par Mac/API com nome equivalente e pasta correspondente. Cada ficha mantém sua autorização, suas tarefas, sua identidade no Atlas e a pasta original.

O diário SQLite mantém eventos operacionais com recibo -1. Eles ficam fora da projeção Graphiti. Ao voltar à memória, passam pela fila 0 e precisam de leitura confirmada para receber 1. A política existente de expurgo por revogação e substituição de revisões antigas continua valendo. O snapshot semântico original é preservado. A projeção valida IDs, escopo e revisões antes de exibir evidências. O Hermes continua analisando apenas trechos elegíveis pelo fluxo de reflexão, com reserva cumulativa limitada a US$ 5. Classificação, aliases e genealogia não usam a franquia.

Testes locais em sequência, sempre sob o supervisor de recursos do Mac. Use o Python do ambiente de inteligência para tests/curation_mac.py --installed e o Python com Playwright para tests/curation_ui.py --installed e tests/atlas_universe.py --installed com ATLAS_LIVE_MEMORY=1, ATLAS_SEMANTIC=1 e ATLAS_TEMPORAL=1. O primeiro faz replay em cópias descartáveis e testa a reversão. Os demais exercitam os arquivos instalados por uma ponte offline. tests/continuous_live.py confere os recibos do ciclo real.
