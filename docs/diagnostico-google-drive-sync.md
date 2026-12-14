# Diagnóstico: Divergência no `isSynced` após restaurar dados do Google Drive

## Resumo do problema

Ao realizar o pull (restauração) pelo componente [`GoogleDriveSync.tsx`](../src/page/components/GoogleDriveSync.tsx), o estado `isSynced` calculado em [`useGoogleDrive.ts`](../src/page/hooks/useGoogleDrive.ts) continua retornando `false` em vez de `true`, fazendo com que a interface continue exibindo os botões **Backup / Restaurar** no lugar do indicador **Sincronizado**.

---

## Causa raiz

A divergência acontece em [`handlePull`](../src/page/jobs.page.tsx#L105-L128) no arquivo [`src/page/jobs.page.tsx`](../src/page/jobs.page.tsx#L112-L115):

```ts
const data = await pullFromDrive();
if (data && Array.isArray(data)) {
  setJobs(autoUpdateJobs(data));
```

### Passo a passo do que ocorre

1. **Os dados locais são transformados após o download:**  
   A função [`autoUpdateJobs`](../src/page/jobs.utils.ts#L37-L42) (em [`src/page/jobs.utils.ts`](../src/page/jobs.utils.ts#L30-L42)) altera o `status` de `"Aplicado"` para `"Sem resposta"` para toda vaga cujo campo `date` seja anterior a 1 mês (`isOlderThanAMonth(job.date)`).
2. **Os dados remotos permanecem inalterados no cache:**  
   No hook [`useGoogleDrive`](../src/page/hooks/useGoogleDrive.ts#L13-L26), a query `["google-drive-data"]` guarda em `remoteData` o JSON bruto baixado do Google Drive (onde essas vagas ainda têm `status: "Aplicado"`).
3. **A comparação em `isSynced` detecta a diferença:**  
   Em [`isSynced`](../src/page/hooks/useGoogleDrive.ts#L28-L46), a função `normalize` inclui a propriedade `status`. Ao executar `isEqual(normalize(localJobs), normalize(remoteData ?? []))`, `localJobs` possui `"Sem resposta"` e `remoteData` possui `"Aplicado"`, resultando em `false`.

---

## Outros pontos observados no fluxo

- **Campos ausentes em `normalize`:**  
  Em [`src/page/hooks/useGoogleDrive.ts`](../src/page/hooks/useGoogleDrive.ts#L33-L43), os campos `role` e `link` da interface [`Job`](../src/page/jobs.types.ts#L8-L17) não são incluídos no objeto retornado por `normalize`. Isso não causa o falso negativo após o pull, mas faz com que edições apenas em `role` ou `link` passem despercebidas pelo `isSynced`.
- **Refetch extra após o `pullMutation`:**  
  Em [`pullMutation`](../src/page/hooks/useGoogleDrive.ts#L58-L69), o `onSuccess` chama `queryClient.invalidateQueries({ queryKey: ["google-drive-data"] })`, o que dispara um segundo download do arquivo do Drive. Durante esse refetch, `isFetchingRemote` fica `true` e `isSynced` retorna `null`. Usar `queryClient.setQueryData(["google-drive-data"], data)` evita essa requisição adicional.

---

## Caminhos possíveis para correção

1. **Manter a restauração fiel ao servidor remoto (recomendado se o pull deve espelhar o Drive):**  
   Em [`handlePull`](../src/page/jobs.page.tsx#L114), passar os dados diretamente para `setJobs(data)` sem aplicar `autoUpdateJobs`. Assim, `localJobs` e `remoteData` ficam idênticos imediatamente após o pull.
2. **Manter o `autoUpdateJobs` na restauração:**  
   Se a regra de negócio exigir que vagas antigas sejam atualizadas automaticamente mesmo ao restaurar um backup, é preciso decidir entre:
   - Enviar automaticamente os dados atualizados de volta ao Drive após a restauração; ou
   - Aceitar que `isSynced` será `false` enquanto o arquivo remoto ainda contiver o status antigo `"Aplicado"` (pois de fato há diferença entre local e remoto).
