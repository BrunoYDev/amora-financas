# Amora — visão de produto e planejamento financeiro

**Data:** 19/12/2026  
**Estado:** referência de requisitos para discussão; não autoriza implementação.  
**Referência funcional:** PDF privado "Resumo do Planejamento Financeiro", três páginas, e conversas com o responsável pelo Amora. Este documento não reproduz valores, nomes ou transações pessoais, pois o repositório é público.

## 1. Objetivo central

O Amora deve transformar automaticamente os dados bancários em uma visão compreensível da vida financeira: quanto recebo, quanto gasto, quanto já comprometi, quanto sobra, quanto posso gastar ou guardar e como os próximos meses devem evoluir. A conexão bancária existe justamente para evitar importar extratos/PDFs ou preencher uma segunda planilha. O PDF é referência do resultado desejado, não uma entrada obrigatória nem um layout a copiar literalmente.

O produto é pessoal, local, mobile-first, com duas instalações independentes. Deve reduzir trabalho mental e permitir decisões melhores sem exigir conhecimentos contábeis. Não é ERP, sistema de conciliação profissional ou aplicativo bancário transacional.

## 2. Princípios inegociáveis

- Banco é fonte dos fatos. Valores, datas, contas, faturas, parcelas e movimentações vindas da API não podem ser editados pelo usuário nem substituídos por estimativas.
- O usuário não deve cadastrar informações que já existem na conexão bancária. Não exigir cadastro de salário, importação de compras, vinculação manual de cada transação ou manutenção de compromissos duplicados.
- Separar fato confirmado, obrigação já conhecida, estimativa derivada e decisão pessoal. Ausência de informação não significa zero.
- A automação deve reconhecer o que puder com evidência suficiente e explicar o que não puder. Não transformar Pix recorrente em salário confirmado sem evidência bancária.
- Interação humana serve para decisões que o banco não conhece: divisão de despesas, metas, prioridades, intenção de economizar e hipóteses voluntárias. Não obrigar a preencher lacunas para usar o app.
- Preservar extrato, contas, cartões, investimentos, metas, notificações e demais funções existentes. Não alterar dados bancários, realizar pagamentos ou transferências.
- Manter isolamento entre instalações, armazenamento local e mínimo tráfego externo. Não publicar dados pessoais, credenciais ou respostas bancárias.

## 3. Dados e investigação obrigatória antes de redesenhar

A Pluggy é a fonte de integração. Investigar a resposta efetiva de Nubank e Santander, por conexão e plano contratado, antes de escolher qualquer regra. A documentação indica transações, contas, saldos, faturas, metadados de parcelas, categorias, tipos de operação e dados de pagador/recebedor quando disponíveis. Recursos enriquecidos de recorrência e inteligência financeira podem depender do plano.

Auditar o caminho completo: resposta original → normalização em pluggy.py → SQLite → API local → engine.js/planning.js → interface. Verificar histórico disponível, campos ausentes, descartados ou transformados, classificação de folha e portabilidade salarial, Pix, transferências próprias, estornos, faturas, parcelas e datas. Fazer a inspeção local com autorização, sem exportar dados pessoais. Registrar disponibilidade real por banco, não presumir que todo campo documentado é retornado.

Referências a confirmar: https://docs.pluggy.ai/pt/docs/products/transactions ; https://docs.pluggy.ai/pt/docs/products/accounts ; https://docs.pluggy.ai/pt/docs/products/credit-card-installments ; https://docs.pluggy.ai/pt/docs/intelligence/recurring-payments . Não contratar recursos premium nem aumentar chamadas sem decisão explícita.

## 4. Resultado desejado, seguindo as cinco partes do PDF

### 4.1 Divisão das contas da casa

Reconhecer despesas domésticas recorrentes (aluguel, energia, água, internet residencial) a partir dos dados existentes, distinguindo contas pessoais como internet móvel. Apresentar total da casa, parte individual e parte da outra pessoa. Não confundir valor integral com valor já pago apenas pela pessoa.

Comparar divisão igual (50/50), proporcional à renda e personalizada. Slider de porcentagem com complemento automático até 100%, valores em reais por pessoa, total, peso de cada parte na renda e economia frente à divisão anterior. Permitir aplicar uma regra ao conjunto de contas e exceções por conta, sem exigir recriação de despesas. A comparação deve ser instantânea e não alterar o extrato. Só confirmar a regra escolhida quando solicitado.

A renda da outra pessoa não é conhecida sem acesso autorizado ou informação voluntária; não exigir conexão de terceiros. Se indisponível, manter divisão igual/personalizada utilizável e explicar por que a proporcional não pode ser calculada. Se uma pessoa paga tudo e recebe reembolso, separar custo econômico individual, desembolso integral e reembolso esperado/recebido. Se só a parte individual aparece no banco, não dividir novamente. Quando o valor total não for inferível, indicar a limitação, sem inventar.

### 4.2 Orçamento mensal regular

Identificar salário líquido, dia habitual de recebimento e receitas recorrentes automaticamente. Priorizar tipo de operação bancário e categoria disponível; usar histórico como estimativa quando necessário. Mostrar origem e confiança, sem exigir cadastro. Distinguir salário regular, 13º, bônus, reembolso, transferência própria, resgate e renda variável. Evitar contar o mesmo salário novamente quando transferido entre Nubank e Santander.

Organizar gastos por categoria, item, forma de pagamento, valor mensal, porcentagem do salário e observação de recorrência. Exemplos do PDF: moradia, internet móvel, saúde dos animais, areia, ração, transporte por aplicativo e assinaturas. Distinguir despesa fixa, variável habitual, compra pontual e parcela temporária. Usar médias e faixas históricas para gastos variáveis, não fingir precisão. Mostrar subtotal débito, subtotal crédito, total regular e saldo livre em reais e porcentagem. Exibir o orçamento com e sem parcelas temporárias quando relevante.

### 4.3 Fechamento do mês e projeção dos próximos

Mostrar saldo bancário atual, o que já entrou e saiu, obrigações restantes, faturas por cartão, parcelas futuras e despesas recorrentes ainda não lançadas. Separar valor já lançado de valor estimado a lançar. Consolidar os bancos sem duplicar transferências ou somar compra no cartão e pagamento da fatura como duas despesas.

A projeção de cada mês deve começar com saldo carregado do mês anterior e considerar salário na data habitual, demais receitas e pagamentos nos vencimentos. Mostrar total de compromissos, diferença frente ao salário, saldo final e eventual menor saldo durante o mês. Diferenciar orçamento mensal (receitas menos despesas do período) de fluxo de caixa (saldo inicial mais entradas menos saídas). Não somar novamente movimentações já refletidas no saldo atual. Se uma data for desconhecida, declarar hipótese e efeito. Não mostrar déficit fictício por lançar salário no último dia quando há evidência de recebimento no início.

O PDF exemplifica mês atual já pago, próximo mês com faturas maiores por compras pontuais e diferença acima do salário. O app deve conseguir reconstruir essa narrativa automaticamente a partir dos dados disponíveis e atualizar quando uma previsão virar lançamento real.

### 4.4 Receitas extraordinárias e cenários

Mostrar como 13º, bônus, reembolsos e saldo acumulado podem cobrir compras pontuais e excedentes do mês seguinte. Separar dinheiro recebido de dinheiro esperado. Uma destinação é reserva virtual, não nova despesa; não descontar duas vezes ao pagar a obrigação. Reembolso não é salário.

Permitir simulações simples de gasto variável e de compra futura, com impacto imediato no saldo livre. O PDF usa compras frequentes de padaria e três valores médios por visita para produzir três saldos finais possíveis. O app deve aproveitar frequência e média do histórico quando houver e permitir ajustar uma hipótese voluntariamente. Não exigir salvar cenário, criar entidades ou passar por várias telas para comparar alternativas. Cenário não altera fatos bancários nem plano real sem confirmação.

### 4.5 Próximos passos e economia

Gerar recomendações explicáveis e contextualizadas: reservar parte de uma receita extra para cobrir compromissos, evitar novas compras quando a margem estiver baixa, mostrar quais parcelas terminam e quanto deixam de comprometer nos próximos meses, identificar assinaturas e gastos variáveis com potencial de redução. O PDF exemplifica transporte, compras recorrentes de itens para animais, internet móvel e revisão de assinaturas. Não prometer economia sem evidência nem tratar sugestões como ordens.

Metas devem ser flexíveis: poupança desejada, limites por categoria, objetivos, reserva de emergência e ajuste diante de imprevistos. Não penalizar o usuário por um mês atípico; mostrar efeito e opções. Alertas devem ser úteis, não repetitivos ou alarmistas.

## 5. Experiência desejada

Uma tela de planejamento que responda primeiro às perguntas principais: quanto recebo, quanto gasto, quanto sobra e o que muda nos próximos meses. Resumo com números e percentuais claros, despesas compartilhadas em bloco próprio, projeções em cards horizontais como o deck de parcelas já existente. Não criar rolagem infinita nem menus redundantes. A divisão deve ser facilmente acessível e permitir voltar ao resumo; reentrada abre o resumo.

Detalhes progressivos: tocar no próprio alerta abre modal com motivo, valores, datas, origem e cálculo. Glossário por ícone de interrogação para conceitos gerais. Última parcela deve identificar compra, cartão, parcela e mês MM/AAAA. Possível falta deve explicar saldo inicial, entradas, saídas, menor saldo, data e diferença entre falta temporária e déficit final. Evitar jargões como conciliação, destinação e compromisso como etapas obrigatórias.

O usuário pode explorar histórico e próximos meses sem preencher formulários. Configurações de decisão ficam em contexto, não em um fluxo separado de administração. Relatório PDF local opcional deve refletir o mesmo planejamento exibido, sem exigir importação de PDF. Manter tema visual existente, responsividade, navegação por toque e acessibilidade.

## 6. Critérios de aceitação para uma futura solução

- Com histórico bancário suficiente, salário e data habitual aparecem sem cadastro; caso não reconhecido, a causa fica visível e investigável.
- Transferência entre contas próprias não vira nova renda; estorno e reembolso não viram salário.
- Despesas regulares e parcelas existentes aparecem automaticamente, sem importação manual de cada compra.
- Slider recalcula partes, porcentagens da renda e economia; soma das partes é igual ao total em centavos.
- Conta compartilhada já paga parcialmente não é dividida de novo; pagamento integral e reembolso não são confundidos.
- Fatura conhecida e compras que a compõem não são somadas duas vezes; parcelas encerradas deixam de pesar nos meses corretos.
- Fechamento e projeção reproduzem a lógica das cinco partes do PDF, inclusive saldo acumulado, receita extra, despesas variáveis e alívio de parcelas.
- Cada número tem origem e cálculo consultáveis; estimativas não substituem fatos; dados faltantes são sinalizados.
- Alterar cenário ou slider não altera banco, extrato nem outra instalação.
- A experiência principal funciona sem formulários de receitas, compromissos, conciliação ou alocação obrigatórios.
- Validar com dados sintéticos e com histórico real autorizado, localmente, antes de declarar sucesso; testes sintéticos sozinhos não bastam.

## 7. Estado atual e limites desta decisão

A versão 57 está em produção. AMORA-013.md documenta a implementação anterior, que permanece como histórico técnico; não representa necessariamente a experiência final desejada. A implementação anterior introduziu entidades e formulários que tornaram o fluxo confuso, e o reconhecimento salarial real ainda não foi validado. A presença de funcionalidades não prova que o objetivo de produto foi atingido.

Este documento consolida intenção, não escolhe arquitetura nova, não manda remover funcionalidades, não autoriza refatoração, migração, implantação ou contratação de API. O próximo passo, quando autorizado, é investigar os dados reais e propor um fluxo simples para aprovação antes de escrever código. Preservar o que funciona e manter testes proporcionais ao projeto pessoal. Qualquer futura IA é opcional, não substitui cálculos determinísticos e não deve enviar dados bancários sem consentimento explícito.

## 8. Nota sobre a referência privada

O PDF original contém cinco blocos: divisão doméstica e comparação de modelos; orçamento regular com e sem parcela; fechamento de dezembro e projeção de janeiro; uso do 13º e simulação de padaria; próximos passos e economia. Seus valores são um exemplo privado de validação, não constantes do aplicativo. A referência deve ser consultada localmente em uma futura homologação autorizada. Este documento deliberadamente não inclui os números pessoais nem nomes, para permitir versionamento seguro.
