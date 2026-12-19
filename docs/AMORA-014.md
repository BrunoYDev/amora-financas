# AMORA-014 — Planejamento Financeiro Automático, Rateio Interativo e Base para Assistente

## Objetivo

Reduzir a fricção do planejamento financeiro aproveitando integralmente os dados já sincronizados via Pluggy (folha de pagamento, Pix recorrente, contas de consumo, faturas, parcelas e gastos variáveis), mantendo a regra de zero edição do extrato bancário, zero dados privados no repositório e zero formulários obrigatórios.

## Decisões arquiteturais

1. **Detecção robusta de salário e separação de extras (`analyzeSalary` / `salaryPattern`)**
   - Agrupa lançamentos de folha (`FOLHA_PAGAMENTO` / `Salário`) e Pix recorrente por ciclo mensal com tratamento de virada de mês (`27..31 <-> 01..06`, cobrindo antecipações em finais de semana/feriados).
   - Deduplica portabilidade de salário e separa entradas extraordinárias (13º salário, bônus ou restituições fora da faixa regular) em `extraordinaryIncomes`, evitando contaminação da base salarial.
   - Evita duplicação de salário projetado no mês atual quando o salário referente ao mês já caiu nos últimos dias do mês anterior.
   - Quando não há histórico seguro, retorna `null` com `salaryReason` explícito.

2. **Orçamento mensal regular automático (`budgetProfile`)**
   - Utiliza exclusivamente meses fechados anteriores (até 6 meses), evitando distorção pelo mês atual em andamento.
   - Lê contas de consumo (`CONVENIO_ARRECADACAO`, `BOLETO` que não sejam pagamento de fatura, e débitos recorrentes) em modo somente leitura, sem alterar `pluggy.py` nem o banco `movement`.
   - Separa claramente: débito/contas fixas, assinaturas/crédito fixo (excluindo parcelas), variáveis habituais (com faixa mín–máx e estabelecimentos frequentes) e parcelas temporárias ativas.
   - Apresenta totais e saldo livre **com parcelas** e **sem parcelas**.

3. **Rateio da casa interativo e persistência segura (`split:house`)**
   - Lista automaticamente contas recorrentes da casa com marcação por item, alternância entre `Valor integral` e `Já pago só minha parte` (invariante: nunca redividir o que já representa só a parte do usuário) e seleção de pagador.
   - Compara instantaneamente `Igual (50/50)`, `Proporcional à renda` (usando salário do banco + renda voluntária da outra pessoa) e `Personalizado` (slider 0–100% em centavos exatos via `splitAmount`), exibindo economia mensal versus 50/50.
   - Salva somente quando confirmado pelo usuário em `settings["split:house"]` do `casa.sqlite` de cada instalação (validação estrita em `app.py:validate_split`), sem uso de `localStorage`.

4. **Simulador instantâneo ("E se...") e próximos passos (`simulateWhatIf`, `buildInsights`)**
   - Executa localmente em centavos inteiros com propagação estrita de `null` (`openingCash === null => closingCash === null`), cobrindo:
     - `can_i_spend`: compra única no débito ou parcelada no cartão (1x a 24x).
     - `frequent_expense`: gasto frequente (ex.: padaria/café/transporte) em 3 faixas de valor por ida nas idas restantes do mês e no mês seguinte.
     - `extra_income`: entrada extra com abatimento opcional e reserva sugerida.
   - Agrupa alívio automático de parcelas pelo mês real subsequente ao vencimento da última parcela (`reliefMonth`) e lista oportunidades de economia baseadas no histórico real.

5. **Contrato preparado para futura aba de IA (`buildAssistantContext`, `evaluateQuickQuestion`)**
   - Sem integração com LLM nesta entrega: o simulador atual já consome `evaluateQuickQuestion(spec, context)`.
   - `buildAssistantContext` aplica uma allowlist estrita de agregados numéricos e categorias traduzíveis: nunca inclui linhas brutas (`rows`), IDs `pluggy:*`, contatos, descrições brutas ou sufixos de conta.
   - Para integrar uma futura aba conversacional, basta consumir o JSON de `buildAssistantContext` (com consentimento explícito do usuário) e delegar validações numéricas ao motor determinístico `evaluateQuickQuestion`.

6. **Classificação de entradas e experiência simplificada (`analyzeIncomeProfile`, `income:rules`)**
   - Separa automaticamente salário fixo (`FOLHA_PAGAMENTO` ou Pix recorrente estável), entradas frequentes/variáveis (exibidas como média e faixa mín–máx, nunca assumidas como renda garantida) e ajudas/extras/bicos pontuais.
   - Permite ajuste em 1 toque salvo em `settings["income:rules"]` (validação estrita em `app.py:validate_income_rules`): alternar para modo de renda variável (sem salário fixo) ou marcar origens específicas como ajuda/extra.
   - Organiza a tela de Planejamento com carrossel de resumo por slide (`#planning-summary-deck`), ajuda contextual (`?`) em todos os blocos principais e detalhamento em modais sob demanda (entradas, composição de gastos, alívio/dicas, composição mensal, escolha de contas e comparação de rateio).

7. **Compatibilidade de deploy (`app.py`)**
   - `WEB` resolve automaticamente `ROOT.parent / "frontend"` no repositório e `ROOT` no layout plano de produção (`/opt/amora`), eliminando patch manual no servidor.
