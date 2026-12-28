# Atualizações locais do Bordo

O pacote instalado fica em `/Applications/Bordo.app`. Os caminhos em `~/Applications` e nesta pasta são links. Nunca use esses links como diretório para montar uma compilação.

## Assinar e instalar

Use uma identidade **Apple Development** no Chaves do usuário. No Xcode, abra Settings → Apple Accounts, escolha a equipe e use Manage Certificates para criar a identidade se necessário. A chave privada fica no Chaves. Não coloque certificados exportados, senhas ou arquivos p12 no projeto.

Na raiz de `bordo-next`, verifique a identidade com `apps/macos/build-app.sh check`. Se houver ambiguidade, use `security find-identity -v -p codesigning` e informe a impressão digital em `BORDO_SIGN_IDENTITY` no ambiente local. O instalador recusa assinatura ad hoc.

Encerre o Bordo depois de salvar o trabalho. Verifique o espaço e a pressão de memória. Para compilar e instalar, use em sequência:

```sh
df -k /System/Volumes/Data
~/.codex/resource-guard/guard.py status
~/.codex/resource-guard/guard.py job pnpm build
~/.codex/resource-guard/guard.py job pnpm build:mac
```

O instalador monta um pacote temporário, incrementa CFBundleVersion e confere identidade, equipe e requisitos de código nas duas direções. A troca é atômica e a versão anterior volta se a verificação final falhar. Abra o aplicativo em Aplicativos. Depois de verificar a instalação, remova somente a saída temporária `apps/desktop/dist` produzida pela compilação.

## Verificar a transição

Para migrar o pacote local já instalado, `apps/macos/build-app.sh resign` reutiliza seus recursos e executável com um novo número de compilação. A primeira migração aceita apenas a assinatura provisória identificada durante a instalação. Confira a autorização em Preferências → Verificar conexões e teste a abertura de uma conversa diferente da ativa no Antigravity. A transição inicial pode exigir que o usuário substitua a entrada Bordo em Acessibilidade. Preserve Bordo 3.

Em duas atualizações consecutivas, registre o número de compilação, o CDHash, a equipe e a regra designada com `codesign -dvvv -r- /Applications/Bordo.app`. A cada rodada, reinicie o aplicativo e confira o estado autorizado e a troca efetiva de conversa sem mudar permissões. Testes automatizados do instalador não comprovam a manutenção da autorização do macOS.

Ao renovar o certificado, mantenha a equipe e o identificador `work.org-agents.bordo.next`. Uma mudança de equipe ou de regra exige revisão antes de instalar.

## Verificação realizada em 27/12/2026

A identidade Apple Development da equipe pessoal <YOUR_APPLE_TEAM_ID> foi emitida pelo Xcode. O intermediário Apple WWDR G3 foi validado e adicionado ao chaveiro de login. A validade do certificado de desenvolvimento termina em 27/12/2027. Verifique a renovação antes dessa data.

| Compilação | Início do CDHash | Acessibilidade após reiniciar | Conversa do Antigravity |
| --- | --- | --- | --- |
| 2 | 3e033996 | Autorização inicial, preservado Bordo 3 | Transformação E Arquitetura Do Bordo |
| 3 | 034f3c0e | Autorizada sem mudança nos Ajustes | Syncing New Codex Skills, URL conferida diretamente em /c/dcef85a0… apesar de aviso prematuro |
| 4 | 2c54d98f | Autorizada sem mudança nos Ajustes | Transformação E Arquitetura Do Bordo, destino /c/e02063d7… confirmado pelo verificador de URL do aplicativo |

As duas atualizações usaram pnpm build:mac. O instalador validou a compatibilidade dos requisitos nos dois sentidos. A compilação 4 passou a conferir novamente a URL se a busca fechar antes de a janela publicar o destino. Durante a compilação 3 o macOS solicitou acesso à chave de assinatura pelo codesign. Esse controle do Chaves é independente da autorização do Bordo em Acessibilidade.
