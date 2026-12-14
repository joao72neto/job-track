# Plano de Correção: Divergência no `isSynced` após restauração do Google Drive

## Objetivo

Corrigir a divergência de estado que faz o indicador de sincronização (`isSynced`) permanecer `false` após restaurar (pull) um backup do Google Drive, além de resolver os dois pontos complementares identificados em [`docs/diagnostico-google-drive-sync.md`](./diagnostico-google-drive-sync.md):
1. Alinhar os dados restaurados em [`handlePull`](../src/page/jobs.page.tsx#L105-L128) com o cache remoto.
2. Incluir os campos `role` e `link` na função `normalize` de [`useGoogleDrive.ts`](../src/page/hooks/useGoogleDrive.ts#L33-L43).
3. Eliminar o refetch duplicado após o pull em [`pullMutation`](../src/page/hooks/useGoogleDrive.ts#L58-L69).

---

## Decisão de Design para Revisão

> [!IMPORTANT]
> **Escolha entre restauração fiel ao Drive (Recomendada) vs. atualização automática no pull:**
> - **Opção 1 (Recomendada):** Em [`handlePull`](../src/page/jobs.page.tsx#L114), aplicar `setJobs(data)` diretamente sem `autoUpdateJobs`. O estado local passa a espelhar exatamente o arquivo do Drive, tornando `isSynced === true` imediatamente após o pull.
>   - *Nota de comportamento:* Em [`useJobs.ts`](../src/page/hooks/useJobs.ts#L10-L22), o `useEffect` de inicialização ainda executa `autoUpdateJobs(parsedJobs)` ao recarregar a página. Portanto, se o backup contiver vagas `"Aplicado"` com mais de 1 mês, no próximo reload o status será atualizado localmente para `"Sem resposta"` e `isSynced` passará a ser `false` (refletindo corretamente a diferença entre local e remoto até um novo backup).
> - **Opção 2 (Alternativa):** Manter `autoUpdateJobs(data)` no pull e, caso haja alterações, disparar automaticamente um `pushToDrive` em seguida para atualizar o arquivo no Drive. Isso adiciona uma escrita automática na nuvem durante uma operação de leitura/restauração.
>
> O plano abaixo segue a **Opção 1**. Caso prefira a Opção 2, informe antes da aprovação.

---

## Fluxo Atual vs. Fluxo Proposto

```mermaid
sequenceDiagram
    participant UI as GoogleDriveSync / JobsPage
    participant Hook as useGoogleDrive
    participant Cache as React Query Cache
    participant Drive as Google Drive API

    Note over UI,Drive: Fluxo Atual
    UI->>Hook: pullFromDrive()
    Hook->>Drive: downloadFile(fileId)
    Drive-->>Hook: data (status: "Aplicado")
    Hook->>Cache: invalidateQueries (dispara 2º download!)
    UI->>UI: setJobs(autoUpdateJobs(data)) -> "Sem resposta"
    Hook-->>UI: isSynced = false (divergência!)

    Note over UI,Drive: Fluxo Proposto (Opção 1)
    UI->>Hook: pullFromDrive()
    Hook->>Drive: downloadFile(fileId)
    Drive-->>Hook: data
    Hook->>Cache: setQueryData(["google-drive-data"], data)
    UI->>UI: setJobs(data)
    Hook-->>UI: isSynced = true (sem refetch extra)
```

---

## Mudanças Propostas

### 1. Restauração fiel ao Drive em `JobsPage`

#### [MODIFY] [`src/page/jobs.page.tsx`](../src/page/jobs.page.tsx)

- Em [`handlePull`](../src/page/jobs.page.tsx#L114), substituir `setJobs(autoUpdateJobs(data))` por `setJobs(data)`.
- Remover o import não utilizado `autoUpdateJobs` da linha 4.

```diff
-import { autoUpdateJobs } from "./jobs.utils";
```

```diff
           const data = await pullFromDrive();
           if (data && Array.isArray(data)) {
-            setJobs(autoUpdateJobs(data));
+            setJobs(data);
             showSuccess({
               title: "Restauração Concluída",
               message: "Seus dados foram restaurados com sucesso!",
             });
           }
```

---

### 2. Normalização completa e atualização direta do cache em `useGoogleDrive`

#### [MODIFY] [`src/page/hooks/useGoogleDrive.ts`](../src/page/hooks/useGoogleDrive.ts)

1. **Incluir `role` e `link` em `normalize`** ([linhas 33–43](../src/page/hooks/useGoogleDrive.ts#L33-L43)):
   - Adicionar `role: job.role` e `link: job.link ?? ""` para que edições nesses campos sejam detectadas pelo `isSynced` e diferenças entre `undefined` e `""` não gerem falsos negativos.
2. **Atualizar o cache diretamente em `pullMutation`** ([linhas 66–68](../src/page/hooks/useGoogleDrive.ts#L66-L68)):
   - Substituir `invalidateQueries` por `queryClient.setQueryData(["google-drive-data"], data)` no `onSuccess(data)` para evitar o segundo download do Drive.

```diff
     const normalize = (jobs: Job[]) =>
       [...jobs]
         .map((job) => ({
           id: job.id,
           company: job.company,
+          role: job.role,
           platform: job.platform,
           date: job.date,
           status: job.status,
           notes: job.notes,
+          link: job.link ?? "",
         }))
         .sort((a, b) => a.id.localeCompare(b.id));
```

```diff
     onSuccess: (data) => {
-      queryClient.invalidateQueries({ queryKey: ["google-drive-data"] });
+      queryClient.setQueryData(["google-drive-data"], data);
     },
```

---

## Plano de Verificação

### Verificações Automatizadas
O projeto não possui suíte de testes unitários configurada no `package.json`, portanto a validação automatizada cobrirá lint e build de produção:

```bash
npm run lint
npm run build
```

### Verificação Manual
1. **Pull com vaga antiga (`"Aplicado"` há mais de 1 mês):**
   - Garantir que o arquivo no Google Drive possua ao menos uma vaga com `status: "Aplicado"` e `date` anterior a 1 mês.
   - Conectar ao Google Drive e clicar em **Restaurar**.
   - **Esperado:** O componente `GoogleDriveSync` exibe **Sincronizado** imediatamente após a confirmação, e a aba Network do navegador não registra um segundo `downloadFile` após o pull.
2. **Detecção de edição em `role` e `link`:**
   - Com o estado sincronizado, editar apenas o campo `role` (Cargo) ou `link` de uma vaga.
   - **Esperado:** `isSynced` muda para `false` e os botões **Backup / Restaurar** voltam a ser exibidos.
