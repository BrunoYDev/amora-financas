# Amora Finanças 💜

Painel pessoal de finanças, auto-hospedado, em português. Acompanhe gastos, Pix, cartões, parcelas, metas, caixinhas e orçamentos. Não realiza pagamentos nem altera transações bancárias.

## Instalação

Linux com Python 3.10+, SQLite (biblioteca padrão), tzdata e systemd de usuário. Node.js 20+ para notificações e testes. Não precisa de npm para executar.

```sh
git clone https://github.com/BrunoYDev/amora-financas.git
cd amora-financas
bash scripts/instalar.sh pessoal 8766
```

Abra http://127.0.0.1:8766 e use a chave do arquivo ~/.local/share/amora/pessoal/private/access. A base começa vazia. Para experimentar dados fictícios, execute bash scripts/instalar.sh demo 8765 e abra a porta 8765. Escolha Explorar demonstração.

Sem systemd, execute python3 src/backend/app.py "$HOME/.local/share/amora/pessoal/private" 8766 diretamente na pasta do código. Para iniciar o serviço no boot, use loginctl enable-linger "$USER" (pode exigir autorização). Para atualizar, git pull e repita o instalador. Para desinstalar, bash scripts/desinstalar.sh pessoal; os dados são preservados.

## Conectar seu banco

Crie sua própria conta Meu Pluggy em https://meu.pluggy.ai e conecte seu banco. No dashboard da Pluggy, crie uma aplicação, conecte o item MeuPluggy e obtenha Client ID, Client Secret e ID do item. Verifique os requisitos e condições atuais do serviço.

Crie o arquivo ~/.local/share/amora/pessoal/private/pluggy.json com permissão 600, usando um editor local. Exemplo com valores fictícios:

```json
{"clientId":"SEU_CLIENT_ID","clientSecret":"SEU_CLIENT_SECRET","items":["SEU_ITEM_ID"]}
```

Abra Configurações → Atualizar agora. A integração apenas lê dados existentes; a atualização do banco depende da Pluggy. O Amora consulta a cada seis horas. Não compartilhe as credenciais. Renove o consentimento quando necessário.

## Acesso pelo celular

O servidor escuta apenas em 127.0.0.1. Para acesso privado, configure Tailscale no servidor e no celular. Com HTTPS e MagicDNS habilitados, configure Tailscale Serve:

```sh
tailscale serve --bg --https=9444 http://127.0.0.1:8766
```

Configure AMORA_HOST no ambiente do processo com o hostname HTTPS real seguido de :9444 (sem esquema). Para systemd de usuário, use systemctl --user edit amora-pessoal.service e acrescente [Service] e Environment=AMORA_HOST=seu-host.ts.net:9444 em linhas separadas. Reinicie o serviço. Abra o endereço HTTPS exibido pelo Serve no celular. Instale pelo menu do navegador e permita avisos se desejar. Não habilite Funnel. Restrinja o acesso na política da sua tailnet. Não exponha o HTTP diretamente à internet.

## Privacidade e backups

Cada pessoa deve usar sua própria instalação, preferencialmente em usuários de sistema separados, com credenciais próprias. SQLite não é criptografado pelo Amora. Proteja o disco, a chave e os backups. O administrador do servidor pode ler os arquivos. Nunca publique private/, bancos, chaves, tokens ou arquivos de configuração. Para backup consistente, execute python3 src/backend/app.py CAMINHO_PRIVADO backup na pasta do código. Guarde também as chaves e configuração separadamente em local seguro.

## Estrutura do projeto

```text
src/
  backend/     Servidor Python, Pluggy e notificações
  frontend/    Interface, motor de cálculos e PWA
    assets/    Ícones
tests/
  python/      Testes do backend
  javascript/  Testes de cálculos
  browser/     Testes de interface
scripts/       Instalação e remoção
docs/          Documentação técnica
```

## Integração em outros projetos

- engine.js: motor de cálculos JavaScript, exporta model, sum, shift e budgetStatus via CommonJS. Veja tests/javascript/test.js e tests/javascript/amora003_test.js para exemplos de entradas e resultados. Valores monetários em centavos inteiros.
- pluggy.py: leitura e normalização de dados bancários; fetch recebe o diretório privado e retorna movimentos, informações da consulta e saldos. Não coloque credenciais no frontend.
- app.py: servidor Python, SQLite, sessões e operações de planejamento.
- automation.py e notify.cjs: consultas periódicas e notificações.
- ui.js, style.css, index.html, pwa.js e sw.js: interface e PWA.

O endpoint POST /api é interno e exige sessão autenticada, X-Amora-Device e origem permitida. As operações incluem state, set, sync, wake, progress, subscribe, testPush e logout. Consulte app.py e ui.js para os contratos atuais. Não é uma API pública estável; para integrar, prefira reutilizar os módulos de cálculo e adaptar a autenticação ao seu projeto. Não desabilite as verificações de origem ou sessão.

## Testes

```sh
PYTHONPATH=src/backend python3 -B -m unittest discover -s tests/python
for f in tests/javascript/*.js; do node "$f"; done
CHROME=/caminho/do/chromium node tests/browser/installments_ui_test.mjs
```

O Amora é um projeto pessoal, sem garantia de disponibilidade ou exatidão bancária. Confira valores importantes no banco. Parcelas previstas são estimativas; dados incompletos podem limitar os cálculos.

## Licença

MIT. Use, modifique e integre o código inclusive em projetos comerciais, preservando o aviso de copyright e a licença.

## Quanto posso gastar?

Em Metas, abra **Posso gastar?**. A estimativa usa os saldos da conexão, as contas já previstas, metas, faturas e parcelas. As setas alternam entre o mês atual e os três seguintes. Débito e crédito são alternativas. Não some os valores. Para indicar um Pix recebido de uma conta sua fora da conexão, abra o lançamento no Extrato e confirme a origem.

Em **Caixinhas, investimentos e poupança**, toque no produto para ver detalhes e movimentações. Os dados dependem do que o banco compartilha. O rendimento do mês anterior precisa de histórico de saldos.

Para integração, importe room e model de engine.js e use room(data, model(data, data.today.slice(0,7))). Os valores são inteiros em centavos. Veja [cálculos, limites e testes](docs/AMORA-010.md).
