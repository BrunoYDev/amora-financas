# AMORA-010 — Projeções e aplicações com dados bancários

## Mudança de comportamento

A versão experimental anterior pedia renda futura, faturas e outras despesas. A ausência de uma resposta bloqueava os resultados. Também permitia digitar reservas e o valor coberto por uma transferência. Aplicações sem agrupamento recebiam o rótulo genérico de caixinha.

Agora o painel é de consulta. A API local rejeita escritas em reserve e outlook e omite essas chaves da leitura. Dados antigos permanecem privados, sem efeito na projeção. Não há migração destrutiva. Nomes são metadados. Uma preferência de nome não muda o tipo de investimento. Planejamento de contas e metas continuam nas telas próprias.

## Motor em centavos

1. model mantém o mês de lançamento para o extrato. room(data, current) exige current do mês de data.today. Usa o saldo das contas disponíveis, sem poupança. A renda já recebida aparece no resumo e não é somada novamente. Saldo zero é válido. Ausência de saldo é indicada separadamente.
2. cardPayments consulta o resumo de /bills por cartão. bill_summary usa datas civis, não converte meia-noite UTC para o dia anterior. Deduz pagamentos em reais do total e limita a zero. Considera a última fatura vencida em aberto e as futuras. Saldos de faturas antigas podem ter sido incorporados à mais recente.
3. Um lançamento com billId já coberto pela fatura não gera nova cobrança. Para compras em aberto, estima o ciclo com base no último fechamento e vencimento. Sem ciclo, usa o mês seguinte. Parcelas projetadas avançam a partir da parcela real. Exemplo sintético com fechamento no fim do mês e vencimento no início do seguinte. A parcela lançada em janeiro vence em fevereiro. A projeção não muda os lançamentos originais. O saldo global do cartão pode incluir parcelas futuras e não representa a fatura.
4. Para cada mês, subtrai os pagamentos conhecidos, previsões em aberto, débitos pendentes e metas restantes. Concilie contas previstas já pagas para evitar duplicidade. O modelo não adivinha despesas variáveis, novas compras, abatimentos pendentes ou o dia de recebimento.
5. Projeta renda somente para os três meses seguintes. Exige salário confirmado nos três meses completos anteriores e máximo de até 125% do mínimo. Usa o menor total mensal. Sem regularidade, reserva apenas o saldo disponível. Pix e outras entradas isoladas não se repetem automaticamente.
6. Débito usa a menor sobra acumulada dos quatro meses. Crédito à vista assume pagamento no seguinte e verifica os três meses futuros. Qualquer déficit zera ambas as sugestões. São alternativas, não limite bancário nem garantia de pagamento. O painel exibe dois itens por mês, com detalhes paginados em blocos de cinco.
7. Uma transferência sem par identificado pode ter origem própria confirmada no extrato. fund grava somente o identificador do pagamento opcional. Calcula a cobertura até o menor entre recebimento e gasto ainda descoberto. Respeita frações de vínculos antigos. Não cria renda, nem reduz o custo original. Não inferir origem por apelido.

## Aplicações

investments.collect consulta /investments e /investments/{id}/transactions. Guarda somente os campos necessários e usa identificador derivado para os lotes. Agrupa por emissor, tipo e produto, separando CDB de caixinhas identificadas e de poupança. Um emissor não indica necessariamente o distribuidor. Histórico de até dez aplicações consultado por ciclo, com reaproveitamento e aviso se a lista não atualizar.

O ganho acumulado de posições abertas vem de amountProfit ou da diferença de saldo e principal se as compras conferirem desde a abertura e não houver resgate conhecido. O segundo caso é estimado. O ganho do mês passado exige saldo no último dia dos dois meses anteriores e fluxos conhecidos. Calcula saldo final menos inicial menos compras mais resgates. Guarda até 14 posições mensais por lote. Não transformar taxa contratada em ganho realizado. Não inventar histórico quando faltam datas, movimentos ou posição inicial.

## Regressão

Rodar os comandos do README. Incluir amora009_test.js, test_amora009.py e installments_ui_test.mjs. Verificar saldo zero, salário irregular, fatura paga, virada de ano, parcela no mês de vencimento, confirmação de origem, cards e paginação em tela pequena. Dados de teste sempre fictícios. Cache amora-shell-22. Preservar o isolamento de cada instalação e os avisos automáticos.
