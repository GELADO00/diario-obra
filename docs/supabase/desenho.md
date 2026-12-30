# Desenho das tabelas no Supabase (aprovado)

Criado no projeto `diario-de-obra` (São Paulo). SQL em `schema.sql`. Login por matrícula e senha. O app ainda usa a planilha.

## Tabelas

| Tabela | O que guarda | Hoje na planilha |
|---|---|---|
| `perfis` | matrícula, nome, perfil, ativo (senha fica no login do Supabase) | aba Usuarios |
| `obras` | dados principais da obra | aba DiarioObra |
| `pendencias` | pendências da obra | texto dentro da obra |
| `atualizacoes` | histórico de atualizações | texto dentro da obra |
| `avisos_obra` | aba Avisos de cada obra | texto dentro da obra |
| `comentarios_quinzenais` | um por obra e quinzena | texto dentro da obra |
| `eventos` / `evento_periodos` | execução e calendário | texto dentro da obra |
| `fornecedores` | cadastro de fornecedores | aba Fornecedores |
| `notificacoes` | sino (central de avisos) | aba Avisos |

## Quem pode o quê (aplicado pelo banco, não só pela tela)

| Ação | ADM | Técnico | Gestor | Leitor |
|---|---|---|---|---|
| Ver obras e itens | sim | sim | sim | sim |
| Criar e editar obra, pendências, avisos, atualizações, eventos, fornecedores | sim | sim | não | não |
| Finalizar obra | sim | não | não | não |
| Apagar obra | sim | não | não | não |
| Comentário quinzenal | sim | não | não | não |
| Enviar notificação manual | sim | não | não | não |

Esconder a aba Atualizações do Gestor e os relatórios do Leitor continua sendo regra da tela.

## O que muda em relação a hoje

- Fiscal, responsável e fornecedor continuam como texto; há um vínculo opcional com usuário e fornecedor.
- O prazo final passa a ser calculado pelo banco: início + dias + aditivo - 1. Datas antigas que divergem são preservadas até alguém editar o prazo.
- `id_legado` guarda o ID atual, para conferir a cópia e repeti-la sem duplicar.
- Duas pessoas editando itens diferentes da mesma obra deixam de se sobrescrever.

## Antes de criar

- Desativar o cadastro livre de novos usuários no painel do Supabase.
- Conferir na cópia se a planilha tem status ou prioridades fora da lista.
