# Memória contínua do Bordo

Abra **Preferências → Memória contínua**. A leitura local funciona com o aplicativo aberto, inclusive em segundo plano. A ação de pausa afeta apenas os próximos envios da memória ao Hermes. A rotina de sugestões por projeto tem controle separado.

## O que acontece com uma mensagem

1. Na abertura e aproximadamente a cada 90 segundos, o Mac atualiza o catálogo. Codex e Claude usam os arquivos locais de mensagens. Hermes usa o banco de cada perfil. Antigravity fornece prévias. O índice depende da disponibilidade dessas fontes.
2. A cada 15 minutos, o motor local revisa as sessões alteradas nos projetos ativos autorizados. Lê a partir da última posição confirmada, filtra mensagens de sistema, ferramentas e conteúdo sensível, guarda trechos com origem e horário e calcula vetores E5. O Graphiti confirma a gravação das referências. Uma fila pendente antecipa o próximo processamento local. A ativação neste Mac considera mensagens a partir de 28/12/2026 às 10h locais. O histórico anterior continua no acervo existente.
3. A integração auxiliar do Hermes usa DeepSeek Flash pelo OpenCode Go, sem ferramentas de execução. Cada lote contém até seis trechos curtos, cada um com no máximo 160 caracteres, filtrados e sem identificador de projeto ou sessão. A lista de projetos do MCP, o estado do projeto e as regras de privacidade limitam os envios. Uma conversa pode ser capturada localmente sem ser elegível para análise externa.
4. A síntese é uma hipótese associada à mensagem. Veja o percurso no Atlas ou use **Assistente → livro → projeto → Retomar**. Confira a fonte antes de tomar uma decisão. Uma síntese automática não cria tarefa nem decisão confirmada.

## Controle de gastos e falhas

A configuração local fica em `~/Library/Application Support/BordoNext/intelligence/continuous.json`. Preserve `reflection.sqlite`, os recibos do piloto e a pasta `semantic-v3`. A conta da memória soma a franquia anterior e as chamadas novas, inclusive reservas sem recibo. O teto acumulado é US$ 5, sem renovação automática. O controle não cobre outros usos da conta. Com 95% ou mais em qualquer janela do Go, a análise aguarda. Não há troca de modelo ou provedor.

Uma reserva incerta bloqueia outros envios até revisão. Na revisão, mantenha o teto reservado e não reenvie a mesma entrada. A tentativa não confirmada de 28/12 ficou registrada como `held` e foi excluída da fila. O indicador de erros e fila do painel é da leitura local. Para conferir as chamadas use o estado da análise e o horário do último sucesso.

## Verificação local

Execute `tests/test_continuous.py` no Python do motor local para testar paginação, truncamento, repetição, privacidade, pausa, orçamento e confirmação no Graphiti. O teste não usa o Go. A jornada `tests/shared_desktop.py --installed` testa a interface instalada com transporte de leitura em navegador isolado.
