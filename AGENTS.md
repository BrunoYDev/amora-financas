# Amora Finanças

## Regras de interface e sincronização

- Em Saldo, Extrato, Contas e filtros, agrupe pelo banco real. Mostre Conta, Poupança e cartões dentro dele. Use nomes curtos como Nubank e Santander.
- Pluggy e MeuPluggy são intermediários. Ignore esses nomes na importação e ao ler dados antigos. Preserve o banco explícito do cartão. Só associe Gold ao Nubank e Free Visa ao Santander quando houver a conta correspondente e faltar um banco válido. Nunca altere lançamentos ou identificadores para ajustar a exibição.
- Ao tocar em Atualizar agora, informe o resultado da própria consulta em linguagem simples, inclusive quando não há novidades. Explique falhas sem expor dados técnicos. Preserve as notificações automáticas.
- Antes de publicar, execute os testes de Python, JavaScript e navegador, incluindo AMORA-005 e AMORA-008. Atualize a versão do cache ao mudar a interface. Não use dados reais nos testes.

- Leia docs/AMORA-010.md antes de alterar previsões e reservas. Use dados bancários e compromissos já existentes. Não reintroduza formulários de valores nesses painéis. Diferencie saldo zero de dado ausente, lançamento de vencimento e rendimento mensal de acumulado. Preserve o custo integral e a confirmação de origem por lançamento. Não publique dados privados. Execute também a regressão AMORA-010.
- Consulte docs/AMORA-011.md. Não misture lotes com taxas distintas nem deduza nomes de caixinhas. Mantenha a navegação mensal por gesto, indicadores e teclado.

## Conclusão de tarefas

Ao concluir cada tarefa com alterações no Amora, valide o resultado, faça commit das mudanças da tarefa e push para o GitHub. Confira se o commit chegou à branch remota. Se o envio falhar, informe a pendência. Preserve dados privados e alterações alheias à tarefa.

Em Próximos pagamentos, mantenha a ajuda contextual no próprio card, com os valores do mês visível. Contas e metas inclui todos os itens, mesmo quando a prévia mostra apenas dois. Diferencie sobra, falta e saldo indisponível.
