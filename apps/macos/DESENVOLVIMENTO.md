# Bordo Dev no Mac

O Bordo Dev usa os dados reais do mesmo usuário. Alterações de projeto, tarefas, aprovações e envios têm efeito real. Feche a outra versão antes de alternar, para liberar o atalho e evitar gravações concorrentes. Salve as notas rápidas antes de encerrar.

## Abrir

Na raiz de bordo-next, com as dependências instaladas, use `pnpm dev:mac`. A primeira execução requer `pnpm build:dev:mac` para assinar o host. O comando de desenvolvimento inicia o Vite e a aplicação juntos. O pacote Dev depende dessa sessão. Abrir o pacote diretamente pelo Finder não inicia o servidor.

Para agentes Codex no Mac, use o supervisor em primeiro plano, após verificar disco, memória e porta disponível. Se a sessão já estiver em execução, reutilize-a.

```sh
~/.codex/resource-guard/guard.py job /usr/bin/python3 -B apps/macos/build_dev.py
~/.codex/resource-guard/guard.py keep 5197 node apps/desktop/dev-mac.mjs
```

O menu mostra **bordo.dev**. O atalho padrão é ⌃⌥B. A janela e o popover recebem as mesmas atualizações. Ao encerrar o processo Dev, o Vite encerra junto. Para voltar à versão estável, abra /Applications/Bordo.app.

## O que recarrega

- React e CSS usam Vite e Fast Refresh. Alterações compatíveis mantêm a conversa e o rascunho. Alterar a estrutura dos hooks pode remontar um componente. Mudanças no HTML ou na configuração podem recarregar a página inteira.
- Swift e os arquivos do runtime Python e Node são empacotados no build Dev. Para atualizá-los, encerre a sessão, repita o build Dev e inicie outra sessão.
- O servidor escuta só em 127.0.0.1 na porta 5197 e usa uma sessão efêmera. Um navegador comum deve receber 403. A versão estável continua usando bordo:// e não carrega o servidor.
- O identificador do app Dev é work.org-agents.bordo.next.dev. As permissões de Acessibilidade da versão estável podem não se aplicar a ele. Não altere a autorização da versão estável.

## Conferência rápida

1. Selecione uma conversa e abra o popover. Digite uma nota de teste sem enviá-la.
2. Altere somente o texto do cabeçalho em AppShell.tsx e o rótulo de Abrir Central em MenuBarPopover.tsx. Confira os dois textos e restaure-os.
3. Confira a nota, abra a Central pelo painel e verifique a sala selecionada. O log deve mostrar eventos de HMR sem novos carregamentos dos documentos.
