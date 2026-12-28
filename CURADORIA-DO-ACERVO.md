# Curadoria do acervo

## O que aparece em Sessões

- **Conversas** reúne o trabalho que pode alimentar o assistente, o diário e o grafo. Uma conversa sem projeto confirmado fica em **A conferir**.
- **Em andamento** considera os últimos sete dias e inclui pendências detectadas nos últimos 30. A ordem considera recência, favorita e sinais de decisão ou pendência. São pistas do texto, sem alterar o estado de tarefas.
- **Favoritas** é uma seleção pessoal. Marcar com estrela não muda as permissões de acesso nem inclui uma execução na memória.
- **A conferir** mostra o motivo da dúvida. Aceite um vínculo sugerido, escolha uma pasta em Identificação e pasta, mantenha a origem ou deixe fora da memória. É possível voltar à classificação automática.
- Em **Histórico operacional**, Automações agrupa as execuções por rotina, projeto e harness. Abra um grupo para acessar as conversas originais. Testes e avulsas inclui itens excluídos da memória por decisão manual. Histórico completo inclui também as arquivadas.

## Identidade de projeto

Bordo possui um cadastro canônico com dois repositórios. O ID do aplicativo permanece como destino dos harnesses. A associação é conferida pelos dois IDs e caminhos e fica desativada se uma origem ficar privada. Os identificadores nativos, o ID da API, os títulos e os caminhos das sessões continuam na origem. O catálogo é uma projeção. Não há movimentação de arquivos nem fusão física dos bancos. Nomes similares em outros projetos sugerem uma revisão. Agrupar nomes na interface não amplia o acesso dos agentes.

O seletor de Projetos abre no portfólio. Todo o acervo e a busca incluem as pastas sem atividade identificada e origens compartilhadas. As classificações são heurísticas locais, sem renomear pastas nem editar os cadastros da API.

## Atualização e privacidade

Com o app aberto, o indexador reconhece mensagens de agendamento do Claude. O ciclo de memória verifica mudanças e processa até 64 novas leituras locais por lote. Respeita origens privadas e arquivadas. O leitor usa uma janela limitada de mensagens disponíveis. As execuções filhas herdam a navegação para a conversa de origem quando ela é conhecida. O cache local de curadoria contém sinais, revisões, candidaturas e votos, sem guardar as transcrições.

No ciclo de reflexão habilitado, o Hermes usa DeepSeek Flash pelo OpenCode Go. A fila de vínculos elegíveis tem prioridade. Um lote contém até seis casos. Para origens compartilhadas só saem sinais controlados, sem nomes de projetos, IDs e textos das conversas. Em projetos elegíveis entram, quando disponíveis, até dois trechos filtrados de pedidos. Há outro fluxo de reflexão sobre o trabalho já vinculado. O registro de custos e reservas é compartilhado, limitado a US$ 5. Uma resposta de custo incerto suspende novas chamadas para conferência. A opção de pausar reflexão não interrompe o índice local.

Somente um candidato ativo no escopo autorizado, origem compartilhada, evidência no título e em pedido do usuário e voto de associação podem produzir vínculo automático. Uma escolha manual prevalece. Qualquer alteração do conteúdo indexado exige nova verificação. O app permite desfazer o vínculo automático. Para as demais conversas, prefira a conferência humana a um vínculo incorreto.

## Verificação

- test_curator.py cobre associação, decisões inválidas, versões antigas, privacidade, favoritos, automações e as duas raízes.
- portfolio_journey.py usa o catálogo local e uma cópia isolada do diário. Compara o conjunto de IDs das sessões, resolve ambos os caminhos e verifica a retenção histórica após a projeção.
- curation_mac.py exercita a retirada e reinclusão de sessões em Graphiti.
- curation_ui.py testa a navegação e grava decisões apenas em um estado temporário isolado.
- O recibo last-refresh.json registra o censo local, a fila e as projeções. O campo read conta leituras com mensagens disponíveis e não mede cobertura integral do histórico.
