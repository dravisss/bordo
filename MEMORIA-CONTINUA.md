# Memória contínua do Atlas

O Bordo instalado chama knowledgeRefresh após uma indexação bem-sucedida na abertura e a cada 90 segundos. A cada 15 minutos, ou quando muda a versão instalada ou o arquivo de identidades, um único escritor atualiza a memória. Com o app fechado, a próxima abertura recupera mudanças visíveis nas fontes locais. Não existe serviço separado ou chamada ao Go nessa rotina.

## Operação

Em Atlas → Grafo → Memória, confira a data, fila de leituras e vetores, falhas, projetos com fontes e projetos com hipóteses. A auditoria ali abrange as 37 fichas de dezembro de 2026. A navegação abre a ficha no grafo, onde Conversas recuperadas oferece a leitura na origem local. O mapa original permanece independente.

Em ~/Library/Application Support/BordoNext/intelligence, identity-audit.json relaciona IDs das fichas, aliases, roots, uids e justificativas. Uma lista opcional rejected por ficha exclui IDs nativos com prefixo de harness. Uma pasta compartilhada exige identificação explícita. Pastas e IDs são pessoais e ficam fora do Git. semantic.json mantém a análise anterior. live-memory.json guarda a fila, as revisões e trechos locais filtrados, semantic-e5.sqlite armazena vetores e last-refresh.json registra o lote concluído. As revisões são conferidas novamente na leitura. Uma mudança na lista global de revogações suspende a leitura da base semântica até a revalidação da base. Não edite revoked.sqlite.

O leitor usa uma janela recente de até 64 mensagens de Codex e Claude, 32 de Hermes e uma prévia do Antigravity. O modelo E5 compara uma citação por conversa com suporte lexical. Uma afinidade é uma sugestão. A análise local de uma nova revisão substitui a leitura desatualizada no Atlas e não reproduz a análise aprofundada anterior. Conteúdo privado e excluído continua fora da recuperação. A consulta local usa Qwen quando disponível e o assistente remoto recebe apenas referências estruturais pela ferramenta temporal.

## Verificação

Execute com o supervisor de recursos e uma tarefa por vez. Use python3 -B tests/test_live_memory.py para verificar revisão, fila, idempotência, perda de acesso e ausência de ligação fraca. Com Playwright instalado, ATLAS_LIVE_MEMORY=1 ATLAS_SEMANTIC=1 ATLAS_TEMPORAL=1 python3 -B tests/atlas_universe.py --installed percorre mapa, painel, Kalimba, leitura local, mudanças e relações entre threads em uma projeção isolada. A consulta não envia conteúdo a modelos externos.
