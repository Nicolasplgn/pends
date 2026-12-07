# Prompt para colar no chat do conector Eu (sessão do Claude Code em D:\eu-mcp)

Copie tudo abaixo da linha.

---

Quero ligar o **ClickUp** (onde a Wave me atribui o trabalho) ao Eu e ao Pends. **Quem fala com o ClickUp é o Eu** (ele guarda o token). O Pends já está pronto para pedir as tarefas ao Eu e comparar com as pendências (painel "ClickUp × Pends" na tela Hoje e ferramenta `conferir_clickup` do conector Pends). Faça nesta ordem, numa branch, e abra um PR no fim:

## 1. Buscar minhas tarefas no ClickUp (`lib/clickup.ts`)

- API v2 do ClickUp com token pessoal na env **`CLICKUP_TOKEN`** (começa com `pk_`; eu crio em ClickUp → Settings → Apps e coloco no `.env.local` e na Vercel do eu-mcp). Header: `Authorization: <token>` (sem "Bearer").
- Workspace: `GET https://api.clickup.com/api/v2/team`; se houver só um, use ele (ou env `CLICKUP_TEAM_ID`).
- Tarefas: `GET /api/v2/team/{team_id}/task?assignees[]=118164972&include_closed=false&subtasks=true&page=N`, até vir menos de 100. Meu usuário no ClickUp é **118164972** (Nícolas Gonçalves, conta de suporte da Wave).
- Status: `1 abert0` = aberta, `3 git` = feita aguardando subir/confirmar, `completo` = concluída (vem mesmo com include_closed=false; mantenha, o Pends usa para comparar).
- Normalize cada tarefa **exatamente** neste formato (o Pends valida com zod e recusa outro formato):
  ```ts
  { id: string;            // id da tarefa
    name: string;
    status: string;        // status.status
    list: string;          // list.name (Wave, Vector, Ceovet... quando não é "Wave", é o cliente)
    url: string;           // https://app.clickup.com/t/<id>
    dueDate: string | null; // ISO 8601 com fuso (ex.: new Date(Number(due_date)).toISOString())
    tags: string[];        // tags[].name
    priority: string | null; // priority?.priority
    updatedAt: string }    // ISO 8601 de date_updated
  ```
- Cache curto (ex.: 2 min) para não estourar o limite do ClickUp.

## 2. Endpoint para o Pends: `GET /api/clickup`

- Igual ao `app/api/resumo/route.ts`: autentica com `verificarOidcVercel(req)` (o Pends já está em `PROJETOS_LEITURA`). Sem token válido → 401.
- Resposta: `{ "tasks": [ ...normalizadas ] }`. Se o ClickUp falhar, responda 502 com `{ erro }` (o Pends mostra o motivo e mantém a última foto).
- O Pends chama esse endpoint quando eu clico em "Atualizar", pela ferramenta `conferir_clickup` e no cron diário.

## 3. Ferramenta nova: `meu_trabalho`

- Descrição: "Minhas tarefas de trabalho (Wave) no ClickUp: abertas, aguardando (3 git) e concluídas, por lista/cliente. Para comparar com o Pends use conferir_clickup do conector Pends."
- Busca no ClickUp na hora (mesma função do passo 1) e devolve texto curto agrupado por status e lista, com link. Só lê: não altera nada no ClickUp.
- Funciona no remoto (Vercel) e no `stdio`.

## 4. Registrar o ClickUp no mapa (`lib/conectores.ts`)

Acrescente ao `CATALOGO`:
```ts
{
  nome: "ClickUp",
  serve_para: "Tarefas de trabalho que a Wave me atribui (listas Wave, Vector, Ceovet...).",
  use_quando: "Saber o que a Wave me passou e o status no ClickUp (meu_trabalho). Comparar com minha lista: conferir_clickup do Pends.",
  nao_duplicar_no_eu: "Não copie tarefas do ClickUp como fato do Eu: o que eu vou fazer vira pendência no Pends (módulo Trabalho, projeto Wave), com o link do ClickUp na descrição. Não altere tarefas no ClickUp sem eu pedir.",
}
```
E no texto de `meus_conectores`/instruções do servidor: tarefas da Wave → ClickUp (leitura, pelo Eu) + Pends (minha lista).

## 5. Salvar como fato

Com `salvar_fato` (categoria `trabalho`, chave `clickup`): "O trabalho da Wave chega pelo ClickUp (usuário 118164972, conta de suporte da Wave; listas Wave, Vector, Ceovet). Quem fala com o ClickUp é o Eu (meu_trabalho e GET /api/clickup). O Pends é minha lista oficial: cada tarefa vira pendência no módulo Trabalho, projeto Wave, com o link do ClickUp na descrição. Conferência: conferir_clickup do Pends, painel ClickUp × Pends na tela Hoje e a skill /clickup-pends no Code."

## Pronto quando

- `GET /api/clickup` responde 401 sem token e devolve minhas tarefas com o token OIDC do Pends.
- `meu_trabalho` responde no stdio e no remoto.
- `meus_conectores` mostra o ClickUp.
- PR aberto com o que mudou e as envs novas (`CLICKUP_TOKEN`, opcional `CLICKUP_TEAM_ID`).
